"""Advanced Document Intelligence routes: summarize, compare, conflicts & knowledge gaps."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth.security import get_current_user, get_user_workspace
from app.db.models import User
from app.db.session import get_db
from app.intelligence.analyzer import (
    compare_documents,
    detect_conflicts_and_gaps,
    summarize_document,
)

router = APIRouter(prefix="/api/v1/intelligence", tags=["Document Intelligence"])


class CompareRequest(BaseModel):
    doc_a_id: str
    doc_b_id: str


@router.get("/summarize/{document_id}")
def summarize(
    document_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    try:
        return summarize_document(db, ws.id, document_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/compare")
def compare(
    payload: CompareRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    try:
        return compare_documents(db, ws.id, payload.doc_a_id, payload.doc_b_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/conflicts-gaps")
def conflicts_and_gaps(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    return detect_conflicts_and_gaps(db, ws.id)
