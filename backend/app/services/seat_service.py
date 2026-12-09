import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import and_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import atomic_write_lock
from app.models import Notification, Seat, SeatBooking, User
from app.services.settings_service import get_all_settings


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def release_stale_bookings(db: Session, now: datetime | None = None) -> dict[str, int]:
    """Auto-release confirmed bookings with no check-in > no_show_minutes after max(slot_start, created_at),
    and mark ended checked_in bookings as completed."""
    now_utc = _ensure_utc(now or datetime.now(timezone.utc))
    no_show_min = int(get_all_settings(db).get("no_show_minutes", 10))
    cutoff = now_utc - timedelta(minutes=no_show_min)

    candidates = (
        db.query(SeatBooking)
        .filter(SeatBooking.status == "confirmed", SeatBooking.slot_start < cutoff)
        .all()
    )
    no_shows: list[SeatBooking] = []
    for b in candidates:
        # If a student books an already-started current slot, give full no_show_min grace from created_at
        # (unless the slot itself has already ended).
        created_utc = _ensure_utc(b.created_at) if b.created_at else _ensure_utc(b.slot_start)
        slot_start_utc = _ensure_utc(b.slot_start)
        slot_end_utc = _ensure_utc(b.slot_end)
        grace_anchor = max(slot_start_utc, created_utc)
        if slot_end_utc <= now_utc or grace_anchor < cutoff:
            b.status = "no_show"
            no_shows.append(b)
            db.add(
                Notification(
                    user_id=b.user_id,
                    title="Seat Reservation Auto-Released",
                    body=f"Seat {b.seat.block}-{b.seat.seat_no} was released because you did not check in within {no_show_min} minutes.",
                    link="/seats",
                )
            )

    completed = (
        db.query(SeatBooking)
        .filter(SeatBooking.status == "checked_in", SeatBooking.slot_end <= now_utc)
        .all()
    )
    for b in completed:
        b.status = "completed"

    if no_shows or completed:
        db.commit()
    return {"no_show_released": len(no_shows), "completed": len(completed)}


def list_seats_with_status(
    db: Session,
    slot_start: datetime | None = None,
    slot_end: datetime | None = None,
    current_user: User | None = None,
) -> list[dict[str, Any]]:
    release_stale_bookings(db)
    now_utc = datetime.now(timezone.utc)
    win_start = _ensure_utc(slot_start) if slot_start else now_utc
    win_end = _ensure_utc(slot_end) if slot_end else (now_utc + timedelta(minutes=1))

    seats = list(db.scalars(select(Seat).order_by(Seat.floor, Seat.block, Seat.pos_y, Seat.pos_x)).all())
    active_bookings = (
        db.query(SeatBooking)
        .filter(
            SeatBooking.status.in_(["confirmed", "checked_in"]),
            SeatBooking.slot_start < win_end,
            SeatBooking.slot_end > win_start,
        )
        .all()
    )
    booking_by_seat: dict[int, SeatBooking] = {b.seat_id: b for b in active_bookings}

    out = []
    for s in seats:
        bk = booking_by_seat.get(s.id)
        if not s.is_active:
            st = "maintenance"
        elif bk:
            st = "occupied" if bk.status == "checked_in" else "reserved"
        else:
            st = "available"
        is_mine = bool(bk and current_user and bk.user_id == current_user.id)
        is_admin = bool(current_user and current_user.role == "admin")
        out.append(
            {
                "id": s.id,
                "floor": s.floor,
                "block": s.block,
                "seat_no": s.seat_no,
                "zone": s.zone,
                "pos_x": s.pos_x,
                "pos_y": s.pos_y,
                "desk_qr_token": s.desk_qr_token,
                "is_active": s.is_active,
                "current_status": st,
                "is_mine": is_mine,
                "my_booking_id": bk.id if is_mine else None,
                "booked_by": f"{bk.user.name} ({bk.user.roll_no})" if (bk and is_admin and bk.user) else None,
            }
        )
    return out


