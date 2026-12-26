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
from app.db.models import Document, DocumentChunk, User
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
