"""Core orchestration for Knowledge Brain ingestion, sync diffing, RAG query, and human review."""

import json
from pathlib import Path
import time
from typing import Any, AsyncGenerator, Dict, List, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.crawler.sitemap_crawler import PoliteSitemapCrawler
from app.database.models import (
    Article,
    ArticleChangeLog,
    ArticleImage,
    ConversationTurn,
    CrawlSyncHistory,
    KnowledgeChunk,
    KnowledgeFeedback,
    KnowledgeReviewTask,
    utc_now,
)
from app.ingestion.chunker import compute_content_hash, embed_text, semantic_chunk_article
from app.models.schemas import (
    ExpertAnswerRequest,
    KnowledgeFeedbackRequest,
    KnowledgeQueryRequest,
    SyncRequest,
)
from app.multimodal.vision import describe_article_image
from app.retrieval.vector_store import retrieve_relevant_chunks
from app.services.ai_provider import KnowledgeAnswerGenerator


async def upsert_article_with_chunks(
    db: Session,
    settings: Settings,
    payload: Dict[str, Any],
    source_type: str,
) -> str:
    """Insert or update an article if its content hash changed. Returns added|updated|unchanged."""
    url = str(payload["url"])
    title = str(payload["title"])
    category = str(payload.get("category") or "General")
    headings = list(payload.get("headings") or [])
    content = str(payload["content"])
    content_hash = compute_content_hash(title, category, content, headings)

    existing = db.execute(select(Article).where(Article.url == url)).scalar_one_or_none()
    if existing and existing.content_hash == content_hash and existing.is_active:
        return "unchanged"

    image_descriptions: List[str] = []
    image_records: List[Dict[str, Any]] = []
    for img in payload.get("images", []):
        desc, model_used, simulated = await describe_article_image(
            image_url=str(img["url"]),
            alt_text=str(img.get("alt") or ""),
            article_title=title,
            settings=settings,
            precomputed_description=str(img.get("description") or ""),
        )
        image_descriptions.append(desc)
        image_records.append({
            "image_url": str(img["url"]),
            "alt_text": str(img.get("alt") or ""),
            "description": desc,
            "multimodal_model": model_used,
            "simulated": simulated,
        })

    if existing is None:
        article = Article(
            url=url,
            title=title,
            category=category,
            headings=headings,
            content=content,
            content_hash=content_hash,
            source_type=source_type,
            is_active=True,
            source_updated_at=payload.get("updated_at"),
        )
        db.add(article)
        db.flush()
        change_state = "added"
    else:
        article = existing
        article.title = title
        article.category = category
        article.headings = headings
        article.content = content
        article.content_hash = content_hash
        article.source_type = source_type
        article.is_active = True
        article.source_updated_at = payload.get("updated_at")
        article.updated_at = utc_now()
        # Replace old chunks and images cleanly
        for ch in list(article.chunks):
            db.delete(ch)
        for im in list(article.images):
            db.delete(im)
        db.flush()
        change_state = "updated"

    for im_rec in image_records:
        db.add(ArticleImage(article_id=article.id, **im_rec))

    raw_chunks = semantic_chunk_article(
        title=title,
        category=category,
        url=url,
        content=content,
        headings=headings,
        image_descriptions=image_descriptions,
    )
    for idx, (heading, chunk_text) in enumerate(raw_chunks):
        db.add(
            KnowledgeChunk(
                article_id=article.id,
                chunk_index=idx,
                heading=heading[:250],
                chunk_text=chunk_text,
                metadata_json={
                    "title": title,
                    "url": url,
                    "category": category,
                    "heading": heading,
                    "source_type": source_type,
                    "image_count": len(image_records),
                },
                embedding=embed_text(chunk_text),
                is_active=True,
            )
        )
    return change_state


async def ensure_seed_loaded(db: Session, settings: Settings) -> int:
    """Load offline sample Brilliant Directories articles if the KB has zero active articles."""
    count = db.execute(select(func.count(Article.id))).scalar_one()
    if count and count > 0:
        return 0
    seed_path = Path(settings.seed_dataset_path)
    if not seed_path.exists():
        return 0
    data = json.loads(seed_path.read_text(encoding="utf-8"))
    sync = CrawlSyncHistory(
        mode="seed",
        status="running",
        sitemap_url=settings.crawl_sitemap_url,
        total_discovered=len(data.get("articles", [])),
        notes="Initial offline seed load from sample Brilliant Directories articles",
    )
    db.add(sync)
    db.flush()

    added = 0
    for art in data.get("articles", []):
        res = await upsert_article_with_chunks(db, settings, art, source_type="seed")
        if res == "added":
            added += 1
            db.add(ArticleChangeLog(sync_id=sync.id, article_url=art["url"], change_type="added", details=art["title"]))
    sync.added_count = added
    sync.status = "completed"
    sync.completed_at = utc_now()
    db.commit()
    return added


