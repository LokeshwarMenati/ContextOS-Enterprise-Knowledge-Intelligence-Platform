"""Cross-encoder reranker with lazy loading and safe sigmoid normalization."""

import math
import threading
from typing import Any, Dict, List, Optional

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


def _sigmoid(x: float) -> float:
    try:
        return 1.0 / (1.0 + math.exp(-max(-20.0, min(20.0, x))))
    except OverflowError:
        return 0.0 if x < 0 else 1.0


class CrossEncoderReranker:
    def __init__(self, model_name: Optional[str] = None) -> None:
        settings = get_settings()
        self.model_name = model_name or settings.reranker_model
        self._model = None
        self._failed = False
        self._lock = threading.Lock()

    def _load(self) -> bool:
        if self._model is not None:
            return True
        if self._failed:
            return False
        with self._lock:
            if self._model is not None:
                return True
            settings = get_settings()
            if settings.embedding_provider == "onnx":
                # Fast deterministic lexical/policy reranker when running in ONNX CPU mode
                self._failed = True
                return False
            try:
                from sentence_transformers import CrossEncoder

                logger.info(f"Loading cross-encoder reranker: {self.model_name}")
                self._model = CrossEncoder(self.model_name)
                return True
            except Exception as exc:
                logger.warning(f"Cross-encoder unavailable, falling back to fusion scores: {exc}")
                self._failed = True
                return False

    def rerank(
        self,
        query: str,
        candidates: List[Dict[str, Any]],
        top_k: int = 6,
    ) -> List[Dict[str, Any]]:
        if not candidates:
            return []
        if not self._load() or self._model is None:
            import re

            q_low = (query or "").lower()
            q_tokens = {
                t for t in re.findall(r"[a-zA-Z0-9₹%]{2,}", q_low)
                if t not in {"the", "and", "for", "with", "what", "when", "where", "how", "does", "can", "from", "that", "this"}
            }
            exact_codes = re.findall(r"\b(?:u\d{2}|form\s*15[gh]|fb-[a-z0-9-]+|cibil)\b", q_low)
            wants_before = any(w in q_low for w in ("before", "prior", "under", "less than", "within"))
            wants_after = any(w in q_low for w in ("after", "beyond", "exceeding", "more than"))

            scored = []
            for c in candidates:
                item = dict(c)
                sec_low = c.get("metadata", {}).get("section", "").lower()
                txt = f"{sec_low} {c.get('text', '')}".lower()
                c_tokens = set(re.findall(r"[a-zA-Z0-9₹%]{2,}", txt))
                overlap = len(q_tokens & c_tokens) / max(1, len(q_tokens))
                sec_bonus = 0.08 if any(t in sec_low for t in q_tokens) else 0.0
                code_bonus = 0.14 if exact_codes and any(ec in txt for ec in exact_codes) else 0.0
                polarity_bonus = 0.0
                if wants_before and any(w in txt for w in ("prior to", "before ", "within ")):
                    polarity_bonus += 0.06
                elif wants_after and any(w in txt for w in ("after completing", "after ", "beyond ")):
                    polarity_bonus += 0.06
                ctype = c.get("metadata", {}).get("chunk_type", "")
                type_bonus = 0.05 if ctype in ("policy", "exclusion", "table") else 0.0
                score = (
                    0.38 * float(c.get("dense_score", 0.0))
                    + 0.24 * float(c.get("bm25_norm", 0.0))
                    + 0.30 * overlap
                    + sec_bonus
                    + code_bonus
                    + polarity_bonus
                    + type_bonus
                )
                item["rerank_score"] = round(min(0.99, score), 4)
                item["reranker_mode"] = "hybrid_lexical"
                scored.append(item)
            return sorted(scored, key=lambda x: x["rerank_score"], reverse=True)[:top_k]

        pairs = [(query, f"{c.get('metadata', {}).get('section', '')}\n{c.get('text', '')}") for c in candidates]
        raw_scores = self._model.predict(pairs)
        scored = []
        for c, rs in zip(candidates, raw_scores):
            norm = _sigmoid(float(rs))
            item = dict(c)
            item["rerank_raw"] = round(float(rs), 4)
            item["rerank_score"] = round(norm, 4)
            scored.append(item)

        scored.sort(key=lambda x: x["rerank_score"], reverse=True)
        return scored[:top_k]


_reranker_singleton: Optional[CrossEncoderReranker] = None
_reranker_lock = threading.Lock()


def get_reranker() -> CrossEncoderReranker:
    global _reranker_singleton
    if _reranker_singleton is None:
        with _reranker_lock:
            if _reranker_singleton is None:
                _reranker_singleton = CrossEncoderReranker()
    return _reranker_singleton
