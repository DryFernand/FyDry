"""Revisión diaria (Vercel Cron, 8:00 a. m. hora RD): crea las alertas del día y las envía por push."""
import hmac
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from app.api.v1.endpoints.notifications import check_financial_alerts, scan_emails_now
from app.api.v1.endpoints.planning import post_due_recurring
from app.core.config import settings
from app.core.database import get_db
from app.core.sentry import capture_exception
from app.models.financial import EmailIntegration
from app.models.push import PushSubscription
from app.models.user import User
from app.services.notify import add_once, ensure_monthly_summary, send_pending_push, weekly_summary

router = APIRouter()
RD_OFFSET = timedelta(hours=-4)  # República Dominicana: UTC-4 todo el año


def _check_secret(authorization: str) -> None:
    secret = settings.CRON_SECRET.strip()
    if not secret:
        raise HTTPException(status_code=503, detail="CRON_SECRET no está configurado.")
    if not hmac.compare_digest(authorization or "", f"Bearer {secret}"):
        raise HTTPException(status_code=401, detail="No autorizado.")


def run_daily_for_user(db: Session, user: User, today: date) -> None:
    """Lo mismo que pasa al abrir la app (recurrentes, alertas, Gmail) más el resumen de los lunes; luego envía."""
    steps = [lambda: post_due_recurring(db=db, current_user=user), lambda: check_financial_alerts(db=db, current_user=user)]
    integration = db.query(EmailIntegration).filter(EmailIntegration.user_id == user.id).first()
    if integration and integration.refresh_token:
        steps.append(lambda: scan_emails_now(db=db, current_user=user))
    for step in steps:
        try:
            step()
        except HTTPException:
            db.rollback()  # ej. Gmail desconectado o la IA caída: no detiene lo demás
    if today.weekday() == 0 and (user.profile is None or user.profile.weekly_digest):
        summary = weekly_summary(db, user, today)
        if summary:
            key, title, message = summary
            add_once(db, user_id=user.id, title=title, message=message, source="system", target_type="budget",
                     draft_data="{}", email_message_id=key)
            db.commit()
    if today.day == 1 and ensure_monthly_summary(db, user, today):
        db.commit()
    send_pending_push(db, user)


@router.get("/cron/daily")
def cron_daily(authorization: str = Header(""), db: Session = Depends(get_db)):
    _check_secret(authorization)
    today = (datetime.now(timezone.utc) + RD_OFFSET).date()
    # ponytail: recorre en serie a quienes tienen push activo; con muchos usuarios, repartir en lotes o colas
    user_ids = [uid for (uid,) in db.query(PushSubscription.user_id).distinct()]
    done, failed = 0, 0
    for uid in user_ids:
        user = db.query(User).filter(User.id == uid).first()
        if not user:
            continue
        try:
            run_daily_for_user(db, user, today)
            done += 1
        except Exception as e:  # un usuario con datos raros no debe frenar a los demás
            db.rollback()
            failed += 1
            capture_exception(e)
            print(f"[CRON] usuario {uid}: {type(e).__name__}: {str(e)[:200]}")
    return {"status": "success", "users": done, "failed": failed}
