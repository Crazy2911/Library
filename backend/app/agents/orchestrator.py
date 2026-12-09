"""Multi-Agent Library Concierge (Director -> Catalog / Circulation / Membership / Reference).

Adapted from library-management-system-main's agent split + Smart-Library-Assistant's
speech_dataset.yaml intent patterns, wired directly to our relational database services.
Uses Gemini API when GEMINI_API_KEY is configured, and falls back seamlessly to
deterministic SQL-backed intent handling when offline or without an API key.
"""
import re
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Book, Loan, Seat, User
from app.services.attendance_service import get_live_occupancy, get_user_attendance_history
from app.services.catalog_service import search_books
from app.services.circulation_service import compute_loan_metrics, serialize_loan
from app.services.seat_service import list_seats_with_status
from app.services.settings_service import get_all_settings


# Intent patterns distilled from Smart-Library-Assistant's speech_dataset.yaml + library-management-system-main
INTENT_PATTERNS: list[tuple[str, str, list[str]]] = [
    ("Circulation Librarian", "my_loans", [
        r"\b(my books|my loans|borrowed|due date|overdue|fine|fines|owe|penalty|renew)\b",
    ]),
    ("Membership Services", "seats_and_attendance", [
        r"\b(seat|seats|quiet zone|group study|free seat|available seat|occupancy|attendance|how many people|inside)\b",
    ]),
    ("Library Director", "library_policy", [
        r"\b(policy|rules|timing|hours|open|close|fine rate|borrow limit|how many books can i|print price|easyprint|cost|rupee)\b",
    ]),
    ("Catalog Librarian", "locate_book", [
        r"\b(where is|where can i find|locate|location|rack|shelf|column|find me|looking for)\b",
    ]),
    ("Reference Librarian", "search_books", [
        r"\b(book|books|author|recommend|suggest|written by|about|summary|summarize|textbook|available|copies)\b",
    ]),
]


def _extract_search_term(msg: str) -> str:
    cleaned = msg.strip()
    strip_prefixes = [
        r"^(can you |could you |please )?(help me to )?(find me|find|locate|where is|where can i find|i am looking for|i want to know where is|recommend|suggest|list some books|books by|books about|books on|search for|search|summarize|tell me about|is there a book called|do you have)\s+",
        r"^(a book named|a book called|the book|a book by|books written by)\s+",
    ]
    lower = cleaned.lower()
    for pat in strip_prefixes:
        lower = re.sub(pat, "", lower, flags=re.IGNORECASE).strip()
    lower = re.sub(r"\b(located|available|in the library|in rack|please)\b", "", lower, flags=re.IGNORECASE)
    lower = re.sub(r"[?!.\"'`]+$", "", lower).strip()
    return lower


def _classify_route(message: str) -> tuple[str, str]:
    low = message.lower().strip()
    if re.match(r"^(hi|hello|hey|good morning|good afternoon|good evening|help)\b", low):
        return "Library Director", "greeting"
    for agent, intent, pats in INTENT_PATTERNS:
        for pat in pats:
            if re.search(pat, low):
                return agent, intent
    return "Reference Librarian", "search_books"


def _gather_db_context(db: Session, user: User, intent: str, message: str) -> dict[str, Any]:
    cfg = get_all_settings(db)
    ctx: dict[str, Any] = {"intent": intent, "policy": {
        "fine_per_day": cfg.get("fine_per_day", 1),
        "borrow_limit": cfg.get("borrow_limit", {"student": 3, "faculty": 5}),
        "loan_days": cfg.get("loan_days", {"student": 30, "faculty": 45}),
        "print_price_bw": cfg.get("print_price_bw", 2),
        "print_price_color": cfg.get("print_price_color", 10),
        "hours": f"{cfg.get('library_open_hour', 8)}:00 – {cfg.get('library_close_hour', 20)}:00",
    }}

    if intent in ("locate_book", "search_books"):
        term = _extract_search_term(message)
        res = search_books(db, q=term or message, limit=5)
        ctx["search_term"] = term
        ctx["books"] = res["items"]
    elif intent == "my_loans":
        fine_rate = int(cfg.get("fine_per_day", 1))
        loans = db.query(Loan).filter(Loan.user_id == user.id, Loan.returned_at.is_(None)).all()
        ctx["active_loans"] = [serialize_loan(l, fine_per_day=fine_rate) for l in loans]
        ctx["total_fine"] = sum(x["fine_outstanding"] for x in ctx["active_loans"])
    elif intent == "seats_and_attendance":
        seats = list_seats_with_status(db)
        by_zone: dict[str, dict[str, int]] = {}
        for s in seats:
            z = by_zone.setdefault(s["zone"], {"total": 0, "available": 0})
            z["total"] += 1
            if s["current_status"] == "available":
                z["available"] += 1
        ctx["seats_summary"] = by_zone
        ctx["occupancy"] = get_live_occupancy(db)
        ctx["my_attendance"] = get_user_attendance_history(db, user.id, days=14)
    return ctx


