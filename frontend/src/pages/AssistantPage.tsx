import React, { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api';
import { RAGResponse, SourceCitation } from '../types';
import { RichAnswer } from '../components/RichAnswer';
import { PromptLibrary } from '../components/PromptLibrary';
import { PdfViewerModal } from '../components/PdfViewerModal';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  Check,
  Copy,
  Download,
  FileText,
  MessageSquarePlus,
  Mic,
  MicOff,
  Printer,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';

interface GuidedCategory {
  label: string;
  questions: string[];
}

const GREETING_RE = /^(hi|hii+|hey+|hello+|yo|hola|namaste|good\s+(morning|afternoon|evening)|help|menu|start|options)[\s!.,?]*$/i;

const GUIDED_CATEGORIES: GuidedCategory[] = [
  {
    label: 'Fixed Deposits & Wealth',
    questions: [
      'What is the interest rate for senior citizens on a 1-year Fixed Deposit?',
      'What is the penalty for premature Fixed Deposit withdrawal?',
      'Does FinBase offer cryptocurrency trading or Bitcoin wallets?',
    ],
  },
  {
    label: 'Personal Loans',
    questions: [
      'What is the foreclosure charge if I close my personal loan before 24 months?',
      'What is the foreclosure charge after completing 24 months?',
      'Is foreclosure permitted within the first 6 months?',
    ],
  },
  {
    label: 'UPI & Payments',
    questions: [
      'What is the UPI transfer limit during the first 24 hours after resetting my PIN?',
      'What does UPI response code U69 mean?',
      'What compensation applies if a failed UPI reversal exceeds T+2 days?',
    ],
  },
  {
    label: 'Credit Cards & Savings',
    questions: [
      'How can I temporarily freeze my credit card?',
      'What is the contactless tap-to-pay daily limit?',
    ],
  },
  {
    label: 'KYC & Security',
    questions: [
      'What documents are required for Video KYC?',
      'What is the zero-liability window for reporting unauthorized card fraud?',
    ],
  },
];

interface Turn {
  role: 'user' | 'assistant';
  text: string;
  messageId?: string;
  payload?: RAGResponse;
  guidedMenu?: boolean;
  selectedCategory?: string;
}

interface ConvSummary {
  id: string;
  title: string;
  message_count: number;
  updated_at: string;
}

const SUGGESTIONS = [
  'What is the foreclosure charge if I close my personal loan before 24 months?',
  'What is the interest rate for senior citizens on a 1-year Fixed Deposit?',
  'What is the UPI transfer limit during the first 24 hours after resetting my PIN?',
  'Does FinBase offer cryptocurrency trading or Bitcoin wallets?',
  'What does UPI response code U69 mean?',
  'What is FinBase interest rate for home loans?',
];

export const AssistantPage: React.FC<{ initialQuery?: string; onClearInitial?: () => void }> = ({
  initialQuery,
  onClearInitial,
}) => {
  const [conversations, setConversations] = useState<ConvSummary[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'hybrid_rerank' | 'hybrid' | 'dense_baseline'>('hybrid_rerank');
  const [convId, setConvId] = useState<string | null>(null);
  const [activeSources, setActiveSources] = useState<SourceCitation[]>([]);
  const [activePayload, setActivePayload] = useState<RAGResponse | null>(null);
  const [highlightedCite, setHighlightedCite] = useState<number | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [promptLibOpen, setPromptLibOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [ratings, setRatings] = useState<Record<string, 'up' | 'down'>>({});
  const [pdfView, setPdfView] = useState<{ id: string; filename: string; page: number; snippet?: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  const loadConversations = () => {
    apiRequest<ConvSummary[]>('/api/v1/chat/conversations')
      .then(setConversations)
      .catch(() => {});
  };

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, loading]);

  useEffect(() => {
    if (initialQuery) {
      sendQuery(initialQuery);
      onClearInitial?.();
    }
  }, [initialQuery]);

  const openConversation = async (id: string) => {
    const res = await apiRequest<any>(`/api/v1/chat/conversations/${id}`);
    setConvId(id);
    const mapped: Turn[] = res.messages.map((m: any) => ({
      role: m.role,
      text: m.content,
      messageId: m.id,
      payload: m.role === 'assistant' && m.response_payload?.answer ? m.response_payload : undefined,
    }));
    setTurns(mapped);
    const lastAi = [...mapped].reverse().find((t) => t.payload);
    setActivePayload(lastAi?.payload || null);
    setActiveSources(lastAi?.payload?.sources || []);
    setHighlightedCite(null);
  };

  const deleteConv = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await apiRequest(`/api/v1/chat/conversations/${id}`, { method: 'DELETE' });
    if (convId === id) resetChat();
    loadConversations();
  };

  const sendQuery = async (q?: string) => {
    const text = (q ?? input).trim();
    if (!text || loading) return;
    setInput('');
    setHighlightedCite(null);

    // Guided interactive menu when user sends a casual greeting
    if (GREETING_RE.test(text)) {
      setTurns((prev) => [
        ...prev,
        { role: 'user', text },
        {
          role: 'assistant',
          text: 'Hi! 👋 I am your ContextOS FinBase Assistant. Choose a category below and I will show you common questions to get a verified, citation-backed answer:',
          guidedMenu: true,
        },
      ]);
      return;
    }

    setLoading(true);
    setTurns((prev) => [...prev, { role: 'user', text }]);
    try {
      const res = await apiRequest<RAGResponse>('/api/v1/chat/ask', {
        method: 'POST',
        body: JSON.stringify({
          query: text,
          conversation_id: convId,
          retrieval_mode: mode,
          top_k: 6,
        }),
      });
      setConvId(res.conversation_id);
      setActiveSources(res.sources || []);
      setActivePayload(res);
      setTurns((prev) => [
        ...prev,
        { role: 'assistant', text: res.answer, messageId: res.message_id, payload: res },
      ]);
      loadConversations();
    } catch (e: any) {
      setTurns((prev) => [...prev, { role: 'assistant', text: `Error: ${e.message}` }]);
    } finally {
      setLoading(false);
    }
  };

  const resetChat = () => {
    setTurns([]);
    setConvId(null);
    setActiveSources([]);
    setActivePayload(null);
    setHighlightedCite(null);
  };

  const copyAnswer = (text: string, idx: number) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  const exportMarkdown = () => {
    if (turns.length === 0) return;
    const lines = ['# ContextOS Verified Support Transcript', ''];
    for (const t of turns) {
      if (t.role === 'user') {
        lines.push(`## Question\n${t.text}\n`);
      } else {
        lines.push(`## ContextOS Answer\n${t.text}\n`);
        if (t.payload?.confidence) {
          lines.push(
            `**Confidence:** ${(t.payload.confidence.score * 100).toFixed(0)}% (${t.payload.confidence.level}) · **Provider:** ${String(t.payload.telemetry?.provider || 'extractive')}\n`,
          );
        }
        if (t.payload?.sources?.length) {
          lines.push('**Sources:**');
          t.payload.sources.forEach((s, i) => {
            lines.push(`${i + 1}. \`${s.filename}\` — ${s.section} (p.${s.page})`);
          });
          lines.push('');
        }
      }
      lines.push('---\n');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `contextos-chat-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPrintablePdf = () => {
    window.print();
  };

  const toggleVoiceInput = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      alert('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const speakAnswer = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/\*\*/g, '').replace(/\[\d+\]/g, '');
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(clean));
  };

  const sendFeedback = async (messageId: string | undefined, rating: 'up' | 'down') => {
    if (!messageId) return;
    setRatings((prev) => ({ ...prev, [messageId]: rating }));
    try {
      await apiRequest(`/api/v1/chat/messages/${messageId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ rating }),
      });
    } catch {
      // keep non-blocking
    }
  };

  const focusCitation = (num: number, payload: RAGResponse) => {
    setActivePayload(payload);
    setActiveSources(payload.sources || []);
    setHighlightedCite(num);
    setDrawerOpen(true);
    setTimeout(() => {
      document.getElementById(`drawer-src-card-${num}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById(`src-card-${num}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  };

  return (
    <div className="assistant-workspace">
      {/* Left Conversation History Rail */}
      <aside className="conv-rail">
        <button className="btn btn-primary btn-sm" style={{ width: '100%' }} onClick={resetChat}>
          <MessageSquarePlus size={14} /> New Conversation
        </button>
        <div className="nav-group-label" style={{ padding: '10px 4px 2px', color: 'var(--text-muted)' }}>
          Recent Threads ({conversations.length})
        </div>
        <div className="conv-list">
          {conversations.length === 0 && (
            <div className="text-xs text-muted" style={{ padding: '8px 6px' }}>
              Your conversations will appear here automatically.
            </div>
          )}
          {conversations.map((c) => (
            <div
              key={c.id}
              className={`conv-item ${convId === c.id ? 'active' : ''}`}
              onClick={() => openConversation(c.id)}
            >
              <span className="conv-item-title" title={c.title}>{c.title}</span>
              <button
                className="btn btn-ghost btn-icon"
                style={{ padding: 3 }}
                onClick={(e) => deleteConv(e, c.id)}
                title="Delete thread"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* Center Chat Area */}
      <section className="chat-panel">
        <div className="chat-panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="flex-row" style={{ gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
            <span className="badge badge-primary" style={{ whiteSpace: 'nowrap' }}>
              <Sparkles size={11} /> Grounded RAG
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ whiteSpace: 'nowrap', padding: '4px 8px' }}
              onClick={() => setPromptLibOpen(true)}
            >
              <BookMarked size={12} /> Prompts
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ whiteSpace: 'nowrap', padding: '4px 7px' }}
              onClick={exportMarkdown}
              disabled={turns.length === 0}
              title="Download Markdown transcript"
              aria-label="Download Markdown transcript"
            >
              <Download size={12} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ whiteSpace: 'nowrap', padding: '4px 7px' }}
              onClick={exportPrintablePdf}
              disabled={turns.length === 0}
              title="Print / Save as PDF"
              aria-label="Print or save transcript as PDF"
            >
              <Printer size={12} />
            </button>
          </div>
          <select
            className="select"
            style={{ width: 'auto', minWidth: 132, maxWidth: '100%', padding: '5px 8px', fontSize: 12, flexShrink: 0 }}
            value={mode}
            onChange={(e) => setMode(e.target.value as any)}
          >
            <option value="hybrid_rerank">Hybrid + Rerank</option>
            <option value="hybrid">Hybrid (Dense + BM25)</option>
            <option value="dense_baseline">Dense Baseline</option>
          </select>
        </div>

        <div className="chat-scroll" ref={scrollRef}>
          {turns.length === 0 && (
            <div style={{ margin: 'auto', maxWidth: 600, textAlign: 'center', padding: '20px 10px' }}>
              <div
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: 14,
                  background: 'var(--primary-soft)',
                  color: 'var(--primary-ink)',
                  display: 'grid',
                  placeItems: 'center',
                  margin: '0 auto 14px',
                }}
              >
                <Sparkles size={22} />
              </div>
              <h3 style={{ fontSize: 19, fontWeight: 700, letterSpacing: '-0.02em' }}>
                FinBase Customer Support Assistant
              </h3>
              <p className="text-muted text-sm mt-2">
                Every answer is strictly grounded in your uploaded policy documents with clickable numbered citations,
                transparent confidence signals, and automatic refusal when evidence is missing.
              </p>
              <div className="grid-2 mt-4" style={{ gap: 8 }}>
                {SUGGESTIONS.map((q) => (
                  <button key={q} className="chip" onClick={() => sendQuery(q)}>
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((t, idx) =>
            t.role === 'user' ? (
              <div key={idx} className="msg-user-wrap">
                <div className="msg-user-bubble">{t.text}</div>
              </div>
            ) : (
              <div key={idx} className="msg-ai-card">
                <div className="msg-ai-header">
                  <div className="flex-row" style={{ gap: 6 }}>
                    <span className="font-bold text-sm">ContextOS</span>
                    {t.payload?.insufficient_evidence ? (
                      <span className="badge badge-danger"><ShieldAlert size={11} /> Insufficient Evidence</span>
                    ) : t.payload ? (
                      <span
                        className={`badge ${
                          t.payload.confidence.level === 'high'
                            ? 'badge-success'
                            : t.payload.confidence.level === 'medium'
                              ? 'badge-warning'
                              : 'badge-danger'
                        }`}
                      >
                        <ShieldCheck size={11} /> {(t.payload.confidence.score * 100).toFixed(0)}% Confidence
                      </span>
                    ) : null}
                  </div>
                  {t.payload && (
                    <span className="text-xs text-muted mono">
                      {String(t.payload.telemetry?.total_latency_ms || 0)} ms · {t.payload.retrieval_mode}
                    </span>
                  )}
                </div>

                {t.payload ? (
                  <RichAnswer
                    text={t.text}
                    highlightedCitation={activePayload === t.payload ? highlightedCite : null}
                    onCitationClick={(n) => focusCitation(n, t.payload!)}
                  />
                ) : (
                  <div className="msg-ai-body">{t.text}</div>
                )}

                {t.guidedMenu && (
                  <div className="mt-3 stack-sm">
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      {GUIDED_CATEGORIES.map((cat) => {
                        const active = t.selectedCategory === cat.label;
                        return (
                          <button
                            key={cat.label}
                            type="button"
                            className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() =>
                              setTurns((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, selectedCategory: cat.label } : item,
                                ),
                              )
                            }
                          >
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>
                    {t.selectedCategory && (
                      <div className="stack-xs mt-1">
                        <div className="text-xs text-muted font-semibold">
                          Select a question from {t.selectedCategory}:
                        </div>
                        {GUIDED_CATEGORIES.find((c) => c.label === t.selectedCategory)?.questions.map((subQ) => (
                          <button
                            key={subQ}
                            type="button"
                            className="chip"
                            onClick={() => sendQuery(subQ)}
                          >
                            {subQ}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {t.payload?.warnings?.map((w, wi) => (
                  <div
                    key={wi}
                    className={`alert ${w.severity === 'warning' ? 'alert-warning' : 'alert-info'} mt-2`}
                  >
                    <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>{w.type.replace(/_/g, ' ')}:</strong> {w.message}
                    </div>
                  </div>
                ))}

                {t.payload && (
                  <div className="msg-ai-footer">
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setActivePayload(t.payload!);
                          setActiveSources(t.payload!.sources || []);
                          setHighlightedCite(null);
                          setDrawerOpen(true);
                        }}
                      >
                        <BookOpen size={12} /> {t.payload.sources?.length || 0} Sources
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => copyAnswer(t.text, idx)}>
                        {copiedIdx === idx ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => speakAnswer(t.text)} title="Read answer aloud" aria-label="Read answer aloud">
                        <Volume2 size={12} />
                      </button>
                      {t.messageId && (
                        <>
                          <button
                            className={`btn btn-ghost btn-sm ${ratings[t.messageId] === 'up' ? 'badge-success' : ''}`}
                            onClick={() => sendFeedback(t.messageId, 'up')}
                            title="Helpful answer"
                            aria-label="Mark answer helpful"
                          >
                            <ThumbsUp size={12} />
                          </button>
                          <button
                            className={`btn btn-ghost btn-sm ${ratings[t.messageId] === 'down' ? 'badge-danger' : ''}`}
                            onClick={() => sendFeedback(t.messageId, 'down')}
                            title="Needs improvement"
                            aria-label="Mark answer needs improvement"
                          >
                            <ThumbsDown size={12} />
                          </button>
                        </>
                      )}
                    </div>
                    <span className="text-xs text-muted">
                      Provider: <strong className="mono">{String(t.payload.telemetry?.provider || 'extractive')}</strong>
                    </span>
                  </div>
                )}
              </div>
            ),
          )}

          {loading && (
            <div className="msg-ai-card">
              <div className="flex-row">
                <div className="typing-dots"><span /><span /><span /></div>
                <span className="text-sm text-muted">Searching FinBase corpus, reranking, and verifying citations...</span>
              </div>
            </div>
          )}
        </div>

        <form className="chat-composer" onSubmit={(e) => { e.preventDefault(); sendQuery(); }}>
          <button
            type="button"
            className={`btn ${listening ? 'btn-primary' : 'btn-secondary'} btn-icon`}
            onClick={toggleVoiceInput}
            title={listening ? 'Stop voice input' : 'Speak your question'}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}
          >
            {listening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
          <input
            className="input"
            placeholder="Ask a financial question or follow-up (e.g., 'What about after 24 months?')"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
          />
          <button className="btn btn-primary" type="submit" disabled={loading || !input.trim()}>
            <Send size={15} /> Ask
          </button>
        </form>
      </section>

      {/* Right Evidence & Confidence Inspector */}
      <aside className="evidence-rail">
        <div className="flex-between mb-2">
          <h3 style={{ fontSize: 14, fontWeight: 700 }}>Evidence Inspector</h3>
          {activeSources.length > 0 && <span className="badge badge-muted">{activeSources.length} passages</span>}
        </div>

        {activePayload ? (
          <div className="evidence-card" style={{ marginTop: 6, background: 'var(--bg-subtle)' }}>
            <div className="flex-between">
              <span className="text-xs font-semibold text-secondary">Confidence Score</span>
              <span className="mono font-bold text-sm">{(activePayload.confidence.score * 100).toFixed(0)}%</span>
            </div>
            <div className="progress-track mt-1">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.min(100, activePayload.confidence.score * 100)}%`,
                  background:
                    activePayload.confidence.level === 'high'
                      ? 'var(--success)'
                      : activePayload.confidence.level === 'medium'
                        ? 'var(--warning)'
                        : 'var(--danger)',
                }}
              />
            </div>
            <div className="stack-xs mt-2">
              {Object.entries(activePayload.confidence.signals || {}).map(([k, v]) => (
                <div key={k} className="flex-between text-xs">
                  <span className="text-muted">{k.replace(/_/g, ' ')}</span>
                  <span className="mono font-semibold">{Number(v).toFixed(2)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="stack-sm mt-2">
            <div className="evidence-card" style={{ marginTop: 0, textAlign: 'center', padding: '22px 14px', background: 'var(--bg-subtle)' }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  background: 'var(--primary-soft)',
                  color: 'var(--primary-ink)',
                  display: 'grid',
                  placeItems: 'center',
                  margin: '0 auto 10px',
                }}
              >
                <BookOpen size={17} />
              </div>
              <div className="font-bold text-sm">No Sources Yet</div>
              <p className="text-muted text-xs mt-1" style={{ lineHeight: 1.5 }}>
                Ask any question or click a citation pill <span className="cite-pill">1</span> to inspect verified passages and open the exact PDF page.
              </p>
            </div>
            <div className="evidence-card" style={{ marginTop: 0 }}>
              <div className="text-xs font-bold text-secondary mb-2">Verification Signals</div>
              <div className="stack-xs text-xs text-muted">
                <div className="flex-row" style={{ gap: 6 }}><ShieldCheck size={13} color="var(--success)" /> Hybrid Dense + BM25 + RRF</div>
                <div className="flex-row" style={{ gap: 6 }}><AlertTriangle size={13} color="var(--warning)" /> Cross-reference conflict alerts</div>
                <div className="flex-row" style={{ gap: 6 }}><FileText size={13} color="var(--primary)" /> Direct PDF page preview</div>
              </div>
            </div>
          </div>
        )}

        {activeSources.map((src, i) => {
          const num = i + 1;
          return (
            <div
              key={src.chunk_id || i}
              id={`src-card-${num}`}
              className={`evidence-card ${highlightedCite === num ? 'active-highlight' : ''}`}
            >
              <div className="flex-between">
                <div className="flex-row" style={{ gap: 6 }}>
                  <span className="cite-pill">{num}</span>
                  <span className="badge badge-primary">{src.filename}</span>
                </div>
                <span className="text-xs text-muted mono">p.{src.page}</span>
              </div>
              <div className="font-semibold text-sm mt-2" style={{ fontSize: 12.5 }}>{src.section}</div>
              <p className="text-secondary mt-1" style={{ fontSize: 12, lineHeight: 1.55 }}>{src.snippet}</p>
              <div className="flex-row flex-wrap mt-2" style={{ gap: 5 }}>
                <span className="badge badge-muted">score {src.score.toFixed(2)}</span>
                <span className="badge badge-muted">dense {src.dense_score.toFixed(2)}</span>
                {src.bm25_score > 0 && <span className="badge badge-muted">bm25 {src.bm25_score.toFixed(1)}</span>}
                {src.chunk_type && <span className="badge badge-info">{src.chunk_type}</span>}
                {src.document_id && src.filename.toLowerCase().endsWith('.pdf') && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '2px 7px', fontSize: 11 }}
                    onClick={() =>
                      setPdfView({ id: src.document_id, filename: src.filename, page: src.page, snippet: src.snippet })
                    }
                  >
                    <FileText size={11} /> PDF p.{src.page}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </aside>

      {/* Slide-over Evidence & Sources Drawer (works on every screen size) */}
      {drawerOpen && activePayload && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 800 }}>Verified Sources & Evidence</h3>
                <p className="text-xs text-muted mt-1">
                  {activeSources.length} supporting passage{activeSources.length === 1 ? '' : 's'} · Confidence {(activePayload.confidence.score * 100).toFixed(0)}% ({activePayload.confidence.level})
                </p>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setDrawerOpen(false)} title="Close">
                <X size={18} />
              </button>
            </div>
            <div className="drawer-body stack-sm">
              <div className="evidence-card" style={{ marginTop: 0, background: 'var(--bg-subtle)' }}>
                <div className="flex-between">
                  <span className="text-xs font-bold text-secondary">Confidence Breakdown</span>
                  <span className="mono font-bold text-sm">{(activePayload.confidence.score * 100).toFixed(0)}%</span>
                </div>
                <div className="progress-track mt-1">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.min(100, activePayload.confidence.score * 100)}%`,
                      background:
                        activePayload.confidence.level === 'high'
                          ? 'var(--success)'
                          : activePayload.confidence.level === 'medium'
                            ? 'var(--warning)'
                            : 'var(--danger)',
                    }}
                  />
                </div>
                <div className="stack-xs mt-2">
                  {Object.entries(activePayload.confidence.signals || {}).map(([k, v]) => (
                    <div key={k} className="flex-between text-xs">
                      <span className="text-muted">{k.replace(/_/g, ' ')}</span>
                      <span className="mono font-semibold">{Number(v).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {activeSources.length === 0 ? (
                <div className="alert alert-warning">No supporting passages were found for this response.</div>
              ) : (
                activeSources.map((src, i) => {
                  const num = i + 1;
                  return (
                    <div
                      key={src.chunk_id || i}
                      id={`drawer-src-card-${num}`}
                      className={`evidence-card ${highlightedCite === num ? 'active-highlight' : ''}`}
                      style={{ marginTop: 0, padding: 14 }}
                    >
                      <div className="flex-between">
                        <div className="flex-row" style={{ gap: 6 }}>
                          <span className="cite-pill">{num}</span>
                          <span className="badge badge-primary">{src.filename}</span>
                          {src.doc_code && <span className="badge badge-muted mono">{src.doc_code}</span>}
                        </div>
                        <span className="text-xs text-muted mono">Page {src.page}</span>
                      </div>
                      <div className="font-bold text-sm mt-2">{src.section}</div>
                      <p className="text-secondary mt-2" style={{ fontSize: 13, lineHeight: 1.6 }}>{src.snippet}</p>
                      <div className="flex-row flex-wrap mt-2" style={{ gap: 6 }}>
                        <span className="badge badge-muted">score {src.score.toFixed(2)}</span>
                        <span className="badge badge-muted">dense {src.dense_score.toFixed(2)}</span>
                        {src.bm25_score > 0 && <span className="badge badge-muted">bm25 {src.bm25_score.toFixed(1)}</span>}
                        <span className="badge badge-info">{src.chunk_type}</span>
                        {src.document_id && src.filename.toLowerCase().endsWith('.pdf') && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ padding: '3px 8px', fontSize: 11.5 }}
                            onClick={() =>
                              setPdfView({ id: src.document_id, filename: src.filename, page: src.page, snippet: src.snippet })
                            }
                          >
                            <FileText size={12} /> Open PDF p.{src.page}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      <PromptLibrary
        open={promptLibOpen}
        onClose={() => setPromptLibOpen(false)}
        onUsePrompt={(p) => setInput(p)}
      />

      {pdfView && (
        <PdfViewerModal
          documentId={pdfView.id}
          filename={pdfView.filename}
          page={pdfView.page}
          snippet={pdfView.snippet}
          onClose={() => setPdfView(null)}
        />
      )}
    </div>
  );
};
