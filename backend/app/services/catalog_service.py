import io
import re
import textwrap
import uuid
from html import escape as html_escape
from typing import Any

import fitz  # PyMuPDF
import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models import Book, BookCopy, Loan
from app.seed.engineering_books import PVPSIT_RACK_DIRECTORY
from app.services.qr_service import generate_qr_png_bytes

_RACK_META_MAP = {item["rack_no"]: item for item in PVPSIT_RACK_DIRECTORY}


def _ensure_rich_description(book: Book) -> str:
    raw = (book.description or "").strip()
    if raw and len(raw) >= 90 and not raw.endswith("Core library reference title."):
        return raw
    rack_meta = _RACK_META_MAP.get(book.rack_no)
    rack_label = rack_meta["short_label"] if rack_meta else f"Rack {book.rack_no}"
    col_label = rack_meta["columns"].get(book.column_no, f"Column {book.column_no}") if rack_meta else f"Column {book.column_no}"
    pub = f"Published by {book.publisher}" if book.publisher else "PVPSIT Central Library edition"
    yr = f" ({book.year})" if book.year else ""
    extra = f" {raw}" if raw and not raw.endswith("Core library reference title.") else ""
    return (
        f"'{book.title}' by {book.author} is a recommended reference in {col_label} ({rack_label}). "
        f"Supports {book.subject} coursework, lab preparation, and semester exam study at PVPSIT Central Library.{extra} "
        f"{pub}{yr} — shelved at Rack {book.rack_no}, Column {book.column_no}."
    )


def serialize_book(book: Book, include_copies: bool = False) -> dict[str, Any]:
    copies = list(book.copies)
    total = len(copies)
    available = sum(1 for c in copies if c.status == "available")
    issued = sum(1 for c in copies if c.status == "issued")
    data: dict[str, Any] = {
        "id": book.id,
        "isbn": book.isbn,
        "title": book.title,
        "author": book.author,
        "subject": book.subject,
        "publisher": book.publisher,
        "year": book.year,
        "description": _ensure_rich_description(book),
        "cover_url": book.cover_url,
        "rack_no": book.rack_no,
        "column_no": book.column_no,
        "total_copies": total,
        "available_copies": available,
        "issued_copies": issued,
    }
    if include_copies:
        data["copies"] = [
            {"id": c.id, "book_id": c.book_id, "accession_no": c.accession_no, "status": c.status}
            for c in copies
        ]
    return data


_TOKEN_RE = re.compile(r"[a-z0-9]+")


