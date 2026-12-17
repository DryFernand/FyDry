import calendar
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.api.deps import get_current_user
from app.api.v1.endpoints.financial import record_expense, record_income
from app.models.user import User
from app.models.financial import Account, Budget, Expense, EmailIntegration, PendingNotification
from app.services import email_transactions as email_tx
from app.services import gmail
from app.services.categories import ensure_categories
from app.services.ledger import money, budget_period, resolve_account, LIABILITY_TYPES
from app.services.merchant_rules import find_merchant_rule
from app.services.notify import add_once as _add_once, ensure_monthly_summary, send_pending_push
from app.schemas.financial import (
    MAX_AMOUNT,
    parse_flexible_date,
    NotificationResponse,
    EmailIntegrationResponse,
    EmailSyncConnectRequest,
    EmailScanResult,
)

router = APIRouter()


def _to_response(n: PendingNotification) -> NotificationResponse:
    try:
        draft = json.loads(n.draft_data) if n.draft_data else {}
    except ValueError:
        draft = {}
    return NotificationResponse(
        id=n.id,
        title=n.title,
        message=n.message,
        source=n.source,
        target_type=n.target_type,
        draft_data=draft,
        is_read=n.is_read,
        is_processed=n.is_processed,
        created_at=n.created_at,
    )


def _active_notifications(db: Session, user_id: str) -> List[NotificationResponse]:
    notifs = db.query(PendingNotification).filter(
        PendingNotification.user_id == user_id,
        PendingNotification.is_dismissed == False,
        PendingNotification.is_processed == False,
    ).order_by(PendingNotification.created_at.desc()).all()
    return [_to_response(n) for n in notifs]


def _get_notification(db: Session, user_id: str, notif_id: str) -> PendingNotification:
    notif = db.query(PendingNotification).filter(
        PendingNotification.id == notif_id,
        PendingNotification.user_id == user_id,
    ).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notificación no encontrada.")
    return notif



# ==========================================
# NOTIFICATIONS CRUD
# ==========================================
@router.get("/notifications", response_model=List[NotificationResponse])
def get_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve all active pending notifications & draft transactions."""
    return _active_notifications(db, current_user.id)


@router.put("/notifications/{notif_id}/read", response_model=NotificationResponse)
def mark_notification_read(
    notif_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark a notification as read."""
    notif = _get_notification(db, current_user.id, notif_id)
    notif.is_read = True
    db.commit()
    db.refresh(notif)
    return _to_response(notif)


