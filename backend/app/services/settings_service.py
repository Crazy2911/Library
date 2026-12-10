from typing import Any
from sqlalchemy.orm import Session

from app.models import AppSetting

DEFAULT_SETTINGS: dict[str, Any] = {
    "fine_per_day": 1,
    "loan_days": {"student": 30, "faculty": 45, "admin": 45},
    "borrow_limit": {"student": 3, "faculty": 5, "admin": 10},
    "print_price_bw": 2,
    "print_price_color": 10,
    "upi_vpa": "pvpsitlibrary@sbi",
    "upi_payee_name": "PVPSIT Central Library",
    "upi_qr_image_url": "",
    "rack_rows": 10,
    "rack_cols": 5,
    "library_open_hour": 8,
    "library_close_hour": 20,
    "no_show_minutes": 10,
    "smtp_host": "smtp-relay.brevo.com",
    "smtp_port": 587,
    "smtp_user": "",
    "smtp_from_email": "",
    "smtp_from_name": "PVPSIT Central Library",
    "razorpay_key_id": "",
}


def get_all_settings(db: Session) -> dict[str, Any]:
    rows = db.query(AppSetting).all()
    merged = {k: v for k, v in DEFAULT_SETTINGS.items()}
    for r in rows:
        merged[r.key] = r.value
    return merged


def get_setting(db: Session, key: str, default: Any = None) -> Any:
    row = db.get(AppSetting, key)
    if row is not None:
        return row.value
    if key in DEFAULT_SETTINGS:
        return DEFAULT_SETTINGS[key]
    return default


def set_settings(db: Session, updates: dict[str, Any]) -> dict[str, Any]:
    secret_keys = {"smtp_password", "razorpay_key_secret", "razorpay_webhook_secret"}
    for key, value in updates.items():
        if key not in DEFAULT_SETTINGS and key not in secret_keys:
            continue
        row = db.get(AppSetting, key)
        if row:
            row.value = value
        else:
            db.add(AppSetting(key=key, value=value))
    db.commit()
    return get_all_settings(db)
