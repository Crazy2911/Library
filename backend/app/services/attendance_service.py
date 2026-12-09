from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.core.database import atomic_write_lock
from app.models import AttendanceSession, User
from app.services.qr_service import verify_kiosk_token


COOLDOWN_SECONDS = 90  # Prevents accidental double-scan exit right after entry


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def scan_kiosk_attendance(db: Session, user: User, token: str, now_ts: int | None = None) -> dict[str, Any]:
    valid, result = verify_kiosk_token(token, now_ts=now_ts)
    if not valid:
        raise ValueError(result)
    kiosk_id = result

    now_utc = (
        datetime.fromtimestamp(now_ts, tz=timezone.utc)
        if now_ts is not None
        else datetime.now(timezone.utc)
    )

    with atomic_write_lock(db):
        open_session = (
            db.query(AttendanceSession)
            .filter(AttendanceSession.user_id == user.id, AttendanceSession.exit_at.is_(None))
            .first()
        )
        if open_session:
            elapsed = (now_utc - _ensure_utc(open_session.entry_at)).total_seconds()
            if elapsed < COOLDOWN_SECONDS:
                wait = int(COOLDOWN_SECONDS - elapsed)
                raise ValueError(
                    f"Already checked IN just now. Please wait {wait}s before scanning to check OUT."
                )
            open_session.exit_at = now_utc
            db.commit()
            db.refresh(open_session)
            duration_min = max(1, int((_ensure_utc(open_session.exit_at) - _ensure_utc(open_session.entry_at)).total_seconds() // 60))
            return {
                "action": "exit",
                "message": f"Checked OUT — session duration {duration_min} min",
                "session_id": open_session.id,
                "entry_at": open_session.entry_at,
                "exit_at": open_session.exit_at,
                "duration_minutes": duration_min,
            }

        session = AttendanceSession(
            user_id=user.id,
            entry_at=now_utc,
            kiosk_id=kiosk_id,
            auto_closed=False,
        )
        db.add(session)
        db.commit()
        db.refresh(session)
        return {
            "action": "entry",
            "message": f"Welcome to PVPSIT Central Library, {user.name}! Checked IN.",
            "session_id": session.id,
            "entry_at": session.entry_at,
            "exit_at": None,
            "duration_minutes": 0,
        }


def auto_close_open_sessions(db: Session, now: datetime | None = None) -> int:
    now_utc = _ensure_utc(now or datetime.now(timezone.utc))
    open_rows = db.query(AttendanceSession).filter(AttendanceSession.exit_at.is_(None)).all()
    for row in open_rows:
        row.exit_at = now_utc
        row.auto_closed = True
    if open_rows:
        db.commit()
    return len(open_rows)


def get_live_occupancy(db: Session) -> dict[str, Any]:
    open_sessions = (
        db.query(AttendanceSession)
        .filter(AttendanceSession.exit_at.is_(None))
        .order_by(AttendanceSession.entry_at.desc())
        .all()
    )
    by_dept: dict[str, int] = defaultdict(int)
    recent = []
    for s in open_sessions:
        by_dept[s.user.department] += 1
        recent.append(
            {
                "session_id": s.id,
                "user_name": s.user.name,
                "roll_no": s.user.roll_no,
                "department": s.user.department,
                "role": s.user.role,
                "entry_at": s.entry_at,
                "kiosk_id": s.kiosk_id,
            }
        )
    return {
        "inside_count": len(open_sessions),
        "by_department": dict(by_dept),
        "currently_inside": recent[:30],
    }


def get_user_attendance_history(db: Session, user_id: int, days: int = 30) -> dict[str, Any]:
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    sessions = (
        db.query(AttendanceSession)
        .filter(AttendanceSession.user_id == user_id, AttendanceSession.entry_at >= cutoff)
        .order_by(AttendanceSession.entry_at.desc())
        .all()
    )
    now_utc = datetime.now(timezone.utc)
    daily_minutes: dict[str, int] = defaultdict(int)
    total_minutes = 0
    is_inside = False
    items = []

    for s in sessions:
        ent = _ensure_utc(s.entry_at)
        if s.exit_at is None:
            is_inside = True
            mins = max(1, int((now_utc - ent).total_seconds() // 60))
        else:
            mins = max(1, int((_ensure_utc(s.exit_at) - ent).total_seconds() // 60))
        day_key = ent.date().isoformat()
        daily_minutes[day_key] += mins
        total_minutes += mins
        items.append(
            {
                "id": s.id,
                "entry_at": s.entry_at,
                "exit_at": s.exit_at,
                "duration_minutes": mins,
                "auto_closed": s.auto_closed,
                "kiosk_id": s.kiosk_id,
            }
        )

    heatmap = [{"date": d, "minutes": m} for d, m in sorted(daily_minutes.items())]
    return {
        "is_inside": is_inside,
        "total_visits": len(sessions),
        "total_minutes": total_minutes,
        "avg_minutes": round(total_minutes / len(sessions), 1) if sessions else 0,
        "daily_heatmap": heatmap,
        "sessions": items[:50],
    }
