"""Self-check de Fase 4 (foto de recibo en gastos, importación CSV/PDF).
Ejecutar desde backend/: python tests/check_phase4.py
"""
import io
import os
import sys
import tempfile
from datetime import date
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["DATABASE_URL"] = os.environ.get("CHECK_DATABASE_URL") or f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'phase4.db')}"
os.environ["DATABASE_POOLER_URL"] = ""

from fastapi.testclient import TestClient  # noqa: E402
from pypdf import PdfWriter  # noqa: E402
from app.main import app  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models import User  # noqa: E402
from app.services.merchant_rules import upsert_merchant_rule  # noqa: E402
from app.services.storage import is_valid_receipt_path  # noqa: E402

API = "/api/v1"
today_iso = date.today().isoformat()


def _blank_pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


with TestClient(app) as c:
    db = SessionLocal()
    u1 = User(email="p4a@example.com", full_name="Alice", is_verified=True, hashed_password=None)
    u2 = User(email="p4b@example.com", full_name="Bob", is_verified=True, hashed_password=None)
    db.add_all([u1, u2])
    db.commit()
    u1_id, u2_id = u1.id, u2.id
    upsert_merchant_rule(db, u1_id, "UBER TRIP 1234", "Transporte", "expense")
    db.commit()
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

    bank1 = post("/accounts", {"name": "Banco Popular", "type": "bank", "balance": 10000, "currency": "DOP"}, H1, 201).json()
    bank2 = post("/accounts", {"name": "Banco Bob", "type": "bank", "balance": 10000, "currency": "DOP"}, H2, 201).json()
    exp1 = post("/expenses", {
        "account_id": bank1["id"], "category": "Comida", "description": "Supermercado Nacional",
        "amount": 500, "date": today_iso,
    }, H1, 201).json()
    assert exp1["receipt_path"] is None

    # ==========================================
    # 4.1 FOTO DE RECIBO
    # ==========================================
    valid_hex = "a" * 32
    assert is_valid_receipt_path(u1_id, exp1["id"], f"{u1_id}/{exp1['id']}/{valid_hex}.jpg") is True
    assert is_valid_receipt_path(u1_id, exp1["id"], f"{u1_id}/{exp1['id']}/../{valid_hex}.jpg") is False
    assert is_valid_receipt_path(u1_id, exp1["id"], f"{u2_id}/{exp1['id']}/{valid_hex}.jpg") is False
    assert is_valid_receipt_path(u1_id, exp1["id"], f"{u1_id}/otro-gasto/{valid_hex}.jpg") is False
    assert is_valid_receipt_path(u1_id, exp1["id"], f"{u1_id}/{exp1['id']}/{valid_hex}.exe") is False
    assert is_valid_receipt_path(u1_id, exp1["id"], f"{u1_id}/{exp1['id']}/sub/{valid_hex}.jpg") is False
    assert is_valid_receipt_path(u1_id, exp1["id"], f"{u1_id}/{exp1['id']}/{valid_hex}%2ejpg") is False

    # Rechaza content_type no permitido
    r_bad_ct = c.post(f"{API}/expenses/{exp1['id']}/receipt-upload-url", json={"content_type": "application/pdf"}, headers=H1)
    assert r_bad_ct.status_code in (400, 422), r_bad_ct.text

    # Sin SUPABASE_SERVICE_ROLE_KEY -> 503
    with patch("app.core.config.settings.SUPABASE_SERVICE_ROLE_KEY", ""):
        r_503 = c.post(f"{API}/expenses/{exp1['id']}/receipt-upload-url", json={"content_type": "image/jpeg"}, headers=H1)
        assert r_503.status_code == 503, r_503.text

    # Flujo completo con storage mockeado
    deleted_paths = []
    with patch("app.services.storage.create_signed_upload_url", side_effect=lambda p: {"upload_url": f"https://fake.supabase.co/storage/v1/object/upload/sign/receipts/{p}", "token": "tok-1"}), \
         patch("app.services.storage.create_signed_read_url", side_effect=lambda p, exp=300: f"https://fake.supabase.co/storage/v1/object/sign/receipts/{p}?exp={exp}"), \
         patch("app.services.storage.delete_storage_object", side_effect=lambda p: deleted_paths.append(p)):
        up = post(f"/expenses/{exp1['id']}/receipt-upload-url", {"content_type": "image/png"}, H1, 200).json()
        rpath = up["receipt_path"]
        assert up["token"] == "tok-1" and up["content_type"] == "image/png" and rpath.endswith(".png")

        # PUT con ruta inválida -> 400
        post_bad = c.put(f"{API}/expenses/{exp1['id']}/receipt", json={"receipt_path": f"{u2_id}/{exp1['id']}/{valid_hex}.png"}, headers=H1)
        assert post_bad.status_code == 400

        # PUT válido
        attached = c.put(f"{API}/expenses/{exp1['id']}/receipt", json={"receipt_path": rpath}, headers=H1)
        assert attached.status_code == 200 and attached.json()["receipt_path"] == rpath, attached.text

        # GET receipt-url
        read_r = c.get(f"{API}/expenses/{exp1['id']}/receipt-url", headers=H1)
        assert read_r.status_code == 200 and read_r.json()["expires_in"] == 300 and rpath in read_r.json()["url"]

        # Aislamiento u2 -> 404
        assert c.post(f"{API}/expenses/{exp1['id']}/receipt-upload-url", json={"content_type": "image/png"}, headers=H2).status_code == 404
        assert c.put(f"{API}/expenses/{exp1['id']}/receipt", json={"receipt_path": rpath}, headers=H2).status_code == 404
        assert c.get(f"{API}/expenses/{exp1['id']}/receipt-url", headers=H2).status_code == 404
        assert c.delete(f"{API}/expenses/{exp1['id']}/receipt", headers=H2).status_code == 404

        # DELETE receipt
        del_r = c.delete(f"{API}/expenses/{exp1['id']}/receipt", headers=H1)
        assert del_r.status_code == 200 and rpath in deleted_paths
        assert c.get(f"{API}/expenses/{exp1['id']}/receipt-url", headers=H1).status_code == 404

    # ==========================================
    # 4.2 IMPORTAR ESTADOS DE CUENTA (CSV / PDF)
    # ==========================================
    preview_payload = {
        "account_id": bank1["id"],
        "rows": [
            # Duplicado existente (exp1)
            {"date": today_iso, "description": "Supermercado Nacional", "amount": 500, "kind": "expense", "category": None},
            # Nuevo con merchant_rule (UBER TRIP -> Transporte)
            {"date": today_iso, "description": "Uber   Trip *8888", "amount": 220, "kind": "expense", "category": None},
            # Duplicado interno del anterior
            {"date": today_iso, "description": "UBER TRIP 9999", "amount": 220, "kind": "expense", "category": "Otros"},
        ],
    }
    prev = post("/imports/preview-dedupe", preview_payload, H1, 200).json()["rows"]
    assert len(prev) == 3
    assert prev[0]["is_duplicate"] is True and prev[0]["error"] is None
    assert prev[1]["is_duplicate"] is False and prev[1]["suggested_category"] == "Transporte", prev[1]
    assert prev[2]["is_duplicate"] is True, prev[2]

    # Aislamiento u2 en preview-dedupe y commit -> 404
    assert post("/imports/preview-dedupe", preview_payload, H2).status_code == 404
    assert post("/imports/commit", {"account_id": bank1["id"], "rows": []}, H2).status_code == 404

    # Commit
    before_bal = bal(bank1["id"], H1)
    commit_payload = {
        "account_id": bank1["id"],
        "rows": [
            {"date": today_iso, "description": "Uber Trip *8888", "amount": 220, "kind": "expense", "category": "Transporte"},
            {"date": today_iso, "description": "Bono", "amount": 1000, "kind": "income", "category": "Salario"},
            # Duplicado existente -> skipped sin error
            {"date": today_iso, "description": "Supermercado Nacional", "amount": 500, "kind": "expense", "category": "Comida"},
        ],
    }
    com1 = post("/imports/commit", commit_payload, H1, 200).json()
    assert com1["imported"] == 2 and com1["skipped"] == 1 and com1["errors"] == [], com1
    assert bal(bank1["id"], H1) == round(before_bal - 220 + 1000, 2)

    # Re-ejecutar commit omite todos por duplicado
    com2 = post("/imports/commit", commit_payload, H1, 200).json()
    assert com2["imported"] == 0 and com2["skipped"] == 3 and com2["errors"] == [], com2
    assert bal(bank1["id"], H1) == round(before_bal - 220 + 1000, 2)

    # parse-pdf: no-PDF -> 400
    r_nopdf = c.post(f"{API}/imports/parse-pdf", files={"file": ("test.txt", b"hola mundo", "text/plain")}, headers=H1)
    assert r_nopdf.status_code == 400, r_nopdf.text

    # parse-pdf: > 4 MB -> 413
    big_pdf = b"%PDF-1.4\n" + (b"0" * (4 * 1024 * 1024 + 10))
    r_big = c.post(f"{API}/imports/parse-pdf", files={"file": ("big.pdf", big_pdf, "application/pdf")}, headers=H1)
    assert r_big.status_code == 413, r_big.text

    # parse-pdf: PDF sin texto (escaneado/en blanco) -> 400
    r_blank = c.post(f"{API}/imports/parse-pdf", files={"file": ("blank.pdf", _blank_pdf_bytes(), "application/pdf")}, headers=H1)
    assert r_blank.status_code == 400, r_blank.text

print("OK: checks fase 4 pasaron")
