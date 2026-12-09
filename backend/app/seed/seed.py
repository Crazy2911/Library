"""Idempotent database seeder for Smart Library Hub (PVPSIT Central Library).

Usage:
  python -m app.seed.seed           # Seed if empty
  python -m app.seed.seed --reset   # Drop & rebuild fresh demo data
"""
import argparse
import csv
import random
import secrets
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine
from app.core.security import hash_password
from app.models import (
    AttendanceSession,
    Book,
    BookCopy,
    BookRequest,
    EmailLog,
    Loan,
    Notification,
    PrintJob,
    Seat,
    SeatBooking,
    TodoItem,
    User,
)
from app.seed.engineering_books import ENGINEERING_BOOKS, PVPSIT_RACK_DIRECTORY
from app.services.catalog_service import isbn_to_cover_url
from app.services.settings_service import DEFAULT_SETTINGS, set_settings

_RACK_INFO_MAP = {r["rack_no"]: r for r in PVPSIT_RACK_DIRECTORY}

_SUBJECT_OVERVIEW = {
    "CSE": "Covers core computer science theory, worked examples, problem sets, and system design patterns aligned with B.Tech CSE & GATE syllabi.",
    "IT": "Explores modern software systems, protocols, security architecture, and hands-on engineering practices for Information Technology students.",
    "AI & ML": "Presents mathematical foundations, model architectures, practical algorithms, and real-world case studies in intelligent systems and data science.",
    "ECE": "Details circuit analysis, semiconductor physics, signal processing, and communication system design with solved numerical problems.",
    "EEE": "Provides thorough analytical derivations, phasor diagrams, machine characteristics, and industrial power engineering applications.",
    "MECH": "Combines classical engineering mechanics, thermodynamic cycles, design tables, and manufacturing case studies for mechanical engineers.",
    "CIVIL": "Includes IS-code design methodologies, structural load calculations, field testing procedures, and infrastructure engineering examples.",
    "MBA": "Blends management frameworks, Indian and global business case studies, quantitative decision tools, and leadership practices.",
    "Mathematics": "Features step-by-step proofs, engineering applications, and extensive university exam practice problems.",
    "Physics": "Connects physical laws, quantum and optical phenomena, and laboratory experiments to modern engineering technologies.",
    "Chemistry": "Examines engineering materials, electrochemistry, polymers, water treatment, and analytical instrumentation.",
    "Engineering Drawing": "Teaches orthographic projections, isometric views, sectioning, and CAD drafting standards with clear step-by-step plates.",
    "English & GRE": "Builds vocabulary, reading comprehension, analytical writing, and quantitative reasoning skills for placements and higher studies.",
    "Humanities": "Examines professional ethics, engineering economics, industrial relations, and sustainable socio-technical decision-making.",
}


def _build_rich_description(title: str, author: str, subject: str, publisher: str | None, year: int | None, rack_no: int, col_no: int) -> str:
    rack_meta = _RACK_INFO_MAP.get(rack_no, {})
    dept_label = rack_meta.get("short_label", subject)
    col_label = (rack_meta.get("columns") or {}).get(col_no, subject)
    pub_part = f"Published by {publisher}" + (f" ({year})" if year else "") if publisher else (f"Published in {year}" if year else "PVPSIT Central Library Edition")
    overview = _SUBJECT_OVERVIEW.get(
        subject,
        f"Part of the PVPSIT Central Library {subject} collection, shelved under {dept_label} ({col_label}) for student and faculty reference.",
    )
    return (
        f"'{title}' by {author} is a key reference in {col_label} ({dept_label}). "
        f"{overview} {pub_part} — located at Rack {rack_no}, Column {col_no}."
    )

SEED_DIR = Path(__file__).resolve().parent
BX_SAMPLE_CSV = SEED_DIR / "bx_books_sample.csv"

