# ContextOS — Enterprise Knowledge & Intelligence Platform

> **Turn organizational information into verified intelligence and actionable workflows.**

Built on top of the **ARTH AI/ML Engineering Assignment** (*AI-Powered FinTech Customer Support Assistant using Retrieval-Augmented Generation*), **ContextOS** satisfies 100% of the assignment's mandatory requirements first, then extends the same clean foundation into a modular, multi-tenant enterprise intelligence platform.

---

## Key Capabilities

### Core ARTH FinTech RAG Pipeline
- **Multi-Format Knowledge Ingestion:** Processes all 6 supplied FinBase PDFs (152 pages) plus DOCX, TXT, MD, CSV, and XLSX with SHA-256 duplicate detection and version tracking.
- **Domain-Aware Cleaning & Preprocessing:** Normalizes encoding artifacts discovered in the actual PDFs (e.g., `■` → `₹`), strips markdown anchor/emphasis noise, and preserves tables and policy identifiers.
- **Structure-Aware Chunking & Deduplication:** Keeps sections, fee/rate matrices, exclusions, and FAQ pairs intact while fingerprinting template clones (collapsing repeated FAQ/boilerplate sections discovered across Sections 4–20 and Q001–Q100).
- **Embeddings & Persistent Vector Store:** Configurable Sentence Transformers (`all-MiniLM-L6-v2`, 384-dim) with batching, dimension validation, caching, and persistent tenant-isolated **ChromaDB** collections.
- **Hybrid Retrieval + Reranking:** Combines Dense Vector Search + **BM25** lexical search via **Reciprocal Rank Fusion (RRF)**, near-duplicate collapsing, and **Cross-Encoder Reranking** (`ms-marco-MiniLM-L-6-v2`).
- **Evidence Verification & Grounded Generation:** Strict context-constrained prompting (Gemini, OpenAI, or zero-key deterministic grounded extractive fallback), validated inline citations, explainable confidence signals, cross-reference warnings, and clear insufficient-evidence refusals.
- **Follow-Up Conversation Memory:** Resolves short follow-up queries using recent conversation turns.
- **RAG Evaluation Framework:** 22-question manually verified dataset (`eval/datasets/finbase_eval_v1.json`) measuring Recall@K, Precision@K, MRR, Answer Correctness, Groundedness, Citation Precision, Abstention Accuracy, Unsupported Answer Rate, and Latency.

### Enterprise Extensions
- **Cross-Document Intelligence:** Document summarization, side-by-side policy comparison, contradiction/reference-mismatch detection (e.g., `sample_5.pdf` Section 4.2 vs 6.2), typo detection (`sample_4.pdf` `₹5,00,0`), and knowledge gap reports.
- **Safe CSV/XLSX Data Analysis:** Profiling, missing-value analysis, descriptive stats, and validated pandas queries with bar charts (never executes arbitrary LLM code).
- **Controlled Draft Workflows:** Policy-grounded drafts (customer replies, incident reports, policy clarifications, action summaries) requiring explicit human approval with audit logs.
- **Multi-Tenant Security:** JWT authentication, bcrypt hashing, organization workspaces, RBAC (`admin`, `analyst`, `support_agent`, `viewer`), backend-enforced tenant collection isolation, and audit logging.

---

## Project Structure

```text
e:\Nxtwave
├── backend/
│   ├── app/
│   │   ├── api/routes/      # auth, documents, chat, intelligence, analytics, workflows, evaluation, admin
│   │   ├── analytics/       # Safe CSV/XLSX profiling & query engine
│   │   ├── auth/            # JWT, bcrypt, RBAC & audit logging
│   │   ├── core/            # Pydantic settings, structured JSON logging, TTL cache
│   │   ├── db/              # SQLAlchemy 2.0 models & session (SQLite dev / Postgres prod)
│   │   ├── embeddings/      # Configurable Sentence Transformers embedder
│   │   ├── evaluation/      # Automated benchmark runner
│   │   ├── evidence/        # Confidence signals, citation validator, warnings, abstention gate
│   │   ├── ingestion/       # PyMuPDF PDF loader, multi-format loader, indexer
│   │   ├── intelligence/    # Summarization, comparison, conflict & gap detection
│   │   ├── processing/      # Cleaner (■→₹), structure-aware chunker & deduplication
│   │   ├── rag/             # Grounded LLM orchestrator & end-to-end RAG pipeline
│   │   ├── retrieval/       # Query rewriter, BM25, RRF fusion, cross-encoder reranker
│   │   ├── vectorstore/     # Persistent tenant-isolated ChromaDB store
│   │   ├── workflows/       # Draft-only approval workflows
│   │   ├── main.py          # FastAPI app entrypoint
│   │   └── seed.py          # Seeds FinBase workspace, demo admin & 6 PDFs
│   ├── tests/               # Unit, integration, security & API tests
│   └── requirements.txt
├── frontend/                # React + TypeScript + Vite + Recharts enterprise UI
├── data/raw/                # The 6 supplied FinBase PDFs (152 pages)
├── eval/
│   ├── datasets/            # finbase_eval_v1.json (22 manually verified questions)
│   └── results/             # Reproducible JSON benchmark outputs
├── docs/                    # Original DOCX & 5-minute video script
├── REQUIREMENTS_TRACEABILITY.md
├── ARCHITECTURE.md
├── TECH_STACK_DECISIONS.md
├── IMPLEMENTATION_ROADMAP.md
├── Dockerfile.backend
├── Dockerfile.frontend
├── docker-compose.yml
└── .env.example
```