@router.put("/notifications/{notif_id}/process", response_model=NotificationResponse)
def mark_notification_processed(
    notif_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark a notification draft as converted into real transaction."""
    notif = _get_notification(db, current_user.id, notif_id)
    notif.is_read = True
    notif.is_processed = True
    db.commit()
    db.refresh(notif)
    return _to_response(notif)


@router.delete("/notifications/{notif_id}")
def delete_notification(
    notif_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Dismiss a pending notification without allowing it to regenerate."""
    notif = _get_notification(db, current_user.id, notif_id)
    notif.is_dismissed = True
    notif.is_read = True
    db.commit()
    return {"status": "success", "message": "Notificación descartada permanentemente."}


@router.post("/notifications/approve-all")
def approve_all_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Aprueba en lote todos los borradores pendientes de Gmail completos; omite los incompletos o inválidos."""
    pending = db.query(PendingNotification).filter(
        PendingNotification.user_id == current_user.id,
        PendingNotification.is_processed == False,
        PendingNotification.is_dismissed == False,
        PendingNotification.source == "gmail",
    ).order_by(PendingNotification.created_at.asc()).all()

    approved = 0
    skipped = 0
    approved_ids: List[str] = []
    for notif in pending:
        try:
            with db.begin_nested():
                _approve_notification(db, current_user.id, notif)
            approved += 1
            approved_ids.append(notif.id)
        except HTTPException:
            skipped += 1

    db.commit()
    return {"approved": approved, "skipped": skipped, "approved_ids": approved_ids}


def _approve_notification(db: Session, user_id: str, notif: PendingNotification) -> tuple[str, str]:
    """Valida un borrador de Gmail, crea el gasto/ingreso con las reglas del ledger y marca la notificación (sin commit)."""
    if notif.is_processed or notif.is_dismissed:
        raise HTTPException(status_code=400, detail="Esta notificación ya fue procesada o descartada.")
    if notif.source != "gmail" or notif.target_type not in ("expense", "income"):
        raise HTTPException(status_code=400, detail="Solo se pueden aprobar borradores de gasto o ingreso de Gmail.")

    try:
        draft = json.loads(notif.draft_data) if notif.draft_data else {}
    except ValueError:
        raise HTTPException(status_code=400, detail="El borrador de la notificación no tiene un JSON válido.")
    if not isinstance(draft, dict):
        raise HTTPException(status_code=400, detail="El borrador de la notificación no es válido.")

    raw_amount = draft.get("amount")
    if raw_amount is None or isinstance(raw_amount, bool):
        raise HTTPException(status_code=400, detail="El borrador no incluye un monto válido.")
    try:
        dec_amount = Decimal(str(raw_amount))
    except InvalidOperation:
        raise HTTPException(status_code=400, detail="El monto del borrador no es válido.")
    if not dec_amount.is_finite() or dec_amount <= 0 or dec_amount > MAX_AMOUNT:
        raise HTTPException(status_code=400, detail="El monto del borrador debe ser mayor que cero.")
    amount = money(dec_amount)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="El monto del borrador debe ser mayor que cero.")

    category = str(draft.get("category") or "").strip()[:100]
    if not category:
        raise HTTPException(status_code=400, detail="El borrador no tiene una categoría asignada.")

    description = str(draft.get("description") or notif.title or "").strip()[:255]
    if not description:
        raise HTTPException(status_code=400, detail="El borrador no tiene descripción.")

    raw_date = draft.get("date")
    try:
        when = parse_flexible_date(raw_date) if raw_date not in (None, "") else date.today()
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="La fecha del borrador no es válida.")

    account_id = draft.get("account_id")
    account_name = (
        draft.get("from_account_name")
        or draft.get("to_account_name")
        or draft.get("account_name")
    )
    if account_id is not None and not isinstance(account_id, str):
        raise HTTPException(status_code=400, detail="El identificador de cuenta del borrador no es válido.")
    if account_name is not None and not isinstance(account_name, str):
        raise HTTPException(status_code=400, detail="El nombre de cuenta del borrador no es válido.")
    if not account_id and not (account_name and account_name.strip()):
        raise HTTPException(status_code=400, detail="El borrador no tiene una cuenta asociada.")
    account = resolve_account(db, user_id, account_id, account_name)
    if account is None:
        raise HTTPException(status_code=400, detail="La cuenta del borrador no existe.")

    claimed = db.query(PendingNotification).filter(
        PendingNotification.id == notif.id,
        PendingNotification.user_id == user_id,
        PendingNotification.is_processed == False,
        PendingNotification.is_dismissed == False,
    ).update(
        {PendingNotification.is_processed: True, PendingNotification.is_read: True},
        synchronize_session="fetch",
    )
    if claimed == 0:
        raise HTTPException(status_code=400, detail="Esta notificación ya fue procesada o descartada.")

    recorder = record_expense if notif.target_type == "expense" else record_income
    created = recorder(db, user_id, account.id, account.name, category, description, amount, when)
    db.flush()
    return created.id, notif.target_type


@router.post("/notifications/{notif_id}/approve")
def approve_notification(
    notif_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Aprueba un borrador de Gmail en un toque y lo convierte en gasto o ingreso en la misma transacción."""
    notif = _get_notification(db, current_user.id, notif_id)
    try:
        created_id, kind = _approve_notification(db, current_user.id, notif)
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    db.refresh(notif)
    return {
        "status": "approved",
        "notification": _to_response(notif),
        "created_id": created_id,
        "kind": kind,
    }


@router.post("/notifications/clear")
def clear_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Descarta todas las notificaciones activas. Los borradores de correo no vuelven a crearse."""
    cleared = db.query(PendingNotification).filter(
        PendingNotification.user_id == current_user.id,
        PendingNotification.is_dismissed == False,
        PendingNotification.is_processed == False,
    ).update({PendingNotification.is_dismissed: True, PendingNotification.is_read: True}, synchronize_session=False)
    db.commit()
    return {"status": "success", "cleared": cleared}


# ==========================================
# EMAIL SYNC: lee las alertas bancarias de Gmail y crea borradores para confirmar
# ==========================================
# Correos procesados por escaneo: cada uno pasa por la IA y la función serverless tiene poco tiempo
SCAN_BATCH = 6
# Peticiones simultáneas a la IA: pocas para no chocar con su límite de uso por minuto
AI_WORKERS = 2
FIRST_SCAN_DAYS = 30


def _get_integration(db: Session, user_id: str) -> Optional[EmailIntegration]:
    return db.query(EmailIntegration).filter(EmailIntegration.user_id == user_id).first()


@router.get("/email-sync/status", response_model=Optional[EmailIntegrationResponse])
def get_email_sync_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get the current email sync integration status."""
    return _get_integration(db, current_user.id)


@router.post("/email-sync/connect", response_model=EmailIntegrationResponse)
def connect_email_sync(
    req: EmailSyncConnectRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Canjea el código de Google por un permiso de solo lectura de Gmail y lo guarda cifrado."""
    try:
        refresh = gmail.exchange_code(req.code, req.redirect_uri)
        address = gmail.profile_email(gmail.access_token(refresh))
    except gmail.GmailError as e:
        raise HTTPException(status_code=400, detail=str(e))

    integration = _get_integration(db, current_user.id)
    if not integration:
        integration = EmailIntegration(user_id=current_user.id, provider="google")
        db.add(integration)
    elif integration.refresh_token and integration.email.lower() != address.lower():
        # Cambió de cuenta: el escaneo empieza de cero para la nueva
        integration.last_synced_at = None
    integration.email = address.lower()
    integration.refresh_token = gmail.encrypt_token(refresh)
    integration.is_active = True
    integration.last_error = None
    db.commit()
    db.refresh(integration)
    return integration


@router.post("/email-sync/disconnect")
def disconnect_email_sync(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retira el permiso en Google y borra la conexión."""
    integration = _get_integration(db, current_user.id)
    if integration:
        if integration.refresh_token:
            try:
                gmail.revoke(gmail.decrypt_token(integration.refresh_token))
            except gmail.GmailError:
                pass  # token ilegible: igual se borra
        db.delete(integration)
        db.commit()

    return {"status": "success", "message": "Integración de correo desvinculada exitosamente."}


def _seen_ids(db: Session, user_id: str, ids: List[str]) -> set:
    if not ids:
        return set()
    rows = db.query(PendingNotification.email_message_id).filter(
        PendingNotification.user_id == user_id, PendingNotification.email_message_id.in_(ids)
    ).all()
    return {r[0] for r in rows}


@router.post("/email-sync/scan-now", response_model=EmailScanResult)
def scan_emails_now(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Busca alertas bancarias nuevas en Gmail y crea un borrador por cada movimiento. Nunca registra nada solo."""
    integration = _get_integration(db, current_user.id)
    if not integration or not integration.refresh_token:
        raise HTTPException(status_code=400, detail="Conecta tu Gmail en Configuración para leer tus alertas bancarias.")

    try:
        token = gmail.access_token(gmail.decrypt_token(integration.refresh_token))
        since = (integration.last_synced_at.date() - timedelta(days=2)) if integration.last_synced_at \
            else date.today() - timedelta(days=FIRST_SCAN_DAYS)
        ids = gmail.list_message_ids(token, gmail.bank_query(since))
        seen = _seen_ids(db, current_user.id, ids)
        new_ids = [i for i in ids if i not in seen]
        batch = new_ids[:SCAN_BATCH]
        messages = [gmail.get_message(token, i) for i in batch]

        cats = ensure_categories(db, current_user.id)
        expense_cats = [c.name for c in cats if c.kind == "expense"]
        income_cats = [c.name for c in cats if c.kind == "income"]
        with ThreadPoolExecutor(max_workers=AI_WORKERS) as pool:
            parsed = list(pool.map(lambda m: _safe_extract(m, expense_cats, income_cats), messages))
        if messages and all(isinstance(p, gmail.GmailError) for p in parsed):
            raise parsed[0]
    except gmail.GmailError as e:
        integration.last_error = str(e)[:500]
        db.commit()
        raise HTTPException(status_code=400, detail=str(e))

    accounts = db.query(Account).filter(Account.user_id == current_user.id).all()
    found = 0
    failed = [p for p in parsed if isinstance(p, gmail.GmailError)]
    for message, tx in zip(messages, parsed):
        if isinstance(tx, gmail.GmailError):
            continue  # se reintenta en el próximo escaneo
        if tx is None:
            # Correo del banco sin movimiento (publicidad, estado de cuenta...): se marca como visto
            _add_once(
                db, user_id=current_user.id, title="Correo bancario sin movimiento", message=message["subject"][:1000] or "-",
                source="gmail", target_type="expense", draft_data="{}", is_read=True, is_dismissed=True,
                email_message_id=message["id"],
            )
            continue
        bank = gmail.bank_for_sender(message["sender"])
        account = email_tx.match_account(accounts, tx, bank)
        title, text = email_tx.notification_text(tx, bank, account)
        account_key = "from_account_name" if tx["type"] == "expense" else "to_account_name"
        valid_cats = expense_cats if tx["type"] == "expense" else income_cats
        learned = find_merchant_rule(db, current_user.id, tx["merchant"], tx["type"])
        learned_applied = bool(learned and learned in valid_cats)
        category = learned if learned_applied else tx["category"]
        draft = {
            "amount": tx["amount"], "description": tx["merchant"], "category": category,
            "date": tx["date"], "currency": tx["currency"], account_key: account.name if account else None,
            **({"learned_rule": True} if learned_applied else {}),
        }
        # Si otro dispositivo escaneó el mismo correo a la vez, no se duplica ni se cuenta dos veces
        found += _add_once(
            db, user_id=current_user.id, title=title, message=text, source="gmail", target_type=tx["type"],
            draft_data=json.dumps({k: v for k, v in draft.items() if v is not None}, ensure_ascii=False),
            email_message_id=message["id"],
        )

    remaining = len(new_ids) - len(batch)
    integration.last_error = None
    if remaining == 0:
        # Solo se avanza la ventana cuando no quedan correos por revisar
        integration.last_synced_at = datetime.utcnow()
    db.commit()
    send_pending_push(db, current_user)

    if not messages:
        message = "No hay alertas bancarias nuevas en tu correo."
    elif found:
        message = f"Encontramos {found} movimiento(s) nuevo(s). Revísalos en tus notificaciones."
    elif failed:
        message = "De los correos que se pudieron leer, ninguno era un movimiento de dinero."
    else:
        message = "Revisamos tus correos bancarios nuevos: ninguno era un movimiento de dinero."
    if failed:
        message += f" {len(failed)} no se pudieron leer ahora ({failed[0]}); se reintentan en el próximo escaneo."
    if remaining:
        message += f" Quedan {remaining} correo(s) por revisar: escanea de nuevo."
    return EmailScanResult(scanned_count=len(messages), new_found=found, message=message, remaining=remaining)


def _safe_extract(message: dict, expense_cats: List[str], income_cats: List[str]):
    """El error de un correo no detiene los demás: se devuelve en vez de lanzarse."""
    try:
        return email_tx.extract_transaction(message, expense_cats, income_cats)
    except gmail.GmailError as e:
        return e


# ==========================================
# MOTOR DE ALERTAS AUTOMÁTICAS (CORTE, PAGO, SOBREGIRO, MÍNIMO, PRESUPUESTO >80%)
# ==========================================
def _day_in_month(year: int, month: int, day: int) -> date:
    return date(year, month, min(day, calendar.monthrange(year, month)[1]))


def _last_cutoff(today: date, cutoff_day: int) -> date:
    """Fecha de corte más reciente (hoy o antes)."""
    this_month = _day_in_month(today.year, today.month, cutoff_day)
    if this_month <= today:
        return this_month
    prev_year, prev_month = (today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1)
    return _day_in_month(prev_year, prev_month, cutoff_day)


@router.post("/notifications/check-alerts", response_model=List[NotificationResponse])
def check_financial_alerts(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Evalúa las reglas financieras y emite alertas (una por regla y día)."""
    today = date.today()
    today_str = today.isoformat()

    existing_keys = {
        key for (key,) in db.query(PendingNotification.email_message_id).filter(
            PendingNotification.user_id == current_user.id,
            PendingNotification.email_message_id.like(f"alert-%-{today_str}"),
        )
    }
    # Reglas con una alerta aún pendiente de días anteriores: no se repite cada día mientras siga ahí
    pending_rules = {
        key[: -len(today_str) - 1] for (key,) in db.query(PendingNotification.email_message_id).filter(
            PendingNotification.user_id == current_user.id,
            PendingNotification.email_message_id.like("alert-%"),
            PendingNotification.is_dismissed == False,
            PendingNotification.is_processed == False,
        )
    }

    def emit(key: str, title: str, message: str, target_type: str, draft: dict) -> None:
        alert_key = f"{key}-{today_str}"
        if alert_key in existing_keys or key in pending_rules:
            return
        existing_keys.add(alert_key)
        _add_once(
            db,
            user_id=current_user.id,
            title=title,
            message=message,
            source="system",
            target_type=target_type,
            draft_data=json.dumps(draft),
            email_message_id=alert_key,
        )

    # 1. Cuentas y tarjetas de crédito
    for acc in db.query(Account).filter(Account.user_id == current_user.id).all():
        balance = money(acc.balance)
        draft = {"account_id": acc.id, "account_name": acc.name, "type": acc.type, "balance": float(balance)}

        if acc.type in LIABILITY_TYPES:
            if acc.cutoff_day:
                cutoff = _last_cutoff(today, acc.cutoff_day)
                next_cutoff = _last_cutoff(today + timedelta(days=1), acc.cutoff_day)
                if cutoff == today or next_cutoff == today + timedelta(days=1):
                    emit(f"alert-cutoff-{acc.id}", f"📅 Día de corte: {acc.name}",
                         f"El corte de tu tarjeta es el {next_cutoff.strftime('%d/%m')}. Revisa tus consumos de este periodo.",
                         "account", draft)
                if acc.grace_days:
                    pay_date = cutoff + timedelta(days=acc.grace_days)
                    if 0 <= (pay_date - today).days <= 2:
                        emit(f"alert-payment-{acc.id}", f"⏰ Fecha límite de pago: {acc.name}",
                             f"El pago de tu tarjeta vence el {pay_date.strftime('%d/%m')}. Paga a tiempo para evitar intereses y mora.",
                             "account", draft)

            credit_limit = money(acc.credit_limit)
            if credit_limit > 0 and balance > credit_limit:
                used = balance - credit_limit
                remaining = max(money(0), money(acc.overdraft_limit) - used)
                emit(f"alert-overdraft-{acc.id}", f"🚨 Alerta de Sobregiro: {acc.name}",
                     f"Tu tarjeta superó el límite por {acc.currency} {used:,.2f}. Margen de sobregiro restante: {acc.currency} {remaining:,.2f}.",
                     "account", draft)
        else:
            if balance < 0:
                emit(f"alert-overdraft-{acc.id}", f"🚨 Saldo negativo: {acc.name}",
                     f"Tu cuenta está en {acc.currency} {balance:,.2f}.", "account", draft)
            min_b = money(acc.min_balance)
            if min_b > 0 and balance <= min_b:
                emit(f"alert-minbal-{acc.id}", f"📉 Saldo mínimo alcanzado: {acc.name}",
                     f"El saldo de tu cuenta ({acc.currency} {balance:,.2f}) bajó de tu mínimo aceptado ({acc.currency} {min_b:,.2f}).",
                     "account", draft)

    # 2. Presupuestos >= 80% en el periodo actual (inicia en el día de reinicio del perfil)
    reset_day = current_user.profile.budget_reset_day if current_user.profile else 1
    start, end = budget_period(today, reset_day)
    spent_by_category = dict(
        db.query(func.lower(Expense.category), func.sum(Expense.amount)).filter(
            Expense.user_id == current_user.id,
            Expense.date >= start,
            Expense.date <= end,
        ).group_by(func.lower(Expense.category)).all()
    )
    for b in db.query(Budget).filter(Budget.user_id == current_user.id).all():
        allocated = money(b.allocated_amount)
        if allocated <= 0:
            continue
        spent = money(spent_by_category.get(b.category.strip().lower()))
        pct = spent / allocated * 100
        if pct >= 80:
            emit(f"alert-budget80-{b.id}", f"📊 Presupuesto al {pct:.0f}%: {b.category}",
                 f"Has consumido {spent:,.2f} de tu límite de {allocated:,.2f} ({pct:.0f}%).",
                 "budget", {"budget_id": b.id, "category": b.category, "spent": float(spent), "allocated": float(allocated)})

    if 1 <= today.day <= 5:
        ensure_monthly_summary(db, current_user, today)

    db.commit()
    send_pending_push(db, current_user)
    return _active_notifications(db, current_user.id)
