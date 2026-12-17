import calendar
import json
import re
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.endpoints.financial import record_expense, record_income, _updates
from app.core.database import get_db
from app.models.financial import Account, Budget, Debt, Expense, Income, Movement
from app.models.planning import PlannerSnapshot, RecurringTransaction, SavingsGoal
from app.models.user import User
from app.schemas.planning import (
    GoalContribution,
    GoalCreate,
    GoalResponse,
    GoalUpdate,
    InsightsResponse,
    MAX_PLAN_BYTES,
    PlannerResponse,
    PlannerSave,
    PlannerSummary,
    PostDueResult,
    RecurringCreate,
    RecurringResponse,
    RecurringUpdate,
)
from app.services.insights import (
    SMALL_EXPENSE_THRESHOLD,
    Tx,
    detect_subscriptions,
    goal_monthly_need,
    next_occurrence,
    occurrences_until,
    peace_score,
    period_savings,
    small_expenses,
)
from app.services.cards import compute_card_statements, day_in_month
from app.services.ledger import LIABILITY_TYPES, budget_period, get_account, money
from app.services.categories import category_name
from app.services.notify import add_once, send_pending_push

router = APIRouter()


# ==========================================
# RECURRING TRANSACTIONS
# ==========================================
def _get_recurring(db: Session, user_id: str, rec_id: str) -> RecurringTransaction:
    rec = db.query(RecurringTransaction).filter(
        RecurringTransaction.id == rec_id, RecurringTransaction.user_id == user_id
    ).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Recurrente no encontrado.")
    return rec


def _resolve_account_fields(db: Session, user_id: str, rec: RecurringTransaction, account_id, account_name) -> None:
    account = get_account(db, user_id, account_id, account_name)
    rec.account_id = account.id if account else None
    rec.account_name = account.name if account else account_name


