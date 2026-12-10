"""FastAPI routes for Knowledge Brain (Task 1)."""

import hmac
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.security import create_access_token, require_auth
from app.database.models import (
    Article,
    ArticleChangeLog,
    ArticleImage,
    ConversationTurn,
    CrawlSyncHistory,
    KnowledgeChunk,
    KnowledgeFeedback,
    KnowledgeReviewTask,
)
from app.database.session import get_db
from app.models.schemas import (
    ArticleSummary,
    ExpertAnswerRequest,
    KnowledgeFeedbackRequest,
    KnowledgeQueryRequest,
    KnowledgeQueryResponse,
    LoginRequest,
    LoginResponse,
    ReviewTaskOut,
    StatusResponse,
    SyncRequest,
)
from app.services.knowledge_service import (
    answer_knowledge_query,
    record_feedback,
    run_sync,
    stream_knowledge_query,
    submit_expert_answer,
)

router = APIRouter()


@router.get("/health")
def health_check():
    return {"status": "ok", "service": "knowledge-brain"}


@router.post("/api/v1/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest, settings: Settings = Depends(get_settings)):
    email_ok = hmac.compare_digest(payload.email.strip().lower(), settings.demo_user_email.lower())
    pass_ok = hmac.compare_digest(payload.password, settings.demo_user_password)
    if not (email_ok and pass_ok):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    token = create_access_token(subject=settings.demo_user_email, role="admin", settings=settings)
    return LoginResponse(access_token=token, email=settings.demo_user_email, role="admin")


@router.post("/api/v1/knowledge/query", response_model=KnowledgeQueryResponse, dependencies=[Depends(require_auth)])
async def query_knowledge(
    req: KnowledgeQueryRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    return await answer_knowledge_query(db, settings, req)


@router.post("/api/v1/knowledge/query/stream", dependencies=[Depends(require_auth)])
async def query_knowledge_stream(
    req: KnowledgeQueryRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    return StreamingResponse(
        stream_knowledge_query(db, settings, req),
        media_type="text/event-stream",
    )


@router.post("/api/v1/knowledge/feedback", dependencies=[Depends(require_auth)])
def submit_feedback(req: KnowledgeFeedbackRequest, db: Session = Depends(get_db)):
    fb = record_feedback(db, req)
    return {"id": fb.id, "rating": fb.rating, "created_at": fb.created_at}


@router.get("/api/v1/knowledge/feedback", dependencies=[Depends(require_auth)])
def list_feedback(db: Session = Depends(get_db)):
    rows = db.execute(select(KnowledgeFeedback).order_by(KnowledgeFeedback.created_at.desc()).limit(50)).scalars().all()
    return [
        {
            "id": r.id,
            "session_id": r.session_id,
            "query": r.query,
            "rating": r.rating,
            "comment": r.comment,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/api/v1/knowledge/expert-answer", dependencies=[Depends(require_auth)])
async def post_expert_answer(
    req: ExpertAnswerRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    try:
        return await submit_expert_answer(db, settings, req)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/api/v1/knowledge/articles", dependencies=[Depends(require_auth)])
def list_articles(
    search: Optional[str] = Query(default=None, max_length=200),
    category: Optional[str] = Query(default=None, max_length=128),
    include_inactive: bool = False,
    db: Session = Depends(get_db),
):
    stmt = select(Article).order_by(Article.updated_at.desc())
    if not include_inactive:
        stmt = stmt.where(Article.is_active.is_(True))
    if category:
        stmt = stmt.where(Article.category == category)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where((Article.title.ilike(like)) | (Article.content.ilike(like)))

    articles = db.execute(stmt).scalars().all()
    items = []
    for art in articles:
        img_count = db.execute(select(func.count(ArticleImage.id)).where(ArticleImage.article_id == art.id)).scalar_one()
        chunk_count = db.execute(
            select(func.count(KnowledgeChunk.id)).where(KnowledgeChunk.article_id == art.id, KnowledgeChunk.is_active.is_(True))
        ).scalar_one()
        items.append(
            ArticleSummary(
                id=art.id,
                url=art.url,
                title=art.title,
                category=art.category,
                headings=art.headings or [],
                source_type=art.source_type,
                is_active=art.is_active,
                image_count=int(img_count or 0),
                chunk_count=int(chunk_count or 0),
                updated_at=art.updated_at,
            )
        )
    return {"articles": items, "total": len(items)}


@router.get("/api/v1/knowledge/status", response_model=StatusResponse, dependencies=[Depends(require_auth)])
def get_status(db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    active_articles = db.execute(select(func.count(Article.id)).where(Article.is_active.is_(True))).scalar_one()
    active_chunks = db.execute(select(func.count(KnowledgeChunk.id)).where(KnowledgeChunk.is_active.is_(True))).scalar_one()
    pending_reviews = db.execute(
        select(func.count(KnowledgeReviewTask.id)).where(KnowledgeReviewTask.status == "pending")
    ).scalar_one()
    latest_sync = db.execute(select(CrawlSyncHistory).order_by(CrawlSyncHistory.started_at.desc()).limit(1)).scalar_one_or_none()

    last_sync_dict = None
    if latest_sync:
        last_sync_dict = {
            "id": latest_sync.id,
            "mode": latest_sync.mode,
            "status": latest_sync.status,
            "total_discovered": latest_sync.total_discovered,
            "added": latest_sync.added_count,
            "updated": latest_sync.updated_count,
            "deleted": latest_sync.deleted_count,
            "unchanged": latest_sync.unchanged_count,
            "errors": latest_sync.error_count,
            "started_at": latest_sync.started_at,
            "completed_at": latest_sync.completed_at,
            "notes": latest_sync.notes,
        }

    return StatusResponse(
        service="knowledge-brain",
        status="healthy",
        ai_mode="live" if settings.is_live_ai else "mock",
        primary_model=settings.claude_model if settings.is_live_ai else "mock-rag-grounded",
        secondary_model=settings.claude_secondary_model,
        database_dialect=db.bind.dialect.name if db.bind is not None else "unknown",
        active_articles=int(active_articles or 0),
        active_chunks=int(active_chunks or 0),
        pending_reviews=int(pending_reviews or 0),
        last_sync=last_sync_dict,
        scheduler_enabled=settings.sync_schedule_enabled,
        scheduler_cron=f"{settings.sync_cron_hour:02d}:{settings.sync_cron_minute:02d} UTC daily",
    )


@router.post("/api/v1/knowledge/sync", dependencies=[Depends(require_auth)])
async def trigger_sync(
    req: SyncRequest = SyncRequest(),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    sync = await run_sync(db, settings, req)
    return {
        "sync_id": sync.id,
        "mode": sync.mode,
        "status": sync.status,
        "total_discovered": sync.total_discovered,
        "added": sync.added_count,
        "updated": sync.updated_count,
        "deleted": sync.deleted_count,
        "unchanged": sync.unchanged_count,
        "errors": sync.error_count,
        "notes": sync.notes,
    }


@router.get("/api/v1/knowledge/sync/history", dependencies=[Depends(require_auth)])
def get_sync_history(db: Session = Depends(get_db)):
    syncs = db.execute(select(CrawlSyncHistory).order_by(CrawlSyncHistory.started_at.desc()).limit(25)).scalars().all()
    changes = db.execute(select(ArticleChangeLog).order_by(ArticleChangeLog.recorded_at.desc()).limit(50)).scalars().all()
    return {
        "syncs": [
            {
                "id": s.id,
                "mode": s.mode,
                "status": s.status,
                "sitemap_url": s.sitemap_url,
                "total_discovered": s.total_discovered,
                "added": s.added_count,
                "updated": s.updated_count,
                "deleted": s.deleted_count,
                "unchanged": s.unchanged_count,
                "errors": s.error_count,
                "notes": s.notes,
                "started_at": s.started_at,
                "completed_at": s.completed_at,
            }
            for s in syncs
        ],
        "recent_changes": [
            {
                "id": c.id,
                "sync_id": c.sync_id,
                "article_url": c.article_url,
                "change_type": c.change_type,
                "details": c.details,
                "recorded_at": c.recorded_at,
            }
            for c in changes
        ],
    }


@router.get("/api/v1/knowledge/reviews", dependencies=[Depends(require_auth)])
def list_reviews(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
):
    stmt = select(KnowledgeReviewTask).order_by(KnowledgeReviewTask.created_at.desc())
    if status_filter:
        stmt = stmt.where(KnowledgeReviewTask.status == status_filter)
    rows = db.execute(stmt).scalars().all()
    return {
        "reviews": [
            ReviewTaskOut(
                id=r.id,
                question=r.question,
                reason=r.reason,
                status=r.status,
                expert_answer=r.expert_answer,
                expert_name=r.expert_name,
                created_article_id=r.created_article_id,
                created_at=r.created_at,
                resolved_at=r.resolved_at,
            )
            for r in rows
        ]
    }


@router.get("/api/v1/knowledge/conversations/{session_id}", dependencies=[Depends(require_auth)])
def get_conversation_history(session_id: str, db: Session = Depends(get_db)):
    rows = db.execute(
        select(ConversationTurn)
        .where(ConversationTurn.session_id == session_id)
        .order_by(ConversationTurn.created_at.asc())
    ).scalars().all()
    return {
        "session_id": session_id,
        "turns": [
            {
                "id": t.id,
                "query": t.query,
                "answer": t.answer,
                "citations": t.citations,
                "confidence": t.confidence,
                "insufficient_evidence": t.insufficient_evidence,
                "model_used": t.model_used,
                "simulated": t.simulated,
                "created_at": t.created_at,
            }
            for t in rows
        ],
    }
