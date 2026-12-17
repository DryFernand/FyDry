"""Inicialización opcional de Sentry con filtrado de errores 4xx y PII/datos financieros."""
import re
from typing import Any, Optional

from fastapi import HTTPException as FastAPIHTTPException
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings

REDACTED = "[REDACTED]"
ALLOWED_HEADERS = frozenset({
    "content-type",
    "user-agent",
    "accept",
    "accept-language",
})
DROPPED_BREADCRUMB_CATEGORIES = frozenset({"query", "sqlalchemy"})
SQL_DATA_KEYS = frozenset({"db.statement", "query", "sql"})
SENSITIVE_KEY_PARTS = (
    "password",
    "token",
    "secret",
    "authorization",
    "cookie",
    "draftdata",
    "apikey",
    "refresh",
    "otp",
    "cardnumber",
    "accountnumber",
    "balance",
    "amount",
    "email",
    "phone",
    "cvv",
    "pin",
    "iban",
    "cedula",
    "rnc",
    "privatekey",
    "credential",
)
_KEY_NORMALIZE_RE = re.compile(r"[_-]")

_initialized = False


def _strip_query(value: Any) -> Any:
    if isinstance(value, str):
        return value.split("?", 1)[0]
    return value


def _is_sensitive_key(key: Any) -> bool:
    normalized = _KEY_NORMALIZE_RE.sub("", str(key).lower())
    return any(part in normalized for part in SENSITIVE_KEY_PARTS)


def _scrub(
    value: Any,
    *,
    max_depth: int = 10,
    _depth: int = 0,
    _seen: Optional[set[int]] = None,
) -> Any:
    if not isinstance(value, (dict, list, tuple)):
        return value
    if _depth >= max_depth:
        return REDACTED
    obj_id = id(value)
    if _seen is None:
        _seen = set()
    if obj_id in _seen:
        return REDACTED
    _seen.add(obj_id)
    try:
        if isinstance(value, dict):
            return {
                k: REDACTED
                if _is_sensitive_key(k)
                else _scrub(v, max_depth=max_depth, _depth=_depth + 1, _seen=_seen)
                for k, v in value.items()
            }
        items = [_scrub(item, max_depth=max_depth, _depth=_depth + 1, _seen=_seen) for item in value]
        return tuple(items) if isinstance(value, tuple) else items
    finally:
        _seen.discard(obj_id)


def _is_sql_breadcrumb(crumb: dict[str, Any]) -> bool:
    category = str(crumb.get("category") or "").lower()
    if category in DROPPED_BREADCRUMB_CATEGORIES or str(crumb.get("type") or "").lower() == "query":
        return True
    data = crumb.get("data")
    if isinstance(data, dict) and any(str(k).lower() in SQL_DATA_KEYS for k in data):
        return True
    return False


def _clean_breadcrumb(crumb: Any) -> Any:
    if not isinstance(crumb, dict):
        return crumb
    if _is_sql_breadcrumb(crumb):
        return None
    data = crumb.get("data")
    if isinstance(data, dict):
        cleaned = _scrub(data)
        if "url" in cleaned:
            cleaned["url"] = _strip_query(cleaned["url"])
        crumb["data"] = cleaned
    return crumb


def _before_breadcrumb(crumb: dict[str, Any], hint: Optional[dict[str, Any]]) -> Optional[dict[str, Any]]:
    return _clean_breadcrumb(crumb)


def _strip_frame_vars(event: dict[str, Any]) -> None:
    for section in ("exception", "threads"):
        container = event.get(section)
        values = container.get("values") if isinstance(container, dict) else None
        if not isinstance(values, list):
            continue
        for entry in values:
            stacktrace = entry.get("stacktrace") if isinstance(entry, dict) else None
            frames = stacktrace.get("frames") if isinstance(stacktrace, dict) else None
            if not isinstance(frames, list):
                continue
            for frame in frames:
                if isinstance(frame, dict):
                    frame.pop("vars", None)


def _scrub_event(event: dict[str, Any]) -> dict[str, Any]:
    _strip_frame_vars(event)

    request = event.get("request")
    if isinstance(request, dict):
        for field in ("data", "query_string", "cookies"):
            request.pop(field, None)
        if "url" in request:
            request["url"] = _strip_query(request["url"])
        headers = request.get("headers")
        if isinstance(headers, dict):
            filtered = {k: v for k, v in headers.items() if str(k).lower() in ALLOWED_HEADERS}
            if filtered:
                request["headers"] = filtered
            else:
                request.pop("headers", None)

    user = event.get("user")
    if isinstance(user, dict):
        if "id" in user:
            event["user"] = {"id": user["id"]}
        else:
            event.pop("user", None)

    for section in ("extra", "contexts", "tags"):
        if section in event and isinstance(event[section], dict):
            event[section] = _scrub(event[section])

    breadcrumbs = event.get("breadcrumbs")
    if isinstance(breadcrumbs, list):
        event["breadcrumbs"] = [c for c in (_clean_breadcrumb(item) for item in breadcrumbs) if c is not None]
    elif isinstance(breadcrumbs, dict) and isinstance(breadcrumbs.get("values"), list):
        breadcrumbs["values"] = [
            c for c in (_clean_breadcrumb(item) for item in breadcrumbs["values"]) if c is not None
        ]

    return event


def _before_send(event: dict[str, Any], hint: Optional[dict[str, Any]]) -> Optional[dict[str, Any]]:
    exc_info = hint.get("exc_info") if hint else None
    if exc_info and len(exc_info) >= 2:
        exc = exc_info[1]
        if isinstance(exc, (FastAPIHTTPException, StarletteHTTPException)) and exc.status_code < 500:
            return None
    return _scrub_event(event)


def _before_send_transaction(event: dict[str, Any], hint: Optional[dict[str, Any]]) -> Optional[dict[str, Any]]:
    _scrub_event(event)
    spans = event.get("spans")
    if isinstance(spans, list):
        for span in spans:
            if not isinstance(span, dict):
                continue
            data = span.get("data")
            if isinstance(data, dict):
                cleaned = _scrub(data)
                if "url" in cleaned:
                    cleaned["url"] = _strip_query(cleaned["url"])
                cleaned.pop("http.query", None)
                span["data"] = cleaned
            if isinstance(span.get("description"), str) and "?" in span["description"]:
                span["description"] = _strip_query(span["description"])
    return event


def init_sentry() -> bool:
    global _initialized
    dsn = settings.SENTRY_DSN.strip()
    if not dsn:
        return False

    import sentry_sdk

    sentry_sdk.init(
        dsn=dsn,
        environment=settings.ENVIRONMENT,
        traces_sample_rate=settings.SENTRY_TRACES_SAMPLE_RATE,
        send_default_pii=False,
        include_local_variables=False,
        before_send=_before_send,
        before_send_transaction=_before_send_transaction,
        before_breadcrumb=_before_breadcrumb,
    )
    _initialized = True
    return True


def capture_exception(exc: BaseException) -> None:
    if not _initialized:
        return

    import sentry_sdk

    sentry_sdk.capture_exception(exc)
