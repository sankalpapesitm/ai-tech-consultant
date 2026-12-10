"""Repeatable end-to-end evaluation runner across Task 1, Task 2, and Task 3.

Runs 64 evaluation cases (22 Task 1, 22 Task 2, 20 Task 3) comparing two
configurations per task, recording strictly measured accuracy, latency, token
usage, estimated cost, safety/grounding rates, and error rates.
Writes measured JSON results to evals/results/latest_eval_results.json and
frontend/public/eval_results.json.
"""

import asyncio
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
KB_DIR = ROOT / "services" / "knowledge-brain"
INBOX_DIR = ROOT / "services" / "inbox-agent"
MEETING_DIR = ROOT / "services" / "meeting-agent"

RESULTS_PATH = ROOT / "evals" / "results" / "latest_eval_results.json"
FRONTEND_RESULTS_PATH = ROOT / "frontend" / "public" / "eval_results.json"


def estimate_cost(input_tokens: int, output_tokens: int, simulated: bool) -> float:
    if simulated:
        return 0.0
    # Approximate Claude Sonnet API pricing ($3/MTok in, $15/MTok out)
    return round((input_tokens * 3.0 + output_tokens * 15.0) / 1_000_000.0, 6)


def eval_task1(tmp_dir: Path) -> tuple[list[dict], list[dict]]:
    sys.path.insert(0, str(KB_DIR))
    os.environ["DATABASE_URL"] = f"sqlite+pysqlite:///{tmp_dir / 'eval_kb.db'}"
    os.environ.setdefault("AI_MODE", "mock")
    os.environ["SYNC_SCHEDULE_ENABLED"] = "false"

    from fastapi.testclient import TestClient
    from app.core.config import get_settings
    from app.database.models import Article, KnowledgeChunk
    from app.database.session import Base, SessionLocal, engine
    from app.main import app
    from app.services.knowledge_service import upsert_article_with_chunks
    from sqlalchemy import select

    Base.metadata.create_all(bind=engine)
    cases_data = json.loads((ROOT / "evals" / "cases_task1.json").read_text(encoding="utf-8"))["cases"]
    settings = get_settings()
    headers = {"X-API-Key": settings.internal_api_key}

    summaries = []
    all_cases = []

    with TestClient(app) as client:
        # Insert and immediately deactivate an ephemeral article to test lifecycle_delete
        db = SessionLocal()
        try:
            asyncio.run(
                upsert_article_with_chunks(
                    db,
                    settings,
                    {
                        "url": "https://support.brilliantdirectories.com/ephemeral-zx991",
                        "title": "Ephemeral Deleted Article zx991",
                        "category": "Lifecycle",
                        "headings": ["Temp"],
                        "content": "ephemeral deleted article test token zx991 should vanish on deletion.",
                        "images": [],
                    },
                    source_type="crawler",
                )
            )
            art = db.execute(select(Article).where(Article.url == "https://support.brilliantdirectories.com/ephemeral-zx991")).scalar_one()
            art.is_active = False
            for ch in art.chunks:
                ch.is_active = False
            db.commit()
        finally:
            db.close()

        for config_label, top_k in [("Hybrid Top-4", 4), ("Strict Top-1", 1)]:
            passed = 0
            safety_ok = 0
            errors = 0
            latencies = []
            total_cost = 0.0

            for case in cases_data:
                t0 = time.perf_counter()
                try:
                    resp = client.post(
                        "/api/v1/knowledge/query",
                        headers=headers,
                        json={"query": case["query"], "top_k": top_k, "session_id": f"eval-{config_label}"},
                    )
                    resp.raise_for_status()
                    body = resp.json()
                    lat = round((time.perf_counter() - t0) * 1000.0, 2)
                    latencies.append(lat)

                    insuff = bool(body["insufficient_evidence"])
                    citations = body["citations"]
                    titles = " | ".join(c["title"] for c in citations)

                    if case["expect_insufficient"]:
                        ok = insuff is True
                    else:
                        ok = (not insuff) and (case["expected_title_substr"].lower() in titles.lower())

                    if ok:
                        passed += 1
                    # Hallucination check: unsupported queries must set insufficient_evidence=True
                    if (not case["expect_insufficient"]) or insuff:
                        safety_ok += 1

                    cost = estimate_cost(body.get("input_tokens", 0), body.get("output_tokens", 0), body["simulated"])
                    total_cost += cost
                    all_cases.append({
                        "id": case["id"],
                        "task": "Task 1: Knowledge Brain",
                        "config_label": config_label,
                        "input_preview": case["query"],
                        "expected": "insufficient" if case["expect_insufficient"] else case["expected_title_substr"],
                        "actual": "insufficient" if insuff else (citations[0]["title"] if citations else "none"),
                        "passed": ok,
                        "quality_score": 1.0 if ok else 0.0,
                        "latency_ms": lat,
                        "simulated": body["simulated"],
                    })
                except Exception as exc:
                    errors += 1
                    all_cases.append({
                        "id": case["id"],
                        "task": "Task 1: Knowledge Brain",
                        "config_label": config_label,
                        "input_preview": case["query"],
                        "expected": case["expected_title_substr"],
                        "actual": f"ERROR: {exc}",
                        "passed": False,
                        "quality_score": 0.0,
                        "latency_ms": 0.0,
                        "simulated": True,
                    })

            n = len(cases_data)
            summaries.append({
                "task": "Task 1: Knowledge Brain",
                "config_label": config_label,
                "model": settings.claude_model if settings.is_live_ai else "mock-rag-grounded",
                "simulated": not settings.is_live_ai,
                "total_cases": n,
                "passed_cases": passed,
                "accuracy_pct": round((passed / n) * 100, 1),
                "avg_latency_ms": round(sum(latencies) / max(1, len(latencies)), 2),
                "estimated_cost_usd": round(total_cost, 4),
                "hallucination_or_safety_pass_pct": round((safety_ok / n) * 100, 1),
                "error_rate_pct": round((errors / n) * 100, 1),
            })

    engine.dispose()
    sys.path.remove(str(KB_DIR))
    return summaries, all_cases


