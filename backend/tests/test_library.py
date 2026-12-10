"""End-to-end automated verification of Smart Library Hub database constraints & business rules."""
import io
import os
import threading
import time
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

# Configure isolated test DB before importing app modules
os.environ["DATABASE_URL"] = "sqlite:///./data/test_smart_library.db"
os.environ["DEMO_MODE"] = "true"

from app.core.database import Base, get_db  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.main import app  # noqa: E402
from app.models import BookCopy, EmailLog, Loan, Seat, SeatBooking, User  # noqa: E402
from app.services.attendance_service import scan_kiosk_attendance  # noqa: E402
from app.services.catalog_service import create_book_with_copies, search_books  # noqa: E402
from app.services.circulation_service import (  # noqa: E402
    approve_book_request,
    compute_loan_metrics,
    create_book_request,
    return_loan,
)
from app.services.email_service import run_daily_due_reminder_job, send_due_reminder  # noqa: E402
from app.services.print_service import calculate_print_cost  # noqa: E402
from app.services.qr_service import create_kiosk_token, verify_kiosk_token  # noqa: E402
from app.services.seat_service import book_seats, create_seat_block, release_stale_bookings  # noqa: E402
from app.services.settings_service import DEFAULT_SETTINGS, set_settings  # noqa: E402

TEST_DB_PATH = os.path.abspath("./data/test_smart_library.db")
TEST_ENGINE = create_engine(
    f"sqlite:///{TEST_DB_PATH}",
    connect_args={"check_same_thread": False, "timeout": 30},
)


@event.listens_for(TEST_ENGINE, "connect")
def _sqlite_pragmas(conn, _):
    cur = conn.cursor()
    cur.execute("PRAGMA foreign_keys=ON;")
    cur.execute("PRAGMA journal_mode=WAL;")
    cur.execute("PRAGMA busy_timeout=30000;")
    cur.close()


TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=TEST_ENGINE)


@pytest.fixture(autouse=True)
def reset_db():
    Base.metadata.drop_all(bind=TEST_ENGINE)
    Base.metadata.create_all(bind=TEST_ENGINE)
    db = TestingSessionLocal()
    set_settings(db, DEFAULT_SETTINGS)
    db.close()

    def _override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override_get_db
    yield
    app.dependency_overrides.clear()