def get_day_slot_counts(db: Session, date_ist: str) -> dict[str, int]:
    """Return active booking counts for each preset 2-hour IST slot on YYYY-MM-DD."""
    presets = [(9, 11), (11, 13), (13, 15), (15, 17), (17, 19)]
    counts: dict[str, int] = {}
    try:
        day_start = datetime.fromisoformat(f"{date_ist}T00:00:00+05:30").astimezone(timezone.utc)
        day_end = day_start + timedelta(days=1)
    except ValueError:
        return counts

    bks = (
        db.query(SeatBooking)
        .filter(
            SeatBooking.status.in_(["confirmed", "checked_in"]),
            SeatBooking.slot_start < day_end,
            SeatBooking.slot_end > day_start,
        )
        .all()
    )
    for sh, eh in presets:
        ws = datetime.fromisoformat(f"{date_ist}T{sh:02d}:00:00+05:30").astimezone(timezone.utc)
        we = datetime.fromisoformat(f"{date_ist}T{eh:02d}:00:00+05:30").astimezone(timezone.utc)
        label = f"{sh:02d}:00-{eh:02d}:00"
        counts[label] = sum(
            1 for b in bks if _ensure_utc(b.slot_start) < we and _ensure_utc(b.slot_end) > ws
        )
    return counts


def check_seats_availability(
    db: Session, seat_ids: list[int], slot_start: datetime, slot_end: datetime
) -> list[dict[str, Any]]:
    release_stale_bookings(db)
    s_start = _ensure_utc(slot_start)
    s_end = _ensure_utc(slot_end)
    if s_end <= s_start:
        raise ValueError("End time must be after start time")

    seats = db.query(Seat).filter(Seat.id.in_(seat_ids)).all()
    seat_map = {s.id: s for s in seats}

    conflicts = (
        db.query(SeatBooking)
        .filter(
            SeatBooking.seat_id.in_(seat_ids),
            SeatBooking.status.in_(["confirmed", "checked_in"]),
            SeatBooking.slot_start < s_end,
            SeatBooking.slot_end > s_start,
        )
        .all()
    )
    conflict_seat_ids = {c.seat_id for c in conflicts}

    results = []
    for sid in seat_ids:
        seat = seat_map.get(sid)
        if not seat:
            results.append({"seat_id": sid, "label": f"#{sid}", "available": False, "reason": "Seat not found"})
        elif not seat.is_active:
            results.append({"seat_id": sid, "label": f"{seat.block}-{seat.seat_no}", "available": False, "reason": "Under maintenance"})
        elif sid in conflict_seat_ids:
            results.append({"seat_id": sid, "label": f"{seat.block}-{seat.seat_no}", "available": False, "reason": "Already booked for this slot"})
        else:
            results.append({"seat_id": sid, "label": f"{seat.block}-{seat.seat_no}", "available": True, "reason": "Available"})
    return results


def book_seats(
    db: Session, user: User, seat_ids: list[int], slot_start: datetime, slot_end: datetime
) -> list[SeatBooking]:
    if not seat_ids:
        raise ValueError("Select at least one seat")
    s_start = _ensure_utc(slot_start)
    s_end = _ensure_utc(slot_end)
    now_utc = datetime.now(timezone.utc)
    if s_end <= s_start:
        raise ValueError("End time must be after start time")
    if s_end <= now_utc:
        raise ValueError("Cannot book a time slot that has already ended. Please pick a current or upcoming slot.")
    if (s_end - s_start) > timedelta(hours=6):
        raise ValueError("Maximum single reservation duration is 6 hours")

    # Release stale bookings before checking conflicts so expired no-shows don't block valid seats
    release_stale_bookings(db, now=now_utc)

    unique_ids = list(dict.fromkeys(seat_ids))

    with atomic_write_lock(db):
        seats = db.query(Seat).filter(Seat.id.in_(unique_ids)).all()
        if len(seats) != len(unique_ids):
            raise ValueError("One or more selected seats do not exist")
        for s in seats:
            if not s.is_active:
                raise ValueError(f"Seat {s.block}-{s.seat_no} is under maintenance")

        conflict = (
            db.query(SeatBooking)
            .filter(
                SeatBooking.seat_id.in_(unique_ids),
                SeatBooking.status.in_(["confirmed", "checked_in"]),
                SeatBooking.slot_start < s_end,
                SeatBooking.slot_end > s_start,
            )
            .first()
        )
        if conflict:
            raise ValueError(
                f"Seat {conflict.seat.block}-{conflict.seat.seat_no} is already booked for that time slot"
            )

        created: list[SeatBooking] = []
        for s in seats:
            token = f"SEATBK:{secrets.token_hex(8).upper()}"
            bk = SeatBooking(
                seat_id=s.id,
                user_id=user.id,
                slot_start=s_start,
                slot_end=s_end,
                status="confirmed",
                checkin_token=token,
            )
            db.add(bk)
            created.append(bk)

        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise ValueError("Seat conflict detected — one of the seats was just booked by someone else")

        for bk in created:
            db.refresh(bk)
        return created


