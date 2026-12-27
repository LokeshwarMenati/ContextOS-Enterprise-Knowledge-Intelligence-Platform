# ContextOS — Enterprise Knowledge & Intelligence Platform

> **Stop searching across scattered documents. Make decisions with verified evidence.**

### Live Links
- **Live Web App (Vercel):** https://frontend-sand-eight-xya4czd8dy.vercel.app
- **Backend API & Swagger Docs (Render):** https://contextos-backend-cpzo.onrender.com/docs
- **Health Check:** https://contextos-backend-cpzo.onrender.com/health
- **GitHub Repository:** https://github.com/LokeshwarMenati/ContextOS-Enterprise-Knowledge-Intelligence-Platform

**ContextOS** is a full-stack, multi-tenant **Enterprise Knowledge & Intelligence Platform** built on top of the **ARTH AI/ML Engineering Assignment** (*FinBase Customer Support Assistant using Retrieval-Augmented Generation*). It ingests complex enterprise documents (PDF, DOCX, TXT, MD, CSV, XLSX), deduplicates noisy template clones, performs hybrid dense + lexical retrieval with verification guardrails, and returns citation-backed answers powered by **live Google Gemini AI** (with a deterministic extractive fallback), alongside policy comparison, conflict/gap detection, safe spreadsheet analytics, approval-gated workflows, and a full React + TypeScript enterprise dashboard.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Key Features](#key-features)
- [Verified Corpus & Benchmark Results](#verified-corpus--benchmark-results)
- [Security & Production Hardening](#security--production-hardening)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [API Endpoints Overview](#api-endpoints-overview)
- [Quick Start (Local Development)](#quick-start-local-development)
- [Environment Variables](#environment-variables)
- [Testing & Verification](#testing--verification)
- [Docker & Production Deployment](#docker--production-deployment)
- [Documentation Index](#documentation-index)
- [Author](#author)

---

## Architecture Overview

```mermaid
flowchart LR
    A["Enterprise Documents\n(PDF, DOCX, TXT, MD, CSV, XLSX)"] --> B["PyMuPDF Loader & Cleaner\n(■ → ₹, table & section unwrap)"]
    B --> C["Structure-Aware Chunker\n& Canonical Deduplication\n(946 raw → 210 unique, 77.8%)"]
    C --> D["ONNX Embeddings\n(all-MiniLM-L6-v2, 384-dim)\n+ Tenant-Isolated ChromaDB"]
    Q["User Question\n(Chat / Public Demo)"] --> R["Query Rewriter\n(Follow-up & acronym resolution)"]
    R --> H["Hybrid Retrieval\n(Dense Vector + BM25 + RRF)"]
    D --> H
    H --> K["Hybrid Lexical Reranker\n(Exact code & polarity boosts)"]
    K --> V["Verification Gate\n(Sufficiency, Conflict & Abstention)"]
    V -->|"Sufficient evidence"| G["Grounded Generator\n(Live Gemini / OpenAI / Extractive)"]
    V -->|"Missing evidence"| S["Safe Abstention\n(provider: verifier)"]
    G --> U["Cited Answer + Evidence Inspector\n+ Confidence & Audit Log"]
    S --> U
```

---

## Key Features

### 1. Core Verified RAG Pipeline
- **Multi-Format Ingestion:** Supports PDF (`pymupdf`), DOCX, TXT, MD, CSV, and XLSX with SHA-256 duplicate detection and document version tracking.
- **Domain-Aware Cleaning:** Fixes PDF encoding artifacts (e.g., `■` → `₹`), unwraps broken line breaks, and preserves tables, policy codes, and section IDs.
- **Structure-Aware Chunking & Deduplication:** Keeps policy rules, fee/rate matrices, exclusions, and FAQ pairs intact while collapsing repeated template clones via canonical fingerprinting.
- **Hybrid Retrieval & Reranking:** Combines Dense Vector Search (tenant-isolated **ChromaDB**) + **BM25** lexical search via **Reciprocal Rank Fusion (RRF)**, plus exact-code and polarity boosts (`hybrid_lexical` reranker).
- **Evidence Verification & Guardrails:**
  - Clickable numbered inline citations (`[1]`, `[2]`) mapped to exact filename, section, page number, and source snippet.
  - Explainable confidence scoring and cross-reference conflict warnings.
  - Automatic abstention (`provider: "verifier"`, `model: "verification-gate"`) when reliable evidence is missing.
- **Live LLM + Resilient Fallback:** Integrates **Google Gemini (`gemini-flash-lite-latest`)** and OpenAI, with sanitized upstream error logging and a zero-key deterministic **extractive fallback** (`extractive-grounded-v2`) whenever the upstream LLM is unavailable or rate-limited.
- **Follow-Up Memory & Guided Prompts:** Resolves short follow-up questions across turns, supports greeting menus, and includes a built-in Prompt Library, Voice Input/TTS, Command Palette (`Ctrl+K`), Answer Feedback (`Helpful` / `Needs Work`), PDF Viewer modal, and `.md` / printable PDF chat export.

### 2. Enterprise Landing Page & Interactive Public Demo
- **Enterprise SaaS Landing Page:** Hero section, Enterprise Use-Case Switcher (FinTech, HR, Legal, IT, Healthcare), animated 6-stage RAG pipeline, verified benchmark scorecard, reverse tech-stack marquee, frosted-glass CTA, and scroll-triggered Framer Motion animations (`prefers-reduced-motion` compliant).
- **Live Public RAG Demo (`InteractiveRagDemo`):** Visitors can test **4 approved FinBase questions** against the real read-only RAG pipeline (conflict check, senior FD rate, crypto exclusion, and home-loan abstention) without authentication — strictly isolated, allowlisted by question ID, stateless (zero DB writes), and rate-limited.

### 3. Enterprise Intelligence Dashboard
- **Switchable Dashboard Styles:** `Bento Glass`, `Cyber Command`, `Warm Minimal`, and `Analytics Hub`, with embedded sparklines, quick-ask bar, activity timeline, system telemetry, and clickable PDF tiles showing exact per-document canonical vs. clone percentages.
- **Policy Comparison (`ComparePage`):** Side-by-side comparison of any two policies featuring a **live flowing wave `AreaChart`**, **rolling `PieChart` donuts** with exact counts & percentages, a **Higher vs Lower `BarChart`** with winner badges, and concept overlap chips.
- **Conflicts & Gaps Detection:** Automatically surfaces cross-reference mismatches (e.g., `sample_5.pdf` Section 4.2 vs 6.2), formatting anomalies (e.g., `sample_4.pdf` `₹5,00,0`), and missing policy coverage.
- **Safe CSV / Excel Data Analysis (`AnalyticsPage`):** Upload spreadsheets for missing-value profiling, descriptive statistics, safe validated pandas queries (never executes arbitrary LLM code), and interactive Bar, Line, Area, and **live rolling Pie charts** with exact percentages.
- **Controlled Approval Workflows:** Generate policy-grounded drafts (customer replies, incident reports, clarifications, action summaries) requiring explicit admin approval with immutable audit logs.
- **RAG Evaluation Lab (`EvaluationPage`):** Reproducible benchmark suite over the 32-question verified dataset with **`Fast Extractive (~2s · no quota)`** default mode and optional **`Live Gemini`** mode, live elapsed timer, error banner, per-question breakdown, and live user feedback summary.

---

## Verified Corpus & Benchmark Results

### FinBase Demo Corpus — Per-PDF Chunking & Deduplication
All 6 supplied FinBase PDFs (**152 pages** total), measured via `eval/compare_chunking.py`:

| Document | Pages | Structure-Aware Raw Chunks | Unique Canonical Chunks | Unique % | Collapsed Clones | Dedup Savings % |
|---|---:|---:|---:|---:|---:|---:|
| `sample_1.pdf` | 25 | 156 | 30 | 19.2% | 126 | 80.8% |
| `sample_2.pdf` | 25 | 158 | 36 | 22.8% | 122 | 77.2% |
| `sample_3.pdf` | 26 | 163 | 43 | 26.4% | 120 | 73.6% |
| `sample_4.pdf` | 25 | 156 | 28 | 17.9% | 128 | 82.1% |
| `sample_5.pdf` | 26 | 156 | 42 | 26.9% | 114 | 73.1% |
| `sample_6.pdf` | 25 | 157 | 31 | 19.7% | 126 | 80.3% |
| **Total** | **152** | **946** | **210** | **22.2%** | **736** | **77.8%** |

*(Fixed-size naive chunking produced `714` chunks without section awareness or clone collapsing. All pie/donut charts in the UI dynamically compute `(value / total * 100).toFixed(1)%` directly from live API responses.)*

### 3-Mode RAG Evaluation (`eval/datasets/finbase_eval_v1.json`, 32 questions)

| Configuration | Recall@5 | Precision@5 | MRR | Answer Correctness | Abstention Accuracy | Unsupported Rate | Avg Latency |
|---|---:|---:|---:|---:|---:|---:|---:|
| `dense_baseline_v2_32q` | 100.0% | 92.3% | 1.000 | 91.7% | 83.3% | 16.7% | 1,113.1 ms\* |
| `hybrid_v2_32q` | 100.0% | 91.7% | 1.000 | 91.7% | **100.0%** | **0.0%** | **49.8 ms** |
| `hybrid_rerank_v2_32q` | 98.1% | 91.0% | 1.000 | 91.7% | **100.0%** | **0.0%** | 50.4 ms |

*\*Includes one-time cold embedding model initialization on the first query. Reproducible JSON artifacts are stored in [`eval/results/`](eval/results/).*

---

## Security & Production Hardening

ContextOS has completed **Step 6 Production Deployment Hardening**:

- **Authentication & RBAC:** JWT authentication with `bcrypt` hashing and Google OAuth 2.0 (`id_token` sent via POST body, never URL/logs). Inactive users are rejected (`403`). Admin-only routes (`DELETE /documents/{id}`, workflow reviews, audit logs, settings, evaluation runs) are protected by `require_roles("admin")`.
- **Multi-Tenant Workspace Isolation:** Every database query, document lookup, conversation, analytics dataset, workflow, evaluation run, and ChromaDB vector search is strictly scoped to the authenticated user's workspace. New Google Sign-In users always receive their own isolated workspace.
- **Public Demo Sandboxing:** Only `GET /api/v1/chat/demo/questions` and `POST /api/v1/chat/demo` allow anonymous access. Arbitrary text is rejected; only allowlisted question IDs execute against the approved public FinBase corpus with zero DB writes.
- **Distributed Rate Limiting & Proxy Awareness:** Atomic **Redis Lua script** rate limiting (`backend/app/core/rate_limit.py`) with endpoint-specific limits, configurable fail-closed behavior (`503`) for auth endpoints when Redis is unavailable, `X-RateLimit-Backend` transparency header, and right-to-left trusted-proxy `X-Forwarded-For` parsing.
- **Startup & Secret Validation:** Production mode (`APP_ENV=production`) fails fast on weak/default `SECRET_KEY`, `DEBUG=true`, or wildcard CORS. Default development admin credentials are blocked from seeding in production. `.env`, `client_secret*.json`, and DB files are excluded in `.gitignore` and `.dockerignore`.
- **Hardened Containers & Nginx:** Non-root backend (`contextos`) and frontend (`nginxinc/nginx-unprivileged:1.27-alpine`) images, internal-only Postgres & Redis networks, security headers, `30m` upload limit, and unbuffered SSE streaming in `frontend/nginx.conf`.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, TypeScript, **Vite 8.4.6**, Framer Motion, Recharts, Lucide React, Route-level `React.lazy` + `Suspense` + `RouteErrorBoundary` |
| **Backend** | Python 3.12, **FastAPI**, SQLAlchemy 2.0, Pydantic v2, Uvicorn, HTTPX, Pandas, PyMuPDF (`pymupdf`) |
| **AI / RAG** | Google **Gemini** (`gemini-flash-lite-latest`), OpenAI (optional), deterministic extractive fallback, **all-MiniLM-L6-v2** (ONNX, 384-dim), **ChromaDB**, **BM25** (`rank-bm25`), RRF fusion, hybrid lexical reranker |
| **Data & Infra** | PostgreSQL 16 (prod) / SQLite (dev), **Redis 7** (distributed rate limiting), Docker Compose, Nginx reverse proxy |
| **Testing & QA** | **pytest** (24 tests), **Vitest 5.1.2** + React Testing Library (8 tests), **Playwright** E2E on Chromium across desktop/tablet/mobile (8 tests), `npm audit` (0 vulnerabilities) |

---

## Project Structure

```text
e:\Nxtwave
├── backend/
│   ├── app/
│   │   ├── api/routes/      # auth, documents, chat, intelligence, analytics, workflows, evaluation, admin
│   │   ├── analytics/       # Safe CSV/XLSX profiling & validated query engine
│   │   ├── auth/            # JWT, bcrypt, RBAC, workspace isolation & audit logging
│   │   ├── core/            # Config validation, structured JSON logging, TTL cache, Redis rate limiter
│   │   ├── db/              # SQLAlchemy 2.0 models & session (SQLite dev / Postgres prod)
│   │   ├── embeddings/      # ONNX Sentence Transformers embedder (all-MiniLM-L6-v2)
│   │   ├── evaluation/      # Automated 32-question benchmark runner (extractive or live LLM)
│   │   ├── evidence/        # Confidence signals, citation validator, warnings & abstention gate
│   │   ├── ingestion/       # PyMuPDF loader, multi-format loader & indexer
│   │   ├── intelligence/    # Summarization, comparison, conflict & gap detection
│   │   ├── processing/      # Cleaner (■→₹), structure-aware chunker & canonical deduplication
│   │   ├── rag/             # Grounded LLM orchestrator (Gemini/OpenAI/Extractive) & pipeline
│   │   ├── retrieval/       # Query rewriter, BM25, RRF fusion & hybrid lexical reranker
│   │   ├── vectorstore/     # Persistent tenant-isolated ChromaDB store
│   │   ├── workflows/       # Draft-only approval workflows
│   │   ├── main.py          # FastAPI entrypoint & CORS/middleware config
│   │   └── seed.py          # Dev seeding (FinBase workspace, admin & 6 PDFs)
│   ├── tests/               # test_contextos.py & test_features_extra.py (24 tests)
│   └── requirements.txt
├── frontend/
│   ├── e2e/                 # Playwright E2E test suite (desktop, tablet, mobile)
│   ├── src/
│   │   ├── components/      # InteractiveRagDemo, RichAnswer, CommandPalette, PdfViewerModal,
│   │   │                    # PromptLibrary, AnimatedPipeline, NeuralCanvas, RouteErrorBoundary, TiltCard
│   │   ├── pages/           # LandingPage, AuthScreen, DashboardPage, AssistantPage, KnowledgePage,
│   │   │                    # ComparePage, ConflictsPage, AnalyticsPage, WorkflowsPage,
│   │   │                    # EvaluationPage, AdminPages
│   │   ├── test/            # Vitest + React Testing Library tests (8 tests)
│   │   ├── App.tsx          # Lazy-loaded routes & shell navigation
│   │   ├── api.ts           # Authenticated API client
│   │   └── styles.css       # Design system, dark/light themes, responsive layouts & animations
│   ├── nginx.conf           # Unbuffered SSE proxy, upload limits & security headers
│   ├── vite.config.ts       # Manual chunk splitting & Vite 8 build config
│   └── package.json
├── data/raw/                # The 6 supplied FinBase PDFs (152 pages)
├── eval/
│   ├── datasets/            # finbase_eval_v1.json (32 manually verified questions)
│   ├── results/             # Reproducible JSON benchmark artifacts
│   └── compare_chunking.py  # Fixed vs structure-aware deduplication measurement script
├── docs/
│   ├── DEPLOYMENT_AND_BACKUP.md
│   ├── LINUX_DEPLOYMENT_CHECKLIST.md
│   ├── NPM_AUDIT_REPORT.txt
│   └── VIDEO_SCRIPT_5MIN.md
├── Dockerfile.backend
├── Dockerfile.frontend
├── docker-compose.yml
├── .env.example
└── .gitignore
```

---

## API Endpoints Overview

| Group | Endpoints | Auth |
|---|---|---|
| **Health** | `GET /health` | Public |
| **Public Demo** | `GET /api/v1/chat/demo/questions`, `POST /api/v1/chat/demo` | Public (allowlisted, rate-limited, stateless) |
| **Auth** | `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/google`, `GET /api/v1/auth/me`, `GET /api/v1/auth/members` | Public for login/register/google; JWT for profile/members |
| **Documents** | `GET/POST /api/v1/documents`, `GET /api/v1/documents/{id}/file`, `GET /api/v1/documents/{id}/chunks`, `DELETE /api/v1/documents/{id}` | JWT (`admin` for delete) |
| **Chat & RAG** | `POST /api/v1/chat/ask`, `POST /api/v1/chat/stream` (SSE), `GET/DELETE /api/v1/chat/conversations`, `POST /api/v1/chat/messages/{id}/feedback`, `GET /api/v1/chat/feedback/summary` | JWT |
| **Intelligence** | `POST /api/v1/intelligence/compare`, `GET /api/v1/intelligence/conflicts-gaps`, `GET /api/v1/intelligence/summarize/{id}` | JWT |
| **Analytics** | `GET /api/v1/analytics/datasets`, `POST /api/v1/analytics/datasets/upload`, `POST /api/v1/analytics/datasets/load-sample`, `POST /api/v1/analytics/datasets/{id}/query` | JWT |
| **Workflows** | `GET/POST /api/v1/workflows`, `POST /api/v1/workflows/{id}/review` | JWT (`admin` for review) |
| **Evaluation** | `GET /api/v1/evaluation/dataset`, `GET /api/v1/evaluation/runs`, `GET /api/v1/evaluation/runs/{id}`, `POST /api/v1/evaluation/run` | JWT (`admin` for run) |
| **Admin** | `GET /api/v1/admin/dashboard`, `GET /api/v1/admin/audit-logs`, `GET /api/v1/admin/settings` | JWT (`admin` for audit logs & settings) |

Full interactive OpenAPI documentation is available at `http://localhost:8000/docs`.

---

## Quick Start (Local Development)

### 1. Clone & Configure Environment
```bash
git clone https://github.com/LokeshwarMenati/ContextOS-Enterprise-Knowledge-Intelligence-Platform.git
cd ContextOS-Enterprise-Knowledge-Intelligence-Platform
cp .env.example .env
```
*(In `.env`, keep `LLM_PROVIDER=extractive` for offline zero-key mode, or set `LLM_PROVIDER=gemini` with your own `GEMINI_API_KEY` from Google AI Studio.)*

### 2. Start Backend (FastAPI)
```powershell
cd backend
python -m pip install -r requirements.txt
python -m app.seed
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
- **API Docs (Swagger UI):** `http://127.0.0.1:8000/docs`
- **Health Check:** `http://127.0.0.1:8000/health`
- **Local Dev Seed Admin:** `admin@finbase.local` / `ChangeMe123!` *(automatically blocked in production)*

### 3. Start Frontend (React + Vite)
```powershell
cd frontend
npm install
npm run dev
```
- **App UI:** `http://localhost:5173` *(use `localhost` rather than `127.0.0.1` for Google Sign-In)*

---

## Environment Variables

See [`.env.example`](.env.example) for the complete template with safe placeholders. Key variables:

| Variable | Purpose |
|---|---|
| `APP_ENV` | `development` or `production` (enables fail-fast validation) |
| `SECRET_KEY` | JWT signing key (must be strong & unique in production) |
| `DATABASE_URL` | SQLite URL (dev) or PostgreSQL URL (prod) |
| `REDIS_URL` | Redis connection URL for distributed rate limiting |
| `LLM_PROVIDER` | `gemini`, `openai`, or `extractive` (offline grounded fallback) |
| `GEMINI_API_KEY` | Google AI Studio key (never commit to Git) |
| `GEMINI_MODEL` | e.g. `gemini-flash-lite-latest` |
| `GOOGLE_CLIENT_ID` | Optional Google OAuth 2.0 client ID |
| `TRUSTED_PROXIES` | Comma-separated proxy IPs/CIDRs allowed to set `X-Forwarded-For` |
| `CORS_ORIGINS` | Explicit allowed origins (wildcard rejected in production) |

---

## Testing & Verification

```powershell
# Backend test suite (pytest) — 24 tests (auth, RBAC, tenant isolation, rate limit, RAG, features)
cd backend
python -m pytest -v

# Frontend unit & component tests (Vitest 5.1.2) — 8 tests
cd ../frontend
npm test

# Type-check & production build (Vite 8.4.6)
npx tsc -b
npm run build

# End-to-end browser tests (Playwright, Chromium: desktop / tablet / mobile) — 8 tests
npx playwright test

# Dependency security audit (0 vulnerabilities)
npm audit
npm audit --omit=dev
```

---

## Docker & Production Deployment

```bash
docker compose config
docker compose up --build -d
```

Services orchestrated in [`docker-compose.yml`](docker-compose.yml):
- **PostgreSQL 16** (internal network only, persistent volume)
- **Redis 7** (internal network only, persistent volume)
- **FastAPI Backend** (non-root container, ChromaDB persistent volume, health check)
- **Nginx Frontend** (unprivileged container, `/api/` reverse proxy, unbuffered SSE streaming, security headers)

For Ubuntu server setup, TLS/HTTPS with Caddy, secret generation, and backup/restore procedures, follow:
- [`docs/DEPLOYMENT_AND_BACKUP.md`](docs/DEPLOYMENT_AND_BACKUP.md)
- [`docs/LINUX_DEPLOYMENT_CHECKLIST.md`](docs/LINUX_DEPLOYMENT_CHECKLIST.md)

---

## Documentation Index

- [ARCHITECTURE.md](ARCHITECTURE.md) — System design and data flows
- [REQUIREMENTS_TRACEABILITY.md](REQUIREMENTS_TRACEABILITY.md) — ARTH assignment requirement mapping
- [TECH_STACK_DECISIONS.md](TECH_STACK_DECISIONS.md) — Engineering tradeoffs & chunking comparison
- [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) — Phased implementation log
- [docs/DEPLOYMENT_AND_BACKUP.md](docs/DEPLOYMENT_AND_BACKUP.md) — Production deployment & recovery guide
- [docs/LINUX_DEPLOYMENT_CHECKLIST.md](docs/LINUX_DEPLOYMENT_CHECKLIST.md) — Ubuntu server checklist
- [docs/VIDEO_SCRIPT_5MIN.md](docs/VIDEO_SCRIPT_5MIN.md) — 5-minute walkthrough script

---

## Author

**Lokeshwar Menati**  
© 2026 Lokeshwar Menati. All rights reserved.
