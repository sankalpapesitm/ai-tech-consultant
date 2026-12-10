.PHONY: up down build logs test evals migrate

up:
	docker compose up --build

down:
	docker compose down

build:
	docker compose build

logs:
	docker compose logs -f

test:
	cd services/knowledge-brain && pytest -v
	cd services/inbox-agent && npm test
	cd services/meeting-agent && pytest -v

evals:
	python evals/run_all_evals.py

migrate:
	cd services/knowledge-brain && alembic upgrade head
