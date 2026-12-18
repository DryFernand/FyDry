"""Agrega columna receipt_path a expenses para adjuntar foto del recibo.

Revision ID: 0012_expense_receipt
Revises: 0011_merchant_rules
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0012_expense_receipt"
down_revision: Union[str, None] = "0011_merchant_rules"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("expenses", sa.Column("receipt_path", sa.String(length=500), nullable=True))


def downgrade() -> None:
    op.drop_column("expenses", "receipt_path")
