"""Lectura real de Gmail: refresh token cifrado y último error de la sincronización.

Revision ID: 0008_gmail_sync
Revises: 0007_sync_account_names
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0008_gmail_sync"
down_revision: Union[str, None] = "0007_sync_account_names"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("email_integrations", sa.Column("refresh_token", sa.Text(), nullable=True))
    op.add_column("email_integrations", sa.Column("last_error", sa.String(length=500), nullable=True))


def downgrade() -> None:
    op.drop_column("email_integrations", "last_error")
    op.drop_column("email_integrations", "refresh_token")