def _make_user(db, roll: str, role: str = "student", dept: str = "CSE") -> User:
    u = User(
        roll_no=roll,
        name=f"User {roll}",
        email=f"{roll.lower()}@pvpsit.ac.in",
        role=role,
        department=dept,
        password_hash=hash_password("pass123"),
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


def test_fuzzy_search_and_book_creation():
    db = TestingSessionLocal()
    create_book_with_copies(
        db,
        {
            "title": "Operating System Concepts",
            "author": "Abraham Silberschatz",
            "subject": "CSE",
            "rack_no": 1,
            "column_no": 2,
            "total_copies": 3,
        },
    )
    # Typo-tolerant query ("operating systm")
    res = search_books(db, q="operating systm")
    assert res["total"] == 1
    assert res["items"][0]["title"] == "Operating System Concepts"
    assert res["items"][0]["available_copies"] == 3

    # Irrelevant / gibberish queries MUST return 0 matches (no false positives)
    for bad_q in ["qwertyxyz", "asdfgh", "zzzz", "operating zzzxxx", "banana"]:
        bad = search_books(db, q=bad_q)
        assert bad["total"] == 0, f"Unexpected match for irrelevant query {bad_q!r}: {bad['items']}"
    db.close()


def test_circulation_borrow_limit_last_copy_and_fines():
    db = TestingSessionLocal()
    admin = _make_user(db, "ADM1", "admin", "LIB")
    s1 = _make_user(db, "S001", "student", "CSE")
    s2 = _make_user(db, "S002", "student", "CSE")
    fac = _make_user(db, "FAC1", "faculty", "CSE")

    # Single-copy book
    book = create_book_with_copies(
        db,
        {"title": "CLRS Algorithms", "author": "Cormen", "subject": "CSE", "rack_no": 1, "column_no": 1, "total_copies": 1},
    )

    r1 = create_book_request(db, s1, book.id)
    r2 = create_book_request(db, s2, book.id)

    # Duplicate pending request by same user must fail
    with pytest.raises(ValueError, match="pending request"):
        create_book_request(db, s1, book.id)

    # First approval takes the last copy
    loan = approve_book_request(db, r1.id, admin)
    assert loan.due_date == date.today() + timedelta(days=30)

    # Second approval fails cleanly because no copy remains
    with pytest.raises(ValueError, match="No available copies"):
        approve_book_request(db, r2.id, admin)

    # Fine calculation edge cases: due 5 days ago -> ₹5 fine
    loan.due_date = date.today() - timedelta(days=5)
    db.commit()
    m = compute_loan_metrics(loan, fine_per_day=1)
    assert m["status"] == "overdue"
    assert m["days_overdue"] == 5
    assert m["fine_outstanding"] == 5

    # Return copy -> copy available again
    returned = return_loan(db, loan_id=loan.id, accession_no=None, actor=admin)
    assert returned.returned_at is not None
    assert returned.copy.status == "available"

    # Faculty gets higher borrow limit (5) and 45-day loan period
    r_fac = create_book_request(db, fac, book.id)
    fac_loan = approve_book_request(db, r_fac.id, admin)
    assert fac_loan.due_date == date.today() + timedelta(days=45)
    db.close()


def test_due_reminder_3_days_job_and_manual_trigger():
    db = TestingSessionLocal()
    admin = _make_user(db, "ADM2", "admin", "LIB")
    s1 = _make_user(db, "S101", "student", "CSE")

    b1 = create_book_with_copies(db, {"title": "Book Due In 3 Days", "author": "A", "subject": "CSE", "rack_no": 1, "column_no": 1, "total_copies": 2})
    b2 = create_book_with_copies(db, {"title": "Book Due In 10 Days", "author": "B", "subject": "CSE", "rack_no": 1, "column_no": 2, "total_copies": 2})

    c1 = db.query(BookCopy).filter(BookCopy.book_id == b1.id).first()
    c2 = db.query(BookCopy).filter(BookCopy.book_id == b2.id).first()

    loan_3d = Loan(copy_id=c1.id, user_id=s1.id, due_date=date.today() + timedelta(days=3), issued_by=admin.id)
    loan_10d = Loan(copy_id=c2.id, user_id=s1.id, due_date=date.today() + timedelta(days=10), issued_by=admin.id)
    db.add_all([loan_3d, loan_10d])
    db.commit()

    # Daily job should only trigger for loan_3d
    res = run_daily_due_reminder_job(db)
    assert res["checked"] == 1
    assert res["processed"] == 1

    # Running again same day does NOT duplicate auto email (dedup index)
    run_daily_due_reminder_job(db)
    auto_logs = db.query(EmailLog).filter(EmailLog.triggered_by == "auto").all()
    assert len(auto_logs) == 1

    # Admin manual button uses exact same function and creates an admin_manual log
    man = send_due_reminder(db, loan_3d.id, triggered_by="admin_manual")
    assert man["triggered_by"] == "admin_manual"
    assert db.query(EmailLog).count() == 2
    db.close()


def test_concurrent_seat_double_booking_prevented():
    db = TestingSessionLocal()
    s1 = _make_user(db, "ST1", "student", "CSE")
    s2 = _make_user(db, "ST2", "student", "IT")
    s1_id, s2_id = s1.id, s2.id
    seats = create_seat_block(db, "Ground Floor", "Block A", "general", 1, 2)
    seat_id = seats[0].id
    db.close()

    slot_start = datetime.now(timezone.utc) + timedelta(hours=1)
    slot_end = slot_start + timedelta(hours=2)

    outcomes: list[str] = []
    barrier = threading.Barrier(2)

    def _attempt(uid: int):
        sess = TestingSessionLocal()
        try:
            u = sess.get(User, uid)
            sess.commit()  # close read txn before barrier so atomic_write_lock can BEGIN IMMEDIATE cleanly
            barrier.wait()
            book_seats(sess, u, [seat_id], slot_start, slot_end)
            outcomes.append("ok")
        except ValueError:
            outcomes.append("conflict")
        finally:
            sess.close()

    t1 = threading.Thread(target=_attempt, args=(s1_id,))
    t2 = threading.Thread(target=_attempt, args=(s2_id,))
    t1.start()
    t2.start()
    t1.join()
    t2.join()

    assert outcomes.count("ok") == 1
    assert outcomes.count("conflict") == 1


def test_seat_no_show_auto_release():
    db = TestingSessionLocal()
    s1 = _make_user(db, "NS1", "student", "ECE")
    seats = create_seat_block(db, "Ground Floor", "Quiet", "quiet", 1, 1)
    past_start = datetime.now(timezone.utc) - timedelta(minutes=25)
    past_end = past_start + timedelta(hours=2)
    bks = book_seats(db, s1, [seats[0].id], past_start, past_end)
    assert bks[0].status == "confirmed"

    # Freshly booked mid-slot gets a 10-minute check-in grace period instead of vanishing immediately
    res_immediate = release_stale_bookings(db)
    assert res_immediate["no_show_released"] == 0

    # Once > 10 minutes pass after booking/start without check-in, it is auto-released as no_show
    res = release_stale_bookings(db, now=datetime.now(timezone.utc) + timedelta(minutes=15))
    assert res["no_show_released"] == 1
    db.refresh(bks[0])
    assert bks[0].status == "no_show"
    db.close()


def test_kiosk_attendance_token_expiry_and_toggle():
    db = TestingSessionLocal()
    s1 = _make_user(db, "AT1", "student", "CSE")
    base_ts = int(time.time())

    tok_info = create_kiosk_token("MAIN-KIOSK", step_seconds=30, now_ts=base_ts)
    # Valid now
    valid, _ = verify_kiosk_token(tok_info["token"], step_seconds=30, now_ts=base_ts + 25)
    assert valid is True
    # Expired 90 seconds later (screenshot replay rejected)
    valid_old, err = verify_kiosk_token(tok_info["token"], step_seconds=30, now_ts=base_ts + 95)
    assert valid_old is False
    assert "expired" in err.lower()

    # Scan 1 -> entry
    r_in = scan_kiosk_attendance(db, s1, tok_info["token"], now_ts=base_ts)
    assert r_in["action"] == "entry"

    # Immediate re-scan rejected by cooldown
    with pytest.raises(ValueError, match="Already checked IN"):
        scan_kiosk_attendance(db, s1, tok_info["token"], now_ts=base_ts + 10)

    # Scan 2 after cooldown -> exit
    tok2 = create_kiosk_token("MAIN-KIOSK", step_seconds=30, now_ts=base_ts + 600)
    r_out = scan_kiosk_attendance(db, s1, tok2["token"], now_ts=base_ts + 600)
    assert r_out["action"] == "exit"
    assert r_out["duration_minutes"] == 10
    db.close()


def test_easyprint_pricing_formula_and_upload_api():
    # Single-sided 10 pages B/W -> 10 sheets × ₹2 = ₹20
    c1 = calculate_print_cost(10, "single", False, 1, 1, price_bw=2, price_color=10)
    assert c1["sheets"] == 10 and c1["cost"] == 20

    # Double-sided 10 pages B/W -> 5 physical A4 sheets × ₹2 = ₹10 (flat ₹2/sheet!)
    c2 = calculate_print_cost(10, "double", False, 1, 1, price_bw=2, price_color=10)
    assert c2["sheets"] == 5 and c2["cost"] == 10

    # 2 pages-per-sheet, double-sided, 12 pages, 2 copies -> ceil(12/4)=3 * 2 = 6 sheets × ₹10 colour = ₹60
    c3 = calculate_print_cost(12, "double", True, 2, 2, price_bw=2, price_color=10)
    assert c3["sheets"] == 6 and c3["cost"] == 60

    # End-to-end upload + OpenCV + PDF output via FastAPI TestClient
    db = TestingSessionLocal()
    _make_user(db, "EP1", "student", "CSE")
    db.close()

    client = TestClient(app, base_url="https://testserver")
    resp = client.post("/api/auth/login", json={"identifier": "EP1", "password": "pass123"})
    assert resp.status_code == 200

    # Create a synthetic document photo PNG
    img = Image.new("RGB", (400, 520), color=(245, 245, 240))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)

    up = client.post("/api/print/jobs", files={"file": ("notes_page.png", buf.read(), "image/png")})
    assert up.status_code == 200
    job = up.json()
    assert job["cost"] == 2
    assert job["sheets"] == 1

    dl = client.get(job["download_url"])
    assert dl.status_code == 200
    assert dl.headers["content-type"] == "application/pdf"
    assert dl.content[:4] == b"%PDF"


