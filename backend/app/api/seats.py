from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.deps import get_current_user, require_admin
from app.models import Seat, SeatBooking, User
from app.schemas.schemas import (
    SeatAvailabilityQuery,
    SeatBlockCreate,
    SeatBookRequest,
    SeatCheckInRequest,
)
from app.services.seat_service import (
    book_seats,
    cancel_booking,
    check_in_seat,
    check_seats_availability,
    create_seat_block,
    get_day_slot_counts,
    list_seats_with_status,
    release_stale_bookings,
    serialize_booking,
)

router = APIRouter(prefix="/api/seats", tags=["seats"])


@router.get("")
def list_seats(
    slot_start: datetime | None = Query(default=None),
    slot_end: datetime | None = Query(default=None),
    date_ist: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    items = list_seats_with_status(db, slot_start=slot_start, slot_end=slot_end, current_user=user)
    slot_counts = get_day_slot_counts(db, date_ist) if date_ist else {}
    return {"items": items, "slot_counts": slot_counts}


@router.post("/availability")
def availability(
    payload: SeatAvailabilityQuery,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    try:
        results = check_seats_availability(db, payload.seat_ids, payload.slot_start, payload.slot_end)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"results": results, "all_available": all(r["available"] for r in results)}


@router.post("/book")
def book(
    payload: SeatBookRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    try:
        created = book_seats(db, user, payload.seat_ids, payload.slot_start, payload.slot_end)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    return {"bookings": [serialize_booking(b) for b in created]}


@router.get("/my-bookings")
def my_bookings(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    release_stale_bookings(db)
    rows = (
        db.query(SeatBooking)
        .options(selectinload(SeatBooking.seat), selectinload(SeatBooking.user))
        .filter(SeatBooking.user_id == user.id)
        .order_by(SeatBooking.slot_start.desc())
        .limit(30)
        .all()
    )
    return {"items": [serialize_booking(b) for b in rows]}


@router.post("/check-in")
def check_in(
    payload: SeatCheckInRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    try:
        bk = check_in_seat(db, payload.token, user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return serialize_booking(bk)


@router.post("/bookings/{booking_id}/cancel")
def cancel(booking_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    try:
        bk = cancel_booking(db, booking_id, user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return serialize_booking(bk)


# ---- Admin ----
@router.get("/admin/bookings")
def admin_bookings(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    release_stale_bookings(db)
    rows = (
        db.query(SeatBooking)
        .options(selectinload(SeatBooking.seat), selectinload(SeatBooking.user))
        .order_by(SeatBooking.created_at.desc())
        .limit(100)
        .all()
    )
    return {"items": [serialize_booking(b) for b in rows]}


@router.post("/admin/blocks")
def admin_create_block(payload: SeatBlockCreate, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    created = create_seat_block(db, payload.floor, payload.block, payload.zone, payload.rows, payload.cols)
    return {"created_count": len(created)}


@router.patch("/admin/seats/{seat_id}/toggle")
def admin_toggle_seat(seat_id: int, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    seat = db.get(Seat, seat_id)
    if not seat:
        raise HTTPException(status_code=404, detail="Seat not found")
    seat.is_active = not seat.is_active
    db.commit()
    return {"id": seat.id, "is_active": seat.is_active}
