import os
from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parents[2]  # backend/
REPO_ROOT = BASE_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=[str(REPO_ROOT / ".env"), str(BASE_DIR / ".env")],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Smart Library Hub — PVPSIT Central Library"
    APP_ENV: str = "development"
    SECRET_KEY: str = "pvpsit-smart-library-dev-secret-change-in-prod-9f2a4c"
    DEMO_MODE: bool = True
    ENABLE_SCHEDULER: bool = True
    AUTO_SEED: bool = True
    UPLOAD_DIR: str = ""

    DATABASE_URL: str = f"sqlite:///{(BASE_DIR / 'data' / 'smart_library.db').as_posix()}"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000"

    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days
    COOKIE_NAME: str = "slh_session"

    SMTP_HOST: str = "smtp-relay.brevo.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_FROM_NAME: str = "PVPSIT Central Library"
    BREVO_API_KEY: str = ""

    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.0-flash"

    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RAZORPAY_WEBHOOK_SECRET: str = ""

    BX_BOOKS_CSV_PATH: str = ""
    TIMEZONE: str = "Asia/Kolkata"

    @property
    def upload_dir(self) -> Path:
        path = Path(self.UPLOAD_DIR).resolve() if self.UPLOAD_DIR.strip() else (BASE_DIR / "uploads")
        path.mkdir(parents=True, exist_ok=True)
        for sub in ("covers", "prints", "qr"):
            (path / sub).mkdir(parents=True, exist_ok=True)
        return path

    @property
    def data_dir(self) -> Path:
        path = BASE_DIR / "data"
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def normalized_database_url(self) -> str:
        url = self.DATABASE_URL.strip()
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql+psycopg://", 1)
        elif url.startswith("postgresql://") and "+psycopg" not in url:
            url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        if url.startswith("sqlite:///./"):
            rel = url.replace("sqlite:///./", "", 1)
            abs_path = (BASE_DIR / rel).resolve()
            abs_path.parent.mkdir(parents=True, exist_ok=True)
            url = f"sqlite:///{abs_path.as_posix()}"
        return url


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s.data_dir
    s.upload_dir
    return s
