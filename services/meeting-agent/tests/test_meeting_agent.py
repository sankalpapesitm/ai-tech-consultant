"""Unit and integration tests for Meeting Intelligence (Task 3)."""

import os
from pathlib import Path
from unittest.mock import AsyncMock, patch

os.environ["DATABASE_URL"] = "sqlite+pysqlite:///./test_meeting.db"
os.environ["AI_MODE"] = "mock"

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.database.session import Base, engine
from app.main import app


def setup_module():
    db_file = Path("./test_meeting.db")
    if db_file.exists():
        db_file.unlink()
    Base.metadata.create_all(bind=engine)


def teardown_module():
    engine.dispose()
    db_file = Path("./test_meeting.db")
    if db_file.exists():
        db_file.unlink()


def test_six_agent_pipeline_followup_diff_and_exports():
    settings = get_settings()
    headers = {"X-API-Key": settings.internal_api_key}

    mock_kb = {
        "answer": "Configure membership plans and leads natively.",
        "citations": [{"title": "Setting Up Membership Plans", "url": "https://example.com/plans", "score": 0.78}],
        "confidence": 0.78,
        "insufficient_evidence": False,
        "model_used": "mock-rag-grounded",
        "simulated": True,
    }

    with patch("app.knowledge_client.client.KnowledgeBrainClient.query", new=AsyncMock(return_value=mock_kb)):
        with TestClient(app) as client:
            assert client.get("/health").status_code == 200
            assert client.get("/api/v1/meetings/projects").status_code == 401

            initial_transcript = (
                "Client: GreenHomes Alliance (Sophia Chen, VP Digital). "
                "We need membership tiers, CSV import with radius search, Stripe billing, SSL, "
                "a two-way HubSpot sync, and nightly California CSLB license verification API. Budget cap $22,000."
            )
            res = client.post(
                "/api/v1/meetings/projects",
                headers=headers,
                json={
                    "name": "Test GreenHomes Portal",
                    "client_name": "GreenHomes Alliance",
                    "budget_cap": 22000,
                    "transcript_text": initial_transcript,
                },
            )
            assert res.status_code == 201
            data = res.json()
            assert len(data["agent_trace"]) == 6
            assert len(data["deliverables"]["task_breakdown"]) >= 5
            pid = data["project_id"]
            v1_id = data["version_id"]

            # Follow-up meeting dropping CSLB and adding Rebate Calculator + Twilio SMS
            followup_transcript = (
                "Follow-up: We are dropping the nightly California CSLB license verification API and using manual PDF upload. "
                "We are adding a custom Federal IRA Rebate Calculator widget and automated Twilio SMS alerts for urgent leads. "
                "Keep membership tiers, CSV import, radius search, Stripe billing, SSL, and HubSpot sync."
            )
            f_res = client.post(
                f"/api/v1/meetings/projects/{pid}/followup",
                headers=headers,
                json={"transcript_text": followup_transcript},
            )
            assert f_res.status_code == 201
            f_data = f_res.json()
            assert f_data["label"] == "v2.0"
            cr = f_data["change_report"]
            assert any("Rebate Calculator" in r for r in cr["newly_requested_requirements"])
            assert any("CSLB" in r or "License Verification" in r for r in cr["removed_requirements"])
            v2_id = f_data["version_id"]

            # Approve v2.0
            app_res = client.post(
                f"/api/v1/meetings/projects/{pid}/versions/{v2_id}/approve",
                headers=headers,
                json={"status": "approved", "reviewer": "Lead Architect", "notes": "Approved with phased rebate widget"},
            )
            assert app_res.status_code == 200
            assert app_res.json()["approval_status"] == "approved"

            # Export PDF and DOCX
            pdf_res = client.get(f"/api/v1/meetings/projects/{pid}/versions/{v1_id}/export/pdf", headers=headers)
            assert pdf_res.status_code == 200
            assert pdf_res.content[:4] == b"%PDF"

            docx_res = client.get(f"/api/v1/meetings/projects/{pid}/versions/{v2_id}/export/docx", headers=headers)
            assert docx_res.status_code == 200
            assert docx_res.content[:2] == b"PK"