def _damerau_levenshtein(a: str, b: str, max_dist: int = 2) -> int:
    """Fast Damerau-Levenshtein edit distance with early exit above max_dist."""
    la, lb = len(a), len(b)
    if abs(la - lb) > max_dist:
        return max_dist + 1
    if a == b:
        return 0
    d = [[0] * (lb + 1) for _ in range(la + 1)]
    for i in range(la + 1):
        d[i][0] = i
    for j in range(lb + 1):
        d[0][j] = j
    for i in range(1, la + 1):
        row_min = max_dist + 1
        for j in range(1, lb + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            val = min(
                d[i - 1][j] + 1,      # deletion
                d[i][j - 1] + 1,      # insertion
                d[i - 1][j - 1] + cost,  # substitution
            )
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                val = min(val, d[i - 2][j - 2] + 1)  # adjacent transposition
            d[i][j] = val
            if val < row_min:
                row_min = val
        if row_min > max_dist:
            return max_dist + 1
    return d[la][lb]


def _token_match_score(qt: str, hay_tokens: list[str]) -> float:
    """Strict token matcher: exact, prefix, or 1-2 edit typo — rejects unrelated gibberish."""
    best = 0.0
    qlen = len(qt)
    for ht in hay_tokens:
        if qt == ht:
            return 1.0
        if qlen >= 2 and ht.startswith(qt):
            # Prefix match (e.g. "algo" -> "algorithms", "db" -> "dbms")
            if qlen >= 3 or len(ht) <= 4:
                best = max(best, 0.92)
                continue
        if qlen >= 4 and qt in ht:
            best = max(best, 0.86)
            continue
        # Typo tolerance ONLY for words of length >= 4
        if qlen >= 4 and len(ht) >= 4:
            if qlen <= 6:
                dist = _damerau_levenshtein(qt, ht, max_dist=1)
                if dist == 1 and (qt[0] == ht[0] or qt[-1] == ht[-1]):
                    best = max(best, 0.78)
            else:
                dist = _damerau_levenshtein(qt, ht, max_dist=2)
                if dist <= 2 and (dist / max(qlen, len(ht))) <= 0.25 and (qt[0] == ht[0] or dist == 1):
                    best = max(best, 0.75)
    return best


def _fuzzy_score(query: str, book: Book) -> float:
    q = query.lower().strip()
    if not q:
        return 1.0
    title = (book.title or "").lower()
    author = (book.author or "").lower()
    subject = (book.subject or "").lower()
    isbn = (book.isbn or "").lower()

    q_alnum = "".join(ch for ch in q if ch.isalnum())
    if isbn and q_alnum and (q_alnum == isbn or (len(q_alnum) >= 6 and q_alnum in isbn)):
        return 10.0

    # Direct phrase substring match for queries >= 3 chars
    if len(q) >= 3:
        if q in title:
            return 6.0 + (len(q) / max(len(title), 1))
        if q in author:
            return 5.0 + (len(q) / max(len(author), 1))
        if q in subject:
            return 4.0 + (len(q) / max(len(subject), 1))

    q_tokens = _TOKEN_RE.findall(q)
    if not q_tokens:
        return 0.0

    rack_meta = _RACK_META_MAP.get(book.rack_no)
    col_label = rack_meta["columns"].get(book.column_no, "") if rack_meta else ""
    rack_label = rack_meta["short_label"] if rack_meta else ""
    hay_text = f"{title} {author} {subject} {rack_label} {col_label}".lower()
    hay_tokens = _TOKEN_RE.findall(hay_text)
    if not hay_tokens:
        return 0.0

    # Strict ALL-token match: EVERY query word must match (prevents "operating zzzxxx" or gibberish matching)
    scores: list[float] = []
    for qt in q_tokens:
        ts = _token_match_score(qt, hay_tokens)
        if ts <= 0.0:
            return 0.0
        scores.append(ts)

    return 2.0 + (sum(scores) / len(scores))


def search_books(
    db: Session,
    q: str = "",
    subject: str | None = None,
    available_only: bool = False,
    rack_no: int | None = None,
    column_no: int | None = None,
    limit: int = 40,
    offset: int = 0,
) -> dict[str, Any]:
    stmt = select(Book).options(selectinload(Book.copies))
    if subject and subject.lower() != "all":
        stmt = stmt.where(func.lower(Book.subject) == subject.lower())
    if rack_no is not None:
        stmt = stmt.where(Book.rack_no == rack_no)
    if column_no is not None:
        stmt = stmt.where(Book.column_no == column_no)

    query_clean = (q or "").strip()

    if rack_no is not None and not query_clean:
        # When browsing a rack, order neatly by Column 1..5 and primary department textbooks first
        books = list(db.scalars(stmt.order_by(Book.column_no.asc(), Book.id.asc())).all())
    else:
        books = list(db.scalars(stmt.order_by(Book.id.asc())).all())

    if query_clean:
        scored: list[tuple[float, Book]] = []
        for b in books:
            sc = _fuzzy_score(query_clean, b)
            if sc > 0:
                scored.append((sc, b))
        scored.sort(key=lambda x: x[0], reverse=True)
        books = [b for _, b in scored]

    serialized = [serialize_book(b) for b in books]
    if available_only:
        serialized = [b for b in serialized if b["available_copies"] > 0]

    total = len(serialized)
    return {
        "total": total,
        "items": serialized[offset : offset + limit],
    }


def list_subjects(db: Session) -> list[dict[str, Any]]:
    rows = db.execute(
        select(Book.subject, func.count(Book.id)).group_by(Book.subject).order_by(func.count(Book.id).desc())
    ).all()
    return [{"subject": s, "count": c} for s, c in rows]


def generate_accession_no(book_id: int, seq: int) -> str:
    return f"PVPSIT-{book_id:04d}-{seq:02d}-{uuid.uuid4().hex[:4].upper()}"


def isbn_to_isbn10(isbn: str | None) -> str | None:
    if not isbn:
        return None
    s = "".join(ch for ch in isbn.upper() if ch.isdigit() or ch == "X")
    if len(s) == 10:
        return s
    if len(s) == 13 and s.startswith("978") and s[:12].isdigit():
        body = s[3:12]
        total = sum((10 - i) * int(d) for i, d in enumerate(body))
        chk = (11 - (total % 11)) % 11
        return body + ("X" if chk == 10 else str(chk))
    return None


def isbn_to_cover_url(isbn: str | None) -> str | None:
    i10 = isbn_to_isbn10(isbn)
    if i10:
        return f"https://images-na.ssl-images-amazon.com/images/P/{i10}.01.LZZZZZZZ.jpg"
    return None


def create_book_with_copies(db: Session, data: dict[str, Any]) -> Book:
    total_copies = int(data.pop("total_copies", 1))
    isbn = (data.get("isbn") or "").strip() or None
    cover_url = (data.get("cover_url") or "").strip() or None
    if not cover_url and isbn:
        cover_url = isbn_to_cover_url(isbn)

    book = Book(
        isbn=isbn,
        title=data["title"].strip(),
        author=data["author"].strip(),
        subject=(data.get("subject") or "General").strip(),
        publisher=data.get("publisher"),
        year=data.get("year"),
        description=data.get("description"),
        cover_url=cover_url,
        rack_no=int(data.get("rack_no", 1)),
        column_no=int(data.get("column_no", 1)),
    )
    db.add(book)
    db.flush()

    for i in range(1, total_copies + 1):
        db.add(
            BookCopy(
                book_id=book.id,
                accession_no=generate_accession_no(book.id, i),
                status="available",
            )
        )
    db.commit()
    db.refresh(book)
    return book


def add_copies_to_book(db: Session, book_id: int, count: int) -> list[BookCopy]:
    book = db.get(Book, book_id)
    if not book:
        raise ValueError("Book not found")
    existing = len(book.copies)
    created: list[BookCopy] = []
    for i in range(1, count + 1):
        c = BookCopy(
            book_id=book.id,
            accession_no=generate_accession_no(book.id, existing + i),
            status="available",
        )
        db.add(c)
        created.append(c)
    db.commit()
    return created


def get_rack_heatmap(db: Session) -> list[dict[str, Any]]:
    books = db.scalars(select(Book).options(selectinload(Book.copies))).all()
    grid: dict[tuple[int, int], dict[str, Any]] = {}
    for b in books:
        key = (b.rack_no, b.column_no)
        cell = grid.setdefault(
            key,
            {
                "rack_no": b.rack_no,
                "column_no": b.column_no,
                "titles_count": 0,
                "total_copies": 0,
                "issued_copies": 0,
                "available_copies": 0,
                "subjects": set(),
            },
        )
        cell["titles_count"] += 1
        cell["subjects"].add(b.subject)
        for c in b.copies:
            cell["total_copies"] += 1
            if c.status == "issued":
                cell["issued_copies"] += 1
            elif c.status == "available":
                cell["available_copies"] += 1

    result = []
    for (_, _), cell in sorted(grid.items()):
        result.append(
            {
                "rack_no": cell["rack_no"],
                "column_no": cell["column_no"],
                "titles_count": cell["titles_count"],
                "total_titles": cell["titles_count"],
                "total_copies": cell["total_copies"],
                "issued_copies": cell["issued_copies"],
                "available_copies": cell["available_copies"],
                "top_subject": sorted(cell["subjects"])[0] if cell["subjects"] else "General",
            }
        )
    return result


def generate_book_labels_pdf(book: Book) -> bytes:
    """Generate a printable A4 sheet of QR accession labels for a book's physical copies."""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)  # A4 portrait in points

    margin_x, margin_y = 36, 40
    card_w, card_h = 250, 120
    gap_x, gap_y = 20, 16

    page.insert_text(
        (margin_x, 26),
        f"PVPSIT Central Library — QR Labels: {book.title[:58]}",
        fontsize=11,
        fontname="helv",
        color=(0.06, 0.1, 0.2),
    )

    for idx, copy in enumerate(book.copies):
        if idx > 0 and idx % 10 == 0:
            page = doc.new_page(width=595, height=842)
        slot = idx % 10
        col = slot % 2
        row = slot // 2
        x = margin_x + col * (card_w + gap_x)
        y = margin_y + row * (card_h + gap_y)

        rect = fitz.Rect(x, y, x + card_w, y + card_h)
        page.draw_rect(rect, color=(0.75, 0.8, 0.85), width=0.8)

        qr_bytes = generate_qr_png_bytes(f"COPY:{copy.accession_no}", box_size=5)
        qr_rect = fitz.Rect(x + 10, y + 12, x + 106, y + 108)
        page.insert_image(qr_rect, stream=qr_bytes)

        tx = x + 114
        page.insert_text((tx, y + 26), "PVPSIT LIBRARY", fontsize=7.5, fontname="helv", color=(0.3, 0.4, 0.55))
        title_text = book.title[:34] + ("…" if len(book.title) > 34 else "")
        page.insert_text((tx, y + 44), title_text, fontsize=9, fontname="helv")
        page.insert_text((tx, y + 60), book.author[:28], fontsize=8, fontname="helv", color=(0.35, 0.35, 0.4))
        page.insert_text((tx, y + 80), f"Rack {book.rack_no} / Col {book.column_no}", fontsize=8.5, fontname="helv")
        page.insert_text((tx, y + 100), copy.accession_no, fontsize=8, fontname="cour", color=(0.05, 0.25, 0.55))

    out = io.BytesIO()
    doc.save(out)
    doc.close()
    return out.getvalue()


