"""Seed default FinBase workspace, admin user, and index the 6 supplied PDFs."""

from pathlib import Path

from sqlalchemy.orm import Session

from app.auth.security import hash_password, verify_password
from app.core.config import get_settings
from app.core.logging import get_logger
from app.db.models import User, Workspace
from app.db.session import SessionLocal, init_db
from app.ingestion.indexer import index_file_into_workspace

logger = get_logger(__name__)

_INSECURE_DEV_PASSWORDS = ("ChangeMe123!", "password", "admin123", "admin")


def seed_default_workspace(db: Session, index_pdfs: bool = True) -> Workspace:
    settings = get_settings()
    ws = db.query(Workspace).filter(Workspace.slug == settings.default_workspace_slug).first()
    if not ws:
        ws = Workspace(
            slug=settings.default_workspace_slug,
            name=settings.default_workspace_name,
            domain="fintech_support",
            description="Default ARTH FinTech Customer Support workspace powered by the 6 FinBase policy PDFs.",
        )
        db.add(ws)
        db.commit()
        db.refresh(ws)

    admin = db.query(User).filter(User.email == settings.default_admin_email.lower()).first()
    if settings.is_production:
        # Never auto-create a default admin or allow insecure dev passwords in production
        if admin is not None and any(
            verify_password(pw, admin.password_hash) for pw in _INSECURE_DEV_PASSWORDS
        ):
            raise RuntimeError(
                "Insecure default admin credentials detected in production database. "
                "Rotate or deactivate the default admin account before starting in production."
            )
    elif not admin:
        admin = User(
            workspace_id=ws.id,
            email=settings.default_admin_email.lower(),
            full_name="FinBase Admin",
            password_hash=hash_password(settings.default_admin_password),
            role="admin",
        )
        db.add(admin)
        db.commit()

    if index_pdfs:
        raw_dir = Path(settings.raw_docs_dir)
        if raw_dir.exists():
            pdfs = sorted(raw_dir.glob("*.pdf"))
            for pdf in pdfs:
                try:
                    index_file_into_workspace(db=db, workspace_id=ws.id, file_path=pdf)
                except Exception as exc:
                    logger.error(f"Failed seeding {pdf.name}: {exc}")
    return ws


if __name__ == "__main__":
    from app.core.logging import configure_logging

    configure_logging()
    init_db()
    with SessionLocal() as session:
        workspace = seed_default_workspace(session, index_pdfs=True)
        print(f"Seeded workspace '{workspace.name}' ({workspace.id})")
