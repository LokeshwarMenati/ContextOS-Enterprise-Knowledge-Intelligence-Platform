"""Configurable grounded LLM orchestrator (Gemini, OpenAI, or fluent grounded extractive synthesizer)."""

import re
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

SYSTEM_PROMPT = """You are ContextOS, a strict evidence-grounded FinTech customer support assistant.
Rules you MUST follow:
1. Answer ONLY using facts explicitly stated in the provided CONTEXT blocks.
2. Do NOT use outside general knowledge to invent policies, interest rates, fees, limits, or timelines.
3. If the context does not contain the requested information, clearly state: "I could not find this information in the provided knowledge base."
4. Preserve exact numbers, currency symbols (₹), percentages, and conditions from the source text.
5. Cite supporting chunk IDs inline in square brackets like [chunk_id]. Never invent a chunk ID.
6. Format responses cleanly with a direct opening sentence and concise bullet points for key details.
"""

_NOISE_SUBSTRINGS = (
    "verification note: checked automatically",
    "instrument category: product code",
    "risk-o-meter rating: calibrated",
    "switch route: npci upi 2.0",
    "reconciliation code: auto-reconciled",
    "billing engine code: verified",
    "verification engine: real-time ledger",
    "security event log: captured",
    "regulatory reporting window: within 6 hours",
    "tax implication: subject to income tax",
    "verification reference: form 26as",
    "verification reference: npci universal",
    "customer notification: communicated via",
    "statement proof: visible in",
    "applicability: all retail borrowers",
    "exception criteria: any deviation",
    "escalation sla:",
    "dispute window: cardholders may",
    "dispute turnaround time:",
    "support resolution sla:",
    "tier scope: applicable to",
    "verification protocol: regulated under",
    "escalation protocol: dispatched directly",
    "reference policy section:",
    "reference wealth guidelines:",
    "reference payments sop",
    "reference cardholder agreement",
    "reference savings account manual",
    "reference kyc & security manual",
)

_HIGHLIGHT_RE = re.compile(
    r"(₹\s?\d[\d,]*(?:\.\d+)?(?:\s*(?:Lakhs?|per\s+\w+))?|\d+(?:\.\d+)?%|T\+\d+(?:\s+business\s+days?)?|"
    r"Form\s+15[GH]|1800-FIN-BASE|Zero\s+Liability|Lifetime\s+Free|NOT\s+(?:offer|provide|permitted))",
    re.IGNORECASE,
)


def _highlight_key_facts(sentence: str) -> str:
    """Subtly bold exact rates, fees, currency values, and policy exclusions for readability."""
    return _HIGHLIGHT_RE.sub(lambda m: f"**{m.group(0)}**", sentence)


def _strip_clause_bracket(sentence: str) -> str:
    return re.sub(r"\s*\[Reference[^\]]+\]\.?", "", sentence).strip()


def _format_context(chunks: List[Dict[str, Any]]) -> str:
    blocks = []
    for c in chunks:
        m = c.get("metadata", {})
        header = (
            f"[CHUNK_ID: {c['chunk_id']} | File: {m.get('filename', '')} | "
            f"DocCode: {m.get('doc_code', '')} | Section: {m.get('section', '')} | Page: {m.get('page', 1)}]"
        )
        blocks.append(f"{header}\n{c.get('text', '').strip()}")
    return "\n\n---\n\n".join(blocks)


def _extract_cited_ids(text: str, valid_ids: List[str]) -> List[str]:
    valid_set = set(valid_ids)
    found: List[str] = []
    for bracket in re.findall(r"\[([^\]]+)\]", text):
        for token in re.split(r"[,\s]+", bracket):
            tok = token.strip()
            if tok in valid_set and tok not in found:
                found.append(tok)
    return found


