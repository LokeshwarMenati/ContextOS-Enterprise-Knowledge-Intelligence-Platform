"""Structure-aware document chunker with section, table, FAQ, and duplicate detection.

Compares against a simple fixed-size character baseline for evaluation and documentation.
"""

import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from app.ingestion.schemas import ExtractedDocument
from app.processing.cleaner import clean_text, compute_fingerprint, is_toc_block

_SECTION_HEADING_RE = re.compile(
    r"^(Section\s+[A-Z0-9\.\-]+:\s*[^\n]+|\d+\.\d+\s+[A-Z][^\n]+)",
    re.MULTILINE,
)
_FAQ_ITEM_RE = re.compile(r"^(Q\d{3}:\s*.+)$", re.MULTILINE)


@dataclass
class ProcessedChunk:
    chunk_index: int
    section: str
    page_number: int
    chunk_type: str  # policy, section, table, faq, exclusion
    text: str
    char_count: int
    content_fingerprint: str
    is_duplicate: bool = False
    canonical_chunk_id: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)


def _classify_chunk_type(section: str, text: str) -> str:
    lower_sec = section.lower()
    lower_txt = text.lower()
    if "exclusion" in lower_sec or "prohibited" in lower_sec or "explicitly does not offer" in lower_txt:
        return "exclusion"
    if re.match(r"^Q\d{3}:", text.strip()):
        return "faq"
    if any(k in lower_sec for k in ("matrix", "schedule", "charges", "fees", "sla")):
        return "table"
    if any(k in lower_txt for k in ("tenure bucket", "daily balance slab", "loan slab code", "fee item", "protocol id", "rule id", "metric code", "security layer")):
        return "table"
    return "policy"


def _split_long_text(text: str, max_chars: int, overlap_chars: int) -> List[str]:
    """Split text along paragraph/sentence boundaries preserving overlap."""
    text = text.strip()
    if len(text) <= max_chars:
        return [text] if text else []

    paragraphs = [p.strip() for p in text.split("\n") if p.strip()]
    chunks: List[str] = []
    current = ""

    for para in paragraphs:
        if len(current) + len(para) + 1 <= max_chars:
            current = f"{current}\n{para}".strip() if current else para
        else:
            if current:
                chunks.append(current)
                tail = current[-overlap_chars:].strip() if overlap_chars > 0 else ""
                # Align tail to a word boundary
                if " " in tail:
                    tail = tail.split(" ", 1)[1]
                current = f"{tail}\n{para}".strip() if tail else para
            else:
                # Single very long paragraph: hard split with overlap
                start = 0
                while start < len(para):
                    end = min(len(para), start + max_chars)
                    chunks.append(para[start:end].strip())
                    if end >= len(para):
                        break
                    start = max(start + 1, end - overlap_chars)
                current = ""

    if current:
        chunks.append(current)
    return [c for c in chunks if len(c) >= 25]


def _extract_section_blocks_from_page(
    cleaned_text: str,
    current_section: str,
) -> Tuple[List[Tuple[str, str]], str]:
    """Split a cleaned page into (section_name, content) pairs, handling FAQs cleanly."""
    if is_toc_block(cleaned_text):
        # Strip TOC lines up to the first actual Section 1 body block
        m = re.search(r"Section\s+1:\s*(?!.*#section)", cleaned_text)
        if m:
            # Find where body Section 1 starts (after TOC)
            all_s1 = list(re.finditer(r"^Section\s+1:\s+[^\n]+$", cleaned_text, re.MULTILINE))
            if all_s1:
                cleaned_text = cleaned_text[all_s1[-1].start() :]
            else:
                return [], current_section
        else:
            return [], current_section

    matches = list(_SECTION_HEADING_RE.finditer(cleaned_text))
    blocks: List[Tuple[str, str]] = []

    if not matches:
        # Check if page contains FAQ entries
        faq_matches = list(_FAQ_ITEM_RE.finditer(cleaned_text))
        if faq_matches:
            if faq_matches[0].start() > 25:
                prefix = cleaned_text[: faq_matches[0].start()].strip()
                if prefix:
                    blocks.append((current_section, prefix))
            for i, fm in enumerate(faq_matches):
                end = faq_matches[i + 1].start() if i + 1 < len(faq_matches) else len(cleaned_text)
                blocks.append((current_section or "Section 23: FAQ Directory", cleaned_text[fm.start() : end].strip()))
        elif cleaned_text.strip():
            blocks.append((current_section, cleaned_text.strip()))
        return blocks, current_section

    # Text before first heading belongs to previous section
    if matches[0].start() > 25:
        lead = cleaned_text[: matches[0].start()].strip()
        if lead:
            faq_matches = list(_FAQ_ITEM_RE.finditer(lead))
            if faq_matches:
                for i, fm in enumerate(faq_matches):
                    end = faq_matches[i + 1].start() if i + 1 < len(faq_matches) else len(lead)
                    blocks.append((current_section or "Section 23: FAQ Directory", lead[fm.start() : end].strip()))
            else:
                blocks.append((current_section, lead))

    for i, m in enumerate(matches):
        heading = m.group(1).strip()
        current_section = heading
        end = matches[i + 1].start() if i + 1 < len(matches) else len(cleaned_text)
        body = cleaned_text[m.start() : end].strip()

        # Inside FAQ section, split each Q### item individually so dedup works sharply
        faq_matches = list(_FAQ_ITEM_RE.finditer(body))
        if faq_matches:
            for j, fm in enumerate(faq_matches):
                fend = faq_matches[j + 1].start() if j + 1 < len(faq_matches) else len(body)
                blocks.append((heading, body[fm.start() : fend].strip()))
        else:
            blocks.append((heading, body))

    return blocks, current_section


