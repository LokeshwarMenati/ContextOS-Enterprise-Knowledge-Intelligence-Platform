"""Text cleaning, PDF soft-line unwrapping, and canonical fingerprinting for financial PDFs.

Handles real artifacts discovered in the 6 FinBase PDFs:
- Currency symbol encoding bug: '■' before digits -> '₹'
- Soft PDF line breaks splitting sentences mid-phrase (unwrapped cleanly while keeping bullets/tables)
- Literal markdown bold markers (**text**), backticks, and TOC anchor links
- Canonical fingerprinting for near-duplicate detection across repeated template/FAQ clones
"""

import hashlib
import re

_RUPEE_ARTIFACT_RE = re.compile(r"[■\u25a0\u25fe\u25aa]\s*(?=\d)")
_MD_ANCHOR_RE = re.compile(r"\[([^\]]+)\]\(#[^)]+\)")
_MD_BOLD_RE = re.compile(r"\*\*([^*]+)\*\*")
_MD_CODE_RE = re.compile(r"`([^`]+)`")
_MULTI_SPACE_RE = re.compile(r"[ \t]+")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")

_STRUCTURAL_LINE_START = re.compile(
    r"^(?:•|-|\*|\d+\.\s|Q\d{3}:|Section\s+[A-Z0-9\.\-]+:|\d+\.\d+\s+[A-Z]|"
    r"Tenure Bucket|Daily Balance Slab|Loan Slab Code|Fee Item|Protocol ID|Rule ID|"
    r"Metric Code|Security Layer|Standard Code|Transaction Scenario|Asset Class|"
    r"Banking Service|Fee Category|PAY-ERR-|CC-SEC-|SAV-OPS-|MET-PL-)"
)

_COUNTER_PATTERNS = [
    re.compile(r"\bQ\d{1,4}\b", re.IGNORECASE),
    re.compile(
        r"\((?:Wealth product query|Payment incident case|Card operational case|"
        r"Operational inquiry|Operational case|Security case)\s*\d+\)",
        re.IGNORECASE,
    ),
    re.compile(r"\[Reference[^\]]+\]", re.IGNORECASE),
    re.compile(r"\b(?:Clause|Standard|Protocol|Rule|Metric)\s+[A-Z0-9\-]+\b", re.IGNORECASE),
    re.compile(
        r"•\s*(?:Instrument Category|Risk-o-meter Rating|Tax implication|Verification reference|"
        r"Switch Route|Reconciliation code|Dispute turnaround time|Tier Scope|Billing Engine Code|"
        r"Customer notification|Dispute window|Account Classification|Verification engine|"
        r"Statement proof|Support resolution SLA|Applicability|Verification note|"
        r"Exception criteria|Escalation SLA|Verification Protocol|Security Event Log|"
        r"Escalation Protocol|Regulatory reporting window):[^\n]*",
        re.IGNORECASE,
    ),
    re.compile(r"\b[A-Z]{2,5}(?:-[A-Z0-9]+)+\b"),
    re.compile(r"\b\d{1,4}\b"),
]


def _unwrap_soft_line_breaks(text: str) -> str:
    """Merge PDF visual line wraps into complete sentences without breaking headings, bullets, or tables."""
    lines = [_MULTI_SPACE_RE.sub(" ", ln).strip() for ln in text.split("\n")]
    out: list[str] = []

    for ln in lines:
        if not ln:
            if out and out[-1] != "":
                out.append("")
            continue

        if not out or out[-1] == "":
            out.append(ln)
            continue

        prev = out[-1]
        is_new_block = bool(_STRUCTURAL_LINE_START.match(ln))
        prev_is_heading = bool(re.match(r"^(?:Section\s+[A-Z0-9\.\-]+:|\d+\.\d+\s+[A-Z]|Q\d{3}:)", prev))
        prev_ends_sentence = bool(re.search(r"[.!?:;\]\)]$", prev))
        # Preserve table rows (often start with product names / currency or short aligned labels)
        looks_like_table = bool(re.search(r"(?:₹|\d+%|\bT\s*\+\s*\d\b)", ln)) and len(ln) < 90 and len(prev) < 90

        if is_new_block or prev_is_heading or prev_ends_sentence or looks_like_table:
            out.append(ln)
        else:
            out[-1] = f"{prev} {ln}"

    return "\n".join(out)


def clean_text(raw_text: str) -> str:
    """Clean extracted PDF text while preserving complete sentences, tables, and policy structure."""
    if not raw_text:
        return ""
    text = raw_text.replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\u00a0", " ").replace("\ufeff", "")
    # Fix currency symbol encoding artifact discovered in FinBase PDFs
    text = _RUPEE_ARTIFACT_RE.sub("₹", text)
    # Strip markdown anchor links & literal wrappers
    text = _MD_ANCHOR_RE.sub(r"\1", text)
    text = _MD_BOLD_RE.sub(r"\1", text)
    text = _MD_CODE_RE.sub(r"\1", text)
    # Reconstruct wrapped PDF sentences cleanly
    text = _unwrap_soft_line_breaks(text)
    text = _MULTI_NEWLINE_RE.sub("\n\n", text)
    return text.strip()


def normalize_for_fingerprint(text: str) -> str:
    """Normalize text by stripping incrementing IDs/clauses to catch template clones."""
    norm = clean_text(text).lower()
    for pat in _COUNTER_PATTERNS:
        norm = pat.sub("", norm)
    norm = re.sub(r"[^a-z0-9₹%]+", " ", norm)
    norm = re.sub(r"\s+", " ", norm).strip()
    return norm


def compute_fingerprint(text: str) -> str:
    """SHA-256 fingerprint of normalized chunk text for exact & template deduplication."""
    norm = normalize_for_fingerprint(text)
    return hashlib.sha256(norm.encode("utf-8")).hexdigest()[:24]


def is_toc_block(text: str) -> bool:
    """Detect boilerplate Table of Contents blocks that add noise to retrieval."""
    lower = text.lower()
    if "table of contents" in lower and lower.count("section ") >= 5:
        return True
    if len(re.findall(r"•\s*section\s+\d+:", lower)) >= 8:
        return True
    return False
