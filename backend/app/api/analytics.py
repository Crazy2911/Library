from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import require_admin
from app.models import User
from app.services.analytics_service import get_admin_analytics
from app.services.export_service import build_analytics_workbook, build_table_csv

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("/admin")
def admin_dashboard_analytics(
    days: int = Query(default=30, ge=7, le=180),
    user_q: str = Query(default=""),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    return get_admin_analytics(db, days=days, user_query=user_q)


@router.get("/admin/export")
def export_admin_analytics(
    days: int = Query(default=30, ge=7, le=180),
    fmt: str = Query(default="xlsx"),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    data = get_admin_analytics(db, days=days)
    if fmt.lower() == "csv":
        k = data["kpis"]
        seats = data["seat_stats"]
        rows = [
            ["Window (Days)", days],
            ["Total Book Titles", k["total_titles"]],
            ["Total Copies", k["total_copies"]],
            ["Available Copies", k["available_copies"]],
            ["Issued Copies", k["issued_copies"]],
            ["Books Issued (Period)", k["period_borrows"]],
            ["Overdue Loans", k["overdue_count"]],
            ["Unpaid Fines (INR)", k["total_fines_outstanding"]],
            ["Total Users", k["total_users"]],
            ["Active Visitors (Period)", k["active_members_period"]],
            ["Inside Library Now", k["inside_now"]],
            ["Seat Occupancy (%)", seats["occupancy_rate_pct"]],
            ["Seat Bookings (Period)", seats["total_bookings_period"]],
            ["EasyPrint Revenue Period (INR)", k["period_print_revenue"]],
            ["EasyPrint Revenue All-Time (INR)", k["total_print_revenue"]],
        ]
        raw = build_table_csv(["Metric", "Value"], rows)
        return Response(
            content=raw,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="PVPSIT_Library_Analytics_{days}d.csv"'},
        )
    xlsx_bytes = build_analytics_workbook(data, days=days)
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="PVPSIT_Library_Analytics_{days}d.xlsx"'},
    )