async def run_sync(db: Session, settings: Settings, req: SyncRequest) -> CrawlSyncHistory:
    """Execute seed sync or live sitemap crawl with incremental diffing and deletion detection."""
    if req.resume_sync_id:
        sync = db.execute(select(CrawlSyncHistory).where(CrawlSyncHistory.id == req.resume_sync_id)).scalar_one_or_none()
        if sync is None:
            sync = CrawlSyncHistory(mode=req.mode, status="running", sitemap_url=req.sitemap_url or settings.crawl_sitemap_url)
            db.add(sync)
    else:
        sync = CrawlSyncHistory(mode=req.mode, status="running", sitemap_url=req.sitemap_url or settings.crawl_sitemap_url)
        db.add(sync)
    db.flush()

    if req.mode == "seed":
        seed_path = Path(settings.seed_dataset_path)
        if not seed_path.exists():
            sync.status = "failed"
            sync.notes = f"Seed dataset not found at {seed_path}"
            sync.completed_at = utc_now()
            db.commit()
            return sync

        data = json.loads(seed_path.read_text(encoding="utf-8"))
        articles = data.get("articles", [])
        sync.total_discovered = len(articles)
        for art in articles:
            state = await upsert_article_with_chunks(db, settings, art, source_type="seed")
            if state == "added":
                sync.added_count += 1
                db.add(ArticleChangeLog(sync_id=sync.id, article_url=art["url"], change_type="added", details=art["title"]))
            elif state == "updated":
                sync.updated_count += 1
                db.add(ArticleChangeLog(sync_id=sync.id, article_url=art["url"], change_type="updated", details=art["title"]))
            else:
                sync.unchanged_count += 1
        sync.status = "completed"
        sync.notes = "Seed articles synchronized."
        sync.completed_at = utc_now()
        db.commit()
        return sync

    # Live sitemap crawl
    crawler = PoliteSitemapCrawler(settings)
    checkpoints = list(sync.checkpoint_urls or [])

    def record_checkpoint(url: str) -> None:
        if url not in checkpoints:
            checkpoints.append(url)

    try:
        crawl_result = await crawler.crawl(
            sitemap_url=req.sitemap_url or settings.crawl_sitemap_url,
            max_articles=req.max_articles,
            already_processed=checkpoints,
            on_checkpoint=record_checkpoint,
        )
        sync.total_discovered = int(crawl_result["total_discovered"])  # type: ignore[arg-type]
        sync.checkpoint_urls = checkpoints
        crawled_articles: List[Dict[str, Any]] = crawl_result["articles"]  # type: ignore[assignment]
        errors: List[Dict[str, str]] = crawl_result["errors"]  # type: ignore[assignment]
        sync.error_count = len(errors)

        for art in crawled_articles:
            state = await upsert_article_with_chunks(db, settings, art, source_type="crawler")
            if state == "added":
                sync.added_count += 1
                db.add(ArticleChangeLog(sync_id=sync.id, article_url=str(art["url"]), change_type="added", details=str(art["title"])))
            elif state == "updated":
                sync.updated_count += 1
                db.add(ArticleChangeLog(sync_id=sync.id, article_url=str(art["url"]), change_type="updated", details=str(art["title"])))
            else:
                sync.unchanged_count += 1

        # Detect deleted articles among previously crawled articles if full sitemap scanned
        discovered_set = set(crawl_result["discovered_urls"])  # type: ignore[arg-type]
        if discovered_set and sync.total_discovered <= req.max_articles:
            active_crawled = db.execute(
                select(Article).where(Article.source_type == "crawler", Article.is_active.is_(True))
            ).scalars().all()
            for existing in active_crawled:
                if existing.url not in discovered_set:
                    existing.is_active = False
                    for ch in existing.chunks:
                        ch.is_active = False
                    sync.deleted_count += 1
                    db.add(
                        ArticleChangeLog(
                            sync_id=sync.id,
                            article_url=existing.url,
                            change_type="deleted",
                            details="Removed from sitemap; deactivated in active index.",
                        )
                    )

        sync.status = "partial" if errors and not crawled_articles else "completed"
        sync.notes = "; ".join(f"{e['url']}: {e['error']}" for e in errors[:5]) if errors else "Live sitemap sync complete."
    except Exception as exc:
        sync.status = "failed"
        sync.error_count += 1
        sync.notes = f"Sitemap sync failed: {exc}"
    sync.completed_at = utc_now()
    db.commit()
    return sync


