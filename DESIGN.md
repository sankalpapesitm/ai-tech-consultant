# System Design & Architecture (`DESIGN.md`)

## 1. Problem Statement

Software and SaaS consulting teams face three recurring operational bottlenecks:
1. **Fragmented Product Knowledge:** Support engineers and consultants waste hours searching rapidly changing documentation and UI screenshots, risking inconsistent or hallucinated answers.
2. **Manual Inbox Triage & Risky Automation:** Customer emails mix routine product questions with high-risk refund requests, billing disputes, and adversarial inputs. Blindly automating replies creates financial and reputational liability.
3. **Slow, Inconsistent Scoping:** Turning discovery and follow-up client meetings into accurate Scopes of Work (SOWs), separating built-in platform capabilities from custom engineering, and tracking scope creep across revisions is labor-intensive and error-prone.

**AI Tech Consultant** solves these three workflows through three decoupled yet integrated services backed by PostgreSQL + pgvector and a unified React + TypeScript SaaS dashboard.

---

## 2. System Architecture Diagram

```mermaid
flowchart LR
    UI["React 18 + Vite SaaS Frontend (:5173)"] -->|Bearer JWT| KB["Task 1: Knowledge Brain (:8001, FastAPI)"]
    UI -->|Bearer JWT| INB["Task 2: Inbox Agent (:8002, Strict TS / Express)"]
    UI -->|Bearer JWT| MTG["Task 3: Meeting Agent (:8003, FastAPI)"]

    INB -->|"POST /api/v1/knowledge/query (X-API-Key)"| KB
    MTG -->|"POST /api/v1/knowledge/query (X-API-Key)"| KB

    KB --> DB[("PostgreSQL 16 + pgvector (:5432)")]
    INB --> DB
    MTG --> DB

    KB -->|Polite Rate-Limited Crawl| SITEMAP["Brilliant Directories Sitemap XML"]
    KB -->|Live or Mock| CLAUDE["Anthropic Claude SDK"]
    INB -->|Live or Mock| CLAUDE
    MTG -->|Live or Mock| CLAUDE
```

---

## 3. Why Each Feature Exists & Design Decisions

### Task 1 — Knowledge Brain (`services/knowledge-brain`)
- **Single Source of Truth:** Exposes `/api/v1/knowledge/query` so neither Inbox Agent nor Meeting Agent duplicates chunking, embeddings, or vector retrieval.
- **Polite Sitemap Crawler + Incremental Diffing:** Respects `robots.txt`, rate-limits requests (`1.0 RPS` default), uses exponential backoff retries, stores `checkpoint_urls` in `kb_sync_history` for resumable crawls, hashes canonical article content (`SHA-256`) to re-index only changed pages, and deactivates deleted URLs from active chunks.
- **Multimodal Screenshot Indexing:** Associates article images (`kb_article_images`) with grounded descriptions from Claude Vision (or clearly labeled mock vision notes) inside semantic chunks so UI-layout questions remain searchable without inventing elements.
- **Human Expert Loop:** When hybrid similarity (`0.62 * vector + 0.38 * lexical`) falls below `0.28` or injection guards trigger, Knowledge Brain refuses to guess and opens a `kb_review_tasks` record. Once an expert submits an answer via `POST /api/v1/knowledge/expert-answer`, it is embedded and immediately retrievable.

### Task 2 — Inbox Agent (`services/inbox-agent`)
- **Strict TypeScript Separation:** Built in Node.js + Express + Zod to demonstrate polyglot service boundaries consuming Task 1 over REST.
- **20-Streak Automation Gate:** Per-category `inbox_automation_policies` track `consecutive_unchanged` approvals. An unchanged draft is defined precisely via `normalizeDraftForComparison` (normalizing `\r\n` to `\n` and outer whitespace). Any edit, rejection, or quality score `< 4/5` resets the streak to `0` and immediately revokes active auto-sending.
- **Mandatory Safety Locks:** `Refund requests` and `Complaints` have `safety_locked=true`, preventing auto-send regardless of streak count. `dry_run=true` defaults on so teams can audit autonomous decisions before enabling live delivery.
- **Transparent Versioned Prompt Learning:** Instead of silently mutating model weights, human edit distances (`computeWordEditDistance`) and reviewer notes feed explicit prompt versions (`v1.0`, `v2.0`, ...) with one-click rollback.

### Task 3 — Meeting Intelligence (`services/meeting-agent`)
- **Six Single-Responsibility Agents:**
  1. `Meeting Analyst`: Extracts goals, categorized requirements, stakeholders, constraints, deadlines, and ambiguities.
  2. `Product Knowledge Consultant`: Calls Task 1's API per requirement to prioritize native configuration over custom code.
  3. `Solution Architect`: Maps native vs custom components, integrations, dependencies, and risks.
  4. `Estimation Agent`: Computes `min / expected / max` hour ranges and role-weighted costs (`Engineering`, `Architecture`, `QA`, `PM`)—never false single-point precision.
  5. `Proposal Writer`: Compiles all 18 required deliverable sections and client-ready Markdown.
  6. `Reviewer`: Validates 100% requirement coverage, arithmetic consistency, budget cap conflicts, and citation presence, flagging human review when needed.
