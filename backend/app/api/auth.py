import io
import uuid
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from PIL import Image
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.security import create_access_token, hash_password, verify_password
from app.models import User
from app.schemas.schemas import ChangePasswordRequest, LoginRequest, RegisterRequest, UserOut
from app.services.settings_service import get_all_settings
from app.services.storage_service import read_file_bytes, save_file

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _serialize_user(db: Session, user: User) -> UserOut:
    cfg = get_all_settings(db)
    limits = cfg.get("borrow_limit", {"student": 3, "faculty": 5, "admin": 10})
    days = cfg.get("loan_days", {"student": 30, "faculty": 45, "admin": 45})
    return UserOut(
        id=user.id,
        roll_no=user.roll_no,
        name=user.name,
        email=user.email,
        role=user.role,
        department=user.department,
        phone=user.phone,
        has_avatar=bool(user.avatar_key),
        is_active=user.is_active,
        borrow_limit=int(limits.get(user.role, 3)),
        loan_days=int(days.get(user.role, 30)),
    )


def _is_https(request: Request) -> bool:
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "").lower()
    return proto == "https"


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    ident = payload.identifier.strip().lower()
    user = (
        db.query(User)
        .filter((User.roll_no.ilike(ident)) | (User.email.ilike(ident)))
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid roll number/email or password",
        )
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled")

    settings = get_settings()
    token = create_access_token(str(user.id), user.role)
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=_is_https(request),
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    return {"user": _serialize_user(db, user), "access_token": token}


@router.post("/register")
def register(payload: RegisterRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    role = payload.role.strip().lower()
    if role not in ("student", "faculty"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Self-registration is available for Student or Faculty accounts only",
        )
    roll_clean = payload.roll_no.strip().upper()
    email_clean = payload.email.strip().lower()
    name_clean = payload.name.strip()
    dept_clean = payload.department.strip() or "AI & ML"

    if db.query(User).filter(User.roll_no.ilike(roll_clean)).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An account with roll/ID '{roll_clean}' already exists. Please sign in instead.",
        )
    if db.query(User).filter(User.email.ilike(email_clean)).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An account with email '{email_clean}' already exists. Please sign in instead.",
        )

    user = User(
        roll_no=roll_clean,
        name=name_clean,
        email=email_clean,
        role=role,
        department=dept_clean,
        phone=(payload.phone or "").strip() or None,
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    settings = get_settings()
    token = create_access_token(str(user.id), user.role)
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=_is_https(request),
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    return {"user": _serialize_user(db, user), "access_token": token}


@router.post("/logout")
def logout(request: Request, response: Response):
    settings = get_settings()
    response.delete_cookie(key=settings.COOKIE_NAME, path="/", secure=_is_https(request), samesite="lax")
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _serialize_user(db, user)


@router.post("/me/change-password")
def change_my_password(
    payload: ChangePasswordRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Allow any logged-in Student, Faculty, or Admin to change their own password privately."""
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if payload.new_password.strip() == payload.current_password.strip():
        raise HTTPException(status_code=400, detail="New password must be different from your current password")
    user.password_hash = hash_password(payload.new_password.strip())
    db.commit()
    return {"ok": True, "message": "Password updated successfully!"}


@router.post("/me/avatar")
async def upload_my_avatar(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Upload a private profile photo strictly visible ONLY to the logged-in user."""
    raw = await file.read()
    if not raw or len(raw) > 8 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Please upload an image under 8 MB")
    try:
        img = Image.open(io.BytesIO(raw))
        img = img.convert("RGB")
        # Center-crop square and resize cleanly to 320x320 JPEG
        w, h = img.size
        side = min(w, h)
        left = (w - side) // 2
        top = (h - side) // 2
        img = img.crop((left, top, left + side, top + side)).resize((320, 320), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=86)
        jpeg_bytes = buf.getvalue()
    except Exception:
        raise HTTPException(status_code=400, detail="Unsupported or unreadable image file")

    key = f"private_avatars/user_{user.id}_{uuid.uuid4().hex[:8]}.jpg"
    save_file(db, key, jpeg_bytes, content_type="image/jpeg")
    user.avatar_key = key
    db.commit()
    return {"has_avatar": True, "message": "Private profile photo updated (only visible to you)."}


@router.get("/me/avatar")
def get_my_avatar(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Strictly serves ONLY the authenticated user's own profile image."""
    if not user.avatar_key:
        raise HTTPException(status_code=404, detail="No profile photo set")
    res = read_file_bytes(db, user.avatar_key)
    if res is None:
        raise HTTPException(status_code=404, detail="Profile photo not found")
    data, content_type = res
    return Response(
        content=data,
        media_type=content_type,
        headers={"Cache-Control": "private, no-store"},
    )


@router.delete("/me/avatar")
def delete_my_avatar(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    user.avatar_key = None
    db.commit()
    return {"has_avatar": False}


@router.get("/demo-accounts")
def demo_accounts(db: Session = Depends(get_db)):
    settings = get_settings()
    if not settings.DEMO_MODE:
        return {"demo_mode": False, "accounts": []}

    # Self-heal if database was ever left empty on a fresh/interrupted deployment
    if settings.AUTO_SEED and db.query(User).count() == 0:
        db.rollback()
        from app.seed.seed import seed_database
        seed_database(reset=False)

    preferred_rolls = {"student": "24501A4204", "faculty": "FAC001", "admin": "ADMIN01"}
    samples = []
    for role in ("student", "faculty", "admin"):
        u = (
            db.query(User).filter(User.role == role, User.roll_no == preferred_rolls[role]).first()
            or db.query(User).filter(User.role == role).order_by(User.id.asc()).first()
        )
        if u:
            samples.append(
                {
                    "role": u.role,
                    "name": u.name,
                    "roll_no": u.roll_no,
                    "email": u.email,
                    "department": u.department,
                    "password": "admin123" if role == "admin" else ("faculty123" if role == "faculty" else "student123"),
                }
            )
    return {"demo_mode": True, "accounts": samples}
