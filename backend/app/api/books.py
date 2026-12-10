import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user, require_admin
from app.models import Book, User
from app.schemas.schemas import BookCreate, BookUpdate
from app.services.catalog_service import (
    add_copies_to_book,
    create_book_with_copies,
    generate_book_cover_svg,
    generate_book_labels_pdf,
    get_rack_heatmap,
    list_subjects,
    lookup_isbn_openlibrary,
    search_books,
    serialize_book,
)
from app.seed.engineering_books import PVPSIT_RACK_DIRECTORY
from app.services.recommender_service import get_similar_books, invalidate_recommender_cache
from app.services.storage_service import save_file

router = APIRouter(prefix="/api/books", tags=["books"])


@router.get("")
def list_books(
    q: str = Query(default=""),
    subject: str | None = Query(default=None),
    language: str | None = Query(default=None),
    available: bool = Query(default=False),
    rack_no: int | None = Query(default=None),
    column_no: int | None = Query(default=None),
    limit: int = Query(default=36, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    return search_books(
        db,
        q=q,
        subject=subject,
        language=language,
        available_only=available,
        rack_no=rack_no,
        column_no=column_no,
        limit=limit,
        offset=offset,
    )


@router.get("/subjects")
def subjects(db: Session = Depends(get_db)):
    return {"items": list_subjects(db)}


@router.get("/rack-heatmap")
def rack_heatmap(db: Session = Depends(get_db)):
    return {"cells": get_rack_heatmap(db), "directory": PVPSIT_RACK_DIRECTORY}


@router.get("/rack-directory")
def rack_directory():
    return {"items": PVPSIT_RACK_DIRECTORY}


@router.get("/{book_id}/cover.svg")
def book_cover_svg(book_id: int, db: Session = Depends(get_db)):
    book = db.get(Book, book_id)
    if not book:
        raise HTTPException(status_code=404, detail="Book not found")
    svg = generate_book_cover_svg(book)
    return Response(
        content=svg,
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.get("/isbn/{isbn}")
async def isbn_lookup(isbn: str, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    try:
        info = await lookup_isbn_openlibrary(isbn, db=db)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not info:
        raise HTTPException(
            status_code=404,
            detail="ISBN not found in Open Library, Google Books, or Crossref. You can still enter the book details manually.",
        )
    return info


@router.get("/{book_id}")
def get_book(book_id: int, db: Session = Depends(get_db)):
    book = db.scalars(select(Book).options(selectinload(Book.copies)).where(Book.id == book_id)).first()
    if not book:
        raise HTTPException(status_code=404, detail="Book not found")
    return serialize_book(book, include_copies=True)


@router.get("/{book_id}/similar")
def similar_books(book_id: int, limit: int = Query(default=6, ge=1, le=12), db: Session = Depends(get_db)):
    return {"items": get_similar_books(db, book_id, limit=limit)}


@router.post("")
def create_book(payload: BookCreate, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    book = create_book_with_copies(db, payload.model_dump())
    invalidate_recommender_cache()
    full = db.scalars(select(Book).options(selectinload(Book.copies)).where(Book.id == book.id)).first()
    return serialize_book(full, include_copies=True)


@router.patch("/{book_id}")
def update_book(book_id: int, payload: BookUpdate, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    book = db.get(Book, book_id)
    if not book:
        raise HTTPException(status_code=404, detail="Book not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(book, k, v)
    db.commit()
    invalidate_recommender_cache()
    full = db.scalars(select(Book).options(selectinload(Book.copies)).where(Book.id == book.id)).first()
    return serialize_book(full, include_copies=True)


@router.post("/{book_id}/copies")
def add_copies(book_id: int, count: int = Query(default=1, ge=1, le=20), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    try:
        copies = add_copies_to_book(db, book_id, count)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return {"added": [{"id": c.id, "accession_no": c.accession_no, "status": c.status} for c in copies]}


@router.post("/upload-cover")
async def upload_cover(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    ext = Path(file.filename or "cover.jpg").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        raise HTTPException(status_code=400, detail="Unsupported image format")
    fname = f"cover_{uuid.uuid4().hex[:10]}{ext}"
    key = f"covers/{fname}"
    save_file(db, key, await file.read(), content_type=file.content_type)
    return {"cover_url": f"/uploads/{key}"}


@router.get("/{book_id}/labels.pdf")
def book_labels_pdf(book_id: int, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    book = db.scalars(select(Book).options(selectinload(Book.copies)).where(Book.id == book_id)).first()
    if not book:
        raise HTTPException(status_code=404, detail="Book not found")
    pdf_bytes = generate_book_labels_pdf(book)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="labels_book_{book_id}.pdf"'},
    )
