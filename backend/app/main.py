"""ContextOS FastAPI Application Entrypoint."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.routes import (
    admin,
    analytics,
    auth,
    chat,
    documents,
    evaluation,
    intelligence,
    workflows,
)
from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger
from app.core.rate_limit import rate_limiter
from app.db.session import SessionLocal, init_db
from app.seed import seed_default_workspace

configure_logging()
logger = get_logger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.validate_production_config()
    init_db()
    with SessionLocal() as db:
        # Ensure workspace & admin exist on startup (PDF indexing via seed script or upload)
        seed_default_workspace(db, index_pdfs=False)
    logger.info(f"{settings.app_name} v{__version__} started")
    yield
    rate_limiter.close()


app = FastAPI(
    title="ContextOS — Enterprise Knowledge & Intelligence Platform",
    description=(
        "Production-minded Evidence-Based RAG platform built on the ARTH FinTech Customer Support "
        "assignment. Supports hybrid retrieval (Dense + BM25 + RRF + Cross-Encoder), citation "
        "verification, contradiction/gap detection, safe CSV/XLSX analytics, draft-only workflows, "
        "multi-tenant workspaces, and reproducible RAG evaluation."
    ),
    version=__version__,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Origin"],
)


@app.get("/health", tags=["System"])
async def health_check():
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": __version__,
        "llm_provider": settings.llm_provider,
        "embedding_model": settings.embedding_model,
        "rate_limiter": rate_limiter.health(),
    }


app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(documents.router)
app.include_router(chat.router)
app.include_router(intelligence.router)
app.include_router(analytics.router)
app.include_router(workflows.router)
app.include_router(evaluation.router)
