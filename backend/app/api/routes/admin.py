"""Dashboard overview, Audit Log, and Settings routes."""

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth.security import get_current_user, get_user_workspace, require_roles
from app.core.cache import query_cache
from app.core.config import get_settings
from app.db.models import (
    AuditLog,
    Conversation,
    Document,
    EvaluationRun,
    User,
    WorkflowDraft,
)
from app.db.session import get_db
from app.vectorstore.store import get_vector_store

router = APIRouter(prefix="/api/v1/admin", tags=["Dashboard, Audit & Settings"])


@router.get("/dashboard")
def get_dashboard(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    docs = db.query(Document).filter(Document.workspace_id == ws.id).all()
    indexed_docs = [d for d in docs if d.status == "indexed"]
    total_pages = sum(d.page_count for d in indexed_docs)
    total_chunks = sum(d.chunk_count for d in indexed_docs)
    unique_chunks = sum(d.unique_chunk_count for d in indexed_docs)
    dup_chunks = sum(d.duplicate_chunk_count for d in indexed_docs)
    conv_count = db.query(Conversation).filter(Conversation.workspace_id == ws.id).count()
    wf_count = db.query(WorkflowDraft).filter(WorkflowDraft.workspace_id == ws.id).count()
    latest_eval = (
        db.query(EvaluationRun)
        .filter(EvaluationRun.workspace_id == ws.id)
        .order_by(EvaluationRun.created_at.desc())
        .first()
    )

    return {
        "workspace": {
            "id": ws.id,
            "name": ws.name,
            "slug": ws.slug,
            "domain": ws.domain,
        },
        "stats": {
            "documents": len(indexed_docs),
            "pages": total_pages,
            "total_chunks": total_chunks,
            "unique_chunks": unique_chunks,
            "duplicate_chunks": dup_chunks,
            "dedup_savings_pct": round(dup_chunks / max(1, total_chunks) * 100, 1),
            "vectors_stored": get_vector_store().count(ws.id),
            "conversations": conv_count,
            "workflow_drafts": wf_count,
        },
        "latest_evaluation": latest_eval.metrics_json if latest_eval else None,
        "by_document": [
            {
                "filename": d.filename.replace(".pdf", ""),
                "doc_code": d.doc_code,
                "pages": d.page_count,
                "unique": d.unique_chunk_count,
                "duplicates": d.duplicate_chunk_count,
                "total": d.chunk_count,
            }
            for d in sorted(indexed_docs, key=lambda x: x.filename)
        ],
        "cache": query_cache.stats(),
    }


@router.get("/audit-logs")
def list_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    rows = (
        db.query(AuditLog)
        .filter(AuditLog.workspace_id == ws.id)
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "user_email": r.user_email,
            "action": r.action,
            "resource_type": r.resource_type,
            "resource_id": r.resource_id,
            "details": r.details_json,
            "status": r.status,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.get("/settings")
def get_app_settings(user: User = Depends(require_roles("admin"))):
    s = get_settings()
    return {
        "app_name": s.app_name,
        "app_env": s.app_env,
        "embedding_model": s.embedding_model,
        "reranker_model": s.reranker_model,
        "enable_reranker": s.enable_reranker,
        "chunk_size": s.chunk_size,
        "chunk_overlap": s.chunk_overlap,
        "retrieval_top_k": s.retrieval_top_k,
        "rerank_top_k": s.rerank_top_k,
        "relevance_threshold": s.relevance_threshold,
        "llm_provider": s.llm_provider,
        "gemini_configured": bool(s.gemini_api_key),
        "openai_configured": bool(s.openai_api_key),
        "gemini_model": s.gemini_model,
        "openai_model": s.openai_model,
        "database_backend": "postgresql" if "postgres" in s.database_url.lower() else "sqlite",
        "vector_store": "chromadb_persistent",
    }
