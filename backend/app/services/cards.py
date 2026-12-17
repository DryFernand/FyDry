"""Cálculos de corte y pago para no generar intereses en tarjetas de crédito."""
import calendar
from datetime import date, timedelta
from decimal import Decimal
from typing import List

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.financial import Account, Expense, Income
from app.services.ledger import money


def day_in_month(year: int, month: int, day: int) -> date:
    """Devuelve la fecha del día `day` acotada al último día válido de (year, month)."""
    clamped = min(max(int(day), 1), calendar.monthrange(year, month)[1])
    return date(year, month, clamped)


def last_cutoff_date(today: date, cutoff_day: int) -> date:
    """Fecha de corte más reciente (igual o anterior a `today`)."""
    this_month = day_in_month(today.year, today.month, cutoff_day)
    if this_month <= today:
        return this_month
    prev_year, prev_month = (today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1)
    return day_in_month(prev_year, prev_month, cutoff_day)


def next_cutoff_date(cutoff: date, cutoff_day: int) -> date:
    """Fecha de corte del mes siguiente a `cutoff`."""
    next_year, next_month = (cutoff.year + 1, 1) if cutoff.month == 12 else (cutoff.year, cutoff.month + 1)
    return day_in_month(next_year, next_month, cutoff_day)


def compute_card_statements(db: Session, user_id: str, today: date) -> List[dict]:
    """Calcula el resumen de corte y pago sin intereses para las tarjetas de crédito del usuario."""
    cards = (
        db.query(Account)
        .filter(
            Account.user_id == user_id,
            Account.type == "credit_card",
            Account.cutoff_day.isnot(None),
            Account.cutoff_day >= 1,
            Account.cutoff_day <= 31,
        )
        .order_by(Account.created_at)
        .all()
    )

    statements: List[dict] = []
    for account in cards:
        cutoff = last_cutoff_date(today, account.cutoff_day)
        next_cutoff = next_cutoff_date(cutoff, account.cutoff_day)
        due_date = cutoff + timedelta(days=account.grace_days) if account.grace_days is not None else None
        balance_now = money(account.balance)

        post_charges = money(
            db.query(func.sum(Expense.amount))
            .filter(Expense.user_id == user_id, Expense.account_id == account.id, Expense.date > cutoff)
            .scalar()
        )
        post_cashback = money(
            db.query(func.sum(Income.amount))
            .filter(Income.user_id == user_id, Income.account_id == account.id, Income.date > cutoff)
            .scalar()
        )
        payment_no_interest = money(max(Decimal("0"), min(balance_now, balance_now - post_charges + post_cashback)))

        statements.append({
            "account_id": account.id,
            "account_name": account.name,
            "currency": account.currency,
            "current_balance": float(balance_now),
            "last_cutoff_date": cutoff.isoformat(),
            "next_cutoff_date": next_cutoff.isoformat(),
            "due_date": due_date.isoformat() if due_date else None,
            "grace_days": account.grace_days,
            "post_cutoff_charges": float(post_charges),
            "payment_no_interest": float(payment_no_interest),
        })

    return statements
