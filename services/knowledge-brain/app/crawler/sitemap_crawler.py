"""Polite, robots.txt-compliant sitemap XML crawler with retries, backoff, and resume checkpoints."""

import asyncio
import logging
from typing import Callable, Dict, List, Optional
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser
import xml.etree.ElementTree as ET

import httpx

from app.core.config import Settings
from app.ingestion.chunker import parse_article_html

logger = logging.getLogger(__name__)


class PoliteSitemapCrawler:
    """Async rate-limited crawler supporting sitemap discovery, retries, and checkpointing."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._min_interval = 1.0 / max(0.1, settings.crawl_rate_limit_rps)
        self._last_request_ts = 0.0
        self._rate_lock = asyncio.Lock()

    async def _throttle(self) -> None:
        async with self._rate_lock:
            loop = asyncio.get_running_loop()
            now = loop.time()
            wait = self._min_interval - (now - self._last_request_ts)
            if wait > 0:
                await asyncio.sleep(wait)
            self._last_request_ts = loop.time()

    async def _get_with_retry(self, client: httpx.AsyncClient, url: str, retries: int = 3) -> httpx.Response:
        delay = 1.0
        last_exc: Optional[Exception] = None
        for attempt in range(retries):
            await self._throttle()
            try:
                resp = await client.get(url)
                if resp.status_code in {429, 500, 502, 503, 504}:
                    raise httpx.HTTPStatusError("Transient server status", request=resp.request, response=resp)
                resp.raise_for_status()
                return resp
            except Exception as exc:
                last_exc = exc
                if attempt < retries - 1:
                    await asyncio.sleep(delay)
                    delay *= 2.0
        assert last_exc is not None
        raise last_exc

    async def _load_robots(self, client: httpx.AsyncClient, base_url: str) -> RobotFileParser:
        parsed = urlparse(base_url)
        robots_url = f"{parsed.scheme}://{parsed.netloc}/robots.txt"
        rp = RobotFileParser()
        rp.set_url(robots_url)
        try:
            resp = await self._get_with_retry(client, robots_url, retries=2)
            rp.parse(resp.text.splitlines())
        except Exception:
            rp.parse([])
        return rp

    @staticmethod
    def extract_urls_from_sitemap(xml_text: str) -> List[str]:
        root = ET.fromstring(xml_text)
        urls: List[str] = []
        for elem in root.iter():
            if elem.tag.endswith("loc") and elem.text:
                loc = elem.text.strip()
                if loc:
                    urls.append(loc)
        return urls

    async def crawl(
        self,
        sitemap_url: Optional[str] = None,
        max_articles: Optional[int] = None,
        already_processed: Optional[List[str]] = None,
        on_checkpoint: Optional[Callable[[str], None]] = None,
    ) -> Dict[str, object]:
        """Discover article URLs from sitemap XML and fetch/parse permitted pages."""
        target_sitemap = sitemap_url or self.settings.crawl_sitemap_url
        limit = max_articles or self.settings.crawl_max_articles
        processed_set = set(already_processed or [])

        headers = {"User-Agent": self.settings.crawl_user_agent}
        errors: List[Dict[str, str]] = []
        articles: List[Dict[str, object]] = []
        discovered_urls: List[str] = []

        async with httpx.AsyncClient(
            timeout=self.settings.crawl_timeout_seconds,
            headers=headers,
            follow_redirects=True,
        ) as client:
            rp = await self._load_robots(client, target_sitemap)
            sitemap_resp = await self._get_with_retry(client, target_sitemap)
            raw_locs = self.extract_urls_from_sitemap(sitemap_resp.text)

            # Support nested sitemapindex if encountered
            for loc in raw_locs:
                if loc.endswith(".xml"):
                    try:
                        sub_resp = await self._get_with_retry(client, loc)
                        discovered_urls.extend(self.extract_urls_from_sitemap(sub_resp.text))
                    except Exception as exc:
                        errors.append({"url": loc, "error": str(exc)})
                else:
                    discovered_urls.append(loc)

            # Deduplicate while preserving order
            deduped: List[str] = list(dict.fromkeys(discovered_urls))
            target_urls = [u for u in deduped if u not in processed_set][:limit]

            sem = asyncio.Semaphore(2)

            async def fetch_one(article_url: str) -> None:
                if not rp.can_fetch(self.settings.crawl_user_agent, article_url):
                    errors.append({"url": article_url, "error": "Blocked by robots.txt"})
                    return
                async with sem:
                    try:
                        resp = await self._get_with_retry(client, article_url)
                        parsed = parse_article_html(resp.text, article_url)
                        parsed["url"] = article_url
                        articles.append(parsed)
                        if on_checkpoint:
                            on_checkpoint(article_url)
                    except Exception as exc:
                        logger.warning("Crawl failed for %s: %s", article_url, exc)
                        errors.append({"url": article_url, "error": str(exc)})

            await asyncio.gather(*(fetch_one(u) for u in target_urls))

        return {
            "sitemap_url": target_sitemap,
            "total_discovered": len(deduped),
            "discovered_urls": deduped,
            "articles": articles,
            "errors": errors,
        }
