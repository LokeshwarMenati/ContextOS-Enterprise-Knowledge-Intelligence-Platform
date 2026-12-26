"""Safe CSV/XLSX Data Analysis Engine (no eval/exec of LLM-generated code)."""

from pathlib import Path
from typing import Any, Dict, List

import pandas as pd


def load_dataframe(storage_path: str) -> pd.DataFrame:
    path = Path(storage_path)
    if not path.exists():
        raise FileNotFoundError(f"Dataset file not found: {path.name}")
    if path.suffix.lower() == ".csv":
        return pd.read_csv(path)
    if path.suffix.lower() in (".xlsx", ".xls"):
        return pd.read_excel(path)
    raise ValueError(f"Unsupported tabular format: {path.suffix}")


def profile_dataset(storage_path: str, preview_rows: int = 10) -> Dict[str, Any]:
    df = load_dataframe(storage_path)
    columns_info: List[Dict[str, Any]] = []
    for col in df.columns:
        series = df[col]
        missing = int(series.isna().sum())
        info: Dict[str, Any] = {
            "name": str(col),
            "dtype": str(series.dtype),
            "missing_count": missing,
            "missing_pct": round(missing / max(1, len(df)) * 100, 2),
            "unique_count": int(series.nunique(dropna=True)),
        }
        if pd.api.types.is_numeric_dtype(series):
            non_null = series.dropna()
            if len(non_null) > 0:
                info["stats"] = {
                    "min": round(float(non_null.min()), 4),
                    "max": round(float(non_null.max()), 4),
                    "mean": round(float(non_null.mean()), 4),
                    "median": round(float(non_null.median()), 4),
                    "std": round(float(non_null.std()), 4) if len(non_null) > 1 else 0.0,
                }
        else:
            top_vals = series.dropna().astype(str).value_counts().head(5).to_dict()
            info["top_values"] = {str(k): int(v) for k, v in top_vals.items()}
        columns_info.append(info)

    preview = df.head(preview_rows).fillna("").to_dict(orient="records")
    # Convert non-JSON primitives cleanly
    clean_preview = [{str(k): (v if isinstance(v, (str, int, float, bool)) else str(v)) for k, v in row.items()} for row in preview]

    return {
        "row_count": int(len(df)),
        "column_count": int(len(df.columns)),
        "columns": columns_info,
        "preview": clean_preview,
    }


def answer_safe_data_question(storage_path: str, question: str) -> Dict[str, Any]:
    """Answer natural-language questions over CSV/XLSX using validated pandas operations only."""
    df = load_dataframe(storage_path)
    q = (question or "").lower().strip()
    num_cols = [c for c in df.columns if pd.api.types.is_numeric_dtype(df[c])]
    cat_cols = [c for c in df.columns if not pd.api.types.is_numeric_dtype(df[c])]

    # Match column referenced in question
    matched_num = next((c for c in num_cols if str(c).lower() in q), num_cols[0] if num_cols else None)
    matched_cat = next((c for c in cat_cols if str(c).lower() in q), cat_cols[0] if cat_cols else None)

    chart_data: List[Dict[str, Any]] = []
    answer = ""
    operation = "summary"

    if any(k in q for k in ("how many rows", "row count", "total records", "count")):
        operation = "row_count"
        answer = f"The dataset contains {len(df)} rows and {len(df.columns)} columns."
    elif any(k in q for k in ("missing", "null", "empty", "nan")):
        operation = "missing_values"
        miss = {str(c): int(df[c].isna().sum()) for c in df.columns}
        total_miss = sum(miss.values())
        answer = f"There are {total_miss} missing values across {len(df.columns)} columns."
        chart_data = [{"label": k, "value": v} for k, v in miss.items()]
    elif matched_num and any(k in q for k in ("average", "mean", "sum", "total", "max", "min", "median")):
        series = df[matched_num].dropna()
        if "sum" in q or "total" in q:
            operation = f"sum({matched_num})"
            val = float(series.sum())
            answer = f"Total (sum) of '{matched_num}' is {val:,.2f}."
        elif "max" in q or "highest" in q:
            operation = f"max({matched_num})"
            val = float(series.max())
            answer = f"Maximum value of '{matched_num}' is {val:,.2f}."
        elif "min" in q or "lowest" in q:
            operation = f"min({matched_num})"
            val = float(series.min())
            answer = f"Minimum value of '{matched_num}' is {val:,.2f}."
        elif "median" in q:
            operation = f"median({matched_num})"
            val = float(series.median())
            answer = f"Median of '{matched_num}' is {val:,.2f}."
        else:
            operation = f"mean({matched_num})"
            val = float(series.mean())
            answer = f"Average (mean) of '{matched_num}' is {val:,.2f}."
        if matched_cat:
            grouped = df.groupby(matched_cat)[matched_num].mean().head(10)
            chart_data = [{"label": str(k), "value": round(float(v), 2)} for k, v in grouped.items()]
    elif matched_cat:
        operation = f"value_counts({matched_cat})"
        vc = df[matched_cat].dropna().astype(str).value_counts().head(10)
        chart_data = [{"label": str(k), "value": int(v)} for k, v in vc.items()]
        answer = f"Top categories for '{matched_cat}': " + ", ".join(f"{k} ({v})" for k, v in list(vc.items())[:5]) + "."
    else:
        answer = f"Dataset summary: {len(df)} rows, {len(df.columns)} columns ({', '.join(map(str, df.columns[:8]))})."

    return {
        "question": question,
        "operation": operation,
        "answer": answer,
        "chart_data": chart_data,
        "safe_execution": True,
    }