async def lookup_isbn_openlibrary(isbn: str) -> dict[str, Any] | None:
    clean = "".join(ch for ch in isbn if ch.isalnum())
    if len(clean) not in (10, 13):
        return None
    url = f"https://openlibrary.org/api/books?bibkeys=ISBN:{clean}&format=json&jscmd=data"
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(url)
            if resp.status_code != 200:
                return None
            payload = resp.json()
            item = payload.get(f"ISBN:{clean}")
            if not item:
                return None
            authors = ", ".join(a.get("name", "") for a in item.get("authors", []) if a.get("name"))
            publishers = ", ".join(p.get("name", "") for p in item.get("publishers", []) if p.get("name"))
            subjects = [s.get("name", "") for s in item.get("subjects", []) if s.get("name")]
            year = None
            pub_date = item.get("publish_date", "")
            for tok in pub_date.replace(",", " ").split():
                if tok.isdigit() and len(tok) == 4:
                    year = int(tok)
                    break
            cover = item.get("cover", {}).get("medium") or f"https://covers.openlibrary.org/b/isbn/{clean}-M.jpg?default=false"
            return {
                "isbn": clean,
                "title": item.get("title", ""),
                "author": authors or "Unknown Author",
                "publisher": publishers or None,
                "year": year,
                "subject": subjects[0][:80] if subjects else "General",
                "cover_url": cover,
                "description": item.get("notes") if isinstance(item.get("notes"), str) else None,
            }
    except Exception:
        return None


