"""Data Analysis Intelligence routes for safe CSV/XLSX profiling and NL queries."""

from pathlib import Path
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.analytics.data_engine import answer_safe_data_question, profile_dataset
from app.auth.security import get_current_user, get_user_workspace
from app.core.config import get_settings
from app.core.rate_limit import enforce_rate_limit

MAX_DATASET_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB
from app.db.models import DatasetFile, User
from app.db.session import get_db

router = APIRouter(prefix="/api/v1/analytics", tags=["Data Analysis Intelligence"])


class DataQueryRequest(BaseModel):
    question: str = Field(min_length=2, max_length=500)


@router.get("/datasets")
def list_datasets(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    rows = db.query(DatasetFile).filter(DatasetFile.workspace_id == ws.id).order_by(DatasetFile.created_at.desc()).all()
    return [
        {
            "id": r.id,
            "filename": r.filename,
            "file_type": r.file_type,
            "row_count": r.row_count,
            "column_count": r.column_count,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.post("/datasets/upload")
async def upload_dataset(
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
        bucket="analytics_upload",
        max_requests=settings.rate_limit_upload_per_min,
    )
    ws = get_user_workspace(db, user)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".csv", ".xlsx", ".xls"):
        raise HTTPException(status_code=400, detail="Only CSV and Excel (.xlsx/.xls) datasets are supported here.")

    raw_bytes = await file.read()
    if len(raw_bytes) > MAX_DATASET_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Dataset exceeds the 25 MB upload limit.")
    ds_dir = Path(settings.upload_dir) / ws.id / "datasets"
    ds_dir.mkdir(parents=True, exist_ok=True)
    dest = ds_dir / f"{uuid4().hex[:8]}_{Path(file.filename or 'data.csv').name}"
    dest.write_bytes(raw_bytes)

    try:
        prof = profile_dataset(str(dest), preview_rows=10)
    except Exception as exc:
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=f"Failed to profile dataset: {exc}")

    ds = DatasetFile(
        workspace_id=ws.id,
        filename=Path(file.filename or "data.csv").name,
        file_type=ext.lstrip("."),
        storage_path=str(dest.resolve()),
        row_count=prof["row_count"],
        column_count=prof["column_count"],
        schema_json=prof,
    )
    db.add(ds)
    db.commit()
    db.refresh(ds)
    return {"id": ds.id, "filename": ds.filename, **prof}


@router.post("/datasets/load-sample")
def load_sample_dataset(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create and profile a sample FinBase customer support & transaction CSV dataset."""
    ws = get_user_workspace(db, user)
    settings = get_settings()
    ds_dir = Path(settings.upload_dir) / ws.id / "datasets"
    ds_dir.mkdir(parents=True, exist_ok=True)
    filename = "finbase_support_tickets_sample.csv"
    dest = ds_dir / filename

    existing = (
        db.query(DatasetFile)
        .filter(DatasetFile.workspace_id == ws.id, DatasetFile.filename == filename)
        .first()
    )
    if existing and Path(existing.storage_path).exists():
        return {"id": existing.id, "filename": existing.filename, **profile_dataset(existing.storage_path)}

    csv_content = """ticket_id,product,channel,resolution_hours,amount_inr,sla_breached,status
TKT-1001,UPI & Payments,In-App Chat,18.5,2500,No,Resolved
TKT-1002,Personal Loan,Email,42.0,150000,Yes,Escalated
TKT-1003,Credit Card,In-App Chat,12.0,8400,No,Resolved
TKT-1004,Fixed Deposit,Phone,28.0,50000,No,Resolved
TKT-1005,UPI & Payments,In-App Chat,64.5,1200,Yes,Resolved
TKT-1006,KYC & Security,Video Call,9.0,,No,Resolved
TKT-1007,Savings Account,Email,21.5,15000,No,Resolved
TKT-1008,Personal Loan,Phone,51.0,220000,Yes,Open
TKT-1009,Credit Card,In-App Chat,15.0,4999,No,Resolved
TKT-1010,UPI & Payments,Phone,72.0,9800,Yes,Escalated
TKT-1011,Fixed Deposit,Email,19.0,100000,No,Resolved
TKT-1012,KYC & Security,In-App Chat,6.5,,No,Resolved
TKT-1013,Credit Card,Email,34.0,18500,No,Resolved
TKT-1014,Savings Account,In-App Chat,11.0,3200,No,Resolved
TKT-1015,Personal Loan,Email,29.5,350000,No,Resolved
"""
    dest.write_text(csv_content, encoding="utf-8")
    prof = profile_dataset(str(dest), preview_rows=10)
    ds = DatasetFile(
        workspace_id=ws.id,
        filename=filename,
        file_type="csv",
        storage_path=str(dest.resolve()),
        row_count=prof["row_count"],
        column_count=prof["column_count"],
        schema_json=prof,
    )
    db.add(ds)
    db.commit()
    db.refresh(ds)
    return {"id": ds.id, "filename": ds.filename, **prof}


@router.get("/datasets/{dataset_id}/profile")
def get_profile(
    dataset_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    ds = db.query(DatasetFile).filter(DatasetFile.id == dataset_id, DatasetFile.workspace_id == ws.id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found in this workspace.")
    return {"id": ds.id, "filename": ds.filename, **profile_dataset(ds.storage_path)}


@router.post("/datasets/{dataset_id}/query")
def query_dataset(
    dataset_id: str,
    payload: DataQueryRequest,
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(
        request=request,
        response=response,
        bucket="analytics_query",
        max_requests=get_settings().rate_limit_analytics_per_min,
    )
    ws = get_user_workspace(db, user)
    ds = db.query(DatasetFile).filter(DatasetFile.id == dataset_id, DatasetFile.workspace_id == ws.id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found in this workspace.")
    return answer_safe_data_question(ds.storage_path, payload.question)