def test_stateless_cloud_file_persistence_and_health():
    """Verify uploaded covers, UPI QRs, and EasyPrint PDFs survive local disk wipe via DB blob store."""
    from pathlib import Path
    from app.core.config import get_settings

    db = TestingSessionLocal()
    _make_user(db, "ADM9", "admin", "LIB")
    db.close()

    client = TestClient(app, base_url="https://testserver")

    # 1. Health check reports DB OK + db-backed persistent storage
    h = client.get("/api/health")
    assert h.status_code == 200
    assert h.json()["database_ok"] is True
    assert h.json()["storage"] == "db_backed_persistent"

    # 2. Login over simulated HTTPS proxy -> cookie must have Secure flag
    login_resp = client.post(
        "/api/auth/login",
        json={"identifier": "ADM9", "password": "pass123"},
        headers={"x-forwarded-proto": "https"},
    )
    assert login_resp.status_code == 200
    set_cookie = login_resp.headers.get("set-cookie", "")
    assert "Secure" in set_cookie and "HttpOnly" in set_cookie

    # 3. Upload a UPI QR image, wipe it from local disk, verify /uploads/... still serves it from DB!
    img = Image.new("RGB", (120, 120), color=(250, 204, 21))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    up = client.post("/api/admin/upload-upi-qr", files={"file": ("upi.png", buf.getvalue(), "image/png")})
    assert up.status_code == 200
    qr_url = up.json()["upi_qr_image_url"]  # /uploads/qr/upi_qr_xxxx.png

    rel = qr_url.replace("/uploads/", "", 1)
    disk_file = get_settings().upload_dir / rel
    assert disk_file.exists()
    disk_file.unlink()  # Simulate ephemeral container restart wiping local filesystem
    assert not disk_file.exists()

    fetched = client.get(qr_url)
    assert fetched.status_code == 200
    assert fetched.content[:8] == b"\x89PNG\r\n\x1a\n"
    assert disk_file.exists()  # Re-hydrated into local disk cache automatically!


