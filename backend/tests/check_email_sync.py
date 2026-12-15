"""Self-check de la lectura de alertas bancarias en Gmail (Google y la IA simulados).
Ejecutar desde backend/: python tests/check_email_sync.py"""
import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["DATABASE_URL"] = os.environ.get("CHECK_DATABASE_URL") or f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'mail.db')}"
os.environ["DATABASE_POOLER_URL"] = ""
os.environ["AI_API_KEY"] = "test-key"

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models import User  # noqa: E402
from app.models.financial import EmailIntegration  # noqa: E402
from app.services import email_transactions as email_tx, gmail  # noqa: E402

API = "/api/v1"

# --- Funciones puras ---
assert gmail.decrypt_token(gmail.encrypt_token("1//refresh")) == "1//refresh"
assert gmail.bank_for_sender("BHD <alertas@bhd.com.do>") == "BHD" and gmail.bank_for_sender("x@gmail.com") == ""
assert "from:(" in gmail.bank_query(__import__("datetime").date(2026, 12, 1)) and "after:2026/12/01" in gmail.bank_query(__import__("datetime").date(2026, 12, 1))
html_mail = {"mimeType": "text/html", "body": {"data": "PGI-UkQkIDEsMjUwPC9iPjxicj5TdXBlcm1lcmNhZG88c3R5bGU-eDwvc3R5bGU-"}}
assert gmail._body_text(html_mail) == "RD$ 1,250\nSupermercado", gmail._body_text(html_mail)
cats_e, cats_i = ["Supermercado & Alimentación", "Otros Gastos"], ["Salario / Nómina Principal", "Otros Ingresos"]
ok = email_tx._validate({"is_transaction": True, "type": "expense", "amount": "1,250.50", "currency": "rd$",
                         "merchant": " Super  Nacional ", "date": "2026-12-10", "last4": "**** 1234",
                         "category": "Supermercado & Alimentación"}, cats_e, cats_i)
assert ok == {"type": "expense", "amount": 1250.5, "currency": "DOP", "merchant": "Super Nacional", "date": "2026-12-10",
              "last4": "1234", "category": "Supermercado & Alimentación"}, ok
assert email_tx._validate({"is_transaction": True, "type": "expense", "amount": -5}, cats_e, cats_i) is None
assert email_tx._validate({"is_transaction": True, "type": "refund", "amount": 5}, cats_e, cats_i) is None
assert email_tx._validate({"is_transaction": False}, cats_e, cats_i) is None
weird = email_tx._validate({"is_transaction": True, "type": "income", "amount": 10, "category": "Inventada", "date": "ayer"}, cats_e, cats_i)
assert weird["category"] is None and weird["date"] is None and weird["currency"] == "DOP"

# --- Google y la IA simulados ---
INBOX = {}  # id -> mensaje
calls = {"revoked": [], "ai": 0, "ai_down": False, "statuses": []}
gmail.exchange_code = lambda code, uri: "1//refresh-real" if code == "good-code-123" else (_ for _ in ()).throw(gmail.GmailError("código malo"))
gmail.access_token = lambda refresh: "access"
gmail.profile_email = lambda token: "Dary@Gmail.com"
gmail.list_message_ids = lambda token, query, limit=50: list(INBOX)
gmail.get_message = lambda token, msg_id: INBOX[msg_id]
gmail.revoke = lambda refresh: calls["revoked"].append(refresh)


class FakeResponse:
    def __init__(self, payload, status_code=200):
        self.payload = payload
        self.status_code = status_code
        self.text = "{}" if status_code == 200 else "{\"error\": {\"code\": %d}}" % status_code

    def json(self):
        return {"choices": [{"message": {"content": "```json\n" + json.dumps(self.payload) + "\n```"}}]}


def fake_ai(url, headers=None, json=None, timeout=None):
    calls["ai"] += 1
    if calls["ai_down"]:
        raise email_tx.httpx.ConnectError("sin red")
    text = json["messages"][1]["content"]
    if calls["statuses"]:  # respuestas de error programadas por la prueba
        status = calls["statuses"].pop(0)
        if status != 200:
            return FakeResponse({}, status)
    if "Ilegible" in text:
        return FakeResponse({}, 503)
    if "Promoción" in text:
        return FakeResponse({"is_transaction": False})
    if "Transferencia recibida" in text:
        return FakeResponse({"is_transaction": True, "type": "income", "amount": 25000, "currency": "DOP",
                             "merchant": "Nómina Empresa", "date": "2026-12-14", "last4": None, "category": "Salario / Nómina Principal"})
    return FakeResponse({"is_transaction": True, "type": "expense", "amount": 1250.75, "currency": "DOP",
                         "merchant": "Supermercado Nacional", "date": "2026-12-13", "last4": "1234", "category": "Supermercado & Alimentación"})


email_tx.httpx.post = fake_ai
email_tx.time.sleep = lambda seconds: None  # sin pausas reales en la prueba


def mail(msg_id, sender, subject, text):
    INBOX[msg_id] = {"id": msg_id, "sender": sender, "subject": subject, "text": text}


