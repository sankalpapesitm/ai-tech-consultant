"""Meeting Intelligence FastAPI application entrypoint."""

from contextlib import asynccontextmanager
import logging
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, select

from app.api.routes import router
from app.core.config import get_settings
from app.database.models import Project, ProjectVersion
from app.database.session import Base, SessionLocal, engine
from app.agents.pipeline import MeetingOrchestrator
from app.knowledge_client.client import KnowledgeBrainClient

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")

settings = get_settings()


async def seed_initial_project() -> None:
    db = SessionLocal()
    try:
        count = db.execute(select(func.count(Project.id))).scalar_one()
        if count and count > 0:
            return
        sample_file = Path(settings.sample_meetings_dir) / "meeting_1_initial_directory_portal.txt"
        if not sample_file.exists():
            return
        transcript = sample_file.read_text(encoding="utf-8")
        project = Project(
            name="GreenHomes Sustainable Contractor Directory Portal",
            client_name="GreenHomes Alliance",
            client_email="schen@greenhomes.example",
            context="Initial scoping meeting loaded from synthetic sample dataset.",
            budget_cap=22000.0,
            current_version=1,
        )
        db.add(project)
        db.flush()
        orchestrator = MeetingOrchestrator(settings, KnowledgeBrainClient(settings))
        deliverables, reviewer, trace, model_used, simulated = await orchestrator.run(
            project.name, project.client_name, transcript, project.context, project.budget_cap
        )
        deliv = deliverables.model_dump()
        deliv["reviewer_report"] = reviewer.model_dump()
        db.add(
            ProjectVersion(
                project_id=project.id,
                version_number=1,
                label="v1.0",
                meeting_type="initial",
                transcript_text=transcript,
                agent_trace=[t.model_dump() for t in trace],
                deliverables=deliv,
                approval_status="pending_approval",
                model_used=model_used,
                simulated=simulated,
            )
        )
        db.commit()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    await seed_initial_project()
    yield


app = FastAPI(
    title="AI Tech Consultant — Meeting Intelligence API",
    version="1.0.0",
    description="Six-agent meeting transcript to Scope of Work, estimates, follow-up diffing, and PDF/DOCX export.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
