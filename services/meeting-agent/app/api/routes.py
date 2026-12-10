"""FastAPI routes for Meeting Intelligence (Task 3)."""

from io import BytesIO
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.security import require_auth
from app.database.models import Project, ProjectVersion, utc_now
from app.database.session import get_db
from app.agents.pipeline import MeetingOrchestrator
from app.exports.exporters import export_deliverables_docx, export_deliverables_pdf
from app.knowledge_client.client import KnowledgeBrainClient
from app.versioning.diff_engine import compare_scope_versions

router = APIRouter()


class CreateProjectRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=256)
    client_name: str = Field(..., min_length=2, max_length=256)
    client_email: str = Field(default="", max_length=256)
    context: str = Field(default="", max_length=4000)
    budget_cap: Optional[float] = Field(default=None, ge=0)
    transcript_text: str = Field(..., min_length=20, max_length=100000)
    model_override: Optional[str] = None


class FollowupRequest(BaseModel):
    transcript_text: str = Field(..., min_length=20, max_length=100000)
    model_override: Optional[str] = None


class ApproveVersionRequest(BaseModel):
    status: str = Field(default="approved", pattern="^(approved|rejected)$")
    reviewer: str = Field(default="Senior Solutions Architect", max_length=128)
    notes: str = Field(default="", max_length=1000)


def _extract_uploaded_text(filename: str, content: bytes, max_mb: int) -> str:
    if len(content) > max_mb * 1024 * 1024:
        raise HTTPException(status_code=400, detail=f"File exceeds {max_mb} MB limit")
    lower = filename.lower()
    if lower.endswith((".txt", ".md")):
        return content.decode("utf-8", errors="replace")
    if lower.endswith(".pdf"):
        reader = PdfReader(BytesIO(content))
        pages = [p.extract_text() or "" for p in reader.pages]
        text = "\n".join(pages).strip()
        if not text:
            raise HTTPException(status_code=400, detail="PDF contains no extractable text")
        return text
    raise HTTPException(status_code=400, detail="Unsupported transcript format. Upload .txt, .md, or .pdf")


@router.get("/health")
def health_check():
    return {"status": "ok", "service": "meeting-agent"}


