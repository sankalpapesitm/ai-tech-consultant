# AI Development Log (`AI_LOG.md`)

## Five Useful Prompts Used During Development

1. **Monorepo & Shared Auth Contract Prompt:**  
   "Design a cross-service HS256 JWT + `X-API-Key` authentication layer shared between Python FastAPI (Knowledge Brain, Meeting Agent) and strict TypeScript Express (Inbox Agent) without external C crypto dependencies so all services verify identical tokens locally and in Docker."
2. **Dialect-Adaptive Vector Storage Prompt:**  
   "Implement an SQLAlchemy `TypeDecorator` (`EmbeddingType`) that uses native `pgvector.sqlalchemy.Vector(384)` on PostgreSQL while storing JSON arrays with NumPy cosine similarity on SQLite for local verification."
3. **Automation Eligibility & Diff Policy Prompt:**  
   "Define normalized draft comparison (`normalizeDraftForComparison`) and a state machine for Inbox Agent enforcing 20 consecutive unchanged approvals per category, mandatory safety locks on refunds/complaints, and immediate streak revocation upon human edit or rejection."
4. **Six-Agent Structured Handoff Prompt:**  
   "Structure Meeting Intelligence into 6 single-responsibility Pydantic-typed agents where Agent 2 (Product Knowledge Consultant) queries Task 1's `/api/v1/knowledge/query` endpoint before Agent 3 separates native configuration from custom development."
5. **Security & Evaluation Harness Prompt:**  
   "Build a repeatable 64-case evaluation runner (`evals/run_all_evals.py`) testing retrieval, unsupported-question refusal, prompt-injection defense, and follow-up scope diffing, writing only measured JSON results to `frontend/public/eval_results.json`."

## One AI-Generated Recommendation Rejected & Why

- **Rejected Recommendation:** Using `node --experimental-strip-types` directly for running `services/inbox-agent` TypeScript tests and evaluation servers with `.js` ESM relative import specifiers (`import ... from "../automation/policy.js"`).
- **Why Rejected:** During local execution on Node v24.22.1, `--experimental-strip-types` failed at runtime with `ERR_MODULE_NOT_FOUND` because Node's native loader looked for `.js` files on disk rather than resolving `.ts` sources when `.js` extensions were written for `tsc` `NodeNext` output. We rejected raw `--experimental-strip-types` execution and instead used `tsx --test` for unit tests and compiled `tsc` output (`node dist/index.js`) for service execution, which passed cleanly in both builds and live cross-service evaluation runs.
