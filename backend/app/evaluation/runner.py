"""Automated RAG Evaluation Runner measuring Retrieval, Groundedness, Citations & Latency."""

import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import EvaluationRun
from app.rag.pipeline import get_rag_pipeline
from app.retrieval.retriever import RetrievalMode


def load_eval_dataset(dataset_path: str | None = None) -> List[Dict[str, Any]]:
    settings = get_settings()
    path = Path(dataset_path or settings.eval_dataset_path)
    if not path.exists():
        raise FileNotFoundError(f"Evaluation dataset not found: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def run_evaluation(
    db: Session,
    workspace_id: str,
    retrieval_mode: RetrievalMode = "hybrid_rerank",
    config_name: str | None = None,
    top_k: int = 5,
    dataset_path: str | None = None,
    use_live_llm: bool = False,
) -> EvaluationRun:
    settings = get_settings()
    dataset = load_eval_dataset(dataset_path)
    rag = get_rag_pipeline()
    name = config_name or f"{retrieval_mode}_top{top_k}"

    recall_scores: List[float] = []
    precision_scores: List[float] = []
    mrr_scores: List[float] = []
    correctness_scores: List[float] = []
    citation_precision_scores: List[float] = []
    latencies: List[float] = []
    unanswerable_total = 0
    unanswerable_abstained = 0
    answerable_grounded = 0
    answerable_total = 0
    per_question: List[Dict[str, Any]] = []

    for item in dataset:
        qid = item["id"]
        question = item["question"]
        expected_sources = set(item.get("expected_sources", []))
        expected_keywords = item.get("expected_keywords", [])
        is_answerable = bool(item.get("answerable", True))

        t0 = time.perf_counter()
        res = rag.answer(
            db=db,
            workspace_id=workspace_id,
            query=question,
            retrieval_mode=retrieval_mode,
            top_k=top_k,
            use_cache=False,
            provider_override=None if use_live_llm else "extractive",
        )
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        latencies.append(elapsed_ms)

        retrieved_files = [s.get("filename", "") for s in res.get("sources", [])]
        retrieved_set = set(retrieved_files)
        ans_lower = res.get("answer", "").lower()

        if is_answerable:
            answerable_total += 1
            # Recall@K: fraction of expected source docs retrieved
            if expected_sources:
                hit_docs = expected_sources & retrieved_set
                rec = len(hit_docs) / len(expected_sources)
                prec = sum(1 for f in retrieved_files if f in expected_sources) / max(1, len(retrieved_files))
                rr = 0.0
                for rank, f in enumerate(retrieved_files, start=1):
                    if f in expected_sources:
                        rr = 1.0 / rank
                        break
                recall_scores.append(rec)
                precision_scores.append(prec)
                mrr_scores.append(rr)
                citation_precision_scores.append(prec)
            else:
                rec, prec, rr = 1.0, 1.0, 1.0

            # Keyword-based answer correctness (deterministic, never fabricated)
            if expected_keywords:
                kw_hits = sum(1 for kw in expected_keywords if kw.lower() in ans_lower)
                corr = kw_hits / len(expected_keywords)
            else:
                corr = 1.0 if not res["insufficient_evidence"] else 0.0
            correctness_scores.append(corr)

            if not res["insufficient_evidence"] and len(res.get("sources", [])) > 0:
                answerable_grounded += 1

            per_question.append(
                {
                    "id": qid,
                    "category": item.get("category", "answerable"),
                    "question": question,
                    "answerable": True,
                    "insufficient_evidence": res["insufficient_evidence"],
                    "recall": round(rec, 3),
                    "precision": round(prec, 3),
                    "mrr": round(rr, 3),
                    "correctness": round(corr, 3),
                    "confidence": res["confidence"]["score"],
                    "latency_ms": elapsed_ms,
                    "retrieved_sources": list(dict.fromkeys(retrieved_files)),
                    "expected_sources": list(expected_sources),
                }
            )
        else:
            unanswerable_total += 1
            abstained = bool(res["insufficient_evidence"])
            if abstained:
                unanswerable_abstained += 1
            per_question.append(
                {
                    "id": qid,
                    "category": item.get("category", "unanswerable"),
                    "question": question,
                    "answerable": False,
                    "insufficient_evidence": abstained,
                    "abstained_correctly": abstained,
                    "confidence": res["confidence"]["score"],
                    "latency_ms": elapsed_ms,
                    "retrieved_sources": list(dict.fromkeys(retrieved_files)),
                    "expected_sources": [],
                }
            )

    def _avg(vals: List[float]) -> float:
        return round(sum(vals) / len(vals), 4) if vals else 0.0

    abstention_rate = round(unanswerable_abstained / max(1, unanswerable_total), 4)
    unsupported_rate = round(1.0 - abstention_rate, 4) if unanswerable_total else 0.0
    groundedness_rate = round(answerable_grounded / max(1, answerable_total), 4)

    metrics = {
        "config_name": name,
        "retrieval_mode": retrieval_mode,
        "top_k": top_k,
        "recall_at_k": _avg(recall_scores),
        "precision_at_k": _avg(precision_scores),
        "mrr": _avg(mrr_scores),
        "answer_correctness": _avg(correctness_scores),
        "groundedness_rate": groundedness_rate,
        "citation_precision": _avg(citation_precision_scores),
        "abstention_accuracy": abstention_rate,
        "unsupported_answer_rate": unsupported_rate,
        "avg_latency_ms": round(sum(latencies) / max(1, len(latencies)), 1),
        "answerable_count": answerable_total,
        "unanswerable_count": unanswerable_total,
    }

    run = EvaluationRun(
        workspace_id=workspace_id,
        config_name=name,
        dataset_name=Path(dataset_path or settings.eval_dataset_path).name,
        metrics_json=metrics,
        per_question_json=per_question,
        total_questions=len(dataset),
        avg_latency_ms=metrics["avg_latency_ms"],
    )
    db.add(run)
    db.commit()
    db.refresh(run)

    # Save reproducible JSON artifact
    out_path = Path(settings.eval_results_dir) / f"eval_{name}_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.json"
    out_path.write_text(
        json.dumps({"run_id": run.id, "metrics": metrics, "per_question": per_question}, indent=2),
        encoding="utf-8",
    )
    return run
