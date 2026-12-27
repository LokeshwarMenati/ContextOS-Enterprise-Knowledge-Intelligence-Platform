import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { RichAnswer } from './RichAnswer';
import { TiltCard } from './TiltCard';

const API_BASE = import.meta.env.VITE_API_BASE || '';

interface DemoQuestion {
  id: string;
  category: string;
  label: string;
  query: string;
}

interface DemoSource {
  filename: string;
  doc_code: string;
  title: string;
  section: string;
  page: number;
  chunk_type: string;
  score: number;
  dense_score: number;
  bm25_score: number;
  rerank_score?: number | null;
  retrieval_sources: string[];
  snippet: string;
}

interface DemoWarning {
  type: string;
  severity: string;
  source: string;
  message: string;
}

interface DemoConfidence {
  score: number;
  level: string;
  explanation?: string;
  signals?: {
    top_final_score?: number;
    top_dense_score?: number;
    retrieval_agreement?: number;
    citation_coverage?: number;
    query_term_overlap?: number;
  };
}

interface DemoResponse {
  question_id: string;
  category: string;
  label: string;
  query: string;
  demo_corpus: string;
  answer: string;
  insufficient_evidence: boolean;
  confidence: DemoConfidence;
  sources: DemoSource[];
  warnings: DemoWarning[];
  retrieval_mode: string;
  telemetry: {
    retrieval_latency_ms: number;
    generation_latency_ms: number;
    total_latency_ms: number;
    provider: string;
    model: string;
  };
}