def check_in_seat(db: Session, token: str, actor: User) -> SeatBooking:
    """Supports BOTH:
    1) Student scanning a physical desk QR sticker (DESK:...) for their own active confirmed booking
    2) Admin or student scanning a booking check-in token (SEATBK:...)
    """
    clean = token.strip()
    now_utc = datetime.now(timezone.utc)

    booking: SeatBooking | None = None
    if clean.startswith("DESK:"):
        seat = db.query(Seat).filter(Seat.desk_qr_token == clean).first()
        if not seat:
            raise ValueError("Desk QR not recognized")
        q = db.query(SeatBooking).filter(
            SeatBooking.seat_id == seat.id,
            SeatBooking.status == "confirmed",
            SeatBooking.slot_end > now_utc,
        )
        if actor.role != "admin":
            q = q.filter(SeatBooking.user_id == actor.id)
        booking = q.order_by(SeatBooking.slot_start.asc()).first()
        if not booking:
            raise ValueError(f"No confirmed booking found for {seat.block}-{seat.seat_no}")
    else:
        booking = db.query(SeatBooking).filter(SeatBooking.checkin_token == clean).first()
        if not booking:
            raise ValueError("Booking check-in token not found")
        if actor.role != "admin" and booking.user_id != actor.id:
            raise ValueError("This reservation belongs to another member")

    if booking.status == "checked_in":
        return booking
    if booking.status != "confirmed":
        raise ValueError(f"Cannot check in: booking is {booking.status}")

    booking.status = "checked_in"
    booking.checked_in_at = now_utc
    db.commit()
    db.refresh(booking)
    return booking


def cancel_booking(db: Session, booking_id: int, actor: User) -> SeatBooking:
    bk = db.get(SeatBooking, booking_id)
    if not bk:
        raise ValueError("Booking not found")
    if actor.role != "admin" and bk.user_id != actor.id:
        raise ValueError("You can only cancel your own booking")
    if bk.status in ("completed", "cancelled", "no_show"):
        raise ValueError(f"Booking is already {bk.status}")
    bk.status = "cancelled"
    db.commit()
    db.refresh(bk)
    return bk


def serialize_booking(bk: SeatBooking) -> dict[str, Any]:
    return {
        "id": bk.id,
        "seat_id": bk.seat_id,
        "seat_label": f"{bk.seat.block}-{bk.seat.seat_no}",
        "block": bk.seat.block,
        "floor": bk.seat.floor,
        "zone": bk.seat.zone,
        "user_id": bk.user_id,
        "user_name": bk.user.name,
        "user_roll_no": bk.user.roll_no,
        "slot_start": _ensure_utc(bk.slot_start),
        "slot_end": _ensure_utc(bk.slot_end),
        "status": bk.status,
        "checkin_token": bk.checkin_token,
        "checked_in_at": _ensure_utc(bk.checked_in_at) if bk.checked_in_at else None,
    }


def create_seat_block(db: Session, floor: str, block: str, zone: str, rows: int, cols: int) -> list[Seat]:
    created: list[Seat] = []
    prefix = "".join(ch for ch in block.upper() if ch.isalnum())[:3] or "S"
    seq = 1
    for r in range(rows):
        for c in range(cols):
            seat_no = f"{prefix}{seq:02d}"
            exists = db.query(Seat).filter(Seat.block == block, Seat.seat_no == seat_no).first()
            if not exists:
                seat = Seat(
                    floor=floor,
                    block=block,
                    seat_no=seat_no,
                    zone=zone,
                    pos_x=c,
                    pos_y=r,
                    desk_qr_token=f"DESK:{block.upper().replace(' ', '')}:{seat_no}:{secrets.token_hex(3).upper()}",
                    is_active=True,
                )
                db.add(seat)
                created.append(seat)
            seq += 1
    db.commit()
    return created
