"""Self-check: la cola sin conexión puede reenviar un registro sin duplicarlo. Ejecutar desde backend/: python tests/check_offline.py"""
import os
import sys
import tempfile
import uuid
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["DATABASE_URL"] = os.environ.get("CHECK_DATABASE_URL") or f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'offline.db')}"
os.environ["DATABASE_POOLER_URL"] = ""

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.exc import IntegrityError  # noqa: E402
from app.main import app  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models import User  # noqa: E402
from app.models.financial import Expense  # noqa: E402

assert os.environ["DATABASE_URL"].startswith("sqlite"), "las pruebas locales deben usar SQLite"
API = "/api/v1"


def make_user(email):
    db = SessionLocal()
    u = User(email=email, full_name="O", is_verified=True)
    db.add(u)
    db.commit()
    headers, uid = {"Authorization": f"Bearer {create_access_token(u.id)}"}, u.id
    db.close()
    return headers, uid


with TestClient(app) as c:
    H, uid = make_user("offline@example.com")
    H2, _ = make_user("offline2@example.com")

    def req(method, path, body=None, expect=None, headers=H):
        r = c.request(method, f"{API}{path}", json=body, headers=headers)
        if expect:
            assert r.status_code == expect, (method, path, r.status_code, r.text)
        return r.json()

    def bal(acc_id):
        return next(a["balance"] for a in req("GET", "/accounts") if a["id"] == acc_id)

    bank = req("POST", "/accounts", {"name": "BHD", "type": "bank", "balance": 1000}, 201)
    save = req("POST", "/accounts", {"name": "Ahorro", "type": "savings", "balance": 0}, 201)
    cid = str(uuid.uuid4())
    exp = {"category": "Otros Gastos", "description": "colmado", "amount": 150, "date": "2026-12-18",
           "account_id": bank["id"], "client_id": cid}

    # 1. Mismo gasto enviado 3 veces (corte a mitad del envío): se crea y cobra una sola vez
    first = req("POST", "/expenses", exp, 201)
    for _ in range(2):
        again = req("POST", "/expenses", exp, 201)
        assert again["id"] == first["id"], (again, first)
    assert len(req("GET", "/expenses")) == 1 and bal(bank["id"]) == 850, bal(bank["id"])

    # 2. Ingreso y traspaso igual
    inc = {"category": "Otros Ingresos", "description": "venta", "amount": 100, "date": "2026-12-18",
           "account_id": bank["id"], "client_id": str(uuid.uuid4())}
    a, b = req("POST", "/incomes", inc, 201), req("POST", "/incomes", inc, 201)
    assert a["id"] == b["id"] and len(req("GET", "/incomes")) == 1 and bal(bank["id"]) == 950
    mov = {"from_account_id": bank["id"], "to_account_id": save["id"], "amount": 50, "date": "2026-12-18",
           "client_id": str(uuid.uuid4())}
    a, b = req("POST", "/movements", mov, 201), req("POST", "/movements", mov, 201)
    assert a["id"] == b["id"] and len(req("GET", "/movements")) == 1 and bal(bank["id"]) == 900 and bal(save["id"]) == 50

    # 3. Sin client_id (la app en línea) se comporta como siempre: cada envío es un registro nuevo
    plain = {k: v for k, v in exp.items() if k != "client_id"}
    req("POST", "/expenses", plain, 201)
    req("POST", "/expenses", plain, 201)
    assert len(req("GET", "/expenses")) == 3 and bal(bank["id"]) == 600

    # 4. El client_id es por usuario: otro usuario con el mismo id no recibe el gasto ajeno
    bank2 = req("POST", "/accounts", {"name": "Popular", "type": "bank", "balance": 500}, 201, headers=H2)
    other = req("POST", "/expenses", {**exp, "account_id": bank2["id"]}, 201, headers=H2)
    assert other["id"] != first["id"] and len(req("GET", "/expenses", headers=H2)) == 1

    # 5. Rechazo real (sin fondos) no queda guardado: el reintento vuelve a fallar con el motivo
    broke = {**exp, "amount": 99999, "client_id": str(uuid.uuid4())}
    for _ in range(2):
        r = c.post(f"{API}/expenses", json=broke, headers=H)
        assert 400 <= r.status_code < 500, (r.status_code, r.text)
    assert len(req("GET", "/expenses")) == 3

    # 6. La base misma impide el duplicado aunque dos envíos lleguen a la vez
    db = SessionLocal()
    db.add(Expense(user_id=uid, account_name="BHD", category="Otros Gastos", description="x", amount=1,
                   date=date(2026, 12, 18),
                   client_id=cid))
    try:
        db.commit()
        raise AssertionError("el índice único no impidió el duplicado")
    except IntegrityError:
        db.rollback()
    db.close()

print("check_offline OK")