DEMO_USERS = [
    # Admin
    ("ADMIN01", "Dr. S. Venkateswara Rao", "admin@pvpsit.ac.in", "admin", "LIBRARY", "admin123"),
    # Faculty
    ("FAC001", "Dr. A. Madhavi", "madhavi.cse@pvpsit.ac.in", "faculty", "CSE", "faculty123"),
    ("FAC002", "Prof. K. Rajesh Kumar", "rajesh.ece@pvpsit.ac.in", "faculty", "ECE", "faculty123"),
    ("FAC003", "Dr. P. Lakshmi Narayana", "lakshmi.mech@pvpsit.ac.in", "faculty", "MECH", "faculty123"),
    # Students (25 across departments — default demo student: Vasantha · 24501A4204 · AI & ML)
    ("24501A4204", "Vasantha", "24501a4204@pvpsit.ac.in", "student", "AI & ML", "student123"),
    ("22501A0502", "Ananya Reddy", "22501a0502@pvpsit.ac.in", "student", "CSE", "student123"),
    ("22501A0503", "Karthik Varma", "22501a0503@pvpsit.ac.in", "student", "CSE", "student123"),
    ("22501A0504", "Divya Sri", "22501a0504@pvpsit.ac.in", "student", "CSE", "student123"),
    ("22501A0505", "Rohan Krishna", "22501a0505@pvpsit.ac.in", "student", "CSE", "student123"),
    ("22501A1201", "Sneha Chowdary", "22501a1201@pvpsit.ac.in", "student", "IT", "student123"),
    ("22501A1202", "Sai Teja", "22501a1202@pvpsit.ac.in", "student", "IT", "student123"),
    ("22501A1203", "Meghana Devi", "22501a1203@pvpsit.ac.in", "student", "IT", "student123"),
    ("22501A1204", "Harsha Vardhan", "22501a1204@pvpsit.ac.in", "student", "IT", "student123"),
    ("22501A4201", "Pranav Naidu", "22501a4201@pvpsit.ac.in", "student", "AI & ML", "student123"),
    ("22501A4202", "Kavya Sree", "22501a4202@pvpsit.ac.in", "student", "AI & ML", "student123"),
    ("22501A4203", "Nikhil Babu", "22501a4203@pvpsit.ac.in", "student", "AI & ML", "student123"),
    ("22501A0401", "Vamsi Krishna", "22501a0401@pvpsit.ac.in", "student", "ECE", "student123"),
    ("22501A0402", "Sravani Kumari", "22501a0402@pvpsit.ac.in", "student", "ECE", "student123"),
    ("22501A0403", "Deepak Goud", "22501a0403@pvpsit.ac.in", "student", "ECE", "student123"),
    ("22501A0404", "Bhavana Priya", "22501a0404@pvpsit.ac.in", "student", "ECE", "student123"),
    ("22501A0201", "Suresh Kumar", "22501a0201@pvpsit.ac.in", "student", "EEE", "student123"),
    ("22501A0202", "Lakshmi Prasanna", "22501a0202@pvpsit.ac.in", "student", "EEE", "student123"),
    ("22501A0203", "Manoj Reddy", "22501a0203@pvpsit.ac.in", "student", "EEE", "student123"),
    ("22501A0301", "Tarun Tej", "22501a0301@pvpsit.ac.in", "student", "MECH", "student123"),
    ("22501A0302", "Charan Sai", "22501a0302@pvpsit.ac.in", "student", "MECH", "student123"),
    ("22501A0303", "Keerthi Swaroop", "22501a0303@pvpsit.ac.in", "student", "MECH", "student123"),
    ("22501A0101", "Abhishek Rao", "22501a0101@pvpsit.ac.in", "student", "CIVIL", "student123"),
    ("22501A0102", "Poojitha Devi", "22501a0102@pvpsit.ac.in", "student", "CIVIL", "student123"),
    ("22501A0103", "Ganesh Chandra", "22501a0103@pvpsit.ac.in", "student", "CIVIL", "student123"),
]

BX_SUBJECTS = [
    "General",
    "Literature",
    "History",
    "Science & Tech",
    "Management",
    "Philosophy",
    "Biography",
]


