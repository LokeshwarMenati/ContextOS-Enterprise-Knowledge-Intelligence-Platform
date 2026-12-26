import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { apiRequest } from '../api';
import { PageId } from '../types';
import { TiltCard } from '../components/TiltCard';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Cpu,
  Database,
  FileText,
  GitCompare,
  Layers,
  LayoutGrid,
  Pause,
  PieChart as PieIcon,
  Play,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Workflow,
  Zap,
} from 'lucide-react';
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

interface Props {
  onNavigate: (p: PageId) => void;
  onQuickAsk: (q: string) => void;
}

type DashStyle = 'bento' | 'cyber' | 'warm' | 'analytics';

const STYLE_OPTIONS: Array<{ id: DashStyle; label: string }> = [
  { id: 'bento', label: 'Bento Glass' },
  { id: 'cyber', label: 'Cyber Command' },
  { id: 'warm', label: 'Warm Minimal' },
  { id: 'analytics', label: 'Analytics Hub' },
];

const QUICK_PROMPTS = [
  'Foreclosure charge before 24 months?',
  'Senior citizen 1-year FD rate?',
  'UPI limit after PIN reset?',
  'Does FinBase offer crypto trading?',
];

const CountNum: React.FC<{ value: number; suffix?: string }> = ({ value, suffix = '' }) => {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (value === 0) {
      setShown(0);
      return;
    }
    const start = performance.now();
    const duration = 750;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(value * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <>
      {shown.toLocaleString()}
      {suffix}
    </>
  );
};

const MiniSparkline: React.FC<{ data: Array<{ v: number }>; color: string; id: string }> = ({
  data,
  color,
  id,
}) => (
  <div style={{ width: '100%', height: 40, marginTop: 8 }}>
    <ResponsiveContainer>
      <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={color} stopOpacity={0.38} />
            <stop offset="95%" stopColor={color} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <Area
          type="monotone"
          dataKey="v"
          stroke={color}
          strokeWidth={2}
          fill={`url(#spark-${id})`}
          isAnimationActive={true}
        />
      </AreaChart>
    </ResponsiveContainer>
  </div>
);

