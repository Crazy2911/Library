"""Razorpay Instant Auto-Verification API Router (Library Fines + EasyPrint + Official Webhook)."""
import json
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models import Loan, PrintJob, User
from app.services.circulation_service import compute_loan_metrics
from app.services.razorpay_service import (
    complete_razorpay_fine_payment,
    complete_razorpay_print_payment,
    create_razorpay_order,
    get_razorpay_credentials,
    verify_checkout_signature,
    verify_webhook_signature,
)
from app.services.settings_service import get_all_settings

router = APIRouter(prefix="/api/payments", tags=["payments"])


@router.get("/razorpay/status")
def razorpay_status(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    creds = get_razorpay_credentials(db)
    return {
        "enabled": creds["enabled"],
        "mode": creds["mode"],
        "key_id": creds["key_id"] if creds["enabled"] else "",
    }


@router.post("/razorpay/fine-order/{loan_id}")
def create_fine_order(
    loan_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    loan = db.get(Loan, loan_id)
    if not loan or (loan.user_id != user.id and user.role != "admin"):
        raise HTTPException(status_code=404, detail="Loan not found")

    fine_rate = int(get_all_settings(db).get("fine_per_day", 1))
    metrics = compute_loan_metrics(loan, fine_per_day=fine_rate)
    outstanding = int(metrics["fine_outstanding"])
    if outstanding <= 0:
        raise HTTPException(status_code=400, detail="No unpaid fine remaining on this loan")

    try:
        order = create_razorpay_order(
            db,
            amount_inr=outstanding,
            receipt=f"fine_loan_{loan.id}",
            notes={
                "type": "fine",
                "loan_id": str(loan.id),
                "user_id": str(loan.user_id),
                "roll_no": user.roll_no,
            },
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        **order,
        "loan_id": loan.id,
        "book_title": loan.copy.book.title,
        "description": f"PVPSIT Library Fine — {loan.copy.book.title[:60]}",
        "prefill": {
            "name": user.name,
            "email": user.email,
            "contact": user.phone or "9999999999",
        },
    }


@router.post("/razorpay/fine-verify/{loan_id}")
def verify_fine_checkout(
    loan_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    order_id = str(payload.get("razorpay_order_id") or "").strip()
    payment_id = str(payload.get("razorpay_payment_id") or "").strip()
    signature = str(payload.get("razorpay_signature") or "").strip()

    creds = get_razorpay_credentials(db)
    if not creds["enabled"]:
        raise HTTPException(status_code=400, detail="Razorpay is not configured")
    if not verify_checkout_signature(order_id, payment_id, signature, creds["key_secret"]):
        raise HTTPException(status_code=400, detail="Invalid Razorpay cryptographic signature — payment verification rejected")

    try:
        return complete_razorpay_fine_payment(db, loan_id, payment_id, order_id, actor=user)
    except ValueError as exc:
        msg = str(exc)
        raise HTTPException(status_code=409 if "duplicate" in msg.lower() else 400, detail=msg)


@router.post("/razorpay/print-order/{job_id}")
def create_print_order(
    job_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    job = db.get(PrintJob, job_id)
    if not job or (job.user_id != user.id and user.role != "admin"):
        raise HTTPException(status_code=404, detail="Print job not found")
    if job.status != "draft":
        raise HTTPException(status_code=400, detail=f"Print job is already {job.status}")

    try:
        order = create_razorpay_order(
            db,
            amount_inr=int(job.cost),
            receipt=f"print_job_{job.id}",
            notes={
                "type": "print",
                "job_id": str(job.id),
                "user_id": str(job.user_id),
                "roll_no": user.roll_no,
            },
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        **order,
        "job_id": job.id,
        "description": f"PVPSIT EasyPrint — {job.file_name[:60]}",
        "prefill": {
            "name": user.name,
            "email": user.email,
            "contact": user.phone or "9999999999",
        },
    }


@router.post("/razorpay/print-verify/{job_id}")
def verify_print_checkout(
    job_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    order_id = str(payload.get("razorpay_order_id") or "").strip()
    payment_id = str(payload.get("razorpay_payment_id") or "").strip()
    signature = str(payload.get("razorpay_signature") or "").strip()

    creds = get_razorpay_credentials(db)
    if not creds["enabled"]:
        raise HTTPException(status_code=400, detail="Razorpay is not configured")
    if not verify_checkout_signature(order_id, payment_id, signature, creds["key_secret"]):
        raise HTTPException(status_code=400, detail="Invalid Razorpay cryptographic signature — payment verification rejected")

    try:
        return complete_razorpay_print_payment(db, job_id, payment_id, order_id, actor=user)
    except ValueError as exc:
        msg = str(exc)
        raise HTTPException(status_code=409 if "duplicate" in msg.lower() else 400, detail=msg)


@router.post("/razorpay/webhook")
async def razorpay_webhook(request: Request, db: Session = Depends(get_db)):
    """Official server-to-server Razorpay Webhook (payment.captured / order.paid).

    Auto-clears fines or print jobs even if the student closes the tab right after paying!
    """
    raw_body = await request.body()
    sig = request.headers.get("x-razorpay-signature", "")
    creds = get_razorpay_credentials(db)
    wh_secret = creds["webhook_secret"] or creds["key_secret"]
    if not wh_secret or not verify_webhook_signature(raw_body, sig, wh_secret):
        raise HTTPException(status_code=400, detail="Invalid Razorpay webhook signature")

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Malformed webhook JSON")

    event_name = event.get("event", "")
    if event_name not in ("payment.captured", "order.paid"):
        return {"ok": True, "ignored": event_name}

    pay_entity = ((event.get("payload") or {}).get("payment") or {}).get("entity") or {}
    notes = pay_entity.get("notes") or {}
    payment_id = str(pay_entity.get("id") or "")
    order_id = str(pay_entity.get("order_id") or "")
    amount_inr = int(round(int(pay_entity.get("amount") or 0) / 100))
    pay_type = str(notes.get("type") or "").lower()

    if pay_type == "fine" and notes.get("loan_id"):
        try:
            res = complete_razorpay_fine_payment(
                db,
                loan_id=int(notes["loan_id"]),
                payment_id=payment_id,
                order_id=order_id,
                paid_amount_inr=amount_inr or None,
            )
            return {"ok": True, "handled": "fine", **res}
        except ValueError as exc:
            return {"ok": False, "detail": str(exc)}

    if pay_type == "print" and notes.get("job_id"):
        try:
            res = complete_razorpay_print_payment(
                db,
                job_id=int(notes["job_id"]),
                payment_id=payment_id,
                order_id=order_id,
            )
            return {"ok": True, "handled": "print", **res}
        except ValueError as exc:
            return {"ok": False, "detail": str(exc)}

    return {"ok": True, "ignored": "unmapped_notes"}