---

## Quick Start (Local Development)

### 1. Backend
```powershell
cd backend
python -m pip install -r requirements.txt
python -m app.seed
uvicorn app.main:app --reload --port 8000
```
- API Docs (Swagger UI): `http://localhost:8000/docs`
- Health Check: `http://localhost:8000/health`
- Default Demo Admin: `admin@finbase.local` / `ChangeMe123!`

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```
- UI: `http://localhost:5173`

### 3. Run Tests
```powershell
cd backend
pytest -v
```

### 4. Environment Variables
Copy `.env.example` to `.env`. By default, `LLM_PROVIDER=extractive` runs strictly grounded offline with zero API keys required. Set `LLM_PROVIDER=gemini` (with `GEMINI_API_KEY`) or `LLM_PROVIDER=openai` (with `OPENAI_API_KEY`) to enable generative LLM synthesis.

---

## Docker Deployment
```bash
docker compose up --build
```
Starts PostgreSQL, FastAPI backend (`:8000`), and Nginx-served React frontend (`:3000`).

---

## Verified Indexing & Evaluation Results

### FinBase Corpus Indexing (Real Measured Output)
All 6 supplied PDFs (**152 pages**) processed in **~17 seconds** using PyMuPDF + structure-aware chunking + canonical fingerprinting + ONNX `all-MiniLM-L6-v2` (384-dim):
- **Total extracted chunks:** `946`
- **Canonical indexed chunks (ChromaDB):** `216`
- **Template & FAQ duplicate clones collapsed:** `730` (**77.2% reduction**)

### RAG Benchmark (`eval/datasets/finbase_eval_v1.json`, 22 verified questions)
19 answerable (single-doc, exact code, explicit exclusions, cross-reference conflict, multi-doc) + 3 unanswerable (home loan, NRI account, overseas education loan). Default offline grounded `extractive` mode:

| Configuration | Recall@5 | Precision@5 | MRR | Answer Correctness | Groundedness | Citation Precision | Abstention Accuracy | Unsupported Rate | Avg Latency |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `dense_baseline_top5` | 100.0% | 95.6% | 1.000 | 93.9% | 100.0% | 95.6% | 100.0% | 0.0% | 533.8 ms* |
| `hybrid_top5` | 100.0% | 94.7% | 1.000 | 93.9% | 100.0% | 94.7% | 100.0% | 0.0% | 14.0 ms |
| `hybrid_rerank_top5` | 100.0% | 93.0% | 1.000 | 91.2% | 100.0% | 93.0% | 100.0% | 0.0% | 11.1 ms |

*\*`dense_baseline_top5` includes one-time cold embedding model load on the first query. Reproducible JSON reports are saved in `eval/results/`.*  
*Honest engineering note: On the deduplicated 216-chunk corpus, the lightweight lexical fallback reranker (used when PyTorch `>=2.6` is unavailable for `CrossEncoder`) scored slightly below `hybrid_top5` (`91.2%` vs `93.9%` correctness). Benchmark the neural `ms-marco-MiniLM-L-6-v2` cross-encoder when deploying with PyTorch `>=2.6`.*

---

## Documentation
- [REQUIREMENTS_TRACEABILITY.md](REQUIREMENTS_TRACEABILITY.md)
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [TECH_STACK_DECISIONS.md](TECH_STACK_DECISIONS.md)
- [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md)
- [docs/VIDEO_SCRIPT_5MIN.md](docs/VIDEO_SCRIPT_5MIN.md)
