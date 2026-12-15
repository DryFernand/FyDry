"""Lectura de Gmail (solo lectura) para encontrar las alertas que envían los bancos."""
import base64
import hashlib
import html
import re
from datetime import date
from typing import Dict, List

import httpx
from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings

GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me"
TIMEOUT = 12.0

# Dominios de remitentes bancarios dominicanos. Gmail busca por coincidencia en la dirección del remitente.
# ponytail: lista fija; si un banco escribe desde otro dominio, agregarlo aquí.
BANK_SENDERS: Dict[str, List[str]] = {
    "BHD": ["bhd.com.do", "bhdleon.com.do"],
    "Popular": ["bpd.com.do", "popularenlinea.com", "bancopopular.com.do"],
    "Banreservas": ["banreservas.com", "banreservas.com.do"],
    "Qik": ["qik.do", "qik.com.do"],
    "Scotiabank": ["scotiabank.com", "scotiabank.com.do"],
    "APAP": ["apap.com.do"],
    "Santa Cruz": ["bsc.com.do"],
    "Promerica": ["promerica.com.do"],
    "Caribe": ["bancocaribe.com.do"],
    "BDI": ["bdi.com.do"],
    "Vimenca": ["bancovimenca.com"],
    "Lafise": ["lafise.com"],
    "Cibao": ["cibao.com.do"],
}


class GmailError(Exception):
    """Fallo al hablar con Google; el mensaje se puede mostrar al usuario."""


def _fernet() -> Fernet:
    # Clave derivada del secreto JWT: si ese secreto cambia, el usuario solo tiene que reconectar Gmail
    key = hashlib.sha256(f"fydry-gmail:{settings.JWT_SECRET_KEY}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt_token(token: str) -> str:
    return _fernet().encrypt(token.encode()).decode()


def decrypt_token(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken:
        raise GmailError("La conexión con Gmail ya no es válida. Desconecta y vuelve a conectar tu correo.")


def exchange_code(code: str, redirect_uri: str) -> str:
    """Canjea el código de autorización y devuelve el refresh token (con permiso de leer Gmail)."""
    if not settings.GOOGLE_CLIENT_ID or not settings.GOOGLE_CLIENT_SECRET:
        raise GmailError("La conexión con Google no está configurada en el servidor.")
    res = httpx.post(TOKEN_URL, timeout=TIMEOUT, data={
        "code": code,
        "client_id": settings.GOOGLE_CLIENT_ID,
        "client_secret": settings.GOOGLE_CLIENT_SECRET,
        "redirect_uri": redirect_uri,
        "grant_type": "authorization_code",
    })
    if res.status_code != 200:
        raise GmailError("Google no aceptó la autorización. Intenta conectar tu Gmail de nuevo.")
    data = res.json()
    if GMAIL_SCOPE not in data.get("scope", "").split():
        raise GmailError("Para leer tus alertas bancarias debes permitir que FyDry vea tus correos de Gmail.")
    if not data.get("refresh_token"):
        raise GmailError("Google no entregó un permiso permanente. Vuelve a conectar tu Gmail.")
    return data["refresh_token"]


def access_token(refresh_token: str) -> str:
    res = httpx.post(TOKEN_URL, timeout=TIMEOUT, data={
        "refresh_token": refresh_token,
        "client_id": settings.GOOGLE_CLIENT_ID,
        "client_secret": settings.GOOGLE_CLIENT_SECRET,
        "grant_type": "refresh_token",
    })
    if res.status_code != 200:
        raise GmailError("Google retiró el permiso para leer tu correo. Desconecta y vuelve a conectar tu Gmail.")
    return res.json()["access_token"]


def revoke(refresh_token: str) -> None:
    """Retira el permiso en Google (si falla, el token igual se borra de FyDry)."""
    try:
        httpx.post(REVOKE_URL, params={"token": refresh_token}, timeout=TIMEOUT)
    except httpx.HTTPError:
        pass


def _get(token: str, path: str, params=None) -> dict:
    try:
        res = httpx.get(f"{GMAIL_API}{path}", params=params, timeout=TIMEOUT,
                        headers={"Authorization": f"Bearer {token}"})
    except httpx.HTTPError:
        raise GmailError("No se pudo conectar con Gmail. Intenta de nuevo en un momento.")
    if res.status_code == 403:
        raise GmailError("Gmail rechazó la lectura. Revisa que la API de Gmail esté habilitada y vuelve a conectar.")
    if res.status_code != 200:
        raise GmailError("Gmail no respondió como se esperaba. Intenta de nuevo en un momento.")
    return res.json()


def profile_email(token: str) -> str:
    return _get(token, "/profile")["emailAddress"]


def bank_query(since: date) -> str:
    senders = " OR ".join(d for domains in BANK_SENDERS.values() for d in domains)
    return f"from:({senders}) after:{since:%Y/%m/%d}"


def bank_for_sender(sender: str) -> str:
    """Nombre del banco según el dominio del remitente ('' si no se reconoce)."""
    sender = sender.lower()
    return next((bank for bank, domains in BANK_SENDERS.items() if any(d in sender for d in domains)), "")


def list_message_ids(token: str, query: str, limit: int = 50) -> List[str]:
    data = _get(token, "/messages", {"q": query, "maxResults": limit})
    return [m["id"] for m in data.get("messages", [])]


def html_to_text(raw: str) -> str:
    raw = re.sub(r"(?is)<(script|style|head)[^>]*>.*?</\1>", " ", raw)
    raw = re.sub(r"(?i)<br\s*/?>|</(p|div|tr|li|h\d)>", "\n", raw)
    raw = re.sub(r"(?s)<[^>]+>", " ", raw)
    return html.unescape(raw)


def _decode(data: str) -> str:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", errors="replace")


def _body_text(payload: dict) -> str:
    """Texto del correo: la parte text/plain si existe; si no, el HTML convertido a texto."""
    plain, rich = [], []
    stack = [payload]
    while stack:
        part = stack.pop()
        stack.extend(part.get("parts", []))
        data = part.get("body", {}).get("data")
        if not data:
            continue
        mime = part.get("mimeType", "")
        if mime == "text/plain":
            plain.append(_decode(data))
        elif mime == "text/html":
            rich.append(html_to_text(_decode(data)))
    text = "\n".join(plain) or "\n".join(rich)
    lines = (re.sub(r"[ \t\r\f\v]+", " ", line).strip() for line in text.splitlines())
    return "\n".join(line for line in lines if line)


def get_message(token: str, msg_id: str) -> dict:
    data = _get(token, f"/messages/{msg_id}", {"format": "full"})
    headers = {h["name"].lower(): h["value"] for h in data.get("payload", {}).get("headers", [])}
    return {
        "id": msg_id,
        "sender": headers.get("from", ""),
        "subject": headers.get("subject", ""),
        "text": _body_text(data.get("payload", {}))[:6000],
    }
