from pathlib import Path
from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.deps import get_current_user, require_admin
from app.models import Notification, PrintJob, User
from app.schemas.schemas import PrintOptionsUpdate, PrintPaymentSubmit
from app.services.print_service import (
    create_print_job_from_upload,
    get_or_build_print_pdf_bytes,
    serialize_print_job,
    tesseract_available,
    update_print_job_options,
)
from app.services.settings_service import get_all_settings
from app.services.storage_service import ensure_local_file

router = APIRouter(prefix="/api/print", tags=["easyprint"])


@router.get("/config")
def print_config(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    cfg = get_all_settings(db)
    return {
        "price_bw": int(cfg.get("print_price_bw", 2)),
        "price_color": int(cfg.get("print_price_color", 10)),
        "upi_vpa": cfg.get("upi_vpa", ""),
        "upi_payee_name": cfg.get("upi_payee_name", "PVPSIT Central Library"),
        "upi_qr_image_url": cfg.get("upi_qr_image_url", ""),
        "ocr_available": tesseract_available(),
    }


@router.post("/jobs")
async def upload_print_job(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    content = await file.read()
    if len(content) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 25 MB limit")
    try:
        job = create_print_job_from_upload(db, user, file.filename or "document.png", content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return serialize_print_job(db, job)


@router.put("/jobs/{job_id}/options")
def update_options(
    job_id: int,
    payload: PrintOptionsUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    job = db.get(PrintJob, job_id)
    if not job or (job.user_id != user.id and user.role != "admin"):
        raise HTTPException(status_code=404, detail="Print job not found")
    job = update_print_job_options(db, job, payload.model_dump())
    return serialize_print_job(db, job)


@router.post("/jobs/{job_id}/submit-payment")
def submit_payment(
    job_id: int,
    payload: PrintPaymentSubmit,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    from app.services.circulation_service import check_duplicate_utr

    job = db.get(PrintJob, job_id)
    if not job or (job.user_id != user.id and user.role != "admin"):
        raise HTTPException(status_code=404, detail="Print job not found")
    ref_clean = (payload.payment_ref or "").strip().upper()
    if len(ref_clean) < 4:
        raise HTTPException(status_code=400, detail="Enter a valid UPI UTR reference (at least 4 characters)")
    if (job.payment_ref or "").strip().upper() != ref_clean and check_duplicate_utr(db, ref_clean):
        raise HTTPException(
            status_code=409,
            detail=f"Duplicate UTR error: '{ref_clean}' has already been used for another payment!",
        )
    job.payment_ref = ref_clean
    job.status = "paid" if user.role == "admin" else "awaiting_payment"
    db.commit()
    db.refresh(job)
    return serialize_print_job(db, job)


@router.get("/my-jobs")
def my_jobs(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = (
        db.query(PrintJob)
        .options(selectinload(PrintJob.user))
        .filter(PrintJob.user_id == user.id)
        .order_by(PrintJob.created_at.desc())
        .limit(30)
        .all()
    )
    return {"items": [serialize_print_job(db, j) for j in rows]}


@router.get("/jobs/{job_id}/preview")
def job_preview(job_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    job = db.get(PrintJob, job_id)
    if not job or (job.user_id != user.id and user.role != "admin"):
        raise HTTPException(status_code=404, detail="Print job not found")
    path = ensure_local_file(db, job.processed_path or job.original_path)
    if not path or not path.exists():
        raise HTTPException(status_code=404, detail="Preview image missing")
    return FileResponse(str(path))


@router.get("/jobs/{job_id}/download")
def job_download(job_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    job = db.get(PrintJob, job_id)
    if not job or (job.user_id != user.id and user.role != "admin"):
        raise HTTPException(status_code=404, detail="Print job not found")
    pdf_bytes = get_or_build_print_pdf_bytes(db, job)
    safe_stem = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in Path(job.file_name).stem) or "document"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="EasyPrint_{job.id}_{safe_stem}.pdf"',
            "Cache-Control": "no-store",
        },
    )


# ---- Admin ----
@router.get("/admin/jobs")
def admin_jobs(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    rows = (
        db.query(PrintJob)
        .options(selectinload(PrintJob.user))
        .order_by(PrintJob.created_at.desc())
        .limit(100)
        .all()
    )
    items = [serialize_print_job(db, j) for j in rows]
    total_rev = sum(j.cost for j in rows if j.status in ("paid", "printed"))
    return {"items": items, "total_revenue": total_rev}


@router.post("/admin/jobs/{job_id}/status")
def admin_set_job_status(
    job_id: int,
    status: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    if status not in ("draft", "awaiting_payment", "paid", "printed"):
        raise HTTPException(status_code=400, detail="Invalid status")
    job = db.get(PrintJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    job.status = status
    if status == "printed":
        db.add(
            Notification(
                user_id=job.user_id,
                title="EasyPrint Ready for Pickup",
                body=f"Your printout '{job.file_name}' ({job.sheets} sheet(s)) is printed and ready at the library counter.",
                link="/easyprint",
            )
        )
    db.commit()
    db.refresh(job)
    return serialize_print_job(db, job)
