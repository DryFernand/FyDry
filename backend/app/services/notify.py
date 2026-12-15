"""Notificaciones: creación sin duplicados, envío por Web Push y resumen semanal."""
import json
from datetime import date, datetime, timedelta
from typing import Optional, Tuple

from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.financial import Expense, Income, PendingNotification
from app.models.push import PushSubscription
from app.models.user import User
from app.services.ledger import money

# Notificaciones por envío: si hay más, salen en el siguiente (evita una avalancha en el teléfono)
MAX_PUSH_PER_SEND = 10
CURRENCY_SYMBOL = {"DOP": "RD$", "USD": "US$", "EUR": "€"}


def add_once(db: Session, **values) -> bool:
    """Crea la notificación solo si esa clave no existe aún para el usuario, aunque otro dispositivo
    la esté creando en el mismo instante (el índice único decide). True si se creó."""
    insert = pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    stmt = insert(PendingNotification).values(**values).on_conflict_do_nothing(
        index_elements=["user_id", "email_message_id"]
    )
    return db.execute(stmt).rowcount == 1


def push_configured() -> bool:
    return bool(settings.VAPID_PUBLIC_KEY.strip() and settings.VAPID_PRIVATE_KEY.strip())


def _muted(key: str, profile) -> bool:
    """Respeta los interruptores de Configuración → Notificaciones."""
    if profile is None:
        return False
    if key.startswith("alert-budget80"):
        return not profile.budget_alerts
    if key.startswith(("alert-cutoff", "alert-payment")):
        return not profile.email_notifications  # "Vencimiento de deudas y facturas"
    if key.startswith("weekly-"):
        return not profile.weekly_digest
    return False


def _send(sub: PushSubscription, payload: str) -> Optional[int]:
    """Envía a un dispositivo. Devuelve el código HTTP si falla (None si salió bien)."""
    from pywebpush import WebPushException, webpush  # import diferido: solo se carga si hay push

    try:
        webpush(
            subscription_info={"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
            data=payload,
            vapid_private_key=settings.VAPID_PRIVATE_KEY.strip(),
            vapid_claims={"sub": settings.VAPID_SUBJECT.strip()},
            ttl=24 * 60 * 60,
            timeout=10,
        )
        return None
    except WebPushException as e:
        status = e.response.status_code if e.response is not None else 0
        print(f"[PUSH] {status}: {str(e)[:200]}")
        return status


def send_pending_push(db: Session, user: User) -> int:
    """Envía por push las notificaciones del usuario que aún no salieron, a todos sus dispositivos,
    una sola vez cada una. Devuelve cuántos envíos se hicieron."""
    if not push_configured():
        return 0
    subs = db.query(PushSubscription).filter(PushSubscription.user_id == user.id).all()
    if not subs:
        return 0
    profile = user.profile
    pending = db.query(PendingNotification).filter(
        PendingNotification.user_id == user.id,
        PendingNotification.pushed_at.is_(None),
        PendingNotification.is_dismissed == False,  # noqa: E712
        PendingNotification.is_processed == False,  # noqa: E712
    ).order_by(PendingNotification.created_at).limit(MAX_PUSH_PER_SEND).all()

    sent = 0
    now = datetime.utcnow()
    for notif in pending:
        notif.pushed_at = now  # se marca aunque esté silenciada: no se reintenta en cada revisión
        if (profile is not None and not profile.notifications_enabled) or _muted(notif.email_message_id or "", profile):
            continue
        payload = json.dumps({"title": notif.title, "body": notif.message, "tag": notif.id, "url": "/dashboard"},
                             ensure_ascii=False)
        for sub in list(subs):
            status = _send(sub, payload)
            if status is None:
                sent += 1
            elif status in (404, 410):
                # El navegador retiró la suscripción (desinstaló la app, borró datos...): se olvida
                db.delete(sub)
                subs.remove(sub)
    db.commit()
    return sent


def weekly_summary(db: Session, user: User, today: date) -> Optional[Tuple[str, str, str]]:
    """(clave, título, mensaje) del resumen de los últimos 7 días frente a los 7 anteriores; None si no hubo movimientos."""
    def total(model, start: date, end: date):
        return money(db.query(func.sum(model.amount)).filter(
            model.user_id == user.id, model.date >= start, model.date <= end).scalar())

    week_start, prev_start = today - timedelta(days=7), today - timedelta(days=14)
    spent, income = total(Expense, week_start, today - timedelta(days=1)), total(Income, week_start, today - timedelta(days=1))
    prev_spent = total(Expense, prev_start, week_start - timedelta(days=1))
    if spent == 0 and income == 0:
        return None
    # ponytail: suma en la moneda preferida aunque haya cuentas en otra; separar por moneda si hace falta
    cur = CURRENCY_SYMBOL.get((user.profile.preferred_currency if user.profile else "DOP") or "DOP", "RD$")
    parts = [f"Gastaste {cur} {spent:,.2f}"]
    if prev_spent > 0:
        change = (spent - prev_spent) / prev_spent * 100
        parts[0] += f" ({'+' if change >= 0 else ''}{change:.0f}% vs. la semana anterior)"
    top = db.query(Expense.category, func.sum(Expense.amount).label("t")).filter(
        Expense.user_id == user.id, Expense.date >= week_start, Expense.date < today,
    ).group_by(Expense.category).order_by(func.sum(Expense.amount).desc()).first()
    if top:
        parts.append(f"Donde más: {top[0]} ({cur} {money(top[1]):,.2f})")
    if income > 0:
        parts.append(f"Ingresos: {cur} {income:,.2f}")
    year, week, _ = today.isocalendar()
    return f"weekly-{year}-W{week:02d}", "📈 Tu semana en FyDry", ". ".join(parts) + "."