def _renumber_citations(text: str, cited_ids: List[str]) -> str:
    """Convert raw [chunk_id] or [id1, id2] inline tags to crisp [1] [2] pills matching Evidence Inspector."""
    cid_to_num = {cid: idx for idx, cid in enumerate(cited_ids, start=1)}

    def repl(match: re.Match) -> str:
        inner = match.group(1)
        nums = []
        for token in re.split(r"[,\s]+", inner):
            tok = token.strip()
            if tok in cid_to_num:
                n = cid_to_num[tok]
                if n not in nums:
                    nums.append(n)
        if nums:
            return " ".join(f"[{n}]" for n in nums)
        return match.group(0)

    return re.sub(r"\[([^\]]+)\]", repl, text)


def _extractive_synthesize(query: str, chunks: List[Dict[str, Any]]) -> Tuple[str, List[str]]:
    """Fluent, zero-hallucination grounded synthesizer with complete sentences & bold key figures."""
    if not chunks:
        return "I could not find this information in the provided knowledge base.", []

    q_low = query.lower()
    q_words = {
        w
        for w in re.findall(r"[a-zA-Z0-9₹%]{2,}", q_low)
        if w
        not in {
            "what", "when", "where", "which", "how", "does", "the", "is", "are",
            "for", "and", "with", "can", "my", "on", "in", "to", "of", "a", "an",
            "do", "i", "tell", "me", "give", "about", "please",
        }
    }

    selected: List[Tuple[float, str, str, str]] = []
    seen_norm = set()

    for rank, c in enumerate(chunks[:5]):
        cid = c["chunk_id"]
        sec = c.get("metadata", {}).get("section", "")
        raw = c.get("text", "").strip()
        candidates = re.split(r"(?:\n+|(?<=[.!?])\s+(?=[A-Z₹]))", raw)

        for sent in candidates:
            s = _strip_clause_bracket(sent.strip().lstrip("•- ").strip())
            if len(s) < 22 or len(s) > 420:
                continue
            if re.match(r"^Q\d{3}:", s) or s.endswith("?"):
                continue
            if any(skip in s.lower() for skip in _NOISE_SUBSTRINGS):
                continue

            norm = re.sub(r"\s+", " ", s.lower()).rstrip(".")
            if norm in seen_norm:
                continue

            s_words = set(re.findall(r"[a-zA-Z0-9₹%]{2,}", norm))
            overlap = len(q_words & s_words)
            if overlap == 0 and rank > 0:
                continue

            has_fact = 0.35 if re.search(r"(₹|\d+%|\d+\s*(?:days|months|hours|years)|no\.|not offer|not permitted)", s, re.I) else 0.0
            qual_bonus = 0.0
            if any(w in q_low for w in ("before", "prior", "under", "less than", "within")):
                if any(w in norm for w in ("before", "prior to", "less than", "within", "initial")):
                    qual_bonus += 1.0
                elif any(w in norm for w in ("after completing", "beyond", "exceeding", "after 24")):
                    qual_bonus -= 0.8
            elif any(w in q_low for w in ("after", "beyond", "exceeding", "more than")):
                if any(w in norm for w in ("after completing", "after ", "beyond", "exceeding")):
                    qual_bonus += 1.0
                elif any(w in norm for w in ("prior to", "before ")):
                    qual_bonus -= 0.8

            policy_bonus = 0.25 if c.get("metadata", {}).get("chunk_type") in ("policy", "exclusion", "table") else 0.0
            score = overlap + has_fact + qual_bonus + policy_bonus + max(0.0, 0.5 - rank * 0.12)
            seen_norm.add(norm)
            selected.append((score, s, cid, sec))

    selected.sort(key=lambda x: x[0], reverse=True)
    # Deduplicate near-identical policy restatements
    top_facts: List[Tuple[float, str, str, str]] = []
    for item in selected:
        words_i = set(re.findall(r"[a-z0-9%]{3,}", item[1].lower()))
        if any(
            len(words_i & set(re.findall(r"[a-z0-9%]{3,}", prev[1].lower()))) / max(1, len(words_i)) > 0.78
            for prev in top_facts
        ):
            continue
        top_facts.append(item)
        if len(top_facts) >= 3:
            break

    if not top_facts:
        top = chunks[0]
        snippet = _strip_clause_bracket(top.get("text", "").strip()[:320])
        return f"{_highlight_key_facts(snippet)} [1]", [top["chunk_id"]]

    cited = list(dict.fromkeys(cid for _, _, cid, _ in top_facts))
    cid_to_num = {cid: i + 1 for i, cid in enumerate(cited)}

    lead = f"{_highlight_key_facts(top_facts[0][1])} [{cid_to_num[top_facts[0][2]]}]"
    if len(top_facts) == 1:
        return lead, cited

    details = "\n".join(
        f"- {_highlight_key_facts(sent)} [{cid_to_num[cid]}]"
        for _, sent, cid, _ in top_facts[1:]
    )
    return f"{lead}\n\n**Additional policy details:**\n{details}", cited


