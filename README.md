# AI Tech Consultant — Autonomous AI System for Software Businesses

An integrated, API-driven AI consulting platform for SaaS teams built around three connected services and a unified React + TypeScript dashboard.

## Features

- **Task 1 — Knowledge Brain (`:8001`, Python / FastAPI / pgvector):** Polite sitemap XML crawler (`support.brilliantdirectories.com/support/sitemap.xml`), HTML & multimodal screenshot ingestion, hybrid semantic retrieval, daily diff-based sync, grounded citations, and human expert review queue.
- **Task 2 — Inbox Agent (`:8002`, Strict TypeScript / Express):** Calls Knowledge Brain API for factual replies across 8 email categories, enforces prompt-injection defenses, tracks side-by-side human edits, supports versioned prompt refinement + rollback, and unlocks auto-send only after **20 consecutive unchanged approvals** (refunds/complaints locked).
- **Task 3 — Meeting Intelligence (`:8003`, Python / FastAPI):** Six-agent pipeline (`Meeting Analyst → Product Knowledge Consultant → Solution Architect → Estimation Agent → Proposal Writer → Reviewer`) calling Knowledge Brain API to separate native configuration from custom engineering, generating 18-section SOWs, follow-up scope change diffs, and PDF/DOCX exports.
- **Evaluation Center & SaaS UI (`:5173`, React 18 / Vite / Tailwind / Recharts):** Live operations dashboard, chat, inbox diff editor, SOW version viewer, human review queue, and strictly measured evaluation reporting.

## Architecture Summary

`Frontend (:5173)` ↔ `Knowledge Brain (:8001)` ← `X-API-Key` ← `Inbox Agent (:8002)` & `Meeting Agent (:8003)` ↔ `PostgreSQL + pgvector (:5432)` (with SQLite local dev adapter when running outside Docker).

## Requirements & Environment Setup

- **Docker path:** Docker & Docker Compose
- **Local non-Docker path:** Python 3.12+, Node.js 22+
- Copy `.env.example` to `.env`. By default `AI_MODE=mock` runs clearly labeled simulated AI responses without paid credentials. Set `AI_MODE=live` and `ANTHROPIC_API_KEY=...` to enable live Claude (`claude-sonnet-4-20250514`).

## One-Command Startup

```bash
docker compose up --build
```

For local Windows execution without Docker (after installing dependencies and building `inbox-agent`):

```powershell
.\start_local.ps1
```

## Demo Credentials

- **Email:** `consultant@aitech.dev`
- **Password:** `DemoUser123!`

## API Documentation Links

- Knowledge Brain Swagger UI: `http://localhost:8001/docs`
- Meeting Intelligence Swagger UI: `http://localhost:8003/docs`
- Inbox Agent Health & Endpoints: `http://localhost:8002/health` (`/api/v1/inbox/*`)
