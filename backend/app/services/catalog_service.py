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
        "language": getattr(book, "language", "English") or "English",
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


_TOKEN_RE = re.compile(r"[a-z0-9\u0c00-\u0c7f]+")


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
    lang = (getattr(book, "language", "English") or "English").lower()
    desc = (book.description or "").lower()
    hay_text = f"{title} {author} {subject} {lang} {rack_label} {col_label} {desc[:220]}".lower()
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
    language: str | None = None,
    available_only: bool = False,
    rack_no: int | None = None,
    column_no: int | None = None,
    limit: int = 40,
    offset: int = 0,
) -> dict[str, Any]:
    stmt = select(Book).options(selectinload(Book.copies))
    if subject and subject.lower() != "all":
        stmt = stmt.where(func.lower(Book.subject) == subject.lower())
    if language and language.lower() != "all":
        stmt = stmt.where(func.lower(Book.language) == language.lower())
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
        language=(data.get("language") or "English").strip(),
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


def normalize_isbn(raw: str) -> str:
    """Extract clean ISBN-10 or ISBN-13 characters from barcode/QR/manual text.
    Handles hyphens, spaces, URLs, 'ISBN:' prefixes, and 18-digit EAN-13 + 5-digit price add-on barcodes.
    """
    text = (raw or "").strip().upper()
    digits_only = "".join(ch for ch in text if ch.isdigit())
    # Handle EAN-13 with optional 2- or 5-digit price add-on (e.g. 978935253014400595)
    idx978 = digits_only.find("978")
    idx979 = digits_only.find("979")
    starts = [i for i in (idx978, idx979) if i >= 0 and len(digits_only) - i >= 13]
    if starts:
        pos = min(starts)
        return digits_only[pos : pos + 13]
    cleaned = "".join(ch for ch in text if ch.isdigit() or ch == "X")
    if len(cleaned) >= 13 and cleaned[:13].isdigit() and cleaned.startswith(("978", "979")):
        return cleaned[:13]
    if len(cleaned) == 10 and cleaned[:9].isdigit():
        return cleaned
    return cleaned


def is_valid_isbn(clean: str) -> bool:
    """Verify ISBN-10 or ISBN-13 check digit so corrupted barcode scans are caught immediately."""
    if len(clean) == 13 and clean.isdigit():
        if not clean.startswith(("978", "979")):
            return False
        total = sum(int(d) * (1 if i % 2 == 0 else 3) for i, d in enumerate(clean[:12]))
        chk = (10 - (total % 10)) % 10
        return chk == int(clean[12])
    if len(clean) == 10 and clean[:9].isdigit() and (clean[9].isdigit() or clean[9] == "X"):
        total = sum((10 - i) * int(clean[i]) for i in range(9))
        last = 10 if clean[9] == "X" else int(clean[9])
        return (total + last) % 11 == 0
    return False