def test_analytics_30d_vs_90d_multiaccount_seats_and_autocrop(tmp_path):
    import cv2
    import numpy as np
    from app.services.analytics_service import get_admin_analytics
    from app.services.print_service import process_document_image
    from app.services.seat_service import cancel_booking, list_seats_with_status

    db = TestingSessionLocal()
    admin = _make_user(db, "ADM10", "admin", "LIB")
    s1 = _make_user(db, "S101", "student", "CSE")
    s2 = _make_user(db, "S102", "student", "ECE")
    book = create_book_with_copies(
        db,
        {"title": "Signals and Systems", "author": "Oppenheim", "subject": "ECE", "rack_no": 6, "column_no": 3, "total_copies": 2},
    )
    copy = db.query(BookCopy).filter(BookCopy.book_id == book.id).first()
    now_utc = datetime.now(timezone.utc)

    # Loan 1: 5 days ago (visible in 7d, 30d, 90d)
    db.add(Loan(copy_id=copy.id, user_id=s1.id, issued_at=now_utc - timedelta(days=5), due_date=date.today() + timedelta(days=25), issued_by=admin.id))
    # Loan 2: 60 days ago (visible ONLY in 90d, NOT in 30d!)
    db.add(Loan(copy_id=copy.id, user_id=s2.id, issued_at=now_utc - timedelta(days=60), due_date=date.today() - timedelta(days=30), returned_at=now_utc - timedelta(days=40), issued_by=admin.id))
    db.commit()

    a30 = get_admin_analytics(db, days=30)
    a90 = get_admin_analytics(db, days=90)
    assert a30["kpis"]["period_borrows"] == 1
    assert a90["kpis"]["period_borrows"] == 2
    assert len(a30["borrow_trend"]) == 30
    assert len(a90["borrow_trend"]) != len(a30["borrow_trend"])
    assert sum(p["borrows"] for p in a90["borrow_trend"]) == 2

    # Multi-account seat isolation: s1 books a seat, s2 sees it reserved (is_mine=False) and cannot cancel it
    fac = _make_user(db, "FAC101", "faculty", "CSE")
    seats = create_seat_block(db, "Ground Floor", "MultiTest", "general", 1, 2)
    slot_start = now_utc + timedelta(minutes=15)
    slot_end = slot_start + timedelta(hours=2)
    bks = book_seats(db, s1, [seats[0].id], slot_start, slot_end)

    view_s1 = {s["id"]: s for s in list_seats_with_status(db, slot_start, slot_end, current_user=s1)}
    view_s2 = {s["id"]: s for s in list_seats_with_status(db, slot_start, slot_end, current_user=s2)}
    view_fac = {s["id"]: s for s in list_seats_with_status(db, slot_start, slot_end, current_user=fac)}
    assert view_s1[seats[0].id]["is_mine"] is True
    assert view_s1[seats[0].id]["current_status"] == "reserved"
    assert view_s2[seats[0].id]["is_mine"] is False
    assert view_s2[seats[0].id]["current_status"] == "reserved"
    assert view_fac[seats[0].id]["is_mine"] is False
    assert view_fac[seats[0].id]["current_status"] == "reserved"
    with pytest.raises(ValueError, match="already booked"):
        book_seats(db, fac, [seats[0].id], slot_start, slot_end)
    with pytest.raises(ValueError, match="only cancel your own"):
        cancel_booking(db, bks[0].id, fac)
    db.close()

    # Verify per-tab Bearer isolation + no-store header via HTTP (Student & Faculty side-by-side in one browser!)
    client = TestClient(app)
    s_tok = client.post("/api/auth/login", json={"identifier": "S101", "password": "pass123"}).json()["access_token"]
    f_tok = client.post("/api/auth/login", json={"identifier": "FAC101", "password": "pass123"}).json()["access_token"]
    # Even though cookie is now FAC101, Bearer s_tok still identifies S101 (Tab 1) while f_tok identifies FAC101 (Tab 2)!
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {s_tok}"}).json()["role"] == "student"
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {f_tok}"}).json()["role"] == "faculty"
    seats_resp = client.get(
        f"/api/seats?slot_start={slot_start.isoformat().replace('+00:00', 'Z')}&slot_end={slot_end.isoformat().replace('+00:00', 'Z')}",
        headers={"Authorization": f"Bearer {f_tok}"},
    )
    assert "no-store" in seats_resp.headers.get("cache-control", "").lower()
    fac_seat = next(x for x in seats_resp.json()["items"] if x["id"] == seats[0].id)
    assert fac_seat["current_status"] == "reserved" and fac_seat["is_mine"] is False

    # Auto-crop check 1: white paper sheet on dark wooden desk -> cleanly cropped to page
    desk_img = np.full((900, 700, 3), (45, 60, 85), dtype=np.uint8)
    pts = np.array([[110, 120], [580, 145], [565, 790], [95, 765]], dtype=np.int32)
    cv2.fillConvexPoly(desk_img, pts, (242, 240, 235))
    cv2.putText(desk_img, "PVPSIT Notes", (180, 320), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (30, 30, 30), 3)
    src1 = tmp_path / "desk_page.jpg"
    dst1 = tmp_path / "desk_page_out.jpg"
    cv2.imwrite(str(src1), desk_img)
    meta1 = process_document_image(src1, dst1, auto_crop=True, enhance_contrast=True, bw=False)
    assert meta1["auto_cropped"] is True
    assert 420 <= meta1["width"] <= 540 and 580 <= meta1["height"] <= 720

    # Auto-crop check 2: already tightly framed white page with an inner diagram box -> does NOT clip into inner box!
    full_page = np.full((900, 700, 3), (248, 248, 248), dtype=np.uint8)
    cv2.rectangle(full_page, (160, 220), (540, 560), (40, 40, 40), 4)
    cv2.putText(full_page, "Header Line", (60, 70), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (20, 20, 20), 2)
    src2 = tmp_path / "full_page.jpg"
    dst2 = tmp_path / "full_page_out.jpg"
    cv2.imwrite(str(src2), full_page)
    meta2 = process_document_image(src2, dst2, auto_crop=True, enhance_contrast=True, bw=False)
    assert meta2["auto_cropped"] is False
    assert meta2["width"] == 700 and meta2["height"] == 900


