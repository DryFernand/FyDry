"""Reglas de categorización aprendidas por comercio.

Revision ID: 0011_merchant_rules
Revises: 0010_push_notifications
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0011_merchant_rules"
down_revision: Union[str, None] = "0010_push_notifications"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "merchant_rules",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("merchant_key", sa.String(length=120), nullable=False),
        sa.Column("category", sa.String(length=100), nullable=False),
        sa.Column("kind", sa.String(length=10), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_merchant_rules_user_id", "merchant_rules", ["user_id"])
    op.create_index(
        "uq_merchant_rules_user_merchant_kind",
        "merchant_rules",
        ["user_id", "merchant_key", "kind"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("uq_merchant_rules_user_merchant_kind", table_name="merchant_rules")
    op.drop_index("ix_merchant_rules_user_id", table_name="merchant_rules")
    op.drop_table("merchant_rules")