_RACK_KEYWORD_RULES: list[tuple[int, int, str, tuple[str, ...]]] = [
    # Rack 1: CSE Arch, Digital Logic, Networks, Cloud, Security, Algorithms
    (1, 1, "CSE", ("computer architecture", "microprocessor", "8051", "microcontroller", "embedded", "computer organization", "computer systems")),
    (1, 2, "CSE", ("digital logic", "digital design", "operations research", "research methodology", "quantum")),
    (1, 3, "IT", ("computer network", "networking", "tcp/ip", "cloud computing", "aws", "kubernetes", "docker")),
    (1, 4, "IT", ("cryptography", "network security", "cyber", "web tech", "html", "javascript", "react", "internet of things", "iot")),
    (1, 5, "CSE", ("algorithm", "data-intensive", "distributed system", "clrs")),
    # Rack 2: Code, Java/Python/C++, Software Eng, OS, Compilers
    (2, 1, "CSE", ("data structure", "let us c", "c programming", "programming in c")),
    (2, 2, "CSE", ("python", "java", "c++", "kotlin", "rust", "golang", "typescript", "programming")),
    (2, 3, "CSE", ("software engineering", "design pattern", "clean code", "refactoring", "agile", "devops", "uml")),
    (2, 4, "CSE", ("operating system", "linux", "unix", "kernel", "shell")),
    (2, 5, "CSE", ("compiler", "automata", "formal language", "computation")),
    # Rack 3: DBMS, Big Data, Blockchain, AI, ML, DL, NLP
    (3, 1, "CSE", ("database", "dbms", "sql", "oracle", "postgres")),
    (3, 2, "IT", ("mongodb", "nosql", "hadoop", "spark", "big data", "blockchain", "bitcoin", "ethereum")),
    (3, 3, "AI & ML", ("artificial intelligence", "data mining", "expert system")),
    (3, 4, "AI & ML", ("machine learning", "deep learning", "neural network", "pattern recognition", "scikit", "tensorflow", "pytorch")),
    (3, 5, "AI & ML", ("data science", "natural language", "nlp", "speech and language", "computer graphics", "opengl", "llm", "transformer")),
    # Rack 4: English, GRE, IELTS, Aptitude, Ethics, MEFA
    (4, 1, "English & GRE", ("gre", "toefl", "vocabulary")),
    (4, 2, "English & GRE", ("ielts", "english grammar", "composition", "communication")),
    (4, 3, "English & GRE", ("aptitude", "reasoning", "quantitative", "placement")),
    (4, 4, "Humanities", ("ethics", "human values", "philosophy", "constitution")),
    (4, 5, "Humanities", ("managerial economics", "mefa", "economics")),
    # Rack 5: Maths, Physics, Chemistry, Engineering Drawing
    (5, 1, "Mathematics", ("engineering mathematics", "calculus", "differential equation")),
    (5, 2, "Mathematics", ("discrete math", "linear algebra", "matrix", "graph theory")),
    (5, 3, "Mathematics", ("probability", "stochastic", "statistics", "numerical analysis")),
    (5, 4, "Physics", ("physics", "mechanics", "optics", "electromagnetism")),
    (5, 5, "Chemistry", ("chemistry", "engineering drawing", "engineering graphics")),
    # Rack 6: ECE
    (6, 1, "ECE", ("electronic devices", "circuit theory", "semiconductor", "pulse", "switching")),
    (6, 2, "ECE", ("microelectronic", "integrated circuit", "op-amp", "analog")),
    (6, 3, "ECE", ("signals and systems", "signal processing", "dsp", "fourier")),
    (6, 4, "ECE", ("communication system", "antenna", "microwave", "wireless", "5g", "rf ")),
    (6, 5, "ECE", ("vlsi", "cmos", "optical fiber", "radar", "image processing", "verilog", "vhdl")),
    # Rack 7: EEE
    (7, 1, "EEE", ("electric circuit", "network analysis")),
    (7, 2, "EEE", ("electric machin", "transformer", "induction motor", "synchronous")),
    (7, 3, "EEE", ("power system", "high voltage", "switchgear", "protection")),
    (7, 4, "EEE", ("power electronics", "measurement", "instrumentation")),
    (7, 5, "EEE", ("control system", "control engineering", "renewable", "solar", "smart grid")),
    # Rack 8: Mechanical
    (8, 1, "MECH", ("statics", "dynamics", "materials science", "metallurgy")),
    (8, 2, "MECH", ("thermodynamics", "heat and mass", "heat transfer", "thermal", "ic engine")),
    (8, 3, "MECH", ("fluid mechanics", "hydraulic", "aerodynamics", "turbomachin")),
    (8, 4, "MECH", ("mechanical engineering design", "machine design", "theory of machines", "kinematics", "vibration")),
    (8, 5, "MECH", ("manufacturing", "robotics", "cad/cam", "cnc", "mechatronics", "finite element")),
    # Rack 9: Civil
    (9, 1, "CIVIL", ("structural analysis", "mechanics of materials", "strength of materials")),
    (9, 2, "CIVIL", ("concrete", "reinforced concrete", "rcc", "prestressed")),
    (9, 3, "CIVIL", ("steel structure", "building construction", "architecture")),
    (9, 4, "CIVIL", ("soil mechanics", "geotechnical", "foundation", "surveying")),
    (9, 5, "CIVIL", ("highway", "transportation", "environmental engineering", "hydrology", "water resource")),
    # Rack 10: MBA & Management
    (10, 1, "MBA", ("marketing", "consumer behavior", "brand", "advertising")),
    (10, 2, "MBA", ("financial management", "corporate finance", "accounting", "investment")),
    (10, 3, "MBA", ("human resource", "organizational behavior", "leadership", "hrm")),
    (10, 4, "MBA", ("operations management", "supply chain", "strategic management", "project management")),
    (10, 5, "MBA", ("e-commerce", "business ethics", "soft skills", "sap ", "erp", "entrepreneurship", "management")),
]


