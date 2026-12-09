.PHONY: setup seed reset-seed dev-backend dev-frontend build start test tunnel

setup:
	cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
	cd frontend && npm install

migrate:
	cd backend && .venv/bin/alembic upgrade head

seed:
	cd backend && .venv/bin/python -m app.seed.seed

reset-seed:
	cd backend && .venv/bin/python -m app.seed.seed --reset

dev-backend:
	cd backend && .venv/bin/uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

dev-frontend:
	cd frontend && npm run dev

build:
	cd frontend && npm run build

start: build
	cd backend && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000

test:
	cd backend && .venv/bin/pytest -v
	cd frontend && npm run lint

tunnel:
	cloudflared tunnel --url http://localhost:8000
