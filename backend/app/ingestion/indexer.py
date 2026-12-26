"""Orchestrates end-to-end document ingestion -> cleaning -> chunking -> embedding -> indexing."""

from pathlib import Path
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.core.cache import query_cache
from app.core.config import get_settings
from app.core.logging import get_logger
from app.db.models import Document, DocumentChunk
from app.embeddings.embedder import get_embedding_engine
from app.ingestion.multi_loader import load_document
from app.processing.chunker import chunk_document_structure_aware, summarize_chunking_stats
from app.retrieval.retriever import get_retrieval_service
from app.vectorstore.store import get_vector_store

logger = get_logger(__name__)


def index_file_into_workspace(
    db: Session,
    workspace_id: str,
    file_path: Path,
    original_filename: str | None = None,
    reindex_if_exists: bool = False,
) -> Document:
    """Ingest, process, embed, and store a document into a workspace."""
    settings = get_settings()
    extracted = load_document(file_path)
    if original_filename:
        extracted.filename = original_filename

    # Duplicate document detection within the same workspace
    existing = (
        db.query(Document)
        .filter(Document.workspace_id == workspace_id, Document.content_hash == extracted.content_hash)
        .first()
    )
    if existing and not reindex_if_exists:
        return existing

    if existing and reindex_if_exists:
        # Clean old vector entries & chunks before re-indexing
        get_vector_store().delete_document_chunks(workspace_id, existing.id)
        db.query(DocumentChunk).filter(DocumentChunk.document_id == existing.id).delete()
        doc_row = existing
        doc_row.version += 1
        doc_row.status = "processing"
        doc_row.error_message = None
    else:
        doc_row = Document(
            workspace_id=workspace_id,
            filename=extracted.filename,
            title=extracted.title,
            doc_code=extracted.doc_code,
            effective_date=extracted.effective_date,
            issuing_authority=extracted.issuing_authority,
            file_type=extracted.file_type,
            file_size_bytes=extracted.file_size_bytes,
            content_hash=extracted.content_hash,
            storage_path=extracted.storage_path,
            page_count=extracted.page_count,
            status="processing",
            metadata_json=extracted.metadata,
        )
        db.add(doc_row)
    db.commit()
    db.refresh(doc_row)

    try:
        processed_chunks = chunk_document_structure_aware(
            extracted,
            chunk_size=settings.chunk_size,
            chunk_overlap=settings.chunk_overlap,
            deduplicate_within_doc=True,
        )
        stats = summarize_chunking_stats(processed_chunks)

        # Persist all chunks (including duplicate flags for transparency/auditing)
        chunk_rows: List[DocumentChunk] = []
        canonical_map: Dict[str, str] = {}
        vector_ids: List[str] = []
        vector_texts: List[str] = []
        vector_metas: List[Dict[str, Any]] = []

        for pc in processed_chunks:
            cid = f"{doc_row.id}_c{pc.chunk_index:04d}"
            canonical_id = None
            if not pc.is_duplicate:
                canonical_map[pc.content_fingerprint] = cid
            else:
                canonical_id = canonical_map.get(pc.content_fingerprint)

            chunk_rows.append(
                DocumentChunk(
                    id=cid,
                    workspace_id=workspace_id,
                    document_id=doc_row.id,
                    chunk_index=pc.chunk_index,
                    section=pc.section,
                    page_number=pc.page_number,
                    chunk_type=pc.chunk_type,
                    text=pc.text,
                    char_count=pc.char_count,
                    content_fingerprint=pc.content_fingerprint,
                    is_duplicate=pc.is_duplicate,
                    canonical_chunk_id=canonical_id,
                    metadata_json=pc.metadata,
                )
            )
            # Only index canonical unique chunks into ChromaDB to prevent top-k clone flooding
            if not pc.is_duplicate:
                vector_ids.append(cid)
                embed_text = f"{doc_row.title} | {pc.section}\n{pc.text}"
                vector_texts.append(embed_text)
                vector_metas.append(
                    {
                        "workspace_id": workspace_id,
                        "document_id": doc_row.id,
                        "filename": doc_row.filename,
                        "title": doc_row.title,
                        "doc_code": doc_row.doc_code,
                        "effective_date": doc_row.effective_date,
                        "section": pc.section,
                        "page": pc.page_number,
                        "chunk_type": pc.chunk_type,
                        "content_fingerprint": pc.content_fingerprint,
                    }
                )

        db.add_all(chunk_rows)

        embedder = get_embedding_engine()
        embeddings = embedder.embed_texts(vector_texts)
        get_vector_store().upsert_chunks(
            workspace_id=workspace_id,
            chunk_ids=vector_ids,
            texts=[
                c.text for c in processed_chunks if not c.is_duplicate
            ],
            embeddings=embeddings,
            metadatas=vector_metas,
        )

        doc_row.chunk_count = stats["total"]
        doc_row.unique_chunk_count = stats["unique"]
        doc_row.duplicate_chunk_count = stats["duplicates"]
        doc_row.embedding_model = embedder.model_name
        doc_row.status = "indexed"
        doc_row.error_message = None
        db.commit()
        db.refresh(doc_row)

        # Invalidate BM25 and query caches for this workspace
        get_retrieval_service().invalidate_workspace_bm25(workspace_id)
        query_cache.clear()

        logger.info(
            f"Indexed document {doc_row.filename}",
            extra={
                "extra_fields": {
                    "workspace_id": workspace_id,
                    "doc_id": doc_row.id,
                    "pages": doc_row.page_count,
                    "chunks_total": stats["total"],
                    "chunks_unique": stats["unique"],
                    "chunks_dup": stats["duplicates"],
                }
            },
        )
        return doc_row

    except Exception as exc:
        doc_row.status = "failed"
        doc_row.error_message = str(exc)
        db.commit()
        raise
