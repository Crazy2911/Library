from contextlib import contextmanager
import threading
from typing import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

_SQLITE_WRITE_LOCK = threading.RLock()


class Base(DeclarativeBase):
    pass


def _build_engine(url: str | None = None):
    settings = get_settings()
    db_url = url or settings.normalized_database_url
    is_sqlite = db_url.startswith("sqlite")

    connect_args = {}
    engine_kwargs: dict = {"pool_pre_ping": True}

    if is_sqlite:
        connect_args = {"check_same_thread": False, "timeout": 30}
    else:
        engine_kwargs["pool_size"] = 5
        engine_kwargs["max_overflow"] = 10

    eng = create_engine(db_url, connect_args=connect_args, **engine_kwargs)

    if is_sqlite:
        @event.listens_for(eng, "connect")
        def _set_sqlite_pragma(dbapi_connection, connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA busy_timeout=30000;")
            cursor.close()

    return eng


engine = _build_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def is_postgres(db: Session) -> bool:
    return db.bind is not None and db.bind.dialect.name == "postgresql"


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def atomic_write_lock(db: Session):
    """Ensure serialized write access for race-critical operations (seats, copy checkout).
    On Postgres, row/exclusion constraints handle concurrency directly;
    on SQLite, a process write lock + BEGIN IMMEDIATE prevents concurrent double-booking.
    """
    if not is_postgres(db):
        with _SQLITE_WRITE_LOCK:
            if not db.in_transaction():
                db.execute(text("BEGIN IMMEDIATE"))
            yield
    else:
        yield
