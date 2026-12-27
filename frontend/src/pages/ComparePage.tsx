import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../api';
import { DocumentItem } from '../types';
import { Activity, ArrowDown, ArrowUp, GitCompare, Pause, Play, TrendingUp } from 'lucide-react';

const METRIC_LABELS = [
  'Pages',
  'Unique Chunks',
  'Collapsed Clones',
  'Total Chunks',
  'Key Facts',
  'Sections',
  'Total Concepts',
];

const formatPct = (value: number, total: number) =>
  total > 0 ? ((value / total) * 100).toFixed(1) : '0.0';

export const ComparePage: React.FC = () => {
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [docA, setDocA] = useState('');
  const [docB, setDocB] = useState('');
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [err, setErr] = useState('');
  const [liveRunning, setLiveRunning] = useState(true);
  const [tick, setTick] = useState(0);

  const loadDocs = () => {
    apiRequest<DocumentItem[]>('/api/v1/documents').then((list) => {
      setDocs(list);
      if (list.length >= 2) {
        setDocA(list[0].id);
        setDocB(list[1].id);
      }
    });
  };

  useEffect(loadDocs, []);

  const loadDemoCorpus = async () => {
    setErr('');
    setLoadingDemo(true);
    try {
      await apiRequest('/api/v1/documents/load-demo-corpus', { method: 'POST' });
      loadDocs();
    } catch (e: any) {
      setErr(e.message || 'Failed to load demo PDFs.');
    } finally {
      setLoadingDemo(false);
    }
  };

  // Continuous live ticker driving the flowing comparison graph & rotating donut highlights
  useEffect(() => {
    if (!result || !liveRunning) return;
    const id = setInterval(() => setTick((t) => t + 1), 1600);
    return () => clearInterval(id);
  }, [result, liveRunning]);

  const runCompare = async () => {
    setErr('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/v1/intelligence/compare', {
        method: 'POST',
        body: JSON.stringify({ doc_a_id: docA, doc_b_id: docB }),
      });
      setResult(res);
      setTick(0);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  };

  const metricRows = useMemo(() => {
    if (!result) return [];
    const a = result.document_a;
    const b = result.document_b;
    const conceptsA = (result.shared_concepts?.length || 0) + (result.unique_to_a?.length || 0);
    const conceptsB = (result.shared_concepts?.length || 0) + (result.unique_to_b?.length || 0);
    return [
      { metric: METRIC_LABELS[0], a: a.page_count || 0, b: b.page_count || 0 },
      { metric: METRIC_LABELS[1], a: a.unique_chunk_count || 0, b: b.unique_chunk_count || 0 },
      { metric: METRIC_LABELS[2], a: a.duplicate_chunk_count || 0, b: b.duplicate_chunk_count || 0 },
      { metric: METRIC_LABELS[3], a: a.chunk_count || 0, b: b.chunk_count || 0 },
      { metric: METRIC_LABELS[4], a: a.key_facts?.length || 0, b: b.key_facts?.length || 0 },
      { metric: METRIC_LABELS[5], a: a.sections?.length || 0, b: b.sections?.length || 0 },
      { metric: METRIC_LABELS[6], a: conceptsA, b: conceptsB },
    ];
  }, [result]);

  // Continuously flowing circular window over real comparison metrics (creates smooth moving wave)
  const flowingWaveData = useMemo(() => {
    if (!metricRows.length) return [];
    const n = metricRows.length;
    const shifted = Array.from({ length: n }, (_, i) => metricRows[(i + tick) % n]);
    return shifted.map((row) => ({
      metric: row.metric,
      [result.document_a.filename]: row.a,
      [result.document_b.filename]: row.b,
    }));
  }, [metricRows, tick, result]);

  const activeSliceIdx = tick % 2;

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title"><GitCompare size={17} color="var(--primary)" /> Cross-Document Policy Comparison</div>
            <div className="card-desc">Compare two policies side by side with live flowing graphs, pie charts & higher/lower analysis</div>
          </div>
          {result && (
            <button
              type="button"
              className={`btn btn-sm ${liveRunning ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setLiveRunning((v) => !v)}
            >
              {liveRunning ? <><Pause size={12} /> Live · Pause</> : <><Play size={12} /> Resume Live</>}
            </button>
          )}
        </div>
        <div className="grid-3">
          <select className="select" value={docA} onChange={(e) => setDocA(e.target.value)}>
            {docs.map((d) => <option key={d.id} value={d.id}>{d.filename} — {d.doc_code}</option>)}
          </select>
          <select className="select" value={docB} onChange={(e) => setDocB(e.target.value)}>
            {docs.map((d) => <option key={d.id} value={d.id}>{d.filename} — {d.doc_code}</option>)}
          </select>
          <button className="btn btn-primary" onClick={runCompare} disabled={!docA || !docB || loading}>
            {loading ? 'Comparing...' : 'Compare Policies'}
          </button>
        </div>
        {err && <div className="alert alert-danger mt-2">{err}</div>}
        {docs.length < 2 && (
          <div className="alert alert-info mt-3 flex-between flex-wrap" style={{ gap: 10 }}>
            <span>
              Your isolated workspace needs at least <strong>2 indexed documents</strong> to compare policies.
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={loadDemoCorpus}
              disabled={loadingDemo}
            >
              {loadingDemo ? 'Loading 6 PDFs...' : 'Load FinBase Demo PDFs (6)'}
            </button>
          </div>
        )}
      </div>

      {result && (
        <>
          {/* Live Flowing Wave Comparison Graph (Set 1 vs Set 2 moving continuously) */}
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">
                  <Activity size={16} color="var(--primary)" /> Live Flowing Comparison Graph
                  {liveRunning && (
                    <span className="live-blink-badge" style={{ marginLeft: 8 }}>
                      <span className="live-blink-dot" /> LIVE
                    </span>
                  )}
                </div>
                <div className="card-desc">
                  Real policy metrics smoothly cycling left-to-right comparing{' '}
                  <strong>{result.document_a.filename}</strong> vs <strong>{result.document_b.filename}</strong>
                </div>
              </div>
            </div>
            <div style={{ width: '100%', height: 270 }}>
              <ResponsiveContainer>
                <AreaChart data={flowingWaveData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="cmpGradA" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="cmpGradB" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="metric" stroke="var(--text-muted)" fontSize={11.5} tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--text-muted)" fontSize={11.5} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      color: 'var(--text)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area
                    type="monotone"
                    dataKey={result.document_a.filename}
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    fill="url(#cmpGradA)"
                    animationDuration={750}
                  />
                  <Area
                    type="monotone"
                    dataKey={result.document_b.filename}
                    stroke="#06b6d4"
                    strokeWidth={2.5}
                    fill="url(#cmpGradB)"
                    animationDuration={750}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Side-by-Side Live Pie Charts for Set 1 & Set 2 */}
          <div className="grid-2">
            {[
              { doc: result.document_a, color: '#4f46e5', label: 'Set 1' },
              { doc: result.document_b, color: '#06b6d4', label: 'Set 2' },
            ].map(({ doc, color, label }) => {
              const uniqueCount = doc.unique_chunk_count || 0;
              const dupCount = doc.duplicate_chunk_count || 0;
              const totalCount = uniqueCount + dupCount;
              const uniquePct = formatPct(uniqueCount, totalCount);
              const dupPct = formatPct(dupCount, totalCount);
              const pieData = [
                { name: 'Unique Chunks', value: uniqueCount, fill: color },
                { name: 'Collapsed Clones', value: dupCount, fill: '#cbd5e1' },
              ];
              return (
                <div key={doc.document_id} className="card">
                  <div className="flex-between">
                    <div>
                      <span className="badge badge-muted mono" style={{ marginBottom: 4 }}>{label}</span>
                      <div className="font-bold" style={{ fontSize: 15 }}>{doc.filename}</div>
                    </div>
                    <span className="badge badge-success">-{dupPct}% dedup</span>
                  </div>
                  <div style={{ width: '100%', height: 240, marginTop: 8 }}>
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={pieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={50}
                          outerRadius={activeSliceIdx === 0 ? 80 : 75}
                          paddingAngle={4}
                          startAngle={(tick * 32) % 360}
                          endAngle={((tick * 32) % 360) + 360}
                          animationDuration={900}
                          label={({ value }) => `${formatPct(Number(value || 0), totalCount)}%`}
                          labelLine={true}
                        >
                          {pieData.map((entry) => (
                            <Cell key={entry.name} fill={entry.fill} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: any, name: any) => [
                            `${Number(value)} chunks (${formatPct(Number(value || 0), totalCount)}%)`,
                            name,
                          ]}
                          contentStyle={{
                            background: 'var(--surface)',
                            border: '1px solid var(--border)',
                            borderRadius: 10,
                            color: 'var(--text)',
                            fontSize: 12,
                          }}
                        />
                        <Legend
                          wrapperStyle={{ fontSize: 11.5 }}
                          formatter={(value: any, entry: any) => {
                            const v = Number(entry?.payload?.value || 0);
                            return `${value}: ${v} (${formatPct(v, totalCount)}%)`;
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex-between text-xs text-muted mt-2" style={{ paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    <span>Unique: <strong className="mono" style={{ color }}>{uniqueCount} ({uniquePct}%)</strong></span>
                    <span>Clones: <strong className="mono">{dupCount} ({dupPct}%)</strong></span>
                    <span>Total: <strong className="mono">{totalCount}</strong></span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Higher vs Lower Winner Chart & Badges */}
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title"><TrendingUp size={16} color="var(--success)" /> Higher vs Lower Comparison</div>
                <div className="card-desc">Direct side-by-side ranking showing which document leads on each metric</div>
              </div>
            </div>
            <div style={{ width: '100%', height: 260 }}>
              <ResponsiveContainer>
                <BarChart data={flowingWaveData} barCategoryGap="24%">
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="metric" stroke="var(--text-muted)" fontSize={11.5} tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--text-muted)" fontSize={11.5} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      color: 'var(--text)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey={result.document_a.filename} fill="#4f46e5" radius={[5, 5, 0, 0]} animationDuration={700} />
                  <Bar dataKey={result.document_b.filename} fill="#06b6d4" radius={[5, 5, 0, 0]} animationDuration={700} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex-row flex-wrap mt-3" style={{ gap: 8 }}>
              {metricRows.map((r) => {
                const winner =
                  r.a > r.b
                    ? `${result.document_a.filename} higher (${r.a} vs ${r.b})`
                    : r.b > r.a
                      ? `${result.document_b.filename} higher (${r.b} vs ${r.a})`
                      : `Tie (${r.a})`;
                const Icon = r.a > r.b ? ArrowUp : r.b > r.a ? ArrowDown : GitCompare;
                return (
                  <span key={r.metric} className="badge badge-muted" style={{ fontSize: 11.5, padding: '5px 10px' }}>
                    <Icon size={11} /> <strong>{r.metric}:</strong> {winner}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="card-title mb-3">Regulatory & Product Concept Overlap</div>
            <div className="stack-sm">
              <div className="flex-row flex-wrap">
                <strong className="text-sm" style={{ minWidth: 160 }}>Shared Concepts:</strong>
                {result.shared_concepts.length > 0
                  ? result.shared_concepts.map((c: string) => <span key={c} className="badge badge-success">{c}</span>)
                  : <span className="text-muted text-sm">None detected</span>}
              </div>
              <div className="flex-row flex-wrap">
                <strong className="text-sm" style={{ minWidth: 160 }}>Unique to {result.document_a.filename}:</strong>
                {result.unique_to_a.map((c: string) => <span key={c} className="badge badge-primary">{c}</span>)}
              </div>
              <div className="flex-row flex-wrap">
                <strong className="text-sm" style={{ minWidth: 160 }}>Unique to {result.document_b.filename}:</strong>
                {result.unique_to_b.map((c: string) => <span key={c} className="badge badge-warning">{c}</span>)}
              </div>
            </div>
          </div>

          <div className="grid-2">
            {[result.document_a, result.document_b].map((doc: any) => (
              <div key={doc.document_id} className="card">
                <div className="flex-between">
                  <div>
                    <div className="font-bold" style={{ fontSize: 15 }}>{doc.filename}</div>
                    <div className="text-muted text-xs mt-1">{doc.title}</div>
                  </div>
                  <span className="badge badge-muted mono">{doc.doc_code}</span>
                </div>
                <div className="flex-row flex-wrap mt-3">
                  <span className="badge badge-info">{doc.page_count} pages</span>
                  <span className="badge badge-primary">{doc.unique_chunk_count} unique chunks</span>
                  <span className="badge badge-success">-{doc.dedup_savings_pct}% clones</span>
                </div>
                <div className="font-semibold text-xs text-muted mt-4 mb-2" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Key Policy Facts
                </div>
                <div className="stack-xs">
                  {doc.key_facts.slice(0, 6).map((f: any, i: number) => (
                    <div key={i} className="evidence-card" style={{ marginTop: 0, padding: '9px 11px' }}>
                      <span className="text-sm">{f.fact}</span>
                      <span className="badge badge-muted mono" style={{ marginLeft: 6 }}>p.{f.page}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
