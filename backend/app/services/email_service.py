"""Automated and manual due-date reminder emails via Gmail SMTP + full DB audit log."""
from datetime import date, datetime, timezone
from email.message import EmailMessage
import smtplib
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import EmailLog, Loan, Notification
from app.services.settings_service import get_all_settings


def _get_smtp_credentials(db: Session) -> tuple[str, int, str, str, str]:
    settings = get_settings()
    db_cfg = get_all_settings(db)
    host = settings.SMTP_HOST
    port = settings.SMTP_PORT
    user = (db_cfg.get("smtp_user") or settings.SMTP_USER or "").strip()
    password = (db_cfg.get("smtp_password") or settings.SMTP_PASSWORD or "").strip()
    from_name = (db_cfg.get("smtp_from_name") or settings.SMTP_FROM_NAME or "PVPSIT Central Library").strip()
    return host, port, user, password, from_name


def send_email_logged(
    db: Session,
    *,
    user_id: int | None,
    loan_id: int | None,
    recipient_email: str,
    subject: str,
    body: str,
    email_type: str = "due_reminder",
    triggered_by: str = "admin_manual",
) -> EmailLog:
    """Attempt real SMTP delivery if configured; always record in email_log so demos never fail."""
    host, port, smtp_user, smtp_password, from_name = _get_smtp_credentials(db)
    status = "logged"
    error_msg: str | None = None

    if smtp_user and smtp_password:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = f"{from_name} <{smtp_user}>"
        msg["To"] = recipient_email
        msg.set_content(body)
        try:
            with smtplib.SMTP(host, port, timeout=12) as server:
                server.ehlo()
                server.starttls()
                server.login(smtp_user, smtp_password)
                server.send_message(msg)
            status = "sent"
        except Exception as exc:
            status = "failed"
            error_msg = str(exc)[:400]
    else:
        error_msg = "SMTP not configured — logged in-app for demo (configure Gmail App Password in Admin → Settings)"

    log = EmailLog(
        user_id=user_id,
        loan_id=loan_id,
        recipient_email=recipient_email,
        subject=subject,
        body=body,
        type=email_type,
        status=status,
        error=error_msg,
        triggered_by=triggered_by,
        sent_on=date.today(),
        sent_at=datetime.now(timezone.utc),
    )
    db.add(log)
    try:
        db.commit()
        db.refresh(log)
    except IntegrityError:
        db.rollback()
        existing = (
            db.query(EmailLog)
            .filter(
                EmailLog.loan_id == loan_id,
                EmailLog.type == email_type,
                EmailLog.sent_on == date.today(),
                EmailLog.triggered_by == "auto",
            )
            .first()
        )
        if existing:
            return existing
        raise
    return log


def send_due_reminder(db: Session, loan_id: int, triggered_by: str = "admin_manual") -> dict[str, Any]:
    """Single shared function called by BOTH the 3-day cron job and the Admin 'Send Due Reminder Now' button."""
    loan = db.get(Loan, loan_id)
    if not loan:
        raise ValueError("Loan not found")
    user = loan.user
    book = loan.copy.book
    today = date.today()
    days_left = (loan.due_date - today).days

    if days_left > 0:
        email_type = "due_reminder"
        subject = f"[PVPSIT Library] Reminder: '{book.title}' is due in {days_left} day(s)"
        status_line = f"Your borrowed book is due on {loan.due_date.isoformat()} ({days_left} day(s) remaining)."
    elif days_left == 0:
        email_type = "due_reminder"
        subject = f"[PVPSIT Library] Due Today: '{book.title}'"
        status_line = f"Your borrowed book is due TODAY ({loan.due_date.isoformat()})."
    else:
        overdue_days = abs(days_left)
        fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
        fine_amt = overdue_days * fine_rate
        email_type = "overdue"
        subject = f"[PVPSIT Library] Overdue Notice: '{book.title}' ({overdue_days}d overdue · ₹{fine_amt} fine)"
        status_line = (
            f"Your book was due on {loan.due_date.isoformat()} and is {overdue_days} day(s) overdue. "
            f"Accrued fine: ₹{fine_amt} (₹{fine_rate}/day)."
        )

    body = (
        f"Dear {user.name} ({user.roll_no}),\n\n"
        f"{status_line}\n\n"
        f"Book Title : {book.title}\n"
        f"Author     : {book.author}\n"
        f"Accession #: {loan.copy.accession_no}\n"
        f"Due Date   : {loan.due_date.isoformat()}\n\n"
        f"Please return or renew the book at PVPSIT Central Library to avoid additional late fines.\n\n"
        f"— PVPSIT Central Library"
    )

    log = send_email_logged(
        db,
        user_id=user.id,
        loan_id=loan.id,
        recipient_email=user.email,
        subject=subject,
        body=body,
        email_type=email_type,
        triggered_by=triggered_by,
    )

    db.add(
        Notification(
            user_id=user.id,
            title="Library Due Reminder Sent",
            body=status_line,
            link="/my-library",
        )
    )
    db.commit()

    return {
        "email_log_id": log.id,
        "recipient_email": log.recipient_email,
        "subject": log.subject,
        "status": log.status,
        "error": log.error,
        "triggered_by": log.triggered_by,
        "sent_at": log.sent_at.isoformat(),
    }


def run_daily_due_reminder_job(db: Session) -> dict[str, Any]:
    """Scheduled job: emails every active loan with due_date - today == 3 (plus overdue notices)."""
    today = date.today()
    active_loans = db.query(Loan).filter(Loan.returned_at.is_(None)).all()
    sent_count = 0
    checked = 0
    for loan in active_loans:
        days_left = (loan.due_date - today).days
        if days_left == 3 or days_left < 0:
            checked += 1
            res = send_due_reminder(db, loan.id, triggered_by="auto")
            if res["status"] in ("sent", "logged"):
                sent_count += 1
    return {"checked": checked, "processed": sent_count, "date": today.isoformat()}
