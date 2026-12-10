"""Knowledge Brain FastAPI application entrypoint."""

from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.core.config import get_settings
from app.database.session import Base, SessionLocal, engine
from app.scheduler.daily_sync import DailySyncScheduler
from app.services.knowledge_service import ensure_seed_loaded

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")

settings = get_settings()
scheduler = DailySyncScheduler(settings)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        await ensure_seed_loaded(db, settings)
    finally:
        db.close()
    scheduler.start()
    try:
        yield
    finally:
        scheduler.shutdown()


app = FastAPI(
    title="AI Tech Consultant — Knowledge Brain API",
    version="1.0.0",
    description="RAG knowledge management, polite sitemap crawler, multimodal image indexing, and expert-in-the-loop review.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
