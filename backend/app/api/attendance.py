from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_user, require_admin
from app.models import User
from app.schemas.schemas import AttendanceScanRequest
from app.services.attendance_service import (
    auto_close_open_sessions,
    get_live_occupancy,
    get_user_attendance_history,
    scan_kiosk_attendance,
)
from app.services.qr_service import create_kiosk_token, generate_qr_data_url

router = APIRouter(prefix="/api/attendance", tags=["attendance"])


@router.get("/kiosk/token")
def kiosk_token(
    kiosk_id: str = Query(default="MAIN-KIOSK"),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    tok = create_kiosk_token(kiosk_id=kiosk_id, step_seconds=30)
    tok["qr_data_url"] = generate_qr_data_url(tok["token"], box_size=10)
    tok["occupancy"] = get_live_occupancy(db)
    return tok


@router.post("/scan")
def scan(payload: AttendanceScanRequest, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    try:
        return scan_kiosk_attendance(db, user, payload.token)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/my-history")
def my_history(days: int = Query(default=30, ge=1, le=180), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return get_user_attendance_history(db, user.id, days=days)


@router.get("/live")
def live_occupancy(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return get_live_occupancy(db)


@router.post("/admin/auto-close")
def admin_auto_close(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    closed = auto_close_open_sessions(db)
    return {"closed_sessions": closed}
