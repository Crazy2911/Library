"""Razorpay Instant Payment & Cryptographic Auto-Verification Service.

Supports both Razorpay Test Mode (rzp_test_... — zero KYC, instant demo) and
Razorpay Live Mode (rzp_live_... — real UPI / Cards / NetBanking) seamlessly:
- Creates official Razorpay Orders via POST https://api.razorpay.com/v1/orders
- Verifies Checkout callbacks via HMAC-SHA256(key_secret, f"{order_id}|{payment_id}")
- Verifies server-to-server Webhooks via HMAC-SHA256(webhook_secret, raw_body)
- Idempotently & atomically clears overdue library fines and marks EasyPrint jobs paid
"""
import hashlib
import hmac
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import atomic_write_lock
from app.models import AuditLog, FinePayment, Loan, Notification, PrintJob, User
from app.services.circulation_service import compute_loan_metrics, serialize_fine_payment
from app.services.settings_service import get_all_settings

RAZORPAY_ORDERS_URL = "https://api.razorpay.com/v1/orders"


def get_razorpay_credentials(db: Session) -> dict[str, Any]:
    cfg = get_all_settings(db)
    env = get_settings()
    key_id = (cfg.get("razorpay_key_id") or env.RAZORPAY_KEY_ID or "").strip()
    key_secret = (cfg.get("razorpay_key_secret") or env.RAZORPAY_KEY_SECRET or "").strip()
    webhook_secret = (cfg.get("razorpay_webhook_secret") or env.RAZORPAY_WEBHOOK_SECRET or "").strip()
    mode = (
        "test"
        if key_id.startswith("rzp_test_")
        else ("live" if key_id.startswith("rzp_live_") else "unconfigured")
    )
    return {
        "enabled": bool(key_id and key_secret),
        "mode": mode,
        "key_id": key_id,
        "key_secret": key_secret,
        "webhook_secret": webhook_secret,
    }


def create_razorpay_order(
    db: Session,
    amount_inr: int,
    receipt: str,
    notes: dict[str, str],
) -> dict[str, Any]:
    creds = get_razorpay_credentials(db)
    if not creds["enabled"]:
        raise ValueError(
            "Razorpay is not configured yet. Ask the Library Admin to add Razorpay Key ID & Key Secret in Admin → Settings."
        )
    if amount_inr <= 0:
        raise ValueError("Payment amount must be greater than ₹0")

    payload = {
        "amount": int(amount_inr) * 100,  # Razorpay expects paise
        "currency": "INR",
        "receipt": receipt[:40],
        "notes": notes,
    }
    try:
        with httpx.Client(timeout=12.0) as client:
            resp = client.post(
                RAZORPAY_ORDERS_URL,
                json=payload,
                auth=(creds["key_id"], creds["key_secret"]),
            )
    except Exception as exc:
        raise ValueError(f"Could not reach Razorpay API: {exc}")

    if resp.status_code >= 400:
        detail = f"Razorpay rejected order ({resp.status_code})"
        try:
            err = resp.json().get("error") or {}
            if err.get("description"):
                detail = f"Razorpay error: {err['description']}"
        except Exception:
            pass
        raise ValueError(detail)

    data = resp.json()
    return {
        "order_id": data["id"],
        "amount_paise": data["amount"],
        "amount_inr": int(amount_inr),
        "currency": data.get("currency", "INR"),
        "key_id": creds["key_id"],
        "mode": creds["mode"],
    }


