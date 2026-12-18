"""client_id en gastos, ingresos y traspasos: la cola sin conexión puede reenviar sin duplicar.

Revision ID: 0013_offline_client_ids
Revises: 0012_expense_receipt
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0013_offline_client_ids"
down_revision: Union[str, None] = "0012_expense_receipt"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("expenses", "incomes", "movements")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(table, sa.Column("client_id", sa.String(length=64), nullable=True))
        # NULL no choca con NULL: los registros viejos y los creados en línea no se ven afectados
        op.create_index(f"uq_{table}_user_client", table, ["user_id", "client_id"], unique=True)


def downgrade() -> None:
    for table in TABLES:
        op.drop_index(f"uq_{table}_user_client", table_name=table)
        op.drop_column(table, "client_id")
