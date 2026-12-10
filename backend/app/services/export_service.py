"""CSV & Native Excel (.xlsx) import/export engine powered by openpyxl.

Supports:
- Fast, fault-tolerant CSV & XLSX parsing with flexible column header normalization
- Multi-sheet styled Excel analytics workbooks (KPIs, Trends, Dept Usage, Top Students, Rack Heatmap)
- Table export in both .xlsx and .csv formats for Members, Books, Loans, and Sample Templates
"""
import csv
import io
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


_HEADER_ALIASES: dict[str, str] = {
    "roll": "roll_no",
    "rollno": "roll_no",
    "roll_no": "roll_no",
    "rollnumber": "roll_no",
    "id": "roll_no",
    "studentid": "roll_no",
    "staffid": "roll_no",
    "name": "name",
    "fullname": "name",
    "studentname": "name",
    "membername": "name",
    "email": "email",
    "emailid": "email",
    "emailaddress": "email",
    "dept": "department",
    "department": "department",
    "branch": "department",
    "role": "role",
    "type": "role",
    "phone": "phone",
    "mobile": "phone",
    "password": "password",
    "pass": "password",
    # Books aliases
    "title": "title",
    "booktitle": "title",
    "author": "author",
    "authors": "author",
    "subject": "subject",
    "category": "subject",
    "language": "language",
    "lang": "language",
    "isbn": "isbn",
    "isbn13": "isbn",
    "isbn10": "isbn",
    "publisher": "publisher",
    "year": "year",
    "edition": "year",
    "rack": "rack_no",
    "rackno": "rack_no",
    "rack_no": "rack_no",
    "column": "column_no",
    "col": "column_no",
    "columnno": "column_no",
    "column_no": "column_no",
    "copies": "total_copies",
    "totalcopies": "total_copies",
    "total_copies": "total_copies",
    "description": "description",
}


def _norm_header(raw: Any) -> str:
    s = "".join(ch for ch in str(raw or "").strip().lower() if ch.isalnum() or ch == "_")
    compact = s.replace("_", "")
    return _HEADER_ALIASES.get(s) or _HEADER_ALIASES.get(compact) or s


def parse_spreadsheet_rows(filename: str, raw_bytes: bytes) -> list[dict[str, str]]:
    """Parse either a .csv or .xlsx upload into normalized string-valued row dicts."""
    if not raw_bytes:
        raise ValueError("Uploaded file is empty")
    lower_name = (filename or "").lower()

    # Detect ZIP magic bytes (PK\x03\x04) so .xlsx works even if extension is odd
    is_xlsx = lower_name.endswith(".xlsx") or raw_bytes[:4] == b"PK\x03\x04"

    if is_xlsx:
        try:
            wb = load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
            ws = wb.active
            raw_rows = list(ws.iter_rows(values_only=True))
            wb.close()
        except Exception as exc:
            raise ValueError(f"Could not read Excel (.xlsx) file: {exc}")
        if not raw_rows:
            return []
        headers = [_norm_header(h) for h in raw_rows[0]]
        out: list[dict[str, str]] = []
        for vals in raw_rows[1:]:
            if not vals or all(v is None or str(v).strip() == "" for v in vals):
                continue
            row_dict: dict[str, str] = {}
            for idx, h in enumerate(headers):
                if not h or idx >= len(vals):
                    continue
                v = vals[idx]
                if v is None:
                    row_dict[h] = ""
                elif isinstance(v, float) and v.is_integer():
                    row_dict[h] = str(int(v))
                else:
                    row_dict[h] = str(v).strip()
            out.append(row_dict)
        return out

    # CSV fallback (handles UTF-8 BOM, plain UTF-8, Windows-1252/Latin-1, comma or semicolon)
    try:
        text_data = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text_data = raw_bytes.decode("latin-1", errors="replace")

    sample = text_data[:2048]
    delimiter = ";" if sample.count(";") > sample.count(",") else ","
    reader = csv.reader(io.StringIO(text_data), delimiter=delimiter)
    raw_rows = [r for r in reader if r and any(cell.strip() for cell in r)]
    if not raw_rows:
        return []
    headers = [_norm_header(h) for h in raw_rows[0]]
    out = []
    for vals in raw_rows[1:]:
        row_dict = {}
        for idx, h in enumerate(headers):
            if not h or idx >= len(vals):
                continue
            row_dict[h] = vals[idx].strip()
        out.append(row_dict)
    return out


def _style_sheet(ws, headers: list[str], rows: list[list[Any]]) -> None:
    header_fill = PatternFill(start_color="FEF08A", end_color="FEF08A", fill_type="solid")
    header_font = Font(bold=True, color="1F1A11")
    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(vertical="center")
    for r in rows:
        ws.append(["" if v is None else v for v in r])
    for col_idx, h in enumerate(headers, start=1):
        max_len = len(str(h))
        for r in rows[:200]:
            if col_idx - 1 < len(r) and r[col_idx - 1] is not None:
                max_len = max(max_len, len(str(r[col_idx - 1])))
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 3, 12), 48)
    ws.freeze_panes = "A2"


