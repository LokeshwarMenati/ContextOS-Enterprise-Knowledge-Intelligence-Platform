"""Document management, multi-format upload, chunk inspection, and re-indexing routes."""

import shutil
from pathlib import Path
from typing import List, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.auth.audit import log_audit_event
from app.auth.security import get_current_user, get_user_workspace, require_roles
from app.core.cache import query_cache
from app.core.config import get_settings
from app.core.rate_limit import enforce_rate_limit
from app.db.models import Document, DocumentChunk, User, Workspace
from app.db.session import get_db
from app.ingestion.indexer import index_file_into_workspace
from app.ingestion.multi_loader import validate_upload_file
from app.retrieval.retriever import get_retrieval_service
from app.vectorstore.store import get_vector_store

router = APIRouter(prefix="/api/v1/documents", tags=["Knowledge Base & Documents"])


def _doc_dto(d: Document) -> dict:
    return {
        "id": d.id,
        "workspace_id": d.workspace_id,
        "filename": d.filename,
        "title": d.title,
        "doc_code": d.doc_code,
        "effective_date": d.effective_date,
        "issuing_authority": d.issuing_authority,
        "file_type": d.file_type,
        "file_size_bytes": d.file_size_bytes,
        "content_hash": d.content_hash[:12],
        "version": d.version,
        "page_count": d.page_count,
        "chunk_count": d.chunk_count,
        "unique_chunk_count": d.unique_chunk_count,
        "duplicate_chunk_count": d.duplicate_chunk_count,
        "status": d.status,
        "error_message": d.error_message,
        "embedding_model": d.embedding_model,
        "created_at": d.created_at.isoformat() if d.created_at else None,
        "updated_at": d.updated_at.isoformat() if d.updated_at else None,
    }


