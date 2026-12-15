"""Notificaciones sin duplicados: una por usuario y clave (correo de Gmail o alerta del día).

El teléfono y la PC podían generar la misma notificación a la vez. Se borran los duplicados que ya
existen (se conserva la copia ya procesada, descartada o leída) y se agrega un índice único.
Además, de cada alerta repetida en varios días queda activa solo la más reciente.

Revision ID: 0009_unique_notifications
Revises: 0008_gmail_sync
"""
from collections import defaultdict
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0009_unique_notifications"
down_revision: Union[str, None] = "0008_gmail_sync"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    rows = conn.execute(sa.text(
        "SELECT id, user_id, email_message_id, is_processed, is_dismissed, is_read, created_at "
        "FROM pending_notifications WHERE email_message_id IS NOT NULL"
    )).mappings().all()
    groups = defaultdict(list)
    for r in rows:
        groups[(r["user_id"], r["email_message_id"])].append(r)
    drop = []
    for copies in groups.values():
        if len(copies) < 2:
            continue
        # Se queda la que el usuario ya atendió (así no vuelve a aparecer); si no, la más antigua
        keep = min(copies, key=lambda r: (not r["is_processed"], not r["is_dismissed"], not r["is_read"],
                                           str(r["created_at"] or "")))
        drop.extend(r["id"] for r in copies if r["id"] != keep["id"])
    for i in range(0, len(drop), 500):
        conn.execute(sa.text("DELETE FROM pending_notifications WHERE id IN :ids").bindparams(
            sa.bindparam("ids", expanding=True)), {"ids": drop[i:i + 500]})

    op.create_index("uq_pending_notifications_user_msg", "pending_notifications",
                    ["user_id", "email_message_id"], unique=True)

    # La misma alerta repetida día tras día (clave "alert-<regla>-AAAA-MM-DD"): queda visible solo la más
    # reciente de cada regla; las anteriores se marcan como descartadas (no se borran)
    active = conn.execute(sa.text(
        "SELECT id, user_id, email_message_id, created_at FROM pending_notifications "
        "WHERE email_message_id LIKE 'alert-%' AND is_dismissed = :no AND is_processed = :no"
    ), {"no": False}).mappings().all()
    by_rule = defaultdict(list)
    for r in active:
        by_rule[(r["user_id"], r["email_message_id"][:-11])].append(r)
    old = []
    for copies in by_rule.values():
        newest = max(copies, key=lambda r: (r["email_message_id"][-10:], str(r["created_at"] or "")))
        old.extend(r["id"] for r in copies if r["id"] != newest["id"])
    for i in range(0, len(old), 500):
        conn.execute(sa.text(
            "UPDATE pending_notifications SET is_dismissed = :yes, is_read = :yes WHERE id IN :ids"
        ).bindparams(sa.bindparam("ids", expanding=True)), {"yes": True, "ids": old[i:i + 500]})


def downgrade() -> None:
    op.drop_index("uq_pending_notifications_user_msg", table_name="pending_notifications")
