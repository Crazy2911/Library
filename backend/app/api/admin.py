import csv
import io
import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload
from starlette.concurrency import run_in_threadpool

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import require_admin
from app.core.security import hash_password
from app.models import AuditLog, Book, EmailLog, Notification, StoredFile, User
from app.schemas.schemas import SettingsUpdate, UserCreate
from app.services.catalog_service import create_book_with_copies, suggest_rack_and_column
from app.services.email_service import send_email_logged
from app.services.export_service import build_table_csv, build_table_xlsx, parse_spreadsheet_rows
from app.services.recommender_service import invalidate_recommender_cache
from app.services.settings_service import get_all_settings, set_settings
from app.services.storage_service import save_file

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _safe_settings_response(cfg: dict) -> dict:
    env = get_settings()
    hidden = {"smtp_password", "razorpay_key_secret", "razorpay_webhook_secret"}
    safe = {k: v for k, v in cfg.items() if k not in hidden}
    safe["smtp_password_configured"] = bool(cfg.get("smtp_password") or env.SMTP_PASSWORD or env.BREVO_API_KEY)
    rzp_id = (cfg.get("razorpay_key_id") or env.RAZORPAY_KEY_ID or "").strip()
    rzp_sec = (cfg.get("razorpay_key_secret") or env.RAZORPAY_KEY_SECRET or "").strip()
    rzp_wh = (cfg.get("razorpay_webhook_secret") or env.RAZORPAY_WEBHOOK_SECRET or "").strip()
    safe["razorpay_key_id"] = rzp_id
    safe["razorpay_secret_configured"] = bool(rzp_sec)
    safe["razorpay_webhook_configured"] = bool(rzp_wh)
    safe["razorpay_configured"] = bool(rzp_id and rzp_sec)
    safe["razorpay_mode"] = (
        "test" if rzp_id.startswith("rzp_test_") else ("live" if rzp_id.startswith("rzp_live_") else "unconfigured")
    )
    return safe


