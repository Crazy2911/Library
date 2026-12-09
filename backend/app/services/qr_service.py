import base64
import hashlib
import hmac
import io
import time
from urllib.parse import urlencode

import qrcode

from app.core.config import get_settings


def generate_qr_png_bytes(data: str, box_size: int = 8) -> bytes:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=box_size,
        border=2,
    )
    qr.add_data(data)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0f172a", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def generate_qr_data_url(data: str, box_size: int = 8) -> str:
    raw = generate_qr_png_bytes(data, box_size=box_size)
    return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")


def build_upi_uri(vpa: str, payee_name: str, amount: int, note: str) -> str:
    params = urlencode(
        {
            "pa": vpa,
            "pn": payee_name,
            "am": f"{amount:.2f}",
            "cu": "INR",
            "tn": note,
        }
    )
    return f"upi://pay?{params}"


def create_kiosk_token(kiosk_id: str = "MAIN-KIOSK", step_seconds: int = 30, now_ts: int | None = None) -> dict:
    """Stateless HMAC rotating token valid for current and previous 30s window (~60s total)."""
    settings = get_settings()
    ts = int(now_ts if now_ts is not None else time.time())
    window = ts // step_seconds
    sig = _sign_kiosk(settings.SECRET_KEY, kiosk_id, window)
    token = f"ATT:{kiosk_id}:{window}:{sig}"
    remaining = step_seconds - (ts % step_seconds)
    return {
        "token": token,
        "kiosk_id": kiosk_id,
        "window": window,
        "expires_in": remaining,
        "step_seconds": step_seconds,
    }


def verify_kiosk_token(token: str, step_seconds: int = 30, now_ts: int | None = None) -> tuple[bool, str]:
    """Return (valid, kiosk_id_or_error). Accepts current and immediately preceding 30s window."""
    settings = get_settings()
    parts = token.strip().split(":")
    if len(parts) != 4 or parts[0] != "ATT":
        return False, "Invalid attendance QR format"
    _, kiosk_id, win_str, sig = parts
    try:
        window = int(win_str)
    except ValueError:
        return False, "Malformed token window"

    ts = int(now_ts if now_ts is not None else time.time())
    cur_window = ts // step_seconds
    if window not in (cur_window, cur_window - 1):
        return False, "QR code expired — please scan the live kiosk screen"

    expected = _sign_kiosk(settings.SECRET_KEY, kiosk_id, window)
    if not hmac.compare_digest(sig, expected):
        return False, "Invalid QR signature"

    return True, kiosk_id


def _sign_kiosk(secret: str, kiosk_id: str, window: int) -> str:
    msg = f"{kiosk_id}:{window}".encode("utf-8")
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()[:16]
