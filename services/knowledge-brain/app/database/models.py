"""SQLAlchemy ORM models for Knowledge Brain."""

from datetime import datetime, timezone
from typing import List, Optional
import uuid

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base, EmbeddingType


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


class Article(Base):
    __tablename__ = "kb_articles"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    url: Mapped[str] = mapped_column(String(1024), unique=True, index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(512), nullable=False)
    category: Mapped[str] = mapped_column(String(128), index=True, default="General")
    headings: Mapped[List[str]] = mapped_column(JSON, default=list)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), default="crawler")  # crawler | seed | expert
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    source_updated_at: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)

    chunks: Mapped[List["KnowledgeChunk"]] = relationship(
        back_populates="article", cascade="all, delete-orphan"
    )
    images: Mapped[List["ArticleImage"]] = relationship(
        back_populates="article", cascade="all, delete-orphan"
    )


class ArticleImage(Base):
    __tablename__ = "kb_article_images"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    article_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("kb_articles.id", ondelete="CASCADE"), index=True
    )
    image_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    alt_text: Mapped[str] = mapped_column(String(512), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    multimodal_model: Mapped[str] = mapped_column(String(128), default="mock-vision")
    simulated: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    article: Mapped["Article"] = relationship(back_populates="images")


class KnowledgeChunk(Base):
    __tablename__ = "kb_chunks"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    article_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("kb_articles.id", ondelete="CASCADE"), index=True
    )
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    heading: Mapped[str] = mapped_column(String(256), default="")
    chunk_text: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_json: Mapped[dict] = mapped_column(JSON, default=dict)
    embedding: Mapped[List[float]] = mapped_column(EmbeddingType(), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    article: Mapped["Article"] = relationship(back_populates="chunks")


class CrawlSyncHistory(Base):
    __tablename__ = "kb_sync_history"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    mode: Mapped[str] = mapped_column(String(32), default="seed")  # live_sitemap | seed
    status: Mapped[str] = mapped_column(String(32), default="running")  # running | completed | partial | failed
    sitemap_url: Mapped[str] = mapped_column(String(1024), default="")
    total_discovered: Mapped[int] = mapped_column(Integer, default=0)
    added_count: Mapped[int] = mapped_column(Integer, default=0)
    updated_count: Mapped[int] = mapped_column(Integer, default=0)
    deleted_count: Mapped[int] = mapped_column(Integer, default=0)
    unchanged_count: Mapped[int] = mapped_column(Integer, default=0)
    error_count: Mapped[int] = mapped_column(Integer, default=0)
    checkpoint_urls: Mapped[List[str]] = mapped_column(JSON, default=list)
    notes: Mapped[str] = mapped_column(Text, default="")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class ArticleChangeLog(Base):
    __tablename__ = "kb_article_change_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    sync_id: Mapped[str] = mapped_column(String(64), index=True)
    article_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    change_type: Mapped[str] = mapped_column(String(32), nullable=False)  # added | updated | deleted
    details: Mapped[str] = mapped_column(Text, default="")
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class ConversationTurn(Base):
    __tablename__ = "kb_conversation_turns"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    session_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    query: Mapped[str] = mapped_column(Text, nullable=False)
    answer: Mapped[str] = mapped_column(Text, nullable=False)
    citations: Mapped[List[dict]] = mapped_column(JSON, default=list)
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    insufficient_evidence: Mapped[bool] = mapped_column(Boolean, default=False)
    model_used: Mapped[str] = mapped_column(String(128), default="mock")
    simulated: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class KnowledgeReviewTask(Base):
    __tablename__ = "kb_review_tasks"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    question: Mapped[str] = mapped_column(Text, nullable=False)
    reason: Mapped[str] = mapped_column(String(256), default="Insufficient evidence in indexed articles")
    status: Mapped[str] = mapped_column(String(32), default="pending", index=True)  # pending | resolved
    expert_answer: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    expert_name: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    created_article_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class KnowledgeFeedback(Base):
    __tablename__ = "kb_feedback"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    session_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    query: Mapped[str] = mapped_column(Text, nullable=False)
    rating: Mapped[str] = mapped_column(String(32), nullable=False)  # helpful | unhelpful
    comment: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