def build_table_xlsx(sheet_name: str, headers: list[str], rows: list[list[Any]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name[:31]
    _style_sheet(ws, headers, rows)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_table_csv(headers: list[str], rows: list[list[Any]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    for r in rows:
        writer.writerow(["" if v is None else v for v in r])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def build_analytics_workbook(analytics: dict[str, Any], days: int) -> bytes:
    """Build a multi-sheet styled Excel (.xlsx) report of ALL library statistics."""
    wb = Workbook()
    k = analytics.get("kpis") or {}
    seats = analytics.get("seat_stats") or {}

    # Sheet 1: Summary KPIs
    ws1 = wb.active
    ws1.title = f"Summary ({days}d)"
    _style_sheet(
        ws1,
        ["Metric", "Value"],
        [
            ["Reporting Window (Days)", days],
            ["Total Book Titles", k.get("total_titles", 0)],
            ["Total Physical Copies", k.get("total_copies", 0)],
            ["Available Copies", k.get("available_copies", 0)],
            ["Currently Issued Copies", k.get("issued_copies", 0)],
            ["Books Issued in Period", k.get("period_borrows", 0)],
            ["Active Overdue Loans", k.get("overdue_count", 0)],
            ["Unpaid Fines Outstanding (INR)", k.get("total_fines_outstanding", 0)],
            ["Total Registered Members", k.get("total_users", 0)],
            ["Students", k.get("students_count", 0)],
            ["Faculty", k.get("faculty_count", 0)],
            ["Active Visitors in Period", k.get("active_members_period", 0)],
            ["Currently Inside Library", k.get("inside_now", 0)],
            ["Seat Occupancy Now (%)", seats.get("occupancy_rate_pct", 0)],
            ["Seat Bookings in Period", seats.get("total_bookings_period", 0)],
            ["Seat No-Show Rate (%)", seats.get("no_show_rate_pct", 0)],
            ["EasyPrint Revenue in Period (INR)", k.get("period_print_revenue", 0)],
            ["EasyPrint Revenue All-Time (INR)", k.get("total_print_revenue", 0)],
        ],
    )

    # Sheet 2: Borrow & Overdue Trend
    ws2 = wb.create_sheet("Borrow Trend")
    _style_sheet(
        ws2,
        ["Label", "Date Range", "Books Issued", "Overdue"],
        [
            [r.get("date"), r.get("full_date"), r.get("borrows", 0), r.get("overdue", 0)]
            for r in (analytics.get("borrow_trend") or [])
        ],
    )

    # Sheet 3: Most Borrowed Books
    ws3 = wb.create_sheet("Most Borrowed")
    _style_sheet(
        ws3,
        ["Book Title", "Times Issued"],
        [[r.get("title"), r.get("count", 0)] for r in (analytics.get("most_borrowed") or [])],
    )

    # Sheet 4: Department Usage
    ws4 = wb.create_sheet("Department Usage")
    _style_sheet(
        ws4,
        ["Department", "Borrows"],
        [[r.get("department"), r.get("borrows", 0)] for r in (analytics.get("department_usage") or [])],
    )

    # Sheet 5: Peak Hours (IST)
    ws5 = wb.create_sheet("Peak Hours")
    _style_sheet(
        ws5,
        ["Hour (IST)", "Visits"],
        [[r.get("hour"), r.get("visits", 0)] for r in (analytics.get("peak_hours") or [])],
    )

    # Sheet 6: Per-Student Study Time
    ws6 = wb.create_sheet("Student Study Time")
    _style_sheet(
        ws6,
        ["Roll No", "Student Name", "Department", "Visits", "Total Minutes"],
        [
            [r.get("roll_no"), r.get("name"), r.get("department"), r.get("visits", 0), r.get("total_minutes", 0)]
            for r in (analytics.get("per_student_time") or [])
        ],
    )

    # Sheet 7: Top Borrowers
    ws7 = wb.create_sheet("Top Borrowers")
    _style_sheet(
        ws7,
        ["Roll No", "Member Name", "Department", "Books Borrowed"],
        [
            [r.get("roll_no"), r.get("name"), r.get("department"), r.get("borrows", 0)]
            for r in (analytics.get("top_borrowers") or [])
        ],
    )

    # Sheet 8: Rack Heatmap
    ws8 = wb.create_sheet("Rack Heatmap")
    _style_sheet(
        ws8,
        ["Rack", "Column", "Titles", "Total Copies", "Issued", "Available", "Top Subject"],
        [
            [
                r.get("rack_no"),
                r.get("column_no"),
                r.get("total_titles", r.get("titles_count", 0)),
                r.get("total_copies", 0),
                r.get("issued_copies", 0),
                r.get("available_copies", 0),
                r.get("top_subject", ""),
            ]
            for r in (analytics.get("rack_heatmap") or [])
        ],
    )

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