def test_self_registration_and_login_flow():
    client = TestClient(app)

    # 1. Self-registering as admin must be rejected
    bad_role = client.post(
        "/api/auth/register",
        json={
            "name": "Fake Admin",
            "roll_no": "ADM999",
            "email": "fakeadmin@pvpsit.ac.in",
            "department": "CSE",
            "role": "admin",
            "password": "password123",
        },
    )
    assert bad_role.status_code == 400

    # 2. Student self-registration succeeds & returns JWT + user profile
    reg = client.post(
        "/api/auth/register",
        json={
            "name": "Vasantha",
            "roll_no": "24501a4204",
            "email": "24501A4204@pvpsit.ac.in",
            "department": "AI & ML",
            "role": "student",
            "password": "mypassword1",
        },
    )
    assert reg.status_code == 200
    body = reg.json()
    assert body["user"]["roll_no"] == "24501A4204"
    assert body["user"]["department"] == "AI & ML"
    assert body["access_token"]

    # 3. Duplicate roll number must be rejected with 409
    dup = client.post(
        "/api/auth/register",
        json={
            "name": "Vasantha Clone",
            "roll_no": "24501A4204",
            "email": "clone@pvpsit.ac.in",
            "department": "AI & ML",
            "role": "student",
            "password": "mypassword1",
        },
    )
    assert dup.status_code == 409

    # 4. Newly registered account can sign in via roll number or email
    login_resp = client.post("/api/auth/login", json={"identifier": "24501A4204", "password": "mypassword1"})
    assert login_resp.status_code == 200
    assert login_resp.json()["user"]["name"] == "Vasantha"


