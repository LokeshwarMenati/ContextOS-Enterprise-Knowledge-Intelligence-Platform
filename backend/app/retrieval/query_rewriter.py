"""Query normalization, acronym expansion, and follow-up rewriting."""

import re
from typing import Dict, List, Optional

_ACRONYM_EXPANSIONS: Dict[str, str] = {
    "fd": "fixed deposit",
    "fds": "fixed deposits",
    "tds": "tax deducted at source",
    "sip": "systematic investment plan",
    "mf": "mutual fund",
    "upi": "unified payments interface",
    "tat": "turnaround time",
    "mad": "minimum amount due",
    "apr": "annual percentage rate",
    "emi": "equated monthly installment",
    "noc": "no objection certificate",
    "ovd": "officially valid document",
    "kyc": "know your customer",
    "vkyc": "video kyc",
    "mab": "minimum average balance",
    "dpd": "days past due",
    "foir": "fixed obligation to income ratio",
    "cibil": "credit score",
    "imps": "immediate payment service",
    "neft": "national electronic funds transfer",
    "rtgs": "real time gross settlement",
}

_FOLLOWUP_MARKERS = re.compile(
    r"\b(it|its|that|this|those|these|they|their|them|above|same|also|and what about|how about|what if|more details|explain more|what about for|and for)\b",
    re.IGNORECASE,
)


_GREETING_PREFIX_RE = re.compile(
    r"^\s*(?:hey|hi|hello|yo|good\s+(?:morning|afternoon|evening)|pls|please|can you|could you|tell me)[,!.\s]+",
    re.IGNORECASE,
)


def normalize_query(query: str) -> str:
    """Clean whitespace, strip casual greeting prefixes, and standardize currency tokens."""
    q = (query or "").strip()
    q = re.sub(r"\s+", " ", q)
    # Strip leading conversational greetings when a real question follows
    stripped = _GREETING_PREFIX_RE.sub("", q).strip()
    if stripped:
        q = stripped
    q = re.sub(r"\bRs\.?\s*", "₹", q, flags=re.IGNORECASE)
    return q


def expand_acronyms(query: str) -> str:
    """Return an enriched lexical query string expanding common FinTech acronyms."""
    tokens = re.findall(r"[a-zA-Z0-9]+", query.lower())
    expansions = []
    for tok in tokens:
        if tok in _ACRONYM_EXPANSIONS and _ACRONYM_EXPANSIONS[tok] not in query.lower():
            expansions.append(_ACRONYM_EXPANSIONS[tok])
    if expansions:
        return f"{query} {' '.join(expansions)}"
    return query


def rewrite_followup_query(
    query: str,
    history: Optional[List[Dict[str, str]]] = None,
) -> str:
    """Resolve short follow-up queries using recent conversation turns.

    Deterministic, zero-latency context stitching that preserves original intent
    and avoids LLM hallucination during query rewriting.
    """
    cleaned = normalize_query(query)
    if not history:
        return cleaned

    has_marker = bool(_FOLLOWUP_MARKERS.search(cleaned))
    tokens_lower = set(re.findall(r"[a-zA-Z0-9]+", cleaned.lower()))
    has_domain_acronym = bool(tokens_lower & set(_ACRONYM_EXPANSIONS.keys()))

    # Only stitch previous conversation topic when the query actually looks like a follow-up
    # (prevents polluting standalone shorthand queries like "fd rate" with an unrelated earlier turn).
    if not has_marker and (has_domain_acronym or len(cleaned.split()) > 2):
        return cleaned

    # Grab last user message for topic anchor
    last_user = ""
    for msg in reversed(history):
        if msg.get("role") == "user" and msg.get("content", "").strip():
            candidate = msg["content"].strip()
            if candidate.lower() != cleaned.lower():
                last_user = candidate
                break

    if not last_user:
        return cleaned

    # Combine topic anchor with current follow-up
    rewritten = f"{cleaned} (Context from previous question: {last_user})"
    return rewritten