def _deterministic_reply(agent: str, intent: str, user: User, ctx: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
    actions: list[dict[str, Any]] = []
    pol = ctx["policy"]

    if intent == "greeting":
        return (
            f"Hello {user.name}! I'm the **PVPSIT Smart Library Concierge**. You can ask me:\n"
            f"- **Find & locate books**: *\"Where is Operating System Concepts?\"* or *\"Books by Cormen\"*\n"
            f"- **Loans & fines**: *\"Show my borrowed books and fines\"*\n"
            f"- **Seats & occupancy**: *\"Are quiet zone seats free right now?\"*\n"
            f"- **Policies & EasyPrint**: *\"What is the overdue fine and print cost?\"*"
        ), actions

    if intent == "library_policy":
        lim = pol["borrow_limit"].get(user.role, 3)
        days = pol["loan_days"].get(user.role, 30)
        return (
            f"**PVPSIT Central Library Policies**\n"
            f"- **Library Hours**: {pol['hours']} (Mon–Sat)\n"
            f"- **Your Borrow Limit ({user.role.title()})**: up to **{lim} books** for **{days} days**\n"
            f"- **Overdue Fine**: **₹{pol['fine_per_day']}/day** after the due date (automated email reminder sent 3 days before due)\n"
            f"- **EasyPrint Pricing**: **₹{pol['print_price_bw']}/A4 sheet** B/W (flat — single or double-sided) · **₹{pol['print_price_color']}/sheet** Colour"
        ), actions

    if intent == "my_loans":
        loans = ctx.get("active_loans", [])
        if not loans:
            return "You have **no active borrowed books** and **₹0** in outstanding fines right now.", [
                {"label": "Browse Catalogue", "to": "/catalogue"}
            ]
        lines = [f"You currently have **{len(loans)} active loan(s)** (total outstanding fine: **₹{ctx.get('total_fine', 0)}**):"]
        for l in loans:
            status_tag = f"OVERDUE ({l['days_overdue']}d, ₹{l['fine_outstanding']})" if l["status"] == "overdue" else f"Due {l['due_date']}"
            lines.append(f"- **{l['book_title']}** (`{l['accession_no']}`) — {status_tag}")
        actions.append({"label": "Open My Library", "to": "/my-library"})
        return "\n".join(lines), actions

    if intent == "seats_and_attendance":
        summary = ctx.get("seats_summary", {})
        occ = ctx.get("occupancy", {})
        lines = [
            f"**Live Library Status**: **{occ.get('inside_count', 0)} member(s)** currently inside via QR attendance.",
            "**Seat Availability right now:**",
        ]
        for z, counts in summary.items():
            lines.append(f"- **{z.title()} Zone**: {counts['available']} / {counts['total']} seats free")
        actions.append({"label": "Reserve a Seat", "to": "/seats"})
        return "\n".join(lines), actions

    # Book search / locate
    books = ctx.get("books", [])
    term = ctx.get("search_term") or ""
    if not books:
        return (
            f"I couldn't find any book matching **\"{term}\"** in the PVPSIT catalogue. "
            f"Try searching by author surname, subject (e.g. *Operating Systems*, *DBMS*, *VLSI*), or check the Research Paper Finder."
        ), [{"label": "Open Catalogue", "to": "/catalogue"}, {"label": "Search Research Papers", "to": "/papers"}]

    lines = [f"Found **{len(books)}** matching title(s) in the catalogue:"]
    for b in books:
        avail_txt = f"{b['available_copies']}/{b['total_copies']} available" if b["available_copies"] > 0 else "All copies issued"
        lines.append(
            f"- **{b['title']}** by *{b['author']}* — **Rack {b['rack_no']} → Column {b['column_no']}** ({avail_txt})"
        )
    top = books[0]
    actions.append({"label": f"Locate '{top['title'][:28]}' in 3D", "to": f"/catalogue?bookId={top['id']}"})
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
        f"Write a concise, helpful, accurate reply in markdown."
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
    fallback_text, actions = _deterministic_reply(agent, intent, user, ctx)

    llm_reply = await _try_gemini_polish(agent, user, message, ctx, fallback_text)
    return {
        "agent": agent,
        "intent": intent,
        "reply": llm_reply or fallback_text,
        "powered_by": "gemini" if llm_reply else "db_assistant",
        "actions": actions,
        "books": ctx.get("books", [])[:5],
    }
