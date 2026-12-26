import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, Play, ThumbsDown, ThumbsUp } from 'lucide-react';

export const EvaluationPage: React.FC = () => {
  const [runs, setRuns] = useState<any[]>([]);
  const [detail, setDetail] = useState<any>(null);
  const [feedback, setFeedback] = useState<any>(null);
  const [datasetCount, setDatasetCount] = useState<number>(32);
  const [mode, setMode] = useState<'hybrid_rerank' | 'hybrid' | 'dense_baseline'>('hybrid_rerank');
  const [useLiveLlm, setUseLiveLlm] = useState(false);
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!running) {
      setElapsedSec(0);
      return;
    }
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  const loadRuns = () => {
    apiRequest('/api/v1/evaluation/runs')
      .then((list) => {
        setRuns(list);
        if (list.length > 0 && !detail) {
          apiRequest(`/api/v1/evaluation/runs/${list[0].id}`).then(setDetail);
        }
      })
      .catch((e: any) => setErr(e?.message || 'Failed to load evaluation runs.'));
    apiRequest('/api/v1/evaluation/dataset')
      .then((d: any) => {
        if (Array.isArray(d?.questions)) setDatasetCount(d.questions.length);
      })
      .catch(() => {});
    apiRequest('/api/v1/chat/feedback/summary').then(setFeedback).catch(() => {});
  };
  useEffect(loadRuns, []);

  const triggerRun = async () => {
    setErr('');
    setRunning(true);
    try {
      const res = await apiRequest('/api/v1/evaluation/run', {
        method: 'POST',
        body: JSON.stringify({ retrieval_mode: mode, top_k: 5, use_live_llm: useLiveLlm }),
      });
      setDetail(res);
      loadRuns();
    } catch (e: any) {
      setErr(e?.message || 'Benchmark failed. Please check backend status or try Fast Extractive mode.');
    } finally {
      setRunning(false);
    }
  };

  const chartData = runs.slice(0, 6).reverse().map((r) => ({
    name: r.config_name,
    'Recall@K': Math.round((r.metrics.recall_at_k || 0) * 100),
    'Precision@K': Math.round((r.metrics.precision_at_k || 0) * 100),
    'MRR': Math.round((r.metrics.mrr || 0) * 100),
    'Correctness': Math.round((r.metrics.answer_correctness || 0) * 100),
    'Abstention': Math.round((r.metrics.abstention_accuracy || 0) * 100),
  }));

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="flex-between flex-wrap" style={{ gap: 12 }}>
          <div>
            <div className="card-title"><Activity size={17} color="var(--primary)" /> RAG Evaluation Lab</div>
            <div className="card-desc">
              Real measured benchmarks over the {datasetCount}-question verified FinBase dataset (single-doc, exact codes, exclusions, conflicts, multi-doc & unanswerables)
            </div>
          </div>
          <div className="flex-row flex-wrap" style={{ gap: 8 }}>
            <select className="select" style={{ width: 'auto' }} value={mode} onChange={(e) => setMode(e.target.value as any)}>
              <option value="dense_baseline">dense_baseline</option>
              <option value="hybrid">hybrid (Dense + BM25)</option>
              <option value="hybrid_rerank">hybrid_rerank</option>
            </select>
            <select
              className="select"
              style={{ width: 'auto' }}
              value={useLiveLlm ? 'live' : 'fast'}
              onChange={(e) => setUseLiveLlm(e.target.value === 'live')}
              title="Fast Extractive runs in ~2s without hitting Gemini rate limits"
            >
              <option value="fast">Fast Extractive (~2s · no quota)</option>
              <option value="live">Live Gemini (~90s · uses quota)</option>
            </select>
            <button className="btn btn-primary" onClick={triggerRun} disabled={running}>
              <Play size={14} /> {running ? `Running ${datasetCount} Queries (${elapsedSec}s)...` : 'Run Benchmark'}
            </button>
          </div>
        </div>
        {err && <div className="alert alert-danger mt-2">{err}</div>}
        {running && useLiveLlm && (
          <div className="alert alert-warning mt-2">
            Running all {datasetCount} queries against Live Gemini may hit free-tier HTTP 429 rate limits. Switch to <strong>Fast Extractive</strong> for instant, deterministic benchmarks.
          </div>
        )}
      </div>

      {feedback && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">Live User Answer Feedback</div>
            <span className="badge badge-primary mono">{feedback.helpful_rate_pct}% Helpful</span>
          </div>
          <div className="grid-3">
            <div className="evidence-card" style={{ marginTop: 0 }}>
              <div className="text-xs text-muted">Total Ratings</div>
              <div className="font-bold" style={{ fontSize: 22 }}>{feedback.total}</div>
            </div>
            <div className="evidence-card" style={{ marginTop: 0 }}>
              <div className="flex-row text-xs text-muted" style={{ gap: 5 }}><ThumbsUp size={13} color="var(--success)" /> Helpful</div>
              <div className="font-bold" style={{ fontSize: 22, color: 'var(--success-ink)' }}>{feedback.up}</div>
            </div>
            <div className="evidence-card" style={{ marginTop: 0 }}>
              <div className="flex-row text-xs text-muted" style={{ gap: 5 }}><ThumbsDown size={13} color="var(--danger)" /> Needs Work</div>
              <div className="font-bold" style={{ fontSize: 22, color: 'var(--danger-ink)' }}>{feedback.down}</div>
            </div>
          </div>
        </div>
      )}

      {chartData.length > 0 && (
        <div className="card">
          <div className="card-header"><div className="card-title">Retrieval & Answer Quality Comparison (%)</div></div>
          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="name" stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="var(--text-muted)" fontSize={12} domain={[0, 100]} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Recall@K" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="MRR" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Correctness" fill="#d97706" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Abstention" fill="#0284c7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header"><div className="card-title">Recorded Evaluation Runs (Click to Inspect)</div></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Config</th><th>Recall@K</th><th>Precision@K</th><th>MRR</th><th>Correctness</th><th>Grounded</th><th>Abstention</th><th>Avg Latency</th></tr></thead>
            <tbody>
              {runs.map((r) => (
                <tr
                  key={r.id}
                  style={{ cursor: 'pointer', background: detail?.id === r.id ? 'var(--primary-soft)' : undefined }}
                  onClick={() => apiRequest(`/api/v1/evaluation/runs/${r.id}`).then(setDetail)}
                >
                  <td className="font-bold mono text-sm">{r.config_name}</td>
                  <td className="mono">{(r.metrics.recall_at_k * 100).toFixed(1)}%</td>
                  <td className="mono">{(r.metrics.precision_at_k * 100).toFixed(1)}%</td>
                  <td className="mono font-semibold">{r.metrics.mrr.toFixed(3)}</td>
                  <td className="mono font-semibold">{(r.metrics.answer_correctness * 100).toFixed(1)}%</td>
                  <td className="mono">{(r.metrics.groundedness_rate * 100).toFixed(1)}%</td>
                  <td className="mono">{(r.metrics.abstention_accuracy * 100).toFixed(1)}%</td>
                  <td className="mono">{r.metrics.avg_latency_ms} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {detail?.per_question && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">Per-Question Breakdown — <span className="mono">{detail.config_name}</span></div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>ID</th><th>Category</th><th>Question</th><th>Retrieved Sources</th><th>Score</th><th>Latency</th></tr></thead>
              <tbody>
                {detail.per_question.map((q: any) => (
                  <tr key={q.id}>
                    <td className="mono font-semibold text-xs">{q.id}</td>
                    <td><span className="badge badge-muted">{q.category}</span></td>
                    <td className="text-sm">{q.question}</td>
                    <td className="mono text-xs">{(q.retrieved_sources || []).join(', ') || '—'}</td>
                    <td>
                      {q.answerable ? (
                        <span className={`badge ${q.recall >= 1 && q.correctness >= 0.66 ? 'badge-success' : 'badge-warning'}`}>
                          R:{(q.recall * 100).toFixed(0)}% · C:{(q.correctness * 100).toFixed(0)}%
                        </span>
                      ) : (
                        <span className={`badge ${q.abstained_correctly ? 'badge-success' : 'badge-danger'}`}>
                          {q.abstained_correctly ? 'Abstained OK' : 'Hallucinated'}
                        </span>
                      )}
                    </td>
                    <td className="mono text-xs">{q.latency_ms} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