function formatTimeAgo(iso?: string): string {
  if (!iso) return '';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export const DashboardPage: React.FC<Props> = ({ onNavigate, onQuickAsk }) => {
  const [data, setData] = useState<any>(null);
  const [settings, setSettings] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [gapStats, setGapStats] = useState<{ conflicts: number; gaps: number } | null>(null);
  const [chartMode, setChartMode] = useState<'bar' | 'donut'>('bar');
  const [pieLive, setPieLive] = useState(true);
  const [pieTick, setPieTick] = useState(0);
  const [dashStyle, setDashStyle] = useState<DashStyle>(() => {
    return (localStorage.getItem('contextos_dash_style') as DashStyle) || 'bento';
  });
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    localStorage.setItem('contextos_dash_style', dashStyle);
  }, [dashStyle]);

  useEffect(() => {
    if (chartMode !== 'donut' || !pieLive) return;
    const id = setInterval(() => setPieTick((t) => t + 1), 1600);
    return () => clearInterval(id);
  }, [chartMode, pieLive]);

  const loadAll = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    setErr('');
    try {
      const [dash, cfg, logs, cg] = await Promise.all([
        apiRequest('/api/v1/admin/dashboard'),
        apiRequest('/api/v1/admin/settings').catch(() => null),
        apiRequest('/api/v1/admin/audit-logs?limit=8').catch(() => []),
        apiRequest('/api/v1/intelligence/conflicts-gaps').catch(() => null),
      ]);
      setData(dash);
      setSettings(cfg);
      setAuditLogs(Array.isArray(logs) ? logs : []);
      if (cg) {
        setGapStats({
          conflicts: (cg.conflicts || []).length,
          gaps: (cg.knowledge_gaps || []).length,
        });
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      if (isManual) setTimeout(() => setRefreshing(false), 350);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const byDoc = data?.by_document || [];

  // Sparklines built strictly from real document metrics
  const sparkData = useMemo(() => {
    if (!byDoc.length) {
      return {
        pages: [{ v: 0 }],
        unique: [{ v: 0 }],
        dups: [{ v: 0 }],
        total: [{ v: 0 }],
      };
    }
    return {
      pages: byDoc.map((d: any) => ({ v: d.pages || 0 })),
      unique: byDoc.map((d: any) => ({ v: d.unique || 0 })),
      dups: byDoc.map((d: any) => ({ v: d.duplicates || 0 })),
      total: byDoc.map((d: any) => ({ v: d.total || 0 })),
    };
  }, [byDoc]);

  if (err) return <div className="alert alert-danger">{err}</div>;

  if (!data) {
    return (
      <div className="stack-md">
        <div className="skeleton" style={{ height: 190, borderRadius: 18 }} />
        <div className="grid-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton" style={{ height: 148, borderRadius: 14 }} />
          ))}
        </div>
        <div className="grid-2-wide">
          <div className="skeleton" style={{ height: 320, borderRadius: 14 }} />
          <div className="skeleton" style={{ height: 320, borderRadius: 14 }} />
        </div>
      </div>
    );
  }

  const s = data.stats;
  const ev = data.latest_evaluation;
  const donutData = [
    { name: 'Canonical Indexed', value: s.unique_chunks, color: '#6366f1' },
    { name: 'Collapsed Clones', value: s.duplicate_chunks, color: '#94a3b8' },
  ];

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    onQuickAsk(query.trim());
  };

  const kpis = [
    {
      id: 'pages',
      label: 'Indexed Policies',
      value: s.documents,
      foot: `${s.pages} PDF pages parsed`,
      icon: <FileText size={16} />,
      color: '#6366f1',
      tint: 'rgba(99, 102, 241, 0.14)',
      spark: sparkData.pages,
    },
    {
      id: 'unique',
      label: 'Canonical Chunks',
      value: s.unique_chunks,
      foot: `-${s.dedup_savings_pct}% clones collapsed`,
      icon: <Layers size={16} />,
      color: '#10b981',
      tint: 'rgba(16, 185, 129, 0.14)',
      spark: sparkData.unique,
    },
    {
      id: 'vectors',
      label: 'Vectors in ChromaDB',
      value: s.vectors_stored,
      foot: 'Tenant-isolated 384-dim index',
      icon: <ShieldCheck size={16} />,
      color: '#06b6d4',
      tint: 'rgba(6, 182, 212, 0.14)',
      spark: sparkData.total,
    },
    {
      id: 'activity',
      label: 'Chats & Drafts',
      value: s.conversations + s.workflow_drafts,
      foot: `${s.conversations} chats · ${s.workflow_drafts} drafts`,
      icon: <Activity size={16} />,
      color: '#f59e0b',
      tint: 'rgba(245, 158, 11, 0.14)',
      spark: sparkData.dups,
    },
  ];

  const shortcutTiles = [
    {
      id: 'conflicts' as PageId,
      title: 'Conflicts & Gaps',
      desc: 'Inspect cross-reference mismatches & missing coverage.',
      badge: gapStats ? `${gapStats.conflicts} conflicts · ${gapStats.gaps} gaps` : undefined,
      badgeCls: 'badge-danger',
      icon: <AlertTriangle size={16} />,
      color: '#f59e0b',
    },
    {
      id: 'compare' as PageId,
      title: 'Compare Policies',
      desc: 'Side-by-side concept overlap & extracted facts.',
      icon: <GitCompare size={16} />,
      color: '#6366f1',
    },
    {
      id: 'analytics' as PageId,
      title: 'Data Analysis',
      desc: 'Safe CSV/XLSX profiling, stats & visual charts.',
      icon: <BarChart3 size={16} />,
      color: '#06b6d4',
    },
    {
      id: 'workflows' as PageId,
      title: 'Workflow Drafts',
      desc: 'Human-approved support replies & incident reports.',
      badge: s.workflow_drafts > 0 ? `${s.workflow_drafts} drafts` : undefined,
      badgeCls: 'badge-success',
      icon: <Workflow size={16} />,
      color: '#10b981',
    },
  ];

  const chartHeight = dashStyle === 'analytics' ? 340 : 270;

  return (
    <div className={`stack-lg dash-root dash-mode-${dashStyle}`}>
      {/* Style Mode Switcher + Live Health Strip */}
      <motion.div
        className="dash-toolbar"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <div className="flex-row flex-wrap" style={{ gap: 6 }}>
          <span className="flex-row text-xs font-bold text-muted" style={{ gap: 5, marginRight: 4 }}>
            <LayoutGrid size={13} /> View:
          </span>
          {STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`dash-style-pill ${dashStyle === opt.id ? 'active' : ''}`}
              onClick={() => setDashStyle(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex-row flex-wrap" style={{ gap: 8 }}>
          <span className="dash-health-chip">
            <span className="live-blink-dot" />
            {settings?.llm_provider === 'gemini' ? settings?.gemini_model : settings?.llm_provider || 'RAG'}
          </span>
          <span className="dash-health-chip mono">
            <Database size={12} /> {s.vectors_stored} vectors
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => loadAll(true)}
          >
            <RefreshCw size={12} className={refreshing ? 'spin-active' : ''} /> Refresh
          </button>
        </div>
      </motion.div>

      {/* Command Hero Banner with Quick-Ask AI Bar */}
      <motion.div
        className="dash-hero-v2"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="dash-hero-orb dash-hero-orb-1" />
        <div className="dash-hero-orb dash-hero-orb-2" />
        <div style={{ position: 'relative', zIndex: 2 }}>
          <div className="flex-between flex-wrap" style={{ gap: 10 }}>
            <div className="flex-row" style={{ gap: 8 }}>
              <span className="hero-eyebrow">
                <Sparkles size={12} /> {data.workspace.name}
              </span>
              <span className="dash-cmd-badge">
                <Terminal size={11} /> Press Ctrl+K anywhere
              </span>
            </div>
            <span className="text-xs mono" style={{ opacity: 0.8 }}>
              {s.documents} docs · {s.pages} pages · -{s.dedup_savings_pct}% noise
            </span>
          </div>

          <h2 className="dash-hero-heading">Command your enterprise knowledge base.</h2>
          <p className="dash-hero-sub">
            Instant hybrid Dense + BM25 answers, conflict detection, clickable citations, and approval-ready workflows.
          </p>

          <form className="hero-search" onSubmit={handleSearch}>
            <Search size={17} color="#64748b" style={{ alignSelf: 'center', flexShrink: 0 }} />
            <input
              placeholder="Ask anything... e.g. 'What is the senior citizen 1-year FD rate?'"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              type="submit"
              className="btn btn-primary btn-sm"
              style={{ padding: '9px 18px' }}
            >
              Ask AI <ArrowRight size={14} />
            </motion.button>
          </form>

          <div className="flex-row flex-wrap mt-3" style={{ gap: 7 }}>
            {QUICK_PROMPTS.map((q) => (
              <button key={q} type="button" className="hero-chip" onClick={() => onQuickAsk(q)}>
                {q}
              </button>
            ))}
          </div>
        </div>
      </motion.div>

      {/* Bento KPI Grid with Live Sparkline Area Charts */}
      <div className="grid-4">
        {kpis.map((k, idx) => (
          <motion.div
            key={k.id}
            className="dash-kpi-v2"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.06 + idx * 0.06, duration: 0.38 }}
          >
            <div className="flex-between">
              <span className="dash-kpi-label">{k.label}</span>
              <div className="kpi-icon" style={{ background: k.tint, color: k.color, width: 32, height: 32, borderRadius: 9 }}>
                {k.icon}
              </div>
            </div>
            <div className="dash-kpi-num">
              <CountNum value={k.value} />
            </div>
            <div className="dash-kpi-foot">{k.foot}</div>
            <MiniSparkline data={k.spark} color={k.color} id={k.id} />
          </motion.div>
        ))}
      </div>

      {/* Main Analytics Hub Grid */}
      <div className={dashStyle === 'analytics' ? 'grid-2' : 'grid-2-wide'}>
        <motion.div
          className="dash-panel"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.4 }}
        >
          <div className="card-header">
            <div>
              <div className="card-title">Corpus Deduplication Analytics</div>
              <div className="card-desc">Canonical policy chunks vs collapsed template/FAQ clones</div>
            </div>
            <div className="flex-row" style={{ gap: 6 }}>
              <button
                className={`btn btn-sm ${chartMode === 'bar' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setChartMode('bar')}
              >
                <BarChart3 size={13} /> Bar
              </button>
              <button
                className={`btn btn-sm ${chartMode === 'donut' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setChartMode('donut')}
              >
                <PieIcon size={13} /> Ratio
              </button>
              {chartMode === 'donut' && (
                <button
                  type="button"
                  className={`btn btn-sm ${pieLive ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setPieLive((v) => !v)}
                  title={pieLive ? 'Pause live rotation' : 'Resume live rotation'}
                >
                  {pieLive ? <><Pause size={12} /> Live</> : <><Play size={12} /> Play</>}
                </button>
              )}
            </div>
          </div>

          <AnimatePresence mode="wait">
            {chartMode === 'bar' ? (
              <motion.div
                key="bar"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                style={{ width: '100%', height: chartHeight }}
              >
                <ResponsiveContainer>
                  <BarChart data={byDoc} barCategoryGap="24%">
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                    <XAxis dataKey="filename" stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 10,
                        color: 'var(--text)',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="unique" name="Canonical Indexed" stackId="a" fill="#6366f1" radius={[0, 0, 4, 4]} />
                    <Bar dataKey="duplicates" name="Collapsed Clones" stackId="a" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </motion.div>
            ) : (
              (() => {
                const totalChunks = Number(s.total_chunks || (s.unique_chunks + s.duplicate_chunks) || 0);
                const fmtPct = (v: number) => (totalChunks > 0 ? ((v / totalChunks) * 100).toFixed(1) : '0.0');
                const uniquePct = fmtPct(Number(s.unique_chunks || 0));
                const dupPct = fmtPct(Number(s.duplicate_chunks || 0));
                return (
                  <motion.div
                    key="donut"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    style={{ width: '100%', height: chartHeight, display: 'grid', gridTemplateColumns: '1.15fr 0.85fr', alignItems: 'center', gap: 12 }}
                  >
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={donutData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={86}
                          paddingAngle={4}
                          startAngle={(pieTick * 28) % 360}
                          endAngle={((pieTick * 28) % 360) + 360}
                          animationDuration={900}
                          label={({ value }) => `${fmtPct(Number(value || 0))}%`}
                          labelLine={true}
                        >
                          {donutData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: any, name: any) => [
                            `${Number(value)} chunks (${fmtPct(Number(value || 0))}%)`,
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
                            return `${value}: ${v} (${fmtPct(v)}%)`;
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="stack-sm">
                      <div className="dash-kpi-num" style={{ color: '#6366f1' }}>-{dupPct}%</div>
                      <div className="text-sm text-secondary">
                        Out of <strong>{totalChunks}</strong> raw PDF chunks:
                      </div>
                      <div className="text-xs mono" style={{ color: '#10b981', fontWeight: 700 }}>
                        Canonical Indexed: {s.unique_chunks} ({uniquePct}%)
                      </div>
                      <div className="text-xs mono text-muted" style={{ fontWeight: 600 }}>
                        Collapsed Clones: {s.duplicate_chunks} ({dupPct}%)
                      </div>
                      <button className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => onNavigate('knowledge')}>
                        Inspect Chunks →
                      </button>
                    </div>
                  </motion.div>
                );
              })()
            )}
          </AnimatePresence>
        </motion.div>

        <motion.div
          className="dash-panel"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.26, duration: 0.4 }}
        >
          <div className="card-header">
            <div>
              <div className="card-title">RAG Quality Scorecard</div>
              <div className="card-desc">{ev ? `Latest: ${ev.config_name}` : 'No benchmark yet'}</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('evaluation')}>
              Open Lab
            </button>
          </div>
          {ev ? (
            <div className="stack-md mt-2">
              {[
                { label: 'Recall@K', value: ev.recall_at_k * 100, color: '#10b981' },
                { label: 'Answer Correctness', value: ev.answer_correctness * 100, color: '#6366f1' },
                { label: 'Groundedness Rate', value: ev.groundedness_rate * 100, color: '#06b6d4' },
                { label: 'Citation Precision', value: ev.citation_precision * 100, color: '#8b5cf6' },
                { label: 'Abstention Accuracy', value: ev.abstention_accuracy * 100, color: '#f59e0b' },
              ].map((m, idx) => (
                <div key={m.label}>
                  <div className="flex-between text-sm" style={{ marginBottom: 5 }}>
                    <span className="font-semibold">{m.label}</span>
                    <span className="mono font-bold">{m.value.toFixed(1)}%</span>
                  </div>
                  <div className="progress-track">
                    <motion.div
                      className="progress-fill"
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(100, m.value)}%` }}
                      transition={{ delay: 0.25 + idx * 0.07, duration: 0.65 }}
                      style={{ background: m.color }}
                    />
                  </div>
                </div>
              ))}
              <div className="flex-between text-xs text-muted mt-2" style={{ paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                <span>MRR: <strong className="mono">{ev.mrr.toFixed(3)}</strong></span>
                <span>Unsupported: <strong className="mono">{(ev.unsupported_answer_rate * 100).toFixed(1)}%</strong></span>
                <span>Latency: <strong className="mono">{ev.avg_latency_ms} ms</strong></span>
              </div>
            </div>
          ) : (
            <div className="stack-sm mt-3">
              <p className="text-muted text-sm">Run the 22-question benchmark to populate quality metrics.</p>
              <button className="btn btn-primary btn-sm" onClick={() => onNavigate('evaluation')}>
                Run First Benchmark
              </button>
            </div>
          )}
        </motion.div>
      </div>

      {/* 1-Click Tool Shortcuts + Knowledge PDF Quick Tiles */}
      <div className="grid-4">
        {shortcutTiles.map((item) => (
          <div key={item.id} onClick={() => onNavigate(item.id)} style={{ cursor: 'pointer' }}>
            <TiltCard className="dash-panel dash-shortcut" maxTilt={5} style={{ height: '100%' }}>
              <div className="flex-between">
                <div className="kpi-icon" style={{ background: `${item.color}22`, color: item.color }}>
                  {item.icon}
                </div>
                {item.badge && <span className={`badge ${item.badgeCls}`}>{item.badge}</span>}
              </div>
              <div className="font-bold mt-3" style={{ fontSize: 14.5 }}>{item.title}</div>
              <div className="text-muted text-sm mt-1">{item.desc}</div>
            </TiltCard>
          </div>
        ))}
      </div>

      {/* Indexed Policy PDFs Quick Tiles */}
      {byDoc.length > 0 && (
        <motion.div
          className="dash-panel"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.4 }}
        >
          <div className="card-header">
            <div>
              <div className="card-title"><FileText size={16} color="#6366f1" /> Indexed Knowledge Documents ({byDoc.length})</div>
              <div className="card-desc">Click any document tile to inspect chunks, deduplication, or upload updates</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('knowledge')}>
              Manage Corpus →
            </button>
          </div>
          <div className="dash-doc-grid">
            {byDoc.map((d: any) => {
              const docTotal = Number(d.unique || 0) + Number(d.duplicates || 0);
              const uPct = docTotal > 0 ? ((Number(d.unique || 0) / docTotal) * 100).toFixed(1) : '0.0';
              const dPct = docTotal > 0 ? ((Number(d.duplicates || 0) / docTotal) * 100).toFixed(1) : '0.0';
              return (
                <button
                  key={d.filename}
                  type="button"
                  className="dash-doc-tile"
                  onClick={() => onNavigate('knowledge')}
                >
                  <div className="flex-between">
                    <span className="mono font-bold text-sm">{d.filename}.pdf</span>
                    <span className="badge badge-primary mono">{d.pages}p</span>
                  </div>
                  <div className="text-xs text-muted mono mt-1">{d.doc_code}</div>
                  <div className="flex-between text-xs mt-2">
                    <span className="font-semibold" style={{ color: '#10b981' }}>{d.unique} unique ({uPct}%)</span>
                    <span className="text-muted">{d.duplicates} dup ({dPct}%)</span>
                  </div>
                </button>
              );
            })}
          </div>
        </motion.div>
      )}

      {/* Split Activity Timeline + System Telemetry */}
      <div className="grid-2-wide">
        <div className="dash-panel">
          <div className="card-header">
            <div>
              <div className="card-title"><ScrollText size={16} color="#6366f1" /> Activity Timeline</div>
              <div className="card-desc">Latest queries, uploads, logins & workflow approvals</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('audit')}>
              View All →
            </button>
          </div>
          <div className="dash-timeline">
            {auditLogs.length === 0 ? (
              <p className="text-muted text-sm">No activity events recorded yet.</p>
            ) : (
              auditLogs.map((log, i) => (
                <div key={log.id || i} className="dash-timeline-row">
                  <span className="dash-timeline-dot" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      <span className="badge badge-primary mono" style={{ fontSize: 10 }}>{log.action}</span>
                      <span className="text-xs font-semibold">{log.user_email}</span>
                    </div>
                    <div className="text-xs text-muted mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {log.resource_type} {log.resource_id ? `· ${log.resource_id.slice(0, 14)}` : ''}
                    </div>
                  </div>
                  <span className="text-xs text-muted mono" style={{ flexShrink: 0 }}>
                    {formatTimeAgo(log.created_at)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="dash-panel">
          <div className="card-header">
            <div>
              <div className="card-title"><Cpu size={16} color="#10b981" /> System & Model Telemetry</div>
              <div className="card-desc">Real-time inference & storage engine status</div>
            </div>
            <span className="live-blink-badge"><span className="live-blink-dot" /> LIVE</span>
          </div>
          <div className="stack-xs">
            <div className="health-row">
              <span className="text-secondary flex-row" style={{ gap: 7 }}><Sparkles size={14} color="#6366f1" /> LLM Engine</span>
              <span className="mono font-bold">
                {settings?.llm_provider === 'gemini' ? settings?.gemini_model : settings?.llm_provider || 'extractive'}
              </span>
            </div>
            <div className="health-row">
              <span className="text-secondary flex-row" style={{ gap: 7 }}><Zap size={14} color="#f59e0b" /> Embeddings</span>
              <span className="mono font-semibold">{settings?.embedding_model || 'all-MiniLM-L6-v2'}</span>
            </div>
            <div className="health-row">
              <span className="text-secondary flex-row" style={{ gap: 7 }}><Database size={14} color="#06b6d4" /> Vector Store</span>
              <span className="mono font-semibold">{settings?.vector_store || 'chromadb_persistent'}</span>
            </div>
            <div className="health-row">
              <span className="text-secondary flex-row" style={{ gap: 7 }}><Activity size={14} color="#10b981" /> Query Cache</span>
              <span className="mono font-semibold">
                {Math.round((data.cache?.hit_rate || 0) * 100)}% ({data.cache?.hits || 0} hits)
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