@router.get("/recurring", response_model=List[RecurringResponse])
def list_recurring(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return db.query(RecurringTransaction).filter(
        RecurringTransaction.user_id == current_user.id
    ).order_by(RecurringTransaction.next_date).all()


@router.post("/recurring", response_model=RecurringResponse, status_code=status.HTTP_201_CREATED)
def create_recurring(rec_in: RecurringCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    data = _updates(rec_in, nullable=frozenset({"account_id", "account_name"}), partial=False)
    account_id, account_name = data.pop("account_id", None), data.pop("account_name", None)
    rec = RecurringTransaction(user_id=current_user.id, **data)
    _resolve_account_fields(db, current_user.id, rec, account_id, account_name)
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec


@router.put("/recurring/{rec_id}", response_model=RecurringResponse)
def update_recurring(rec_id: str, rec_in: RecurringUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    rec = _get_recurring(db, current_user.id, rec_id)
    data = _updates(rec_in)
    if "account_id" in data or "account_name" in data:
        _resolve_account_fields(db, current_user.id, rec, data.pop("account_id", None), data.pop("account_name", None))
    for field, value in data.items():
        setattr(rec, field, value)
    db.commit()
    db.refresh(rec)
    return rec


@router.delete("/recurring/{rec_id}")
def delete_recurring(rec_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db.delete(_get_recurring(db, current_user.id, rec_id))
    db.commit()
    return {"status": "success", "message": "Recurrente eliminado."}


@router.post("/recurring/post-due", response_model=PostDueResult)
def post_due_recurring(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Registra cada ocurrencia vencida (next_date <= hoy). Si una cuenta no tiene fondos, se detiene ahí y se reintenta luego."""
    today = date.today()
    posted, skipped = 0, []
    due = db.query(RecurringTransaction).filter(
        RecurringTransaction.user_id == current_user.id,
        RecurringTransaction.is_active == True,
        RecurringTransaction.next_date <= today,
    ).all()
    for rec in due:
        record = record_expense if rec.kind == "expense" else record_income
        for occurrence in occurrences_until(rec.next_date, rec.frequency, today):
            try:
                tx = record(db, current_user.id, rec.account_id, rec.account_name, rec.category,
                            rec.description, money(rec.amount), occurrence)
            except HTTPException as e:
                # ensure_funds valida antes de modificar saldos: no queda nada a medias
                skipped.append(f"{rec.description} ({occurrence.isoformat()})")
                _notify_recurring(db, current_user.id, rec, occurrence, f"⚠️ No se pudo registrar: {rec.description}",
                                  f"{e.detail} Se reintentará en la próxima revisión.", "skip")
                break
            rec.next_date = next_occurrence(occurrence, rec.frequency)
            posted += 1
            verb = "💳 Se cobró" if rec.kind == "expense" else "💰 Recibiste"
            _notify_recurring(db, current_user.id, rec, occurrence, f"{verb}: {rec.description}",
                              f"{money(rec.amount):,.2f} · {tx.account_name} · {occurrence.strftime('%d/%m')}. Registrado automáticamente.", "ok")
    db.commit()
    send_pending_push(db, current_user)
    return PostDueResult(posted=posted, skipped=skipped)


def _notify_recurring(db: Session, user_id: str, rec: RecurringTransaction, occurrence: date, title: str, message: str, kind: str) -> None:
    """Aviso de un recurrente (ej. \"Se cobró: Netflix\"); llega por push. Solo informa, no abre un borrador."""
    add_once(db, user_id=user_id, title=title[:255], message=message[:1000], source="system", target_type="account",
             draft_data="{}", email_message_id=f"recurring-{kind}-{rec.id}-{occurrence.isoformat()}")


# ==========================================
# SAVINGS GOALS
# ==========================================
def _get_goal(db: Session, user_id: str, goal_id: str) -> SavingsGoal:
    goal = db.query(SavingsGoal).filter(SavingsGoal.id == goal_id, SavingsGoal.user_id == user_id).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Meta no encontrada.")
    return goal


@router.get("/goals", response_model=List[GoalResponse])
def list_goals(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return db.query(SavingsGoal).filter(SavingsGoal.user_id == current_user.id).order_by(SavingsGoal.created_at).all()


@router.post("/goals", response_model=GoalResponse, status_code=status.HTTP_201_CREATED)
def create_goal(goal_in: GoalCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    goal = SavingsGoal(user_id=current_user.id, **_updates(goal_in, nullable=frozenset({"target_date"}), partial=False))
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal


@router.put("/goals/{goal_id}", response_model=GoalResponse)
def update_goal(goal_id: str, goal_in: GoalUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    goal = _get_goal(db, current_user.id, goal_id)
    for field, value in _updates(goal_in, nullable=frozenset({"target_date"})).items():
        setattr(goal, field, value)
    db.commit()
    db.refresh(goal)
    return goal


@router.post("/goals/{goal_id}/contribute", response_model=GoalResponse)
def contribute_goal(goal_id: str, contrib: GoalContribution, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    goal = _get_goal(db, current_user.id, goal_id)
    new_saved = money(goal.saved_amount) + money(contrib.amount)
    if new_saved < 0:
        raise HTTPException(status_code=400, detail="No puedes retirar más de lo ahorrado en la meta.")
    goal.saved_amount = new_saved
    db.commit()
    db.refresh(goal)
    return goal


@router.delete("/goals/{goal_id}")
def delete_goal(goal_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db.delete(_get_goal(db, current_user.id, goal_id))
    db.commit()
    return {"status": "success", "message": "Meta eliminada."}


# ==========================================
# INSIGHTS: DISPONIBLE HOY, GASTOS HORMIGA, SUSCRIPCIONES, PAZ MENTAL
# ==========================================
@router.get("/insights", response_model=InsightsResponse)
def get_insights(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Indicadores del periodo actual en la moneda principal del usuario (la más usada en sus cuentas).
    ponytail: transacciones de cuentas en otra moneda se excluyen; para consolidar haría falta tasa de cambio."""
    today = date.today()
    profile = current_user.profile
    start, end = budget_period(today, profile.budget_reset_day if profile else 1)
    days_left = (end - today).days + 1

    accounts = db.query(Account).filter(Account.user_id == current_user.id).all()
    currency = (
        Counter(a.currency for a in accounts).most_common(1)[0][0]
        if accounts else (profile.preferred_currency if profile and profile.preferred_currency else "DOP")
    )

    def in_currency(model):
        return db.query(model).outerjoin(Account, model.account_id == Account.id).filter(
            model.user_id == current_user.id,
            or_(Account.currency == currency, model.account_id.is_(None)),
        )

    income = money(in_currency(Income).filter(Income.date.between(start, end)).with_entities(func.sum(Income.amount)).scalar())
    period_expenses = in_currency(Expense).filter(Expense.date.between(start, end))
    expenses = money(period_expenses.with_entities(func.sum(Expense.amount)).scalar())

    # Gastos fijos que aún caen en este periodo (recurrentes de gasto no asentados)
    recurring = db.query(RecurringTransaction).filter(
        RecurringTransaction.user_id == current_user.id, RecurringTransaction.is_active == True
    ).all()
    fixed_pending = sum(
        (money(r.amount) * len(occurrences_until(r.next_date, r.frequency, end))
         for r in recurring if r.kind == "expense"),
        Decimal("0"),
    )

    goals = db.query(SavingsGoal).filter(SavingsGoal.user_id == current_user.id).all()
    goals_need = sum((goal_monthly_need(g.target_amount, g.saved_amount, g.target_date, today) for g in goals), Decimal("0"))

    # Disponible = dinero líquido (sin tarjetas ni cuentas de ahorro) − fijos pendientes − aporte a metas
    liquid = sum(
        (money(a.balance) for a in accounts
         if a.currency == currency and a.type not in LIABILITY_TYPES and a.type != "savings"),
        Decimal("0"),
    )
    available = max(Decimal("0"), liquid - fixed_pending - goals_need)
    daily = money(available / days_left)

    # Puntaje Paz Mental
    spent_by_category = dict(
        period_expenses.with_entities(func.lower(Expense.category), func.sum(Expense.amount))
        .group_by(func.lower(Expense.category)).all()
    )
    budget_usage = [
        money(spent_by_category.get(b.category.strip().lower())) / money(b.allocated_amount)
        for b in db.query(Budget).filter(Budget.user_id == current_user.id).all() if money(b.allocated_amount) > 0
    ]
    card_usage = [
        max(Decimal("0"), money(a.balance)) / money(a.credit_limit)
        for a in accounts if a.type in LIABILITY_TYPES and money(a.credit_limit) > 0
    ]
    savings_ids = {a.id for a in accounts if a.type == "savings"}
    period_movements = db.query(Movement).filter(
        Movement.user_id == current_user.id, Movement.date.between(start, end)
    ).all()
    savings_categories = {category_name(db, current_user.id, "savings"), category_name(db, current_user.id, "investments")}
    saved = period_savings(period_movements, savings_ids, period_expenses.all(), savings_categories)
    score = peace_score(income, saved, budget_usage, card_usage, daily)

    # Gastos hormiga (últimos 30 días) y suscripciones (recurrentes + detectadas en 120 días)
    recent = [
        Tx(e.description, e.amount, e.date)
        for e in in_currency(Expense).filter(Expense.date >= today - timedelta(days=120)).all()
    ]
    last_30 = [t for t in recent if t.date >= today - timedelta(days=30)]
    hormiga = small_expenses(last_30, SMALL_EXPENSE_THRESHOLD.get(currency, Decimal("10")))

    known = {" ".join(r.description.lower().split()) for r in recurring}
    subscriptions = [
        {"description": r.description, "amount": float(r.amount), "frequency": r.frequency,
         "last_date": None, "source": "recurring"}
        for r in recurring if r.kind == "expense"
    ] + detect_subscriptions(recent, known)

    return InsightsResponse(
        currency=currency,
        period_start=start,
        period_end=end,
        days_left=days_left,
        income_period=float(income),
        expenses_period=float(expenses),
        fixed_pending=float(fixed_pending),
        goals_monthly_need=float(goals_need),
        available_to_spend=float(available),
        daily_allowance=float(daily),
        peace_score=score,
        small_expenses=hormiga,
        subscriptions=subscriptions,
    )


# ==========================================
# CALCULADORA DE QUINCENA: historial de planificaciones (no toca datos financieros)
# ==========================================
def _plan_out(p: PlannerSnapshot, with_data: bool):
    data = json.loads(p.data)
    out = {
        "id": p.id,
        "name": p.name,
        "summary": data.get("summary") or {},
        "created_at": p.created_at,
        "updated_at": p.updated_at,
    }
    if with_data:
        out["data"] = data
    return out


def _serialize_plan(plan_in: PlannerSave) -> str:
    raw = json.dumps(plan_in.data, ensure_ascii=False)
    if len(raw.encode("utf-8")) > MAX_PLAN_BYTES:
        raise HTTPException(status_code=413, detail="La planificación es demasiado grande para guardarla.")
    return raw


def _get_plan(db: Session, user_id: str, plan_id: str) -> PlannerSnapshot:
    plan = db.query(PlannerSnapshot).filter(PlannerSnapshot.id == plan_id, PlannerSnapshot.user_id == user_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Planificación no encontrada.")
    return plan


@router.get("/planner", response_model=List[PlannerSummary])
def list_plans(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    plans = db.query(PlannerSnapshot).filter(PlannerSnapshot.user_id == current_user.id).order_by(PlannerSnapshot.created_at.desc()).limit(100).all()
    return [_plan_out(p, with_data=False) for p in plans]


@router.get("/planner/{plan_id}", response_model=PlannerResponse)
def get_plan(plan_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return _plan_out(_get_plan(db, current_user.id, plan_id), with_data=True)


@router.post("/planner", response_model=PlannerResponse, status_code=status.HTTP_201_CREATED)
def create_plan(plan_in: PlannerSave, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    plan = PlannerSnapshot(user_id=current_user.id, name=plan_in.name.strip(), data=_serialize_plan(plan_in))
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return _plan_out(plan, with_data=True)


@router.put("/planner/{plan_id}", response_model=PlannerResponse)
def update_plan(plan_id: str, plan_in: PlannerSave, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    plan = _get_plan(db, current_user.id, plan_id)
    plan.name = plan_in.name.strip()
    plan.data = _serialize_plan(plan_in)
    db.commit()
    db.refresh(plan)
    return _plan_out(plan, with_data=True)


@router.delete("/planner/{plan_id}")
def delete_plan(plan_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db.delete(_get_plan(db, current_user.id, plan_id))
    db.commit()
    return {"status": "success", "message": "Planificación eliminada."}


# ==========================================
# CALENDARIO DE PAGOS MENSUAL
# ==========================================
RD_OFFSET = timedelta(hours=-4)  # República Dominicana: UTC-4 todo el año
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_DAY_NUM_RE = re.compile(r"\b(\d{1,2})\b")
_MAX_RECURRING_STEPS = 400


def _parse_debt_due_date(raw: str, year: int, month: int, last_day: date) -> Tuple[str, Optional[date]]:
    """Clasifica `due_date` de una deuda: 'scheduled' (con fecha en el mes), 'other_month' o 'unscheduled'."""
    text = str(raw or "").strip().lower()
    if not text:
        return "unscheduled", None
    if _ISO_DATE_RE.fullmatch(text):
        try:
            parsed = date.fromisoformat(text)
        except ValueError:
            return "unscheduled", None
        return ("scheduled", parsed) if (parsed.year == year and parsed.month == month) else ("other_month", None)
    if "fin de mes" in text or "end of month" in text:
        return "scheduled", last_day
    match = _DAY_NUM_RE.search(text)
    if match:
        day = int(match.group(1))
        if 1 <= day <= 31:
            return "scheduled", day_in_month(year, month, day)
    return "unscheduled", None


@router.get("/planning/calendar")
def get_planning_calendar(
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Unifica cortes/vencimientos de tarjetas, recurrentes activos y deudas del mes indicado."""
    today_rd = (datetime.now(timezone.utc) + RD_OFFSET).date()
    y = year if year is not None else today_rd.year
    m = month if month is not None else today_rd.month
    first_day = date(y, m, 1)
    last_day = date(y, m, calendar.monthrange(y, m)[1])
    prev_y, prev_m = (y - 1, 12) if m == 1 else (y, m - 1)

    profile = current_user.profile
    default_currency = (profile.preferred_currency if profile and profile.preferred_currency else "DOP")
    accounts = db.query(Account).filter(Account.user_id == current_user.id).all()
    acc_currency = {a.id: a.currency for a in accounts}
    statements_by_acc = {s["account_id"]: s for s in compute_card_statements(db, current_user.id, today_rd)}

    events: List[dict] = []

    # 1. Tarjetas de crédito (corte y vencimiento)
    for acc in accounts:
        if acc.type != "credit_card" or acc.cutoff_day is None or not (1 <= acc.cutoff_day <= 31):
            continue
        cutoff_this = day_in_month(y, m, acc.cutoff_day)
        events.append({
            "id": f"card-cutoff-{acc.id}-{cutoff_this.isoformat()}",
            "date": cutoff_this.isoformat(),
            "kind": "card_cutoff",
            "direction": "info",
            "title": f"Corte {acc.name}",
            "subtitle": f"Tarjeta · {acc.currency}",
            "amount": None,
            "currency": acc.currency,
            "source_id": acc.id,
        })
        if acc.grace_days is not None:
            cutoff_prev = day_in_month(prev_y, prev_m, acc.cutoff_day)
            stmt = statements_by_acc.get(acc.id)
            for cycle_cutoff in (cutoff_prev, cutoff_this):
                due = cycle_cutoff + timedelta(days=acc.grace_days)
                if first_day <= due <= last_day:
                    if stmt and stmt["last_cutoff_date"] == cycle_cutoff.isoformat():
                        due_amount = stmt["payment_no_interest"]
                    else:
                        due_amount = float(money(acc.balance))
                    events.append({
                        "id": f"card-due-{acc.id}-{due.isoformat()}",
                        "date": due.isoformat(),
                        "kind": "card_due",
                        "direction": "out",
                        "title": f"Pago {acc.name}",
                        "subtitle": f"Tarjeta · {acc.currency}",
                        "amount": due_amount,
                        "currency": acc.currency,
                        "source_id": acc.id,
                    })

    # 2. Transacciones recurrentes activas
    recurring = db.query(RecurringTransaction).filter(
        RecurringTransaction.user_id == current_user.id,
        RecurringTransaction.is_active == True,  # noqa: E712
    ).all()
    for rec in recurring:
        if rec.next_date > last_day:
            continue
        cur_date = rec.next_date
        steps = 0
        cur_code = acc_currency.get(rec.account_id) or default_currency
        is_expense = rec.kind == "expense"
        while cur_date <= last_day and steps < _MAX_RECURRING_STEPS:
            if cur_date >= first_day:
                events.append({
                    "id": f"recurring-{rec.id}-{cur_date.isoformat()}",
                    "date": cur_date.isoformat(),
                    "kind": "recurring_expense" if is_expense else "recurring_income",
                    "direction": "out" if is_expense else "in",
                    "title": rec.description,
                    "subtitle": f"{rec.category} · {rec.account_name or 'Sin cuenta'}",
                    "amount": float(money(rec.amount)),
                    "currency": cur_code,
                    "source_id": rec.id,
                })
            nxt = next_occurrence(cur_date, rec.frequency)
            if nxt <= cur_date:
                break
            cur_date = nxt
            steps += 1

    # 3. Deudas con saldo pendiente y cuota mensual
    debts = db.query(Debt).filter(
        Debt.user_id == current_user.id,
        Debt.remaining_amount > 0,
        Debt.monthly_payment > 0,
    ).all()
    unscheduled_debts: List[dict] = []
    for debt in debts:
        status_kind, due = _parse_debt_due_date(debt.due_date, y, m, last_day)
        if status_kind == "scheduled" and due is not None:
            events.append({
                "id": f"debt-{debt.id}-{due.isoformat()}",
                "date": due.isoformat(),
                "kind": "debt_due",
                "direction": "out",
                "title": f"Cuota {debt.creditor}",
                "subtitle": f"Deuda · {debt.type}",
                "amount": float(money(debt.monthly_payment)),
                "currency": default_currency,
                "source_id": debt.id,
            })
        elif status_kind == "unscheduled":
            unscheduled_debts.append({
                "id": debt.id,
                "creditor": debt.creditor,
                "monthly_payment": float(money(debt.monthly_payment)),
                "due_date": debt.due_date,
            })

    events.sort(key=lambda e: (e["date"], e["kind"], e["title"]))
    expected_expenses = sum(
        (Decimal(str(e["amount"])) for e in events if e["direction"] == "out" and e["amount"] is not None),
        Decimal("0"),
    )
    expected_incomes = sum(
        (Decimal(str(e["amount"])) for e in events if e["direction"] == "in" and e["amount"] is not None),
        Decimal("0"),
    )

    return {
        "year": y,
        "month": m,
        "events": events,
        "unscheduled_debts": unscheduled_debts,
        "totals": {
            "expected_expenses": float(money(expected_expenses)),
            "expected_incomes": float(money(expected_incomes)),
            "net": float(money(expected_incomes - expected_expenses)),
        },
    }
