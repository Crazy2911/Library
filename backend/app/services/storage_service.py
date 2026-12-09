"""Unified persistent file storage: writes to local disk cache AND PostgreSQL/SQLite
stored_files table so all uploads (covers, UPI QR, EasyPrint originals/previews/PDFs)
survive stateless cloud redeploys (Render, Railway, Fly.io) without requiring S3.
"""
import mimetypes
from pathlib import Path

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import StoredFile


def _normalize_key(rel_key: str) -> str:
    return rel_key.lstrip("/").replace("\\", "/")


def _disk_path(rel_key: str) -> Path:
    settings = get_settings()
    clean = _normalize_key(rel_key)
    path = (settings.upload_dir / clean).resolve()
    # Prevent path traversal outside upload_dir
    if settings.upload_dir.resolve() not in path.parents and path != settings.upload_dir.resolve():
        raise ValueError("Invalid storage key")
    return path


def save_file(db: Session, rel_key: str, data: bytes, content_type: str | None = None) -> str:
    clean = _normalize_key(rel_key)
    ctype = content_type or mimetypes.guess_type(clean)[0] or "application/octet-stream"

    # 1. Persist to local disk cache
    path = _disk_path(clean)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)

    # 2. Persist to DB so stateless cloud restarts restore seamlessly
    existing = db.get(StoredFile, clean)
    if existing:
        existing.data = data
        existing.content_type = ctype
    else:
        db.add(StoredFile(key=clean, content_type=ctype, data=data))
    db.commit()
    return clean


def save_file_from_path(db: Session, rel_key: str, src_path: Path, content_type: str | None = None) -> str:
    return save_file(db, rel_key, src_path.read_bytes(), content_type=content_type)


def ensure_local_file(db: Session, rel_key_or_path: str) -> Path | None:
    """Return a local readable Path, hydrating it from the DB blob if disk was wiped."""
    if not rel_key_or_path:
        return None
    p = Path(rel_key_or_path)
    if p.is_absolute() and p.exists():
        return p

    clean = _normalize_key(rel_key_or_path)
    disk = _disk_path(clean)
    if disk.exists():
        return disk

    blob = db.get(StoredFile, clean)
    if not blob:
        return None
    disk.parent.mkdir(parents=True, exist_ok=True)
    disk.write_bytes(blob.data)
    return disk


def read_file_bytes(db: Session, rel_key: str) -> tuple[bytes, str] | None:
    clean = _normalize_key(rel_key)
    disk = _disk_path(clean)
    ctype = mimetypes.guess_type(clean)[0] or "application/octet-stream"
    if disk.exists():
        return disk.read_bytes(), ctype

    blob = db.get(StoredFile, clean)
    if not blob:
        return None
    # Warm disk cache
    disk.parent.mkdir(parents=True, exist_ok=True)
    disk.write_bytes(blob.data)
    return blob.data, blob.content_type
