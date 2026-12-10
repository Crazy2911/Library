"""Multi-Agent Library Concierge (Director -> Catalog / Circulation / Membership / Reference).

Wired directly to PVPSIT's live relational database (books, racks, loans, fines, seats,
attendance, EasyPrint pricing, and curated research papers). Handles free-form natural
language, typos, exam-prep phrasing, abbreviations (OS/DBMS/DSA/VLSI/ML/AI/etc.),
rack queries, and research paper lookups — with optional Gemini polish when GEMINI_API_KEY
is set.
"""
import re
from typing import Any

import httpx
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models import Book, Loan, User
from app.seed.engineering_books import PVPSIT_RACK_DIRECTORY
from app.services.attendance_service import get_live_occupancy, get_user_attendance_history
from app.services.catalog_service import (
    _damerau_levenshtein,
    _token_match_score,
    search_books,
    serialize_book,
)
from app.services.circulation_service import serialize_loan
from app.services.paper_service import CURATED_PAPERS, search_research_papers
from app.services.print_service import calculate_print_cost
from app.services.seat_service import list_seats_with_status
from app.services.settings_service import get_all_settings


_TOKEN_RE = re.compile(r"[a-z0-9+#\u0c00-\u0c7f]+")
_RACK_META = {r["rack_no"]: r for r in PVPSIT_RACK_DIRECTORY}

# Conversational filler words stripped before extracting book/topic keywords
_STOPWORDS = {
    "i", "me", "my", "mine", "we", "us", "our", "you", "your", "he", "she", "it", "they", "them",
    "a", "an", "the", "is", "am", "are", "was", "were", "be", "been", "being", "have", "has", "had",
    "do", "does", "did", "can", "could", "will", "would", "shall", "should", "may", "might", "must",
    "to", "of", "in", "on", "at", "for", "from", "with", "about", "into", "by", "as", "and", "or",
    "but", "if", "so", "that", "this", "these", "those", "there", "here", "what", "which", "who",
    "where", "when", "why", "how", "any", "some", "all", "more", "most", "very", "just", "only",
    "please", "pls", "plz", "kindly", "help", "need", "want", "looking", "find", "locate", "search",
    "show", "give", "tell", "list", "get", "pick", "choose", "suggest", "recommend", "recommended",
    "recommendation", "recommendations", "book", "books", "textbook", "textbooks", "reference",
    "references", "material", "materials", "notes", "guide", "guides", "copy", "copies", "available",
    "free", "library", "pvpsit", "central", "catalog", "catalogue", "shelf", "column", "located",
    "exam", "exams", "test", "tests", "quiz", "mid", "mids", "midterm", "semester", "sem", "finals",
    "final", "lab", "labs", "viva", "assignment", "project", "interview", "prep", "prepare",
    "preparation", "studying", "study", "read", "reading", "learn", "learning", "course", "subject",
    "tomorrow", "today", "tonight", "next", "week", "soon", "urgent", "fast", "quick", "good",
    "best", "top", "nice", "great", "easy", "beginner", "beginners", "basic", "basics", "advanced",
    "written", "wrote", "author", "summarize", "summary", "explain", "describe", "info", "details",
    "paper", "papers", "research", "article", "articles", "journal", "journals", "ieee", "arxiv",
    "department", "branch", "stream", "section",
}

# Fuzzy-matched conversational verbs/nouns so typos like "remmend", "bookss", "tommorow" get stripped cleanly
_FUZZY_FILLER_STEMS = (
    "recommend", "suggest", "books", "book", "textbook", "tomorrow", "exam", "please",
    "prepare", "library", "available", "locate", "search", "semester", "department",
)

