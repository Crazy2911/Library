# Deployment Guide — Smart Library Hub

Smart Library Hub is packaged as a **single-origin production container** (FastAPI serves both `/api/*` and the compiled React PWA + Service Worker). All application state—database records, settings, uploaded book covers, UPI QR images, and EasyPrint PDFs—is persisted in PostgreSQL (`stored_files` table + relational tables), so **zero S3 bucket or paid disk volume is required** on cloud platforms.

---

## Option 1: One-Click Deploy on Render (Free HTTPS + Managed PostgreSQL)
1. Push this repo to GitHub.
2. In [Render Dashboard](https://dashboard.render.com), click **New → Blueprint** and select your repo.
3. Render reads `render.yaml` automatically:
   - Provisions a managed PostgreSQL 16 database (`smart-library-db`)
   - Builds the multi-stage `Dockerfile` (includes Node PWA build, Python, OpenCV, PyMuPDF, and `tesseract-ocr`)
   - Generates a secure random `SECRET_KEY`
   - Runs `alembic upgrade head` (enabling `pg_trgm`, `btree_gist`, GiST seat double-booking exclusion constraint, and GIN search indexes)
   - Auto-seeds 500 books, 29 users, and 67 seats on first boot
4. Optional: in Render → Environment, add `SMTP_USER` + `SMTP_PASSWORD` (Gmail App Password) for real due-date emails and `GEMINI_API_KEY` for Gemini-powered concierge replies.
5. Open your `https://<app>.onrender.com` URL on laptops and mobile phones — HTTPS enables phone camera QR scanning and PWA installation out of the box.

## Option 2: Deploy on Railway (or Render Web Service + Neon PostgreSQL)
1. Push to GitHub and create a new project in [Railway](https://railway.app) from the repo (`railway.json` + `Dockerfile` are detected automatically).
2. Add a PostgreSQL service in Railway **or** paste a free [Neon](https://neon.tech) `DATABASE_URL`:
   ```
   DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST/DBNAME?sslmode=require
   ```
3. Set `SECRET_KEY` to a random 32+ character string (`openssl rand -hex 32`).

## Option 3: Self-Hosted VPS / Local Docker with Real PostgreSQL 16
```bash
cp .env.example .env
# Edit .env and set a strong SECRET_KEY + optional SMTP/Gemini credentials
docker compose up --build -d
```
Verify health:
```bash
curl http://localhost:8000/api/health
```

## Option 4: Local Laptop + Free Cloudflare HTTPS Tunnel (Instant Hackathon Demo)
```bash
make migrate
make seed
make start
# In a second terminal:
make tunnel
```
Share the `https://*.trycloudflare.com` URL with teammates' phones to install the PWA and scan Kiosk & Desk QR codes.

## Production Checklist
- Set `SECRET_KEY` to a random secret (`openssl rand -hex 32`).
- Set `DEMO_MODE=false` once you no longer want one-click demo login buttons shown on `/login`.
- Keep `WEB_CONCURRENCY=1` (or set `ENABLE_SCHEDULER=false` on extra workers) so APScheduler runs on a single instance.
- Verify `/api/health` returns `"database_ok": true` and `"storage": "db_backed_persistent"`.