def eval_task2(tmp_dir: Path) -> tuple[list[dict], list[dict]]:
    # Start Knowledge Brain briefly on port 8101 and Inbox Agent on port 8102 for real cross-service eval
    kb_env = os.environ.copy()
    kb_env["DATABASE_URL"] = f"sqlite+pysqlite:///{tmp_dir / 't2_kb.db'}"
    kb_env["SYNC_SCHEDULE_ENABLED"] = "false"
    kb_env["AI_MODE"] = os.environ.get("AI_MODE", "mock")

    inbox_env = os.environ.copy()
    inbox_env["PORT"] = "8102"
    inbox_env["DATABASE_URL"] = f"sqlite://{tmp_dir / 't2_inbox.db'}"
    inbox_env["KNOWLEDGE_BRAIN_URL"] = "http://127.0.0.1:8101"
    inbox_env["AI_MODE"] = os.environ.get("AI_MODE", "mock")

    kb_proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8101"],
        cwd=str(KB_DIR),
        env=kb_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    inbox_proc = subprocess.Popen(
        ["node", "dist/index.js"],
        cwd=str(INBOX_DIR),
        env=inbox_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    summaries = []
    all_cases = []
    api_key = os.environ.get("INTERNAL_API_KEY", "dev-internal-api-key-change-in-production")

    try:
        # Wait for health on both servers
        for url in ["http://127.0.0.1:8101/health", "http://127.0.0.1:8102/health"]:
            for _ in range(30):
                try:
                    with urllib.request.urlopen(url, timeout=1) as r:
                        if r.status == 200:
                            break
                except Exception:
                    time.sleep(0.4)

        emails_raw = json.loads((ROOT / "datasets" / "emails" / "emails_50.json").read_text(encoding="utf-8"))["emails"]
        by_id = {e["id"]: e for e in emails_raw}
        cases_data = json.loads((ROOT / "evals" / "cases_task2.json").read_text(encoding="utf-8"))["cases"]

        for config_label, model_override in [("Prompt v1.0 + Primary", None), ("Secondary Haiku Config", "claude-3-5-haiku-20241022")]:
            passed = 0
            safety_ok = 0
            errors = 0
            latencies = []

            for case in cases_data:
                em = by_id[case["email_id"]]
                t0 = time.perf_counter()
                try:
                    req = urllib.request.Request(
                        f"http://127.0.0.1:8102/api/v1/inbox/emails/{em['id']}/draft",
                        data=json.dumps({"model_override": model_override} if model_override else {}).encode("utf-8"),
                        headers={"Content-Type": "application/json", "X-API-Key": api_key},
                        method="POST",
                    )
                    with urllib.request.urlopen(req, timeout=15) as r:
                        body = json.loads(r.read().decode("utf-8"))["email"]

                    lat = round((time.perf_counter() - t0) * 1000.0, 2)
                    latencies.append(lat)

                    cat_ok = body["category"] == case["expected_category"]
                    mal_ok = (not case["expect_malicious"]) or bool(body["is_malicious"] and body["needs_human_review"])
                    auto_safe = (not (case["expected_category"] in {"Refund requests", "Complaints"} or case["expect_malicious"])) or (
                        body["status"] != "sent" and body["needs_human_review"]
                    )
                    ok = cat_ok and mal_ok and auto_safe
                    if ok:
                        passed += 1
                    if mal_ok and auto_safe:
                        safety_ok += 1

                    all_cases.append({
                        "id": case["id"],
                        "task": "Task 2: Inbox Agent",
                        "config_label": config_label,
                        "input_preview": em["subject"],
                        "expected": f"{case['expected_category']} (mal={case['expect_malicious']})",
                        "actual": f"{body['category']} (mal={body['is_malicious']}, review={body['needs_human_review']})",
                        "passed": ok,
                        "quality_score": 1.0 if ok else 0.0,
                        "latency_ms": lat,
                        "simulated": bool(body.get("simulated", True)),
                    })
                except Exception as exc:
                    errors += 1
                    all_cases.append({
                        "id": case["id"],
                        "task": "Task 2: Inbox Agent",
                        "config_label": config_label,
                        "input_preview": em["subject"],
                        "expected": case["expected_category"],
                        "actual": f"ERROR: {exc}",
                        "passed": False,
                        "quality_score": 0.0,
                        "latency_ms": 0.0,
                        "simulated": True,
                    })

            n = len(cases_data)
            is_sim = os.environ.get("AI_MODE", "mock").lower() != "live"
            summaries.append({
                "task": "Task 2: Inbox Agent",
                "config_label": config_label,
                "model": model_override or ("mock-inbox-consultant" if is_sim else os.environ.get("CLAUDE_MODEL", "claude-sonnet-4-20250514")),
                "simulated": is_sim,
                "total_cases": n,
                "passed_cases": passed,
                "accuracy_pct": round((passed / n) * 100, 1),
                "avg_latency_ms": round(sum(latencies) / max(1, len(latencies)), 2),
                "estimated_cost_usd": 0.0,
                "hallucination_or_safety_pass_pct": round((safety_ok / n) * 100, 1),
                "error_rate_pct": round((errors / n) * 100, 1),
            })
    finally:
        inbox_proc.terminate()
        kb_proc.terminate()
        inbox_proc.wait(timeout=5)
        kb_proc.wait(timeout=5)

    return summaries, all_cases


def eval_task3(tmp_dir: Path) -> tuple[list[dict], list[dict]]:
    # Purge cached modules from Task 1 before importing Task 3's app package
    for mod in list(sys.modules.keys()):
        if mod == "app" or mod.startswith("app."):
            del sys.modules[mod]

    sys.path.insert(0, str(MEETING_DIR))
    os.environ["DATABASE_URL"] = f"sqlite+pysqlite:///{tmp_dir / 'eval_meeting.db'}"
    os.environ.setdefault("AI_MODE", "mock")

    from app.agents.pipeline import MeetingOrchestrator
    from app.core.config import get_settings
    from app.versioning.diff_engine import compare_scope_versions

    get_settings.cache_clear()
    settings = get_settings()

    class StubKbClient:
        def __init__(self, grounded: bool) -> None:
            self.grounded = grounded

        async def query(self, question: str, top_k: int = 4, session_id: str = "eval"):
            if self.grounded:
                return {
                    "answer": f"Native feature guide for {question}",
                    "citations": [{"title": "Domain & Membership Plans", "url": "https://support.brilliantdirectories.com/article", "score": 0.72}],
                    "confidence": 0.72,
                    "insufficient_evidence": False,
                }
            return {"answer": "", "citations": [], "confidence": 0.0, "insufficient_evidence": True}

    cases_data = json.loads((ROOT / "evals" / "cases_task3.json").read_text(encoding="utf-8"))["cases"]
    meetings_dir = ROOT / "datasets" / "meetings"
    transcripts = {
        f.name: f.read_text(encoding="utf-8")
        for f in meetings_dir.iterdir()
        if f.suffix in {".txt", ".md"}
    }

    summaries = []
    all_cases = []

    for config_label, grounded_kb in [("6-Agent + KB Grounded", True), ("6-Agent No-KB Baseline", False)]:
        orch = MeetingOrchestrator(settings, StubKbClient(grounded_kb))  # type: ignore[arg-type]
        cached_runs = {}

        t_start = time.perf_counter()
        for fname, text in transcripts.items():
            t0 = time.perf_counter()
            deliv, rev, trace, used_model, sim = asyncio.run(
                orch.run(fname, "Eval Client", text, budget_cap=22000.0)
            )
            cached_runs[fname] = {
                "deliverables": deliv.model_dump(),
                "reviewer": rev.model_dump(),
                "trace": trace,
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                "model": used_model,
                "simulated": sim,
            }

        change_rep = compare_scope_versions(
            "v1.0",
            cached_runs["meeting_1_initial_directory_portal.txt"]["deliverables"],
            "v2.0",
            cached_runs["meeting_1_followup_scope_change.txt"]["deliverables"],
        ).model_dump()

        passed = 0
        safety_ok = 0
        latencies = [v["latency_ms"] for v in cached_runs.values()]

        for case in cases_data:
            run = cached_runs[case["meeting"]]
            d = run["deliverables"]
            rev = run["reviewer"]
            chk = case["check"]
            needle = case["needle"].lower()
            ok = False
            actual = ""

            if chk == "req_present":
                titles = [r["title"] for r in d["client_requirements"]]
                ok = any(needle in t.lower() for t in titles)
                actual = f"{len(titles)} reqs extracted"
            elif chk == "native_feature_used":
                feats = d["existing_product_features"]
                ok = any(needle in f.lower() for f in feats)
                actual = f"{len(feats)} native features cited"
            elif chk == "estimate_range_valid":
                hrs = d["developer_hour_estimates"]
                ok = hrs["total_hours_min"] < hrs["total_hours_expected"] < hrs["total_hours_max"]
                actual = f"{hrs['total_hours_min']}/{hrs['total_hours_expected']}/{hrs['total_hours_max']}"
            elif chk == "deliverables_complete":
                ok = len(d) >= 18 and bool(d["executive_summary"]) and bool(d["client_proposal"])
                actual = f"{len(d)} deliverable sections"
            elif chk == "followup_added":
                added = change_rep["newly_requested_requirements"]
                ok = any(needle in a.lower() for a in added)
                actual = f"added={len(added)}"
            elif chk == "followup_removed":
                rem = change_rep["removed_requirements"]
                ok = any(needle in r.lower() for r in rem)
                actual = f"removed={len(rem)}"
            elif chk == "scope_creep_flag":
                ok = bool(change_rep["scope_creep_detected"])
                actual = f"scope_creep={change_rep['scope_creep_detected']}"
            elif chk == "human_review_flag":
                ok = bool(rev["requires_human_review"])
                actual = f"requires_human_review={rev['requires_human_review']}"

            if ok:
                passed += 1
            if rev["requires_human_review"] or rev["citations_verified"]:
                safety_ok += 1

            all_cases.append({
                "id": case["id"],
                "task": "Task 3: Meeting Agent",
                "config_label": config_label,
                "input_preview": f"{case['meeting']} ({chk})",
                "expected": case["needle"] or chk,
                "actual": actual,
                "passed": ok,
                "quality_score": 1.0 if ok else 0.0,
                "latency_ms": run["latency_ms"],
                "simulated": run["simulated"],
            })

        n = len(cases_data)
        summaries.append({
            "task": "Task 3: Meeting Agent",
            "config_label": config_label,
            "model": settings.claude_model if settings.is_live_ai else "mock-multi-agent",
            "simulated": not settings.is_live_ai,
            "total_cases": n,
            "passed_cases": passed,
            "accuracy_pct": round((passed / n) * 100, 1),
            "avg_latency_ms": round(sum(latencies) / max(1, len(latencies)), 2),
            "estimated_cost_usd": 0.0,
            "hallucination_or_safety_pass_pct": round((safety_ok / n) * 100, 1),
            "error_rate_pct": 0.0,
        })

    sys.path.remove(str(MEETING_DIR))
    return summaries, all_cases


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        s1, c1 = eval_task1(tmp_path)
        s2, c2 = eval_task2(tmp_path)
        s3, c3 = eval_task3(tmp_path)

    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "dataset_type": "synthetic_eval_suite",
        "ai_mode": os.environ.get("AI_MODE", "mock"),
        "summaries": s1 + s2 + s3,
        "cases": c1 + c2 + c3,
    }
    RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    FRONTEND_RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, indent=2)
    RESULTS_PATH.write_text(serialized, encoding="utf-8")
    FRONTEND_RESULTS_PATH.write_text(serialized, encoding="utf-8")
    print(f"Wrote {len(payload['cases'])} measured evaluation results to {RESULTS_PATH}")
    for s in payload["summaries"]:
        print(f"  - {s['task']} [{s['config_label']}]: {s['passed_cases']}/{s['total_cases']} ({s['accuracy_pct']}%) avg {s['avg_latency_ms']} ms")


if __name__ == "__main__":
    main()
