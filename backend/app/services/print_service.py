"""EasyPrint pipeline: OpenCV auto-crop/deskew/enhance + optional Tesseract OCR +
flat-sheet pricing + UPI QR + N-up / duplex-ready A4 PDF generation via PyMuPDF.
"""
import io
import math
import shutil
import uuid
from pathlib import Path
from typing import Any

import cv2
import fitz  # PyMuPDF
import numpy as np
from PIL import Image
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import PrintJob, User
from app.services.qr_service import build_upi_uri, generate_qr_data_url
from app.services.settings_service import get_all_settings
from app.services.storage_service import ensure_local_file, save_file_from_path

try:
    import pytesseract
except Exception:
    pytesseract = None


def tesseract_available() -> bool:
    return pytesseract is not None and shutil.which("tesseract") is not None


def calculate_print_cost(
    source_pages: int,
    sided: str,
    color: bool,
    pages_per_sheet: int,
    copies: int,
    price_bw: int = 2,
    price_color: int = 10,
) -> dict[str, int]:
    """Spec rule: flat ₹2 per A4 sheet for B/W regardless of single or double-sided.
    Double-sided fits 2 sides per physical sheet, so sheets = ceil(pages / (pps * 2)) * copies.
    """
    pps = max(1, min(4, int(pages_per_sheet)))
    sides_per_sheet = 2 if sided == "double" else 1
    sheets_per_copy = max(1, math.ceil(max(1, source_pages) / (pps * sides_per_sheet)))
    total_sheets = sheets_per_copy * max(1, int(copies))
    unit_price = int(price_color) if color else int(price_bw)
    total_cost = total_sheets * unit_price
    return {
        "sheets_per_copy": sheets_per_copy,
        "sheets": total_sheets,
        "unit_price": unit_price,
        "cost": total_cost,
    }


def _order_points(pts: np.ndarray) -> np.ndarray:
    rect = np.zeros((4, 2), dtype="float32")
    s = pts.sum(axis=1)
    rect[0] = pts[np.argmin(s)]
    rect[2] = pts[np.argmax(s)]
    diff = np.diff(pts, axis=1)
    rect[1] = pts[np.argmin(diff)]
    rect[3] = pts[np.argmax(diff)]
    return rect


def _four_point_transform(image: np.ndarray, pts: np.ndarray) -> np.ndarray:
    rect = _order_points(pts)
    (tl, tr, br, bl) = rect
    width_a = np.linalg.norm(br - bl)
    width_b = np.linalg.norm(tr - tl)
    max_width = max(int(width_a), int(width_b), 100)
    height_a = np.linalg.norm(tr - br)
    height_b = np.linalg.norm(tl - bl)
    max_height = max(int(height_a), int(height_b), 100)

    dst = np.array(
        [[0, 0], [max_width - 1, 0], [max_width - 1, max_height - 1], [0, max_height - 1]],
        dtype="float32",
    )
    m = cv2.getPerspectiveTransform(rect, dst)
    return cv2.warpPerspective(image, m, (max_width, max_height))


def process_document_image(
    src_path: Path, dst_path: Path, auto_crop: bool = True, enhance_contrast: bool = True, bw: bool = False
) -> dict[str, Any]:
    """OpenCV edge detection + perspective warp + deskew + contrast enhancement."""
    img = cv2.imread(str(src_path))
    if img is None:
        raise ValueError("Could not decode uploaded image")

    h, w = img.shape[:2]
    cropped = False

    if auto_crop:
        ratio = h / 600.0 if h > 600 else 1.0
        small = cv2.resize(img, (int(w / ratio), int(h / ratio)))
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        edged = cv2.Canny(blurred, 50, 150)

        contours, _ = cv2.findContours(edged, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        contours = sorted(contours, key=cv2.contourArea, reverse=True)[:5]
        img_area = small.shape[0] * small.shape[1]
        doc_cnt = None
        for cnt in contours:
            peri = cv2.arcLength(cnt, True)
            approx = cv2.approxPolyDP(cnt, 0.02 * peri, True)
            if len(approx) == 4 and cv2.contourArea(approx) > img_area * 0.20:
                doc_cnt = approx
                break

        if doc_cnt is not None:
            pts = doc_cnt.reshape(4, 2).astype("float32") * ratio
            img = _four_point_transform(img, pts)
            cropped = True

    if bw:
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        if enhance_contrast:
            img = cv2.adaptiveThreshold(
                gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 21, 10
            )
        else:
            img = gray
    elif enhance_contrast:
        lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        l_enh = clahe.apply(l_ch)
        merged = cv2.merge((l_enh, a_ch, b_ch))
        img = cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)

    cv2.imwrite(str(dst_path), img)
    return {"auto_cropped": cropped, "width": int(img.shape[1]), "height": int(img.shape[0])}


