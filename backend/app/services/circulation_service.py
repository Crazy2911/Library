from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.database import atomic_write_lock, is_postgres
from app.models import AuditLog, Book, BookCopy, BookRequest, Loan, Notification, User
from app.services.settings_service import get_all_settings


def compute_loan_metrics(loan: Loan, fine_per_day: int = 1, ref_date: date | None = None) -> dict[str, Any]:
    today = ref_date or date.today()
    effective_end = loan.returned_at.date() if loan.returned_at else today
    days_overdue = max(0, (effective_end - loan.due_date).days)
    fine_total = days_overdue * fine_per_day
    fine_outstanding = max(0, fine_total - loan.fine_paid - loan.fine_waived)

    if loan.returned_at is not None:
        status = "returned"
    elif days_overdue > 0:
        status = "overdue"
    else:
        status = "issued"

    return {
        "status": status,
        "days_overdue": days_overdue,
        "fine_total": fine_total,
        "fine_outstanding": fine_outstanding,
    }


def serialize_loan(loan: Loan, fine_per_day: int = 1) -> dict[str, Any]:
    m = compute_loan_metrics(loan, fine_per_day=fine_per_day)
    copy = loan.copy
    book = copy.book
    user = loan.user
    return {
        "id": loan.id,
        "copy_id": copy.id,
        "accession_no": copy.accession_no,
        "book_id": book.id,
        "book_title": book.title,
        "book_author": book.author,
        "book_cover_url": book.cover_url,
        "rack_no": book.rack_no,
        "column_no": book.column_no,
        "user_id": user.id,
        "user_name": user.name,
        "user_roll_no": user.roll_no,
        "user_email": user.email,
        "user_department": user.department,
        "issued_at": loan.issued_at,
        "due_date": loan.due_date,
        "returned_at": loan.returned_at,
        "renewed_count": loan.renewed_count,
        "status": m["status"],
        "days_overdue": m["days_overdue"],
        "fine_total": m["fine_total"],
        "fine_paid": loan.fine_paid,
        "fine_waived": loan.fine_waived,
        "fine_outstanding": m["fine_outstanding"],
    }


def serialize_request(req: BookRequest) -> dict[str, Any]:
    book = req.book
    user = req.user
    avail = sum(1 for c in book.copies if c.status == "available")
    return {
        "id": req.id,
        "book_id": book.id,
        "book_title": book.title,
        "book_author": book.author,
        "rack_no": book.rack_no,
        "column_no": book.column_no,
        "available_copies": avail,
        "user_id": user.id,
        "user_name": user.name,
        "user_roll_no": user.roll_no,
        "user_department": user.department,
        "user_role": user.role,
        "status": req.status,
        "requested_at": req.requested_at,
        "decided_at": req.decided_at,
        "reason": req.reason,
    }


def get_user_active_loan_count(db: Session, user_id: int) -> int:
    return db.query(Loan).filter(Loan.user_id == user_id, Loan.returned_at.is_(None)).count()


def get_user_outstanding_fine(db: Session, user_id: int) -> int:
    fine_per_day = int(get_all_settings(db).get("fine_per_day", 1))
    loans = db.query(Loan).filter(Loan.user_id == user_id).all()
    return sum(compute_loan_metrics(l, fine_per_day=fine_per_day)["fine_outstanding"] for l in loans)


def create_book_request(db: Session, user: User, book_id: int) -> BookRequest:
    cfg = get_all_settings(db)
    book = db.scalars(select(Book).options(selectinload(Book.copies)).where(Book.id == book_id)).first()
    if not book:
        raise ValueError("Book not found")

    avail = sum(1 for c in book.copies if c.status == "available")
    if avail <= 0:
        raise ValueError("No copies currently available for this title")

    borrow_limits = cfg.get("borrow_limit", {"student": 3, "faculty": 5, "admin": 10})
    limit = int(borrow_limits.get(user.role, 3))
    active_loans = get_user_active_loan_count(db, user.id)
    pending_reqs = (
        db.query(BookRequest)
        .filter(BookRequest.user_id == user.id, BookRequest.status == "pending")
        .count()
    )
    if active_loans + pending_reqs >= limit:
        raise ValueError(f"Borrowing limit reached ({limit} books max for {user.role})")

    # Prevent requesting a book already currently borrowed by the same user
    already_borrowed = (
        db.query(Loan)
        .join(BookCopy, Loan.copy_id == BookCopy.id)
        .filter(Loan.user_id == user.id, Loan.returned_at.is_(None), BookCopy.book_id == book_id)
        .first()
    )
    if already_borrowed:
        raise ValueError("You already have an active loan for this book")

    req = BookRequest(book_id=book_id, user_id=user.id, status="pending")
    db.add(req)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ValueError("You already have a pending request for this book")
    db.refresh(req)
    return req


