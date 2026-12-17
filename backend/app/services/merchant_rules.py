"""Normalización de comercios y reglas aprendidas de categorización por usuario."""
import re
import unicodedata
from datetime import datetime
from typing import Optional

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.merchant_rule import MerchantRule

VALID_KINDS = frozenset({"expense", "income"})
_CARD_REF_RE = re.compile(r"\*+\d+")
_LONG_NUM_RE = re.compile(r"\b\d{2,}\b")
_NON_ALNUM_RE = re.compile(r"[^A-Z0-9 ]")
_SPACES_RE = re.compile(r"\s+")


def normalize_merchant(text: str) -> str:
    """Normaliza la descripción de un comercio a una clave estable (o '' si queda < 2 chars)."""
    decomposed = unicodedata.normalize("NFKD", str(text or ""))
    without_accents = "".join(ch for ch in decomposed if not unicodedata.combining(ch)).upper()
    cleaned = _CARD_REF_RE.sub(" ", without_accents)
    cleaned = _LONG_NUM_RE.sub(" ", cleaned)
    cleaned = _NON_ALNUM_RE.sub(" ", cleaned)
    cleaned = _SPACES_RE.sub(" ", cleaned).strip()[:120]
    return cleaned if len(cleaned) >= 2 else ""


def find_merchant_rule(db: Session, user_id: str, description: str, kind: str) -> Optional[str]:
    """Devuelve la categoría aprendida para el comercio/tipo, o None si no existe."""
    if kind not in VALID_KINDS:
        return None
    key = normalize_merchant(description)
    if not key:
        return None
    rule = db.query(MerchantRule).filter(
        MerchantRule.user_id == user_id,
        MerchantRule.merchant_key == key,
        MerchantRule.kind == kind,
    ).first()
    return rule.category if rule else None


def upsert_merchant_rule(
    db: Session,
    user_id: str,
    description: str,
    category: str,
    kind: str,
) -> Optional[MerchantRule]:
    """Crea o actualiza la regla para un comercio (sin commit). Ignora entradas inválidas."""
    if kind not in VALID_KINDS:
        return None
    key = normalize_merchant(description)
    clean_category = str(category or "").strip()[:100]
    if len(key) < 2 or not clean_category:
        return None

    rule = db.query(MerchantRule).filter(
        MerchantRule.user_id == user_id,
        MerchantRule.merchant_key == key,
        MerchantRule.kind == kind,
    ).first()
    if rule:
        rule.category = clean_category
        rule.updated_at = datetime.utcnow()
        return rule

    rule = MerchantRule(
        user_id=user_id,
        merchant_key=key,
        category=clean_category,
        kind=kind,
    )
    try:
        with db.begin_nested():
            db.add(rule)
            db.flush()
    except IntegrityError:
        rule = db.query(MerchantRule).filter(
            MerchantRule.user_id == user_id,
            MerchantRule.merchant_key == key,
            MerchantRule.kind == kind,
        ).first()
        if rule:
            rule.category = clean_category
            rule.updated_at = datetime.utcnow()
    return rule
