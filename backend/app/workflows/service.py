"""Controlled Workflow Assistant — draft-only business workflows grounded in retrieved policies."""

from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.db.models import WorkflowDraft
from app.rag.pipeline import get_rag_pipeline

_TEMPLATES = {
    "customer_reply": (
        "Subject: Update Regarding Your Inquiry\n\n"
        "Dear Customer,\n\n"
        "Thank you for contacting FinBase Support. Based on our verified policy documentation:\n\n"
        "{body}\n\n"
        "Please let us know if you need any further clarification. For urgent fraud concerns, "
        "contact our 24/7 helpline at 1800-FIN-BASE (1800-346-2273).\n\n"
        "Warm regards,\nFinBase Support Team\n[DRAFT — Requires Human Review Before Sending]"
    ),
    "incident_report": (
        "INTERNAL INCIDENT / DISPUTE DRAFT\n"
        "Issue Summary: {title}\n\n"
        "Applicable Policy Evidence:\n{body}\n\n"
        "Recommended Next Steps:\n"
        "1. Verify customer UTR/account identifiers in core system.\n"
        "2. Confirm SLA deadline against policy matrix.\n"
        "3. Escalate to Level 2 Grievance Officer if unresolved past SLA.\n\n"
        "[DRAFT — No Official Records Modified]"
    ),
    "policy_clarification": (
        "POLICY CLARIFICATION REQUEST\n"
        "Topic: {title}\n\n"
        "Current Documented Guidance:\n{body}\n\n"
        "Action Requested:\n"
        "Please confirm authoritative wording and publish an updated versioned policy if applicable.\n"
        "[DRAFT — Pending Compliance Review]"
    ),
    "action_summary": (
        "ACTION-ITEM SUMMARY\n"
        "Context: {title}\n\n"
        "Verified Findings:\n{body}\n\n"
        "[DRAFT — Human Approval Required]"
    ),
}


def create_workflow_draft(
    db: Session,
    workspace_id: str,
    user_id: Optional[str],
    workflow_type: str,
    title: str,
    prompt: str,
) -> WorkflowDraft:
    rag = get_rag_pipeline()
    rag_res = rag.answer(db=db, workspace_id=workspace_id, query=prompt, top_k=4)
    template = _TEMPLATES.get(workflow_type, _TEMPLATES["customer_reply"])
    draft_text = template.format(title=title, body=rag_res["answer"])

    draft = WorkflowDraft(
        workspace_id=workspace_id,
        created_by=user_id,
        workflow_type=workflow_type,
        title=title,
        prompt=prompt,
        draft_content=draft_text,
        sources_json=rag_res.get("sources", []),
        status="pending_approval",
    )
    db.add(draft)
    db.commit()
    db.refresh(draft)
    return draft
