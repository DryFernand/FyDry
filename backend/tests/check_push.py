"""Self-check de notificaciones push: suscripción, envío cifrado una sola vez, silencios, recurrentes y revisión diaria.
Ejecutar desde backend/: python tests/check_push.py"""
import base64
import json
import os
import secrets
import sys
import tempfile
from datetime import date, timedelta

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def p256_public(key) -> bytes:
    return key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


server_key = ec.generate_private_key(ec.SECP256R1())
os.environ["DATABASE_URL"] = os.environ.get("CHECK_DATABASE_URL") or f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'push.db')}"
os.environ["DATABASE_POOLER_URL"] = ""
os.environ["VAPID_PUBLIC_KEY"] = b64url(p256_public(server_key))
os.environ["VAPID_PRIVATE_KEY"] = b64url(server_key.private_numbers().private_value.to_bytes(32, "big"))
os.environ["VAPID_SUBJECT"] = "mailto:test@fydry.app"
os.environ["CRON_SECRET"] = "cron-secret-de-prueba"

import http_ece  # noqa: E402
import pywebpush  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models import User  # noqa: E402
from app.models.financial import PendingNotification  # noqa: E402
from app.models.push import PushSubscription  # noqa: E402
from app.api.v1.endpoints.cron import run_daily_for_user  # noqa: E402

API = "/api/v1"
TODAY = date.today()


class Device:
    """Un navegador suscrito: sus claves y lo que el servicio push le entregó (ya descifrado)."""

    def __init__(self, name):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.auth = secrets.token_bytes(16)
        self.endpoint = f"https://push.example.com/{name}"
        self.received = []
        self.gone = False

    def subscription(self):
        return {"endpoint": self.endpoint, "keys": {"p256dh": b64url(p256_public(self.key)), "auth": b64url(self.auth)}}


DEVICES = {}


class FakeResponse:
    def __init__(self, status):
        self.status_code = status
        self.text = ""
        self.headers = {}
        self.reason = "Gone" if status == 410 else "Created"


def fake_post(url, data=None, headers=None, timeout=None, **kwargs):
    """Servicio push de mentira: valida la firma VAPID y descifra el mensaje como lo haría el navegador."""
    device = DEVICES[url]
    if device.gone:
        return FakeResponse(410)
    assert headers["authorization"].startswith("vapid t=") and "k=" + os.environ["VAPID_PUBLIC_KEY"] in headers["authorization"]
    plain = http_ece.decrypt(data, private_key=device.key, auth_secret=device.auth, version="aes128gcm")
    device.received.append(json.loads(plain))
    return FakeResponse(201)


pywebpush.requests.post = fake_post

