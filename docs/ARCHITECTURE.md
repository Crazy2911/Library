# Smart Library Hub — Architecture

## System Overview
Single-origin full-stack web application:
- **Backend**: Python 3.10+ / FastAPI, SQLAlchemy 2.0 ORM, Alembic migrations, APScheduler background jobs, OpenCV + PyMuPDF + optional Tesseract OCR for EasyPrint, scikit-learn TF-IDF + co-borrowing recommender.
- **Database**: PostgreSQL 16 (Neon) with `pg_trgm`, `btree_gist`, `citext`, GiST exclusion constraint preventing overlapping seat bookings, partial unique indexes (`loans`, `book_requests`, `attendance_sessions`, `email_log`), and GIN FTS/trigram indexes — plus full zero-config SQLite WAL compatibility for instant local execution.
- **Frontend**: React 18 + TypeScript + Vite + Tailwind CSS + TanStack Query + Recharts + `@react-three/fiber` (Three.js) + `html5-qrcode` + `vite-plugin-pwa`.

## Core Invariants Enforced at Database / Service Layer
1. **No seat double-booking**: `EXCLUDE USING gist (seat_id WITH =, tstzrange(slot_start, slot_end, '[)') WITH &&)` on PostgreSQL; process write lock + `BEGIN IMMEDIATE` overlap check on SQLite.
2. **No double-issued physical copy**: partial unique index on `loans(copy_id) WHERE returned_at IS NULL` + `FOR UPDATE SKIP LOCKED` copy selection on PostgreSQL.
3. **No duplicate pending requests**: partial unique index on `book_requests(user_id, book_id) WHERE status = 'pending'`.
4. **Single open attendance session per user**: partial unique index on `attendance_sessions(user_id) WHERE exit_at IS NULL` + 90s scan cooldown.
5. **Computed fines**: Fines are derived dynamically from `GREATEST(0, today - due_date) * fine_per_day - fine_paid - fine_waived`, never drifting stale.
6. **Stateless rotating kiosk QR**: HMAC-SHA256 over `kiosk_id:30s_window`, accepting current and immediately prior window (~60s max lifetime) to reject screenshots.