# Common Indian engineering abbreviations & informal aliases -> canonical catalogue phrases
_TOPIC_ALIASES: dict[str, str] = {
    "os": "operating system",
    "dbms": "database",
    "sql": "database",
    "dsa": "data structures",
    "ds": "data structures",
    "algo": "algorithms",
    "algos": "algorithms",
    "cn": "computer networks",
    "networking": "computer networks",
    "se": "software engineering",
    "ml": "machine learning",
    "dl": "deep learning",
    "ai": "artificial intelligence",
    "aiml": "machine learning",
    "nlp": "speech and language",
    "oop": "java",
    "oops": "java",
    "coa": "computer architecture",
    "ca": "computer architecture",
    "toc": "automata",
    "flat": "automata",
    "cd": "compilers",
    "compiler": "compilers",
    "py": "python",
    "pyhton": "python",
    "pyton": "python",
    "js": "web technologies",
    "iot": "internet of things",
    "cyber": "cryptography",
    "security": "cryptography",
    "crypto": "cryptography",
    "cloud": "cloud computing",
    "vlsi": "vlsi",
    "cmos": "vlsi",
    "dsp": "digital signal processing",
    "edc": "electronic devices",
    "lic": "linear integrated circuits",
    "opamp": "op-amps",
    "em": "engineering mechanics",
    "thermo": "thermodynamics",
    "fm": "fluid mechanics",
    "ht": "heat and mass transfer",
    "som": "mechanics of materials",
    "dom": "theory of machines",
    "tom": "theory of machines",
    "cad": "cad/cam",
    "cam": "cad/cam",
    "rcc": "reinforced concrete",
    "geotech": "soil mechanics",
    "env": "environmental engineering",
    "hrm": "human resource",
    "hr": "human resource",
    "ob": "organizational behavior",
    "mefa": "managerial economics",
    "maths": "mathematics",
    "math": "mathematics",
    "stats": "probability",
    "probability": "probability",
    "physics": "physics",
    "chem": "chemistry",
    "ece": "ece",
    "eee": "eee",
    "mech": "mech",
    "mechanical": "mech",
    "civil": "civil",
    "mba": "mba",
    "cse": "cse",
    "it": "it",
}

_DEPT_TO_RACKS: dict[str, list[int]] = {
    "AI & ML": [3, 2, 1],
    "CSE": [1, 2, 3],
    "IT": [1, 2, 3],
    "ECE": [6, 1],
    "EEE": [7, 6],
    "MECH": [8, 5],
    "CIVIL": [9, 5],
    "MBA": [10, 4],
}

INTENT_PATTERNS: list[tuple[str, str, list[str]]] = [
    ("Circulation Librarian", "my_loans", [
        r"\b(my books|my loans|borrowed|due date|overdue|fine|fines|owe|penalty|renew|return|issued to me)\b",
    ]),
    ("Membership Services", "seats_and_attendance", [
        r"\b(seat|seats|quiet zone|group study|free seat|available seat|occupancy|attendance|how many people|inside now|desk)\b",
    ]),
    ("Library Director", "print_calc", [
        r"\b(easyprint|print|printing|xerox|photocopy|sheets|double[- ]?sided|single[- ]?sided|upi)\b",
    ]),
    ("Library Director", "library_policy", [
        r"\b(policy|policies|rules|timing|timings|hours|open|close|fine rate|borrow limit|how many books can i|cost|rupee)\b",
    ]),
    ("Reference Librarian", "research_papers", [
        r"\b(paper|papers|research paper|research papers|journal|journals|ieee|arxiv|citation|scholarly)\b",
    ]),
    ("Catalog Librarian", "locate_book", [
        r"\b(where is|where can i find|locate|location|rack\s*\d+|which rack|shelf|column)\b",
    ]),
]


def _is_fuzzy_filler(tok: str) -> bool:
    if tok in _STOPWORDS:
        return True
    if len(tok) >= 4:
        for stem in _FUZZY_FILLER_STEMS:
            if abs(len(tok) - len(stem)) <= 2 and _damerau_levenshtein(tok, stem, max_dist=2) <= (1 if len(stem) <= 6 else 2):
                return True
    return False


def _extract_topic_tokens(msg: str) -> list[str]:
    """Pull meaningful subject/title/author tokens out of any natural sentence, ignoring filler & typos."""
    low = msg.lower().strip()
    # Special preserve for C++ / C#
    low = low.replace("c++", "cpp_lang").replace("c#", "csharp_lang")
    raw_tokens = _TOKEN_RE.findall(low)

    out: list[str] = []
    for tok in raw_tokens:
        if tok == "cpp_lang":
            out.append("c++")
            continue
        if tok == "csharp_lang":
            out.append("c#")
            continue
        if tok == "c" and re.search(r"\b(for|in|on|about|learn|study|exam|book|books|programming)\s+c\b|\bc\s+(programming|language|book|books|exam)\b", low):
            out.append("c")
            continue
        if _is_fuzzy_filler(tok):
            continue
        if len(tok) == 1 and tok != "c":
            continue
        alias = _TOPIC_ALIASES.get(tok)
        if alias:
            for sub in alias.split():
                if sub not in out:
                    out.append(sub)
        elif tok not in out:
            out.append(tok)
    return out