def run_ocr_on_file(file_path: Path) -> str | None:
    if not tesseract_available():
        return None
    try:
        if file_path.suffix.lower() == ".pdf":
            doc = fitz.open(str(file_path))
            texts = []
            for i in range(min(3, len(doc))):
                pix = doc[i].get_pixmap(dpi=150)
                img = Image.open(io.BytesIO(pix.tobytes("png")))
                texts.append(pytesseract.image_to_string(img))
            doc.close()
            return "\n".join(texts).strip()
        img = Image.open(str(file_path))
        return pytesseract.image_to_string(img).strip()
    except Exception:
        return None


def build_print_ready_pdf(
    source_path: Path,
    output_path: Path,
    *,
    sided: str = "single",
    color: bool = False,
    pages_per_sheet: int = 1,
    copies: int = 1,
) -> int:
    """Render input PDF or processed image into a print-ready A4 PDF with N-up layout and B/W conversion."""
    # First normalize source into a PyMuPDF document of page images
    src_is_pdf = source_path.suffix.lower() == ".pdf"
    page_pngs: list[bytes] = []

    if src_is_pdf:
        src_doc = fitz.open(str(source_path))
        for page in src_doc:
            pix = page.get_pixmap(dpi=150, colorspace=fitz.csGRAY if not color else fitz.csRGB)
            page_pngs.append(pix.tobytes("png"))
        src_doc.close()
    else:
        img = Image.open(str(source_path))
        if not color:
            img = img.convert("L")
        else:
            img = img.convert("RGB")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        page_pngs.append(buf.getvalue())

    # Apply N-up grid onto A4 pages (595 x 842 pt)
    pps = pages_per_sheet if pages_per_sheet in (1, 2, 4) else 1
    out_doc = fitz.open()
    a4_w, a4_h = 595.0, 842.0
    margin = 20.0

    def _add_single_copy_pages():
        for start in range(0, len(page_pngs), pps):
            chunk = page_pngs[start : start + pps]
            if pps == 2:
                # Landscape A4 for clean 2-up side-by-side
                pg = out_doc.new_page(width=a4_h, height=a4_w)
                slots = [
                    fitz.Rect(margin, margin, a4_h / 2 - margin / 2, a4_w - margin),
                    fitz.Rect(a4_h / 2 + margin / 2, margin, a4_h - margin, a4_w - margin),
                ]
            elif pps == 4:
                pg = out_doc.new_page(width=a4_w, height=a4_h)
                mid_x, mid_y = a4_w / 2, a4_h / 2
                slots = [
                    fitz.Rect(margin, margin, mid_x - margin / 2, mid_y - margin / 2),
                    fitz.Rect(mid_x + margin / 2, margin, a4_w - margin, mid_y - margin / 2),
                    fitz.Rect(margin, mid_y + margin / 2, mid_x - margin / 2, a4_h - margin),
                    fitz.Rect(mid_x + margin / 2, mid_y + margin / 2, a4_w - margin, a4_h - margin),
                ]
            else:
                pg = out_doc.new_page(width=a4_w, height=a4_h)
                slots = [fitz.Rect(margin, margin, a4_w - margin, a4_h - margin)]

            for img_bytes, rect in zip(chunk, slots):
                pg.insert_image(rect, stream=img_bytes, keep_proportion=True)

        # If duplex and odd number of sides, append a clean blank back side so multi-copy printing aligns
        if sided == "double" and (len(out_doc) % 2 == 1) and copies > 1:
            out_doc.new_page(width=a4_w, height=a4_h)

    for _ in range(max(1, min(copies, 10))):  # Cap physical PDF duplication to 10 copies for file size safety
        _add_single_copy_pages()

    out_doc.save(str(output_path), deflate=True)
    total_pdf_pages = len(out_doc)
    out_doc.close()
    return total_pdf_pages