def _seed_users(db: Session) -> dict[str, list[User]]:
    by_role: dict[str, list[User]] = {"admin": [], "faculty": [], "student": []}
    # Hash once per role password so seeding is super fast
    hashes = {
        "admin123": hash_password("admin123"),
        "faculty123": hash_password("faculty123"),
        "student123": hash_password("student123"),
    }
    for roll, name, email, role, dept, pwd in DEMO_USERS:
        u = User(
            roll_no=roll,
            name=name,
            email=email,
            role=role,
            department=dept,
            password_hash=hashes[pwd],
        )
        db.add(u)
        by_role[role].append(u)
    db.flush()
    return by_role


def _seed_books(db: Session, rng: random.Random) -> list[Book]:
    books: list[Book] = []

    # 1. Curated PVPSIT engineering books (3-4 copies each)
    for item in ENGINEERING_BOOKS:
        isbn = item["isbn"]
        b = Book(
            isbn=isbn,
            title=item["title"],
            author=item["author"],
            subject=item["subject"],
            publisher=item.get("publisher"),
            year=item.get("year"),
            description=_build_rich_description(
                item["title"], item["author"], item["subject"], item.get("publisher"), item.get("year"), item["rack_no"], item["column_no"]
            ),
            cover_url=isbn_to_cover_url(isbn),
            rack_no=item["rack_no"],
            column_no=item["column_no"],
        )
        db.add(b)
        books.append(b)

    # 2. General Reading & Humanities collection from BX-Books.csv — placed strictly in Rack 4
    # (English, Humanities & General Reading) so Engineering/MBA racks contain 100% relevant textbooks!
    if BX_SAMPLE_CSV.exists():
        with BX_SAMPLE_CSV.open("r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            added_general = 0
            for idx, row in enumerate(reader):
                isbn = row["isbn"].strip()
                title = row["title"].strip()
                author = row["author"].strip()
                if not title or not author:
                    continue
                subj = "Humanities" if idx % 2 == 0 else "English & GRE"
                rack = 4
                col = 2 if idx % 2 == 0 else 4
                b = Book(
                    isbn=isbn,
                    title=title,
                    author=author,
                    subject=subj,
                    publisher=row["publisher"].strip() or None,
                    year=int(row["year"]) if row["year"].isdigit() else None,
                    description=_build_rich_description(
                        title,
                        author,
                        subj,
                        row["publisher"].strip() or None,
                        int(row["year"]) if row["year"].isdigit() else None,
                        rack,
                        col,
                    ),
                    cover_url=isbn_to_cover_url(isbn),
                    rack_no=rack,
                    column_no=col,
                )
                db.add(b)
                books.append(b)
                added_general += 1
                if added_general >= 24:
                    break

    db.flush()

    # Create 1-4 physical copies per book (engineering books get 3-4 copies)
    for idx, b in enumerate(books):
        num_copies = rng.randint(3, 4) if idx < len(ENGINEERING_BOOKS) else rng.randint(1, 3)
        for c_idx in range(1, num_copies + 1):
            db.add(
                BookCopy(
                    book_id=b.id,
                    accession_no=f"PVPSIT-{b.id:04d}-{c_idx:02d}",
                    status="available",
                )
            )
    db.flush()
    return books


def _seed_seats(db: Session) -> list[Seat]:
    blocks = [
        ("Ground Floor", "Block A", "general", 4, 5),
        ("Ground Floor", "Quiet Zone", "quiet", 3, 5),
        ("First Floor", "Block B", "general", 4, 5),
        ("First Floor", "Group Study", "group", 3, 4),
    ]
    seats: list[Seat] = []
    for floor, block, zone, rows, cols in blocks:
        prefix = "".join(ch for ch in block.upper() if ch.isalnum())[:2]
        if block == "Block A":
            prefix = "A"
        elif block == "Block B":
            prefix = "B"
        elif block == "Quiet Zone":
            prefix = "Q"
        elif block == "Group Study":
            prefix = "G"
        seq = 1
        for r in range(rows):
            for c in range(cols):
                sno = f"{prefix}{seq:02d}"
                s = Seat(
                    floor=floor,
                    block=block,
                    seat_no=sno,
                    zone=zone,
                    pos_x=c,
                    pos_y=r,
                    desk_qr_token=f"DESK:{prefix}:{sno}",
                    is_active=True,
                )
                db.add(s)
                seats.append(s)
                seq += 1
    db.flush()
    return seats


def _seed_activity(
    db: Session,
    users_by_role: dict[str, list[User]],
    books: list[Book],
    seats: list[Seat],
    rng: random.Random,
) -> None:
    admin = users_by_role["admin"][0]
    students = users_by_role["student"]
    faculty = users_by_role["faculty"]
    members = students + faculty
    now = datetime.now(timezone.utc)
    today = date.today()

    # Load all copies of engineering books for rich borrowing
    eng_book_ids = [b.id for b in books[: len(ENGINEERING_BOOKS)]]
    eng_copies = db.query(BookCopy).filter(BookCopy.book_id.in_(eng_book_ids)).all()
    copies_by_book: dict[int, list[BookCopy]] = {}
    for c in eng_copies:
        copies_by_book.setdefault(c.book_id, []).append(c)

    # 1. Historical returned loans across the last 95 days (distinct 7d / 30d / 90d analytics)
    for _ in range(150):
        borrower = rng.choice(members)
        copy = rng.choice(eng_copies)
        days_ago = rng.randint(1, 95)
        iss_at = now - timedelta(days=days_ago, hours=rng.randint(1, 6))
        due = (iss_at + timedelta(days=30)).date()
        ret_days = rng.randint(2, min(34, max(2, days_ago)))
        ret_at = iss_at + timedelta(days=ret_days)
        if ret_at >= now:
            ret_at = now - timedelta(hours=2)
        overdue = max(0, (ret_at.date() - due).days)
        db.add(
            Loan(
                copy_id=copy.id,
                user_id=borrower.id,
                issued_at=iss_at,
                due_date=due,
                returned_at=ret_at,
                fine_paid=overdue,
                issued_by=admin.id,
                returned_by=admin.id,
            )
        )

    # 2. Active loans: specifically craft overdue (32-36d old), 3-days-before-due (27d old), and fresh loans
    demo_scenarios = [
        # (student_index, book_index, days_ago_issued, loan_len)
        (0, 0, 34, 30),  # Vasantha: CLRS — 4 days OVERDUE (₹4 fine visible immediately!)
        (0, 1, 27, 30),  # Vasantha: Operating System Concepts — due in EXACTLY 3 DAYS (auto-reminder trigger!)
        (1, 2, 32, 30),  # Ananya Reddy: Database System Concepts — 2 days OVERDUE
        (2, 3, 35, 30),  # Karthik Varma: Computer Networks — 5 days OVERDUE
        (3, 4, 27, 30),  # Divya Sri: Let Us C — due in EXACTLY 3 DAYS
        (4, 25, 10, 30), # Rohan Krishna: AI Modern Approach — healthy active loan
        (5, 26, 8, 30),  # Sneha Chowdary: Deep Learning — healthy
        (9, 27, 31, 30), # Pranav Naidu: Hands-On ML — 1 day OVERDUE
        (12, 37, 14, 30),# Vamsi Krishna: Microelectronic Circuits
        (16, 49, 20, 30),# Suresh Kumar: Fundamentals of Electric Circuits
        (19, 59, 12, 30),# Tarun Tej: Engineering Mechanics
        (22, 69, 6, 30), # Abhishek Rao: Structural Analysis
    ]
    used_copy_ids: set[int] = set()
    seeded_overdue_loan: Loan | None = None
    for s_idx, b_idx, days_ago, loan_len in demo_scenarios:
        borrower = students[s_idx % len(students)]
        book = books[b_idx % len(ENGINEERING_BOOKS)]
        avail = [c for c in copies_by_book.get(book.id, []) if c.id not in used_copy_ids]
        if not avail:
            continue
        copy = avail[0]
        used_copy_ids.add(copy.id)
        copy.status = "issued"
        iss_at = now - timedelta(days=days_ago)
        due = today + timedelta(days=(loan_len - days_ago))
        loan = Loan(
            copy_id=copy.id,
            user_id=borrower.id,
            issued_at=iss_at,
            due_date=due,
            issued_by=admin.id,
        )
        db.add(loan)
        if seeded_overdue_loan is None and days_ago > 30:
            seeded_overdue_loan = loan

    # Faculty active loan
    fac_copy = [c for c in copies_by_book.get(books[10].id, []) if c.id not in used_copy_ids][0]
    fac_copy.status = "issued"
    used_copy_ids.add(fac_copy.id)
    db.add(
        Loan(
            copy_id=fac_copy.id,
            user_id=faculty[0].id,
            issued_at=now - timedelta(days=5),
            due_date=today + timedelta(days=40),
            issued_by=admin.id,
        )
    )

    # 3. Pending book requests in Admin Queue
    pending_pairs = [(1, 8), (2, 11), (6, 28), (13, 38), (20, 60)]
    for s_idx, b_idx in pending_pairs:
        db.add(
            BookRequest(
                book_id=books[b_idx].id,
                user_id=students[s_idx].id,
                status="pending",
                requested_at=now - timedelta(hours=rng.randint(1, 18)),
            )
        )

    # 4. Attendance sessions: full 86-day history (distinct 7d / 30d / 90d charts) + 4 students currently INSIDE
    for day_off in range(1, 87):
        visit_day = now - timedelta(days=day_off)
        k_min, k_max = (8, 15) if day_off <= 14 else (5, 11)
        daily_visitors = rng.sample(members, k=rng.randint(k_min, k_max))
        for u in daily_visitors:
            # Peak around 10am-4pm IST (4:30-10:30 UTC)
            start_hr_utc = rng.choice([4, 5, 5, 6, 7, 8, 9, 10, 11])
            ent = visit_day.replace(hour=start_hr_utc, minute=rng.randint(0, 55), second=0, microsecond=0)
            dur = rng.randint(35, 195)
            db.add(
                AttendanceSession(
                    user_id=u.id,
                    entry_at=ent,
                    exit_at=ent + timedelta(minutes=dur),
                    kiosk_id="MAIN-KIOSK",
                    auto_closed=False,
                )
            )

    # 4 students currently inside right now (visible on live occupancy monitor)
    for idx in (1, 5, 10, 14):
        db.add(
            AttendanceSession(
                user_id=students[idx].id,
                entry_at=now - timedelta(minutes=rng.randint(15, 85)),
                exit_at=None,
                kiosk_id="MAIN-KIOSK",
                auto_closed=False,
            )
        )

    # 5. Seat bookings (past completed & no_show spanning 85 days + current active bookings)
    for i in range(52):
        u = rng.choice(students)
        seat = rng.choice(seats)
        d_off = rng.randint(1, 85)
        s_start = (now - timedelta(days=d_off)).replace(hour=rng.choice([4, 6, 8, 10]), minute=0, second=0, microsecond=0)
        s_end = s_start + timedelta(hours=2)
        st = "no_show" if i % 6 == 0 else "completed"
        db.add(
            SeatBooking(
                seat_id=seat.id,
                user_id=u.id,
                slot_start=s_start,
                slot_end=s_end,
                status=st,
                checkin_token=f"SEATBK:{secrets.token_hex(6).upper()}",
                checked_in_at=(s_start + timedelta(minutes=4)) if st == "completed" else None,
            )
        )

    # Active current slot bookings so the seat map immediately looks alive
    cur_slot_start = now - timedelta(minutes=20)
    cur_slot_end = now + timedelta(hours=2)
    for idx, seat_idx in enumerate([0, 1, 2, 20, 21, 35, 55]):
        st = "checked_in" if idx % 2 == 0 else "confirmed"
        db.add(
            SeatBooking(
                seat_id=seats[seat_idx].id,
                user_id=students[(idx + 2) % len(students)].id,
                slot_start=cur_slot_start,
                slot_end=cur_slot_end,
                status=st,
                checkin_token=f"SEATBK:{secrets.token_hex(6).upper()}",
                checked_in_at=(cur_slot_start + timedelta(minutes=3)) if st == "checked_in" else None,
            )
        )

    # 6. Sample EasyPrint jobs so admin print queue & revenue are populated
    sample_prints = [
        (0, "OS_Unit4_Notes.pdf", 12, "double", False, 1, 1, 6, 12, "printed", "UTR419283741"),
        (1, "DBMS_ER_Diagrams.pdf", 4, "single", True, 1, 1, 4, 40, "printed", "UTR419283822"),
        (2, "CN_Lab_Record.pdf", 20, "double", False, 2, 1, 5, 10, "paid", "UTR419284100"),
        (4, "AI_Seminar_Slides.pdf", 16, "double", False, 4, 1, 2, 4, "awaiting_payment", "UTR419284511"),
    ]
    for s_idx, fname, pages, sided, color, pps, copies, sheets, cost, status, ref in sample_prints:
        db.add(
            PrintJob(
                user_id=students[s_idx].id,
                file_name=fname,
                original_path="",
                source_pages=pages,
                options={"sided": sided, "color": color, "pages_per_sheet": pps, "copies": copies},
                sheets=sheets,
                cost=cost,
                status=status,
                payment_ref=ref,
                created_at=now - timedelta(hours=rng.randint(1, 36)),
            )
        )

    # 7. Sample To-Do items for Vasantha (demo student) and Faculty
    demo_todos = [
        (students[0].id, "Return CLRS Algorithms book (overdue!)", "Settle ₹4 fine at circulation desk", False),
        (students[0].id, "Study Deadlocks & Paging — OS Ch. 7", "Focus on Banker's algorithm numericals", False),
        (students[0].id, "Pick up EasyPrint Unit 4 printout", "Counter #2 near main entrance", True),
        (faculty[0].id, "Review CSE department textbook requests", "Add Distributed Systems 3rd Ed. copies", False),
    ]
    for pos, (uid, txt, note, done) in enumerate(demo_todos):
        db.add(TodoItem(user_id=uid, text=txt, note=note, done=done, position=pos))

    # 8. Sample logged email & notifications
    db.flush()
    if seeded_overdue_loan:
        db.add(
            EmailLog(
                user_id=students[0].id,
                loan_id=seeded_overdue_loan.id,
                recipient_email=students[0].email,
                subject="[PVPSIT Library] Reminder: 'Introduction to Algorithms (CLRS)' was due soon",
                body="Automated 3-day reminder sent before due date.",
                type="due_reminder",
                status="logged",
                triggered_by="auto",
                sent_on=today - timedelta(days=7),
                sent_at=now - timedelta(days=7),
            )
        )

    db.add(
        Notification(
            user_id=students[0].id,
            title="Book Due in 3 Days",
            body="'Operating System Concepts' is due in 3 days. Renew or return to avoid ₹1/day fine.",
            link="/my-library",
        )
    )
    db.add(
        Notification(
            user_id=students[0].id,
            title="Welcome to PVPSIT Smart Library Hub",
            body="Try Voice Search, 3D Rack Locator, Seat Reservation, or EasyPrint from your dashboard.",
            link="/catalogue",
        )
    )


def seed_database(reset: bool = False) -> None:
    if reset:
        Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        if not reset and db.query(User).count() > 0:
            print("Database already seeded. Use --reset to rebuild.")
            return

        rng = random.Random(42)
        set_settings(db, DEFAULT_SETTINGS)
        users_by_role = _seed_users(db)
        books = _seed_books(db, rng)
        seats = _seed_seats(db)
        _seed_activity(db, users_by_role, books, seats, rng)
        db.commit()

        print(
            f"Seeded Smart Library Hub successfully: "
            f"{db.query(User).count()} users, "
            f"{db.query(Book).count()} titles ({db.query(BookCopy).count()} copies), "
            f"{db.query(Seat).count()} seats, "
            f"{db.query(Loan).count()} loans, "
            f"{db.query(AttendanceSession).count()} attendance sessions."
        )
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed Smart Library Hub database")
    parser.add_argument("--reset", action="store_true", help="Drop and re-seed all tables")
    args = parser.parse_args()
    seed_database(reset=args.reset)
