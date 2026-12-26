# ContextOS — System Architecture

**ContextOS — Enterprise Knowledge & Intelligence Platform**  
*Turn organizational information into verified intelligence and actionable workflows.*

---

## 1. Architectural Philosophy

1. **Assignment-First Modularity:** Build a rock-solid, testable FinTech Customer Support RAG pipeline first (satisfying 100% of `AIML_Engineering_Assignment.docx`), then layer enterprise capabilities (multi-tenancy, document comparison, CSV/XLSX analysis, draft workflows) on top of the exact same clean services.
2. **Evidence Before Generation:** Every answer is constrained by retrieved, deduplicated, reranked evidence chunks. Confidence is computed from transparent retrieval/verification signals — never invented by the LLM.
3. **Tenant-Aware From Day One:** Every document, chunk, embedding, conversation, audit event, and evaluation run carries a `workspace_id` so multi-tenant isolation is enforced in the backend and vector store, never merely filtered in the UI.
4. **Right-Sized Infrastructure:** Clean modular monolith (FastAPI + React) with persistent local vector storage (ChromaDB) and relational metadata (SQLite locally / PostgreSQL via Docker & production) — no unnecessary Kubernetes or microservices overhead.

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend (React + TypeScript + Vite)"]
        UI_Chat["AI Support Assistant & Evidence Viewer"]
        UI_KB["Knowledge Base & Ingestion"]
        UI_Intel["Compare, Gaps & Conflicts"]
        UI_Data["CSV/XLSX Data Workspace"]
        UI_Eval["Evaluation Dashboard"]
        UI_Admin["Auth, RBAC, Audit & Settings"]
    end

    subgraph API["Backend API (FastAPI + Pydantic)"]
        Auth["Auth & Tenant Context Middleware"]
        R_Chat["/api/v1/chat"]
        R_Docs["/api/v1/documents"]
        R_Intel["/api/v1/intelligence"]
        R_Data["/api/v1/analytics"]
        R_WF["/api/v1/workflows"]
        R_Eval["/api/v1/evaluation"]
    end

    subgraph Core["Core AI/ML & RAG Services"]
        Ingest["Multi-Format Ingestion (PDF/DOCX/TXT/CSV/XLSX)"]
        Process["Cleaner + Structure-Aware Chunker + Dedup"]
        Embed["Embedding Engine (Sentence Transformers)"]
        Retrieve["Hybrid Retriever (Dense + BM25 + RRF + Dedup)"]
        Rerank["Cross-Encoder Reranker & Relevance Filter"]
        Evidence["Evidence Verifier, Citation Mapper & Conflict Detector"]
        LLM["Configurable LLM Orchestrator (Gemini / OpenAI / Local)"]
    end

    subgraph Storage["Data & Vector Infrastructure"]
        VecDB[("Vector Store (ChromaDB Persistent)")]
        RelDB[("Relational DB (SQLite Dev / PostgreSQL Prod)")]
        FS[("Document Store (Original & Versioned Files)")]
    end

    Client -->|REST / SSE + JWT| Auth
    Auth --> R_Chat & R_Docs & R_Intel & R_Data & R_WF & R_Eval
    R_Docs --> Ingest --> Process --> Embed --> VecDB
    Process --> RelDB
    Ingest --> FS
    R_Chat --> Retrieve --> VecDB
    Retrieve --> Rerank --> Evidence --> LLM
    LLM --> Evidence
    R_Intel --> Retrieve & LLM
    R_Data --> FS
    R_WF --> Retrieve & LLM & RelDB
    R_Eval --> Retrieve & Rerank & LLM & RelDB
