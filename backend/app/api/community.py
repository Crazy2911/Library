"""Community, Engagement & Campus Operations API:
- Department-scoped Faculty <-> Student Doubt Messaging (strict same-department access control)
- Admin Announcements Popup (shown once per user on login via announcement_dismissals) + Past History
- Student & Faculty Top Performers Leaderboard (Top 3 podium + Ranks #4..#20)
- Library Holidays & Timings Calendar + Real-Time Open/Closed/Holiday Status
"""
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.deps import get_current_user, require_admin
from app.models import (
    Announcement,
    AnnouncementDismissal,
    AttendanceSession,
    DepartmentMessage,
    LibraryHoliday,
    Loan,
    Notification,
    User,
)
from app.services.settings_service import get_all_settings

router = APIRouter(prefix="/api/community", tags=["community"])


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _ist_now() -> datetime:
    return datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)


# ============================================================================
# 1. DEPARTMENT-SCOPED FACULTY <-> STUDENT DOUBT MESSAGING
# ============================================================================
def _dept_key(dept: str | None) -> str:
    return (dept or "").strip().lower()


@router.get("/doubts/contacts")
def doubt_contacts(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Students see ONLY Faculty in their own department; Faculty see ONLY Students in their own department."""
    if user.role not in ("student", "faculty"):
        raise HTTPException(status_code=403, detail="Department doubt messaging is for Students and Faculty")

    peer_role = "faculty" if user.role == "student" else "student"
    my_dept = _dept_key(user.department)

    peers = [
        u
        for u in db.query(User).filter(User.role == peer_role, User.is_active.is_(True)).order_by(User.name.asc()).all()
        if _dept_key(u.department) == my_dept
    ]

    # Fetch all messages involving this user for unread counts & last message preview
    if user.role == "student":
        msgs = (
            db.query(DepartmentMessage)
            .filter(DepartmentMessage.student_id == user.id)
            .order_by(DepartmentMessage.created_at.desc())
            .all()
        )
    else:
        msgs = (
            db.query(DepartmentMessage)
            .filter(DepartmentMessage.faculty_id == user.id)
            .order_by(DepartmentMessage.created_at.desc())
            .all()
        )

    last_by_peer: dict[int, DepartmentMessage] = {}
    unread_by_peer: dict[int, int] = defaultdict(int)
    for m in msgs:
        pid = m.faculty_id if user.role == "student" else m.student_id
        if pid not in last_by_peer:
            last_by_peer[pid] = m
        if m.sender_id != user.id and not m.is_read:
            unread_by_peer[pid] += 1

    contacts = []
    for p in peers:
        last_m = last_by_peer.get(p.id)
        contacts.append(
            {
                "id": p.id,
                "name": p.name,
                "roll_no": p.roll_no,
                "email": p.email,
                "role": p.role,
                "department": p.department,
                "unread_count": unread_by_peer.get(p.id, 0),
                "last_message": last_m.body[:100] if last_m else None,
                "last_at": _ensure_utc(last_m.created_at) if last_m else None,
            }
        )

    # Sort contacts with active conversations / unread messages first
    contacts.sort(key=lambda c: (c["unread_count"] > 0, c["last_at"] is not None, str(c["last_at"] or "")), reverse=True)
    return {
        "department": user.department,
        "my_role": user.role,
        "peer_role": peer_role,
        "total_unread": sum(c["unread_count"] for c in contacts),
        "contacts": contacts,
    }


def _verify_department_pair(user: User, peer: User | None) -> tuple[int, int]:
    if user.role not in ("student", "faculty"):
        raise HTTPException(status_code=403, detail="Department doubt messaging is for Students and Faculty")
    if not peer or not peer.is_active:
        raise HTTPException(status_code=404, detail="Recipient not found")
    expected_peer_role = "faculty" if user.role == "student" else "student"
    if peer.role != expected_peer_role:
        raise HTTPException(status_code=403, detail="Messaging is strictly between Students and Faculty")
    if _dept_key(user.department) != _dept_key(peer.department):
        raise HTTPException(
            status_code=403,
            detail=f"Department access restricted: you can only message {expected_peer_role} in your own department ({user.department}).",
        )
    student_id = user.id if user.role == "student" else peer.id
    faculty_id = peer.id if user.role == "student" else user.id
    return student_id, faculty_id


@router.get("/doubts/thread/{peer_id}")
def get_doubt_thread(peer_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    peer = db.get(User, peer_id)
    student_id, faculty_id = _verify_department_pair(user, peer)

    msgs = (
        db.query(DepartmentMessage)
        .filter(
            DepartmentMessage.student_id == student_id,
            DepartmentMessage.faculty_id == faculty_id,
        )
        .order_by(DepartmentMessage.created_at.asc())
        .all()
    )

    changed = False
    for m in msgs:
        if m.sender_id != user.id and not m.is_read:
            m.is_read = True
            changed = True
    if changed:
        db.commit()

    return {
        "department": user.department,
        "peer": {
            "id": peer.id,
            "name": peer.name,
            "roll_no": peer.roll_no,
            "role": peer.role,
            "department": peer.department,
        },
        "messages": [
            {
                "id": m.id,
                "sender_id": m.sender_id,
                "is_mine": m.sender_id == user.id,
                "body": m.body,
                "is_read": m.is_read,
                "created_at": _ensure_utc(m.created_at),
            }
            for m in msgs
        ],
    }


@router.post("/doubts/thread/{peer_id}")
def send_doubt_message(
    peer_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    body = str(payload.get("body") or "").strip()
    if not body:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    if len(body) > 2000:
        raise HTTPException(status_code=400, detail="Message too long (max 2000 characters)")

    peer = db.get(User, peer_id)
    student_id, faculty_id = _verify_department_pair(user, peer)

    msg = DepartmentMessage(
        department=user.department,
        student_id=student_id,
        faculty_id=faculty_id,
        sender_id=user.id,
        body=body,
        is_read=False,
    )
    db.add(msg)
    db.add(
        Notification(
            user_id=peer.id,
            title=f"New Doubt Message ({user.department})",
            body=f"{user.name} ({user.roll_no}): {body[:120]}",
            link="/doubts",
        )
    )
    db.commit()
    db.refresh(msg)
    return {
        "id": msg.id,
        "sender_id": msg.sender_id,
        "is_mine": True,
        "body": msg.body,
        "is_read": msg.is_read,
        "created_at": _ensure_utc(msg.created_at),
    }


# ============================================================================
# 2. ADMIN ANNOUNCEMENTS (ONCE-PER-USER LOGIN POPUP + PAST HISTORY)
# ============================================================================
def _serialize_announcement(a: Announcement, dismissed_ids: set[int]) -> dict[str, Any]:
    return {
        "id": a.id,
        "title": a.title,
        "body": a.body,
        "category": a.category,
        "is_active": a.is_active,
        "author_name": a.author.name if a.author else "PVPSIT Library Admin",
        "created_at": _ensure_utc(a.created_at),
        "dismissed": a.id in dismissed_ids,
    }


@router.get("/announcements/unseen")
def unseen_announcements(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Return active announcements that THIS user has never dismissed yet (shown once on login)."""
    dismissed_ids = {
        r[0]
        for r in db.query(AnnouncementDismissal.announcement_id)
        .filter(AnnouncementDismissal.user_id == user.id)
        .all()
    }
    rows = (
        db.query(Announcement)
        .options(selectinload(Announcement.author))
        .filter(Announcement.is_active.is_(True))
        .order_by(Announcement.created_at.desc())
        .all()
    )
    unseen = [_serialize_announcement(a, dismissed_ids) for a in rows if a.id not in dismissed_ids]
    return {"items": unseen}


@router.post("/announcements/{announcement_id}/dismiss")
def dismiss_announcement(
    announcement_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ann = db.get(Announcement, announcement_id)
    if not ann:
        raise HTTPException(status_code=404, detail="Announcement not found")
    exists = (
        db.query(AnnouncementDismissal)
        .filter(
            AnnouncementDismissal.announcement_id == announcement_id,
            AnnouncementDismissal.user_id == user.id,
        )
        .first()
    )
    if not exists:
        db.add(AnnouncementDismissal(announcement_id=announcement_id, user_id=user.id))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
    return {"ok": True, "announcement_id": announcement_id}


@router.get("/announcements")
def list_announcements(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Full history of current & past library announcements."""
    dismissed_ids = {
        r[0]
        for r in db.query(AnnouncementDismissal.announcement_id)
        .filter(AnnouncementDismissal.user_id == user.id)
        .all()
    }
    rows = (
        db.query(Announcement)
        .options(selectinload(Announcement.author))
        .order_by(Announcement.created_at.desc())
        .limit(80)
        .all()
    )
    return {"items": [_serialize_announcement(a, dismissed_ids) for a in rows]}


@router.post("/announcements")
def create_announcement(
    payload: dict,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    title = str(payload.get("title") or "").strip()
    body = str(payload.get("body") or "").strip()
    category = str(payload.get("category") or "general").strip().lower()
    if not title or not body:
        raise HTTPException(status_code=400, detail="Title and message body are required")
    if category not in ("general", "exam", "holiday", "event"):
        category = "general"

    ann = Announcement(
        title=title[:200],
        body=body,
        category=category,
        is_active=True,
        created_by=admin.id,
    )
    db.add(ann)
    db.commit()
    db.refresh(ann)
    return _serialize_announcement(ann, set())


@router.patch("/announcements/{announcement_id}/toggle")
def toggle_announcement(
    announcement_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    ann = db.get(Announcement, announcement_id)
    if not ann:
        raise HTTPException(status_code=404, detail="Announcement not found")
    ann.is_active = not ann.is_active
    db.commit()
    return {"id": ann.id, "is_active": ann.is_active}


@router.delete("/announcements/{announcement_id}")
def delete_announcement(
    announcement_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    ann = db.get(Announcement, announcement_id)
    if not ann:
        raise HTTPException(status_code=404, detail="Announcement not found")
    db.delete(ann)
    db.commit()
    return {"ok": True}


# ============================================================================
# 3. TOP PERFORMERS STUDY LEADERBOARD (TOP 3 PODIUM + RANKS #4..#20)
# ============================================================================
@router.get("/leaderboard")
def study_leaderboard(
    days: int = Query(default=90, ge=7, le=365),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    now_utc = datetime.now(timezone.utc)
    since = now_utc - timedelta(days=days)
    today = date.today()

    students = db.query(User).filter(User.role == "student", User.is_active.is_(True)).all()
    sessions = (
        db.query(AttendanceSession)
        .filter(AttendanceSession.entry_at >= since)
        .all()
    )
    loans = db.query(Loan).filter(Loan.issued_at >= since).all()

    visits_by_u: dict[int, int] = defaultdict(int)
    mins_by_u: dict[int, int] = defaultdict(int)
    for s in sessions:
        ent = _ensure_utc(s.entry_at)
        end = _ensure_utc(s.exit_at) if s.exit_at else now_utc
        dur = max(1, min(600, int((end - ent).total_seconds() // 60)))
        visits_by_u[s.user_id] += 1
        mins_by_u[s.user_id] += dur

    books_read_by_u: dict[int, int] = defaultdict(int)
    on_time_by_u: dict[int, int] = defaultdict(int)
    overdue_days_by_u: dict[int, int] = defaultdict(int)
    for l in loans:
        books_read_by_u[l.user_id] += 1
        if l.returned_at is not None:
            if l.returned_at.date() <= l.due_date:
                on_time_by_u[l.user_id] += 1
            else:
                overdue_days_by_u[l.user_id] += (l.returned_at.date() - l.due_date).days
        elif l.due_date < today:
            overdue_days_by_u[l.user_id] += (today - l.due_date).days

    ranked = []
    for st in students:
        visits = visits_by_u.get(st.id, 0)
        mins = mins_by_u.get(st.id, 0)
        hours = round(mins / 60.0, 1)
        books_read = books_read_by_u.get(st.id, 0)
        on_time = on_time_by_u.get(st.id, 0)
        od_days = overdue_days_by_u.get(st.id, 0)

        # Transparent motivating points formula
        score = max(0, int(visits * 10 + mins * 0.25 + books_read * 22 + on_time * 15 - od_days * 3))
        badge = (
            "Scholar Legend"
            if score >= 900
            else "Library Champion"
            if score >= 600
            else "Avid Reader"
            if score >= 350
            else "Rising Learner"
        )
        ranked.append(
            {
                "user_id": st.id,
                "name": st.name,
                "roll_no": st.roll_no,
                "department": st.department,
                "visits": visits,
                "study_minutes": mins,
                "study_hours": hours,
                "books_borrowed": books_read,
                "on_time_returns": on_time,
                "score": score,
                "badge": badge,
                "is_me": st.id == user.id,
            }
        )

    ranked.sort(key=lambda r: (-r["score"], -r["study_minutes"], -r["books_borrowed"], r["name"]))
    for idx, r in enumerate(ranked, start=1):
        r["rank"] = idx

    my_entry = next((r for r in ranked if r["is_me"]), None)
    return {
        "days": days,
        "total_students": len(ranked),
        "top3": ranked[:3],
        "rest": ranked[3:18],  # Top 3 + next 15 (18 total, guaranteeing >= 10 below podium)
        "my_rank": my_entry,
    }


# ============================================================================
# 4. LIBRARY HOLIDAYS & TIMINGS CALENDAR + LIVE STATUS
# ============================================================================
@router.get("/holidays")
def list_holidays_and_status(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    cfg = get_all_settings(db)
    open_hr = int(cfg.get("library_open_hour", 8))
    close_hr = int(cfg.get("library_close_hour", 20))
    regular_hours = f"{open_hr:02d}:00 – {close_hr:02d}:00 (Mon–Sat)"

    ist_now = _ist_now()
    today_ist = ist_now.date()
    cur_hr = ist_now.hour

    all_holidays = db.query(LibraryHoliday).order_by(LibraryHoliday.holiday_date.asc()).all()
    today_hol = next((h for h in all_holidays if h.holiday_date == today_ist), None)
    is_sunday = today_ist.weekday() == 6

    if today_hol and today_hol.holiday_type == "holiday":
        is_open_now = False
        status_tone = "holiday"
        status_label = f"Closed Today — Holiday: {today_hol.title}"
        today_hours = "Closed (Holiday)"
    elif today_hol and today_hol.holiday_type == "half_day":
        is_open_now = 9 <= cur_hr < 13
        status_tone = "extended" if is_open_now else "closed"
        today_hours = today_hol.custom_hours or "09:00 – 13:00 (Half Day)"
        status_label = f"Half-Day Schedule ({today_hol.title}) · {today_hours}"
    elif today_hol and today_hol.holiday_type == "exam_extended":
        is_open_now = open_hr <= cur_hr < 22
        status_tone = "open" if is_open_now else "closed"
        today_hours = today_hol.custom_hours or f"{open_hr:02d}:00 – 22:00 (Exam Extended)"
        status_label = f"Exam Extended Hours ({today_hol.title}) · {today_hours}"
    elif is_sunday:
        is_open_now = False
        status_tone = "holiday"
        today_hours = "Closed (Sunday Weekly Off)"
        status_label = "Closed Today — Sunday Weekly Off"
    else:
        is_open_now = open_hr <= cur_hr < close_hr
        status_tone = "open" if is_open_now else "closed"
        today_hours = f"{open_hr:02d}:00 – {close_hr:02d}:00"
        status_label = (
            f"Open Now · Closes at {close_hr:02d}:00 IST"
            if is_open_now
            else f"Closed Now · Regular Hours {today_hours} IST"
        )

    serialized = [
        {
            "id": h.id,
            "holiday_date": h.holiday_date.isoformat(),
            "day_name": h.holiday_date.strftime("%A"),
            "title": h.title,
            "holiday_type": h.holiday_type,
            "custom_hours": h.custom_hours or ("Closed" if h.holiday_type == "holiday" else "09:00 – 13:00"),
            "note": h.note,
            "is_past": h.holiday_date < today_ist,
            "is_today": h.holiday_date == today_ist,
        }
        for h in all_holidays
    ]
    upcoming = [h for h in serialized if not h["is_past"]]
    next_holiday = next((h for h in upcoming if h["holiday_type"] == "holiday"), None)

    return {
        "today_ist": today_ist.isoformat(),
        "is_open_now": is_open_now,
        "status_tone": status_tone,
        "status_label": status_label,
        "today_hours": today_hours,
        "regular_hours": regular_hours,
        "open_hour": open_hr,
        "close_hour": close_hr,
        "weekly_off": "Sunday",
        "today_holiday": next((h for h in serialized if h["is_today"]), None),
        "next_holiday": next_holiday,
        "upcoming": upcoming,
        "holidays": serialized,
    }


@router.post("/holidays")
def create_holiday(
    payload: dict,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    raw_date = str(payload.get("holiday_date") or "").strip()
    title = str(payload.get("title") or "").strip()
    htype = str(payload.get("holiday_type") or "holiday").strip().lower()
    if not raw_date or not title:
        raise HTTPException(status_code=400, detail="Date and title are required")
    try:
        hdate = date.fromisoformat(raw_date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Use YYYY-MM-DD date format")
    if htype not in ("holiday", "half_day", "exam_extended"):
        htype = "holiday"

    custom_hours = (payload.get("custom_hours") or "").strip() or (
        "Closed" if htype == "holiday" else ("09:00 – 13:00" if htype == "half_day" else "08:00 – 22:00")
    )
    existing = db.query(LibraryHoliday).filter(LibraryHoliday.holiday_date == hdate).first()
    if existing:
        existing.title = title[:160]
        existing.holiday_type = htype
        existing.custom_hours = custom_hours[:80]
        existing.note = (payload.get("note") or "").strip() or None
        db.commit()
        db.refresh(existing)
        hol = existing
    else:
        hol = LibraryHoliday(
            holiday_date=hdate,
            title=title[:160],
            holiday_type=htype,
            custom_hours=custom_hours[:80],
            note=(payload.get("note") or "").strip() or None,
            created_by=admin.id,
        )
        db.add(hol)
        db.commit()
        db.refresh(hol)
    return {
        "id": hol.id,
        "holiday_date": hol.holiday_date.isoformat(),
        "title": hol.title,
        "holiday_type": hol.holiday_type,
        "custom_hours": hol.custom_hours,
        "note": hol.note,
    }


@router.delete("/holidays/{holiday_id}")
def delete_holiday(holiday_id: int, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    hol = db.get(LibraryHoliday, holiday_id)
    if not hol:
        raise HTTPException(status_code=404, detail="Holiday not found")
    db.delete(hol)
    db.commit()
    return {"ok": True}