with TestClient(app) as c:
    db = SessionLocal()
    user = User(email="mail@example.com", full_name="M", is_verified=True)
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

    def notifs():
        return [n for n in req("GET", "/notifications", expect=200) if n["source"] == "gmail"]

    card = req("POST", "/accounts", {"name": "Visa BHD", "type": "credit_card", "card_number": "4111 1111 1111 1234", "credit_limit": 50000}, 201)
    req("POST", "/accounts", {"name": "Banreservas Ahorro", "type": "savings", "balance": 0}, 201)

    # Sin conectar no se puede escanear; un código inválido no conecta
    req("POST", "/email-sync/scan-now", expect=400)
    req("POST", "/email-sync/connect", {"code": "bad-code-0000", "redirect_uri": "http://localhost:3000/auth/callback/google"}, 400)

    status = req("POST", "/email-sync/connect", {"code": "good-code-123", "redirect_uri": "http://localhost:3000/auth/callback/google"}, 200)
    assert status["email"] == "dary@gmail.com" and status["is_active"] and "refresh_token" not in status
    db = SessionLocal()
    stored = db.query(EmailIntegration).filter(EmailIntegration.user_id == uid).first().refresh_token
    db.close()
    assert stored and "1//refresh-real" not in stored and gmail.decrypt_token(stored) == "1//refresh-real"  # cifrado

    # Escaneo: consumo con tarjeta, publicidad y transferencia recibida
    mail("m1", "BHD <alertas@bhd.com.do>", "Consumo realizado", "Consumo por RD$1,250.75 en SUPERMERCADO NACIONAL tarjeta ****1234")
    mail("m2", "Popular <info@popularenlinea.com>", "Promoción", "Promoción de diciembre")
    mail("m3", "Banreservas <notificaciones@banreservas.com>", "Transferencia recibida", "Transferencia recibida RD$25,000")
    r = req("POST", "/email-sync/scan-now", expect=200)
    assert r["scanned_count"] == 3 and r["new_found"] == 2 and r["remaining"] == 0, r
    found = {n["target_type"]: n for n in notifs()}
    assert set(found) == {"expense", "income"}  # la publicidad no aparece
    exp = found["expense"]["draft_data"]
    assert exp == {"amount": 1250.75, "description": "Supermercado Nacional", "category": "Supermercado & Alimentación",
                   "date": "2026-12-13", "currency": "DOP", "from_account_name": "Visa BHD"}, exp
    assert "RD$ 1,250.75" in found["expense"]["message"] and "Visa BHD" in found["expense"]["message"]
    inc = found["income"]["draft_data"]
    assert inc["to_account_name"] == "Banreservas Ahorro" and inc["amount"] == 25000  # única cuenta de ese banco
    assert req("GET", "/email-sync/status")["last_synced_at"]

    # Volver a escanear no duplica ni vuelve a llamar a la IA
    before = calls["ai"]
    r = req("POST", "/email-sync/scan-now", expect=200)
    assert r["new_found"] == 0 and r["scanned_count"] == 0 and calls["ai"] == before and len(notifs()) == 2

    # Por tandas: 8 correos nuevos -> 6 ahora, 2 en el siguiente escaneo
    for i in range(8):
        mail(f"b{i}", "BHD <alertas@bhd.com.do>", "Consumo realizado", f"Consumo {i} tarjeta ****1234")
    db = SessionLocal()
    synced_before = db.query(EmailIntegration).filter(EmailIntegration.user_id == uid).first().last_synced_at
    db.close()
    r = req("POST", "/email-sync/scan-now", expect=200)
    assert r["scanned_count"] == 6 and r["remaining"] == 2 and "Quedan 2" in r["message"], r
    db = SessionLocal()
    assert db.query(EmailIntegration).filter(EmailIntegration.user_id == uid).first().last_synced_at == synced_before
    db.close()
    r = req("POST", "/email-sync/scan-now", expect=200)
    assert r["scanned_count"] == 2 and r["remaining"] == 0 and len(notifs()) == 10

    # Si la IA falla con todos los correos: error claro, se guarda para Configuración y nada queda marcado
    mail("x1", "BHD <alertas@bhd.com.do>", "Consumo realizado", "Consumo x1")
    calls["ai_down"] = True
    err = req("POST", "/email-sync/scan-now", expect=400)
    assert "IA" in err["detail"] and "IA" in req("GET", "/email-sync/status")["last_error"]
    calls["ai_down"] = False
    assert req("POST", "/email-sync/scan-now", expect=200)["new_found"] == 1  # se reintenta y entra
    assert req("GET", "/email-sync/status")["last_error"] is None

    # Límite por minuto (429): un reintento corto y, si pasa, el correo entra
    mail("r1", "BHD <alertas@bhd.com.do>", "Consumo realizado", "Consumo r1")
    calls["statuses"] = [429]
    assert req("POST", "/email-sync/scan-now", expect=200)["new_found"] == 1 and calls["statuses"] == []
    # Si sigue en el límite, el error lo dice tal cual
    mail("r2", "BHD <alertas@bhd.com.do>", "Consumo realizado", "Consumo r2")
    calls["statuses"] = [429, 429]
    assert "límite de uso" in req("POST", "/email-sync/scan-now", expect=400)["detail"]
    # Clave o modelo rechazados: se nombra el código y qué revisar
    calls["statuses"] = [401]
    detail = req("POST", "/email-sync/scan-now", expect=400)["detail"]
    assert "código 401" in detail and "AI_API_KEY" in detail, detail
    calls["statuses"] = []
    assert req("POST", "/email-sync/scan-now", expect=200)["new_found"] == 1  # r2 entra al recuperarse
    # Fallo parcial: los que se leen entran y el mensaje dice cuántos quedaron para después
    mail("p1", "BHD <alertas@bhd.com.do>", "Consumo realizado", "Consumo p1")
    mail("p2", "BHD <alertas@bhd.com.do>", "Consumo realizado", "Ilegible p2")
    r = req("POST", "/email-sync/scan-now", expect=200)
    assert r["new_found"] == 1 and "1 no se pudieron leer" in r["message"] and "código 503" in r["message"], r
    del INBOX["p2"]

    # Desconectar retira el permiso en Google y borra la conexión
    req("POST", "/email-sync/disconnect", expect=200)
    assert calls["revoked"] == ["1//refresh-real"] and req("GET", "/email-sync/status") is None

print("OK: checks de sincronización de Gmail pasaron")
