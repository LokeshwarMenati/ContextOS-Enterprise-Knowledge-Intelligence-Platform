# ContextOS — Implementation Roadmap

**Priority Rule:** Deliver a complete, accurate, tested **FinTech Customer Support RAG application** satisfying all ARTH assignment requirements first, then expand into the modular **ContextOS** enterprise platform capabilities.

---

## Phase Overview

| Phase | Name | Track | Core Deliverables | Exit Criteria | Status |
|---|---|---|---|---|---|
| **0** | Requirement Analysis | Assignment | `REQUIREMENTS_TRACEABILITY.md`, `ARCHITECTURE.md`, `TECH_STACK_DECISIONS.md`, `IMPLEMENTATION_ROADMAP.md` | All 6 PDFs & DOCX inspected; user approves Phase 0 | **Ready for Review** |
| **1** | Project Foundation | Assignment | Directory structure, Python venv, FastAPI skeleton, React+TS+Vite skeleton, `.env.example`, `.gitignore`, Docker foundation | Backend `/health` & Frontend dev server start cleanly | Pending |
| **2** | Document Ingestion | Assignment | Copy 6 PDFs to `data/raw/`, build `pdf_loader.py` (+ validation, SHA-256 hash, page metadata) | All 6 PDFs (152 pages) extracted & validated via tests | Pending |
| **3** | Document Intelligence | Assignment | Text cleaner (`■`→`₹`, markdown cleanup), section/table/FAQ parser, structure-aware chunker, dedup tagging, strategy comparison | Unit tests pass; duplicate ratio & chunk stats measured | Pending |
| **4** | Embedding & Indexing | Assignment | Configurable Sentence Transformers embedder, persistent ChromaDB store, workspace-scoped collections, re-indexing | Vectors persisted, reloaded, and queried reliably | Pending |
| **5** | Hybrid Retrieval | Assignment | Query normalizer, Dense + BM25 + RRF fusion, near-duplicate collapsing, Cross-Encoder reranker, relevance gate | Baseline vs Hybrid vs Reranked compared with real metrics | Pending |
| **6** | Evidence-Based RAG | Assignment | Configurable LLM orchestrator, grounded prompt, citation validator, insufficient-evidence fallback, follow-up rewriting | End-to-end QA + follow-ups + exclusions + unknown queries pass | Pending |
| **7** | Advanced Knowledge Intelligence | Enterprise | Document summarization, comparison, contradiction detector (incl. Section 4.2 vs 6.2 mismatch), knowledge gap report | Real contradictions & gaps detected across the 6 PDFs | Pending |
| **8** | FastAPI Backend | Assignment | Complete REST + SSE endpoints, Pydantic schemas, validation, structured logging, error handling | OpenAPI `/docs` live; API integration tests pass | Pending |
| **9** | React Frontend | Assignment | Enterprise UI: Dashboard, KB Management, Upload, AI Assistant + Evidence Viewer, Compare, Conflicts/Gaps, Eval, Admin | All core pages connected to live backend APIs | Pending |
| **10** | Evaluation Framework | Assignment | Manually verified `finbase_eval_v1.json` (answerable, unanswerable, multi-passage, conflicting), metrics runner, dashboard | Real Recall@K, Precision@K, MRR, Groundedness & Citation scores stored | Pending |
| **11** | Enterprise Security & Multi-Tenancy | Enterprise | Auth (JWT/bcrypt), workspaces, RBAC, tenant-isolated retrieval, audit logs | Automated cross-tenant isolation tests pass | Pending |
| **12** | Data Analysis & Workflows | Enterprise | Multi-format ingestion (DOCX/TXT/CSV/XLSX), safe CSV/XLSX profiling & NL queries, draft-only approval workflows | Safe query validation & workflow audit trail tests pass | Pending |
| **13** | Testing & Optimization | Assignment | Full unit/integration/security/latency test pass, caching, optimization | All tests green; latency & token budgets measured | Pending |
| **14** | Deployment & Documentation | Assignment | Final README, setup guide, API docs, env docs, GitHub push, Dockerfile/compose, public live URL | Live public URL verified | Pending |
| **15** | ARTH Final Submission | Assignment | 5-minute video script, demo checklist, final traceability review | Every mandatory requirement verified & script timed ≤ 5 min | Pending |

---

## Development Cadence (Per Phase)

1. Confirm scope & planned files for the phase.
2. Implement cleanly in modular files.
3. Explain key code & design decisions clearly.
4. Run real commands/tests and inspect actual output.
5. Fix any errors before closing the phase.
6. Update `REQUIREMENTS_TRACEABILITY.md`.
7. Pause for user confirmation before the next major phase.
