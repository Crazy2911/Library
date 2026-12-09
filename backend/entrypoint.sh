#!/usr/bin/env bash
set -euo pipefail

cd /app/backend

echo "[entrypoint] Running database migrations..."
alembic upgrade head

if [ "${AUTO_SEED:-true}" = "true" ]; then
  echo "[entrypoint] Ensuring initial seed data exists..."
  python -m app.seed.seed
fi

echo "[entrypoint] Starting Smart Library Hub on port ${PORT:-8000}..."
exec uvicorn app.main:app \
  --host 0.0.0.0 \
  --port "${PORT:-8000}" \
  --proxy-headers \
  --forwarded-allow-ips="*" \
  --workers "${WEB_CONCURRENCY:-1}"
