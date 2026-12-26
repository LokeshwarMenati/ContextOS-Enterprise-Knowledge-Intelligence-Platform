# ContextOS — 5-Minute Explanation Video Script (ARTH AI/ML Assignment)

**Target Duration:** 4:45 – 4:55 (Strictly ≤ 5:00)  
**Primary Focus:** Satisfying every required talking point from `AIML_Engineering_Assignment.docx`.

---

## 0:00 – 0:30 | 1. Problem Understanding & Product Extension
> "Hi, I'm presenting **ContextOS**, my solution for the ARTH AI/ML Engineering assignment: an **AI-Powered FinTech Customer Support Assistant using Retrieval-Augmented Generation**.  
> Rather than building a basic PDF chatbot wrapper around an LLM, I built a verified, evidence-based RAG core that satisfies every requirement of the FinBase customer support assignment — and structured it as a reusable, multi-tenant enterprise intelligence platform."

## 0:30 – 1:10 | 2. System Architecture
> "The architecture follows a clean modular flow: **Documents → Preprocessing & Deduplication → Structure-Aware Chunking → Embeddings → Persistent Vector Store → Hybrid Retrieval & Reranking → Evidence Verification → Grounded LLM → Structured Response**.  
> The backend is **Python + FastAPI + Pydantic**, using **SQLAlchemy** (SQLite locally, PostgreSQL in Docker) for relational metadata and **ChromaDB** for tenant-isolated persistent vector storage. The frontend is **React + TypeScript + Vite** with an Evidence Viewer and Evaluation Dashboard."

## 1:10 – 2:00 | 3. Real Data Findings, Preprocessing & Chunking Strategy
> "Inspecting all six supplied FinBase PDFs — **152 pages total** — revealed three critical real-world data issues:
> 1. The Indian Rupee symbol `₹` extracted as a black square `■`, so our cleaner normalizes `■` before digits back to `₹` while preserving tables and stripping markdown artifacts.
> 2. Heavy internal repetition: Sections 4–20 repeat template clauses, and Section 23 repeats the same 10 FAQs ten times. Without deduplication, top-K retrieval gets flooded with identical clones. Our canonical fingerprinting collapses these clones before vector indexing.
> 3. Real cross-reference mismatches — for example, in `sample_5.pdf`, foreclosure charges are in **Section 6.2**, while FAQs cite **Section 4.2** (which is Processing Fees).  
> We chose **structure-aware section, table, and FAQ chunking** (900 chars, 120 overlap) over naive fixed-size windows so headings, rate matrices, and page numbers stay intact."

## 2:00 – 2:55 | 4. Embeddings, Hybrid Retrieval, Reranking & Hallucination Mitigation
> "We use **Sentence Transformers (`all-MiniLM-L6-v2`)** — 384-dimensional normalized embeddings that run fast locally with dimension validation and caching.  
> For retrieval, we benchmarked a simple **dense-only baseline** against **Hybrid Retrieval**: Dense cosine search + **BM25** lexical search fused via **Reciprocal Rank Fusion (RRF)**, followed by near-duplicate collapsing and a **Cross-Encoder Reranker (`ms-marco-MiniLM-L-6-v2`)**. BM25 catches exact codes like `U69`, `15H`, `CIBIL 720`, and `3%`.  
> To prevent hallucinations:
> - A **verification gate** checks relevance and specific query-term coverage before generation — returning an explicit *insufficient evidence* fallback for out-of-scope questions like home loans or NRI accounts.
> - **Explicit exclusions** (like crypto trading or agricultural loans in Section 22) are cited accurately.
> - Every citation is validated against retrieved chunks, and confidence scores are calculated transparently from retrieval/rerank/overlap signals — never invented by the LLM."

## 2:55 – 3:40 | 5. Live Application Demo (Screen Share)
1. **Dashboard:** Show 6 indexed FinBase PDFs, 152 pages, canonical vs collapsed duplicate chunks.
2. **AI Support Assistant:**
   - Ask: *"What is the foreclosure charge if I close my personal loan before 24 months?"* → Show `3%`, `sample_5.pdf`, Evidence Viewer, and the **Section 4.2 vs 6.2 mismatch warning**.
   - Follow-up: *"What about after 24 months?"* → Show follow-up memory returning `1.5%`.
   - Ask: *"Does FinBase offer cryptocurrency trading?"* → Show grounded exclusion citation to `sample_1.pdf` Section 22.
   - Ask: *"What is FinBase's interest rate for home loans?"* → Show **Insufficient Evidence** refusal.
3. **Conflicts & Gaps + Evaluation Dashboard:** Briefly show the real detected anomalies and benchmark chart comparing `dense_baseline`, `hybrid`, and `hybrid_rerank`.

## 3:40 – 4:20 | 6. Evaluation Methodology & Trade-offs
> "I created a **22-question manually verified evaluation dataset** covering answerable questions, exact codes, explicit exclusions, multi-document queries, conflicting references, and unanswerable questions.  
> We measure **Recall@K, Precision@K, MRR, Answer Correctness, Groundedness, Citation Precision, Abstention Accuracy, and Latency** — all stored as real JSON reports. On the deduplicated 216-chunk corpus (down from 946 raw chunks — a **77.2% reduction**), our benchmark achieved **100% Recall@5, 1.000 MRR, 100% Groundedness, 100% Abstention Accuracy, 0% Unsupported Answers, and 93.9% Answer Correctness** on `hybrid_top5` in **14 ms** average latency (vs `91.2%` with the fallback lexical reranker).  
> Key trade-off: adding the cross-encoder adds ~100ms CPU latency compared to dense-only, and we kept the default LLM provider configurable (`extractive`, `gemini`, or `openai`) so the app runs reliably with zero API key cost during evaluation while supporting full generative synthesis via `.env`."

## 4:20 – 4:55 | 7. Challenges & Future Improvements
> "The biggest challenges were uncovering and handling the PDF encoding bug (`■`→`₹`), preventing synthetic FAQ repetition from dominating top-K retrieval, and tuning abstention thresholds so unanswerable queries refuse reliably without blocking valid questions.  
> With more time, I would add LLM-as-a-judge semantic faithfulness scoring alongside our deterministic metrics, OCR support for scanned PDFs, Redis-backed async ingestion queues, and full Playwright E2E CI pipelines. Thank you!"
