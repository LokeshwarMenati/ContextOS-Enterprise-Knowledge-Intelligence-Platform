import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { apiRequest } from '../api';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Database,
  LineChart as LineIcon,
  Pause,
  PieChart as PieIcon,
  Play,
  Table2,
  TrendingUp,
  Upload,
} from 'lucide-react';

const PALETTE = ['#4f46e5', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#0ea5e9', '#ef4444'];

const SAMPLE_QUERIES = [
  'Show missing values per column',
  'Average resolution_hours',
  'Total amount_inr',
  'Count by product',
  'Count by channel',
];

const TOOLTIP_STYLE = {
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 10,
  boxShadow: 'var(--shadow-md)',
  color: 'var(--text)',
  fontSize: 12,
};

const formatPct = (value: number, total: number) =>
  total > 0 ? ((value / total) * 100).toFixed(1) : '0.0';

export const AnalyticsPage: React.FC = () => {
  const [datasets, setDatasets] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [question, setQuestion] = useState('Show missing values per column');
  const [answer, setAnswer] = useState<any>(null);
  const [queryChartType, setQueryChartType] = useState<'bar' | 'pie' | 'line' | 'area'>('bar');
  const [catCol, setCatCol] = useState('');
  const [numCol, setNumCol] = useState('');
  const [pieLive, setPieLive] = useState(true);
  const [pieTick, setPieTick] = useState(0);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!pieLive) return;
    const id = setInterval(() => setPieTick((t) => t + 1), 1600);
    return () => clearInterval(id);
  }, [pieLive]);

  const pickDefaultCols = (prof: any) => {
    const cols = prof?.columns || [];
    const firstCat = cols.find((c: any) => !c.stats && c.top_values && Object.keys(c.top_values).length <= 8);
    const firstNum = cols.find((c: any) => !!c.stats);
    setCatCol(firstCat?.name || '');
    setNumCol(firstNum?.name || '');
  };

  const loadList = () => {
    apiRequest('/api/v1/analytics/datasets').then(setDatasets).catch((e) => setErr(e.message));
  };
  useEffect(loadList, []);

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const prof = await apiRequest('/api/v1/analytics/datasets/upload', { method: 'POST', body: fd });
      setSelected(prof);
      pickDefaultCols(prof);
      setAnswer(null);
      loadList();
    } catch (ex: any) {
      setErr(ex.message);
    } finally {
      e.target.value = '';
    }
  };

  const loadSample = async () => {
    setErr('');
    try {
      const prof = await apiRequest('/api/v1/analytics/datasets/load-sample', { method: 'POST' });
      setSelected(prof);
      pickDefaultCols(prof);
      setAnswer(null);
      loadList();
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  const runQuery = async (qText?: string) => {
    const q = (qText ?? question).trim();
    if (!selected || !q) return;
    setQuestion(q);
    const res = await apiRequest(`/api/v1/analytics/datasets/${selected.id}/query`, {
      method: 'POST',
      body: JSON.stringify({ question: q }),
    });
    setAnswer(res);
  };

  const totalCells = selected ? selected.row_count * selected.column_count : 0;
  const totalMissing = selected
    ? selected.columns.reduce((acc: number, c: any) => acc + (c.missing_count || 0), 0)
    : 0;
  const completeness = totalCells > 0 ? ((totalCells - totalMissing) / totalCells) * 100 : 100;

  const catColumns = (selected?.columns || []).filter((c: any) => !c.stats && c.top_values);
  const numColumns = (selected?.columns || []).filter((c: any) => !!c.stats);

  const activeCatObj = catColumns.find((c: any) => c.name === catCol);
  const pieData = activeCatObj
    ? Object.entries(activeCatObj.top_values).map(([name, value]) => ({ name, value: Number(value) }))
    : [];

  const trendData = (selected?.preview || [])
    .filter((row: any) => numCol && row[numCol] !== '' && !isNaN(Number(row[numCol])))
    .map((row: any, i: number) => ({
      label: row.ticket_id || `#${i + 1}`,
      value: Number(row[numCol]),
    }));

  const missingData = (selected?.columns || []).map((c: any) => ({
    label: c.name,
    missing: c.missing_count,
    present: Math.max(0, (selected?.row_count || 0) - c.missing_count),
  }));

  return (
    <div className="stack-lg">
      {/* Header Actions */}
      <div className="card flex-between flex-wrap">
        <div>
          <div className="card-title"><BarChart3 size={17} color="var(--primary)" /> Data Analysis & Visualization Studio</div>
          <div className="card-desc">Interactive Pie, Bar, Line & Area charts + safe validated pandas queries (zero arbitrary LLM code)</div>
        </div>
        <div className="flex-row">
          <button className="btn btn-secondary" onClick={loadSample}>
            <Database size={14} /> Load Sample FinBase CSV
          </button>
          <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Upload CSV / XLSX
            <input type="file" hidden accept=".csv,.xlsx,.xls" onChange={upload} />
          </label>
        </div>
      </div>

      {err && <div className="alert alert-danger">{err}</div>}

      {datasets.length > 0 && (
        <div className="flex-row flex-wrap">
          {datasets.map((d) => (
            <button
              key={d.id}
              className={`btn btn-sm ${selected?.id === d.id ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                apiRequest(`/api/v1/analytics/datasets/${d.id}/profile`).then((p) => {
                  setSelected(p);
                  pickDefaultCols(p);
                  setAnswer(null);
                });
              }}
            >
              {d.filename} <span className="mono">({d.row_count}×{d.column_count})</span>
            </button>
          ))}
        </div>
      )}

      {selected ? (
        <>
          {/* KPI Summary Row */}
          <div className="grid-4">
            {[
              { label: 'Total Rows', value: selected.row_count, icon: <Table2 size={16} />, tint: 'var(--primary-soft)', ink: 'var(--primary-ink)' },
              { label: 'Columns', value: selected.column_count, icon: <BarChart3 size={16} />, tint: 'var(--info-soft)', ink: 'var(--info-ink)' },
              { label: 'Missing Cells', value: totalMissing, icon: <AlertCircle size={16} />, tint: totalMissing > 0 ? 'var(--warning-soft)' : 'var(--success-soft)', ink: totalMissing > 0 ? 'var(--warning-ink)' : 'var(--success-ink)' },
              { label: 'Data Completeness', value: `${completeness.toFixed(1)}%`, icon: <CheckCircle2 size={16} />, tint: 'var(--success-soft)', ink: 'var(--success-ink)' },
            ].map((k, i) => (
              <motion.div
                key={k.label}
                className="kpi-card"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.06, duration: 0.35 }}
              >
                <div className="kpi-top">
                  <span className="kpi-label">{k.label}</span>
                  <div className="kpi-icon" style={{ background: k.tint, color: k.ink }}>{k.icon}</div>
                </div>
                <div className="kpi-value">{k.value}</div>
              </motion.div>
            ))}
          </div>

          {/* Interactive Natural-Language Query Card with Bar / Pie / Line / Area Switcher */}
          <div className="card">
            <div className="card-header flex-wrap">
              <div className="card-title">Natural-Language Query — <span className="mono">{selected.filename}</span></div>
              <div className="flex-row" style={{ gap: 5 }}>
                {([
                  { id: 'bar', icon: <BarChart3 size={13} />, label: 'Bar' },
                  { id: 'pie', icon: <PieIcon size={13} />, label: 'Pie' },
                  { id: 'line', icon: <LineIcon size={13} />, label: 'Line' },
                  { id: 'area', icon: <TrendingUp size={13} />, label: 'Area' },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`btn btn-sm ${queryChartType === t.id ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setQueryChartType(t.id)}
                  >
                    {t.icon} {t.label}
                  </button>
                ))}
              </div>
            </div>

            <form className="flex-row" onSubmit={(e) => { e.preventDefault(); runQuery(); }}>
              <input
                className="input"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask e.g. 'Average resolution_hours' or 'Count by product'"
              />
              <button className="btn btn-primary" type="submit">Run Query</button>
            </form>

            <div className="flex-row flex-wrap mt-2" style={{ gap: 6 }}>
              {SAMPLE_QUERIES.map((sq) => (
                <button key={sq} type="button" className="chip" style={{ padding: '4px 10px', fontSize: 11.5 }} onClick={() => runQuery(sq)}>
                  {sq}
                </button>
              ))}
            </div>

            {answer && (
              <div className="mt-3">
                <div className="alert alert-info">
                  <div>
                    <span className="badge badge-success mono" style={{ marginRight: 8 }}>safe: {answer.operation}</span>
                    {answer.answer}
                  </div>
                </div>
                {answer.chart_data?.length > 0 && (
                  (() => {
                    const queryTotal = answer.chart_data.reduce(
                      (acc: number, item: any) => acc + Number(item.value || 0),
                      0,
                    );
                    return (
                      <div style={{ width: '100%', height: 280, marginTop: 14 }}>
                        <ResponsiveContainer>
                          {queryChartType === 'pie' ? (
                            <PieChart>
                              <Pie
                                data={answer.chart_data}
                                dataKey="value"
                                nameKey="label"
                                cx="50%"
                                cy="50%"
                                innerRadius={50}
                                outerRadius={86}
                                paddingAngle={3}
                                startAngle={(pieTick * 28) % 360}
                                endAngle={((pieTick * 28) % 360) + 360}
                                animationDuration={900}
                                label={({ value }) => `${formatPct(Number(value || 0), queryTotal)}%`}
                                labelLine={true}
                              >
                                {answer.chart_data.map((_: any, i: number) => (
                                  <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                                ))}
                              </Pie>
                              <Tooltip
                                contentStyle={TOOLTIP_STYLE}
                                formatter={(value: any, name: any) => [
                                  `${Number(value)} (${formatPct(Number(value || 0), queryTotal)}%)`,
                                  name,
                                ]}
                              />
                              <Legend
                                wrapperStyle={{ fontSize: 11.5 }}
                                formatter={(value: any, entry: any) => {
                                  const v = Number(entry?.payload?.value || 0);
                                  return `${value}: ${v} (${formatPct(v, queryTotal)}%)`;
                                }}
                              />
                            </PieChart>
                          ) : queryChartType === 'line' ? (
                            <LineChart data={answer.chart_data}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                              <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} />
                              <YAxis stroke="var(--text-muted)" fontSize={11} />
                              <Tooltip contentStyle={TOOLTIP_STYLE} />
                              <Line type="monotone" dataKey="value" stroke="#4f46e5" strokeWidth={3} dot={{ r: 5, fill: '#06b6d4' }} />
                            </LineChart>
                          ) : queryChartType === 'area' ? (
                            <AreaChart data={answer.chart_data}>
                              <defs>
                                <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.45} />
                                  <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.04} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                              <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} />
                              <YAxis stroke="var(--text-muted)" fontSize={11} />
                              <Tooltip contentStyle={TOOLTIP_STYLE} />
                              <Area type="monotone" dataKey="value" stroke="#4f46e5" strokeWidth={2.5} fill="url(#areaGrad)" />
                            </AreaChart>
                          ) : (
                            <BarChart data={answer.chart_data}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                              <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} />
                              <YAxis stroke="var(--text-muted)" fontSize={11} />
                              <Tooltip contentStyle={TOOLTIP_STYLE} />
                              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                                {answer.chart_data.map((_: any, i: number) => (
                                  <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                                ))}
                              </Bar>
                            </BarChart>
                          )}
                        </ResponsiveContainer>
                      </div>
                    );
                  })()
                )}
              </div>
            )}
          </div>

          {/* 3 Auto-Generated Live Visual Insights */}
          <div className="grid-3">
            {/* Donut / Pie Category Breakdown */}
            <div className="card">
              <div className="flex-between mb-2" style={{ gap: 6, flexWrap: 'wrap' }}>
                <div className="card-title text-sm"><PieIcon size={15} color="#4f46e5" /> Category Mix</div>
                <div className="flex-row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${pieLive ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ padding: '3px 8px', fontSize: 11 }}
                    onClick={() => setPieLive((v) => !v)}
                    title={pieLive ? 'Pause live rotation' : 'Resume live rotation'}
                  >
                    {pieLive ? <><Pause size={11} /> Live</> : <><Play size={11} /> Play</>}
                  </button>
                  {catColumns.length > 0 && (
                    <select className="select" style={{ width: 'auto', padding: '4px 8px', fontSize: 11.5 }} value={catCol} onChange={(e) => setCatCol(e.target.value)}>
                      {catColumns.map((c: any) => <option key={c.name} value={c.name}>{c.name}</option>)}
                    </select>
                  )}
                </div>
              </div>
              {pieData.length > 0 ? (
                (() => {
                  const catTotal = pieData.reduce((acc, item) => acc + Number(item.value || 0), 0);
                  return (
                    <div style={{ width: '100%', height: 245 }}>
                      <ResponsiveContainer>
                        <PieChart>
                          <Pie
                            data={pieData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={42}
                            outerRadius={70}
                            paddingAngle={3}
                            startAngle={(pieTick * 28) % 360}
                            endAngle={((pieTick * 28) % 360) + 360}
                            animationDuration={900}
                            label={({ value }) => `${formatPct(Number(value || 0), catTotal)}%`}
                            labelLine={true}
                          >
                            {pieData.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                          </Pie>
                          <Tooltip
                            contentStyle={TOOLTIP_STYLE}
                            formatter={(value: any, name: any) => [
                              `${Number(value)} (${formatPct(Number(value || 0), catTotal)}%)`,
                              name,
                            ]}
                          />
                          <Legend
                            wrapperStyle={{ fontSize: 11 }}
                            formatter={(value: any, entry: any) => {
                              const v = Number(entry?.payload?.value || 0);
                              return `${value}: ${v} (${formatPct(v, catTotal)}%)`;
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  );
                })()
              ) : (
                <p className="text-muted text-xs mt-4">No categorical column available.</p>
              )}
            </div>

            {/* Numeric Trend Area Chart */}
            <div className="card">
              <div className="flex-between mb-2">
                <div className="card-title text-sm"><Activity size={15} color="#06b6d4" /> Numeric Trend</div>
                {numColumns.length > 0 && (
                  <select className="select" style={{ width: 'auto', padding: '4px 8px', fontSize: 11.5 }} value={numCol} onChange={(e) => setNumCol(e.target.value)}>
                    {numColumns.map((c: any) => <option key={c.name} value={c.name}>{c.name}</option>)}
                  </select>
                )}
              </div>
              {trendData.length > 0 ? (
                <div style={{ width: '100%', height: 220 }}>
                  <ResponsiveContainer>
                    <AreaChart data={trendData}>
                      <defs>
                        <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.04} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={10} />
                      <YAxis stroke="var(--text-muted)" fontSize={10} />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                      <Area type="monotone" dataKey="value" stroke="#06b6d4" strokeWidth={2.5} fill="url(#trendGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-muted text-xs mt-4">No numeric column available.</p>
              )}
            </div>

            {/* Stacked Data Health Chart */}
            <div className="card">
              <div className="card-title text-sm mb-2"><BarChart3 size={15} color="#10b981" /> Column Health</div>
              <div style={{ width: '100%', height: 220 }}>
                <ResponsiveContainer>
                  <BarChart data={missingData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={10} />
                    <YAxis stroke="var(--text-muted)" fontSize={10} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="present" name="Valid" stackId="a" fill="#10b981" />
                    <Bar dataKey="missing" name="Missing" stackId="a" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Column Health Table */}
          <div className="card">
            <div className="card-title mb-3">Column Profile ({selected.row_count} rows · {selected.column_count} cols)</div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Column</th><th>Type</th><th>Missing</th><th>Unique</th><th>Descriptive Stats / Top Values</th></tr></thead>
                <tbody>
                  {selected.columns.map((c: any) => (
                    <tr key={c.name}>
                      <td className="font-semibold mono text-sm">{c.name}</td>
                      <td><span className="badge badge-muted mono">{c.dtype}</span></td>
                      <td>
                        <span className={`badge ${c.missing_count > 0 ? 'badge-danger' : 'badge-success'}`}>
                          {c.missing_count} ({c.missing_pct}%)
                        </span>
                      </td>
                      <td className="mono">{c.unique_count}</td>
                      <td className="text-xs mono">
                        {c.stats
                          ? `min=${c.stats.min} · avg=${c.stats.mean} · max=${c.stats.max}`
                          : Object.entries(c.top_values || {}).slice(0, 3).map(([k, v]) => `${k} (${v})`).join(', ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Data Preview Table */}
          {selected.preview?.length > 0 && (
            <div className="card">
              <div className="card-title mb-3"><Table2 size={16} color="var(--primary)" /> Data Preview (First {selected.preview.length} Rows)</div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>{Object.keys(selected.preview[0]).map((col) => <th key={col}>{col}</th>)}</tr>
                  </thead>
                  <tbody>
                    {selected.preview.map((row: any, ri: number) => (
                      <tr key={ri}>
                        {Object.keys(selected.preview[0]).map((col) => (
                          <td key={col} className="mono text-xs">
                            {row[col] === '' || row[col] === null ? (
                              <span className="badge badge-danger">null</span>
                            ) : (
                              String(row[col])
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="card" style={{ textAlign: 'center', padding: '44px 20px' }}>
          <Database size={32} color="var(--text-muted)" style={{ margin: '0 auto 10px', display: 'block' }} />
          <div className="font-bold">No dataset loaded yet</div>
          <p className="text-muted text-sm mt-1">Click <strong>Load Sample FinBase CSV</strong> above to explore Pie, Bar, Line, and Area charts immediately.</p>
        </div>
      )}
    </div>
  );
};
