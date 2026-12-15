"""Notificaciones push: suscripciones por dispositivo y marca de envío en cada notificación.

Revision ID: 0010_push_notifications
Revises: 0009_unique_notifications
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0010_push_notifications"
down_revision: Union[str, None] = "0009_unique_notifications"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "push_subscriptions",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("endpoint", sa.String(length=1000), nullable=False, unique=True),
        sa.Column("p256dh", sa.String(length=255), nullable=False),
        sa.Column("auth", sa.String(length=255), nullable=False),
        sa.Column("user_agent", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_push_subscriptions_user_id", "push_subscriptions", ["user_id"])
    op.add_column("pending_notifications", sa.Column("pushed_at", sa.DateTime(), nullable=True))
    # Las que ya existen no se envían: al activar push solo llegan las nuevas
    op.execute("UPDATE pending_notifications SET pushed_at = created_at")


def downgrade() -> None:
    op.drop_column("pending_notifications", "pushed_at")
    op.drop_index("ix_push_subscriptions_user_id", table_name="push_subscriptions")
    op.drop_table("push_subscriptions")
