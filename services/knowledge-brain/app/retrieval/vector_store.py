"""Hybrid vector + lexical retrieval supporting PostgreSQL pgvector and local SQLite."""

from typing import Any, Dict, List, Optional
import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.models import Article, KnowledgeChunk
from app.ingestion.chunker import embed_text, tokenize


def _cosine_similarity(a: List[float], b: List[float]) -> float:
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom == 0.0:
        return 0.0
    return float(np.dot(va, vb) / denom)


def _lexical_overlap_score(query: str, text: str, title: str) -> float:
    q_tokens = set(tokenize(query))
    if not q_tokens:
        return 0.0
    doc_tokens = set(tokenize(text))
    title_tokens = set(tokenize(title))
    body_overlap = len(q_tokens & doc_tokens) / len(q_tokens)
    title_overlap = len(q_tokens & title_tokens) / len(q_tokens)
    return min(1.0, 0.65 * body_overlap + 0.35 * title_overlap)


def retrieve_relevant_chunks(
    db: Session,
    query: str,
    top_k: int = 5,
    category: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Retrieve and rank active chunks using pgvector (Postgres) or cosine similarity (SQLite)."""
    q_vec = embed_text(query)
    dialect_name = db.bind.dialect.name if db.bind is not None else "sqlite"

    stmt = (
        select(KnowledgeChunk, Article)
        .join(Article, KnowledgeChunk.article_id == Article.id)
        .where(KnowledgeChunk.is_active.is_(True), Article.is_active.is_(True))
    )
    if category:
        stmt = stmt.where(Article.category == category)

    candidates: List[Dict[str, Any]] = []

    if dialect_name == "postgresql":
        # Push nearest-neighbor ordering into pgvector before hybrid re-ranking
        distance_expr = KnowledgeChunk.embedding.cosine_distance(q_vec)
        pg_stmt = stmt.add_columns(distance_expr.label("distance")).order_by(distance_expr).limit(max(top_k * 4, 20))
        rows = db.execute(pg_stmt).all()
        for chunk, article, distance in rows:
            vec_sim = max(0.0, 1.0 - float(distance))
            lex_sim = _lexical_overlap_score(query, chunk.chunk_text, article.title)
            combined = 0.62 * vec_sim + 0.38 * lex_sim
            candidates.append({
                "chunk_id": chunk.id,
                "article_id": article.id,
                "title": article.title,
                "url": article.url,
                "category": article.category,
                "heading": chunk.heading,
                "snippet": chunk.chunk_text,
                "metadata": chunk.metadata_json,
                "vector_score": round(vec_sim, 4),
                "lexical_score": round(lex_sim, 4),
                "score": round(combined, 4),
            })
    else:
        rows = db.execute(stmt).all()
        for chunk, article in rows:
            vec_sim = max(0.0, _cosine_similarity(q_vec, chunk.embedding))
            lex_sim = _lexical_overlap_score(query, chunk.chunk_text, article.title)
            combined = 0.62 * vec_sim + 0.38 * lex_sim
            candidates.append({
                "chunk_id": chunk.id,
                "article_id": article.id,
                "title": article.title,
                "url": article.url,
                "category": article.category,
                "heading": chunk.heading,
                "snippet": chunk.chunk_text,
                "metadata": chunk.metadata_json,
                "vector_score": round(vec_sim, 4),
                "lexical_score": round(lex_sim, 4),
                "score": round(combined, 4),
            })

    candidates.sort(key=lambda c: c["score"], reverse=True)

    # Deduplicate heavily overlapping chunks from the same article while keeping best evidence
    selected: List[Dict[str, Any]] = []
    per_article_counts: Dict[str, int] = {}
    for item in candidates:
        aid = item["article_id"]
        if per_article_counts.get(aid, 0) >= 2:
            continue
        per_article_counts[aid] = per_article_counts.get(aid, 0) + 1
        selected.append(item)
        if len(selected) >= top_k:
            break
    return selected