def _classify_route(message: str) -> tuple[str, str]:
    low = message.lower().strip()
    if re.match(r"^(hi|hello|hey|hii+|good morning|good afternoon|good evening|help|who are you|what can you do)[\s!?.]*$", low):
        return "Library Director", "greeting"
    # Check specific intents first
    for agent, intent, pats in INTENT_PATTERNS:
        for pat in pats:
            if re.search(pat, low):
                return agent, intent
    return "Reference Librarian", "search_books"


def _smart_find_books(db: Session, user: User, message: str) -> tuple[str, list[dict[str, Any]], int | None]:
    """Multi-stage natural-language book lookup:
    1) Explicit rack number ("rack 6", "books in rack 8")
    2) Exact/strict search on extracted topic phrase
    3) Per-keyword fuzzy scoring across all books (handles multi-topic & typo queries)
    4) Department-aware recommendation ("recommend books for my department/branch")
    """
    low = message.lower().strip()

    # Stage 1: Explicit rack query ("rack 6", "what is on rack 8")
    rack_match = re.search(r"\brack\s*#?\s*(\d{1,2})\b", low)
    if rack_match:
        rno = int(rack_match.group(1))
        if 1 <= rno <= 10:
            res = search_books(db, rack_no=rno, limit=6)
            label = _RACK_META.get(rno, {}).get("short_label", f"Rack {rno}")
            return f"Rack {rno} ({label})", res["items"], rno

    tokens = _extract_topic_tokens(message)
    phrase = " ".join(tokens).strip()

    # Stage 2: Direct strict search on clean extracted phrase (e.g. "python", "operating system")
    if phrase:
        res = search_books(db, q=phrase, limit=6)
        if res["items"]:
            return phrase, res["items"], None

    # Stage 3: Token-level best-match scoring across all books (handles multi-topic sentences
    # like "python and machine learning" or typos like "pyhton", "thermodynamcs", "algorthms")
    if tokens:
        all_books = list(db.scalars(db.query(Book).options(selectinload(Book.copies)).statement).all())
        scored: list[tuple[float, int, Book]] = []
        for b in all_books:
            rm = _RACK_META.get(b.rack_no)
            col_label = rm["columns"].get(b.column_no, "") if rm else ""
            rack_label = rm["short_label"] if rm else ""
            hay = f"{b.title} {b.author} {b.subject} {rack_label} {col_label}".lower()
            hay_tokens = _TOKEN_RE.findall(hay.replace("c++", "cpp_lang"))
            if "c++" in hay:
                hay_tokens.append("c++")

            matched_count = 0
            total_sc = 0.0
            for qt in tokens:
                if qt == "c++":
                    sc = 1.0 if "c++" in hay else 0.0
                elif qt == "c":
                    sc = 1.0 if re.search(r"\bc\b", b.title.lower()) else 0.0
                else:
                    sc = _token_match_score(qt, hay_tokens)
                if sc > 0:
                    matched_count += 1
                    total_sc += sc
            if matched_count > 0:
                avail = sum(1 for c in b.copies if c.status == "available")
                scored.append((matched_count * 2.0 + total_sc + (0.15 if avail > 0 else 0.0), b.id, b))

        if scored:
            scored.sort(key=lambda x: (-x[0], x[1]))
            top_books = [serialize_book(b) for _, _, b in scored[:6]]
            return phrase, top_books, None

    # Stage 4: Generic recommendation with no specific subject ("recommend me some books", "books for my branch")
    if not tokens and re.search(r"\b(recommend|remmend|suggest|book|books|study|read|branch|department|course)\b", low):
        racks = _DEPT_TO_RACKS.get(user.department, [1, 2, 3])
        res = search_books(db, rack_no=racks[0], available_only=True, limit=5)
        return f"{user.department} department", res["items"], racks[0]

    return phrase or message.strip(), [], None


