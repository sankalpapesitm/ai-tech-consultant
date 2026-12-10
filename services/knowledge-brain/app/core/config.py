"""Application settings for the Knowledge Brain service."""

from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed environment-backed configuration."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "knowledge-brain"
    ai_mode: str = "mock"
    anthropic_api_key: str = ""
    claude_model: str = "claude-sonnet-4-20250514"
    claude_secondary_model: str = "claude-3-5-haiku-20241022"
    claude_vision_model: str = "claude-sonnet-4-20250514"

    database_url: str = "sqlite+pysqlite:///./knowledge_brain.db"
    jwt_secret: str = "dev-jwt-secret-change-in-production-32chars"
    internal_api_key: str = "dev-internal-api-key-change-in-production"
    demo_user_email: str = "consultant@aitech.dev"
    demo_user_password: str = "DemoUser123!"
    cors_origins: str = "http://localhost:5173,http://localhost:3000"

    crawl_sitemap_url: str = "https://support.brilliantdirectories.com/support/sitemap.xml"
    crawl_rate_limit_rps: float = 1.0
    crawl_max_articles: int = 50
    crawl_timeout_seconds: int = 15
    crawl_user_agent: str = "AITechConsultantBot/1.0 (+https://example.local/bot)"
    sync_schedule_enabled: bool = True
    sync_cron_hour: int = 2
    sync_cron_minute: int = 0

    seed_dataset_path: str = str(
        Path(__file__).resolve().parents[4] / "datasets" / "knowledge" / "sample_bd_articles.json"
    )
    evidence_threshold: float = 0.28

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_live_ai(self) -> bool:
        return self.ai_mode.lower() == "live" and bool(self.anthropic_api_key.strip())


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
