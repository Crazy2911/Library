from contextlib import asynccontextmanager
import logging

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api import (
    admin,
    analytics,
    attendance,
    auth,
    books,
    chat,
    circulation,
    community,
    easyprint,
    notifications,
    papers,
    payments,
    seats,
    todos,
)
from app.core.config import REPO_ROOT, get_settings
from app.core.database import Base, SessionLocal, engine, get_db
from app.jobs.scheduler import start_scheduler, stop_scheduler
from app.models import Book, User
from app.services.storage_service import read_file_bytes
import app.models  # noqa: F401

logger = logging.getLogger("slh.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    cfg = get_settings()
    Base.metadata.create_all(bind=engine)

    # Safe idempotent column additions for pre-existing deployments (SQLite / Postgres)
    from sqlalchemy import inspect as sa_inspect
    insp = sa_inspect(engine)
    with engine.begin() as conn:
        user_cols = {c["name"] for c in insp.get_columns("users")}
        if "avatar_key" not in user_cols:
            conn.execute(text("ALTER TABLE users ADD COLUMN avatar_key VARCHAR(255)"))
        book_cols = {c["name"] for c in insp.get_columns("books")}
        if "language" not in book_cols:
            conn.execute(text("ALTER TABLE books ADD COLUMN language VARCHAR(30) NOT NULL DEFAULT 'English'"))

    # Auto-seed once on brand-new empty deployments OR one-time upgrade of legacy pre-v2 Render demo DB
    if cfg.AUTO_SEED:
        from app.models import AppSetting
        from app.seed.seed import DEMO_SEED_VERSION, seed_database

        db = SessionLocal()
        try:
            user_count = db.query(User).count()
            ver_row = db.get(AppSetting, "demo_seed_version")
            cur_ver = int(ver_row.value) if (ver_row and isinstance(ver_row.value, (int, float, str)) and str(ver_row.value).isdigit()) else 0
            if user_count == 0:
                logger.info("Empty database detected — running initial seed...")
                db.close()
                seed_database(reset=False)
            elif cfg.DEMO_MODE and cur_ver < DEMO_SEED_VERSION:
                logger.info(
                    "Upgrading legacy demo database (v%s -> v%s) with Telugu books, AI&ML faculty, doubts, holidays, announcements & fines...",
                    cur_ver,
                    DEMO_SEED_VERSION,
                )
                db.rollback()
                db.close()
                seed_database(reset=True)
        finally:
            db.close()

    if cfg.ENABLE_SCHEDULER:
        start_scheduler()
    yield
    stop_scheduler()


settings = get_settings()
app = FastAPI(title=settings.APP_NAME, version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def no_store_api_cache(request: Request, call_next):
    """Prevent browsers, PWAs, or reverse proxies from serving stale dynamic API state across accounts."""
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/api/") and not path.endswith("/cover.svg"):
        response.headers.setdefault("Cache-Control", "no-store, no-cache, must-revalidate")
        response.headers.setdefault("Pragma", "no-cache")
    return response

# Register API routers
app.include_router(auth.router)
app.include_router(books.router)
app.include_router(circulation.router)
app.include_router(seats.router)
app.include_router(attendance.router)
app.include_router(easyprint.router)
app.include_router(analytics.router)
app.include_router(chat.router)
app.include_router(todos.router)
app.include_router(notifications.router)
app.include_router(papers.router)
app.include_router(payments.router)
app.include_router(admin.router)
app.include_router(community.router)


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
        books_count = db.query(Book).count()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}")
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "env": settings.APP_ENV,
        "database_ok": db_ok,
        "database_dialect": engine.dialect.name,
        "storage": "db_backed_persistent",
        "scheduler_enabled": settings.ENABLE_SCHEDULER,
        "books_count": books_count,
    }


@app.get("/uploads/{file_key:path}")
def serve_upload(file_key: str, db: Session = Depends(get_db)):
    """Serve uploaded covers / UPI QR from disk cache with automatic DB blob fallback.
    Private user profile avatars are strictly blocked here and served ONLY via /api/auth/me/avatar.
    """
    if file_key.startswith("private_avatars/"):
        raise HTTPException(status_code=403, detail="Private profile images are only accessible to their owner")
    try:
        res = read_file_bytes(db, file_key)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid path")
    if res is None:
        raise HTTPException(status_code=404, detail="File not found")
    data, content_type = res
    return Response(
        content=data,
        media_type=content_type,
        headers={"Cache-Control": "public, max-age=86400"},
    )


# Single-origin production mode: serve built React PWA if frontend/dist exists
FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = (FRONTEND_DIST / full_path).resolve()
        if full_path and FRONTEND_DIST.resolve() in candidate.parents and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