def _extract_upstream_error(resp: httpx.Response) -> str:
    """Safely extract only status/message from upstream API error JSON (never keys or headers)."""
    try:
        data = resp.json()
        err = data.get("error") if isinstance(data, dict) else None
        if isinstance(err, dict):
            status = str(err.get("status") or "").strip()
            message = str(err.get("message") or "").strip()
            parts = [p for p in (status, message) if p]
            if parts:
                return " - ".join(parts)[:240]
    except Exception:
        pass
    return f"HTTP {resp.status_code}"


class _UpstreamLLMError(RuntimeError):
    def __init__(
        self,
        provider: str,
        model: str,
        request_type: str,
        status_code: int,
        message: str,
    ) -> None:
        self.provider = provider
        self.model = model
        self.request_type = request_type
        self.status_code = status_code
        self.safe_message = message
        super().__init__(
            f"{provider} {request_type} failed (model={model}, status={status_code}): {message}"
        )


def _call_gemini(query: str, context: str, history_text: str, settings) -> Tuple[str, int, int]:
    model = settings.gemini_model
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    user_prompt = (
        f"{SYSTEM_PROMPT}\n\n"
        f"{('CONVERSATION HISTORY:\n' + history_text + '\n\n') if history_text else ''}"
        f"CONTEXT:\n{context}\n\n"
        f"USER QUESTION: {query}\n\n"
        "ANSWER (strictly grounded, include [chunk_id] citations):"
    )
    payload = {
        "contents": [{"parts": [{"text": user_prompt}]}],
        "generationConfig": {
            "temperature": settings.llm_temperature,
            "maxOutputTokens": max(int(settings.llm_max_tokens), 2048),
        },
    }
    headers = {"x-goog-api-key": settings.gemini_api_key.strip(), "Content-Type": "application/json"}
    with httpx.Client(timeout=30.0) as client:
        resp = client.post(url, headers=headers, json=payload)
        if resp.status_code >= 400:
            raise _UpstreamLLMError(
                provider="gemini",
                model=model,
                request_type="generateContent",
                status_code=resp.status_code,
                message=_extract_upstream_error(resp),
            )
        data = resp.json()
    cand = data["candidates"][0]
    text = cand["content"]["parts"][0]["text"].strip()
    if cand.get("finishReason") == "MAX_TOKENS" and len(text) < 40:
        raise _UpstreamLLMError(
            provider="gemini",
            model=model,
            request_type="generateContent",
            status_code=200,
            message="Truncated response (MAX_TOKENS)",
        )
    usage = data.get("usageMetadata", {})
    return text, int(usage.get("promptTokenCount", 0)), int(usage.get("candidatesTokenCount", 0))


