"""Reproducible chunking strategy comparison across all 6 FinBase PDFs.

Compares Fixed-Size (900 chars, 120 overlap) vs Structure-Aware + Canonical Deduplication.
Run from project root:
    python eval/compare_chunking.py
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.ingestion.pdf_loader import load_pdf
from app.processing.chunker import (
    chunk_document_fixed_size,
    chunk_document_structure_aware,
    summarize_chunking_stats,
)


def main() -> None:
    pdfs = sorted((ROOT / "data" / "raw").glob("sample_*.pdf"))
    if not pdfs:
        raise SystemExit("No sample_*.pdf files found in data/raw")

    fixed_total = 0
    sa_raw = 0
    sa_unique = 0
    sa_dups = 0
    pages_total = 0

    print(f"{'Document':<14} {'Pages':>5} {'Fixed':>7} {'SA Raw':>7} {'Unique':>7} {'Dups':>6} {'Dedup %':>8}")
    print("-" * 62)

    for pdf in pdfs:
        doc = load_pdf(pdf)
        fx = chunk_document_fixed_size(doc, chunk_size=900, chunk_overlap=120)
        sa = chunk_document_structure_aware(doc, chunk_size=900, chunk_overlap=120)
        st = summarize_chunking_stats(sa)

        pages_total += doc.page_count
        fixed_total += len(fx)
        sa_raw += st["total"]
        sa_unique += st["unique"]
        sa_dups += st["duplicates"]

        print(
            f"{pdf.name:<14} {doc.page_count:>5} {len(fx):>7} "
            f"{st['total']:>7} {st['unique']:>7} {st['duplicates']:>6} "
            f"{st['duplicate_ratio'] * 100:>7.1f}%"
        )

    print("-" * 62)
    overall_pct = (sa_dups / max(1, sa_raw)) * 100
    print(
        f"{'TOTAL':<14} {pages_total:>5} {fixed_total:>7} "
        f"{sa_raw:>7} {sa_unique:>7} {sa_dups:>6} {overall_pct:>7.1f}%"
    )
    print(f"\nVector index storage savings (SA+Dedup vs SA Raw): {overall_pct:.1f}%")
    print(f"Vector index storage savings (SA+Dedup vs Fixed):  {((fixed_total - sa_unique) / max(1, fixed_total)) * 100:.1f}%")


if __name__ == "__main__":
    main()
