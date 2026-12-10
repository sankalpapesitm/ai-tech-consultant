# Shared API Architecture & Inter-Service Contracts

All three services communicate over REST/JSON with strict schema validation and shared authentication:

1. **Authentication**:
   - End-users authenticate via `POST /api/v1/auth/login` on Knowledge Brain (`8001`) to receive an HS256 JWT (`Authorization: Bearer <token>`).
   - Service-to-service calls (`Inbox Agent -> Knowledge Brain`, `Meeting Agent -> Knowledge Brain`) authenticate with `X-API-Key: <INTERNAL_API_KEY>`.
   - `GET /health` and OpenAPI docs (`/docs`) are unauthenticated.

2. **Knowledge Brain (`:8001`)**:
   - `POST /api/v1/knowledge/query` — Primary RAG query endpoint consumed by the Frontend, Inbox Agent (Task 2), and Meeting Agent (Task 3).
   - `POST /api/v1/knowledge/feedback` — Records helpful/unhelpful ratings and notes on answers.
   - `POST /api/v1/knowledge/expert-answer` — Resolves a human review task and indexes the approved answer into active retrieval.
   - `GET /api/v1/knowledge/articles` — Lists indexed articles with search & category filters.
   - `GET /api/v1/knowledge/status` — Returns index stats, crawl state, scheduler config, and AI mode (`mock` vs `live`).
   - `POST /api/v1/knowledge/sync` — Triggers sitemap crawl/diff or offline seed refresh.
   - `GET /api/v1/knowledge/reviews` — Lists pending and resolved human knowledge-review tasks.

3. **Inbox Agent (`:8002`)**:
   - Calls `POST {KNOWLEDGE_BRAIN_URL}/api/v1/knowledge/query` with `X-API-Key` for all factual product answers.
   - Manages email ingestion, classification, drafting, human edit/approve/reject, versioned prompt learning, audit logs, and per-category 20-consecutive-unchanged-approval automation eligibility.

4. **Meeting Agent (`:8003`)**:
   - Calls `POST {KNOWLEDGE_BRAIN_URL}/api/v1/knowledge/query` in Agent 2 (Product Knowledge Consultant) and Agent 6 (Reviewer) to verify existing features vs custom development.
   - Orchestrates the 6-agent pipeline, versioned SOWs, follow-up diffing, human approval, and PDF/DOCX exports.
