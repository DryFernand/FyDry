"""Self-check de Fase 2 (búsqueda global, aprobación de borradores Gmail, reglas por comercio).
Ejecutar desde backend/: python tests/check_phase2.py
"""
import json
import os
import sys
import tempfile
from datetime import date, timedelta
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["DATABASE_URL"] = os.environ.get("CHECK_DATABASE_URL") or f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'phase2.db')}"
os.environ["DATABASE_POOLER_URL"] = ""

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models import User, PendingNotification, EmailIntegration  # noqa: E402
from app.services.merchant_rules import normalize_merchant, find_merchant_rule  # noqa: E402

API = "/api/v1"
today = date.today()
today_iso = today.isoformat()
yesterday_iso = (today - timedelta(days=1)).isoformat()

with TestClient(app) as c:
    db = SessionLocal()
    u1 = User(email="p2a@example.com", full_name="Alice", is_verified=True, hashed_password=None)
    u2 = User(email="p2b@example.com", full_name="Bob", is_verified=True, hashed_password=None)
    db.add_all([u1, u2])
    db.commit()
    u1_id, u2_id = u1.id, u2.id
    H1 = {"Authorization": f"Bearer {create_access_token(u1_id)}"}
    H2 = {"Authorization": f"Bearer {create_access_token(u2_id)}"}
    db.close()

    def post(path, body, headers=H1, expect=None):
        r = c.post(f"{API}{path}", json=body, headers=headers)
        if expect is not None:
            assert r.status_code == expect, (path, r.status_code, r.text)
        return r

    def bal(acc_id, headers=H1):
        return next(a["balance"] for a in c.get(f"{API}/accounts", headers=headers).json() if a["id"] == acc_id)

    # Cuentas base
    bank1 = post("/accounts", {"name": "Banco Popular", "type": "bank", "balance": 5000, "currency": "DOP"}, H1, 201).json()
    save1 = post("/accounts", {"name": "Ahorro Meta", "type": "savings", "balance": 1000, "currency": "DOP"}, H1, 201).json()
    card1 = post("/accounts", {"name": "Visa BHD", "type": "credit_card", "balance": 0, "credit_limit": 2000, "card_number": "4111-****-****-1234"}, H1, 201).json()
    bank2 = post("/accounts", {"name": "Banco Bob", "type": "bank", "balance": 9000, "currency": "DOP"}, H2, 201).json()

    # ==========================================
    # 2.2 BÚSQUEDA GLOBAL
    # ==========================================
    exp = post("/expenses", {
        "account_id": bank1["id"], "category": "Supermercado", "description": "Supermercado Nacional",
        "amount": 1500.50, "date": yesterday_iso,
    }, H1, 201).json()
    post("/expenses", {
        "account_id": bank1["id"], "category": "Otros", "description": "Descuento 100% especial",
        "amount": 75, "date": yesterday_iso,
    }, H1, 201)
    inc = post("/incomes", {
        "account_id": bank1["id"], "category": "Salario", "description": "Nomina Quincenal",
        "amount": 25000, "date": today_iso,
    }, H1, 201).json()
    mov = post("/movements", {
        "from_account_id": bank1["id"], "to_account_id": save1["id"],
        "amount": 300, "description": "Aporte mensual", "date": today_iso,
    }, H1, 201).json()
    # Registro de usuario 2 con mismo texto/monto/fecha (aislamiento)
    post("/expenses", {
        "account_id": bank2["id"], "category": "Supermercado", "description": "Supermercado Nacional Secreto",
        "amount": 1500.50, "date": today_iso,
    }, H2, 201)

    # Vacío
    assert c.get(f"{API}/search?q=   ", headers=H1).json() == {"results": []}
    # Por texto
    res_txt = c.get(f"{API}/search?q=Nacional", headers=H1).json()["results"]
    assert len(res_txt) == 1 and res_txt[0]["id"] == exp["id"] and res_txt[0]["kind"] == "expense"
    assert res_txt[0]["subtitle"] == "Supermercado · Banco Popular"
    # Por monto exacto con separador de miles
    res_amt = c.get(f"{API}/search?q=1,500.50", headers=H1).json()["results"]
    assert [r["id"] for r in res_amt] == [exp["id"]]
    # Por fecha YYYY-MM-DD
    res_dt = c.get(f"{API}/search?q={today_iso}", headers=H1).json()["results"]
    assert {r["id"] for r in res_dt} == {inc["id"], mov["id"]}
    # Escape de %: no debe devolver todo, solo el que contiene '%' literal
    res_pct = c.get(f"{API}/search?q=%25", headers=H1).json()["results"]
    assert len(res_pct) == 1 and "100%" in res_pct[0]["title"], res_pct
    # Aislamiento entre usuarios
    res_u2 = c.get(f"{API}/search?q=Nomina", headers=H2).json()["results"]
    assert res_u2 == []
    # Límite y movimiento subtitle
    res_mov = c.get(f"{API}/search?q=Aporte", headers=H1).json()["results"]
    assert len(res_mov) == 1 and res_mov[0]["subtitle"] == "Banco Popular -> Ahorro Meta" and res_mov[0]["category"] is None
    assert c.get(f"{API}/search?q=a&limit=100", headers=H1).status_code == 422

    # ==========================================
    # 2.3 APROBAR BORRADORES DE GMAIL
    # ==========================================
    db = SessionLocal()
    n_ok = PendingNotification(
        user_id=u1_id, title="Gasto detectado: Farmacia", message="RD$ 200.00",
        source="gmail", target_type="expense", email_message_id="g-ok",
        draft_data=json.dumps({
            "amount": 200, "description": "Farmacia Carol", "category": "Salud",
            "date": today_iso, "from_account_name": "Banco Popular",
        }),
    )
    n_bad_missing = PendingNotification(
        user_id=u1_id, title="Sin cuenta", message="RD$ 100.00",
        source="gmail", target_type="expense", email_message_id="g-missing",
        draft_data=json.dumps({"amount": 100, "description": "Tienda", "category": "Otros"}),
    )
    n_sys = PendingNotification(
        user_id=u1_id, title="Alerta", message="Sistema",
        source="system", target_type="budget", email_message_id="sys-1", draft_data="{}",
    )
    n_batch_ok = PendingNotification(
        user_id=u1_id, title="Ingreso", message="RD$ 500.00",
        source="gmail", target_type="income", email_message_id="g-batch-ok",
        draft_data=json.dumps({
            "amount": 500, "description": "Reembolso", "category": "Otros Ingresos",
            "date": today_iso, "to_account_name": "Ahorro Meta",
        }),
    )
    n_batch_bad = PendingNotification(
        user_id=u1_id, title="Sin fondos", message="RD$ 999999",
        source="gmail", target_type="expense", email_message_id="g-batch-bad",
        draft_data=json.dumps({
            "amount": 999999, "description": "Yate", "category": "Otros",
            "date": today_iso, "from_account_name": "Banco Popular",
        }),
    )
    n_u2 = PendingNotification(
        user_id=u2_id, title="Ajeno", message="RD$ 50",
        source="gmail", target_type="expense", email_message_id="g-u2",
        draft_data=json.dumps({
            "amount": 50, "description": "Cafe", "category": "Otros", "from_account_name": "Banco Bob",
        }),
    )
    n_tiny = PendingNotification(
        user_id=u1_id, title="Monto diminuto", message="RD$ 0.001",
        source="gmail", target_type="expense", email_message_id="g-tiny",
        draft_data=json.dumps({
            "amount": 0.001, "description": "Centavo", "category": "Otros",
            "date": today_iso, "from_account_name": "Banco Popular",
        }),
    )
    db.add_all([n_ok, n_bad_missing, n_sys, n_batch_ok, n_batch_bad, n_u2, n_tiny])
    db.commit()
    ids = {k: v.id for k, v in [
        ("ok", n_ok), ("missing", n_bad_missing), ("sys", n_sys),
        ("batch_ok", n_batch_ok), ("batch_bad", n_batch_bad), ("u2", n_u2), ("tiny", n_tiny),
    ]}
    db.close()

    before_bank1 = bal(bank1["id"], H1)
    r = c.post(f"{API}/notifications/{ids['ok']}/approve", headers=H1)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "approved" and body["kind"] == "expense" and body["created_id"]
    assert body["notification"]["is_processed"] is True and body["notification"]["is_read"] is True
    assert bal(bank1["id"], H1) == round(before_bank1 - 200, 2)

    # Ya procesado -> 400; incompleto -> 400; alerta sistema -> 400; monto 0.001 -> 400; otro usuario -> 404
    assert c.post(f"{API}/notifications/{ids['ok']}/approve", headers=H1).status_code == 400
    assert c.post(f"{API}/notifications/{ids['missing']}/approve", headers=H1).status_code == 400
    assert c.post(f"{API}/notifications/{ids['sys']}/approve", headers=H1).status_code == 400
    assert c.post(f"{API}/notifications/{ids['tiny']}/approve", headers=H1).status_code == 400
    assert c.post(f"{API}/notifications/{ids['u2']}/approve", headers=H1).status_code == 404

    # Fallo por falta de fondos hace rollback y deja is_processed == False
    assert c.post(f"{API}/notifications/{ids['batch_bad']}/approve", headers=H1).status_code == 400
    db = SessionLocal()
    bad_row = db.query(PendingNotification).filter(PendingNotification.id == ids["batch_bad"]).first()
    assert bad_row is not None and bad_row.is_processed is False and bad_row.is_read is False
    db.close()

    # approve-all: aprueba batch_ok y omite missing + batch_bad + tiny (sys y u2 no entran)
    before_save1 = bal(save1["id"], H1)
    r_all = c.post(f"{API}/notifications/approve-all", headers=H1)
    assert r_all.status_code == 200, r_all.text
    data_all = r_all.json()
    assert data_all["approved"] == 1 and data_all["skipped"] == 3 and data_all["approved_ids"] == [ids["batch_ok"]], data_all
    assert bal(save1["id"], H1) == round(before_save1 + 500, 2)

    # ==========================================
    # 2.4 REGLAS DE CATEGORIZACIÓN POR COMERCIO
    # ==========================================
    assert normalize_merchant("UBER TRIP 1234") == "UBER TRIP"
    assert normalize_merchant("Uber   Trip *9999") == "UBER TRIP"
    assert normalize_merchant("Café La Española 042") == "CAFE LA ESPANOLA"
    assert normalize_merchant("A") == ""

    # Inicializar categorías por defecto de u1
    cats = c.get(f"{API}/categories", headers=H1).json()
    exp_cat_names = [x["name"] for x in cats if x["kind"] == "expense"]
    cat_transporte = next(n for n in exp_cat_names if "Transporte" in n)
    cat_otros = next(n for n in exp_cat_names if "Otros" in n)

    uber = post("/expenses", {
        "account_id": card1["id"], "category": cat_otros, "description": "Uber   Trip *9999",
        "amount": 250, "date": today_iso,
    }, H1, 201).json()
    # Editar sin cambiar categoría no crea regla
    assert c.put(f"{API}/expenses/{uber['id']}", json={"amount": 260}, headers=H1).status_code == 200
    assert c.get(f"{API}/merchant-rules", headers=H1).json() == []
    # Cambiar categoría aprende la regla
    assert c.put(f"{API}/expenses/{uber['id']}", json={"category": cat_transporte}, headers=H1).status_code == 200
    rules = c.get(f"{API}/merchant-rules", headers=H1).json()
    assert len(rules) == 1 and rules[0]["merchant_key"] == "UBER TRIP" and rules[0]["category"] == cat_transporte
    rule_id = rules[0]["id"]

    # Verificar lookup con variante y aplicación en scan_emails_now (mock Gmail/IA)
    db = SessionLocal()
    assert find_merchant_rule(db, u1_id, "UBER TRIP 1234", "expense") == cat_transporte
    assert find_merchant_rule(db, u2_id, "UBER TRIP 1234", "expense") is None
    db.add(EmailIntegration(user_id=u1_id, provider="google", email="p2a@example.com", refresh_token="tok", is_active=True))
    db.commit()
    db.close()

    with patch("app.api.v1.endpoints.notifications.gmail.decrypt_token", return_value="rt"), \
         patch("app.api.v1.endpoints.notifications.gmail.access_token", return_value="at"), \
         patch("app.api.v1.endpoints.notifications.gmail.list_message_ids", return_value=["msg-uber"]), \
         patch("app.api.v1.endpoints.notifications.gmail.get_message", return_value={
             "id": "msg-uber", "sender": "alertas@bhd.com.do", "subject": "Consumo", "text": "Uber 300",
         }), \
         patch("app.api.v1.endpoints.notifications.email_tx.extract_transaction", return_value={
             "type": "expense", "amount": 300.0, "currency": "DOP", "merchant": "UBER TRIP 5511",
             "date": today_iso, "last4": "1234", "category": cat_otros,
         }), \
         patch("app.api.v1.endpoints.notifications.send_pending_push"):
        scan = c.post(f"{API}/email-sync/scan-now", headers=H1)
        assert scan.status_code == 200 and scan.json()["new_found"] == 1, scan.text

    notifs = c.get(f"{API}/notifications", headers=H1).json()
    uber_notif = next(n for n in notifs if "UBER TRIP" in n["title"])
    assert uber_notif["draft_data"]["category"] == cat_transporte, uber_notif
    assert uber_notif["draft_data"].get("learned_rule") is True, uber_notif

    # Aislamiento y DELETE /merchant-rules/{id}
    assert c.get(f"{API}/merchant-rules", headers=H2).json() == []
    assert c.delete(f"{API}/merchant-rules/{rule_id}", headers=H2).status_code == 404
    assert c.delete(f"{API}/merchant-rules/{rule_id}", headers=H1).status_code == 200
    assert c.get(f"{API}/merchant-rules", headers=H1).json() == []

print("OK: checks fase 2 pasaron")
