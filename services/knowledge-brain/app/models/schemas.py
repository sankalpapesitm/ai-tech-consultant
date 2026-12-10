"""Pydantic schemas for Knowledge Brain API."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=256)
    password: str = Field(..., min_length=3, max_length=256)


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    email: str
    role: str


class KnowledgeQueryRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=2000)
    top_k: int = Field(default=5, ge=1, le=20)
    category: Optional[str] = Field(default=None, max_length=128)
    session_id: Optional[str] = Field(default="default", max_length=128)
    include_images: bool = True
    model_override: Optional[str] = Field(default=None, max_length=128)


class CitationItem(BaseModel):
    article_id: str
    title: str
    url: str
    category: str
    heading: str = ""
    score: float
    snippet: str
    images: List[Dict[str, str]] = Field(default_factory=list)


class KnowledgeQueryResponse(BaseModel):
    answer: str
    citations: List[CitationItem]
    confidence: float
    insufficient_evidence: bool
    review_task_id: Optional[str] = None
    model_used: str
    simulated: bool
    latency_ms: float
    input_tokens: int = 0
    output_tokens: int = 0


class KnowledgeFeedbackRequest(BaseModel):
    session_id: Optional[str] = None
    query: str = Field(..., min_length=2, max_length=2000)
    rating: str = Field(..., pattern="^(helpful|unhelpful)$")
    comment: str = Field(default="", max_length=1000)


class ExpertAnswerRequest(BaseModel):
    review_task_id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=3, max_length=300)
    category: str = Field(default="Expert Verified", max_length=128)
    expert_answer: str = Field(..., min_length=10, max_length=8000)
    expert_name: str = Field(default="Senior Consultant", max_length=128)


class SyncRequest(BaseModel):
    mode: str = Field(default="seed", pattern="^(seed|live_sitemap)$")
    sitemap_url: Optional[str] = None
    max_articles: int = Field(default=25, ge=1, le=200)
    resume_sync_id: Optional[str] = None


class ArticleSummary(BaseModel):
    id: str
    url: str
    title: str
    category: str
    headings: List[str]
    source_type: str
    is_active: bool
    image_count: int = 0
    chunk_count: int = 0
    updated_at: datetime


class ReviewTaskOut(BaseModel):
    id: str
    question: str
    reason: str
    status: str
    expert_answer: Optional[str] = None
    expert_name: Optional[str] = None
    created_article_id: Optional[str] = None
    created_at: datetime
    resolved_at: Optional[datetime] = None


class StatusResponse(BaseModel):
    service: str
    status: str
    ai_mode: str
    primary_model: str
    secondary_model: str
    database_dialect: str
    active_articles: int
    active_chunks: int
    pending_reviews: int
    last_sync: Optional[Dict[str, Any]] = None
    scheduler_enabled: bool
    scheduler_cron: str