def approve_book_request(db: Session, request_id: int, admin: User) -> Loan:
    cfg = get_all_settings(db)
    loan_days_map = cfg.get("loan_days", {"student": 30, "faculty": 45, "admin": 45})
    borrow_limits = cfg.get("borrow_limit", {"student": 3, "faculty": 5, "admin": 10})

    with atomic_write_lock(db):
        req = db.get(BookRequest, request_id)
        if not req:
            raise ValueError("Request not found")
        if req.status != "pending":
            raise ValueError(f"Request is already {req.status}")

        borrower = db.get(User, req.user_id)
        if not borrower:
            raise ValueError("Borrower not found")

        limit = int(borrow_limits.get(borrower.role, 3))
        if get_user_active_loan_count(db, borrower.id) >= limit:
            raise ValueError(f"User has already reached their borrow limit ({limit})")

        copy_stmt = select(BookCopy).where(BookCopy.book_id == req.book_id, BookCopy.status == "available")
        if is_postgres(db):
            copy_stmt = copy_stmt.with_for_update(skip_locked=True)
        copy = db.scalars(copy_stmt).first()
        if not copy:
            raise ValueError("No available copies remaining to issue")

        now = datetime.now(timezone.utc)
        days = int(loan_days_map.get(borrower.role, 30))
        due = date.today() + timedelta(days=days)

        copy.status = "issued"
        req.status = "approved"
        req.decided_at = now
        req.decided_by = admin.id

        loan = Loan(
            copy_id=copy.id,
            user_id=borrower.id,
            request_id=req.id,
            issued_at=now,
            due_date=due,
            issued_by=admin.id,
        )
        db.add(loan)
        db.add(
            Notification(
                user_id=borrower.id,
                title="Book Request Approved",
                body=f"Your request for '{req.book.title}' was approved! Copy {copy.accession_no} issued (due {due.isoformat()}).",
                link="/my-library",
            )
        )
        db.add(
            AuditLog(
                actor_id=admin.id,
                action="approve_request",
                entity="loan",
                entity_id=str(req.id),
                data={"accession_no": copy.accession_no, "borrower_id": borrower.id},
            )
        )
        db.commit()
        db.refresh(loan)
        return loan


def reject_book_request(db: Session, request_id: int, admin: User, reason: str | None = None) -> BookRequest:
    req = db.get(BookRequest, request_id)
    if not req:
        raise ValueError("Request not found")
    if req.status != "pending":
        raise ValueError(f"Request is already {req.status}")

    req.status = "rejected"
    req.decided_at = datetime.now(timezone.utc)
    req.decided_by = admin.id
    req.reason = reason

    db.add(
        Notification(
            user_id=req.user_id,
            title="Book Request Declined",
            body=f"Your request for '{req.book.title}' was declined." + (f" Reason: {reason}" if reason else ""),
            link="/my-library",
        )
    )
    db.commit()
    db.refresh(req)
    return req