@router.get("")
def list_documents(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[dict]:
    ws = get_user_workspace(db, user)
    docs = (
        db.query(Document)
        .filter(Document.workspace_id == ws.id)
        .order_by(Document.filename)
        .all()
    )
    return [_doc_dto(d) for d in docs]


@router.post("/load-demo-corpus")
def load_demo_corpus(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Safely clone the 6 approved public FinBase sample PDFs and their pre-computed
    embeddings into the authenticated user's own isolated workspace.
    - Never shares private tenant data or other users' uploads.
    - Never re-runs PyMuPDF/ONNX embedding at runtime (fast & <5 MB RAM on 512 MB hosts).
    """
    settings = get_settings()
    ws = get_user_workspace(db, user)
    demo_ws = db.query(Workspace).filter(Workspace.slug == settings.default_workspace_slug).first()
    if not demo_ws:
        raise HTTPException(status_code=503, detail="Public FinBase demo corpus is unavailable.")

    approved_names = {f"sample_{i}.pdf" for i in range(1, 7)}
    src_docs = (
        db.query(Document)
        .filter(
            Document.workspace_id == demo_ws.id,
            Document.filename.in_(approved_names),
            Document.status == "indexed",
        )
        .order_by(Document.filename)
        .all()
    )
    if not src_docs:
        raise HTTPException(status_code=503, detail="Public FinBase demo corpus is not indexed.")

    if ws.id == demo_ws.id:
        return {"loaded": 0, "skipped": len(src_docs), "documents": [_doc_dto(d) for d in src_docs]}

    existing_hashes = {
        d.filename: d.content_hash
        for d in db.query(Document).filter(Document.workspace_id == ws.id).all()
    }
    vs = get_vector_store()
    src_col = vs.get_collection(demo_ws.id)

    loaded_count = 0
    skipped_count = 0
    for src_doc in src_docs:
        if src_doc.filename in existing_hashes:
            skipped_count += 1
            continue

        new_doc = Document(
            workspace_id=ws.id,
            filename=src_doc.filename,
            title=src_doc.title,
            doc_code=src_doc.doc_code,
            effective_date=src_doc.effective_date,
            issuing_authority=src_doc.issuing_authority,
            file_type=src_doc.file_type,
            file_size_bytes=src_doc.file_size_bytes,
            storage_path=src_doc.storage_path,
            content_hash=src_doc.content_hash,
            version=src_doc.version,
            page_count=src_doc.page_count,
            chunk_count=src_doc.chunk_count,
            unique_chunk_count=src_doc.unique_chunk_count,
            duplicate_chunk_count=src_doc.duplicate_chunk_count,
            status="indexed",
            metadata_json=dict(src_doc.metadata_json or {}),
            embedding_model=src_doc.embedding_model,
        )
        db.add(new_doc)
        db.flush()

        src_chunks = (
            db.query(DocumentChunk)
            .filter(DocumentChunk.document_id == src_doc.id)
            .order_by(DocumentChunk.chunk_index)
            .all()
        )
        # First pass: create new chunks and map old chunk id -> new chunk id
        id_map = {}
        new_chunks_by_old_id = {}
        for sc in src_chunks:
            new_cid = f"{new_doc.id}_c{sc.chunk_index:04d}"
            id_map[sc.id] = new_cid
            nc = DocumentChunk(
                id=new_cid,
                document_id=new_doc.id,
                workspace_id=ws.id,
                chunk_index=sc.chunk_index,
                section=sc.section,
                page_number=sc.page_number,
                chunk_type=sc.chunk_type,
                text=sc.text,
                char_count=sc.char_count,
                content_fingerprint=sc.content_fingerprint,
                is_duplicate=sc.is_duplicate,
                canonical_chunk_id=None,
                metadata_json=dict(sc.metadata_json or {}),
            )
            db.add(nc)
            new_chunks_by_old_id[sc.id] = nc

        for sc in src_chunks:
            if sc.canonical_chunk_id and sc.canonical_chunk_id in id_map:
                new_chunks_by_old_id[sc.id].canonical_chunk_id = id_map[sc.canonical_chunk_id]

        # Copy pre-computed embeddings from the public demo ChromaDB collection into this workspace
        canonical_old_ids = [sc.id for sc in src_chunks if not sc.is_duplicate]
        if canonical_old_ids:
            fetched = src_col.get(ids=canonical_old_ids, include=["embeddings", "documents", "metadatas"])
            f_ids = fetched.get("ids") or []
            f_embs = fetched.get("embeddings")
            f_docs = fetched.get("documents") or []
            f_metas = fetched.get("metadatas") or []
            if len(f_ids) > 0 and f_embs is not None and len(f_embs) == len(f_ids):
                new_ids = []
                new_embs = []
                new_texts = []
                new_metas = []
                for old_id, emb, text, meta in zip(f_ids, f_embs, f_docs, f_metas):
                    mapped_id = id_map.get(old_id)
                    if not mapped_id:
                        continue
                    m = dict(meta or {})
                    m["workspace_id"] = str(ws.id)
                    m["document_id"] = str(new_doc.id)
                    m["chunk_id"] = mapped_id
                    new_ids.append(mapped_id)
                    new_embs.append([float(x) for x in emb])
                    new_texts.append(text)
                    new_metas.append(m)
                vs.upsert_chunks(ws.id, new_ids, new_texts, new_embs, new_metas)

        loaded_count += 1

    db.commit()
    get_retrieval_service().invalidate_workspace_bm25(ws.id)
    query_cache.clear()

    log_audit_event(
        db,
        action="demo_corpus_loaded",
        workspace_id=ws.id,
        user_id=user.id,
        user_email=user.email,
        resource_type="workspace",
        resource_id=ws.id,
        details={"loaded": loaded_count, "skipped": skipped_count},
    )

    all_docs = (
        db.query(Document)
        .filter(Document.workspace_id == ws.id)
        .order_by(Document.filename)
        .all()
    )
    return {"loaded": loaded_count, "skipped": skipped_count, "documents": [_doc_dto(d) for d in all_docs]}


@router.post("/upload")
async def upload_document(
    request: Request,
    response: Response,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    enforce_rate_limit(
        request=request,
        response=response,
        bucket="doc_upload",
        max_requests=settings.rate_limit_upload_per_min,
    )
    ws = get_user_workspace(db, user)
    filename = file.filename or "uploaded_file"
    raw_bytes = await file.read()

    try:
        validate_upload_file(filename, len(raw_bytes))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    ws_upload_dir = Path(settings.upload_dir) / ws.id
    ws_upload_dir.mkdir(parents=True, exist_ok=True)
    safe_name = f"{uuid4().hex[:8]}_{Path(filename).name}"
    dest = ws_upload_dir / safe_name
    dest.write_bytes(raw_bytes)

    try:
        doc = index_file_into_workspace(
            db=db,
            workspace_id=ws.id,
            file_path=dest,
            original_filename=Path(filename).name,
            reindex_if_exists=False,
        )
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Failed to process document: {exc}")

    log_audit_event(
        db,
        action="document_uploaded",
        workspace_id=ws.id,
        user_id=user.id if user else None,
        user_email=user.email if user else "demo",
        resource_type="document",
        resource_id=doc.id,
        details={"filename": doc.filename, "chunks": doc.unique_chunk_count},
    )
    return _doc_dto(doc)


@router.post("/{document_id}/reindex")
def reindex_document(
    document_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    doc = db.query(Document).filter(Document.id == document_id, Document.workspace_id == ws.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found in this workspace.")
    if not doc.storage_path or not Path(doc.storage_path).exists():
        raise HTTPException(status_code=404, detail="Source file missing from storage.")

    updated = index_file_into_workspace(
        db=db,
        workspace_id=ws.id,
        file_path=Path(doc.storage_path),
        original_filename=doc.filename,
        reindex_if_exists=True,
    )
    log_audit_event(
        db,
        action="document_reindexed",
        workspace_id=ws.id,
        user_id=user.id if user else None,
        user_email=user.email if user else "demo",
        resource_type="document",
        resource_id=updated.id,
        details={"version": updated.version},
    )
    return _doc_dto(updated)


@router.delete("/{document_id}")
def delete_document(
    document_id: str,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    doc = db.query(Document).filter(Document.id == document_id, Document.workspace_id == ws.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found in this workspace.")

    get_vector_store().delete_document_chunks(ws.id, doc.id)
    filename = doc.filename
    db.delete(doc)
    db.commit()
    get_retrieval_service().invalidate_workspace_bm25(ws.id)
    query_cache.clear()

    log_audit_event(
        db,
        action="document_deleted",
        workspace_id=ws.id,
        user_id=user.id if user else None,
        user_email=user.email if user else "demo",
        resource_type="document",
        resource_id=document_id,
        details={"filename": filename},
    )
    return {"deleted": True, "document_id": document_id, "filename": filename}


@router.get("/{document_id}/file")
def get_document_file(
    document_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Serve the original workspace-scoped PDF/file for the inline Document Viewer."""
    ws = get_user_workspace(db, user)
    doc = db.query(Document).filter(Document.id == document_id, Document.workspace_id == ws.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found in this workspace.")

    settings = get_settings()
    file_path = Path(doc.storage_path) if doc.storage_path else None
    if not file_path or not file_path.exists():
        candidate = Path(settings.raw_docs_dir) / Path(doc.filename).name
        file_path = candidate if candidate.exists() else None
    if not file_path or not file_path.exists():
        raise HTTPException(status_code=404, detail="Source file not found on disk.")

    media_type = "application/pdf" if file_path.suffix.lower() == ".pdf" else "application/octet-stream"
    return FileResponse(
        path=str(file_path),
        media_type=media_type,
        headers={"Content-Disposition": f'inline; filename="{Path(doc.filename).name}"'},
    )


@router.get("/{document_id}/chunks")
def get_document_chunks(
    document_id: str,
    include_duplicates: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    doc = db.query(Document).filter(Document.id == document_id, Document.workspace_id == ws.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found in this workspace.")
    q = db.query(DocumentChunk).filter(DocumentChunk.document_id == doc.id)
    if not include_duplicates:
        q = q.filter(DocumentChunk.is_duplicate.is_(False))
    rows = q.order_by(DocumentChunk.chunk_index).limit(limit).all()
    return {
        "document_id": doc.id,
        "filename": doc.filename,
        "total_chunks": doc.chunk_count,
        "unique_chunks": doc.unique_chunk_count,
        "duplicate_chunks": doc.duplicate_chunk_count,
        "chunks": [
            {
                "id": c.id,
                "chunk_index": c.chunk_index,
                "section": c.section,
                "page": c.page_number,
                "chunk_type": c.chunk_type,
                "char_count": c.char_count,
                "is_duplicate": c.is_duplicate,
                "canonical_chunk_id": c.canonical_chunk_id,
                "text": c.text,
            }
            for c in rows
        ],
    }
