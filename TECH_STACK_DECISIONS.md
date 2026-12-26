# ContextOS — Technology Stack Decisions

**Environment Verified During Phase 0:**
- OS: Windows
- Python: `3.12.10`
- Node.js: `v24.22.3` / npm: `11.8.0`
- Git: `2.56.1.windows.2`
- Docker: Not installed locally (deployment `Dockerfile` & `docker-compose.yml` will still be provided for cloud/containerized hosting).

---

## 1. Decision Summary

| Layer | Selected Technology | Why Chosen | Limitations / Trade-offs |
|---|---|---|---|
| **Backend API** | **Python 3.12 + FastAPI + Pydantic v2** | Async-ready, automatic OpenAPI `/docs`, strong typing & validation, best ecosystem for Python AI/ML | Single-language Python stack lacks multi-process CPU parallelism unless run with workers |
| **Frontend** | **React + TypeScript + Vite** | Fast dev server, type safety matching backend Pydantic schemas, clean SPA for multi-page enterprise UI | Needs separate build step compared to Streamlit, but far more professional and extensible |
| **Styling** | **Vanilla CSS Design System / Tailwind CSS** (to finalize in Phase 1) | Clean, responsive enterprise UI without bloated component lock-in | Requires disciplined tokens/layout consistency |
| **PDF Extraction** | **PyMuPDF (`pymupdf` / `fitz`)** | Fast, accurate page-level text & layout extraction, zero Java dependency, preserves structure well | Complex scanned/image-only PDFs would need OCR (not needed for the 6 digital FinBase PDFs) |
| **Multi-Format Docs** | **python-docx, pandas, openpyxl** | Lightweight, standard libraries for DOCX, TXT, CSV, XLSX | Large Excel files require streaming/row limits |
| **Embeddings** | **Sentence Transformers (`all-MiniLM-L6-v2` default, configurable)** | Free, runs locally on CPU (384 dims), fast batch inference, zero API cost for indexing/eval | Slightly lower nuance on rare jargon vs large paid models; mitigated by hybrid BM25 + cross-encoder reranking |
| **Lexical Search** | **`rank-bm25` (BM25Okapi)** | Captures exact codes (`U69`, `15H`, `CIBIL 720`, `FB-POL-PL`, `3%`) that dense embeddings sometimes blur | Needs tokenization tuning & duplicate collapsing |
| **Reranker** | **Cross-Encoder (`cross-encoder/ms-marco-MiniLM-L-6-v2`, configurable)** | Big precision boost over bi-encoder cosine similarity on policy clauses | Adds ~50–150ms CPU latency per top-20 candidate set; configurable on/off for baseline comparison |
| **Vector Database** | **ChromaDB (persistent local storage)** | Zero external server required for local dev & free-tier demos, native metadata filtering for `workspace_id`, clean Python API | For massive multi-million-vector clusters, Qdrant/pgvector scales better; abstracted behind `VectorStoreInterface` |
| **Relational Database** | **SQLAlchemy 2.0 + SQLite (dev) / PostgreSQL (prod)** | Zero-setup local development while preserving clean ORM portability to PostgreSQL in Docker/production | Concurrent write scaling on SQLite is limited; Postgres recommended for multi-user prod |
| **LLM Provider** | **Provider-agnostic adapter (Gemini API / OpenAI API / Extractive Fallback)** | Supports `.env` switching without code changes; handles missing API keys gracefully during local tests | External APIs incur latency/cost; strict token & error tracking built in |
| **Auth & Security** | **JWT (PyJWT) + Passlib/bcrypt** | Stateless tenant-scoped auth carrying `user_id`, `workspace_id`, and `role` | Requires secret rotation & HTTPS in production |
| **Testing** | **pytest + httpx (backend), Vitest/build checks (frontend)** | Fast unit, API, tenant-isolation, and RAG evaluation tests | E2E browser testing added in Phase 13 |
| **Deployment** | **Docker + Docker Compose + cloud free/low-cost host** (e.g., Render/Railway/Hugging Face Spaces + Vercel) | Reproducible deployment & public demo URL | Docker not installed on this local machine, so container builds will be validated in CI/deployment |

---

## 2. Why NOT Over-Engineer?

- **No Kubernetes:** Overkill for a 152-page knowledge base and small-team platform.
- **No Microservices:** A clean modular monolith with clear interfaces (`ingestion/`, `processing/`, `embeddings/`, `retrieval/`, `evidence/`, `rag/`, `evaluation/`) is easier to debug, test, explain in a 5-minute video, and deploy.
- **No Redis Required Initially:** Caching can use a clean pluggable in-memory/SQLite cache behind an interface, with Redis optional only when background job queues are justified.
- **No Unmeasured Complexity:** Baseline dense-only retrieval will be benchmarked directly against Hybrid (Dense + BM25 + RRF + Dedup) and Hybrid + Cross-Encoder Reranking so every added component proves its value with real numbers.

---

## 3. Chunking Strategy Comparison (To Benchmark in Phase 3)

| Strategy | Pros | Cons | Planned Role |
|---|---|---|---|
| **Fixed-size character/token window** | Simple, predictable chunk sizes | Splits mid-sentence, breaks tables and FAQ pairs | Baseline comparison only |
| **Recursive paragraph splitting** | Respects paragraph boundaries | Can still orphan headings or lose section context | Fallback for unstructured TXT |
| **Structure-aware section + table + FAQ splitting** *(Selected)* | Keeps headings, tables, and Q&A pairs intact; attaches exact `section`, `page`, `doc_code` metadata; enables near-duplicate collapse | Slightly more parser logic per format | **Primary strategy** for FinBase PDFs |

## Measured Chunking Experiment (`eval/compare_chunking.py`)

Measured directly across all 6 supplied FinBase PDFs (152 pages):

| Document | Pages | Fixed-Size (`900/120`) | Structure-Aware Raw | Unique Indexed | Duplicates Collapsed | Dedup % |
|---|---:|---:|---:|---:|---:|---:|
| `sample_1.pdf` | 25 | 116 | 156 | 30 | 126 | 80.8% |
| `sample_2.pdf` | 25 | 111 | 158 | 36 | 122 | 77.2% |
| `sample_3.pdf` | 26 | 128 | 163 | 43 | 120 | 73.6% |
| `sample_4.pdf` | 25 | 116 | 156 | 28 | 128 | 82.0% |
| `sample_5.pdf` | 26 | 123 | 156 | 42 | 114 | 73.1% |
| `sample_6.pdf` | 25 | 120 | 157 | 31 | 126 | 80.2% |
| **TOTAL** | **152** | **714** | **946** | **210** | **736** | **77.8%** |

- **Storage savings vs Structure-Aware Raw:** `77.8%`
- **Storage savings vs Fixed-Size (`900/120`):** `70.6%`