def direct_issue_by_qr(db: Session, accession_no: str, user_identifier: str, admin: User) -> Loan:
    clean_acc = accession_no.replace("COPY:", "").strip()
    cfg = get_all_settings(db)
    loan_days_map = cfg.get("loan_days", {"student": 30, "faculty": 45, "admin": 45})
    borrow_limits = cfg.get("borrow_limit", {"student": 3, "faculty": 5, "admin": 10})

    with atomic_write_lock(db):
        copy = db.query(BookCopy).filter(BookCopy.accession_no == clean_acc).first()
        if not copy:
            raise ValueError(f"Copy '{clean_acc}' not found")
        if copy.status != "available":
            raise ValueError(f"Copy '{clean_acc}' is currently {copy.status}")

        ident = user_identifier.strip().lower()
        borrower = (
            db.query(User)
            .filter((User.roll_no.ilike(ident)) | (User.email.ilike(ident)))
            .first()
        )
        if not borrower:
            raise ValueError(f"No member found for '{user_identifier}'")

        limit = int(borrow_limits.get(borrower.role, 3))
        if get_user_active_loan_count(db, borrower.id) >= limit:
            raise ValueError(f"{borrower.name} has reached their borrow limit ({limit})")

        now = datetime.now(timezone.utc)
        days = int(loan_days_map.get(borrower.role, 30))
        due = date.today() + timedelta(days=days)

        copy.status = "issued"
        loan = Loan(
            copy_id=copy.id,
            user_id=borrower.id,
            issued_at=now,
            due_date=due,
            issued_by=admin.id,
        )
        db.add(loan)
        db.add(
            Notification(
                user_id=borrower.id,
                title="Book Issued via QR",
                body=f"'{copy.book.title}' ({copy.accession_no}) was issued to you. Due {due.isoformat()}.",
                link="/my-library",
            )
        )
        db.commit()
        db.refresh(loan)
        return loan


def return_loan(db: Session, loan_id: int | None, accession_no: str | None, actor: User) -> Loan:
    with atomic_write_lock(db):
        if loan_id is not None:
            loan = db.get(Loan, loan_id)
        elif accession_no:
            clean_acc = accession_no.replace("COPY:", "").strip()
            copy = db.query(BookCopy).filter(BookCopy.accession_no == clean_acc).first()
            if not copy:
                raise ValueError(f"Book copy '{clean_acc}' not found")
            loan = db.query(Loan).filter(Loan.copy_id == copy.id, Loan.returned_at.is_(None)).first()
        else:
            raise ValueError("Provide loan_id or accession_no")

        if not loan:
            raise ValueError("No active loan found for this book copy")
        if loan.returned_at is not None:
            raise ValueError("Loan is already returned")

        loan.returned_at = datetime.now(timezone.utc)
        loan.returned_by = actor.id
        loan.copy.status = "available"

        db.add(
            Notification(
                user_id=loan.user_id,
                title="Book Returned",
                body=f"'{loan.copy.book.title}' ({loan.copy.accession_no}) has been marked returned.",
                link="/my-library",
            )
        )
        db.commit()
        db.refresh(loan)
        return loan


def renew_loan(db: Session, loan_id: int, user: User) -> Loan:
    loan = db.get(Loan, loan_id)
    if not loan or loan.user_id != user.id:
        raise ValueError("Loan not found")
    if loan.returned_at is not None:
        raise ValueError("Cannot renew a returned book")
    if loan.renewed_count >= 1:
        raise ValueError("This loan has already been renewed once")

    # Block renewal if another student has a pending request for this title
    waiting = (
        db.query(BookRequest)
        .filter(BookRequest.book_id == loan.copy.book_id, BookRequest.status == "pending")
        .count()
    )
    if waiting > 0:
        raise ValueError("Cannot renew — another member is waiting for this book")

    loan.due_date = max(loan.due_date, date.today()) + timedelta(days=15)
    loan.renewed_count += 1
    db.commit()
    db.refresh(loan)
    return loan


def settle_loan_fine(db: Session, loan_id: int, admin: User, amount: int | None = None, waive: bool = False) -> Loan:
    fine_per_day = int(get_all_settings(db).get("fine_per_day", 1))
    loan = db.get(Loan, loan_id)
    if not loan:
        raise ValueError("Loan not found")
    metrics = compute_loan_metrics(loan, fine_per_day=fine_per_day)
    outstanding = metrics["fine_outstanding"]
    if outstanding <= 0:
        raise ValueError("No outstanding fine on this loan")

    settle_amt = outstanding if amount is None else min(max(1, amount), outstanding)
    if waive:
        loan.fine_waived += settle_amt
    else:
        loan.fine_paid += settle_amt

    db.add(
        AuditLog(
            actor_id=admin.id,
            action="waive_fine" if waive else "settle_fine",
            entity="loan",
            entity_id=str(loan.id),
            data={"amount": settle_amt},
        )
    )
    db.commit()
    db.refresh(loan)
    return loan
