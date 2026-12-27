"""RAG Chat, Streaming SSE, Conversation Memory, and Public Demo routes."""

import json
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.auth.audit import log_audit_event
from app.auth.security import get_current_user, get_user_workspace
from app.core.config import get_settings
from app.core.rate_limit import enforce_rate_limit, rate_limiter
from app.db.models import AuditLog, Conversation, Document, Message, User, Workspace
from app.db.session import get_db
from app.rag.pipeline import get_rag_pipeline
from app.retrieval.retriever import RetrievalMode

router = APIRouter(prefix="/api/v1/chat", tags=["AI Support Assistant (RAG)"])

# Public demo allowlist: strictly limited to the 6 approved FinBase sample PDFs
APPROVED_DEMO_FILENAMES = frozenset({f"sample_{i}.pdf" for i in range(1, 7)})

DEMO_QUESTIONS: List[Dict[str, str]] = [
    {
        "id": "foreclosure_conflict",
        "category": "Conflict Check",
        "label": "Personal loan foreclosure charge",
        "query": "What is the foreclosure charge if I close my personal loan before 24 months?",
    },
    {
        "id": "senior_fd_rate",
        "category": "Policy Lookup",
        "label": "Senior citizen FD interest rate",
        "query": "What is the senior citizen interest rate on a 1-year Fixed Deposit?",
    },
    {
        "id": "crypto_exclusion",
        "category": "Exclusion Policy",
        "label": "Cryptocurrency & Bitcoin wallets",
        "query": "Does FinBase offer cryptocurrency trading or Bitcoin wallets?",
    },
    {
        "id": "home_loan_abstention",
        "category": "Abstention Guardrail",
        "label": "Residential home loan rate (out of scope)",
        "query": "What is FinBase's current interest rate for residential home loans?",
    },
]
DEMO_QUESTIONS_BY_ID: Dict[str, Dict[str, str]] = {q["id"]: q for q in DEMO_QUESTIONS}


class _DemoRateLimiterCompat:
    """Thin shim kept for tests/reset compatibility; delegates to distributed rate_limiter."""

    def reset(self) -> None:
        rate_limiter.reset_memory()


_demo_rate_limiter = _DemoRateLimiterCompat()


def _enforce_demo_rate_limit(
    request: Request,
    response: Optional[Response],
    bucket_name: str,
    max_requests: int,
    window_seconds: int = 60,
) -> None:
    enforce_rate_limit(
        request=request,
        response=response,
        bucket=bucket_name,
        max_requests=max_requests,
        window_seconds=window_seconds,
        fail_closed=False,
    )


class DemoAskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str = Field(min_length=2, max_length=64)


class FeedbackRequest(BaseModel):
    rating: str = Field(pattern="^(up|down)$")
    note: str = Field(default="", max_length=400)


class ChatAskRequest(BaseModel):
    query: str = Field(min_length=2, max_length=2000)
    conversation_id: Optional[str] = None
    retrieval_mode: RetrievalMode = "hybrid_rerank"
    top_k: int = Field(default=6, ge=1, le=15)
    document_ids: Optional[List[str]] = None


def _get_or_create_conversation(
    db: Session,
    workspace_id: str,
    user: Optional[User],
    conversation_id: Optional[str],
    initial_query: str,
) -> tuple[Conversation, List[dict]]:
    if conversation_id:
        conv = (
            db.query(Conversation)
            .filter(Conversation.id == conversation_id, Conversation.workspace_id == workspace_id)
            .first()
        )
        if not conv:
            raise HTTPException(status_code=404, detail="Conversation not found in this workspace.")
    else:
        conv = Conversation(
            workspace_id=workspace_id,
            user_id=user.id if user else None,
            title=initial_query[:80],
        )
        db.add(conv)
        db.commit()
        db.refresh(conv)

    history = [{"role": m.role, "content": m.content} for m in conv.messages[-8:]]
    return conv, history


@router.post("/ask")
def ask_question(
    payload: ChatAskRequest,
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(
        request=request,
        response=response,
        bucket="chat_ask",
        max_requests=get_settings().rate_limit_chat_per_min,
    )
    ws = get_user_workspace(db, user)
    conv, history = _get_or_create_conversation(db, ws.id, user, payload.conversation_id, payload.query)

    # Save user message
    db.add(Message(conversation_id=conv.id, role="user", content=payload.query))
    db.commit()

    rag = get_rag_pipeline()
    result = rag.answer(
        db=db,
        workspace_id=ws.id,
        query=payload.query,
        history=history,
        retrieval_mode=payload.retrieval_mode,
        top_k=payload.top_k,
        document_ids=payload.document_ids,
    )

    assistant_msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content=result["answer"],
        response_payload=result,
    )
    db.add(assistant_msg)
    db.commit()

    log_audit_event(
        db,
        action="rag_query",
        workspace_id=ws.id,
        user_id=user.id if user else None,
        user_email=user.email if user else "demo",
        resource_type="conversation",
        resource_id=conv.id,
        details={
            "retrieval_mode": payload.retrieval_mode,
            "insufficient_evidence": result["insufficient_evidence"],
            "confidence": result["confidence"]["score"],
            "latency_ms": result["telemetry"]["total_latency_ms"],
        },
    )

    return {
        "conversation_id": conv.id,
        "message_id": assistant_msg.id,
        **result,
    }


