"""Controlled Workflow Assistant routes (draft-only with human approval & audit trail)."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.audit import log_audit_event
from app.auth.security import get_current_user, get_user_workspace, require_roles
from app.db.models import User, WorkflowDraft
from app.db.session import get_db
from app.workflows.service import create_workflow_draft

router = APIRouter(prefix="/api/v1/workflows", tags=["Controlled Workflows"])


class CreateWorkflowRequest(BaseModel):
    workflow_type: str = Field(pattern="^(customer_reply|incident_report|policy_clarification|action_summary)$")
    title: str = Field(min_length=3, max_length=200)
    prompt: str = Field(min_length=5, max_length=1500)


class ApprovalRequest(BaseModel):
    decision: str = Field(pattern="^(approved|rejected)$")
    note: str = Field(default="", max_length=500)


def _wf_dto(w: WorkflowDraft) -> dict:
    return {
        "id": w.id,
        "workflow_type": w.workflow_type,
        "title": w.title,
        "prompt": w.prompt,
        "draft_content": w.draft_content,
        "sources": w.sources_json,
        "status": w.status,
        "approved_by": w.approved_by,
        "approval_note": w.approval_note,
        "created_at": w.created_at.isoformat() if w.created_at else None,
        "updated_at": w.updated_at.isoformat() if w.updated_at else None,
    }


@router.get("")
def list_workflows(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    rows = db.query(WorkflowDraft).filter(WorkflowDraft.workspace_id == ws.id).order_by(WorkflowDraft.created_at.desc()).all()
    return [_wf_dto(w) for w in rows]


@router.post("/draft")
def draft_workflow(
    payload: CreateWorkflowRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    wf = create_workflow_draft(
        db=db,
        workspace_id=ws.id,
        user_id=user.id if user else None,
        workflow_type=payload.workflow_type,
        title=payload.title,
        prompt=payload.prompt,
    )
    log_audit_event(
        db,
        action="workflow_draft_created",
        workspace_id=ws.id,
        user_id=user.id if user else None,
        user_email=user.email if user else "demo",
        resource_type="workflow_draft",
        resource_id=wf.id,
        details={"workflow_type": wf.workflow_type, "title": wf.title},
    )
    return _wf_dto(wf)


@router.post("/{workflow_id}/review")
def review_workflow(
    workflow_id: str,
    payload: ApprovalRequest,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    wf = db.query(WorkflowDraft).filter(WorkflowDraft.id == workflow_id, WorkflowDraft.workspace_id == ws.id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow draft not found.")
    wf.status = payload.decision
    wf.approved_by = user.email if user else "demo-reviewer"
    wf.approval_note = payload.note
    db.commit()
    db.refresh(wf)
    log_audit_event(
        db,
        action=f"workflow_{payload.decision}",
        workspace_id=ws.id,
        user_id=user.id if user else None,
        user_email=user.email if user else "demo",
        resource_type="workflow_draft",
        resource_id=wf.id,
        details={"note": payload.note},
    )
    return _wf_dto(wf)