@router.get("/settings")
def get_settings_api(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return _safe_settings_response(get_all_settings(db))


@router.put("/settings")
def update_settings_api(payload: SettingsUpdate, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    updated = set_settings(db, payload.updates)
    return _safe_settings_response(updated)


@router.post("/test-email")
def send_test_email(
    payload: dict,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    to_email = str(payload.get("to_email") or "").strip()
    if not to_email or "@" not in to_email:
        raise HTTPException(status_code=400, detail="Enter a valid recipient email address")
    log = send_email_logged(
        db,
        user_id=admin.id,
        loan_id=None,
        recipient_email=to_email,
        subject="[PVPSIT Library] Live Email Configuration Test",
        body=(
            "Hello!\n\n"
            "This test email confirms your Brevo / SMTP configuration for PVPSIT Smart Library Hub is working live.\n\n"
            "— PVPSIT Central Library"
        ),
        email_type="due_reminder",
        triggered_by="admin_manual",
    )
    return {
        "status": log.status,
        "recipient_email": log.recipient_email,
        "error": log.error,
        "email_log_id": log.id,
    }


@router.post("/upload-upi-qr")
async def upload_upi_qr(file: UploadFile = File(...), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    ext = Path(file.filename or "upi_qr.png").suffix.lower()
    if ext not in (".png", ".jpg", ".jpeg", ".webp"):
        raise HTTPException(status_code=400, detail="Unsupported image format")
    fname = f"upi_qr_{uuid.uuid4().hex[:8]}{ext}"
    key = f"qr/{fname}"
    save_file(db, key, await file.read(), content_type=file.content_type)
    url = f"/uploads/{key}"
    set_settings(db, {"upi_qr_image_url": url})
    return {"upi_qr_image_url": url}


@router.get("/system-status")
def system_status(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    settings = get_settings()
    dialect = db.bind.dialect.name if db.bind else "unknown"
    return {
        "app_env": settings.APP_ENV,
        "demo_mode": settings.DEMO_MODE,
        "database_dialect": dialect,
        "persistent_file_storage": "database_backed_with_disk_cache",
        "stored_files_count": db.query(StoredFile).count(),
        "books_count": db.query(Book).count(),
        "users_count": db.query(User).count(),
        "scheduler_enabled": settings.ENABLE_SCHEDULER,
        "default_secret_warning": settings.SECRET_KEY.startswith("pvpsit-smart-library-dev-secret"),
    }


@router.post("/reset-demo")
def reset_demo(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    settings = get_settings()
    if not settings.DEMO_MODE:
        raise HTTPException(status_code=403, detail="Reset is only enabled when DEMO_MODE=true")
    # Release any read transaction locks on Postgres before atomic re-seed
    db.rollback()
    from app.seed.seed import seed_database
    seed_database(reset=True)
    invalidate_recommender_cache()
    return {"ok": True, "message": "Demo database reset cleanly."}


@router.get("/emails")
def list_sent_emails(
    q: str = Query(default=""),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    rows = (
        db.query(EmailLog)
        .options(selectinload(EmailLog.user))
        .order_by(EmailLog.sent_at.desc())
        .limit(100)
        .all()
    )
    out = []
    needle = q.strip().lower()
    for r in rows:
        item = {
            "id": r.id,
            "recipient_email": r.recipient_email,
            "user_name": r.user.name if r.user else "",
            "user_roll_no": r.user.roll_no if r.user else "",
            "loan_id": r.loan_id,
            "subject": r.subject,
            "body": r.body,
            "type": r.type,
            "status": r.status,
            "error": r.error,
            "triggered_by": r.triggered_by,
            "sent_at": r.sent_at,
        }
        if needle and needle not in item["recipient_email"].lower() and needle not in item["user_name"].lower() and needle not in item["subject"].lower():
            continue
        out.append(item)
    return {"items": out}


@router.get("/users")
def list_users(q: str = Query(default=""), role: str = Query(default="all"), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    query = db.query(User)
    if role != "all":
        query = query.filter(User.role == role)
    users = query.order_by(User.id.desc()).all()
    needle = q.strip().lower()
    out = []
    for u in users:
        if needle and needle not in u.name.lower() and needle not in u.roll_no.lower() and needle not in u.email.lower():
            continue
        out.append(
            {
                "id": u.id,
                "roll_no": u.roll_no,
                "name": u.name,
                "email": u.email,
                "role": u.role,
                "department": u.department,
                "phone": u.phone,
                "is_active": u.is_active,
                "created_at": u.created_at,
            }
        )
    return {"items": out}


@router.post("/users")
def create_user(payload: UserCreate, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    roll_clean = payload.roll_no.strip().upper()
    if not roll_clean:
        raise HTTPException(status_code=400, detail="Roll number / ID is required")
    # Default password is the member's lowercase roll number (e.g. 23501a4228) — never exposed back to admin
    raw_password = (payload.password or "").strip() or roll_clean.lower()
    u = User(
        roll_no=roll_clean,
        name=payload.name.strip(),
        email=payload.email.strip().lower(),
        role=payload.role if payload.role in ("student", "faculty", "admin") else "student",
        department=(payload.department or "AI & ML").strip(),
        phone=(payload.phone or "").strip() or None,
        password_hash=hash_password(raw_password),
        is_active=True,
    )
    db.add(u)
    try:
        db.flush()
        db.add(
            Notification(
                user_id=u.id,
                title="Welcome to PVPSIT Smart Library Hub",
                body="Your login account has been created by the Library Admin. You can change your default password anytime from your Profile menu.",
                link="/",
            )
        )
        db.add(
            AuditLog(
                actor_id=admin.id,
                action="admin_create_user",
                entity="user",
                entity_id=str(u.id),
                data={"roll_no": u.roll_no, "role": u.role, "department": u.department},
            )
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Roll number or email already exists")
    db.refresh(u)
    return {
        "id": u.id,
        "roll_no": u.roll_no,
        "name": u.name,
        "email": u.email,
        "role": u.role,
        "department": u.department,
        "login_created": True,
    }


@router.post("/users/{user_id}/reset-password")
def admin_reset_user_password(
    user_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Reset a member's password back to their default roll number (lowercase) without exposing any password to Admin."""
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="Member not found")

    default_pwd = target.roll_no.strip().lower()
    target.password_hash = hash_password(default_pwd)
    db.add(
        Notification(
            user_id=target.id,
            title="Account Password Reset",
            body="Your library password was reset to your default roll number (lowercase) by the Library Admin. Please update it in your Profile menu after signing in.",
            link="/",
        )
    )
    db.add(
        AuditLog(
            actor_id=admin.id,
            action="admin_reset_password",
            entity="user",
            entity_id=str(target.id),
            data={"roll_no": target.roll_no},
        )
    )
    db.commit()
    return {
        "ok": True,
        "user_id": target.id,
        "roll_no": target.roll_no,
        "message": f"Password for {target.name} ({target.roll_no}) has been reset to their default roll number.",
    }


@router.post("/users/import-csv")
async def import_users_csv(file: UploadFile = File(...), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    """Fast bulk import students/faculty from CSV or Excel (.xlsx).
    Columns: roll_no, name, email, department, role (optional password defaults to lowercase roll_no).
    """
    raw = await file.read()
    try:
        rows = parse_spreadsheet_rows(file.filename or "members.csv", raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not rows:
        raise HTTPException(status_code=400, detail="No data rows found. Ensure headers include roll_no, name, email.")

    existing_rolls = {r[0].upper() for r in db.query(User.roll_no).all()}
    existing_emails = {e[0].lower() for e in db.query(User.email).all()}

    staged: list[tuple[str, str, str, str, str, str | None, str]] = []
    skipped = 0
    for row in rows:
        roll = (row.get("roll_no") or "").strip().upper()
        name = (row.get("name") or "").strip()
        email = (row.get("email") or "").strip().lower()
        if not roll or not name or not email or "@" not in email:
            skipped += 1
            continue
        if roll in existing_rolls or email in existing_emails:
            skipped += 1
            continue
        role = (row.get("role") or "student").strip().lower()
        if role not in ("student", "faculty", "admin"):
            role = "student"
        dept = (row.get("department") or "CSE").strip()
        pwd = (row.get("password") or "").strip() or roll.lower()
        phone = (row.get("phone") or "").strip() or None
        staged.append((roll, name, email, role, dept, phone, pwd))
        existing_rolls.add(roll)
        existing_emails.add(email)

    # Hash unique passwords off the asyncio event loop so large imports never time out
    def _hash_unique(pwds: list[str]) -> dict[str, str]:
        cache: dict[str, str] = {}
        for p in pwds:
            if p not in cache:
                cache[p] = hash_password(p)
        return cache

    pwd_cache = await run_in_threadpool(_hash_unique, [item[6] for item in staged])

    for roll, name, email, role, dept, phone, pwd in staged:
        db.add(
            User(
                roll_no=roll,
                name=name,
                email=email,
                role=role,
                department=dept,
                phone=phone,
                password_hash=pwd_cache[pwd],
                is_active=True,
            )
        )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Duplicate roll number or email encountered during import")
    return {"created": len(staged), "skipped": skipped, "total_rows": len(rows)}


@router.get("/users/export")
def export_users(fmt: str = Query(default="xlsx"), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    users = db.query(User).order_by(User.role.asc(), User.roll_no.asc()).all()
    headers = ["roll_no", "name", "email", "department", "role", "phone", "is_active"]
    rows = [[u.roll_no, u.name, u.email, u.department, u.role, u.phone or "", "Yes" if u.is_active else "No"] for u in users]
    if fmt.lower() == "csv":
        return Response(
            content=build_table_csv(headers, rows),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="PVPSIT_Library_Members.csv"'},
        )
    return Response(
        content=build_table_xlsx("Members", headers, rows),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="PVPSIT_Library_Members.xlsx"'},
    )


@router.get("/users/template")
def users_import_template(fmt: str = Query(default="xlsx"), _: User = Depends(require_admin)):
    headers = ["roll_no", "name", "email", "department", "role", "password"]
    sample_rows = [
        ["24501A4211", "Sravani Devi", "24501a4211@pvpsit.ac.in", "AI & ML", "student", "student123"],
        ["FAC099", "Dr. K. Srinivas", "srinivas.aiml@pvpsit.ac.in", "AI & ML", "faculty", "faculty123"],
    ]
    if fmt.lower() == "csv":
        return Response(
            content=build_table_csv(headers, sample_rows),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="Members_Import_Template.csv"'},
        )
    return Response(
        content=build_table_xlsx("Members Template", headers, sample_rows),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Members_Import_Template.xlsx"'},
    )


@router.post("/books/import-spreadsheet")
async def import_books_spreadsheet(file: UploadFile = File(...), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    """Bulk import books from CSV or Excel (.xlsx)."""
    raw = await file.read()
    try:
        rows = parse_spreadsheet_rows(file.filename or "books.xlsx", raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    created = 0
    skipped = 0
    for row in rows:
        title = (row.get("title") or "").strip()
        author = (row.get("author") or "").strip()
        if not title or not author:
            skipped += 1
            continue
        subject = (row.get("subject") or "").strip()
        lang = (row.get("language") or "English").strip() or "English"
        sug_r, sug_c, sug_s = suggest_rack_and_column(title, subject, row.get("description") or "")
        try:
            rack_no = max(1, min(10, int(row["rack_no"]))) if row.get("rack_no") else sug_r
        except ValueError:
            rack_no = sug_r
        try:
            col_no = max(1, min(5, int(row["column_no"]))) if row.get("column_no") else sug_c
        except ValueError:
            col_no = sug_c
        try:
            copies = max(1, min(30, int(row["total_copies"]))) if row.get("total_copies") else 2
        except ValueError:
            copies = 2
        try:
            yr = int(row["year"]) if row.get("year") and str(row["year"]).isdigit() else None
        except ValueError:
            yr = None
        create_book_with_copies(
            db,
            {
                "isbn": (row.get("isbn") or "").strip() or None,
                "title": title,
                "author": author,
                "subject": subject or sug_s,
                "language": lang,
                "publisher": (row.get("publisher") or "").strip() or None,
                "year": yr,
                "description": (row.get("description") or "").strip() or None,
                "rack_no": rack_no,
                "column_no": col_no,
                "total_copies": copies,
            },
        )
        created += 1
    if created:
        invalidate_recommender_cache()
    return {"created": created, "skipped": skipped, "total_rows": len(rows)}


@router.get("/books/export")
def export_books(fmt: str = Query(default="xlsx"), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    books = db.query(Book).options(selectinload(Book.copies)).order_by(Book.rack_no.asc(), Book.column_no.asc(), Book.id.asc()).all()
    headers = ["isbn", "title", "author", "subject", "language", "publisher", "year", "rack_no", "column_no", "total_copies", "available_copies"]
    rows = [
        [
            b.isbn or "",
            b.title,
            b.author,
            b.subject,
            b.language,
            b.publisher or "",
            b.year or "",
            b.rack_no,
            b.column_no,
            len(b.copies),
            sum(1 for c in b.copies if c.status == "available"),
        ]
        for b in books
    ]
    if fmt.lower() == "csv":
        return Response(
            content=build_table_csv(headers, rows),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="PVPSIT_Library_Catalogue.csv"'},
        )
    return Response(
        content=build_table_xlsx("Catalogue", headers, rows),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="PVPSIT_Library_Catalogue.xlsx"'},
    )
