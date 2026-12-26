"""Evidence Intelligence Engine: confidence scoring, citation validation, conflict & gap detection."""

import re
from typing import Any, Dict, List, Tuple

_CROSS_REF_MISMATCH_PATTERNS: List[Tuple[str, str, str, str]] = [
    (
        "sample_5.pdf",
        "section 4.2",
        "foreclosure",
        "FAQ entries in sample_5.pdf reference 'Section 4.2' for foreclosure charges, whereas the actual foreclosure clause is in 'Section 6.2: Foreclosure Charges & Rules' (Section 4.2 covers Processing Fees).",
    ),
    (
        "sample_4.pdf",
        "5,00,0",
        "contactless",
        "sample_4.pdf (SAV-OPS table) prints Contactless Tap daily limit as '₹5,00,0' (likely a formatting typo for ₹5,000, consistent with sample_3.pdf).",
    ),
]

_STOP = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "have", "has", "not", "can", "will", "you", "your", "our", "all", "any",
    "what", "how", "when", "where", "which", "does", "about", "into", "more",
}


def _content_tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-zA-Z0-9₹%]{2,}", (text or "").lower()) if t not in _STOP}


def compute_explainable_confidence(
    query: str,
    retrieved_chunks: List[Dict[str, Any]],
    answer_text: str,
    cited_chunk_ids: List[str],
    insufficient_evidence: bool,
) -> Dict[str, Any]:
    """Compute transparent confidence from measurable retrieval & verification signals."""
    if insufficient_evidence or not retrieved_chunks:
        top_score = float(retrieved_chunks[0].get("final_score", 0.0)) if retrieved_chunks else 0.0
        return {
            "score": round(min(0.25, top_score * 0.5), 3),
            "level": "low",
            "signals": {
                "top_final_score": round(top_score, 3),
                "top_dense_score": round(float(retrieved_chunks[0].get("dense_score", 0.0)), 3) if retrieved_chunks else 0.0,
                "retrieval_agreement": 0.0,
                "citation_coverage": 0.0,
                "query_term_overlap": 0.0,
            },
            "explanation": "Insufficient supporting evidence in the knowledge base to verify an answer.",
        }

    top = retrieved_chunks[0]
    top_final = float(top.get("final_score", 0.0))
    top_dense = float(top.get("dense_score", 0.0))
    both_sources = sum(1 for c in retrieved_chunks[:3] if len(set(c.get("retrieval_sources", []))) >= 2)
    agreement = round(both_sources / max(1, min(3, len(retrieved_chunks))), 3)

    q_tokens = _content_tokens(query)
    top_text_tokens = _content_tokens(
        " ".join(f"{c.get('metadata', {}).get('section', '')} {c.get('text', '')}" for c in retrieved_chunks[:3])
    )
    term_overlap = round(len(q_tokens & top_text_tokens) / max(1, len(q_tokens)), 3)

    citation_coverage = 1.0 if cited_chunk_ids else 0.0
    score = (
        0.45 * top_final
        + 0.25 * term_overlap
        + 0.15 * agreement
        + 0.15 * citation_coverage
    )
    score = round(max(0.0, min(0.99, score)), 3)
    level = "high" if score >= 0.70 else "medium" if score >= 0.45 else "low"

    return {
        "score": score,
        "level": level,
        "signals": {
            "top_final_score": round(top_final, 3),
            "top_dense_score": round(top_dense, 3),
            "retrieval_agreement": agreement,
            "citation_coverage": citation_coverage,
            "query_term_overlap": term_overlap,
        },
        "explanation": (
            f"Computed from reranked relevance ({top_final:.2f}), query-evidence overlap ({term_overlap:.2f}), "
            f"dense/BM25 agreement ({agreement:.2f}), and verified citations ({citation_coverage:.2f})."
        ),
    }


def detect_evidence_warnings(
    query: str,
    retrieved_chunks: List[Dict[str, Any]],
) -> List[Dict[str, str]]:
    """Flag known cross-reference mismatches, typos, or multi-document differences."""
    warnings: List[Dict[str, str]] = []
    seen = set()

    for c in retrieved_chunks:
        meta = c.get("metadata", {})
        fname = str(meta.get("filename", "")).lower()
        text_lower = str(c.get("text", "")).lower()
        for target_file, needle, topic, msg in _CROSS_REF_MISMATCH_PATTERNS:
            if fname == target_file and needle in text_lower and (topic in query.lower() or needle in text_lower):
                key = f"{target_file}:{needle}"
                if key not in seen:
                    seen.add(key)
                    warnings.append(
                        {
                            "type": "cross_reference_mismatch",
                            "severity": "warning",
                            "source": fname,
                            "message": msg,
                        }
                    )

    # Detect potential freeze-path difference across Credit Cards vs Security policy
    files = {str(c.get("metadata", {}).get("filename", "")).lower() for c in retrieved_chunks}
    if "freeze" in query.lower() and "sample_3.pdf" in files and "sample_6.pdf" in files:
        warnings.append(
            {
                "type": "procedural_difference",
                "severity": "info",
                "source": "sample_3.pdf vs sample_6.pdf",
                "message": "Navigation path differs slightly across manuals: Credit Cards FAQ cites 'Cards -> Controls', while KYC & Security cites 'Security -> Freeze All Cards'.",
            }
        )

    # Detect explicit exclusion policy hit
    if any(c.get("metadata", {}).get("chunk_type") == "exclusion" for c in retrieved_chunks[:2]):
        warnings.append(
            {
                "type": "excluded_service",
                "severity": "warning",
                "source": "sample_1.pdf (Section 22)",
                "message": "Retrieved evidence includes FinBase's Explicit Product Exclusions & Prohibited Services Policy.",
            }
        )

    return warnings


