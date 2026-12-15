import uuid
from sqlalchemy import Column, String, ForeignKey
from app.core.database import Base
from app.models.base import TimestampMixin


class PushSubscription(Base, TimestampMixin):
    """Suscripción Web Push de un dispositivo (navegador del teléfono o la PC) de un usuario."""
    __tablename__ = "push_subscriptions"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    # La URL del servicio push del navegador identifica al dispositivo
    endpoint = Column(String(1000), nullable=False, unique=True)
    p256dh = Column(String(255), nullable=False)
    auth = Column(String(255), nullable=False)
    user_agent = Column(String(255), nullable=True)
