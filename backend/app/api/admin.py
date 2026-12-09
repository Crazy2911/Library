import csv
import io
import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import require_admin
from app.core.security import hash_password
from app.models import Book, EmailLog, StoredFile, User
from app.schemas.schemas import SettingsUpdate, UserCreate
from app.services.email_service import send_email_logged
from app.services.settings_service import get_all_settings, set_settings
from app.services.storage_service import save_file

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/settings")
def get_settings_api(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    cfg = get_all_settings(db)
    env = get_settings()
    # Never leak raw SMTP password back to the browser
    safe = {k: v for k, v in cfg.items() if k != "smtp_password"}
    safe["smtp_password_configured"] = bool(cfg.get("smtp_password") or env.SMTP_PASSWORD or env.BREVO_API_KEY)
    return safe


@router.put("/settings")
def update_settings_api(payload: SettingsUpdate, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    updated = set_settings(db, payload.updates)
    env = get_settings()
    safe = {k: v for k, v in updated.items() if k != "smtp_password"}
    safe["smtp_password_configured"] = bool(updated.get("smtp_password") or env.SMTP_PASSWORD or env.BREVO_API_KEY)
    return safe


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
    from app.seed.seed import seed_database
    seed_database(reset=True)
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
def create_user(payload: UserCreate, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    u = User(
        roll_no=payload.roll_no.strip().upper(),
        name=payload.name.strip(),
        email=payload.email.lower(),
        role=payload.role if payload.role in ("student", "faculty", "admin") else "student",
        department=payload.department.strip().upper(),
        phone=payload.phone,
        password_hash=hash_password(payload.password),
    )
    db.add(u)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Roll number or email already exists")
    db.refresh(u)
    return {"id": u.id, "roll_no": u.roll_no, "name": u.name, "email": u.email, "role": u.role, "department": u.department}


@router.post("/users/import-csv")
async def import_users_csv(file: UploadFile = File(...), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    """Bulk import students/faculty from CSV (columns: roll_no,name,email,department,role,password)."""
    text_data = (await file.read()).decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text_data))
    created = 0
    skipped = 0
    for row in reader:
        roll = (row.get("roll_no") or "").strip().upper()
        name = (row.get("name") or "").strip()
        email = (row.get("email") or "").strip().lower()
        if not roll or not name or not email:
            skipped += 1
            continue
        exists = db.query(User).filter((User.roll_no == roll) | (User.email == email)).first()
        if exists:
            skipped += 1
            continue
        role = (row.get("role") or "student").strip().lower()
        if role not in ("student", "faculty", "admin"):
            role = "student"
        dept = (row.get("department") or "CSE").strip().upper()
        pwd = (row.get("password") or "student123").strip()
        db.add(
            User(
                roll_no=roll,
                name=name,
                email=email,
                role=role,
                department=dept,
                password_hash=hash_password(pwd),
            )
        )
        created += 1
    db.commit()
    return {"created": created, "skipped": skipped}
