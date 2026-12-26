"""End-to-end Evidence-Based RAG Pipeline orchestrating Retrieval -> Verification -> Generation."""

import time
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.cache import query_cache
from app.core.config import get_settings
from app.evidence.verifier import (
    build_sources_payload,
    check_insufficient_evidence,
    compute_explainable_confidence,
    detect_evidence_warnings,
    validate_citations,
)
from app.rag.generator import generate_grounded_answer
from app.retrieval.retriever import RetrievalMode, get_retrieval_service


class RAGPipeline:
    def answer(
        self,
        db: Session,
        workspace_id: str,
        query: str,
        history: Optional[List[Dict[str, str]]] = None,
        retrieval_mode: RetrievalMode = "hybrid_rerank",
        top_k: Optional[int] = None,
        document_ids: Optional[List[str]] = None,
        use_cache: bool = True,
        provider_override: Optional[str] = None,
    ) -> Dict[str, Any]:
        settings = get_settings()
        t0 = time.perf_counter()

        cache_key = None
        if use_cache and not history and not document_ids:
            cache_key = query_cache.make_key(workspace_id, query.strip().lower(), retrieval_mode, top_k or settings.rerank_top_k, settings.llm_provider)
            cached = query_cache.get(cache_key)
            if cached is not None:
                res = dict(cached)
                res["telemetry"] = {**res.get("telemetry", {}), "cache_hit": True}
                return res

        retriever = get_retrieval_service()
        retrieval_out = retriever.retrieve(
            db=db,
            workspace_id=workspace_id,
            query=query,
            history=history,
            mode=retrieval_mode,
            top_k=top_k,
            document_ids=document_ids,
        )
        chunks = retrieval_out["chunks"]

        insufficient, reason = check_insufficient_evidence(
            query=retrieval_out["rewritten_query"],
            retrieved_chunks=chunks,
            threshold=settings.relevance_threshold,
        )

        if insufficient:
            warnings = [{"type": "insufficient_evidence", "severity": "warning", "source": "verifier", "message": reason}]
            confidence = compute_explainable_confidence(
                query=query,
                retrieved_chunks=chunks,
                answer_text="",
                cited_chunk_ids=[],
                insufficient_evidence=True,
            )
            response = {
                "query": query,
                "rewritten_query": retrieval_out["rewritten_query"],
                "answer": (
                    "I could not find reliable supporting information for this question in the uploaded "
                    f"knowledge base. {reason}"
                ),
                "insufficient_evidence": True,
                "confidence": confidence,
                "sources": build_sources_payload(chunks[:2]) if chunks else [],
                "warnings": warnings,
                "retrieval_mode": retrieval_mode,
                "telemetry": {
                    "retrieval_latency_ms": retrieval_out["latency_ms"],
                    "generation_latency_ms": 0.0,
                    "total_latency_ms": round((time.perf_counter() - t0) * 1000, 1),
                    "provider": "verifier",
                    "model": "verification-gate",
                    "tokens_in": 0,
                    "tokens_out": 0,
                    "cache_hit": False,
                },
            }
            return response

        gen_out = generate_grounded_answer(
            query=query,
            chunks=chunks,
            history=history,
            provider_override=provider_override,
        )
        valid_cited = validate_citations(gen_out["cited_chunk_ids"], chunks)
        sources = build_sources_payload(chunks, allowed_ids=valid_cited or [c["chunk_id"] for c in chunks[:3]])
        warnings = detect_evidence_warnings(query, chunks)
        if gen_out.get("fallback_reason"):
            warnings.append(
                {
                    "type": "provider_fallback",
                    "severity": "info",
                    "source": "llm_orchestrator",
                    "message": gen_out["fallback_reason"],
                }
            )

        confidence = compute_explainable_confidence(
            query=query,
            retrieved_chunks=chunks,
            answer_text=gen_out["answer"],
            cited_chunk_ids=valid_cited,
            insufficient_evidence=False,
        )

        # Clean bracketed chunk IDs for cleaner display while preserving exact mapping in sources
        display_answer = gen_out["answer"]

        total_ms = round((time.perf_counter() - t0) * 1000, 1)
        response = {
            "query": query,
            "rewritten_query": retrieval_out["rewritten_query"],
            "answer": display_answer,
            "insufficient_evidence": False,
            "confidence": confidence,
            "sources": sources,
            "warnings": warnings,
            "retrieval_mode": retrieval_mode,
            "telemetry": {
                "retrieval_latency_ms": retrieval_out["latency_ms"],
                "generation_latency_ms": gen_out["latency_ms"],
                "total_latency_ms": total_ms,
                "provider": gen_out["provider"],
                "model": gen_out["model"],
                "tokens_in": gen_out["tokens_in"],
                "tokens_out": gen_out["tokens_out"],
                "candidate_count": retrieval_out.get("candidate_count", len(chunks)),
                "cache_hit": False,
            },
        }
        if cache_key:
            query_cache.set(cache_key, response)
        return response


_rag_pipeline = RAGPipeline()


def get_rag_pipeline() -> RAGPipeline:
    return _rag_pipeline