```

---

## 3. Critical Data Findings from the 6 FinBase PDFs

Direct inspection of `sample_1.pdf` through `sample_6.pdf` revealed five real-world data quality challenges that **directly shape our RAG architecture**:

| # | Observation | Concrete Example | Architectural Response |
|---|---|---|---|
| 1 | **Currency Symbol Encoding Artifact** | `₹` extracted as `■` (`■1,00,000`, `■50,00,000`, `■500`) | Regex normalization `■(?=\d)` → `₹` in `cleaner.py` (while keeping raw text trace for audit) |
| 2 | **Massive Synthetic Duplication** | Sections 6–20 (or 4–20 / 7–20) repeat identical clauses & tables with incremented numbers; Section 23 repeats the same 10 FAQs × 10 times (`Q001–Q100`) | **Content-hash & near-duplicate deduplication** during both indexing (flagged, not lost) and retrieval (`diversity/dedup` stage) so top-k isn't flooded by 10 copies of Q001 |
| 3 | **Internal Cross-Reference & Numbering Discrepancies** | `sample_5.pdf`: Section 6.2 defines foreclosure charges, but Section 23 FAQ cites *"Section 4.2"* (which is actually Processing Fees). TOCs in `sample_1/2/3/4/6.pdf` reference sections omitted from body numbering. `sample_4.pdf` `SAV-OPS-403` prints `■5,00,0` instead of `■5,000`. | Preserves exact `section_id`, `page_number`, and `doc_code` in metadata; **Conflict & Discrepancy Detector** flags mismatched references and values explicitly |
| 4 | **Markdown Artifacts & Inline Tables** | Literal `**bold**`, `` `code` ``, `[Section](#section-1)` TOC links, and multi-column fee/rate tables | Preserve table rows as structured text/markdown blocks during parsing; strip noisy TOC anchor links from body chunks |
| 5 | **Explicit Out-of-Scope Policies** | `sample_1.pdf` Section 22 explicitly excludes crypto trading, agricultural loans, intraday F&O tips, and chit funds | Separate *explicitly excluded* answers (cited to Section 22) from *not-in-KB* answers (insufficient-evidence fallback) |

---

## 4. Planned RAG Query Pipeline

```text
User Query (+ Optional Conversation History & workspace_id)
  1. Query Normalization       → Clean whitespace, expand common FinTech acronyms (FD, UPI, MAD, APR, NOC, OVD)
  2. Query Rewriting           → Resolve follow-up pronouns ("What about senior citizens?") using recent turns
  3. Tenant Filter             → Enforce workspace_id scoping BEFORE retrieval
  4. Parallel Retrieval:
       a. Dense Vector Search  → Cosine similarity via Sentence Transformers in ChromaDB
       b. Lexical BM25 Search  → Exact code/term matching (e.g., "U69", "15H", "FB-POL-PL", "3%")
  5. Reciprocal Rank Fusion    → Combine dense + sparse rankings without fragile raw score calibration
  6. Near-Duplicate Removal    → Collapse repeated FAQ / boilerplate clones while retaining canonical + source refs
  7. Cross-Encoder Reranking   → Score (query, chunk) pairs for fine-grained relevance
  8. Relevance Threshold Gate  → If top score < threshold → trigger Insufficient-Evidence Fallback
  9. Evidence-Grounded LLM     → Strict context-only prompt with inline chunk citation IDs
 10. Post-Generation Verifier  → Validate every citation exists in retrieved context; flag warnings/conflicts
 11. Structured Response       → { answer, sources[], evidence_snippets[], confidence, warnings[], insufficient_evidence, metrics }
```

---

## 5. Planned Structured Answer Schema

```json
{
  "answer": "The applicable foreclosure charge is 3% of the outstanding principal plus 18% GST if closed before 24 months (1.5% after 24 months). Foreclosure is not permitted within the first 6 months.",
  "insufficient_evidence": false,
  "confidence": {
    "score": 0.89,
    "level": "high",
    "signals": {
      "top_rerank_score": 0.91,
      "retrieval_agreement": 0.85,
      "citation_coverage": 1.0
    }
  },
  "sources": [
    {
      "document_id": "doc_personal_loans",
      "filename": "sample_5.pdf",
      "doc_code": "FB-POL-PL-2026-V4",
      "title": "FinBase Personal Loans Master Policy & Operational Manual",
      "section": "Section 6.2: Foreclosure Charges & Rules",
      "page": 3,
      "chunk_id": "chunk_pl_0014",
      "snippet": "The applicable foreclosure charge is 3% of the outstanding principal if the loan is closed prior to completing 24 months..."
    }
  ],
  "warnings": [
    {
      "type": "cross_reference_mismatch",
      "message": "FAQ Q001 in sample_5.pdf cites 'Section 4.2', while the actual foreclosure clause appears in 'Section 6.2'."
    }
  ],
  "telemetry": {
    "latency_ms": 420,
    "provider": "gemini",
    "model": "configurable",
    "tokens_in": 1120,
    "tokens_out": 96
  }
}
```

---

## 6. Security & Separation of Concerns

| Concern | Responsibility | Boundary |
|---|---|---|
| **Relational DB** (SQLite dev / Postgres prod) | Users, workspaces, roles, document metadata/versions, conversations, eval runs, workflow drafts, audit logs | Application state & tenant authorization |
| **Vector Store** (ChromaDB) | Chunk embeddings & searchable metadata (`workspace_id`, `doc_id`, `page`, `section`) | Semantic & metadata-filtered retrieval |
| **Data Analysis Engine** | Uploaded CSV/XLSX files analyzed via safe pandas/schema operations (no `eval`/`exec` of LLM code) | Isolated from document RAG unless explicitly requested |
| **Workflow Assistant** | Draft-only customer replies, incident reports, escalation notes requiring human approval | No financial transactions, no official record mutations |
| **Secrets** | `.env` (git-ignored) + documented `.env.example` | Never hardcoded or logged |