def _gather_db_context(db: Session, user: User, intent: str, message: str) -> dict[str, Any]:
    cfg = get_all_settings(db)
    ctx: dict[str, Any] = {
        "intent": intent,
        "message": message,
        "policy": {
            "fine_per_day": int(cfg.get("fine_per_day", 1)),
            "borrow_limit": cfg.get("borrow_limit", {"student": 3, "faculty": 5}),
            "loan_days": cfg.get("loan_days", {"student": 30, "faculty": 45}),
            "print_price_bw": int(cfg.get("print_price_bw", 2)),
            "print_price_color": int(cfg.get("print_price_color", 10)),
            "hours": f"{cfg.get('library_open_hour', 8)}:00 – {cfg.get('library_close_hour', 20)}:00",
        },
    }

    if intent in ("locate_book", "search_books"):
        term, books, matched_rack = _smart_find_books(db, user, message)
        ctx["search_term"] = term
        ctx["books"] = books
        ctx["matched_rack"] = matched_rack
        # Also detect exam-prep context so response feels genuinely helpful
        ctx["is_exam_prep"] = bool(re.search(r"\b(exam|exams|test|mid|midterm|semester|tomorrow|viva|prep|prepare|study)\b", message.lower()))
        ctx["is_author_q"] = bool(re.search(r"\b(who wrote|author of|written by)\b", message.lower()))
    elif intent == "my_loans":
        fine_rate = int(cfg.get("fine_per_day", 1))
        loans = db.query(Loan).filter(Loan.user_id == user.id, Loan.returned_at.is_(None)).all()
        ctx["active_loans"] = [serialize_loan(l, fine_per_day=fine_rate) for l in loans]
        ctx["total_fine"] = sum(x["fine_outstanding"] for x in ctx["active_loans"])
    elif intent == "seats_and_attendance":
        seats = list_seats_with_status(db, current_user=user)
        by_zone: dict[str, dict[str, int]] = {}
        for s in seats:
            z = by_zone.setdefault(s["zone"], {"total": 0, "available": 0})
            z["total"] += 1
            if s["current_status"] == "available":
                z["available"] += 1
        ctx["seats_summary"] = by_zone
        ctx["occupancy"] = get_live_occupancy(db)
        ctx["my_attendance"] = get_user_attendance_history(db, user.id, days=14)
    elif intent == "print_calc":
        low = message.lower()
        pg_match = re.search(r"\b(\d{1,4})\s*(page|pages|pg|pgs|slide|slides)\b", low)
        if pg_match:
            pages = int(pg_match.group(1))
            sided = "double" if re.search(r"\b(double|both|2[- ]?side|front and back)\b", low) else "single"
            color = bool(re.search(r"\b(color|colour)\b", low))
            pps = 4 if "4-up" in low or "4 per" in low else (2 if "2-up" in low or "2 per" in low else 1)
            ctx["print_quote"] = {
                "pages": pages,
                "sided": sided,
                "color": color,
                "pps": pps,
                **calculate_print_cost(
                    source_pages=pages,
                    sided=sided,
                    color=color,
                    pages_per_sheet=pps,
                    copies=1,
                    price_bw=ctx["policy"]["print_price_bw"],
                    price_color=ctx["policy"]["print_price_color"],
                ),
            }
    return ctx


def _find_curated_papers(message: str, user: User) -> tuple[str, list[dict[str, Any]]]:
    tokens = _extract_topic_tokens(message)
    if not tokens:
        # Default to user's department rack group
        racks = _DEPT_TO_RACKS.get(user.department, [1])
        grp = f"R{racks[0]}"
        items = [p for p in CURATED_PAPERS if p["group"] == grp][:5]
        return f"{user.department} ({grp})", items

    scored: list[tuple[int, dict[str, Any]]] = []
    for p in CURATED_PAPERS:
        hay = f"{p['title']} {p.get('abstract', '')} {p.get('department', '')} {' '.join(p.get('authors', []))}".lower()
        hay_tokens = _TOKEN_RE.findall(hay)
        hits = sum(1 for qt in tokens if _token_match_score(qt, hay_tokens) > 0)
        if hits > 0:
            scored.append((hits, p))
    scored.sort(key=lambda x: (-x[0], -x[1].get("cited_by_count", 0)))
    return " ".join(tokens), [p for _, p in scored[:5]]


