from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.models.financial import PendingNotification
from app.models.push import PushSubscription
from app.models.user import User
from app.services.notify import add_once, push_configured, send_pending_push

router = APIRouter()


class PushKeys(BaseModel):
    p256dh: str = Field(..., min_length=10, max_length=255)
    auth: str = Field(..., min_length=8, max_length=255)


class PushSubscribeRequest(BaseModel):
    """Lo que devuelve PushSubscription.toJSON() en el navegador."""
    endpoint: str = Field(..., pattern=r"^https://", max_length=1000)
    keys: PushKeys


class PushUnsubscribeRequest(BaseModel):
    endpoint: str = Field(..., max_length=1000)


def _require_push() -> None:
    if not push_configured():
        raise HTTPException(status_code=503, detail="Las notificaciones push no están configuradas en el servidor.")


@router.get("/push/public-key")
def push_public_key():
    """Clave pública VAPID con la que el navegador se suscribe."""
    _require_push()
    return {"public_key": settings.VAPID_PUBLIC_KEY.strip()}


@router.post("/push/subscribe")
def push_subscribe(req: PushSubscribeRequest, db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    """Guarda (o actualiza) la suscripción de este dispositivo."""
    _require_push()
    sub = db.query(PushSubscription).filter(PushSubscription.endpoint == req.endpoint).first()
    is_new_user_device = not db.query(PushSubscription.id).filter(PushSubscription.user_id == current_user.id).first()
    if not sub:
        sub = PushSubscription(endpoint=req.endpoint)
        db.add(sub)
    # Si el navegador ya estaba suscrito con otra cuenta, pasa a la actual
    sub.user_id = current_user.id
    sub.p256dh = req.keys.p256dh
    sub.auth = req.keys.auth
    if is_new_user_device:
        # Primer dispositivo: lo pendiente de antes no se envía de golpe, solo lo nuevo desde ahora
        db.query(PendingNotification).filter(
            PendingNotification.user_id == current_user.id, PendingNotification.pushed_at.is_(None)
        ).update({PendingNotification.pushed_at: datetime.utcnow()}, synchronize_session=False)
    db.commit()
    return {"status": "success"}


@router.post("/push/unsubscribe")
def push_unsubscribe(req: PushUnsubscribeRequest, db: Session = Depends(get_db),
                     current_user: User = Depends(get_current_user)):
    db.query(PushSubscription).filter(
        PushSubscription.endpoint == req.endpoint, PushSubscription.user_id == current_user.id
    ).delete(synchronize_session=False)
    db.commit()
    return {"status": "success"}


@router.post("/push/test")
def push_test(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Envía una notificación de prueba a todos los dispositivos del usuario."""
    _require_push()
    if not db.query(PushSubscription.id).filter(PushSubscription.user_id == current_user.id).first():
        raise HTTPException(status_code=400, detail="Activa las notificaciones push en este dispositivo primero.")
    add_once(db, user_id=current_user.id, title="🔔 Notificaciones activadas",
             message="Así te avisará FyDry de cortes, pagos, presupuestos y movimientos.", source="system",
             target_type="account", draft_data="{}", email_message_id=f"push-test-{datetime.utcnow().isoformat()}")
    db.commit()
    sent = send_pending_push(db, current_user)
    return {"status": "success", "sent": sent}
