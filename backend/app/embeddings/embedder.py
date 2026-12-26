"""Configurable embedding engine with batching, dimension validation, and caching."""

import hashlib
import threading
from typing import Dict, List, Optional

import numpy as np

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class EmbeddingEngine:
    """Wraps Sentence Transformers with dimension validation and lazy loading."""

    def __init__(self, model_name: Optional[str] = None, batch_size: Optional[int] = None) -> None:
        settings = get_settings()
        self.model_name = model_name or settings.embedding_model
        self.batch_size = batch_size or settings.embedding_batch_size
        self._model = None
        self._dimension: Optional[int] = None
        self._lock = threading.Lock()
        self._cache: Dict[str, List[float]] = {}

    def _load_model(self) -> None:
        if self._model is not None:
            return
        with self._lock:
            if self._model is not None:
                return
            settings = get_settings()
            if settings.embedding_provider == "onnx":
                from chromadb.utils.embedding_functions import DefaultEmbeddingFunction

                onnx_ef = DefaultEmbeddingFunction()
                probe = np.asarray(onnx_ef(["dimension check"]), dtype=np.float32)
                self._model = ("onnx", onnx_ef)
                self._dimension = int(probe.shape[-1])
                self.model_name = "all-MiniLM-L6-v2 (onnx)"
            else:
                try:
                    from sentence_transformers import SentenceTransformer

                    logger.info(f"Loading embedding model (SentenceTransformers): {self.model_name}")
                    st_model = SentenceTransformer(self.model_name)
                    probe = st_model.encode(["dimension check"], normalize_embeddings=True)
                    self._model = ("st", st_model)
                    self._dimension = int(probe.shape[-1])
                except Exception as st_exc:
                    logger.warning(
                        f"SentenceTransformers unavailable ({st_exc}); using ONNX all-MiniLM-L6-v2 via ChromaDB."
                    )
                    from chromadb.utils.embedding_functions import DefaultEmbeddingFunction

                    onnx_ef = DefaultEmbeddingFunction()
                    probe = np.asarray(onnx_ef(["dimension check"]), dtype=np.float32)
                    self._model = ("onnx", onnx_ef)
                    self._dimension = int(probe.shape[-1])
                    self.model_name = "all-MiniLM-L6-v2 (onnx)"
            logger.info(
                "Embedding model loaded",
                extra={"extra_fields": {"model": self.model_name, "dimension": self._dimension}},
            )

    @property
    def dimension(self) -> int:
        self._load_model()
        assert self._dimension is not None
        return self._dimension

    def embed_texts(self, texts: List[str], use_cache: bool = True) -> List[List[float]]:
        if not texts:
            return []
        self._load_model()
        assert self._model is not None
        backend_kind, model_obj = self._model

        results: List[Optional[List[float]]] = [None] * len(texts)
        missing_indices: List[int] = []
        missing_texts: List[str] = []

        for idx, t in enumerate(texts):
            key = hashlib.sha256(f"{self.model_name}:{t}".encode("utf-8")).hexdigest()[:24]
            if use_cache and key in self._cache:
                results[idx] = self._cache[key]
            else:
                missing_indices.append(idx)
                missing_texts.append(t)

        if missing_texts:
            if backend_kind == "st":
                raw_vecs = model_obj.encode(
                    missing_texts,
                    batch_size=self.batch_size,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                )
            else:
                # Batch ONNX inference cleanly
                batches = []
                for start in range(0, len(missing_texts), self.batch_size):
                    batches.extend(model_obj(missing_texts[start : start + self.batch_size]))
                raw_vecs = np.asarray(batches, dtype=np.float32)
                norms = np.linalg.norm(raw_vecs, axis=1, keepdims=True)
                norms = np.where(norms == 0, 1.0, norms)
                raw_vecs = raw_vecs / norms

            vectors = np.asarray(raw_vecs, dtype=np.float32)
            # Dimension validation
            if vectors.shape[1] != self._dimension:
                raise ValueError(
                    f"Embedding dimension mismatch: expected {self._dimension}, got {vectors.shape[1]}"
                )
            for pos, orig_idx in enumerate(missing_indices):
                vec_list = vectors[pos].tolist()
                results[orig_idx] = vec_list
                if use_cache and len(self._cache) < 2000:
                    key = hashlib.sha256(f"{self.model_name}:{texts[orig_idx]}".encode("utf-8")).hexdigest()[:24]
                    self._cache[key] = vec_list

        return [r for r in results if r is not None]

    def embed_query(self, query: str) -> List[float]:
        return self.embed_texts([query], use_cache=True)[0]


_engine_singleton: Optional[EmbeddingEngine] = None
_singleton_lock = threading.Lock()


def get_embedding_engine() -> EmbeddingEngine:
    global _engine_singleton
    if _engine_singleton is None:
        with _singleton_lock:
            if _engine_singleton is None:
                _engine_singleton = EmbeddingEngine()
    return _engine_singleton