_COVER_THEMES: dict[str, tuple[str, str, str, str]] = {
    # subject_prefix -> (bg_top, bg_bottom, accent, text_color)
    "cse": ("#FEF3C7", "#F59E0B", "#78350F", "#1F1A11"),
    "it": ("#FEF08A", "#EAB308", "#713F12", "#1F1A11"),
    "ai": ("#FFEDD5", "#EA580C", "#7C2D12", "#1F1A11"),
    "ece": ("#E0F2FE", "#0284C7", "#0C4A6E", "#0F172A"),
    "eee": ("#FEF9C3", "#CA8A04", "#713F12", "#1F1A11"),
    "mech": ("#FDE68A", "#D97706", "#78350F", "#1F1A11"),
    "civil": ("#ECFCCB", "#65A30D", "#365314", "#1A2E05"),
    "mba": ("#FCE7F3", "#DB2777", "#831843", "#1F1A11"),
    "math": ("#EDE9FE", "#7C3AED", "#4C1D95", "#1E1B4B"),
    "phys": ("#CFFAFE", "#0891B2", "#164E63", "#0F172A"),
    "chem": ("#D1FAE5", "#059669", "#064E3B", "#064E3B"),
    "eng": ("#FEF3C7", "#D97706", "#78350F", "#1F1A11"),
    "hum": ("#FDE68A", "#B45309", "#78350F", "#1F1A11"),
}

