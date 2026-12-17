"""Self-check de Fase 3 (tarjetas sin intereses, calendario mensual, resumen mensual de Camila).
Ejecutar desde backend/: python tests/check_phase3.py
"""
import json
import os
import sys
import tempfile
from datetime import date
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["DATABASE_URL"] = os.environ.get("CHECK_DATABASE_URL") or f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'phase3.db')}"
os.environ["DATABASE_POOLER_URL"] = ""
os.environ["AI_API_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models import User, Account, Expense, Income, PendingNotification  # noqa: E402
from app.services.cards import compute_card_statements  # noqa: E402
from app.services.notify import ensure_monthly_summary  # noqa: E402

API = "/api/v1"

with TestClient(app) as c:
    db = SessionLocal()
    u1 = User(email="p3a@example.com", full_name="Alice", is_verified=True, hashed_password=None)
    u2 = User(email="p3b@example.com", full_name="Bob", is_verified=True, hashed_password=None)
    u_empty = User(email="p3e@example.com", full_name="Empty", is_verified=True, hashed_password=None)
    db.add_all([u1, u2, u_empty])
    db.commit()
    u1_id, u2_id, u_empty_id = u1.id, u2.id, u_empty.id
    H1 = {"Authorization": f"Bearer {create_access_token(u1_id)}"}
    H2 = {"Authorization": f"Bearer {create_access_token(u2_id)}"}
    db.close()

    def post(path, body, headers=H1, expect=None):
        r = c.post(f"{API}{path}", json=body, headers=headers)
        if expect is not None:
            assert r.status_code == expect, (path, r.status_code, r.text)
        return r

    # ==========================================
    # 3.1 TARJETAS SIN INTERESES
    # ==========================================
    # Corte 10, grace 20 -> evaluado el 2026-12-17: last_cutoff=2026-12-10, next_cutoff=2027-01-10, due=2026-12-30
    card_a = post("/accounts", {
        "name": "Visa BHD", "type": "credit_card", "balance": 8000, "credit_limit": 20000,
        "currency": "DOP", "cutoff_day": 10, "grace_days": 20,
    }, H1, 201).json()
    # Sobrepago / cargos posteriores mayores al balance -> clamp a 0
    card_over = post("/accounts", {
        "name": "Mastercard Clamp", "type": "credit_card", "balance": 500, "credit_limit": 10000,
        "currency": "DOP", "cutoff_day": 10, "grace_days": 15,
    }, H1, 201).json()
    # Mes corto (cutoff_day=31 en febrero)
    card_feb = post("/accounts", {
        "name": "Amex 31", "type": "credit_card", "balance": 1200, "credit_limit": 10000,
        "currency": "USD", "cutoff_day": 31, "grace_days": 10,
    }, H1, 201).json()
    # Tarjeta de usuario 2 (aislamiento)
    post("/accounts", {
        "name": "Visa Bob", "type": "credit_card", "balance": 9999, "credit_limit": 20000,
        "currency": "DOP", "cutoff_day": 10, "grace_days": 20,
    }, H2, 201)

    # Insertar cargos/cashback posteriores al corte (2026-12-10) directamente sin alterar el balance ya fijado
    db = SessionLocal()
    db.add_all([
        # Cargo antes del corte: no se resta
        Expense(user_id=u1_id, account_id=card_a["id"], account_name="Visa BHD", category="Comida", description="Antes", amount=1000, date=date(2026, 12, 10)),
        # Cargo posterior al corte: 2000
        Expense(user_id=u1_id, account_id=card_a["id"], account_name="Visa BHD", category="Comida", description="Despues", amount=2000, date=date(2026, 12, 12)),
        # Cashback posterior al corte: 250 -> payment_no_interest = 8000 - 2000 + 250 = 6250
        Income(user_id=u1_id, account_id=card_a["id"], account_name="Visa BHD", category="Cashback", description="CB", amount=250, date=date(2026, 12, 14)),
        # Cargo posterior en card_over mayor que balance (500 - 1500 -> clamp 0)
        Expense(user_id=u1_id, account_id=card_over["id"], account_name="Mastercard Clamp", category="Otros", description="Post", amount=1500, date=date(2026, 12, 15)),
    ])
    db.commit()

    stmts = {s["account_name"]: s for s in compute_card_statements(db, u1_id, date(2026, 12, 17))}
    assert set(stmts.keys()) == {"Visa BHD", "Mastercard Clamp", "Amex 31"}, stmts.keys()
    va = stmts["Visa BHD"]
    assert va["last_cutoff_date"] == "2026-12-10"
    assert va["next_cutoff_date"] == "2027-01-10"
    assert va["due_date"] == "2026-12-30"
    assert va["post_cutoff_charges"] == 2000.0
    assert va["payment_no_interest"] == 6250.0, va

    # Simular pago parcial: balance baja a 3000 -> 3000 - 2000 + 250 = 1250
    acc_a = db.query(Account).filter(Account.id == card_a["id"]).first()
    acc_a.balance = 3000
    db.commit()
    va_partial = next(s for s in compute_card_statements(db, u1_id, date(2026, 12, 17)) if s["account_id"] == card_a["id"])
    assert va_partial["payment_no_interest"] == 1250.0, va_partial

    # Clamp a 0
    vo = stmts["Mastercard Clamp"]
    assert vo["payment_no_interest"] == 0.0, vo

    # Febrero no bisiesto con cutoff_day=31 (2026-02-28)
    vf = next(s for s in compute_card_statements(db, u1_id, date(2026, 3, 5)) if s["account_id"] == card_feb["id"])
    assert vf["last_cutoff_date"] == "2026-02-28", vf
    assert vf["next_cutoff_date"] == "2026-03-31", vf
    assert vf["due_date"] == "2026-03-10", vf
    db.close()

    # Endpoint HTTP y aislamiento
    r_u1 = c.get(f"{API}/accounts/card-statements", headers=H1)
    assert r_u1.status_code == 200 and len(r_u1.json()) == 3, r_u1.text
    r_u2 = c.get(f"{API}/accounts/card-statements", headers=H2)
    assert r_u2.status_code == 200 and [x["account_name"] for x in r_u2.json()] == ["Visa Bob"]

    # ==========================================
    # 3.3 CALENDARIO DE PAGOS MENSUAL
    # ==========================================
    bank1 = post("/accounts", {"name": "Banco Popular", "type": "bank", "balance": 50000, "currency": "DOP"}, H1, 201).json()
    # Tarjeta con corte 25 y grace 20 -> en diciembre 2026, el corte de nov 25 vence el dic 15
    post("/accounts", {
        "name": "Visa FinMes", "type": "credit_card", "balance": 4000, "credit_limit": 20000,
        "currency": "DOP", "cutoff_day": 25, "grace_days": 20,
    }, H1, 201)
    # Recurrente semanal (jueves desde 2026-12-03 -> 3, 10, 17, 24, 31 = 5 ocurrencias)
    post("/recurring", {
        "kind": "expense", "description": "Gimnasio Semanal", "category": "Salud",
        "amount": 500, "account_id": bank1["id"], "frequency": "weekly", "next_date": "2026-12-03",
    }, H1, 201)
    # Recurrente mensual (ingreso salario)
    post("/recurring", {
        "kind": "income", "description": "Salario", "category": "Salario",
        "amount": 30000, "account_id": bank1["id"], "frequency": "monthly", "next_date": "2026-11-15",
    }, H1, 201)
    # Recurrente de otro usuario (aislamiento)
    post("/recurring", {
        "kind": "expense", "description": "Secreto Bob", "category": "Otros",
        "amount": 100, "frequency": "monthly", "next_date": "2026-12-05",
    }, H2, 201)
    # Deuda "Fin de mes" y deuda no parseable
    post("/debts", {"creditor": "Préstamo Auto", "total_amount": 100000, "remaining_amount": 50000, "monthly_payment": 5000, "due_date": "Fin de mes"}, H1, 201)
    post("/debts", {"creditor": "Amigo Juan", "total_amount": 5000, "remaining_amount": 2000, "monthly_payment": 500, "due_date": "Cuando pueda"}, H1, 201)
    # Deuda de otro mes (ISO) -> ni en events ni en unscheduled_debts
    post("/debts", {"creditor": "Impuesto Anual", "total_amount": 3000, "remaining_amount": 3000, "monthly_payment": 3000, "due_date": "2027-03-15"}, H1, 201)

    # Mes inválido -> 422
    assert c.get(f"{API}/planning/calendar?year=2026&month=13", headers=H1).status_code == 422

    cal = c.get(f"{API}/planning/calendar?year=2026&month=12", headers=H1)
    assert cal.status_code == 200, cal.text
    cal_data = cal.json()
    events = cal_data["events"]
    assert all("Secreto Bob" not in e["title"] for e in events)
    # Corte de Visa FinMes (dic 25) y pago del corte anterior nov 25 (dic 15)
    assert any(e["kind"] == "card_cutoff" and e["title"] == "Corte Visa FinMes" and e["date"] == "2026-12-25" and e["amount"] is None for e in events), events
    assert any(e["kind"] == "card_due" and e["title"] == "Pago Visa FinMes" and e["date"] == "2026-12-15" for e in events), events
    # Recurrente semanal: 5 ocurrencias
    gym_events = [e for e in events if e["title"] == "Gimnasio Semanal"]
    assert len(gym_events) == 5, gym_events
    # Recurrente mensual proyectado desde nov 15 -> dic 15
    assert any(e["kind"] == "recurring_income" and e["date"] == "2026-12-15" and e["amount"] == 30000.0 for e in events)
    # Deuda Fin de mes -> dic 31
    assert any(e["kind"] == "debt_due" and e["title"] == "Cuota Préstamo Auto" and e["date"] == "2026-12-31" and e["amount"] == 5000.0 for e in events)
    # Deuda no parseable -> unscheduled_debts (y la de 2027-03-15 no aparece ahí)
    assert [d["creditor"] for d in cal_data["unscheduled_debts"]] == ["Amigo Juan"], cal_data["unscheduled_debts"]
    # Ordenamiento y totales consistentes
    assert events == sorted(events, key=lambda e: (e["date"], e["kind"], e["title"]))
    assert cal_data["totals"]["expected_incomes"] == 30000.0
    assert cal_data["totals"]["net"] == round(cal_data["totals"]["expected_incomes"] - cal_data["totals"]["expected_expenses"], 2)

    # ==========================================
    # 3.4 RESUMEN DEL MES DE CAMILA
    # ==========================================
    db = SessionLocal()
    u_empty_obj = db.query(User).filter(User.id == u_empty_id).first()
    u1_obj = db.query(User).filter(User.id == u1_id).first()

    # Día 10 no crea nada
    assert ensure_monthly_summary(db, u1_obj, date(2027, 1, 10)) is False
    # Día 1 con usuario vacío no crea nada
    assert ensure_monthly_summary(db, u_empty_obj, date(2027, 1, 1)) is False

    # Gastos en nov y dic 2026 para u1 (subida en Netflix y en categoría Entretenimiento)
    db.add_all([
        Expense(user_id=u1_id, account_id=bank1["id"], account_name="Banco Popular", category="Entretenimiento", description="NETFLIX *1111", amount=500, date=date(2026, 11, 10)),
        Expense(user_id=u1_id, account_id=bank1["id"], account_name="Banco Popular", category="Entretenimiento", description="Netflix 9999", amount=800, date=date(2026, 12, 10)),
        Income(user_id=u1_id, account_id=bank1["id"], account_name="Banco Popular", category="Salario", description="Nomina", amount=40000, date=date(2026, 12, 15)),
    ])
    db.commit()

    # Día 1 crea 1 notificación; segunda llamada es idempotente
    with patch("app.core.config.settings.AI_API_KEY", ""):
        assert ensure_monthly_summary(db, u1_obj, date(2027, 1, 1)) is True
        db.commit()
        assert ensure_monthly_summary(db, u1_obj, date(2027, 1, 1)) is False

    rows = db.query(PendingNotification).filter(
        PendingNotification.user_id == u1_id,
        PendingNotification.email_message_id == "monthly-summary-2026-12",
    ).all()
    assert len(rows) == 1
    assert "Camila" in rows[0].title and "*" not in rows[0].message and len(rows[0].message) <= 900
    assert "Entretenimiento" in rows[0].message and "Netflix" in rows[0].message
    draft = json.loads(rows[0].draft_data)
    assert draft["month"] == "2026-12" and draft["total_incomes"] == 40250.0, draft

    # Día 3 (fallback) también funciona si no existía (probando con u2)
    u2_obj = db.query(User).filter(User.id == u2_id).first()
    db.add(Expense(user_id=u2_id, account_name="Efectivo", category="Comida", description="Almuerzo", amount=350, date=date(2026, 12, 20)))
    db.commit()
    with patch("app.core.config.settings.AI_API_KEY", ""):
        assert ensure_monthly_summary(db, u2_obj, date(2027, 1, 3)) is True
        db.commit()
    db.close()

print("OK: checks fase 3 pasaron")
