"""Persistent ChromaDB vector store with strict workspace/tenant collection isolation."""

import re
import threading
from typing import Any, Dict, List, Optional

import chromadb
from chromadb.config import Settings as ChromaSettings

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

_SAFE_NAME_RE = re.compile(r"[^a-zA-Z0-9_\-]")


class VectorStore:
    """Manages persistent workspace-scoped ChromaDB collections."""

    def __init__(self, persist_dir: Optional[str] = None, collection_prefix: Optional[str] = None) -> None:
        settings = get_settings()
        self.persist_dir = persist_dir or settings.chroma_persist_dir
        self.collection_prefix = collection_prefix or settings.chroma_collection_prefix
        self._client = chromadb.PersistentClient(
            path=self.persist_dir,
            settings=ChromaSettings(anonymized_telemetry=False),
        )
        self._lock = threading.Lock()

    def _collection_name(self, workspace_id: str) -> str:
        safe = _SAFE_NAME_RE.sub("_", workspace_id)
        name = f"{self.collection_prefix}{safe}"
        # Chroma requires 3..63 chars
        return name[:63]

    def get_collection(self, workspace_id: str):
        name = self._collection_name(workspace_id)
        return self._client.get_or_create_collection(
            name=name,
            metadata={"hnsw:space": "cosine", "workspace_id": workspace_id},
        )

    def upsert_chunks(
        self,
        workspace_id: str,
        chunk_ids: List[str],
        texts: List[str],
        embeddings: List[List[float]],
        metadatas: List[Dict[str, Any]],
    ) -> int:
        if not chunk_ids:
            return 0
        # Ensure every metadata dict has clean primitive values and workspace_id
        clean_metas: List[Dict[str, Any]] = []
        for meta in metadatas:
            clean: Dict[str, Any] = {"workspace_id": str(workspace_id)}
            for k, v in meta.items():
                if isinstance(v, (str, int, float, bool)):
                    clean[k] = v
                elif v is not None:
                    clean[k] = str(v)
            clean_metas.append(clean)

        with self._lock:
            col = self.get_collection(workspace_id)
            batch = 100
            for i in range(0, len(chunk_ids), batch):
                col.upsert(
                    ids=chunk_ids[i : i + batch],
                    documents=texts[i : i + batch],
                    embeddings=embeddings[i : i + batch],
                    metadatas=clean_metas[i : i + batch],
                )
        return len(chunk_ids)

    def delete_document_chunks(self, workspace_id: str, document_id: str) -> None:
        with self._lock:
            col = self.get_collection(workspace_id)
            try:
                col.delete(where={"document_id": document_id})
            except Exception as exc:
                logger.warning(f"Delete document chunks warning: {exc}")

    def delete_workspace_collection(self, workspace_id: str) -> None:
        name = self._collection_name(workspace_id)
        with self._lock:
            try:
                self._client.delete_collection(name=name)
            except Exception:
                pass

    def query(
        self,
        workspace_id: str,
        query_embedding: List[float],
        top_k: int = 15,
        document_ids: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        col = self.get_collection(workspace_id)
        count = col.count()
        if count == 0:
            return []

        where_filter: Optional[Dict[str, Any]] = {"workspace_id": workspace_id}
        if document_ids:
            if len(document_ids) == 1:
                where_filter = {"$and": [{"workspace_id": workspace_id}, {"document_id": document_ids[0]}]}
            else:
                where_filter = {
                    "$and": [
                        {"workspace_id": workspace_id},
                        {"document_id": {"$in": document_ids}},
                    ]
                }

        n_results = min(top_k, count)
        res = col.query(
            query_embeddings=[query_embedding],
            n_results=n_results,
            where=where_filter,
            include=["documents", "metadatas", "distances"],
        )

        docs = (res.get("documents") or [[]])[0]
        metas = (res.get("metadatas") or [[]])[0]
        dists = (res.get("distances") or [[]])[0]
        ids = (res.get("ids") or [[]])[0]

        hits: List[Dict[str, Any]] = []
        for idx, cid in enumerate(ids):
            dist = float(dists[idx]) if idx < len(dists) else 1.0
            # Cosine distance -> similarity score in [0, 1]
            sim = max(0.0, min(1.0, 1.0 - dist))
            hits.append(
                {
                    "chunk_id": cid,
                    "text": docs[idx] if idx < len(docs) else "",
                    "metadata": metas[idx] if idx < len(metas) else {},
                    "dense_score": round(sim, 4),
                    "distance": round(dist, 4),
                }
            )
        return hits

    def count(self, workspace_id: str) -> int:
        try:
            return int(self.get_collection(workspace_id).count())
        except Exception:
            return 0

    def list_collections(self) -> List[str]:
        return [c.name for c in self._client.list_collections()]


_store_singleton: Optional[VectorStore] = None
_store_lock = threading.Lock()


def get_vector_store() -> VectorStore:
    global _store_singleton
    if _store_singleton is None:
        with _store_lock:
            if _store_singleton is None:
                _store_singleton = VectorStore()
    return _store_singleton
