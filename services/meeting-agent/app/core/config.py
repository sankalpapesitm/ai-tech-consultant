"""Configuration for Meeting Intelligence service."""

from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "meeting-agent"
    ai_mode: str = "mock"
    anthropic_api_key: str = ""
    claude_model: str = "claude-sonnet-4-20250514"
    claude_secondary_model: str = "claude-3-5-haiku-20241022"

    database_url: str = "sqlite+pysqlite:///./meeting_agent.db"
    knowledge_brain_url: str = "http://localhost:8001"
    jwt_secret: str = "dev-jwt-secret-change-in-production-32chars"
    internal_api_key: str = "dev-internal-api-key-change-in-production"
    cors_origins: str = "http://localhost:5173,http://localhost:3000"

    hourly_rate_engineering: float = 150.0
    hourly_rate_architecture: float = 185.0
    hourly_rate_qa: float = 120.0
    hourly_rate_pm: float = 135.0
    max_upload_size_mb: int = 10

    sample_meetings_dir: str = str(
        Path(__file__).resolve().parents[4] / "datasets" / "meetings"
    )

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_live_ai(self) -> bool:
        return self.ai_mode.lower() == "live" and bool(self.anthropic_api_key.strip())


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
