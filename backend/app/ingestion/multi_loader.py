"""Multi-format document loader supporting PDF, DOCX, TXT, CSV, and XLSX."""

from pathlib import Path
from typing import Set

import pandas as pd
from docx import Document as DocxDocument

from app.ingestion.pdf_loader import compute_sha256, load_pdf
from app.ingestion.schemas import ExtractedDocument, ExtractedPage

SUPPORTED_EXTENSIONS: Set[str] = {".pdf", ".docx", ".txt", ".md", ".csv", ".xlsx", ".xls"}
MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024  # 25 MB


def validate_upload_file(filename: str, size_bytes: int) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(SUPPORTED_EXTENSIONS))}"
        )
    if size_bytes <= 0:
        raise ValueError("Uploaded file is empty.")
    if size_bytes > MAX_FILE_SIZE_BYTES:
        raise ValueError(f"File exceeds maximum size limit of {MAX_FILE_SIZE_BYTES // (1024 * 1024)} MB.")
    return ext.lstrip(".")


def load_docx(file_path: Path) -> ExtractedDocument:
    doc = DocxDocument(str(file_path))
    parts = []
    for p in doc.paragraphs:
        if p.text.strip():
            parts.append(p.text.strip())
    for table in doc.tables:
        rows = []
        for row in table.rows:
            rows.append(" | ".join(cell.text.strip().replace("\n", " ") for cell in row.cells))
        if rows:
            parts.append("\n".join(rows))
    text = "\n".join(parts)
    if not text.strip():
        raise ValueError(f"No extractable text found in DOCX: {file_path.name}")
    title = doc.paragraphs[0].text.strip()[:200] if doc.paragraphs and doc.paragraphs[0].text.strip() else file_path.stem
    return ExtractedDocument(
        filename=file_path.name,
        file_type="docx",
        file_size_bytes=file_path.stat().st_size,
        content_hash=compute_sha256(file_path),
        storage_path=str(file_path.resolve()),
        title=title,
        pages=[ExtractedPage(page_number=1, raw_text=text, has_table_hint=bool(doc.tables))],
    )


def load_txt(file_path: Path) -> ExtractedDocument:
    text = file_path.read_text(encoding="utf-8", errors="replace")
    if not text.strip():
        raise ValueError(f"No text content found in file: {file_path.name}")
    first_line = next((ln.strip() for ln in text.splitlines() if ln.strip()), file_path.stem)
    return ExtractedDocument(
        filename=file_path.name,
        file_type=file_path.suffix.lower().lstrip("."),
        file_size_bytes=file_path.stat().st_size,
        content_hash=compute_sha256(file_path),
        storage_path=str(file_path.resolve()),
        title=first_line[:200],
        pages=[ExtractedPage(page_number=1, raw_text=text)],
    )


def load_tabular_as_text(file_path: Path, max_rows_per_page: int = 50) -> ExtractedDocument:
    ext = file_path.suffix.lower()
    if ext == ".csv":
        df = pd.read_csv(file_path)
    else:
        df = pd.read_excel(file_path)
    pages = []
    headers = " | ".join(str(c) for c in df.columns)
    for start in range(0, max(1, len(df)), max_rows_per_page):
        slice_df = df.iloc[start : start + max_rows_per_page]
        lines = [f"Columns: {headers}"]
        for idx, row in slice_df.iterrows():
            lines.append(f"Row {idx + 1}: " + " | ".join(f"{col}={row[col]}" for col in df.columns))
        pages.append(
            ExtractedPage(
                page_number=len(pages) + 1,
                raw_text="\n".join(lines),
                has_table_hint=True,
            )
        )
    return ExtractedDocument(
        filename=file_path.name,
        file_type=ext.lstrip("."),
        file_size_bytes=file_path.stat().st_size,
        content_hash=compute_sha256(file_path),
        storage_path=str(file_path.resolve()),
        title=file_path.stem.replace("_", " ").title(),
        pages=pages,
        metadata={"row_count": len(df), "column_count": len(df.columns), "columns": list(df.columns)},
    )


def load_document(file_path: Path) -> ExtractedDocument:
    ext = file_path.suffix.lower()
    if ext == ".pdf":
        return load_pdf(file_path)
    if ext == ".docx":
        return load_docx(file_path)
    if ext in (".txt", ".md"):
        return load_txt(file_path)
    if ext in (".csv", ".xlsx", ".xls"):
        return load_tabular_as_text(file_path)
    raise ValueError(f"Unsupported document format: {ext}")
