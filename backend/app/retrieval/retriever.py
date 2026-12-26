"""Unified Retrieval Service supporting baseline dense, hybrid RRF, and hybrid+rerank modes."""

import threading
import time
from typing import Any, Dict, List, Literal, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import Document, DocumentChunk
from app.embeddings.embedder import get_embedding_engine
from app.retrieval.hybrid import BM25Index, deduplicate_candidates, reciprocal_rank_fusion
from app.retrieval.query_rewriter import expand_acronyms, normalize_query, rewrite_followup_query
from app.retrieval.reranker import get_reranker
from app.vectorstore.store import get_vector_store

RetrievalMode = Literal["dense_baseline", "hybrid", "hybrid_rerank"]


class RetrievalService:
    def __init__(self) -> None:
        self._bm25_cache: Dict[str, BM25Index] = {}
        self._lock = threading.Lock()

    def invalidate_workspace_bm25(self, workspace_id: str) -> None:
        with self._lock:
            self._bm25_cache.pop(workspace_id, None)

    def _get_bm25_index(self, db: Session, workspace_id: str) -> BM25Index:
        with self._lock:
            cached = self._bm25_cache.get(workspace_id)
            if cached is not None:
                return cached

        rows = (
            db.query(DocumentChunk, Document)
            .join(Document, DocumentChunk.document_id == Document.id)
            .filter(
                DocumentChunk.workspace_id == workspace_id,
                Document.status == "indexed",
                DocumentChunk.is_duplicate.is_(False),
            )
            .all()
        )
        chunks = [
            {
                "chunk_id": chunk.id,
                "text": chunk.text,
                "metadata": {
                    "workspace_id": chunk.workspace_id,
                    "document_id": chunk.document_id,
                    "filename": doc.filename,
                    "title": doc.title,
                    "doc_code": doc.doc_code,
                    "effective_date": doc.effective_date,
                    "section": chunk.section,
                    "page": chunk.page_number,
                    "chunk_type": chunk.chunk_type,
                    "content_fingerprint": chunk.content_fingerprint,
                },
            }
            for chunk, doc in rows
        ]
        index = BM25Index(chunks)
        with self._lock:
            self._bm25_cache[workspace_id] = index
        return index

    def retrieve(
        self,
        db: Session,
        workspace_id: str,
        query: str,
        history: Optional[List[Dict[str, str]]] = None,
        mode: RetrievalMode = "hybrid_rerank",
        top_k: Optional[int] = None,
        document_ids: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        settings = get_settings()
        t0 = time.perf_counter()

        final_k = top_k or settings.rerank_top_k
        candidate_k = max(settings.retrieval_top_k, final_k * 2)

        normalized = normalize_query(query)
        rewritten = rewrite_followup_query(normalized, history)
        lexical_query = expand_acronyms(rewritten)

        embedder = get_embedding_engine()
        store = get_vector_store()
        query_emb = embedder.embed_query(lexical_query)
        dense_hits = store.query(
            workspace_id=workspace_id,
            query_embedding=query_emb,
            top_k=candidate_k,
            document_ids=document_ids,
        )

        if mode == "dense_baseline":
            # Simple vector-only baseline (no BM25, no dedup, no rerank) for comparison
            selected = dense_hits[:final_k]
            for c in selected:
                c["retrieval_sources"] = ["dense"]
                c["final_score"] = c.get("dense_score", 0.0)
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
            return {
                "mode": mode,
                "normalized_query": normalized,
                "rewritten_query": rewritten,
                "chunks": selected,
                "candidate_count": len(dense_hits),
                "latency_ms": elapsed_ms,
            }

        # Hybrid mode: Dense + BM25 + RRF + near-duplicate collapsing
        bm25_index = self._get_bm25_index(db, workspace_id)
        bm25_hits = bm25_index.search(lexical_query, top_k=candidate_k, document_ids=document_ids)
        fused = reciprocal_rank_fusion(dense_hits, bm25_hits)
        deduped = deduplicate_candidates(fused, max_items=max(12, final_k * 2))

        if mode == "hybrid" or not settings.enable_reranker:
            selected = deduped[:final_k]
            for c in selected:
                c["final_score"] = round(
                    0.55 * float(c.get("dense_score", 0.0)) + 0.45 * float(c.get("bm25_norm", 0.0)),
                    4,
                )
        else:
            reranker = get_reranker()
            selected = reranker.rerank(rewritten, deduped, top_k=final_k)
            for c in selected:
                # Blend rerank confidence with dense/bm25 agreement
                c["final_score"] = round(
                    0.65 * float(c.get("rerank_score", 0.0))
                    + 0.25 * float(c.get("dense_score", 0.0))
                    + 0.10 * float(c.get("bm25_norm", 0.0)),
                    4,
                )

        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        return {
            "mode": mode,
            "normalized_query": normalized,
            "rewritten_query": rewritten,
            "chunks": selected,
            "candidate_count": len(fused),
            "deduped_count": len(deduped),
            "latency_ms": elapsed_ms,
        }


_retrieval_service = RetrievalService()


def get_retrieval_service() -> RetrievalService:
    return _retrieval_service
