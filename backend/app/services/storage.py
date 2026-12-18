"""Integración con Supabase Storage (vía httpx) para recibos privados con URLs firmadas."""
import re
import uuid
from typing import Tuple
from urllib.parse import urlparse

import httpx
from fastapi import HTTPException

from app.core.config import settings

ALLOWED_RECEIPT_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}
_RECEIPT_SUFFIX_RE = re.compile(r"^[a-f0-9]{32}\.(jpg|png|webp)$")
_STORAGE_TIMEOUT = 10.0


def build_receipt_path(user_id: str, expense_id: str, ext: str) -> str:
    """Construye una ruta única y aislada por usuario y gasto."""
    return f"{user_id}/{expense_id}/{uuid.uuid4().hex}.{ext}"


def is_valid_receipt_path(user_id: str, expense_id: str, path: str) -> bool:
    """Valida estrictamente que `path` pertenezca al usuario/gasto y no contenga traversal ni caracteres raros."""
    if not isinstance(path, str) or ".." in path or "%" in path or "\\" in path:
        return False
    prefix = f"{user_id}/{expense_id}/"
    if not path.startswith(prefix):
        return False
    suffix = path[len(prefix):]
    if "/" in suffix:
        return False
    return bool(_RECEIPT_SUFFIX_RE.fullmatch(suffix))


def _storage_base() -> Tuple[str, str, str]:
    base = settings.SUPABASE_URL.strip().rstrip("/")
    key = settings.SUPABASE_SERVICE_ROLE_KEY.strip()
    bucket = settings.SUPABASE_RECEIPTS_BUCKET.strip().strip("/")
    if not base.startswith("https://") or not key or not bucket:
        raise HTTPException(status_code=503, detail="El almacenamiento de recibos no está configurado.")
    return base, key, bucket


def _headers(service_key: str) -> dict:
    return {
        "Authorization": f"Bearer {service_key}",
        "apikey": service_key,
    }


def _normalize_storage_url(base: str, raw_url: str) -> str:
    url = str(raw_url or "").strip()
    if url.startswith("https://"):
        if urlparse(url).netloc != urlparse(base).netloc:
            raise HTTPException(status_code=502, detail="El servicio de almacenamiento devolvió una URL no válida.")
        return url
    if url.startswith("/storage/v1/"):
        return f"{base}{url}"
    if url.startswith("/"):
        return f"{base}/storage/v1{url}"
    return f"{base}/storage/v1/{url}"


def create_signed_upload_url(object_path: str) -> dict:
    """Genera una URL firmada de subida directa a Supabase Storage."""
    base, key, bucket = _storage_base()
    try:
        res = httpx.post(
            f"{base}/storage/v1/object/upload/sign/{bucket}/{object_path}",
            headers=_headers(key),
            timeout=_STORAGE_TIMEOUT,
            follow_redirects=False,
        )
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="No se pudo conectar con el servicio de almacenamiento.")
    if res.status_code not in (200, 201):
        raise HTTPException(status_code=502, detail="No se pudo generar la URL de subida del recibo.")
    try:
        data = res.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="Respuesta inválida del servicio de almacenamiento.")
    raw_url = data.get("url") or data.get("signedURL")
    if not raw_url:
        raise HTTPException(status_code=502, detail="El servicio de almacenamiento no devolvió URL de subida.")
    return {
        "upload_url": _normalize_storage_url(base, raw_url),
        "token": str(data.get("token") or ""),
    }


def create_signed_read_url(object_path: str, expires_in: int = 300) -> str:
    """Genera una URL firmada temporal de lectura para un recibo."""
    base, key, bucket = _storage_base()
    try:
        res = httpx.post(
            f"{base}/storage/v1/object/sign/{bucket}/{object_path}",
            headers=_headers(key),
            json={"expiresIn": expires_in},
            timeout=_STORAGE_TIMEOUT,
            follow_redirects=False,
        )
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="No se pudo conectar con el servicio de almacenamiento.")
    if res.status_code != 200:
        raise HTTPException(status_code=502, detail="No se pudo generar la URL temporal del recibo.")
    try:
        data = res.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="Respuesta inválida del servicio de almacenamiento.")
    raw_url = data.get("signedURL") or data.get("signedUrl") or data.get("url")
    if not raw_url:
        raise HTTPException(status_code=502, detail="El servicio de almacenamiento no devolvió URL de lectura.")
    return _normalize_storage_url(base, raw_url)


def delete_storage_object(object_path: str) -> None:
    """Elimina un objeto de Storage en modo best-effort (no interrumpe el flujo si falla)."""
    if not object_path:
        return
    try:
        base, key, bucket = _storage_base()
        httpx.request(
            "DELETE",
            f"{base}/storage/v1/object/{bucket}",
            headers=_headers(key),
            json={"prefixes": [object_path]},
            timeout=_STORAGE_TIMEOUT,
            follow_redirects=False,
        )
    except Exception:
        pass