def verify_checkout_signature(order_id: str, payment_id: str, signature: str, key_secret: str) -> bool:
    if not order_id or not payment_id or not signature or not key_secret:
        return False
    msg = f"{order_id}|{payment_id}".encode("utf-8")
    expected = hmac.new(key_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


def verify_webhook_signature(raw_body: bytes, signature: str, webhook_secret: str) -> bool:
    if not raw_body or not signature or not webhook_secret:
        return False
    expected = hmac.new(webhook_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


def complete_razorpay_fine_payment(
    db: Session,
    loan_id: int,
    payment_id: str,
    order_id: str,
    actor: User | None = None,
    paid_amount_inr: int | None = None,
) -> dict[str, Any]:
    """Idempotently auto-verify & clear a student's overdue fine once Razorpay confirms capture."""
    pay_ref = (payment_id or "").strip().upper()
    if not pay_ref:
        raise ValueError("Missing Razorpay payment ID")

    with atomic_write_lock(db):
        loan = db.get(Loan, loan_id)
        if not loan:
            raise ValueError("Loan not found")
        if actor and actor.role != "admin" and loan.user_id != actor.id:
            raise ValueError("Loan does not belong to this account")

        # Idempotency guard: if webhook & frontend callback both fire for the same payment_id, return cleanly!
        existing_same = db.query(FinePayment).filter(FinePayment.utr_ref.ilike(pay_ref)).first()
        if existing_same:
            if existing_same.loan_id == loan.id and existing_same.status == "verified":
                return {
                    "already_verified": True,
                    "payment": serialize_fine_payment(existing_same),
                    "fine_outstanding": 0,
                }
            raise ValueError(f"Duplicate payment reference: '{pay_ref}' is already recorded on another loan.")

        fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
        metrics = compute_loan_metrics(loan, fine_per_day=fine_rate)
        outstanding = int(metrics["fine_outstanding"])
        if outstanding <= 0:
            return {"already_verified": True, "payment": None, "fine_outstanding": 0}

        credited = outstanding if paid_amount_inr is None else min(outstanding, max(1, int(paid_amount_inr)))
        now = datetime.now(timezone.utc)

        # Cancel any stale manual pending UTR rows on this loan since Razorpay settled it instantaneously
        stale_pending = (
            db.query(FinePayment)
            .filter(FinePayment.loan_id == loan.id, FinePayment.status == "pending")
            .all()
        )
        for st in stale_pending:
            st.status = "rejected"
            st.note = f"Superseded by instant Razorpay payment {pay_ref}"
            st.verified_at = now

        fp = FinePayment(
            loan_id=loan.id,
            user_id=loan.user_id,
            amount=credited,
            utr_ref=pay_ref,
            status="verified",
            note=f"Auto-verified via Razorpay ({order_id})",
            submitted_at=now,
            verified_at=now,
        )
        db.add(fp)
        loan.fine_paid = int(loan.fine_paid or 0) + credited

        db.add(
            Notification(
                user_id=loan.user_id,
                title="Fine Auto-Verified via Razorpay!",
                body=f"Your ₹{credited} overdue fine for '{loan.copy.book.title}' was auto-verified instantaneously (Ref: {pay_ref}). Balance is now ₹0!",
                link="/my-library",
            )
        )
        db.add(
            AuditLog(
                actor_id=actor.id if actor else loan.user_id,
                action="razorpay_auto_verify_fine",
                entity="loan",
                entity_id=str(loan.id),
                data={"order_id": order_id, "payment_id": pay_ref, "amount": credited},
            )
        )
        db.commit()
        db.refresh(fp)
        db.refresh(loan)
        new_metrics = compute_loan_metrics(loan, fine_per_day=fine_rate)
        return {
            "already_verified": False,
            "payment": serialize_fine_payment(fp),
            "fine_outstanding": new_metrics["fine_outstanding"],
        }


def complete_razorpay_print_payment(
    db: Session,
    job_id: int,
    payment_id: str,
    order_id: str,
    actor: User | None = None,
) -> dict[str, Any]:
    """Idempotently auto-verify an EasyPrint job once Razorpay confirms capture."""
    pay_ref = (payment_id or "").strip().upper()
    if not pay_ref:
        raise ValueError("Missing Razorpay payment ID")

    with atomic_write_lock(db):
        job = db.get(PrintJob, job_id)
        if not job:
            raise ValueError("Print job not found")
        if actor and actor.role != "admin" and job.user_id != actor.id:
            raise ValueError("Print job does not belong to this account")

        if job.status in ("paid", "printed") and (job.payment_ref or "").upper() == pay_ref:
            return {"already_verified": True, "job_id": job.id, "status": job.status, "payment_ref": job.payment_ref}

        dup_job = (
            db.query(PrintJob)
            .filter(PrintJob.payment_ref.ilike(pay_ref), PrintJob.id != job.id)
            .first()
        )
        if dup_job:
            raise ValueError(f"Duplicate payment reference '{pay_ref}'")

        job.status = "paid"
        job.payment_ref = pay_ref
        db.add(
            Notification(
                user_id=job.user_id,
                title="EasyPrint Payment Auto-Verified!",
                body=f"Your ₹{job.cost} print job '{job.file_name}' was verified instantly via Razorpay ({pay_ref}) and queued for printing.",
                link="/easyprint",
            )
        )
        db.add(
            AuditLog(
                actor_id=actor.id if actor else job.user_id,
                action="razorpay_auto_verify_print",
                entity="print_job",
                entity_id=str(job.id),
                data={"order_id": order_id, "payment_id": pay_ref, "amount": job.cost},
            )
        )
        db.commit()
        db.refresh(job)
        return {"already_verified": False, "job_id": job.id, "status": job.status, "payment_ref": job.payment_ref}