export const InteractiveRagDemo: React.FC = () => {
  const [questions, setQuestions] = useState<DemoQuestion[]>([]);
  const [corpusLabel, setCorpusLabel] = useState('FinBase Public Demo (6 PDFs)');
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [questionsError, setQuestionsError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [answerLoading, setAnswerLoading] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [result, setResult] = useState<DemoResponse | null>(null);

  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [signalsOpen, setSignalsOpen] = useState(false);
  const [highlightedCitation, setHighlightedCitation] = useState<number | null>(null);

  const loadQuestions = useCallback(async () => {
    setQuestionsLoading(true);
    setQuestionsError(null);
    try {
      const resp = await fetch(`${API_BASE}/api/v1/chat/demo/questions`);
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.detail || `Unable to load demo questions (${resp.status})`);
      }
      const data = await resp.json();
      setQuestions(data.questions || []);
      if (data.corpus) setCorpusLabel(data.corpus);
    } catch (err) {
      setQuestionsError(
        err instanceof Error
          ? err.message
          : 'Public demo backend is currently unreachable. Start the backend server and retry.',
      );
    } finally {
      setQuestionsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  const runQuestion = useCallback(async (questionId: string) => {
    setSelectedId(questionId);
    setAnswerLoading(true);
    setAnswerError(null);
    setResult(null);
    setEvidenceOpen(false);
    setSignalsOpen(false);
    setHighlightedCitation(null);

    try {
      const resp = await fetch(`${API_BASE}/api/v1/chat/demo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question_id: questionId }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.detail || `Demo request failed (${resp.status})`);
      }
      const data: DemoResponse = await resp.json();
      setResult(data);
    } catch (err) {
      setAnswerError(
        err instanceof Error ? err.message : 'Unable to retrieve a verified answer right now.',
      );
    } finally {
      setAnswerLoading(false);
    }
  }, []);

  const handleCitationClick = (num: number) => {
    setEvidenceOpen(true);
    setHighlightedCitation(num);
  };

  const getStatusMeta = (res: DemoResponse) => {
    if (res.insufficient_evidence) {
      return {
        label: 'Abstained · Insufficient Evidence',
        badgeClass: 'badge-danger',
        icon: <ShieldAlert size={12} />,
      };
    }
    const hasWarning = res.warnings.some((w) => w.severity === 'warning');
    if (hasWarning) {
      return {
        label: 'Verified · Notice Flagged',
        badgeClass: 'badge-warning',
        icon: <AlertTriangle size={12} />,
      };
    }
    return {
      label: 'Verified · Grounded',
      badgeClass: 'badge-success',
      icon: <CheckCircle2 size={12} />,
    };
  };

  const pct = result ? Math.round((result.confidence?.score || 0) * 100) : 0;

  return (
    <TiltCard className="landing-preview-card demo-interactive-card" maxTilt={3}>
      {/* Header */}
      <div
        className="flex-between flex-wrap"
        style={{ paddingBottom: 12, borderBottom: '1px solid var(--border)', gap: 8 }}
      >
        <div className="flex-row" style={{ gap: 8 }}>
          <span className="pulse-dot" />
          <span className="text-xs font-bold">INTERACTIVE RAG DEMO · {corpusLabel}</span>
        </div>
        {result ? (
          (() => {
            const st = getStatusMeta(result);
            return (
              <span className={`badge ${st.badgeClass}`}>
                {st.icon} {st.label}
              </span>
            );
          })()
        ) : (
          <span className="badge badge-muted">Read-only · Public Corpus</span>
        )}
      </div>

      {/* Sample Question Selector */}
      <div className="mt-3">
        <div className="text-xs text-muted font-semibold mb-2">
          Select a verified sample question from the FinBase demo PDFs:
        </div>

        {questionsLoading ? (
          <div>
            <div className="demo-question-grid">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="skeleton" style={{ height: 48, borderRadius: 10 }} />
              ))}
            </div>
            <div className="flex-row text-xs text-muted mt-2" style={{ gap: 6 }}>
              <RefreshCw size={12} className="spin" />
              <span>Waking up live backend (Render free tier takes ~20–45s after idle)...</span>
            </div>
          </div>
        ) : questionsError ? (
          <div className="alert alert-danger" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="flex-row" style={{ gap: 8 }}>
              <AlertTriangle size={15} style={{ flexShrink: 0 }} />
              <span>{questionsError}</span>
            </div>
            <button type="button" className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }} onClick={loadQuestions}>
              <RefreshCw size={12} /> Retry
            </button>
          </div>
        ) : (
          <div className="demo-question-grid" role="group" aria-label="Sample demonstration questions">
            {questions.map((q) => {
              const active = selectedId === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  disabled={answerLoading && active}
                  className={`chip demo-q-chip ${active ? 'active' : ''}`}
                  onClick={() => runQuestion(q.id)}
                >
                  <span className="text-xs font-bold" style={{ color: active ? 'var(--primary-ink)' : 'var(--text-muted)' }}>
                    {q.category}
                  </span>
                  <span style={{ fontSize: 12, lineHeight: 1.35, color: 'var(--text)' }}>
                    {q.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Response Area: Empty / Loading / Error / Result */}
      <div className="mt-3" style={{ minHeight: 210 }}>
        <AnimatePresence mode="wait">
          {answerLoading && (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="stack-sm"
              style={{
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: 14,
              }}
            >
              <div className="flex-row" style={{ gap: 8 }}>
                <div className="typing-dots">
                  <span />
                  <span />
                  <span />
                </div>
                <span className="text-xs text-muted">
                  Running hybrid retrieval, evidence verification & grounded generation...
                </span>
              </div>
              <div className="skeleton" style={{ width: '92%' }} />
              <div className="skeleton" style={{ width: '78%' }} />
              <div className="skeleton" style={{ width: '56%' }} />
            </motion.div>
          )}

          {!answerLoading && answerError && (
            <motion.div
              key="error"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="alert alert-danger"
              style={{ flexDirection: 'column', gap: 10 }}
            >
              <div className="flex-row" style={{ gap: 8 }}>
                <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                <span>{answerError}</span>
              </div>
              {selectedId && (
                <div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '6px 12px', fontSize: 12 }}
                    onClick={() => runQuestion(selectedId)}
                  >
                    <RefreshCw size={12} /> Try Again
                  </button>
                </div>
              )}
            </motion.div>
          )}

          {!answerLoading && !answerError && !result && !questionsError && (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="demo-empty-state"
            >
              <Sparkles size={20} color="var(--primary)" />
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Try the live verification pipeline</div>
              <p className="text-xs text-muted" style={{ maxWidth: 340, lineHeight: 1.55 }}>
                Pick any sample question above to run hybrid retrieval against the 6 public FinBase
                policy PDFs and inspect citations, confidence signals, and source passages.
              </p>
            </motion.div>
          )}

          {!answerLoading && !answerError && result && (
            <motion.div
              key={result.question_id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25 }}
            >
              {/* User Question */}
              <div className="text-xs text-muted font-semibold" style={{ textAlign: 'right' }}>
                User Question
              </div>
              <div
                className="mt-1"
                style={{
                  background: 'var(--primary)',
                  color: '#fff',
                  padding: '9px 13px',
                  borderRadius: '12px 12px 3px 12px',
                  fontSize: 12.5,
                  marginLeft: 'auto',
                  maxWidth: '94%',
                  boxShadow: '0 4px 12px rgba(79, 70, 229, 0.22)',
                }}
              >
                {result.query}
              </div>

              {/* AI-Generated Answer + Confidence */}
              <div className="flex-between flex-wrap mt-3" style={{ gap: 6 }}>
                <span className="text-xs text-muted font-semibold">AI-Generated Answer</span>
                <button
                  type="button"
                  className="badge badge-muted mono"
                  style={{ border: 'none', cursor: 'pointer' }}
                  onClick={() => setSignalsOpen((v) => !v)}
                  title="Toggle explainable confidence breakdown"
                >
                  {pct}% Confidence · {result.confidence?.level || 'low'}
                  {signalsOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                </button>
              </div>

              <AnimatePresence>
                {signalsOpen && result.confidence?.signals && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    style={{ overflow: 'hidden' }}
                  >
                    <div
                      className="mt-2"
                      style={{
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border)',
                        borderRadius: 9,
                        padding: '9px 11px',
                        fontSize: 11,
                      }}
                    >
                      <div className="flex-row flex-wrap" style={{ gap: 10 }}>
                        <span className="mono">
                          Relevance: <strong>{result.confidence.signals.top_final_score?.toFixed(2) ?? '0.00'}</strong>
                        </span>
                        <span className="mono">
                          Overlap: <strong>{result.confidence.signals.query_term_overlap?.toFixed(2) ?? '0.00'}</strong>
                        </span>
                        <span className="mono">
                          Agreement: <strong>{result.confidence.signals.retrieval_agreement?.toFixed(2) ?? '0.00'}</strong>
                        </span>
                        <span className="mono">
                          Citation: <strong>{result.confidence.signals.citation_coverage?.toFixed(2) ?? '0.00'}</strong>
                        </span>
                      </div>
                      {result.confidence.explanation && (
                        <div className="text-muted mt-1" style={{ lineHeight: 1.45 }}>
                          {result.confidence.explanation}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div
                className="mt-1"
                style={{
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 13,
                  fontSize: 12.5,
                  lineHeight: 1.6,
                }}
              >
                <RichAnswer
                  text={result.answer}
                  onCitationClick={handleCitationClick}
                  highlightedCitation={highlightedCitation}
                />

                {result.warnings.length > 0 && (
                  <div className="stack-xs mt-2">
                    {result.warnings.map((w, i) => (
                      <div
                        key={i}
                        className={`alert ${
                          w.severity === 'warning'
                            ? 'alert-warning'
                            : w.severity === 'danger'
                              ? 'alert-danger'
                              : 'alert-info'
                        }`}
                        style={{ fontSize: 11.5, padding: '7px 10px' }}
                      >
                        <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span>
                          <strong>{w.type.replace(/_/g, ' ')}:</strong> {w.message}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Bar for Evidence Inspector */}
              <div className="flex-between flex-wrap mt-2" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '6px 11px', fontSize: 12 }}
                  onClick={() => setEvidenceOpen((v) => !v)}
                >
                  <BookOpen size={13} />
                  {evidenceOpen ? 'Hide' : 'Inspect'} Evidence ({result.sources.length} source
                  {result.sources.length === 1 ? '' : 's'})
                  {evidenceOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
                <span className="text-xs text-muted mono">
                  {result.retrieval_mode} · {result.telemetry.total_latency_ms} ms
                </span>
              </div>

              {/* Expandable Evidence Cards */}
              <AnimatePresence>
                {evidenceOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    style={{ overflow: 'hidden' }}
                  >
                    <div className="demo-evidence-list mt-2">
                      {result.sources.length === 0 ? (
                        <div className="text-xs text-muted" style={{ padding: '8px 0' }}>
                          No supporting document passages passed the verification threshold.
                        </div>
                      ) : (
                        result.sources.map((src, idx) => {
                          const citeNum = idx + 1;
                          const isHighlighted = highlightedCitation === citeNum;
                          return (
                            <div
                              key={`${src.filename}-${src.page}-${citeNum}`}
                              className={`evidence-card ${isHighlighted ? 'active-highlight' : ''}`}
                              style={{ marginTop: idx === 0 ? 0 : 8 }}
                            >
                              <div className="flex-between flex-wrap" style={{ gap: 6 }}>
                                <div className="flex-row" style={{ gap: 6 }}>
                                  <span className="cite-pill" style={{ marginLeft: 0 }}>
                                    {citeNum}
                                  </span>
                                  <FileText size={13} color="var(--primary)" />
                                  <span className="mono font-bold" style={{ fontSize: 11.5 }}>
                                    {src.filename}
                                  </span>
                                </div>
                                <span className="badge badge-primary mono">
                                  p.{src.page} · {src.score.toFixed(2)}
                                </span>
                              </div>
                              <div className="text-xs font-semibold mt-1" style={{ color: 'var(--text-secondary)' }}>
                                {src.section || src.title}
                              </div>
                              <p
                                className="text-xs text-muted mt-1"
                                style={{ lineHeight: 1.5, margin: '4px 0 0' }}
                              >
                                {src.snippet}
                              </p>
                              <div className="flex-row flex-wrap mt-2" style={{ gap: 6 }}>
                                {src.retrieval_sources.map((rs) => (
                                  <span key={rs} className="badge badge-muted mono" style={{ fontSize: 10 }}>
                                    {rs}
                                  </span>
                                ))}
                                {src.doc_code && (
                                  <span className="text-xs text-muted mono">{src.doc_code}</span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Footer Telemetry */}
              <div
                className="flex-between flex-wrap mt-3"
                style={{
                  borderTop: '1px solid var(--border)',
                  paddingTop: 9,
                  fontSize: 11,
                  color: 'var(--text-muted)',
                }}
              >
                <span className="mono">
                  Source: {result.sources[0]?.filename || 'No matching document'}
                </span>
                <span className="mono">
                  {result.telemetry.provider} · {result.telemetry.model}
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </TiltCard>
  );
};