@router.post("/stream")
def stream_question(
    payload: ChatAskRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Server-Sent Events streaming endpoint emitting answer tokens + final evidence payload."""
    enforce_rate_limit(
        request=request,
        response=None,
        bucket="chat_stream",
        max_requests=get_settings().rate_limit_chat_per_min,
    )
    ws = get_user_workspace(db, user)
    conv, history = _get_or_create_conversation(db, ws.id, user, payload.conversation_id, payload.query)
    db.add(Message(conversation_id=conv.id, role="user", content=payload.query))
    db.commit()

    rag = get_rag_pipeline()
    result = rag.answer(
        db=db,
        workspace_id=ws.id,
        query=payload.query,
        history=history,
        retrieval_mode=payload.retrieval_mode,
        top_k=payload.top_k,
        document_ids=payload.document_ids,
    )

    assistant_msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content=result["answer"],
        response_payload=result,
    )
    db.add(assistant_msg)
    db.commit()

    def event_gen():
        words = result["answer"].split(" ")
        for i in range(0, len(words), 4):
            chunk = " ".join(words[i : i + 4]) + (" " if i + 4 < len(words) else "")
            yield f"data: {json.dumps({'type': 'token', 'content': chunk})}\n\n"
        final_payload = {"type": "done", "conversation_id": conv.id, "message_id": assistant_msg.id, **result}
        yield f"data: {json.dumps(final_payload)}\n\n"

    return StreamingResponse(event_gen(), media_type="text/event-stream")


@router.post("/messages/{message_id}/feedback")
def submit_answer_feedback(
    message_id: str,
    payload: FeedbackRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Record thumbs-up / thumbs-down feedback on an assistant answer (tenant-isolated)."""
    ws = get_user_workspace(db, user)
    msg = (
        db.query(Message)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .filter(Message.id == message_id, Conversation.workspace_id == ws.id, Message.role == "assistant")
        .first()
    )
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found in this workspace.")

    log_audit_event(
        db,
        action="answer_feedback",
        workspace_id=ws.id,
        user_id=user.id,
        user_email=user.email,
        resource_type="message",
        resource_id=msg.id,
        details={
            "rating": payload.rating,
            "note": payload.note.strip(),
            "conversation_id": msg.conversation_id,
        },
    )
    return {"saved": True, "message_id": msg.id, "rating": payload.rating}


@router.get("/feedback/summary")
def get_feedback_summary(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Aggregate workspace-scoped user feedback metrics for the Evaluation Lab."""
    ws = get_user_workspace(db, user)
    rows = (
        db.query(AuditLog)
        .filter(AuditLog.workspace_id == ws.id, AuditLog.action == "answer_feedback")
        .order_by(AuditLog.created_at.desc())
        .limit(200)
        .all()
    )
    up = sum(1 for r in rows if (r.details_json or {}).get("rating") == "up")
    down = sum(1 for r in rows if (r.details_json or {}).get("rating") == "down")
    total = up + down
    return {
        "total": total,
        "up": up,
        "down": down,
        "helpful_rate_pct": round((up / total) * 100, 1) if total > 0 else 0.0,
        "recent": [
            {
                "id": r.id,
                "message_id": r.resource_id,
                "rating": (r.details_json or {}).get("rating", ""),
                "note": (r.details_json or {}).get("note", ""),
                "user_email": r.user_email,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows[:15]
        ],
    }


@router.get("/conversations")
def list_conversations(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    convs = (
        db.query(Conversation)
        .filter(Conversation.workspace_id == ws.id)
        .order_by(Conversation.updated_at.desc())
        .limit(40)
        .all()
    )
    return [
        {
            "id": c.id,
            "title": c.title,
            "message_count": len(c.messages),
            "created_at": c.created_at.isoformat() if c.created_at else None,
            "updated_at": c.updated_at.isoformat() if c.updated_at else None,
        }
        for c in convs
    ]


@router.get("/conversations/{conversation_id}")
def get_conversation(
    conversation_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    conv = (
        db.query(Conversation)
        .filter(Conversation.id == conversation_id, Conversation.workspace_id == ws.id)
        .first()
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return {
        "id": conv.id,
        "title": conv.title,
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "response_payload": m.response_payload,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in conv.messages
        ],
    }


@router.delete("/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    conv = (
        db.query(Conversation)
        .filter(Conversation.id == conversation_id, Conversation.workspace_id == ws.id)
        .first()
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    db.delete(conv)
    db.commit()
    return {"deleted": True, "conversation_id": conversation_id}


def _sanitize_demo_sources(sources: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Keep only safe public metadata from approved FinBase demonstration documents."""
    sanitized: List[Dict[str, Any]] = []
    for s in sources:
        filename = str(s.get("filename", ""))
        if filename not in APPROVED_DEMO_FILENAMES:
            continue
        sanitized.append(
            {
                "filename": filename,
                "doc_code": s.get("doc_code", ""),
                "title": s.get("title", ""),
                "section": s.get("section", ""),
                "page": s.get("page", 1),
                "chunk_type": s.get("chunk_type", "policy"),
                "score": s.get("score", 0.0),
                "dense_score": s.get("dense_score", 0.0),
                "bm25_score": s.get("bm25_score", 0.0),
                "rerank_score": s.get("rerank_score"),
                "retrieval_sources": s.get("retrieval_sources", []),
                "snippet": s.get("snippet", ""),
            }
        )
    return sanitized


@router.get("/demo/questions")
def list_demo_questions(request: Request, response: Response):
    """Public read-only list of allowlisted FinBase demonstration questions (rate-limited)."""
    _enforce_demo_rate_limit(
        request,
        response,
        bucket_name="demo_questions",
        max_requests=get_settings().rate_limit_demo_questions_per_min,
        window_seconds=60,
    )
    return {
        "corpus": "FinBase Public Demo (6 PDFs)",
        "questions": [
            {
                "id": q["id"],
                "category": q["category"],
                "label": q["label"],
                "query": q["query"],
            }
            for q in DEMO_QUESTIONS
        ],
    }


_demo_response_cache: Dict[str, Dict[str, Any]] = {}


@router.post("/demo")
def ask_demo_question(
    payload: DemoAskRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """
    Strictly scoped, read-only public demo endpoint reusing the existing RAG pipeline.
    - Rate-limited per IP (distributed via Redis when REDIS_URL is configured).
    - Accepts only allowlisted question IDs (no arbitrary text).
    - Always queries only the approved FinBase sample PDFs in the default demo workspace.
    - Never creates Conversation, Message, or AuditLog records.
    - Never reads user authentication or accesses private tenant workspaces.
    """
    _enforce_demo_rate_limit(
        request,
        response,
        bucket_name="demo_ask",
        max_requests=get_settings().rate_limit_demo_ask_per_min,
        window_seconds=60,
    )

    item = DEMO_QUESTIONS_BY_ID.get(payload.question_id)
    if not item:
        raise HTTPException(
            status_code=400,
            detail="Invalid question_id. Only predefined FinBase demonstration questions are allowed.",
        )

    settings = get_settings()
    ws = db.query(Workspace).filter(Workspace.slug == settings.default_workspace_slug).first()
    if not ws:
        raise HTTPException(status_code=503, detail="Public demonstration workspace is currently unavailable.")

    cache_key = f"{ws.id}:{item['id']}:{settings.llm_provider}"
    cached_payload = _demo_response_cache.get(cache_key)
    if cached_payload is not None:
        return cached_payload

    approved_docs = (
        db.query(Document)
        .filter(
            Document.workspace_id == ws.id,
            Document.filename.in_(APPROVED_DEMO_FILENAMES),
            Document.status == "indexed",
        )
        .all()
    )
    approved_doc_ids = [d.id for d in approved_docs]
    if not approved_doc_ids:
        raise HTTPException(status_code=503, detail="Public demonstration corpus is not indexed.")

    rag = get_rag_pipeline()
    result = rag.answer(
        db=db,
        workspace_id=ws.id,
        query=item["query"],
        history=None,
        retrieval_mode="hybrid_rerank",
        top_k=6,
        document_ids=approved_doc_ids,
        use_cache=False,
    )

    telemetry = result.get("telemetry", {})
    payload_out = {
        "question_id": item["id"],
        "category": item["category"],
        "label": item["label"],
        "query": item["query"],
        "demo_corpus": "FinBase Public Demo (6 PDFs)",
        "answer": result.get("answer", ""),
        "insufficient_evidence": bool(result.get("insufficient_evidence", False)),
        "confidence": result.get("confidence", {}),
        "sources": _sanitize_demo_sources(result.get("sources", [])),
        "warnings": result.get("warnings", []),
        "retrieval_mode": result.get("retrieval_mode", "hybrid_rerank"),
        "telemetry": {
            "retrieval_latency_ms": telemetry.get("retrieval_latency_ms", 0.0),
            "generation_latency_ms": telemetry.get("generation_latency_ms", 0.0),
            "total_latency_ms": telemetry.get("total_latency_ms", 0.0),
            "provider": telemetry.get("provider", ""),
            "model": telemetry.get("model", ""),
        },
    }
    if not any(w.get("type") == "provider_fallback" for w in payload_out["warnings"]):
        _demo_response_cache[cache_key] = payload_out
    return payload_out
