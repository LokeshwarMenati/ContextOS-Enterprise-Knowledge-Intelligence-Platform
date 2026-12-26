"""Lexical BM25 index, Reciprocal Rank Fusion (RRF), and duplicate collapsing."""

import re
from typing import Any, Dict, List, Tuple

from rank_bm25 import BM25Okapi

from app.processing.cleaner import compute_fingerprint

_TOKEN_RE = re.compile(r"[a-zA-Z0-9₹%]+")
_STOPWORDS = {
    "the", "is", "are", "was", "were", "a", "an", "of", "to", "in", "for",
    "on", "with", "at", "by", "from", "as", "or", "and", "be", "this", "that",
    "what", "which", "who", "how", "when", "where", "can", "do", "does", "i", "my",
}


def tokenize(text: str) -> List[str]:
    tokens = [t.lower() for t in _TOKEN_RE.findall(text or "")]
    return [t for t in tokens if t not in _STOPWORDS and len(t) > 1 or t.isdigit()]


class BM25Index:
    """In-memory workspace-scoped BM25 index built from non-duplicate canonical chunks."""

    def __init__(self, chunks: List[Dict[str, Any]]) -> None:
        self.chunks = chunks
        self.corpus_tokens = [tokenize(f"{c.get('metadata', {}).get('section', '')} {c.get('text', '')}") for c in chunks]
        self._bm25 = BM25Okapi(self.corpus_tokens) if self.corpus_tokens else None

    def search(self, query: str, top_k: int = 15, document_ids: List[str] | None = None) -> List[Dict[str, Any]]:
        if not self._bm25 or not self.chunks:
            return []
        q_tokens = tokenize(query)
        if not q_tokens:
            return []
        scores = self._bm25.get_scores(q_tokens)
        ranked_indices = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)

        results: List[Dict[str, Any]] = []
        max_score = float(max(scores)) if len(scores) > 0 and max(scores) > 0 else 1.0
        for idx in ranked_indices:
            raw_s = float(scores[idx])
            if raw_s <= 0:
                break
            c = self.chunks[idx]
            if document_ids and c.get("metadata", {}).get("document_id") not in document_ids:
                continue
            results.append(
                {
                    "chunk_id": c["chunk_id"],
                    "text": c["text"],
                    "metadata": c["metadata"],
                    "bm25_score": round(raw_s, 4),
                    "bm25_norm": round(raw_s / max_score, 4),
                }
            )
            if len(results) >= top_k:
                break
        return results


def reciprocal_rank_fusion(
    dense_hits: List[Dict[str, Any]],
    bm25_hits: List[Dict[str, Any]],
    rrf_k: int = 60,
    dense_weight: float = 0.55,
    bm25_weight: float = 0.45,
) -> List[Dict[str, Any]]:
    """Fuse dense vector hits and BM25 lexical hits using weighted RRF."""
    merged: Dict[str, Dict[str, Any]] = {}

    for rank, hit in enumerate(dense_hits, start=1):
        cid = hit["chunk_id"]
        entry = merged.setdefault(
            cid,
            {
                "chunk_id": cid,
                "text": hit["text"],
                "metadata": dict(hit.get("metadata", {})),
                "dense_score": 0.0,
                "bm25_score": 0.0,
                "bm25_norm": 0.0,
                "rrf_score": 0.0,
                "retrieval_sources": [],
            },
        )
        entry["dense_score"] = hit.get("dense_score", 0.0)
        entry["rrf_score"] += dense_weight * (1.0 / (rrf_k + rank))
        entry["retrieval_sources"].append("dense")

    for rank, hit in enumerate(bm25_hits, start=1):
        cid = hit["chunk_id"]
        entry = merged.setdefault(
            cid,
            {
                "chunk_id": cid,
                "text": hit["text"],
                "metadata": dict(hit.get("metadata", {})),
                "dense_score": 0.0,
                "bm25_score": 0.0,
                "bm25_norm": 0.0,
                "rrf_score": 0.0,
                "retrieval_sources": [],
            },
        )
        entry["bm25_score"] = hit.get("bm25_score", 0.0)
        entry["bm25_norm"] = hit.get("bm25_norm", 0.0)
        entry["rrf_score"] += bm25_weight * (1.0 / (rrf_k + rank))
        if "bm25" not in entry["retrieval_sources"]:
            entry["retrieval_sources"].append("bm25")

    fused = sorted(merged.values(), key=lambda x: x["rrf_score"], reverse=True)
    for item in fused:
        item["rrf_score"] = round(item["rrf_score"], 5)
    return fused


def deduplicate_candidates(candidates: List[Dict[str, Any]], max_items: int = 12) -> List[Dict[str, Any]]:
    """Collapse exact and template-clone duplicates while keeping highest-ranked chunk."""
    seen_fps = set()
    kept: List[Dict[str, Any]] = []
    for c in candidates:
        fp = c.get("metadata", {}).get("content_fingerprint") or compute_fingerprint(c.get("text", ""))
        if fp in seen_fps:
            continue
        seen_fps.add(fp)
        kept.append(c)
        if len(kept) >= max_items:
            break
    return kept
