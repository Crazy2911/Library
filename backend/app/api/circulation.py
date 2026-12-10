from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.deps import get_current_user, require_admin
from app.models import Book, BookCopy, BookRequest, FinePayment, Loan, User
from app.schemas.schemas import (
    DirectIssueRequest,
    FineSettleRequest,
    RequestCreate,
    RequestDecision,
    ReturnByQRRequest,
)
from app.services.circulation_service import (
    approve_book_request,
    create_book_request,
    direct_issue_by_qr,
    get_loan_fine_payment_info,
    reject_book_request,
    renew_loan,
    return_loan,
    serialize_fine_payment,
    serialize_loan,
    serialize_request,
    settle_loan_fine,
    submit_fine_payment,
    verify_fine_payment,
)
from app.services.email_service import run_daily_due_reminder_job, send_due_reminder
from app.services.settings_service import get_all_settings

router = APIRouter(prefix="/api/circulation", tags=["circulation"])


# ---- Student / Faculty ----
@router.post("/requests")
def request_book(payload: RequestCreate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    try:
        req = create_book_request(db, user, payload.book_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    req = (
        db.query(BookRequest)
        .options(selectinload(BookRequest.book).selectinload(Book.copies), selectinload(BookRequest.user))
        .filter(BookRequest.id == req.id)
        .first()
    )
    return serialize_request(req)


@router.get("/my/requests")
def my_requests(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = (
        db.query(BookRequest)
        .options(selectinload(BookRequest.book).selectinload(Book.copies), selectinload(BookRequest.user))
        .filter(BookRequest.user_id == user.id)
        .order_by(BookRequest.requested_at.desc())
        .all()
    )
    return {"items": [serialize_request(r) for r in rows]}


@router.get("/department/requests")
def department_requests(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Faculty can view their department's book requests (read-only) per spec §3.2."""
    if user.role not in ("faculty", "admin"):
        raise HTTPException(status_code=403, detail="Faculty or Admin only")
    rows = (
        db.query(BookRequest)
        .join(User, BookRequest.user_id == User.id)
        .options(selectinload(BookRequest.book).selectinload(Book.copies), selectinload(BookRequest.user))
        .filter(User.department == user.department)
        .order_by(BookRequest.requested_at.desc())
        .limit(50)
        .all()
    )
    return {"department": user.department, "items": [serialize_request(r) for r in rows]}


@router.get("/my/loans")
def my_loans(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
    rows = (
        db.query(Loan)
        .options(selectinload(Loan.copy).selectinload(BookCopy.book), selectinload(Loan.user))
        .filter(Loan.user_id == user.id)
        .order_by(Loan.issued_at.desc())
        .all()
    )
    loan_ids = [l.id for l in rows]
    payments_by_loan: dict[int, dict] = {}
    if loan_ids:
        pays = (
            db.query(FinePayment)
            .options(selectinload(FinePayment.loan).selectinload(Loan.copy).selectinload(BookCopy.book), selectinload(FinePayment.user))
            .filter(FinePayment.loan_id.in_(loan_ids))
            .order_by(FinePayment.submitted_at.desc())
            .all()
        )
        for p in pays:
            if p.loan_id not in payments_by_loan:
                payments_by_loan[p.loan_id] = serialize_fine_payment(p)

    items = []
    for l in rows:
        item = serialize_loan(l, fine_per_day=fine_rate)
        item["latest_fine_payment"] = payments_by_loan.get(l.id)
        items.append(item)
    total_fine = sum(i["fine_outstanding"] for i in items)
    return {"items": items, "total_outstanding_fine": total_fine}


@router.get("/loans/{loan_id}/fine-qr")
def loan_fine_qr(loan_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    try:
        return get_loan_fine_payment_info(db, loan_id, user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/loans/{loan_id}/pay-fine")
def pay_loan_fine(
    loan_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    utr_ref = str(payload.get("utr_ref") or "").strip()
    try:
        pay = submit_fine_payment(db, loan_id, user, utr_ref)
    except ValueError as exc:
        msg = str(exc)
        code = 409 if "duplicate utr" in msg.lower() else 400
        raise HTTPException(status_code=code, detail=msg)
    return serialize_fine_payment(pay)


@router.get("/admin/fine-payments")
def admin_fine_payments(
    status: str = Query(default="all"),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    q = db.query(FinePayment).options(
        selectinload(FinePayment.loan).selectinload(Loan.copy).selectinload(BookCopy.book),
        selectinload(FinePayment.user),
    )
    if status != "all":
        q = q.filter(FinePayment.status == status)
    rows = q.order_by(FinePayment.submitted_at.desc()).limit(100).all()
    return {"items": [serialize_fine_payment(p) for p in rows]}


@router.post("/admin/fine-payments/{payment_id}/verify")
def admin_verify_fine_payment(
    payment_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    approve = bool(payload.get("approve", True))
    note = payload.get("note")
    try:
        pay = verify_fine_payment(db, payment_id, admin, approve=approve, note=note)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return serialize_fine_payment(pay)


@router.post("/loans/{loan_id}/renew")
def renew(loan_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    try:
        loan = renew_loan(db, loan_id, user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
    return serialize_loan(loan, fine_per_day=fine_rate)


# ---- Admin ----
@router.get("/admin/requests")
def admin_requests(
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    q = db.query(BookRequest).options(
        selectinload(BookRequest.book).selectinload(Book.copies), selectinload(BookRequest.user)
    )
    if status and status != "all":
        q = q.filter(BookRequest.status == status)
    rows = q.order_by(BookRequest.requested_at.desc()).all()
    return {"items": [serialize_request(r) for r in rows]}


@router.post("/admin/requests/{request_id}/approve")
def admin_approve(request_id: int, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    try:
        loan = approve_book_request(db, request_id, admin)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
    return serialize_loan(loan, fine_per_day=fine_rate)


@router.post("/admin/requests/{request_id}/reject")
def admin_reject(
    request_id: int,
    payload: RequestDecision,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    try:
        req = reject_book_request(db, request_id, admin, reason=payload.reason)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    req = (
        db.query(BookRequest)
        .options(selectinload(BookRequest.book).selectinload(Book.copies), selectinload(BookRequest.user))
        .filter(BookRequest.id == req.id)
        .first()
    )
    return serialize_request(req)


@router.get("/admin/loans")
def admin_loans(
    q: str = Query(default=""),
    status: str = Query(default="active"),  # active | overdue | returned | all
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
    rows = (
        db.query(Loan)
        .options(selectinload(Loan.copy).selectinload(BookCopy.book), selectinload(Loan.user))
        .order_by(Loan.issued_at.desc())
        .all()
    )
    items = [serialize_loan(l, fine_per_day=fine_rate) for l in rows]
    if status == "active":
        items = [i for i in items if i["status"] in ("issued", "overdue")]
    elif status == "overdue":
        items = [i for i in items if i["status"] == "overdue"]
    elif status == "returned":
        items = [i for i in items if i["status"] == "returned"]

    if q.strip():
        needle = q.strip().lower()
        items = [
            i
            for i in items
            if needle in i["user_name"].lower()
            or needle in i["user_roll_no"].lower()
            or needle in i["book_title"].lower()
            or needle in i["accession_no"].lower()
        ]
    return {"items": items}


@router.post("/admin/direct-issue")
def admin_direct_issue(
    payload: DirectIssueRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    try:
        loan = direct_issue_by_qr(db, payload.accession_no, payload.user_identifier, admin)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
    return serialize_loan(loan, fine_per_day=fine_rate)


@router.post("/admin/loans/{loan_id}/return")
def admin_return_by_id(loan_id: int, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    try:
        loan = return_loan(db, loan_id=loan_id, accession_no=None, actor=admin)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
    return serialize_loan(loan, fine_per_day=fine_rate)


@router.post("/admin/return-qr")
def admin_return_qr(payload: ReturnByQRRequest, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    try:
        loan = return_loan(db, loan_id=None, accession_no=payload.accession_no, actor=admin)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
    return serialize_loan(loan, fine_per_day=fine_rate)


@router.post("/admin/loans/{loan_id}/settle-fine")
def admin_settle_fine(
    loan_id: int,
    payload: FineSettleRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    try:
        loan = settle_loan_fine(db, loan_id, admin, amount=payload.amount, waive=payload.waive)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
    return serialize_loan(loan, fine_per_day=fine_rate)


@router.post("/admin/loans/{loan_id}/send-reminder")
def admin_send_reminder(loan_id: int, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    try:
        return send_due_reminder(db, loan_id, triggered_by="admin_manual")
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/admin/run-reminder-job")
def admin_run_job(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return run_daily_due_reminder_job(db)
