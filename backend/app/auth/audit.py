"""Audit logging helper for enterprise governance and security tracking."""

from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.db.models import AuditLog


def log_audit_event(
    db: Session,
    action: str,
    workspace_id: Optional[str] = None,
    user_id: Optional[str] = None,
    user_email: str = "system",
    resource_type: str = "",
    resource_id: str = "",
    details: Optional[Dict[str, Any]] = None,
    status: str = "success",
) -> AuditLog:
    event = AuditLog(
        workspace_id=workspace_id,
        user_id=user_id,
        user_email=user_email,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        details_json=details or {},
        status=status,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return event
