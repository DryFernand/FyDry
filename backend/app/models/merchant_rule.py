import uuid
from sqlalchemy import Column, ForeignKey, Index, String
from app.core.database import Base
from app.models.base import TimestampMixin


class MerchantRule(Base, TimestampMixin):
    """Regla aprendida por usuario para asignar categoría a un comercio normalizado."""
    __tablename__ = "merchant_rules"
    __table_args__ = (
        Index("uq_merchant_rules_user_merchant_kind", "user_id", "merchant_key", "kind", unique=True),
    )

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    merchant_key = Column(String(120), nullable=False)
    category = Column(String(100), nullable=False)
    kind = Column(String(10), nullable=False)  # "expense" | "income"