def suggest_rack_and_column(title: str, subject: str = "", description: str = "") -> tuple[int, int, str]:
    """Infer the best PVPSIT Rack (1-10), Column (1-5), and Department subject from book metadata.
    Uses word-boundary matching ranked by longest keyword match so e.g. 'thermodynamics'
    matches Rack 8 Col 2 rather than 'dynamics' in Col 1.
    """
    hay = f"{title} {subject} {description}".lower()
    best: tuple[int, int, int, str] | None = None
    for rack_no, col_no, dept_subj, kws in _RACK_KEYWORD_RULES:
        for kw in kws:
            kw_clean = kw.strip()
            if not kw_clean:
                continue
            if re.search(r"(?<![a-z0-9])" + re.escape(kw_clean), hay):
                score = len(kw_clean)
                if best is None or score > best[0]:
                    best = (score, rack_no, col_no, dept_subj)
    if best is not None:
        return best[1], best[2], best[3]
    # Default safe placement for general reading / uncategorized titles
    return 4, 2, (subject.strip()[:50] or "General")


def _parse_year(raw: str | int | None) -> int | None:
    if isinstance(raw, int):
        return raw if 1800 <= raw <= 2100 else None
    if not raw:
        return None
    m = re.search(r"\b(19\d{2}|20\d{2})\b", str(raw))
    return int(m.group(1)) if m else None


async def _fetch_json_with_retry(client: httpx.AsyncClient, url: str, params: dict | None = None, retries: int = 1) -> dict | None:
    for attempt in range(retries + 1):
        try:
            resp = await client.get(url, params=params)
            if resp.status_code == 200:
                return resp.json()
            if resp.status_code in (429, 404):
                return None
        except Exception:
            if attempt >= retries:
                return None
    return None