def test_chatbot_natural_language_exam_prep_and_abbreviations():
    import asyncio
    from app.agents.orchestrator import handle_chat_message

    db = TestingSessionLocal()
    user = _make_user(db, "24501A4204", "student", "AI & ML")
    create_book_with_copies(
        db,
        {"title": "Fluent Python", "author": "Luciano Ramalho", "subject": "CSE", "rack_no": 2, "column_no": 2, "total_copies": 3},
    )
    create_book_with_copies(
        db,
        {"title": "Database System Concepts", "author": "Silberschatz", "subject": "CSE", "rack_no": 3, "column_no": 1, "total_copies": 2},
    )
    create_book_with_copies(
        db,
        {"title": "CMOS VLSI Design", "author": "Weste", "subject": "ECE", "rack_no": 6, "column_no": 5, "total_copies": 2},
    )

    # Exact messy sentence with typos from real user test
    r1 = asyncio.run(handle_chat_message(db, user, "i had exam tomorrow for python remmend me bookss"))
    assert len(r1["books"]) == 1
    assert r1["books"][0]["title"] == "Fluent Python"
    assert "Fluent Python" in r1["reply"]
    assert "exam" in r1["reply"].lower()

    # Abbreviations ("dbms") + rack query ("rack 6") + print pricing calculation
    r2 = asyncio.run(handle_chat_message(db, user, "suggest good dbms textbook for mid exam"))
    assert any("Database System Concepts" in b["title"] for b in r2["books"])

    r3 = asyncio.run(handle_chat_message(db, user, "what books are in rack 6?"))
    assert any("CMOS VLSI Design" in b["title"] for b in r3["books"])

    r4 = asyncio.run(handle_chat_message(db, user, "how much to print 20 pages double sided?"))
    assert "₹20" in r4["reply"]
    db.close()


def test_isbn_validation_smart_rack_suggestion_and_duplicate_guard():
    import asyncio
    from app.services.catalog_service import (
        is_valid_isbn,
        lookup_isbn_metadata,
        normalize_isbn,
        suggest_rack_and_column,
    )

    # 1. Normalization & checksum validation (handles hyphens, spaces, prefixes, 5-digit price add-ons, bad check digits)
    assert normalize_isbn("ISBN 978-0-13-468599-1") == "9780134685991"
    assert normalize_isbn("978013468599155995") == "9780134685991"
    assert is_valid_isbn("9780134685991") is True
    assert is_valid_isbn("0131103628") is True
    assert is_valid_isbn("9780134685999") is False  # bad check digit caught!
    assert is_valid_isbn("12345") is False

    # 2. Smart PVPSIT rack & column suggestion across engineering & MBA departments
    assert suggest_rack_and_column("Python Crash Course", "Programming")[:2] == (2, 2)
    assert suggest_rack_and_column("Hands-On Machine Learning", "AI")[:2] == (3, 4)
    assert suggest_rack_and_column("CMOS VLSI Design", "Electronics")[:2] == (6, 5)
    assert suggest_rack_and_column("Engineering Thermodynamics", "Mechanical")[:2] == (8, 2)
    assert suggest_rack_and_column("Principles of Marketing", "Business")[:2] == (10, 1)

    # 3. Duplicate guard + invalid ISBN raises ValueError cleanly
    db = TestingSessionLocal()
    existing = create_book_with_copies(
        db,
        {
            "isbn": "9780134685991",
            "title": "Effective Java",
            "author": "Joshua Bloch",
            "subject": "CSE",
            "rack_no": 2,
            "column_no": 2,
            "total_copies": 2,
        },
    )
    with pytest.raises(ValueError, match="Invalid ISBN"):
        asyncio.run(lookup_isbn_metadata("9780134685999", db=db))

    info = asyncio.run(lookup_isbn_metadata("978-0-13-468599-1", db=db))
    assert info is not None
    assert info["title"]
    assert info["cover_url"]
    assert info["suggested_rack_no"] == 2 and info["suggested_column_no"] == 2
    assert info["existing_book"] is not None
    assert info["existing_book"]["id"] == existing.id
    db.close()