def _deterministic_reply(agent: str, intent: str, user: User, ctx: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
    actions: list[dict[str, Any]] = []
    pol = ctx["policy"]

    if intent == "greeting":
        return (
            f"Hello {user.name}! I'm the PVPSIT Smart Library Concierge. Ask me anything naturally:\n"
            f"- Exam prep & recommendations: \"I have a Python exam tomorrow, recommend books\" or \"Suggest ML books\"\n"
            f"- Book & rack lookup: \"Where is Operating System Concepts?\" or \"What books are in Rack 6?\"\n"
            f"- Research papers: \"Research papers on deep learning or VLSI\"\n"
            f"- Loans & fines: \"Show my borrowed books and fines\"\n"
            f"- Seats & EasyPrint: \"Are quiet zone seats free?\" or \"How much to print 20 pages double-sided?\""
        ), actions

    if intent == "print_calc":
        q = ctx.get("print_quote")
        if q:
            mode = "Colour" if q["color"] else "Black & White"
            side_txt = "double-sided" if q["sided"] == "double" else "single-sided"
            return (
                f"EasyPrint Estimate for {q['pages']} pages ({side_txt}, {mode}, {q['pps']}-up):\n"
                f"- Physical A4 sheets needed: {q['sheets']} sheet(s)\n"
                f"- Rate: ₹{q['unit_price']} per A4 sheet\n"
                f"- Total Cost: ₹{q['cost']}\n"
                f"Upload your file or photo in EasyPrint Studio for automatic OpenCV cropping, contrast enhancement, and instant UPI QR payment."
            ), [{"label": "Open EasyPrint Studio", "to": "/easyprint"}]
        return (
            f"EasyPrint Studio Pricing:\n"
            f"- Black & White: ₹{pol['print_price_bw']} flat per physical A4 sheet (single or double-sided!)\n"
            f"- Colour: ₹{pol['print_price_color']} per physical A4 sheet\n"
            f"- Supports 1-up, 2-up, and 4-up layouts, OpenCV document auto-crop, and instant UPI QR payment."
        ), [{"label": "Open EasyPrint Studio", "to": "/easyprint"}]

    if intent == "library_policy":
        lim = pol["borrow_limit"].get(user.role, 3)
        days = pol["loan_days"].get(user.role, 30)
        return (
            f"PVPSIT Central Library Policies:\n"
            f"- Library Hours: {pol['hours']} (Mon–Sat)\n"
            f"- Your Borrow Limit ({user.role.title()}): up to {lim} books for {days} days\n"
            f"- Overdue Fine: ₹{pol['fine_per_day']}/day after due date (automated email reminder sent 3 days before due)\n"
            f"- EasyPrint Pricing: ₹{pol['print_price_bw']}/A4 sheet B/W (flat) · ₹{pol['print_price_color']}/sheet Colour"
        ), actions

    if intent == "my_loans":
        loans = ctx.get("active_loans", [])
        is_return_q = bool(re.search(r"\b(how.*return|return.*book|returning|give back)\b", (ctx.get("message") or "").lower()))
        if is_return_q:
            lines = [
                "How to return a borrowed book at PVPSIT Central Library:",
                "1. Bring the physical book to the Library Circulation Desk (or scan its copy accession QR with the Librarian).",
                "2. The Librarian opens Admin → Circulation and either clicks 'Scan Return' (scans the book's QR label, e.g. PVPSIT-0001-01) or clicks 'Return' next to your loan in Active Loans.",
                "3. The book copy immediately becomes available on its 3D rack and any accrued fine (₹1/day if overdue) is finalized.",
            ]
            if loans:
                lines.append(f"\nYou currently have {len(loans)} active loan(s) (fine: ₹{ctx.get('total_fine', 0)}):")
                for l in loans:
                    lines.append(f"- {l['book_title']} ({l['accession_no']}) — Due {l['due_date']}")
            actions.append({"label": "Open My Library", "to": "/my-library"})
            return "\n".join(lines), actions
        if not loans:
            return f"Hi {user.name}, you have no active borrowed books and ₹0 in outstanding fines right now.", [
                {"label": "Browse Catalogue", "to": "/catalogue"}
            ]
        lines = [f"You currently have {len(loans)} active loan(s) (total outstanding fine: ₹{ctx.get('total_fine', 0)}):"]
        for l in loans:
            status_tag = f"OVERDUE ({l['days_overdue']}d, ₹{l['fine_outstanding']})" if l["status"] == "overdue" else f"Due {l['due_date']}"
            lines.append(f"- {l['book_title']} ({l['accession_no']}) — {status_tag}")
        actions.append({"label": "Open My Library", "to": "/my-library"})
        return "\n".join(lines), actions

    if intent == "seats_and_attendance":
        summary = ctx.get("seats_summary", {})
        occ = ctx.get("occupancy", {})
        lines = [
            f"Live Library Status: {occ.get('inside_count', 0)} member(s) currently inside via QR attendance.",
            "Seat Availability right now:",
        ]
        for z, counts in summary.items():
            lines.append(f"- {z.title()} Zone: {counts['available']} / {counts['total']} seats free")
        actions.append({"label": "Reserve a Seat", "to": "/seats"})
        return "\n".join(lines), actions

    if intent == "research_papers":
        papers = ctx.get("papers", [])
        topic = ctx.get("paper_topic", "")
        if not papers:
            return (
                f"I didn't find curated papers directly matching \"{topic}\", but you can run a live OpenAlex scholarly search across millions of papers in Research Paper Finder."
            ), [{"label": "Open Research Paper Finder", "to": "/papers"}]
        lines = [f"Top curated research papers for {topic}:"]
        for p in papers[:5]:
            authors = ", ".join((p.get("authors") or [])[:2])
            lines.append(f"- {p['title']} ({p.get('year', '')}) by {authors} [{p.get('department', p.get('group', ''))}]")
        actions.append({"label": "Explore All 32+ Research Papers", "to": "/papers"})
        return "\n".join(lines), actions

    # Book search / locate / exam-prep recommendations
    books = ctx.get("books", [])
    term = ctx.get("search_term") or ""
    if not books:
        return (
            f"I couldn't find any book matching \"{term}\" in the PVPSIT catalogue. "
            f"Try naming a subject (e.g., Python, Machine Learning, DBMS, Operating Systems, VLSI, Thermodynamics, MBA), a rack number (Rack 1–10), or check the Research Paper Finder."
        ), [{"label": "Open Catalogue", "to": "/catalogue"}, {"label": "Search Research Papers", "to": "/papers"}]

    if ctx.get("is_exam_prep"):
        header = f"Good luck with your {term.title()} exam, {user.name}! Here are the best matching books in PVPSIT Central Library:"
    elif ctx.get("matched_rack"):
        header = f"Here are books shelved on {term}:"
    else:
        header = f"Found {len(books)} matching book(s) for \"{term}\":"

    lines = [header]
    for b in books:
        avail_txt = f"{b['available_copies']}/{b['total_copies']} free" if b["available_copies"] > 0 else "All copies issued"
        col_title = _RACK_META.get(b["rack_no"], {}).get("columns", {}).get(b["column_no"], f"Col {b['column_no']}")
        lines.append(
            f"- {b['title']} by {b['author']} — Rack {b['rack_no']} → Col {b['column_no']} ({col_title}) · {avail_txt}"
        )
    if len(books) == 1 and books[0].get("description"):
        lines.append(f"\nAbout this book: {books[0]['description']}")

    # Link directly to the FILTERED recommended results in Catalogue (never unfiltered default catalogue!)
    matched_rack = ctx.get("matched_rack")
    if matched_rack:
        actions.append({"label": f"View All Rack {matched_rack} Books in Catalogue", "to": f"/catalogue?rack={matched_rack}"})
    elif term:
        actions.append({"label": f"View Matching '{term[:24]}' Results in Catalogue", "to": f"/catalogue?q={term}"})
    return "\n".join(lines), actions


async def _try_gemini_polish(
    agent: str, user: User, message: str, ctx: dict[str, Any], fallback_text: str
) -> str | None:
    settings = get_settings()
    if not settings.GEMINI_API_KEY:
        return None
    prompt = (
        f"You are the {agent} of PVPSIT Central Library Smart Hub.\n"
        f"Current user: {user.name} (role={user.role}, dept={user.department}).\n"
        f"Live database facts (ONLY cite facts from here — never invent books or rack numbers):\n{ctx}\n\n"
        f"User question: {message}\n"
        f"Write a concise, friendly, accurate reply in plain text or light bullets."
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent"
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                url,
                params={"key": settings.GEMINI_API_KEY},
                json={"contents": [{"parts": [{"text": prompt}]}]},
            )
            if resp.status_code != 200:
                return None
            data = resp.json()
            text = data["candidates"][0]["content"]["parts"][0]["text"]
            return text.strip() if text else None
    except Exception:
        return None


async def handle_chat_message(db: Session, user: User, message: str) -> dict[str, Any]:
    agent, intent = _classify_route(message)
    ctx = _gather_db_context(db, user, intent, message)

    if intent == "research_papers":
        topic, curated_hits = _find_curated_papers(message, user)
        if not curated_hits and topic:
            # Try live OpenAlex if curated list didn't match
            remote = await search_research_papers(query=topic, limit=5)
            curated_hits = remote.get("items", [])
        ctx["paper_topic"] = topic
        ctx["papers"] = curated_hits

    fallback_text, actions = _deterministic_reply(agent, intent, user, ctx)
    llm_reply = await _try_gemini_polish(agent, user, message, ctx, fallback_text)
    return {
        "agent": agent,
        "intent": intent,
        "reply": llm_reply or fallback_text,
        "powered_by": "gemini" if llm_reply else "db_assistant",
        "actions": actions,
        "books": ctx.get("books", [])[:6],
    }