def chunk_document_structure_aware(
    doc: ExtractedDocument,
    chunk_size: int = 900,
    chunk_overlap: int = 120,
    deduplicate_within_doc: bool = True,
) -> List[ProcessedChunk]:
    """Primary strategy: structure-aware chunking preserving sections, tables, FAQs, and page numbers."""
    chunks: List[ProcessedChunk] = []
    seen_fingerprints: Dict[str, str] = {}
    current_section = "Overview"

    for page in doc.pages:
        cleaned = clean_text(page.raw_text)
        if not cleaned:
            continue
        blocks, current_section = _extract_section_blocks_from_page(cleaned, current_section)

        for section_name, block_text in blocks:
            sub_chunks = _split_long_text(block_text, max_chars=chunk_size, overlap_chars=chunk_overlap)
            for sub in sub_chunks:
                if len(sub) < 30:
                    continue
                chunk_type = _classify_chunk_type(section_name, sub)
                fp = compute_fingerprint(sub)
                is_dup = False
                canonical_id = None
                # Create deterministic chunk index placeholder
                idx = len(chunks)
                temp_key = f"{doc.content_hash[:8]}_c{idx:04d}"

                if deduplicate_within_doc and fp in seen_fingerprints:
                    is_dup = True
                    canonical_id = seen_fingerprints[fp]
                else:
                    seen_fingerprints[fp] = temp_key

                # Prefix context header so embeddings retain document & section identity
                chunks.append(
                    ProcessedChunk(
                        chunk_index=idx,
                        section=section_name[:250],
                        page_number=page.page_number,
                        chunk_type=chunk_type,
                        text=sub,
                        char_count=len(sub),
                        content_fingerprint=fp,
                        is_duplicate=is_dup,
                        canonical_chunk_id=canonical_id,
                        metadata={
                            "filename": doc.filename,
                            "title": doc.title,
                            "doc_code": doc.doc_code,
                            "effective_date": doc.effective_date,
                            "section": section_name[:250],
                            "page": page.page_number,
                            "chunk_type": chunk_type,
                            "is_duplicate": is_dup,
                        },
                    )
                )
    return chunks


def chunk_document_fixed_size(
    doc: ExtractedDocument,
    chunk_size: int = 900,
    chunk_overlap: int = 120,
) -> List[ProcessedChunk]:
    """Baseline strategy for comparison: naive fixed-size sliding character window."""
    full_pages = [(p.page_number, clean_text(p.raw_text)) for p in doc.pages if p.raw_text.strip()]
    chunks: List[ProcessedChunk] = []
    for page_num, text in full_pages:
        start = 0
        while start < len(text):
            end = min(len(text), start + chunk_size)
            piece = text[start:end].strip()
            if len(piece) >= 30:
                fp = compute_fingerprint(piece)
                chunks.append(
                    ProcessedChunk(
                        chunk_index=len(chunks),
                        section="Unstructured Window",
                        page_number=page_num,
                        chunk_type="window",
                        text=piece,
                        char_count=len(piece),
                        content_fingerprint=fp,
                        is_duplicate=False,
                        metadata={
                            "filename": doc.filename,
                            "title": doc.title,
                            "doc_code": doc.doc_code,
                            "page": page_num,
                            "chunk_type": "window",
                        },
                    )
                )
            if end >= len(text):
                break
            start = max(start + 1, end - chunk_overlap)
    return chunks


def summarize_chunking_stats(chunks: List[ProcessedChunk]) -> Dict[str, Any]:
    if not chunks:
        return {"total": 0, "unique": 0, "duplicates": 0, "duplicate_ratio": 0.0, "avg_chars": 0}
    unique = sum(1 for c in chunks if not c.is_duplicate)
    dups = len(chunks) - unique
    type_counts: Dict[str, int] = {}
    for c in chunks:
        type_counts[c.chunk_type] = type_counts.get(c.chunk_type, 0) + 1
    return {
        "total": len(chunks),
        "unique": unique,
        "duplicates": dups,
        "duplicate_ratio": round(dups / len(chunks), 4),
        "avg_chars": round(sum(c.char_count for c in chunks) / len(chunks), 1),
        "by_type": type_counts,
    }