_FALLBACK_THEMES = [
    ("#FEF3C7", "#F59E0B", "#78350F", "#1F1A11"),
    ("#FFEDD5", "#EA580C", "#7C2D12", "#1F1A11"),
    ("#ECFCCB", "#65A30D", "#365314", "#1A2E05"),
    ("#FEF08A", "#CA8A04", "#713F12", "#1F1A11"),
    ("#E0F2FE", "#0284C7", "#0C4A6E", "#0F172A"),
    ("#EDE9FE", "#7C3AED", "#4C1D95", "#1E1B4B"),
]


def generate_book_cover_svg(book: Book) -> str:
    """Render a crisp, bookstore-grade hardcover textbook SVG image for any book."""
    subj_low = (book.subject or "general").lower()
    theme = None
    for prefix, palette in _COVER_THEMES.items():
        if subj_low.startswith(prefix):
            theme = palette
            break
    if theme is None:
        theme = _FALLBACK_THEMES[book.id % len(_FALLBACK_THEMES)]

    bg_top, bg_bot, accent, fg = theme
    title_lines = textwrap.wrap((book.title or "Untitled Book").strip(), width=17)[:4]
    author_short = (book.author or "PVPSIT Collection").split(",")[0].strip()[:24]
    publisher_short = (book.publisher or "PVPSIT Central Library").strip()[:26]
    subj_badge = (book.subject or "General").upper()[:16]
    rack_tag = f"R{book.rack_no} · C{book.column_no}"

    title_svg = ""
    y_pos = 114
    for line in title_lines:
        title_svg += (
            f'<text x="32" y="{y_pos}" font-family="Georgia, serif" font-weight="700" '
            f'font-size="20" fill="{fg}">{html_escape(line)}</text>'
        )
        y_pos += 25

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 340" width="240" height="340">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="{bg_top}"/>
      <stop offset="100%" stop-color="{bg_bot}"/>
    </linearGradient>
    <linearGradient id="spine" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="rgba(0,0,0,0.22)"/>
      <stop offset="45%" stop-color="rgba(255,255,255,0.25)"/>
      <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
    </linearGradient>
  </defs>
  <rect width="240" height="340" rx="14" fill="url(#bg)"/>
  <rect x="0" y="0" width="18" height="340" rx="4" fill="url(#spine)"/>
  <line x1="20" y1="0" x2="20" y2="340" stroke="rgba(0,0,0,0.12)" stroke-width="1"/>
  <circle cx="204" cy="64" r="56" fill="rgba(255,255,255,0.22)"/>
  <circle cx="192" cy="272" r="72" fill="rgba(255,255,255,0.16)"/>
  <rect x="30" y="28" width="184" height="24" rx="12" fill="rgba(255,255,255,0.85)"/>
  <text x="42" y="44" font-family="system-ui, sans-serif" font-weight="800" font-size="10" letter-spacing="0.8" fill="{accent}">{html_escape(subj_badge)}</text>
  <text x="202" y="44" text-anchor="end" font-family="monospace" font-weight="700" font-size="10" fill="{accent}">{html_escape(rack_tag)}</text>
  <rect x="30" y="72" width="44" height="4" rx="2" fill="{accent}" opacity="0.8"/>
  {title_svg}
  <rect x="30" y="226" width="180" height="1" fill="{accent}" opacity="0.25"/>
  <text x="32" y="248" font-family="system-ui, sans-serif" font-weight="700" font-size="12" fill="{fg}">{html_escape(author_short)}</text>
  <text x="32" y="266" font-family="system-ui, sans-serif" font-weight="500" font-size="10" fill="{accent}" opacity="0.9">{html_escape(publisher_short)}</text>
  <rect x="30" y="294" width="180" height="24" rx="8" fill="rgba(255,255,255,0.75)"/>
  <text x="120" y="310" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="9" letter-spacing="1.2" fill="{accent}">PVPSIT CENTRAL LIBRARY</text>
</svg>"""
