"""Text cleaning, HTML article parsing, semantic chunking, and 384-d embeddings."""

import hashlib
import math
import re
from typing import Any, Dict, List, Tuple
from urllib.parse import urljoin

from bs4 import BeautifulSoup
import numpy as np

from app.database.session import EMBEDDING_DIM


STOP_WORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "he",
    "in", "is", "it", "its", "of", "on", "that", "the", "to", "was", "were", "will",
    "with", "you", "your", "can", "how", "what", "when", "where", "which", "this",
}


def clean_text(text: str) -> str:
    """Normalize whitespace and strip control characters."""
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", text)
    return " ".join(text.split()).strip()


def compute_content_hash(title: str, category: str, content: str, headings: List[str]) -> str:
    """Compute SHA-256 hash of canonical article fields for incremental diffing."""
    payload = f"{title}\n{category}\n{'|'.join(headings)}\n{content}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def parse_article_html(html: str, url: str) -> Dict[str, Any]:
    """Extract structured article fields and image references from HTML."""
    soup = BeautifulSoup(html, "lxml")

    breadcrumb_links = [
        clean_text(a.get_text(" ", strip=True))
        for a in soup.select(".breadcrumb a, nav[aria-label='breadcrumb'] a, .breadcrumbs a")
    ]
    category = next((b for b in reversed(breadcrumb_links) if b and b.lower() not in {"home", "solutions", "support"}), "General")

    for tag in soup(["script", "style", "noscript", "nav", "footer"]):
        tag.decompose()

    title_el = soup.find("h1") or soup.find("title")
    title = clean_text(title_el.get_text(" ", strip=True)) if title_el else url.rsplit("/", 1)[-1]

    main_container = (
        soup.select_one("article")
        or soup.select_one(".article-body")
        or soup.select_one("#article-body")
        or soup.select_one("main")
        or soup.body
        or soup
    )

    headings = [clean_text(h.get_text(" ", strip=True)) for h in main_container.find_all(["h1", "h2", "h3"])]
    headings = [h for h in headings if h]

    paragraphs = []
    for block in main_container.find_all(["h1", "h2", "h3", "p", "li", "pre"]):
        txt = clean_text(block.get_text(" ", strip=True))
        if txt and (not paragraphs or paragraphs[-1] != txt):
            paragraphs.append(txt)
    content = "\n".join(paragraphs) if paragraphs else clean_text(main_container.get_text(" ", strip=True))

    images: List[Dict[str, str]] = []
    seen_imgs = set()
    for img in main_container.find_all("img"):
        src = img.get("src") or img.get("data-src") or ""
        if not src or src.startswith("data:"):
            continue
        abs_src = urljoin(url, src.strip())
        if abs_src in seen_imgs:
            continue
        seen_imgs.add(abs_src)
        images.append({
            "url": abs_src,
            "alt": clean_text(img.get("alt") or ""),
        })

    updated_el = soup.find("time") or soup.find(attrs={"class": re.compile(r"updated|modified|date", re.I)})
    updated_at = clean_text(updated_el.get_text(" ", strip=True)) if updated_el else None

    return {
        "title": title[:500],
        "category": category[:120],
        "headings": headings[:30],
        "content": content,
        "images": images[:10],
        "updated_at": updated_at,
    }


def semantic_chunk_article(
    title: str,
    category: str,
    url: str,
    content: str,
    headings: List[str],
    image_descriptions: List[str],
    max_chars: int = 700,
    overlap_chars: int = 120,
) -> List[Tuple[str, str]]:
    """Split article + grounded image descriptions into semantic chunks (heading, chunk_text)."""
    full_sections: List[Tuple[str, str]] = []
    lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
    current_heading = headings[0] if headings else title
    buffer: List[str] = []

    heading_set = set(headings)
    for line in lines:
        if line in heading_set and buffer:
            full_sections.append((current_heading, " ".join(buffer)))
            current_heading = line
            buffer = []
        else:
            buffer.append(line)
    if buffer:
        full_sections.append((current_heading, " ".join(buffer)))

    if image_descriptions:
        img_block = "Visual UI & Screenshot Notes: " + " | ".join(image_descriptions)
        full_sections.append(("Screenshots & Visual Elements", img_block))

    chunks: List[Tuple[str, str]] = []
    for heading, body in full_sections:
        prefix = f"[{category}] {title} — {heading}: "
        if len(body) <= max_chars:
            chunks.append((heading, prefix + body))
            continue
        start = 0
        while start < len(body):
            end = min(len(body), start + max_chars)
            if end < len(body):
                split_at = body.rfind(". ", start, end)
                if split_at > start + 150:
                    end = split_at + 1
            piece = body[start:end].strip()
            if piece:
                chunks.append((heading, prefix + piece))
            if end >= len(body):
                break
            start = max(0, end - overlap_chars)

    if not chunks:
        chunks.append((title, f"[{category}] {title}: {content[:max_chars]}"))
    return chunks


def tokenize(text: str) -> List[str]:
    tokens = re.findall(r"[a-z0-9_]+", text.lower())
    return [t for t in tokens if len(t) > 1 and t not in STOP_WORDS]


def embed_text(text: str) -> List[float]:
    """Generate a deterministic, unit-normalized 384-d semantic feature vector.

    Uses weighted unigram + character trigram + bigram hashing so both pgvector
    and local cosine similarity preserve lexical and subword proximity reliably.
    """
    vec = np.zeros(EMBEDDING_DIM, dtype=np.float32)
    tokens = tokenize(text)
    if not tokens:
        vec[0] = 1.0
        return vec.tolist()

    for idx, tok in enumerate(tokens):
        h1 = int(hashlib.blake2b(tok.encode("utf-8"), digest_size=8).hexdigest(), 16)
        bucket = h1 % EMBEDDING_DIM
        sign = 1.0 if ((h1 >> 16) & 1) == 0 else -1.0
        vec[bucket] += sign * 1.5

        if idx + 1 < len(tokens):
            bg = f"{tok}_{tokens[idx + 1]}"
            h2 = int(hashlib.blake2b(bg.encode("utf-8"), digest_size=8).hexdigest(), 16)
            vec[h2 % EMBEDDING_DIM] += (1.0 if ((h2 >> 16) & 1) == 0 else -1.0) * 1.1

        if len(tok) >= 4:
            for i in range(len(tok) - 2):
                tri = tok[i : i + 3]
                h3 = int(hashlib.blake2b(tri.encode("utf-8"), digest_size=8).hexdigest(), 16)
                vec[h3 % EMBEDDING_DIM] += (1.0 if ((h3 >> 16) & 1) == 0 else -1.0) * 0.35

    norm = float(math.sqrt(float(np.dot(vec, vec))))
    if norm > 0:
        vec = vec / norm
    return [round(float(x), 6) for x in vec.tolist()]