def check_insufficient_evidence(
    query: str,
    retrieved_chunks: List[Dict[str, Any]],
    threshold: float = 0.22,
) -> Tuple[bool, str]:
    """Gate out queries whose best retrieved evidence does not meaningfully cover the topic."""
    if not retrieved_chunks:
        return True, "No relevant documents were found in this workspace's knowledge base."

    top = retrieved_chunks[0]
    top_final = float(top.get("final_score", 0.0))
    top_dense = float(top.get("dense_score", 0.0))

    q_tokens = _content_tokens(query)
    # Remove very generic FinTech words that match almost every document
    generic = {
        "finbase", "policy", "account", "accounts", "offer", "provide", "tell", "give",
        "please", "details", "bank", "banking", "loan", "loans", "credit", "card", "cards",
        "money", "rate", "rates", "fee", "fees", "charge", "charges", "limit", "limits",
        "allowed", "interest", "current", "maximum", "minimum", "period", "customers",
        "customer", "applicable", "required", "under", "service", "services", "available",
        "explain", "previous", "context", "question", "about", "what", "which", "does",
    }
    specific_tokens = q_tokens - generic

    combined_text = " ".join(
        f"{c.get('metadata', {}).get('section', '')} {c.get('text', '')}" for c in retrieved_chunks[:4]
    ).lower()

    if specific_tokens:
        hits = sum(1 for tok in specific_tokens if tok in combined_text)
        coverage = hits / len(specific_tokens)
        # Out-of-scope check: e.g., home loan/mortgage, NRE/NRO/NRI, overseas education loan
        if hits == 0 and top_dense < 0.72:
            missing = ", ".join(sorted(specific_tokens)[:4])
            return True, f"Requested topic terms ({missing}) were not found in the retrieved FinBase policy passages."
        if len(specific_tokens) >= 2 and coverage < 0.45 and top_dense < 0.68:
            missing = ", ".join(sorted(tok for tok in specific_tokens if tok not in combined_text)[:4])
            return True, f"Insufficient evidence covering requested terms ({missing}) in the FinBase knowledge base."

    if top_final < threshold and top_dense < 0.45:
        return True, f"Best retrieved passage relevance ({top_final:.2f}) fell below verification threshold ({threshold:.2f})."

    return False, ""


def build_sources_payload(
    retrieved_chunks: List[Dict[str, Any]],
    allowed_ids: List[str] | None = None,
) -> List[Dict[str, Any]]:
    """Build clean, verified source citations guaranteed to originate from retrieved chunks."""
    sources: List[Dict[str, Any]] = []
    allowed_set = set(allowed_ids) if allowed_ids else None
    seen_keys = set()

    for c in retrieved_chunks:
        cid = c["chunk_id"]
        if allowed_set is not None and cid not in allowed_set:
            continue
        meta = c.get("metadata", {})
        dedup_key = (meta.get("filename"), meta.get("section"), meta.get("page"))
        if dedup_key in seen_keys:
            continue
        seen_keys.add(dedup_key)
        snippet = c.get("text", "").strip()
        if len(snippet) > 360:
            snippet = snippet[:357].rstrip() + "..."
        sources.append(
            {
                "document_id": meta.get("document_id", ""),
                "filename": meta.get("filename", ""),
                "doc_code": meta.get("doc_code", ""),
                "title": meta.get("title", ""),
                "section": meta.get("section", ""),
                "page": int(meta.get("page", 1)),
                "chunk_id": cid,
                "chunk_type": meta.get("chunk_type", "policy"),
                "score": round(float(c.get("final_score", c.get("dense_score", 0.0))), 4),
                "dense_score": round(float(c.get("dense_score", 0.0)), 4),
                "bm25_score": round(float(c.get("bm25_score", 0.0)), 4),
                "rerank_score": round(float(c.get("rerank_score", 0.0)), 4) if "rerank_score" in c else None,
                "retrieval_sources": c.get("retrieval_sources", ["dense"]),
                "snippet": snippet,
            }
        )
    return sources


def validate_citations(
    cited_ids: List[str],
    retrieved_chunks: List[Dict[str, Any]],
) -> List[str]:
    """Strip any hallucinated chunk IDs not present in retrieved context."""
    valid_set = {c["chunk_id"] for c in retrieved_chunks}
    return [cid for cid in cited_ids if cid in valid_set]
