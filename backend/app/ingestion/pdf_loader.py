"""PDF ingestion using PyMuPDF with metadata extraction and validation."""

import hashlib
import re
from pathlib import Path
from typing import Tuple

import pymupdf

from app.core.logging import get_logger
from app.ingestion.schemas import ExtractedDocument, ExtractedPage

logger = get_logger(__name__)

_DOC_CODE_RE = re.compile(r"Document Code:\s*([A-Z0-9\-]+)", re.IGNORECASE)
_EFFECTIVE_DATE_RE = re.compile(r"Effective Date:\s*([^\n]+)", re.IGNORECASE)
_AUTHORITY_RE = re.compile(r"Issuing Authority:\s*([^\n]+)", re.IGNORECASE)
_CLASSIFICATION_RE = re.compile(r"Classification:\s*([^\n]+)", re.IGNORECASE)


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(65536), b""):
            h.update(block)
    return h.hexdigest()


def _extract_header_metadata(first_page_text: str, fallback_name: str) -> Tuple[str, str, str, str, str]:
    lines = [ln.strip() for ln in first_page_text.splitlines() if ln.strip()]
    title_lines = []
    for ln in lines:
        if any(ln.lower().startswith(k) for k in ("document code:", "effective date:", "issuing authority:", "table of contents", "classification:")):
            break
        title_lines.append(ln)
        if len(title_lines) >= 2:
            break
    title = " ".join(title_lines).strip() or fallback_name

    doc_code_m = _DOC_CODE_RE.search(first_page_text)
    eff_m = _EFFECTIVE_DATE_RE.search(first_page_text)
    auth_m = _AUTHORITY_RE.search(first_page_text)
    cls_m = _CLASSIFICATION_RE.search(first_page_text)

    return (
        title,
        doc_code_m.group(1).strip() if doc_code_m else "",
        eff_m.group(1).strip() if eff_m else "",
        auth_m.group(1).strip() if auth_m else "",
        cls_m.group(1).strip() if cls_m else "",
    )


def load_pdf(file_path: Path) -> ExtractedDocument:
    """Extract page-by-page text and policy metadata from a PDF file."""
    path = Path(file_path)
    if not path.exists() or not path.is_file():
        raise FileNotFoundError(f"PDF file not found: {path}")
    if path.suffix.lower() != ".pdf":
        raise ValueError(f"Expected a .pdf file, got: {path.suffix}")

    file_size = path.stat().st_size
    if file_size == 0:
        raise ValueError(f"PDF file is empty: {path.name}")

    content_hash = compute_sha256(path)
    pages = []

    with pymupdf.open(str(path)) as doc:
        if doc.is_encrypted:
            raise ValueError(f"PDF is encrypted and cannot be processed: {path.name}")
        for idx in range(len(doc)):
            page = doc[idx]
            text = page.get_text("text") or ""
            # Heuristic table indicator (tabs, multiple spaces, or matrix keywords)
            has_table = bool(re.search(r"(Fee Item|Loan Slab Code|Tenure Bucket|Daily Balance Slab|Transaction Scenario|Protocol ID|Rule ID|Metric Code|Security Layer)", text))
            pages.append(
                ExtractedPage(
                    page_number=idx + 1,
                    raw_text=text,
                    has_table_hint=has_table,
                )
            )

    if not pages or sum(p.char_count for p in pages) == 0:
        raise ValueError(f"No extractable text found in PDF: {path.name}")

    title, doc_code, eff_date, authority, classification = _extract_header_metadata(
        pages[0].raw_text, path.stem
    )

    logger.info(
        f"Loaded PDF {path.name}",
        extra={
            "extra_fields": {
                "filename": path.name,
                "pages": len(pages),
                "doc_code": doc_code,
                "total_chars": sum(p.char_count for p in pages),
            }
        },
    )

    return ExtractedDocument(
        filename=path.name,
        file_type="pdf",
        file_size_bytes=file_size,
        content_hash=content_hash,
        storage_path=str(path.resolve()),
        title=title,
        doc_code=doc_code,
        effective_date=eff_date,
        issuing_authority=authority,
        pages=pages,
        metadata={
            "classification": classification,
            "total_chars": sum(p.char_count for p in pages),
        },
    )