async def lookup_isbn_metadata(isbn: str, db: Session | None = None) -> dict[str, Any] | None:
    """Error-proof multi-source ISBN lookup with checksum validation, automatic retry/fallback,
    duplicate detection in the local catalogue, reliable HTTPS cover URL, and smart PVPSIT rack/column suggestion.
    """
    clean = normalize_isbn(isbn)
    if len(clean) not in (10, 13) or not is_valid_isbn(clean):
        raise ValueError("Invalid ISBN-10 or ISBN-13 code. Please scan the book's back-cover barcode again or check the digits.")

    i10 = isbn_to_isbn10(clean)
    candidate_isbns = [x for x in (clean, i10) if x]

    # Check if this ISBN is already in the PVPSIT catalogue (prevents accidental duplicate titles!)
    existing_book_info = None
    if db is not None:
        existing = (
            db.scalars(
                select(Book).options(selectinload(Book.copies)).where(Book.isbn.in_(candidate_isbns))
            ).first()
        )
        if existing:
            existing_book_info = {
                "id": existing.id,
                "title": existing.title,
                "author": existing.author,
                "rack_no": existing.rack_no,
                "column_no": existing.column_no,
                "total_copies": len(existing.copies),
                "available_copies": sum(1 for c in existing.copies if c.status == "available"),
            }

    title = ""
    author = ""
    publisher = None
    year = None
    subjects: list[str] = []
    description = None
    cover_url = None
    source = ""

    headers = {"User-Agent": "PVPSIT-SmartLibraryHub/1.0 (library@pvpsit.ac.in)"}
    async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers=headers) as client:
        # Provider 1: Open Library Search API (cleanest titles & highest Indian/global coverage — checks ISBN-13 & ISBN-10)
        for cand in candidate_isbns:
            ol_s = await _fetch_json_with_retry(
                client,
                "https://openlibrary.org/search.json",
                params={"isbn": cand, "limit": 1, "fields": "title,subtitle,author_name,publisher,first_publish_year,subject,key,cover_i"},
                retries=1,
            )
            docs = (ol_s or {}).get("docs") or []
            if docs:
                doc = docs[0]
                t = (doc.get("title") or "").strip()
                if t:
                    title = t
                    sub = (doc.get("subtitle") or "").strip()
                    if sub and sub.lower() not in title.lower():
                        title = f"{title}: {sub}"
                    if doc.get("author_name"):
                        author = ", ".join(str(a) for a in doc["author_name"][:4])
                    if doc.get("publisher"):
                        publisher = ", ".join(str(p) for p in doc["publisher"][:2])
                    if doc.get("first_publish_year"):
                        year = _parse_year(doc["first_publish_year"])
                    if doc.get("subject"):
                        subjects = [str(s) for s in doc["subject"][:6]]
                    if doc.get("cover_i"):
                        cover_url = f"https://covers.openlibrary.org/b/id/{doc['cover_i']}-L.jpg"
                    if doc.get("key") and str(doc["key"]).startswith("/works/"):
                        wdata = await _fetch_json_with_retry(client, f"https://openlibrary.org{doc['key']}.json", retries=0)
                        if wdata and wdata.get("description"):
                            dval = wdata["description"]
                            description = (dval.get("value") if isinstance(dval, dict) else str(dval)).strip()[:500]
                    source = "Open Library"
                    break

        # Provider 2: Open Library /isbn/{cand}.json & jscmd=data (enriches missing fields or catches direct editions)
        if not title or not author or not description or not publisher:
            for cand in candidate_isbns:
                ol_ed = await _fetch_json_with_retry(client, f"https://openlibrary.org/isbn/{cand}.json", retries=1)
                if ol_ed:
                    if not title and ol_ed.get("title"):
                        title = str(ol_ed["title"]).strip()
                        source = source or "Open Library"
                    if not publisher and ol_ed.get("publishers"):
                        publisher = ", ".join(str(p) for p in ol_ed["publishers"][:2])
                    if not year:
                        year = _parse_year(ol_ed.get("publish_date"))
                    if not description and ol_ed.get("description"):
                        dval = ol_ed["description"]
                        description = (dval.get("value") if isinstance(dval, dict) else str(dval)).strip()[:500]
                    works = ol_ed.get("works") or []
                    if works and isinstance(works[0], dict) and works[0].get("key") and (not description or not subjects):
                        wdata = await _fetch_json_with_retry(client, f"https://openlibrary.org{works[0]['key']}.json", retries=0)
                        if wdata:
                            if not description and wdata.get("description"):
                                dval = wdata["description"]
                                description = (dval.get("value") if isinstance(dval, dict) else str(dval)).strip()[:500]
                            if not subjects and wdata.get("subjects"):
                                subjects = [str(s) for s in wdata["subjects"][:5]]
                    if not author and ol_ed.get("authors"):
                        names = []
                        for a in ol_ed["authors"][:3]:
                            if isinstance(a, dict) and a.get("key"):
                                ad = await _fetch_json_with_retry(client, f"https://openlibrary.org{a['key']}.json", retries=0)
                                if ad and ad.get("name"):
                                    names.append(str(ad["name"]))
                        if names:
                            author = ", ".join(names)
                    break

        if not title:
            for cand in candidate_isbns:
                ol_data = await _fetch_json_with_retry(
                    client,
                    "https://openlibrary.org/api/books",
                    params={"bibkeys": f"ISBN:{cand}", "format": "json", "jscmd": "data"},
                    retries=0,
                )
                if ol_data and f"ISBN:{cand}" in ol_data:
                    item = ol_data[f"ISBN:{cand}"]
                    t = (item.get("title") or "").strip()
                    if t and "discount code" not in t.lower():
                        title = t
                        author = author or ", ".join(a.get("name", "") for a in item.get("authors", []) if a.get("name"))
                        publisher = publisher or ", ".join(p.get("name", "") for p in item.get("publishers", []) if p.get("name")) or None
                        subjects = subjects or [s.get("name", "") for s in item.get("subjects", []) if s.get("name")]
                        year = year or _parse_year(item.get("publish_date"))
                        ol_cover = (item.get("cover") or {}).get("large") or (item.get("cover") or {}).get("medium")
                        if ol_cover and not cover_url:
                            cover_url = ol_cover.replace("http://", "https://")
                        source = source or "Open Library"
                        break

        # Provider 3: Google Books API (checks ISBN-13 & ISBN-10; gracefully skips 429)
        if not title or not author or not description:
            for cand in candidate_isbns:
                gb = await _fetch_json_with_retry(
                    client,
                    "https://www.googleapis.com/books/v1/volumes",
                    params={"q": f"isbn:{cand}"},
                    retries=0,
                )
                items = (gb or {}).get("items") or []
                if items:
                    vi = items[0].get("volumeInfo") or {}
                    if not title and vi.get("title"):
                        title = str(vi["title"]).strip()
                        source = source or "Google Books"
                    if not author and vi.get("authors"):
                        author = ", ".join(str(a) for a in vi["authors"][:4])
                    if not publisher and vi.get("publisher"):
                        publisher = str(vi["publisher"]).strip()
                    if not year:
                        year = _parse_year(vi.get("publishedDate"))
                    if not subjects and vi.get("categories"):
                        subjects = [str(c) for c in vi["categories"][:4]]
                    if not description and vi.get("description"):
                        description = str(vi["description"]).strip()[:500]
                    thumb = (vi.get("imageLinks") or {}).get("thumbnail") or (vi.get("imageLinks") or {}).get("smallThumbnail")
                    if thumb and not cover_url:
                        cover_url = str(thumb).replace("http://", "https://")
                    break

        # Provider 4: Finna.fi Union Library Catalog (large international academic library index)
        if not title:
            finna = await _fetch_json_with_retry(
                client,
                "https://api.finna.fi/api/v1/search",
                params={"lookfor": clean, "type": "ISN", "limit": 1},
                retries=0,
            )
            recs = (finna or {}).get("records") or []
            if recs:
                rec = recs[0]
                if rec.get("title"):
                    title = str(rec["title"]).strip().rstrip(" /:")
                    source = "Finna Library Catalog"
                if not author and rec.get("nonPresenterAuthors"):
                    author = ", ".join(str(a.get("name", "")) for a in rec["nonPresenterAuthors"][:3] if a.get("name"))
                if not year:
                    year = _parse_year(rec.get("year"))
                if not subjects and rec.get("subjects"):
                    subjects = [str(s[0]) if isinstance(s, list) and s else str(s) for s in rec["subjects"][:4]]

        # Provider 5: Libris National Library Catalog (excellent international STEM & CS coverage)
        if not title:
            lib = await _fetch_json_with_retry(
                client,
                "https://libris.kb.se/xsearch",
                params={"query": f"ISBN:{clean}", "format": "json", "n": 1},
                retries=0,
            )
            lst = ((lib or {}).get("xsearch") or {}).get("list") or []
            if lst:
                rec = lst[0]
                if rec.get("title"):
                    title = str(rec["title"]).strip()
                    source = "Libris Library Catalog"
                if not author and rec.get("creator"):
                    author = str(rec["creator"]).strip()
                if not publisher and rec.get("publisher"):
                    publisher = str(rec["publisher"]).strip()
                if not year:
                    year = _parse_year(rec.get("date"))

        # Provider 6: Crossref Academic API (Springer, Elsevier, IEEE, Wiley, Taylor & Francis)
        if not title:
            cr = await _fetch_json_with_retry(
                client,
                "https://api.crossref.org/works",
                params={"filter": f"isbn:{clean}", "rows": 1},
                retries=0,
            )
            cr_items = ((cr or {}).get("message") or {}).get("items") or []
            if cr_items:
                ci = cr_items[0]
                titles = ci.get("title") or []
                if titles:
                    title = str(titles[0]).strip()
                    source = "Crossref Academic"
                cr_authors = []
                for a in (ci.get("author") or [])[:4]:
                    nm = f"{a.get('given', '')} {a.get('family', '')}".strip()
                    if nm:
                        cr_authors.append(nm)
                if cr_authors and not author:
                    author = ", ".join(cr_authors)
                if not publisher and ci.get("publisher"):
                    publisher = str(ci["publisher"]).strip()
                if not year:
                    parts = ((ci.get("issued") or {}).get("date-parts") or [[None]])[0]
                    year = _parse_year(parts[0] if parts else None)
                if not subjects and ci.get("subject"):
                    subjects = [str(s) for s in ci["subject"][:4]]

        # Provider 7: Open Library broad q= search fallback (catches non-standard/Indian ISBN editions)
        if not title:
            ol_q = await _fetch_json_with_retry(
                client,
                "https://openlibrary.org/search.json",
                params={"q": clean, "limit": 1, "fields": "title,author_name,publisher,first_publish_year,subject"},
                retries=0,
            )
            qdocs = (ol_q or {}).get("docs") or []
            if qdocs and qdocs[0].get("title"):
                qd = qdocs[0]
                title = str(qd["title"]).strip()
                if qd.get("author_name"):
                    author = ", ".join(str(a) for a in qd["author_name"][:4])
                if qd.get("publisher"):
                    publisher = ", ".join(str(p) for p in qd["publisher"][:2])
                if qd.get("first_publish_year"):
                    year = _parse_year(qd["first_publish_year"])
                if qd.get("subject"):
                    subjects = [str(s) for s in qd["subject"][:5]]
                source = "Open Library"

    # Provider 5: Local existing DB record or curated seed fallback (works even completely offline!)
    if not title and existing_book_info:
        title = existing_book_info["title"]
        author = existing_book_info["author"]
        source = "PVPSIT Catalogue"
    if not title:
        from app.seed.engineering_books import ENGINEERING_BOOKS
        for eb in ENGINEERING_BOOKS:
            if eb.get("isbn") in candidate_isbns:
                title = eb["title"]
                author = eb["author"]
                publisher = eb.get("publisher")
                year = eb.get("year")
                subjects = [eb.get("subject", "CSE")]
                source = "PVPSIT Reference Index"
                break

    if not title:
        return None

    # Always prefer reliable HTTPS Amazon ISBN-10 cover if available, falling back to provider cover
    amazon_cover = isbn_to_cover_url(clean)
    best_cover = amazon_cover or cover_url

    raw_subject = subjects[0][:80] if subjects else ""
    sug_rack, sug_col, sug_dept = suggest_rack_and_column(title, " ".join(subjects), description or "")

    return {
        "isbn": clean,
        "title": title,
        "author": author or "Unknown Author",
        "publisher": publisher,
        "year": year,
        "subject": sug_dept or raw_subject or "General",
        "raw_subjects": subjects[:5],
        "cover_url": best_cover,
        "description": description,
        "suggested_rack_no": existing_book_info["rack_no"] if existing_book_info else sug_rack,
        "suggested_column_no": existing_book_info["column_no"] if existing_book_info else sug_col,
        "source": source or "Open Library",
        "existing_book": existing_book_info,
    }


async def lookup_isbn_openlibrary(isbn: str, db: Session | None = None) -> dict[str, Any] | None:
    return await lookup_isbn_metadata(isbn, db=db)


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