def create_print_job_from_upload(db: Session, user: User, filename: str, content: bytes) -> PrintJob:
    settings = get_settings()
    prints_dir = settings.upload_dir / "prints"
    ext = Path(filename).suffix.lower()
    if ext not in (".pdf", ".png", ".jpg", ".jpeg", ".webp"):
        raise ValueError("Supported formats: PDF, PNG, JPG, JPEG, WEBP")

    job_uid = uuid.uuid4().hex[:10]
    orig_key = f"prints/{job_uid}_orig{ext}"
    orig_path = prints_dir / f"{job_uid}_orig{ext}"
    orig_path.write_bytes(content)

    proc_key = orig_key
    processed_path = orig_path
    source_pages = 1

    if ext == ".pdf":
        doc = fitz.open(str(orig_path))
        source_pages = max(1, len(doc))
        preview_path = prints_dir / f"{job_uid}_preview.png"
        doc[0].get_pixmap(dpi=130).save(str(preview_path))
        doc.close()
        processed_path = preview_path
        proc_key = f"prints/{job_uid}_preview.png"
    else:
        proc_img_path = prints_dir / f"{job_uid}_proc.png"
        process_document_image(orig_path, proc_img_path, auto_crop=True, enhance_contrast=True, bw=False)
        processed_path = proc_img_path
        proc_key = f"prints/{job_uid}_proc.png"

    cfg = get_all_settings(db)
    cost_info = calculate_print_cost(
        source_pages=source_pages,
        sided="single",
        color=False,
        pages_per_sheet=1,
        copies=1,
        price_bw=int(cfg.get("print_price_bw", 2)),
        price_color=int(cfg.get("print_price_color", 10)),
    )

    out_key = f"prints/{job_uid}_printready.pdf"
    out_pdf_path = prints_dir / f"{job_uid}_printready.pdf"
    build_print_ready_pdf(orig_path if ext == ".pdf" else processed_path, out_pdf_path)

    # Persist all artifacts to DB blob store so stateless cloud restarts keep EasyPrint working
    save_file_from_path(db, orig_key, orig_path)
    if proc_key != orig_key:
        save_file_from_path(db, proc_key, processed_path, content_type="image/png")
    save_file_from_path(db, out_key, out_pdf_path, content_type="application/pdf")

    job = PrintJob(
        user_id=user.id,
        file_name=filename,
        original_path=orig_key,
        processed_path=proc_key,
        output_pdf_path=out_key,
        source_pages=source_pages,
        options={
            "sided": "single",
            "color": False,
            "pages_per_sheet": 1,
            "copies": 1,
            "run_ocr": False,
            "enhance_contrast": True,
            "auto_crop": True,
        },
        sheets=cost_info["sheets"],
        cost=cost_info["cost"],
        status="draft",
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


def update_print_job_options(db: Session, job: PrintJob, opts: dict[str, Any]) -> PrintJob:
    cfg = get_all_settings(db)
    orig = ensure_local_file(db, job.original_path)
    if orig is None:
        raise ValueError("Original document could not be loaded")
    is_pdf = orig.suffix.lower() == ".pdf"

    proc_key = job.processed_path or f"prints/{orig.stem}_proc.png"
    proc = ensure_local_file(db, proc_key) or orig.with_name(orig.stem + "_proc.png")

    if not is_pdf:
        process_document_image(
            orig,
            proc,
            auto_crop=bool(opts.get("auto_crop", True)),
            enhance_contrast=bool(opts.get("enhance_contrast", True)),
            bw=not bool(opts.get("color", False)),
        )
        save_file_from_path(db, proc_key, proc, content_type="image/png")
        job.processed_path = proc_key

    if opts.get("run_ocr"):
        job.ocr_text = run_ocr_on_file(orig if is_pdf else proc)

    cost_info = calculate_print_cost(
        source_pages=job.source_pages,
        sided=opts.get("sided", "single"),
        color=bool(opts.get("color", False)),
        pages_per_sheet=int(opts.get("pages_per_sheet", 1)),
        copies=int(opts.get("copies", 1)),
        price_bw=int(cfg.get("print_price_bw", 2)),
        price_color=int(cfg.get("print_price_color", 10)),
    )

    out_key = job.output_pdf_path or f"prints/{orig.stem}_printready.pdf"
    out_pdf = ensure_local_file(db, out_key) or orig.with_name(orig.stem + "_printready.pdf")
    build_print_ready_pdf(
        orig if is_pdf else proc,
        out_pdf,
        sided=opts.get("sided", "single"),
        color=bool(opts.get("color", False)),
        pages_per_sheet=int(opts.get("pages_per_sheet", 1)),
        copies=int(opts.get("copies", 1)),
    )
    save_file_from_path(db, out_key, out_pdf, content_type="application/pdf")

    job.options = opts
    job.sheets = cost_info["sheets"]
    job.cost = cost_info["cost"]
    job.output_pdf_path = out_key
    db.commit()
    db.refresh(job)
    return job


def serialize_print_job(db: Session, job: PrintJob) -> dict[str, Any]:
    cfg = get_all_settings(db)
    vpa = (cfg.get("upi_vpa") or "").strip()
    payee = (cfg.get("upi_payee_name") or "PVPSIT Central Library").strip()
    static_qr_url = (cfg.get("upi_qr_image_url") or "").strip()

    dynamic_upi_uri = build_upi_uri(vpa, payee, job.cost, f"PRINT-{job.id}") if vpa else ""
    dynamic_upi_qr = generate_qr_data_url(dynamic_upi_uri, box_size=7) if dynamic_upi_uri else ""

    unit_price = int(cfg.get("print_price_color", 10)) if job.options.get("color") else int(cfg.get("print_price_bw", 2))

    return {
        "id": job.id,
        "user_id": job.user_id,
        "user_name": job.user.name if job.user else "",
        "user_roll_no": job.user.roll_no if job.user else "",
        "file_name": job.file_name,
        "source_pages": job.source_pages,
        "options": job.options,
        "sheets": job.sheets,
        "unit_price": unit_price,
        "cost": job.cost,
        "cost_formula": f"{job.sheets} sheet(s) × ₹{unit_price} = ₹{job.cost}",
        "status": job.status,
        "payment_ref": job.payment_ref,
        "ocr_text": job.ocr_text,
        "ocr_available": tesseract_available(),
        "preview_url": f"/api/print/jobs/{job.id}/preview",
        "download_url": f"/api/print/jobs/{job.id}/download",
        "static_upi_qr_url": static_qr_url,
        "dynamic_upi_qr": dynamic_upi_qr,
        "upi_vpa": vpa,
        "created_at": job.created_at,
    }