async def answer_knowledge_query(
    db: Session,
    settings: Settings,
    req: KnowledgeQueryRequest,
) -> Dict[str, Any]:
    """Retrieve grounded chunks, run AI generation, log conversation, and create review task if needed."""
    start = time.perf_counter()
    retrieved = retrieve_relevant_chunks(db, query=req.query, top_k=req.top_k, category=req.category)

    history_rows = db.execute(
        select(ConversationTurn)
        .where(ConversationTurn.session_id == (req.session_id or "default"))
        .order_by(ConversationTurn.created_at.asc())
    ).scalars().all()
    history = [{"query": h.query, "answer": h.answer} for h in history_rows]

    gen = KnowledgeAnswerGenerator(settings)
    result = await gen.generate_answer(
        query=req.query,
        retrieved_chunks=retrieved,
        history=history,
        model_override=req.model_override,
    )

    citations = []
    if not result["insufficient_evidence"]:
        for item in retrieved:
            imgs: List[Dict[str, str]] = []
            if req.include_images:
                img_rows = db.execute(
                    select(ArticleImage).where(ArticleImage.article_id == item["article_id"])
                ).scalars().all()
                imgs = [{"url": im.image_url, "description": im.description} for im in img_rows]
            citations.append({
                "article_id": item["article_id"],
                "title": item["title"],
                "url": item["url"],
                "category": item["category"],
                "heading": item["heading"],
                "score": item["score"],
                "snippet": item["snippet"],
                "images": imgs,
            })

    review_task_id: Optional[str] = None
    if result["insufficient_evidence"]:
        review = KnowledgeReviewTask(
            question=req.query,
            reason="Low retrieval confidence or policy/security guard triggered",
            status="pending",
        )
        db.add(review)
        db.flush()
        review_task_id = review.id

    turn = ConversationTurn(
        session_id=req.session_id or "default",
        query=req.query,
        answer=result["answer"],
        citations=citations,
        confidence=result["confidence"],
        insufficient_evidence=result["insufficient_evidence"],
        model_used=result["model_used"],
        simulated=result["simulated"],
    )
    db.add(turn)
    db.commit()

    latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
    return {
        "answer": result["answer"],
        "citations": citations,
        "confidence": result["confidence"],
        "insufficient_evidence": result["insufficient_evidence"],
        "review_task_id": review_task_id,
        "model_used": result["model_used"],
        "simulated": result["simulated"],
        "latency_ms": latency_ms,
        "input_tokens": result.get("input_tokens", 0),
        "output_tokens": result.get("output_tokens", 0),
    }


async def stream_knowledge_query(
    db: Session,
    settings: Settings,
    req: KnowledgeQueryRequest,
) -> AsyncGenerator[str, None]:
    """Yield SSE events streaming tokens and final structured citation payload."""
    res = await answer_knowledge_query(db, settings, req)
    words = res["answer"].split(" ")
    for i in range(0, len(words), 4):
        chunk = " ".join(words[i : i + 4]) + (" " if i + 4 < len(words) else "")
        yield f"data: {json.dumps({'type': 'token', 'text': chunk})}\n\n"
    yield f"data: {json.dumps({'type': 'done', 'payload': res})}\n\n"


async def submit_expert_answer(
    db: Session,
    settings: Settings,
    req: ExpertAnswerRequest,
) -> Dict[str, Any]:
    """Store approved human expert answer in the active retrieval index and resolve review task."""
    review = db.execute(
        select(KnowledgeReviewTask).where(KnowledgeReviewTask.id == req.review_task_id)
    ).scalar_one_or_none()
    if review is None:
        raise ValueError("Review task not found")

    expert_url = f"https://knowledge.internal/expert-answers/{review.id}"
    await upsert_article_with_chunks(
        db,
        settings,
        payload={
            "url": expert_url,
            "title": req.title,
            "category": req.category,
            "headings": ["Question", "Verified Expert Answer"],
            "content": f"Question: {review.question}\nVerified Expert Answer: {req.expert_answer}",
            "images": [],
        },
        source_type="expert",
    )
    article = db.execute(select(Article).where(Article.url == expert_url)).scalar_one()

    review.status = "resolved"
    review.expert_answer = req.expert_answer
    review.expert_name = req.expert_name
    review.created_article_id = article.id
    review.resolved_at = utc_now()
    db.commit()

    return {
        "review_task_id": review.id,
        "status": review.status,
        "created_article_id": article.id,
        "article_url": article.url,
    }


def record_feedback(db: Session, req: KnowledgeFeedbackRequest) -> KnowledgeFeedback:
    fb = KnowledgeFeedback(
        session_id=req.session_id,
        query=req.query,
        rating=req.rating,
        comment=req.comment,
    )
    db.add(fb)
    db.commit()
    db.refresh(fb)
    return fb