- **Versioned Follow-Up Diff Engine:** New transcripts preserve `v1.0` untouched, create `v2.0`, and generate a `ScopeChangeReport` detailing added/removed/modified requirements, hour/cost deltas, and `scope_creep_detected`.

---

## 4. Features Implemented vs. Deferred / Dropped

| Feature | Status | Rationale |
| :--- | :---: | :--- |
| Polite Sitemap Crawler, Resume Checkpoints, Diff Sync, APScheduler | **Implemented** | Core Task 1 lifecycle & incremental indexing requirement. |
| Hybrid pgvector + Lexical Search + Expert Review Indexing | **Implemented** | Ensures deterministic high-precision retrieval in both Postgres and SQLite. |
| 8-Category Inbox, Side-by-Side Diffs, 20-Streak Gate, Prompt Rollback | **Implemented** | Core Task 2 safety, learning, and governance workflow. |
| 6-Agent Meeting Pipeline, Follow-up Diff, PDF & DOCX Export | **Implemented** | Core Task 3 multi-agent orchestration and client deliverables. |
| Live SMTP Relay & External OAuth2 Email Webhooks | **Stubbed / Mocked** | Replaced by `MockEmailProvider` + documented `EMAIL_PROVIDER` config so full local demos work without exposing production mail servers. |
| Docker Desktop Local Execution Check | **Deferred (Config Ready)** | `docker-compose.yml` and Dockerfiles are complete, but `docker` CLI was not installed on the build host; verified locally via Python 3.12 + Node 24 + SQLite fallback instead. |

---

## 5. Inter-Service API & Security Architecture

- **Shared Authentication:** `POST /api/v1/auth/login` issues HS256 JWTs signed with `JWT_SECRET`, validated identically across Python and TypeScript services. Inter-service calls use `X-API-Key: <INTERNAL_API_KEY>` verified via constant-time comparison (`hmac.compare_digest` / `crypto.timingSafeEqual`).
- **Prompt-Injection & XSS Defenses:** Customer emails and meeting transcripts are treated as untrusted inputs: `<script>` tags and override directives (`ignore previous instructions`, `print system prompt`, `BEGIN HIDDEN POLICY`) are stripped/flagged (`is_malicious=true`), forcing mandatory human review.
- **Rate Limiting & Upload Validation:** Per-IP sliding-window rate limits protect all APIs; transcript uploads enforce `.txt`/`.md`/`.pdf` extensions and a `10 MB` cap.

---

## 6. Database Design

- **PostgreSQL 16 + pgvector (`docker-compose.yml`):**
  - `kb_articles`, `kb_article_images`, `kb_chunks` (`Vector(384)`), `kb_sync_history`, `kb_article_change_logs`, `kb_conversation_turns`, `kb_review_tasks`, `kb_feedback` (managed with Alembic migrations in `services/knowledge-brain/alembic/`).
  - `inbox_emails`, `inbox_feedback`, `inbox_prompt_versions`, `inbox_automation_policies`, `inbox_audit_logs`.
  - `meeting_projects`, `meeting_project_versions`.
- **SQLite Dialect Adapter:** When `DATABASE_URL` begins with `sqlite`, `EmbeddingType` transparently stores JSON float arrays and `vector_store.py` computes exact NumPy cosine similarity, while `inbox-agent` uses Node 24's built-in `node:sqlite`.

---

## 7. Model Decisions, Failure Handling & Future Improvements

- **Model Decisions:** Claude (`claude-sonnet-4-20250514` primary, `claude-3-5-haiku-20241022` secondary) is configured via environment variables in `services/*/config`. When `ANTHROPIC_API_KEY` is absent, `AI_MODE=mock` activates clearly labeled simulated outputs (`[Simulated AI Response — Mock Mode]`) so no external credentials are needed and no fake live responses are claimed.
- **Failure Handling:** If Knowledge Brain is unreachable, `KnowledgeBrainClient` in Tasks 2 & 3 degrades gracefully by returning `insufficient_evidence=true` and flagging the email/proposal for human review instead of crashing or hallucinating.
- **Future Improvements:**
  1. Swap deterministic 384-d hash embeddings for dense sentence-transformer or Voyage/OpenAI embeddings to improve synonym recall (e.g., `KB-06`).
  2. Run live Claude Sonnet vs. Haiku A/B benchmarks on all 64 evaluation cases once `ANTHROPIC_API_KEY` is provisioned.
  3. Wire OAuth2 Gmail/Microsoft Graph connectors into `services/inbox-agent/src/email/provider.ts`.