with TestClient(app) as c:
    db = SessionLocal()
    user = User(email="push@example.com", full_name="P", is_verified=True)
    db.add(user)
    db.commit()
    uid = user.id
    H = {"Authorization": f"Bearer {create_access_token(uid)}"}
    db.close()

    def req(method, path, body=None, expect=None, headers=H):
        r = c.request(method, f"{API}{path}", json=body, headers=headers)
        if expect:
            assert r.status_code == expect, (method, path, r.status_code, r.text)
        return r.json()

    def titles(device):
        return [m["title"] for m in device.received]

    assert req("GET", "/push/public-key", expect=200)["public_key"] == os.environ["VAPID_PUBLIC_KEY"]
    req("POST", "/push/test", expect=400)  # sin dispositivos suscritos

    # Lo que estaba pendiente antes de activar push no llega de golpe
    acc = req("POST", "/accounts", {"name": "Banco", "type": "bank", "balance": 1000}, 201)
    budget = req("POST", "/budgets", {"category": "Comida", "allocated_amount": 100}, 201)
    req("POST", "/expenses", {"account_id": acc["id"], "category": "Comida", "description": "x", "amount": 90,
                              "date": TODAY.isoformat()}, 201)
    req("POST", "/notifications/check-alerts", expect=200)  # crea la alerta del presupuesto al 90%
    phone = DEVICES.setdefault("https://push.example.com/phone", Device("phone"))
    req("POST", "/push/subscribe", phone.subscription(), 200)
    req("POST", "/push/subscribe", {"endpoint": "http://inseguro", "keys": phone.subscription()["keys"]}, 422)
    req("POST", "/notifications/check-alerts", expect=200)
    assert phone.received == []

    # Una prueba llega cifrada y se puede leer en el dispositivo
    assert req("POST", "/push/test", expect=200)["sent"] == 1
    assert titles(phone) == ["🔔 Notificaciones activadas"] and phone.received[0]["url"] == "/dashboard"

    # Segundo dispositivo: cada notificación nueva llega a los dos, una sola vez
    pc = DEVICES.setdefault("https://push.example.com/pc", Device("pc"))
    req("POST", "/push/subscribe", pc.subscription(), 200)
    req("POST", "/push/subscribe", pc.subscription(), 200)  # re-suscribir no duplica
    db = SessionLocal()
    assert db.query(PushSubscription).filter(PushSubscription.user_id == uid).count() == 2
    db.close()
    rec = req("POST", "/recurring", {"kind": "expense", "description": "Netflix", "category": "Suscripciones Digitales",
                                     "amount": 650, "account_id": acc["id"], "next_date": TODAY.isoformat()}, 201)
    req("POST", "/recurring/post-due", expect=200)
    assert titles(phone)[-1] == "💳 Se cobró: Netflix" and titles(pc) == ["💳 Se cobró: Netflix"]
    assert "650.00" in pc.received[0]["body"] and "Banco" in pc.received[0]["body"]
    req("POST", "/recurring/post-due", expect=200)
    req("POST", "/notifications/check-alerts", expect=200)
    assert len(pc.received) == 1  # nada se reenvía

    # Silencios de Configuración: sin "alertas de presupuesto" no llega por push (pero sigue en la campana)
    req("PUT", "/auth/settings", {"budget_alerts": False}, 200)
    b2 = req("POST", "/budgets", {"category": "Ropa", "allocated_amount": 10}, 201)
    req("POST", "/expenses", {"account_id": acc["id"], "category": "Ropa", "description": "y", "amount": 9,
                              "date": TODAY.isoformat()}, 201)
    req("POST", "/notifications/check-alerts", expect=200)
    assert not any("Ropa" in t for t in titles(pc))
    assert any("Ropa" in n["title"] for n in req("GET", "/notifications", expect=200))
    req("PUT", "/auth/settings", {"budget_alerts": True}, 200)

    # Un dispositivo que ya no existe (410) se olvida; el otro sigue recibiendo
    phone.gone = True
    req("POST", "/push/test", expect=200)
    db = SessionLocal()
    endpoints = [s.endpoint for s in db.query(PushSubscription).filter(PushSubscription.user_id == uid)]
    db.close()
    assert endpoints == [pc.endpoint] and titles(pc)[-1] == "🔔 Notificaciones activadas"

    # Revisión diaria: secreto obligatorio y resumen semanal los lunes
    assert c.get(f"{API}/cron/daily").status_code == 401
    assert c.get(f"{API}/cron/daily", headers={"Authorization": "Bearer otro"}).status_code == 401
    monday = TODAY + timedelta(days=(7 - TODAY.weekday()) % 7 or 7)
    req("POST", "/expenses", {"account_id": acc["id"], "category": "Comida", "description": "semana", "amount": 40,
                              "date": (monday - timedelta(days=2)).isoformat()}, 201)
    db = SessionLocal()
    run_daily_for_user(db, db.query(User).filter(User.id == uid).first(), monday)
    db.close()
    weekly = [m for m in pc.received if m["title"] == "📈 Tu semana en FyDry"]
    assert len(weekly) == 1 and "Gastaste" in weekly[0]["body"] and "Donde más" in weekly[0]["body"], weekly
    r = c.get(f"{API}/cron/daily", headers={"Authorization": "Bearer cron-secret-de-prueba"})
    assert r.status_code == 200 and r.json()["users"] == 1 and r.json()["failed"] == 0, r.text

    # Desuscribir este dispositivo
    req("POST", "/push/unsubscribe", {"endpoint": pc.endpoint}, 200)
    db = SessionLocal()
    assert db.query(PushSubscription).filter(PushSubscription.user_id == uid).count() == 0
    assert db.query(PendingNotification).filter(PendingNotification.user_id == uid, PendingNotification.pushed_at.is_(None)).count() == 0
    db.close()

print("OK: checks de notificaciones push pasaron")
