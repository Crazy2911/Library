from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session, selectinload

from app.models import AttendanceSession, Book, BookCopy, Loan, PrintJob, Seat, SeatBooking, User
from app.services.catalog_service import get_rack_heatmap
from app.services.circulation_service import compute_loan_metrics
from app.services.settings_service import get_all_settings


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def get_admin_analytics(db: Session, days: int = 30, user_query: str = "") -> dict[str, Any]:
    cfg = get_all_settings(db)
    fine_rate = int(cfg.get("fine_per_day", 1))
    now_utc = datetime.now(timezone.utc)
    since = now_utc - timedelta(days=days)
    today = date.today()

    # Inventory & User KPIs
    total_titles = db.query(Book).count()
    copies = db.query(BookCopy).all()
    total_copies = len(copies)
    issued_copies = sum(1 for c in copies if c.status == "issued")
    available_copies = sum(1 for c in copies if c.status == "available")

    all_loans = db.query(Loan).options(selectinload(Loan.copy).selectinload(BookCopy.book), selectinload(Loan.user)).all()
    active_loans = [l for l in all_loans if l.returned_at is None]
    overdue_loans = [l for l in active_loans if l.due_date < today]
    total_fines_outstanding = sum(compute_loan_metrics(l, fine_per_day=fine_rate)["fine_outstanding"] for l in all_loans)

    users = db.query(User).all()
    total_users = len(users)
    students_count = sum(1 for u in users if u.role == "student")
    faculty_count = sum(1 for u in users if u.role == "faculty")

    # Inside now
    inside_now = db.query(AttendanceSession).filter(AttendanceSession.exit_at.is_(None)).count()

    # Print revenue
    print_jobs = db.query(PrintJob).all()
    paid_jobs = [p for p in print_jobs if p.status in ("paid", "printed")]
    total_print_revenue = sum(p.cost for p in paid_jobs)
    today_print_revenue = sum(
        p.cost for p in paid_jobs if _ensure_utc(p.created_at).date() == today
    )

    # 1. Most borrowed books
    book_counts: Counter[str] = Counter()
    dept_counts: Counter[str] = Counter()
    borrow_by_day: dict[str, int] = defaultdict(int)
    overdue_by_day: dict[str, int] = defaultdict(int)
    top_borrowers: Counter[tuple[str, str, str]] = Counter()
    subject_month: dict[tuple[str, str], int] = defaultdict(int)

    for l in all_loans:
        title = l.copy.book.title
        subj = l.copy.book.subject
        book_counts[title] += 1
        dept_counts[l.user.department] += 1
        top_borrowers[(l.user.name, l.user.roll_no, l.user.department)] += 1

        iss = _ensure_utc(l.issued_at)
        month_label = iss.strftime("%b %Y")
        subject_month[(subj, month_label)] += 1

        if iss >= since:
            day_str = iss.date().isoformat()
            borrow_by_day[day_str] += 1
            if l.due_date < today and (l.returned_at is None or l.returned_at.date() > l.due_date):
                overdue_by_day[day_str] += 1

    most_borrowed = [{"title": t[:36], "count": c} for t, c in book_counts.most_common(8)]
    department_usage = [{"department": d, "borrows": c} for d, c in dept_counts.most_common()]
    top_members = [
        {"name": n, "roll_no": r, "department": dep, "borrows": c}
        for (n, r, dep), c in top_borrowers.most_common(8)
    ]

    # Borrow & overdue trend series across date range
    trend_days = []
    for offset in range(min(days, 30) - 1, -1, -1):
        d = (today - timedelta(days=offset)).isoformat()
        trend_days.append(
            {
                "date": d[5:],  # MM-DD
                "full_date": d,
                "borrows": borrow_by_day.get(d, 0),
                "overdue": overdue_by_day.get(d, 0),
            }
        )

    # 2. Attendance: peak hours + time spent per day + per user
    sessions = (
        db.query(AttendanceSession)
        .options(selectinload(AttendanceSession.user))
        .filter(AttendanceSession.entry_at >= since)
        .all()
    )
    hour_buckets: Counter[int] = Counter()
    day_durations: dict[str, list[int]] = defaultdict(list)
    user_durations: dict[int, dict[str, Any]] = {}
    active_member_ids = set()

    for s in sessions:
        ent = _ensure_utc(s.entry_at)
        # Shift to IST (+5:30) for human-meaningful peak hours
        ist_ent = ent + timedelta(hours=5, minutes=30)
        hour_buckets[ist_ent.hour] += 1
        active_member_ids.add(s.user_id)

        end_dt = _ensure_utc(s.exit_at) if s.exit_at else now_utc
        mins = max(1, min(600, int((end_dt - ent).total_seconds() // 60)))
        day_durations[ent.date().isoformat()].append(mins)

        u = s.user
        entry = user_durations.setdefault(
            u.id,
            {
                "user_id": u.id,
                "name": u.name,
                "roll_no": u.roll_no,
                "department": u.department,
                "visits": 0,
                "total_minutes": 0,
            },
        )
        entry["visits"] += 1
        entry["total_minutes"] += mins

    peak_hours = [
        {"hour": f"{h:02d}:00", "visits": hour_buckets.get(h, 0)}
        for h in range(8, 21)
    ]

    time_spent_daily = []
    for d in sorted(day_durations.keys())[-14:]:
        vals = day_durations[d]
        time_spent_daily.append(
            {
                "date": d[5:],
                "avg_minutes": round(sum(vals) / len(vals), 1),
                "total_minutes": sum(vals),
                "visits": len(vals),
            }
        )

    per_student_time = list(user_durations.values())
    if user_query.strip():
        q = user_query.strip().lower()
        per_student_time = [
            u for u in per_student_time if q in u["name"].lower() or q in u["roll_no"].lower()
        ]
    per_student_time.sort(key=lambda x: x["total_minutes"], reverse=True)

    # 3. Seat analytics (SeatFinderSRM formulas: occupancy %, no-show rate)
    total_seats = db.query(Seat).filter(Seat.is_active.is_(True)).count()
    seat_bookings = db.query(SeatBooking).filter(SeatBooking.created_at >= since).all()
    total_seat_bks = len(seat_bookings)
    no_show_bks = sum(1 for b in seat_bookings if b.status == "no_show")
    checked_in_bks = sum(1 for b in seat_bookings if b.status in ("checked_in", "completed"))
    active_seat_now = (
        db.query(SeatBooking)
        .filter(
            SeatBooking.status.in_(["confirmed", "checked_in"]),
            SeatBooking.slot_start <= now_utc,
            SeatBooking.slot_end >= now_utc,
        )
        .count()
    )
    seat_stats = {
        "total_seats": total_seats,
        "occupied_now": active_seat_now,
        "occupancy_rate_pct": round((active_seat_now / total_seats) * 100, 1) if total_seats else 0.0,
        "total_bookings_period": total_seat_bks,
        "checked_in_count": checked_in_bks,
        "no_show_rate_pct": round((no_show_bks / total_seat_bks) * 100, 1) if total_seat_bks else 0.0,
    }

    # 4. 3D bar chart data: books borrowed per subject × month
    subjects_top = [s for s, _ in Counter({s: c for (s, _), c in subject_month.items()}).most_common(6)]
    months_seen = sorted(
        {m for (_, m) in subject_month.keys()},
        key=lambda m: datetime.strptime(m, "%b %Y"),
    )[-5:]
    bars_3d = []
    for si, subj in enumerate(subjects_top):
        for mi, mon in enumerate(months_seen):
            bars_3d.append(
                {
                    "subject": subj,
                    "month": mon,
                    "x": si,
                    "z": mi,
                    "count": subject_month.get((subj, mon), 0),
                }
            )

    return {
        "kpis": {
            "total_titles": total_titles,
            "total_copies": total_copies,
            "issued_copies": issued_copies,
            "available_copies": available_copies,
            "overdue_count": len(overdue_loans),
            "total_fines_outstanding": total_fines_outstanding,
            "total_users": total_users,
            "students_count": students_count,
            "faculty_count": faculty_count,
            "active_members_period": len(active_member_ids),
            "inside_now": inside_now,
            "total_print_revenue": total_print_revenue,
            "today_print_revenue": today_print_revenue,
        },
        "most_borrowed": most_borrowed,
        "borrow_trend": trend_days,
        "department_usage": department_usage,
        "top_borrowers": top_members,
        "peak_hours": peak_hours,
        "time_spent_daily": time_spent_daily,
        "per_student_time": per_student_time[:15],
        "seat_stats": seat_stats,
        "bars_3d": {
            "subjects": subjects_top,
            "months": months_seen,
            "cells": bars_3d,
        },
        "rack_heatmap": get_rack_heatmap(db),
    }
