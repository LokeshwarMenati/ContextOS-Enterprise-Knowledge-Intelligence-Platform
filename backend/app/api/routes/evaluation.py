"""Evaluation Framework routes for running real benchmarks and comparing retrieval configs."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.security import get_current_user, get_user_workspace, require_roles
from app.db.models import EvaluationRun, User
from app.db.session import get_db
from app.evaluation.runner import load_eval_dataset, run_evaluation
from app.retrieval.retriever import RetrievalMode

router = APIRouter(prefix="/api/v1/evaluation", tags=["RAG Evaluation"])


class RunEvalRequest(BaseModel):
    retrieval_mode: RetrievalMode = "hybrid_rerank"
    config_name: Optional[str] = None
    top_k: int = Field(default=5, ge=1, le=10)
    use_live_llm: bool = False


@router.get("/dataset")
def get_eval_dataset(user: User = Depends(get_current_user)):
    return {"questions": load_eval_dataset()}


@router.get("/runs")
def list_eval_runs(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    runs = (
        db.query(EvaluationRun)
        .filter(EvaluationRun.workspace_id == ws.id)
        .order_by(EvaluationRun.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "config_name": r.config_name,
            "dataset_name": r.dataset_name,
            "metrics": r.metrics_json,
            "total_questions": r.total_questions,
            "avg_latency_ms": r.avg_latency_ms,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in runs
    ]


@router.get("/runs/{run_id}")
def get_eval_run(
    run_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    r = db.query(EvaluationRun).filter(EvaluationRun.id == run_id, EvaluationRun.workspace_id == ws.id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Evaluation run not found.")
    return {
        "id": r.id,
        "config_name": r.config_name,
        "dataset_name": r.dataset_name,
        "metrics": r.metrics_json,
        "per_question": r.per_question_json,
        "total_questions": r.total_questions,
        "avg_latency_ms": r.avg_latency_ms,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


@router.post("/run")
def trigger_eval_run(
    payload: RunEvalRequest,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    ws = get_user_workspace(db, user)
    run = run_evaluation(
        db=db,
        workspace_id=ws.id,
        retrieval_mode=payload.retrieval_mode,
        config_name=payload.config_name,
        top_k=payload.top_k,
        use_live_llm=payload.use_live_llm,
    )
    return {
        "id": run.id,
        "config_name": run.config_name,
        "metrics": run.metrics_json,
        "per_question": run.per_question_json,
        "created_at": run.created_at.isoformat() if run.created_at else None,
    }
