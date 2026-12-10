"""Configurable daily sitemap synchronization scheduler."""

import asyncio
import logging
from typing import Optional

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

from app.core.config import Settings
from app.database.session import SessionLocal
from app.models.schemas import SyncRequest
from app.services.knowledge_service import run_sync

logger = logging.getLogger(__name__)


class DailySyncScheduler:
    """Wraps APScheduler to run daily sitemap diff syncs."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.scheduler: Optional[AsyncIOScheduler] = None

    async def _job(self) -> None:
        logger.info("Running scheduled daily sitemap sync...")
        db = SessionLocal()
        try:
            await run_sync(
                db,
                self.settings,
                SyncRequest(mode="live_sitemap", max_articles=self.settings.crawl_max_articles),
            )
        except Exception as exc:
            logger.error("Scheduled sync failed: %s", exc)
        finally:
            db.close()

    def start(self) -> None:
        if not self.settings.sync_schedule_enabled:
            return
        self.scheduler = AsyncIOScheduler()
        trigger = CronTrigger(hour=self.settings.sync_cron_hour, minute=self.settings.sync_cron_minute)
        self.scheduler.add_job(self._job, trigger=trigger, id="daily_sitemap_sync", replace_existing=True)
        self.scheduler.start()
        logger.info(
            "Daily sitemap scheduler active at %02d:%02d UTC",
            self.settings.sync_cron_hour,
            self.settings.sync_cron_minute,
        )

    def shutdown(self) -> None:
        if self.scheduler and self.scheduler.running:
            self.scheduler.shutdown(wait=False)