def _call_openai(query: str, context: str, history_text: str, settings) -> Tuple[str, int, int]:
    model = settings.openai_model
    url = "https://api.openai.com/v1/chat/completions"
    user_prompt = (
        f"{('CONVERSATION HISTORY:\n' + history_text + '\n\n') if history_text else ''}"
        f"CONTEXT:\n{context}\n\n"
        f"USER QUESTION: {query}\n\n"
        "ANSWER (strictly grounded, include [chunk_id] citations):"
    )
    payload = {
        "model": model,
        "temperature": settings.llm_temperature,
        "max_tokens": settings.llm_max_tokens,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
    }
    headers = {"Authorization": f"Bearer {settings.openai_api_key.strip()}"}
    with httpx.Client(timeout=30.0) as client:
        resp = client.post(url, headers=headers, json=payload)
        if resp.status_code >= 400:
            raise _UpstreamLLMError(
                provider="openai",
                model=model,
                request_type="chat/completions",
                status_code=resp.status_code,
                message=_extract_upstream_error(resp),
            )
        data = resp.json()
    text = data["choices"][0]["message"]["content"].strip()
    usage = data.get("usage", {})
    return text, int(usage.get("prompt_tokens", 0)), int(usage.get("completion_tokens", 0))


def generate_grounded_answer(
    query: str,
    chunks: List[Dict[str, Any]],
    history: Optional[List[Dict[str, str]]] = None,
    provider_override: Optional[str] = None,
) -> Dict[str, Any]:
    settings = get_settings()
    provider = (provider_override or settings.llm_provider or "extractive").lower()
    valid_ids = [c["chunk_id"] for c in chunks]
    context = _format_context(chunks)
    history_text = ""
    if history:
        history_text = "\n".join(
            f"{m.get('role', 'user').upper()}: {m.get('content', '')[:300]}"
            for m in history[-4:]
        )

    t0 = time.perf_counter()
    tokens_in = max(1, len(context) // 4)
    tokens_out = 0
    used_provider = provider
    used_model = "extractive-grounded-v2"
    fallback_reason = ""

    try:
        if provider == "gemini" and settings.gemini_api_key.strip():
            used_model = settings.gemini_model
            answer, tokens_in, tokens_out = _call_gemini(query, context, history_text, settings)
            cited = _extract_cited_ids(answer, valid_ids)
            answer = _renumber_citations(answer, cited)
        elif provider == "openai" and settings.openai_api_key.strip():
            used_model = settings.openai_model
            answer, tokens_in, tokens_out = _call_openai(query, context, history_text, settings)
            cited = _extract_cited_ids(answer, valid_ids)
            answer = _renumber_citations(answer, cited)
        else:
            if provider in ("gemini", "openai"):
                fallback_reason = f"{provider} API key not configured; used grounded extractive synthesizer."
            used_provider = "extractive"
            answer, cited = _extractive_synthesize(query, chunks)
            tokens_out = max(1, len(answer) // 4)
    except _UpstreamLLMError as exc:
        logger.warning(
            "LLM upstream request failed; falling back to extractive synthesizer",
            extra={
                "extra_fields": {
                    "provider": exc.provider,
                    "model": exc.model,
                    "request_type": exc.request_type,
                    "http_status": exc.status_code,
                    "upstream_error": exc.safe_message,
                }
            },
        )
        fallback_reason = (
            f"Provider '{provider}' returned HTTP {exc.status_code} ({exc.safe_message}); "
            "safely fell back to grounded extractive synthesizer."
        )
        used_provider = "extractive"
        used_model = "extractive-grounded-v2"
        answer, cited = _extractive_synthesize(query, chunks)
        tokens_out = max(1, len(answer) // 4)
    except Exception as exc:
        logger.warning(
            "LLM provider failed; falling back to extractive synthesizer",
            extra={
                "extra_fields": {
                    "provider": provider,
                    "model": used_model,
                    "error_type": type(exc).__name__,
                }
            },
        )
        fallback_reason = f"Provider '{provider}' error ({type(exc).__name__}); safely fell back to grounded extractive synthesizer."
        used_provider = "extractive"
        used_model = "extractive-grounded-v2"
        answer, cited = _extractive_synthesize(query, chunks)
        tokens_out = max(1, len(answer) // 4)

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
    return {
        "answer": answer,
        "cited_chunk_ids": cited,
        "provider": used_provider,
        "model": used_model,
        "tokens_in": tokens_in,
        "tokens_out": tokens_out,
        "latency_ms": elapsed_ms,
        "fallback_reason": fallback_reason,
    }
