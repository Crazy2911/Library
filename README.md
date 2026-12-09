# Smart Library Hub — PVPSIT Central Library

A unified, mobile-responsive full-stack web application (installable PWA) for PVPSIT Central Library with three roles (**Student**, **Faculty**, **Library Admin**) backed by a real relational database (**PostgreSQL 16 / Neon** with zero-config local **SQLite** fallback).

## Key Features
1. **Smart Book Catalogue + Voice Search + 3D Rack Locator**: 500 seeded titles (curated PVPSIT engineering textbooks + Book-Crossing dataset), typo-tolerant search, Web Speech API mic input, TF-IDF + co-borrowing recommender, interactive Three.js 3D rack/column locator, ISBN Open Library auto-fill, and printable A4 QR accession labels.
2. **EasyPrint Studio**: Upload photo/PDF → OpenCV edge-detection, perspective auto-crop, contrast enhance → optional Tesseract OCR → plain-language print options (single/double-sided, B/W or Colour, 1/2/4-up, copies) → flat ₹2/A4 sheet B/W cost estimator → dynamic exact-amount + admin static UPI QR → downloadable print-ready A4 PDF.
3. **Book Requests, QR Issue/Return, Live Fines & Automated Emails**: Atomic copy locking on approval (+30d student / +45d faculty due dates), QR desk scanner, live ₹1/day overdue fine calculation, daily APScheduler 3-days-before-due Gmail SMTP job, one-click **"Send Due Reminder Now"** admin demo button, and full in-app **Sent Emails** audit log.
4. **Block & Time-Slot Seat Reservation**: Multi-select seats → pick time slot → Check Availability → race-safe booking (`EXCLUDE USING gist` on Postgres, `BEGIN IMMEDIATE` lock on SQLite) → booking QR + desk QR check-in → 10-minute no-show auto-release job + live Admin Seat Layout Editor.
5. **QR Attendance Kiosk**: Rotating 30s HMAC anti-screenshot QR on `/kiosk/attendance`, multi-phone simultaneous scan with automatic Entry/Exit toggle, live occupancy counter, student heatmap & time-spent charts, and closing-time auto-close.
6. **Admin Analytics Dashboard (2D + 3D)**: Stat cards, Recharts 2D graphs, rotatable 3D Subject×Month bar chart, and colour-coded 3D Rack Activity Heat-Map.
7. **AI Library Concierge, Research Paper Finder & Personal To-Do**: Multi-agent Director router (Catalog / Circulation / Membership / Reference) with optional Gemini API + DB-backed fallback, OpenAlex scholarly paper search, and private per-user To-Do & Sticky Notes.

## Quick Start

```bash
# 1. Copy environment template (optional: paste your Neon DATABASE_URL & Gmail App Password)
cp .env.example .env

# 2. Run migrations and seed 500 books, 29 users, 67 seats & demo history
make migrate
make seed

# 3. Build frontend PWA and serve single-origin app on http://localhost:8000
make start
```

### Demo Logins (when `DEMO_MODE=true`)
| Role | Roll No / Email | Password |
|---|---|---|
| **Student** | `22501A0501` (`22501a0501@pvpsit.ac.in`) | `student123` |
| **Faculty** | `FAC001` (`madhavi.cse@pvpsit.ac.in`) | `faculty123` |
| **Admin** | `ADMIN01` (`admin@pvpsit.ac.in`) | `admin123` |

## Switching to Neon PostgreSQL
1. Create a free PostgreSQL 16 database at https://neon.tech.
2. Put `DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST/DBNAME?sslmode=require` in `.env`.
3. Run `make migrate && make seed`. Alembic automatically enables `pg_trgm`, `btree_gist`, `citext`, the GiST seat double-booking exclusion constraint, and GIN FTS/trigram search indexes.

## Phone Camera QR Scanning (HTTPS Tunnel)
Mobile browsers require HTTPS to open the camera. Run the app on port `8000`, then expose it over HTTPS:
```bash
cloudflared tunnel --url http://localhost:8000
```
