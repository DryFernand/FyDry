"""Búsqueda global en gastos, ingresos y traspasos del usuario autenticado."""
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.financial import Expense, Income, Movement
from app.models.user import User
from app.schemas.financial import MAX_AMOUNT
from app.services.ledger import money

router = APIRouter()

AMOUNT_RE = re.compile(r"^\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^\d+(?:\.\d+)?$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class SearchResultItem(BaseModel):
    id: str
    kind: str
    title: str
    subtitle: str
    amount: float
    date: str
    category: Optional[str] = None
    account_name: Optional[str] = None


class SearchResponse(BaseModel):
    results: List[SearchResultItem]


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _parse_amount(text: str) -> Optional[Decimal]:
    compact = text.replace(" ", "")
    if not AMOUNT_RE.fullmatch(compact):
        return None
    try:
        value = Decimal(compact.replace(",", ""))
    except InvalidOperation:
        return None
    if not value.is_finite() or value <= 0 or value > MAX_AMOUNT:
        return None
    return money(value)


def _parse_date(text: str) -> Optional[date]:
    if not DATE_RE.fullmatch(text):
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


@router.get("/search", response_model=SearchResponse)
def global_search(
    q: str = Query("", max_length=120),
    limit: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Busca por texto, monto exacto o fecha (YYYY-MM-DD) en gastos, ingresos y movimientos."""
    term = q.strip()
    if not term:
        return {"results": []}

    pattern = f"%{_escape_like(term)}%"
    parsed_amount = _parse_amount(term)
    parsed_date = _parse_date(term)

    def _query(model, text_cols):
        conditions = [col.ilike(pattern, escape="\\") for col in text_cols]
        if parsed_amount is not None:
            conditions.append(model.amount == parsed_amount)
        if parsed_date is not None:
            conditions.append(model.date == parsed_date)
        return (
            db.query(model)
            .filter(model.user_id == current_user.id, or_(*conditions))
            .order_by(model.date.desc(), model.created_at.desc())
            .limit(limit)
            .all()
        )

    combined = []
    for row in _query(Expense, (Expense.description, Expense.category, Expense.account_name)):
        combined.append((
            row.date,
            row.created_at or datetime.min,
            SearchResultItem(
                id=row.id,
                kind="expense",
                title=row.description,
                subtitle=f"{row.category} · {row.account_name}",
                amount=float(row.amount),
                date=row.date.isoformat(),
                category=row.category,
                account_name=row.account_name,
            ),
        ))

    for row in _query(Income, (Income.description, Income.category, Income.account_name)):
        combined.append((
            row.date,
            row.created_at or datetime.min,
            SearchResultItem(
                id=row.id,
                kind="income",
                title=row.description,
                subtitle=f"{row.category} · {row.account_name}",
                amount=float(row.amount),
                date=row.date.isoformat(),
                category=row.category,
                account_name=row.account_name,
            ),
        ))

    for row in _query(Movement, (Movement.description, Movement.from_account_name, Movement.to_account_name)):
        combined.append((
            row.date,
            row.created_at or datetime.min,
            SearchResultItem(
                id=row.id,
                kind="movement",
                title=row.description,
                subtitle=f"{row.from_account_name} -> {row.to_account_name}",
                amount=float(row.amount),
                date=row.date.isoformat(),
                category=None,
                account_name=row.from_account_name,
            ),
        ))

    combined.sort(key=lambda entry: (entry[0], entry[1]), reverse=True)
    return {"results": [item for _, _, item in combined[:limit]]}
