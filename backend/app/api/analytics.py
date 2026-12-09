from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import require_admin
from app.models import User
from app.services.analytics_service import get_admin_analytics

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("/admin")
def admin_dashboard_analytics(
    days: int = Query(default=30, ge=7, le=180),
    user_q: str = Query(default=""),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    return get_admin_analytics(db, days=days, user_query=user_q)
