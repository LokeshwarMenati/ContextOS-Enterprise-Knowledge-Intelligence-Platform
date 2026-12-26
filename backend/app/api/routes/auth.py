"""Authentication, registration, workspace, and user management routes."""

import re
import secrets
from typing import List

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.auth.audit import log_audit_event
from app.auth.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
)
from app.core.config import get_settings
from app.core.rate_limit import enforce_rate_limit
from app.db.models import User, Workspace
from app.db.session import get_db

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication & Workspaces"])


class GoogleAuthRequest(BaseModel):
    credential: str = Field(min_length=20)
    workspace_name: str = Field(default="", max_length=120)


class RegisterRequest(BaseModel):
    email: str = Field(min_length=5, max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=6, max_length=128)
    workspace_name: str = Field(min_length=2, max_length=120)
    domain: str = Field(default="fintech_support")


class LoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str


class CreateMemberRequest(BaseModel):
    email: str = Field(min_length=5, max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=6, max_length=128)
    role: str = Field(default="analyst", pattern="^(admin|analyst|support_agent|viewer)$")


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "workspace"


def _user_dto(user: User, ws: Workspace | None = None) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "workspace_id": user.workspace_id,
        "workspace_name": ws.name if ws else "",
        "workspace_slug": ws.slug if ws else "",
        "is_active": user.is_active,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    s = get_settings()
    enforce_rate_limit(
        request=request,
        response=response,
        bucket="auth_register",
        max_requests=s.rate_limit_register_per_min,
        fail_closed=s.rate_limit_auth_fail_closed,
    )
    if db.query(User).filter(User.email == payload.email.lower()).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    base_slug = _slugify(payload.workspace_name)
    slug = base_slug
    counter = 1
    while db.query(Workspace).filter(Workspace.slug == slug).first():
        counter += 1
        slug = f"{base_slug}-{counter}"

    ws = Workspace(
        slug=slug,
        name=payload.workspace_name.strip(),
        domain=payload.domain,
        description=f"Workspace for {payload.workspace_name.strip()}",
    )
    db.add(ws)
    db.commit()
    db.refresh(ws)

    user = User(
        workspace_id=ws.id,
        email=payload.email.lower(),
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role="admin",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    log_audit_event(
        db,
        action="workspace_registered",
        workspace_id=ws.id,
        user_id=user.id,
        user_email=user.email,
        resource_type="workspace",
        resource_id=ws.id,
        details={"workspace_name": ws.name},
    )
    return {
        "access_token": create_access_token(user),
        "token_type": "bearer",
        "user": _user_dto(user, ws),
    }


@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    s = get_settings()
    enforce_rate_limit(
        request=request,
        response=response,
        bucket="auth_login",
        max_requests=s.rate_limit_login_per_min,
        fail_closed=s.rate_limit_auth_fail_closed,
    )
    user = db.query(User).filter(User.email == payload.email.lower(), User.is_active.is_(True)).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    ws = db.query(Workspace).filter(Workspace.id == user.workspace_id).first()
    log_audit_event(
        db,
        action="user_login",
        workspace_id=user.workspace_id,
        user_id=user.id,
        user_email=user.email,
        resource_type="user",
        resource_id=user.id,
    )
    return {
        "access_token": create_access_token(user),
        "token_type": "bearer",
        "user": _user_dto(user, ws),
    }


@router.get("/config")
def auth_config():
    """Public auth configuration (Google OAuth client ID is safe to expose)."""
    s = get_settings()
    return {
        "google_enabled": bool(s.google_client_id),
        "google_client_id": s.google_client_id,
    }


@router.post("/google")
def google_sign_in(
    payload: GoogleAuthRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Verify a real Google Identity Services ID token and sign in / provision account."""
    s = get_settings()
    enforce_rate_limit(
        request=request,
        response=response,
        bucket="auth_google",
        max_requests=s.rate_limit_google_auth_per_min,
        fail_closed=s.rate_limit_auth_fail_closed,
    )
    if not s.google_client_id:
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID to .env and restart the backend.",
        )

    # Verify token via Google's tokeninfo endpoint using POST form body
    # so the ID token never appears in URLs or HTTP client request logs.
    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(
                "https://oauth2.googleapis.com/tokeninfo",
                data={"id_token": payload.credential},
            )
        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid Google ID token.")
        info = resp.json()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="Failed to verify Google token.")

    if info.get("aud") != s.google_client_id:
        raise HTTPException(status_code=401, detail="Google token audience mismatch.")
    if str(info.get("email_verified", "")).lower() != "true":
        raise HTTPException(status_code=401, detail="Google email must be verified.")

    email = str(info.get("email", "")).lower().strip()
    full_name = str(info.get("name") or email.split("@")[0]).strip()
    if not email:
        raise HTTPException(status_code=400, detail="Google account did not return an email.")

    user = db.query(User).filter(User.email == email).first()
    if user:
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is inactive.",
            )
        ws = db.query(Workspace).filter(Workspace.id == user.workspace_id).first()
        action = "google_login"
    else:
        # Always provision a dedicated, isolated workspace for new Google sign-ins
        # (never auto-join the shared default demo workspace).
        ws_name = payload.workspace_name.strip() or f"{full_name}'s Workspace"
        base_slug = _slugify(ws_name)
        slug = base_slug
        counter = 1
        while db.query(Workspace).filter(Workspace.slug == slug).first():
            counter += 1
            slug = f"{base_slug}-{counter}"
        ws = Workspace(
            slug=slug,
            name=ws_name,
            domain="enterprise",
            description=f"Google OAuth workspace for {full_name}",
        )
        db.add(ws)
        db.commit()
        db.refresh(ws)
        role = "admin"

        user = User(
            workspace_id=ws.id,
            email=email,
            full_name=full_name,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            role=role,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        action = "google_register"

    log_audit_event(
        db,
        action=action,
        workspace_id=user.workspace_id,
        user_id=user.id,
        user_email=user.email,
        resource_type="user",
        resource_id=user.id,
        details={"provider": "google"},
    )
    return {
        "access_token": create_access_token(user),
        "token_type": "bearer",
        "user": _user_dto(user, ws),
    }


@router.get("/me")
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ws = db.query(Workspace).filter(Workspace.id == user.workspace_id).first()
    return _user_dto(user, ws)


@router.get("/members")
def list_members(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> List[dict]:
    ws = db.query(Workspace).filter(Workspace.id == user.workspace_id).first()
    members = db.query(User).filter(User.workspace_id == user.workspace_id).order_by(User.created_at).all()
    return [_user_dto(m, ws) for m in members]


@router.post("/members", status_code=status.HTTP_201_CREATED)
def add_member(
    payload: CreateMemberRequest,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if db.query(User).filter(User.email == payload.email.lower()).first():
        raise HTTPException(status_code=400, detail="Email already registered.")
    member = User(
        workspace_id=admin.workspace_id,
        email=payload.email.lower(),
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
    )
    db.add(member)
    db.commit()
    db.refresh(member)
    ws = db.query(Workspace).filter(Workspace.id == admin.workspace_id).first()
    log_audit_event(
        db,
        action="member_created",
        workspace_id=admin.workspace_id,
        user_id=admin.id,
        user_email=admin.email,
        resource_type="user",
        resource_id=member.id,
        details={"role": member.role, "member_email": member.email},
    )
    return _user_dto(member, ws)