@router.get("/api/v1/meetings/stats", dependencies=[Depends(require_auth)])
def get_stats(db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    project_count = db.execute(select(func.count(Project.id))).scalar_one()
    version_count = db.execute(select(func.count(ProjectVersion.id))).scalar_one()
    approved_count = db.execute(
        select(func.count(ProjectVersion.id)).where(ProjectVersion.approval_status == "approved")
    ).scalar_one()
    return {
        "projects": int(project_count or 0),
        "versions_generated": int(version_count or 0),
        "approved_proposals": int(approved_count or 0),
        "ai_mode": "live" if settings.is_live_ai else "mock",
        "rates": {
            "engineering": settings.hourly_rate_engineering,
            "architecture": settings.hourly_rate_architecture,
            "qa": settings.hourly_rate_qa,
            "pm": settings.hourly_rate_pm,
        },
    }


@router.get("/api/v1/meetings/samples", dependencies=[Depends(require_auth)])
def list_sample_transcripts(settings: Settings = Depends(get_settings)):
    sample_dir = Path(settings.sample_meetings_dir)
    if not sample_dir.exists():
        return {"samples": []}
    samples = []
    for f in sorted(sample_dir.iterdir()):
        if f.suffix.lower() in {".txt", ".md"}:
            samples.append({"filename": f.name, "content": f.read_text(encoding="utf-8")})
    return {"samples": samples}


@router.get("/api/v1/meetings/projects", dependencies=[Depends(require_auth)])
def list_projects(db: Session = Depends(get_db)):
    projects = db.execute(select(Project).order_by(Project.updated_at.desc())).scalars().all()
    return {
        "projects": [
            {
                "id": p.id,
                "name": p.name,
                "client_name": p.client_name,
                "client_email": p.client_email,
                "context": p.context,
                "budget_cap": p.budget_cap,
                "current_version": p.current_version,
                "created_at": p.created_at,
                "updated_at": p.updated_at,
                "versions": [
                    {
                        "id": v.id,
                        "version_number": v.version_number,
                        "label": v.label,
                        "meeting_type": v.meeting_type,
                        "approval_status": v.approval_status,
                        "model_used": v.model_used,
                        "simulated": v.simulated,
                        "created_at": v.created_at,
                    }
                    for v in p.versions
                ],
            }
            for p in projects
        ]
    }


@router.get("/api/v1/meetings/projects/{project_id}", dependencies=[Depends(require_auth)])
def get_project(project_id: str, db: Session = Depends(get_db)):
    project = db.execute(select(Project).where(Project.id == project_id)).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return {
        "id": project.id,
        "name": project.name,
        "client_name": project.client_name,
        "client_email": project.client_email,
        "context": project.context,
        "budget_cap": project.budget_cap,
        "current_version": project.current_version,
        "versions": [
            {
                "id": v.id,
                "version_number": v.version_number,
                "label": v.label,
                "meeting_type": v.meeting_type,
                "transcript_text": v.transcript_text,
                "agent_trace": v.agent_trace,
                "deliverables": v.deliverables,
                "change_report": v.change_report,
                "approval_status": v.approval_status,
                "approved_by": v.approved_by,
                "approval_notes": v.approval_notes,
                "model_used": v.model_used,
                "simulated": v.simulated,
                "created_at": v.created_at,
                "approved_at": v.approved_at,
            }
            for v in project.versions
        ],
    }


@router.post("/api/v1/meetings/projects", status_code=201, dependencies=[Depends(require_auth)])
async def create_project(
    payload: CreateProjectRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    project = Project(
        name=payload.name,
        client_name=payload.client_name,
        client_email=payload.client_email,
        context=payload.context,
        budget_cap=payload.budget_cap,
        current_version=1,
    )
    db.add(project)
    db.flush()

    orchestrator = MeetingOrchestrator(settings, KnowledgeBrainClient(settings))
    deliverables, reviewer, trace, model_used, simulated = await orchestrator.run(
        project_name=payload.name,
        client_name=payload.client_name,
        transcript=payload.transcript_text,
        context=payload.context,
        budget_cap=payload.budget_cap,
        model_override=payload.model_override,
    )

    deliv_dict = deliverables.model_dump()
    deliv_dict["reviewer_report"] = reviewer.model_dump()

    version = ProjectVersion(
        project_id=project.id,
        version_number=1,
        label="v1.0",
        meeting_type="initial",
        transcript_text=payload.transcript_text,
        agent_trace=[t.model_dump() for t in trace],
        deliverables=deliv_dict,
        approval_status="pending_approval",
        model_used=model_used,
        simulated=simulated,
    )
    db.add(version)
    db.commit()
    db.refresh(project)
    db.refresh(version)

    return {"project_id": project.id, "version_id": version.id, "label": version.label, "deliverables": deliv_dict, "agent_trace": version.agent_trace}


@router.post("/api/v1/meetings/projects/upload", status_code=201, dependencies=[Depends(require_auth)])
async def create_project_from_upload(
    name: str = Form(...),
    client_name: str = Form(...),
    client_email: str = Form(""),
    context: str = Form(""),
    budget_cap: Optional[float] = Form(None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    raw = await file.read()
    transcript = _extract_uploaded_text(file.filename or "transcript.txt", raw, settings.max_upload_size_mb)
    req = CreateProjectRequest(
        name=name,
        client_name=client_name,
        client_email=client_email,
        context=context,
        budget_cap=budget_cap,
        transcript_text=transcript,
    )
    return await create_project(req, db, settings)


@router.post("/api/v1/meetings/projects/{project_id}/followup", status_code=201, dependencies=[Depends(require_auth)])
async def process_followup(
    project_id: str,
    payload: FollowupRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    project = db.execute(select(Project).where(Project.id == project_id)).scalar_one_or_none()
    if not project or not project.versions:
        raise HTTPException(status_code=404, detail="Project or baseline version not found")

    prev_version = project.versions[-1]
    next_num = prev_version.version_number + 1
    next_label = f"v{next_num}.0"

    orchestrator = MeetingOrchestrator(settings, KnowledgeBrainClient(settings))
    deliverables, reviewer, trace, model_used, simulated = await orchestrator.run(
        project_name=project.name,
        client_name=project.client_name,
        transcript=payload.transcript_text,
        context=project.context,
        budget_cap=project.budget_cap,
        model_override=payload.model_override,
    )
    deliv_dict = deliverables.model_dump()
    deliv_dict["reviewer_report"] = reviewer.model_dump()

    change_report = compare_scope_versions(
        previous_label=prev_version.label,
        prev_deliverables=prev_version.deliverables,
        new_label=next_label,
        new_deliverables=deliv_dict,
    ).model_dump()

    new_version = ProjectVersion(
        project_id=project.id,
        version_number=next_num,
        label=next_label,
        meeting_type="followup",
        transcript_text=payload.transcript_text,
        agent_trace=[t.model_dump() for t in trace],
        deliverables=deliv_dict,
        change_report=change_report,
        approval_status="pending_approval",
        model_used=model_used,
        simulated=simulated,
    )
    project.current_version = next_num
    project.updated_at = utc_now()
    db.add(new_version)
    db.commit()
    db.refresh(new_version)

    return {
        "project_id": project.id,
        "version_id": new_version.id,
        "label": new_version.label,
        "change_report": change_report,
        "deliverables": deliv_dict,
        "agent_trace": new_version.agent_trace,
    }


@router.post("/api/v1/meetings/projects/{project_id}/followup/upload", status_code=201, dependencies=[Depends(require_auth)])
async def process_followup_upload(
    project_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    raw = await file.read()
    transcript = _extract_uploaded_text(file.filename or "followup.txt", raw, settings.max_upload_size_mb)
    return await process_followup(project_id, FollowupRequest(transcript_text=transcript), db, settings)


@router.post("/api/v1/meetings/projects/{project_id}/versions/{version_id}/approve", dependencies=[Depends(require_auth)])
def approve_version(
    project_id: str,
    version_id: str,
    payload: ApproveVersionRequest,
    db: Session = Depends(get_db),
):
    version = db.execute(
        select(ProjectVersion).where(ProjectVersion.project_id == project_id, ProjectVersion.id == version_id)
    ).scalar_one_or_none()
    if not version:
        raise HTTPException(status_code=404, detail="Project version not found")
    version.approval_status = payload.status
    version.approved_by = payload.reviewer
    version.approval_notes = payload.notes
    version.approved_at = utc_now()
    db.commit()
    return {"version_id": version.id, "label": version.label, "approval_status": version.approval_status}


@router.get("/api/v1/meetings/projects/{project_id}/versions/{version_id}/export/pdf", dependencies=[Depends(require_auth)])
def export_pdf(project_id: str, version_id: str, db: Session = Depends(get_db)):
    project = db.execute(select(Project).where(Project.id == project_id)).scalar_one_or_none()
    version = db.execute(
        select(ProjectVersion).where(ProjectVersion.project_id == project_id, ProjectVersion.id == version_id)
    ).scalar_one_or_none()
    if not project or not version:
        raise HTTPException(status_code=404, detail="Project or version not found")
    pdf_bytes = export_deliverables_pdf(
        project.name, project.client_name, version.label, version.deliverables, version.change_report
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{project.name[:30]}-{version.label}.pdf"'},
    )


@router.get("/api/v1/meetings/projects/{project_id}/versions/{version_id}/export/docx", dependencies=[Depends(require_auth)])
def export_docx(project_id: str, version_id: str, db: Session = Depends(get_db)):
    project = db.execute(select(Project).where(Project.id == project_id)).scalar_one_or_none()
    version = db.execute(
        select(ProjectVersion).where(ProjectVersion.project_id == project_id, ProjectVersion.id == version_id)
    ).scalar_one_or_none()
    if not project or not version:
        raise HTTPException(status_code=404, detail="Project or version not found")
    docx_bytes = export_deliverables_docx(
        project.name, project.client_name, version.label, version.deliverables, version.change_report
    )
    return Response(
        content=docx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f'attachment; filename="{project.name[:30]}-{version.label}.docx"'},
    )
