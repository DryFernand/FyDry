"""Self-check de notificaciones: sin duplicados entre dispositivos y "borrar todas".
Ejecutar desde backend/: python tests/check_notifications.py"""
import importlib.util
import os
import sys
import tempfile
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["DATABASE_URL"] = os.environ.get("CHECK_DATABASE_URL") or f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'notif.db')}"
os.environ["DATABASE_POOLER_URL"] = ""

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from app.main import app  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models import User  # noqa: E402
from app.models.financial import PendingNotification  # noqa: E402
from app.api.v1.endpoints.notifications import _add_once  # noqa: E402

API = "/api/v1"
TODAY = date.today()

with TestClient(app) as c:
    db = SessionLocal()
    user = User(email="n@example.com", full_name="N", is_verified=True)
    db.add(user)
    db.commit()
    uid = user.id
    H = {"Authorization": f"Bearer {create_access_token(uid)}"}
    db.close()

    def req(method, path, body=None, expect=None):
        r = c.request(method, f"{API}{path}", json=body, headers=H)
        if expect:
            assert r.status_code == expect, (method, path, r.status_code, r.text)
        return r.json()

    def rows(key_like):
        db = SessionLocal()
        found = db.query(PendingNotification).filter(PendingNotification.user_id == uid,
                                                     PendingNotification.email_message_id.like(key_like)).all()
        db.close()
        return found

    # 1. Dos dispositivos crean la misma notificación a la vez: solo queda una
    db = SessionLocal()
    values = dict(user_id=uid, title="Gasto detectado", message="RD$ 1", source="gmail", target_type="expense",
                  draft_data="{}", email_message_id="gmail-msg-1")
    assert _add_once(db, **values) is True
    assert _add_once(db, **values) is False
    db.commit()
    db.close()
    assert len(rows("gmail-msg-1")) == 1

    # 2. Presupuesto al 90%: una alerta; pedirla varias veces (teléfono y PC) no la duplica
    acc = req("POST", "/accounts", {"name": "Banco", "type": "bank", "balance": 1000}, 201)
    budget = req("POST", "/budgets", {"category": "Comida", "allocated_amount": 100}, 201)
    req("POST", "/expenses", {"account_id": acc["id"], "category": "Comida", "description": "x", "amount": 90,
                              "date": TODAY.isoformat()}, 201)
    for _ in range(3):
        req("POST", "/notifications/check-alerts", expect=200)
    rule = f"alert-budget80-{budget['id']}"
    assert len(rows(f"{rule}-%")) == 1

    # 3. Si la de ayer sigue sin atender, hoy no se crea otra igual
    db = SessionLocal()
    today_row = db.query(PendingNotification).filter(PendingNotification.email_message_id == f"{rule}-{TODAY.isoformat()}").first()
    today_row.email_message_id = f"{rule}-{(TODAY - timedelta(days=1)).isoformat()}"  # simula que se creó ayer
    yesterday_id = today_row.id
    db.commit()
    db.close()
    req("POST", "/notifications/check-alerts", expect=200)
    assert len(rows(f"{rule}-%")) == 1
    # Descartada la de ayer, hoy sí vuelve a avisar (la condición sigue)
    req("DELETE", f"/notifications/{yesterday_id}", expect=200)
    req("POST", "/notifications/check-alerts", expect=200)
    assert len(rows(f"{rule}-{TODAY.isoformat()}")) == 1

    # 4. Borrar todas: descarta las activas y los borradores de correo no reaparecen
    assert len(req("GET", "/notifications", expect=200)) == 2
    assert req("POST", "/notifications/clear", expect=200)["cleared"] == 2
    assert req("GET", "/notifications", expect=200) == []
    db = SessionLocal()
    assert _add_once(db, **values) is False  # el mismo correo no vuelve a crear borrador
    db.commit()
    db.close()
    assert req("POST", "/notifications/clear", expect=200)["cleared"] == 0

# 5. La migración 0009 limpia los duplicados que ya existen, conservando la copia ya atendida
engine = create_engine(f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'mig.db')}")
with engine.begin() as conn:
    conn.execute(text("CREATE TABLE pending_notifications (id TEXT PRIMARY KEY, user_id TEXT, email_message_id TEXT, "
                      "is_processed BOOLEAN, is_dismissed BOOLEAN, is_read BOOLEAN, created_at TEXT)"))
    conn.execute(text("INSERT INTO pending_notifications VALUES "
                      "('a','u1','m1',0,0,0,'2026-12-01'), ('b','u1','m1',0,1,1,'2026-12-02'), ('c','u1','m1',0,0,0,'2026-12-03'),"
                      "('d','u1','m2',0,0,0,'2026-12-05'), ('e','u1','m2',0,0,0,'2026-12-04'), ('f','u2','m1',0,0,0,'2026-12-01'),"
                      "('g','u1',NULL,0,0,0,'2026-12-01'), ('h','u1',NULL,0,0,0,'2026-12-01'),"
                      # La misma alerta en tres días + otra regla con una sola copia
                      "('r1','u1','alert-budget80-b1-2026-12-01',0,0,0,'2026-12-01'),"
                      "('r2','u1','alert-budget80-b1-2026-12-03',0,0,0,'2026-12-03'),"
                      "('r3','u1','alert-budget80-b1-2026-12-02',0,0,0,'2026-12-02'),"
                      "('s1','u1','alert-minbal-a1-2026-12-02',0,0,0,'2026-12-02')"))
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "alembic", "versions", "0009_unique_notifications.py")
    spec = importlib.util.spec_from_file_location("m0009", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    migration.op = type("Op", (), {
        "get_bind": staticmethod(lambda: conn),
        "create_index": staticmethod(lambda name, table, cols, unique: conn.execute(
            text(f"CREATE UNIQUE INDEX {name} ON {table} ({', '.join(cols)})"))),
    })
    migration.upgrade()
    kept = sorted(r[0] for r in conn.execute(text("SELECT id FROM pending_notifications WHERE id NOT LIKE 'r%' AND id NOT LIKE 's%'")))
    visible_alerts = sorted(r[0] for r in conn.execute(text(
        "SELECT id FROM pending_notifications WHERE email_message_id LIKE 'alert-%' AND is_dismissed = 0")))
    alert_rows = conn.execute(text("SELECT count(*) FROM pending_notifications WHERE email_message_id LIKE 'alert-%'")).scalar()
assert kept == ["b", "e", "f", "g", "h"], kept  # m1: la descartada; m2: la más antigua; sin clave: intactas
assert visible_alerts == ["r2", "s1"], visible_alerts  # de cada regla, solo la más reciente sigue visible
assert alert_rows == 4  # las viejas se descartan, no se borran

print("OK: checks de notificaciones pasaron")
