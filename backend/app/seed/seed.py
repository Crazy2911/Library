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
    Announcement,
    AttendanceSession,
    Book,
    BookCopy,
    BookRequest,
    DepartmentMessage,
    EmailLog,
    FinePayment,
    LibraryHoliday,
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
    "Telugu": "తెలుగు సాహిత్యం, వ్యాకరణం మరియు విద్యా విభాగంలో ప్రామాణిక గ్రంథం — Authentic Telugu literature, classics, grammar, and Telugu-medium reference collection at PVPSIT Central Library.",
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

DEMO_SEED_VERSION = 2

DEMO_USERS = [
    # Admin
    ("ADMIN01", "Dr. S. Venkateswara Rao", "admin@pvpsit.ac.in", "admin", "LIBRARY", "admin123"),
    # Faculty (multiple teachers per department; Demo Faculty FAC001 Dr. A. Madhavi is in AI & ML to match Demo Student Vasantha!)
    ("FAC001", "Dr. A. Madhavi", "madhavi.aiml@pvpsit.ac.in", "faculty", "AI & ML", "faculty123"),
    ("FAC002", "Dr. K. Madhuri", "madhuri.aiml@pvpsit.ac.in", "faculty", "AI & ML", "faculty123"),
    ("FAC003", "Prof. R. Ravi Kumar", "ravikumar.aiml@pvpsit.ac.in", "faculty", "AI & ML", "faculty123"),
    ("FAC004", "Dr. S. Phani Praveen", "phani.cse@pvpsit.ac.in", "faculty", "CSE", "faculty123"),
    ("FAC005", "Prof. G. Lakshmi", "lakshmi.cse@pvpsit.ac.in", "faculty", "CSE", "faculty123"),
    ("FAC006", "Prof. K. Rajesh Kumar", "rajesh.ece@pvpsit.ac.in", "faculty", "ECE", "faculty123"),
    ("FAC007", "Dr. C. Subba Rao", "subbarao.ece@pvpsit.ac.in", "faculty", "ECE", "faculty123"),
    ("FAC008", "Dr. M. Sailaja", "sailaja.it@pvpsit.ac.in", "faculty", "IT", "faculty123"),
    ("FAC009", "Prof. N. Haritha", "haritha.it@pvpsit.ac.in", "faculty", "IT", "faculty123"),
    ("FAC010", "Prof. V. Srinivasa Rao", "srinivas.eee@pvpsit.ac.in", "faculty", "EEE", "faculty123"),
    ("FAC011", "Dr. M. Venu Gopala Rao", "venugopal.eee@pvpsit.ac.in", "faculty", "EEE", "faculty123"),
    ("FAC012", "Dr. P. Lakshmi Narayana", "lakshmi.mech@pvpsit.ac.in", "faculty", "MECH", "faculty123"),
    ("FAC013", "Prof. K. Ravi Prakash", "raviprakash.mech@pvpsit.ac.in", "faculty", "MECH", "faculty123"),
    ("FAC014", "Dr. B. Naveen Kumar", "naveen.civil@pvpsit.ac.in", "faculty", "CIVIL", "faculty123"),
    ("FAC015", "Prof. T. Anusha", "anusha.civil@pvpsit.ac.in", "faculty", "CIVIL", "faculty123"),
    ("FAC016", "Dr. P. Adi Lakshmi", "adilakshmi.mba@pvpsit.ac.in", "faculty", "MBA", "faculty123"),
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
            language=item.get("language", "English"),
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

    # 9. Seeded Department-Scoped Faculty <-> Student Doubt Threads (AI & ML + CSE + ECE)
    fac_by_dept: dict[str, list[User]] = {}
    for f in faculty:
        fac_by_dept.setdefault(f.department, []).append(f)
    aiml_fac_1 = fac_by_dept["AI & ML"][0]  # FAC001 Dr. A. Madhavi (Demo Faculty!)
    aiml_fac_2 = fac_by_dept["AI & ML"][1]  # FAC002 Dr. K. Madhuri
    cse_fac = fac_by_dept["CSE"][0]
    ece_fac = fac_by_dept["ECE"][0]

    doubt_seed = [
        (aiml_fac_1.department, students[0].id, aiml_fac_1.id, students[0].id, "Good evening Ma'am! Which textbook in Rack 3 is best for Backpropagation & Transformer architecture for our AI & ML mid-exam?", 9),
        (aiml_fac_1.department, students[0].id, aiml_fac_1.id, aiml_fac_1.id, "Hi Vasantha! Pick 'Deep Learning' by Ian Goodfellow (Rack 3 → Col 4) for Backpropagation math, and 'Hands-On Machine Learning' by Aurélien Géron for practical Keras/TensorFlow code. Also check the 'Attention Is All You Need' paper in Research Papers!", 7),
        (aiml_fac_1.department, students[0].id, aiml_fac_1.id, students[0].id, "Thank you Dr. Madhavi Ma'am! I'll reserve a Quiet Zone seat and read Chapter 6 today.", 4),
        (aiml_fac_2.department, students[0].id, aiml_fac_2.id, students[0].id, "Ma'am, is 'Pattern Recognition and Machine Learning' by Bishop recommended for Bayesian Networks?", 15),
        (aiml_fac_2.department, students[0].id, aiml_fac_2.id, aiml_fac_2.id, "Yes Vasantha! Chapter 8 in Bishop (Rack 3 → Col 3) explains Graphical Models & Bayesian Networks clearly.", 12),
        (aiml_fac_1.department, students[9].id, aiml_fac_1.id, students[9].id, "Ma'am, is 'Speech and Language Processing' by Jurafsky available for our NLP lab?", 5),
        (cse_fac.department, students[1].id, cse_fac.id, students[1].id, "Sir, could you recommend a good reference for Deadlocks & Virtual Memory in OS?", 14),
        (cse_fac.department, students[1].id, cse_fac.id, cse_fac.id, "Hi Ananya! 'Operating System Concepts' by Silberschatz (Rack 2 → Col 4) Chapters 7–9 cover Deadlocks and Paging with solved examples.", 11),
        (ece_fac.department, students[12].id, ece_fac.id, students[12].id, "Sir, which rack has Sedra & Smith Microelectronic Circuits and CMOS VLSI Design?", 18),
        (ece_fac.department, students[12].id, ece_fac.id, ece_fac.id, "Check Rack 6 → Col 2 for Sedra & Smith and Rack 6 → Col 5 for Weste & Harris CMOS VLSI Design.", 16),
    ]
    for dept, sid, fid, sender_id, body, hrs_ago in doubt_seed:
        db.add(
            DepartmentMessage(
                department=dept,
                student_id=sid,
                faculty_id=fid,
                sender_id=sender_id,
                body=body,
                is_read=(hrs_ago > 6),
                created_at=now - timedelta(hours=hrs_ago),
            )
        )

    # 10. Seeded Admin Announcements (1 active popup shown once per user on login + 2 past history notices)
    db.add(
        Announcement(
            title="End-Semester Extended Library Hours & UPI Fine Desk Live",
            body=(
                "Welcome to PVPSIT Central Library! During semester exam weeks, the Central Library stays open until 22:00 IST. "
                "Students can now pay overdue fines directly via UPI QR in 'My Library', explore our new Telugu literature & study collection in Rack 4, "
                "and check the Holidays & Timings calendar before visiting."
            ),
            category="exam",
            is_active=True,
            created_by=admin.id,
            created_at=now - timedelta(hours=2),
        )
    )
    db.add(
        Announcement(
            title="New Telugu Literature & Competitive Guide Section Added (Rack 4)",
            body="12 classic Telugu titles (Maha Prasthanam, Veyi Padagalu, Kanyasulkam, Telugu Python & APPSC guides) are now shelved in Rack 4 and searchable in both Telugu script and English.",
            category="general",
            is_active=False,
            created_by=admin.id,
            created_at=now - timedelta(days=5),
        )
    )
    db.add(
        Announcement(
            title="Stock Verification Half-Day Completed",
            body="Annual stack verification across Racks 1–10 is complete. All 3D rack coordinates are verified and updated.",
            category="event",
            is_active=False,
            created_by=admin.id,
            created_at=now - timedelta(days=14),
        )
    )

    # 11. Seeded Library Holidays & Special Timings Calendar (Past + Upcoming)
    holiday_seed = [
        (today - timedelta(days=25), "Diwali Festival Holiday", "holiday", "Closed", "PVPSIT Central Library was closed for Deepavali celebrations."),
        (today - timedelta(days=12), "Mid-Semester Exam Extended Hours", "exam_extended", "08:00 – 21:30 IST", "Extended evening study hours during Mid-II exams."),
        (today - timedelta(days=5), "Digital Kiosk Upgrade (Half Day)", "half_day", "09:00 – 13:00 IST", "Afternoon closed for QR Kiosk & EasyPrint printer calibration."),
        (today + timedelta(days=3), "Semester Exam Extended Study Hours", "exam_extended", "08:00 – 22:00 IST", "Reading hall & Quiet Zone open 2 extra hours for exams."),
        (today + timedelta(days=8), "Library Annual Stock Audit (Half Day)", "half_day", "09:00 – 13:00 IST", "Issue/return counter closes at 1:00 PM."),
        (today + timedelta(days=15), "Christmas Holiday", "holiday", "Closed", "PVPSIT Central Library closed for Christmas."),
        (date(today.year + 1, 1, 1) if today.month == 12 else date(today.year, 1, 1), "New Year's Day", "holiday", "Closed", "Public holiday — digital catalogue & EasyPrint remain online."),
        (date(today.year + 1, 1, 14) if today.month == 12 else date(today.year, 1, 14), "Bhogi / Makara Sankranti", "holiday", "Closed", "Pongal festival holiday — library closed Jan 14–16."),
        (date(today.year + 1, 1, 26) if today.month == 12 else date(today.year, 1, 26), "Republic Day", "holiday", "Closed", "National holiday."),
    ]
    seen_dates: set[date] = set()
    for hdate, htitle, htype, hhours, hnote in holiday_seed:
        if hdate in seen_dates:
            continue
        seen_dates.add(hdate)
        db.add(
            LibraryHoliday(
                holiday_date=hdate,
                title=htitle,
                holiday_type=htype,
                custom_hours=hhours,
                note=hnote,
                created_by=admin.id,
            )
        )

    # 12. Sample Pending Fine Payment UTR on Ananya's overdue loan (so Admin sees Verification Queue immediately,
    #     while Vasantha's ₹4 overdue loan stays unpaid and ready for live UPI QR fine payment!)
    ananya_overdue = (
        db.query(Loan)
        .filter(Loan.user_id == students[1].id, Loan.returned_at.is_(None), Loan.due_date < today)
        .first()
    )
    if ananya_overdue:
        db.add(
            FinePayment(
                loan_id=ananya_overdue.id,
                user_id=students[1].id,
                amount=max(2, (today - ananya_overdue.due_date).days),
                utr_ref="UTR429810445511",
                status="pending",
                submitted_at=now - timedelta(hours=1),
            )
        )


def seed_database(reset: bool = False) -> None:
    from app.models import AppSetting

    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        if not reset and db.query(User).count() > 0:
            print("Database already seeded. Use --reset to rebuild.")
            return

        preserved_settings: dict[str, object] = {}
        if reset:
            # Preserve live email/Brevo & Razorpay settings configured on Render across Demo Reset
            keep_keys = {
                "smtp_host",
                "smtp_port",
                "smtp_user",
                "smtp_password",
                "smtp_from_email",
                "smtp_from_name",
                "razorpay_key_id",
                "razorpay_key_secret",
                "razorpay_webhook_secret",
            }
            for row in db.query(AppSetting).filter(AppSetting.key.in_(keep_keys)).all():
                if row.value:
                    preserved_settings[row.key] = row.value

            # Delete rows in reverse FK dependency order inside ONE atomic transaction.
            # Avoids PostgreSQL DROP TABLE ACCESS EXCLUSIVE deadlocks with live requests,
            # and guarantees the DB is never left empty if anything fails mid-reset.
            for table in reversed(Base.metadata.sorted_tables):
                db.execute(table.delete())
            db.flush()
            db.expunge_all()

        rng = random.Random(42)
        merged_settings = {**DEFAULT_SETTINGS, **preserved_settings, "demo_seed_version": DEMO_SEED_VERSION}
        for k, v in merged_settings.items():
            db.add(AppSetting(key=k, value=v))
        db.flush()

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
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed Smart Library Hub database")
    parser.add_argument("--reset", action="store_true", help="Drop and re-seed all tables")
    args = parser.parse_args()
    seed_database(reset=args.reset)
