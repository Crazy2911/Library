import logging
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger

from app.core.database import SessionLocal
from app.services.attendance_service import auto_close_open_sessions
from app.services.email_service import run_daily_due_reminder_job
from app.services.seat_service import release_stale_bookings

logger = logging.getLogger("slh.scheduler")

_scheduler: BackgroundScheduler | None = None


def _job_due_reminders():
    db = SessionLocal()
    try:
        res = run_daily_due_reminder_job(db)
        logger.info("Daily due reminder job finished: %s", res)
    except Exception as exc:
        logger.exception("Due reminder job error: %s", exc)
    finally:
        db.close()


def _job_release_seats():
    db = SessionLocal()
    try:
        release_stale_bookings(db)
    except Exception as exc:
        logger.exception("Seat release job error: %s", exc)
    finally:
        db.close()


def _job_close_attendance():
    db = SessionLocal()
    try:
        closed = auto_close_open_sessions(db)
        if closed:
            logger.info("Auto-closed %d open attendance sessions at closing time", closed)
    except Exception as exc:
        logger.exception("Attendance auto-close error: %s", exc)
    finally:
        db.close()


def start_scheduler() -> None:
    global _scheduler
    if _scheduler is not None:
        return
    sched = BackgroundScheduler(timezone="Asia/Kolkata")
    sched.add_job(_job_due_reminders, CronTrigger(hour=9, minute=0), id="daily_due_reminders", replace_existing=True)
    sched.add_job(_job_release_seats, IntervalTrigger(minutes=1), id="seat_no_show_release", replace_existing=True)
    sched.add_job(_job_close_attendance, CronTrigger(hour=20, minute=15), id="attendance_auto_close", replace_existing=True)
    sched.start()
    _scheduler = sched


def stop_scheduler() -> None:
    global _scheduler
    if _scheduler is not None:
        _scheduler.shutdown(wait=False)
        _scheduler = None
