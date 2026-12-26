import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';

type ActiveView = 'all' | 'conflicts' | 'gaps';

export const ConflictsPage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState<ActiveView>('all');
  const [selectedConflict, setSelectedConflict] = useState<any>(null);
  const [selectedGap, setSelectedGap] = useState<any>(null);

  useEffect(() => {
    apiRequest('/api/v1/intelligence/conflicts-gaps').then(setData).catch((e) => setErr(e.message));
  }, []);

  if (err) return <div className="alert alert-danger">{err}</div>;
  if (!data) {
    return (
      <div className="stack-md">
        <div className="grid-3">{[1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 96, borderRadius: 12 }} />)}</div>
        <div className="skeleton" style={{ height: 280, borderRadius: 12 }} />
      </div>
    );
  }

  const focusSection = (next: ActiveView) => {
    setView(next);
  };

  const activeStyle = (isActive: boolean, color: string): React.CSSProperties => ({
    cursor: 'pointer',
    textAlign: 'left',
    border: `2px solid ${isActive ? color : 'var(--border)'}`,
    boxShadow: isActive ? `0 0 0 4px ${color}22, var(--shadow-md)` : 'var(--shadow-xs)',
    transform: isActive ? 'translateY(-2px)' : undefined,
  });

  const viewLabel =
    view === 'all'
      ? `All Audit Findings (${data.conflicts.length} conflicts + ${data.knowledge_gaps.length} gaps)`
      : view === 'conflicts'
        ? `Detected Conflicts (${data.conflicts.length}) — Contradictions, typos & reference mismatches`
        : `Knowledge Gaps (${data.knowledge_gaps.length}) — Missing policy areas & hygiene flags`;

  return (
    <div className="stack-lg">
      {/* Interactive KPI Filter Cards */}
      <div className="grid-3">
        <button
          type="button"
          className="kpi-card"
          style={activeStyle(view === 'all', '#059669')}
          onClick={() => focusSection('all')}
        >
          <div className="kpi-top">
            <span className="kpi-label">Documents Audited</span>
            <div className="flex-row" style={{ gap: 6 }}>
              {view === 'all' && <span className="badge badge-success">✓ Viewing</span>}
              <div className="kpi-icon" style={{ background: 'var(--success-soft)', color: 'var(--success-ink)' }}>
                <CheckCircle2 size={17} />
              </div>
            </div>
          </div>
          <div className="kpi-value">{data.documents_scanned}</div>
          <div className="kpi-foot">{data.duplicate_chunks} duplicate clones · Show all</div>
        </button>

        <button
          type="button"
          className="kpi-card"
          style={activeStyle(view === 'conflicts', '#d97706')}
          onClick={() => focusSection('conflicts')}
        >
          <div className="kpi-top">
            <span className="kpi-label">Detected Conflicts</span>
            <div className="flex-row" style={{ gap: 6 }}>
              {view === 'conflicts' && <span className="badge badge-warning">✓ Viewing</span>}
              <div className="kpi-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning-ink)' }}>
                <ShieldAlert size={17} />
              </div>
            </div>
          </div>
          <div className="kpi-value" style={{ color: 'var(--warning)' }}>{data.conflicts.length}</div>
          <div className="kpi-foot">Click to inspect conflicts only</div>
        </button>

        <button
          type="button"
          className="kpi-card"
          style={activeStyle(view === 'gaps', '#4f46e5')}
          onClick={() => focusSection('gaps')}
        >
          <div className="kpi-top">
            <span className="kpi-label">Knowledge Gaps</span>
            <div className="flex-row" style={{ gap: 6 }}>
              {view === 'gaps' && <span className="badge badge-primary">✓ Viewing</span>}
              <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary-ink)' }}>
                <AlertTriangle size={17} />
              </div>
            </div>
          </div>
          <div className="kpi-value" style={{ color: 'var(--primary)' }}>{data.knowledge_gaps.length}</div>
          <div className="kpi-foot">Click to inspect missing coverage</div>
        </button>
      </div>

      {/* Clear Red-Highlighted Active Filter Indicator Box */}
      <div
        className="flex-between"
        style={{
          alignItems: 'center',
          padding: '13px 16px',
          borderRadius: 11,
          border: '2px solid #dc2626',
          background: 'var(--danger-soft)',
          color: 'var(--danger-ink)',
          boxShadow: '0 4px 14px rgba(220, 38, 38, 0.14)',
        }}
      >
        <div className="flex-row" style={{ gap: 9 }}>
          <ShieldAlert size={18} color="#dc2626" style={{ flexShrink: 0 }} />
          <span style={{ fontSize: 13.5 }}>
            <strong>Currently showing:</strong> {viewLabel}
          </span>
        </div>
        {view !== 'all' && (
          <button
            className="btn btn-sm"
            style={{ background: '#dc2626', color: '#fff', border: 'none' }}
            onClick={() => setView('all')}
          >
            Reset to Show All
          </button>
        )}
      </div>

      {(view === 'all' || view === 'conflicts') && (
        <div id="conflicts-section" className="card">
          <div className="card-header">
            <div>
              <div className="card-title"><AlertTriangle size={16} color="var(--warning)" /> Conflicts & Cross-Reference Mismatches ({data.conflicts.length})</div>
              <div className="card-desc">Click any conflict card to open the detailed side-by-side inspector</div>
            </div>
          </div>
          <div className="stack-md">
            {data.conflicts.map((c: any) => (
              <div
                key={c.id}
                className="evidence-card card-interactive"
                style={{
                  marginTop: 0,
                  padding: 16,
                  cursor: 'pointer',
                  border: selectedConflict?.id === c.id ? '2px solid #dc2626' : '1.5px solid rgba(220, 38, 38, 0.45)',
                  borderLeft: '5px solid #dc2626',
                  background: selectedConflict?.id === c.id ? 'var(--danger-soft)' : 'var(--surface)',
                }}
                onClick={() => { setSelectedGap(null); setSelectedConflict(c); }}
              >
                <div className="flex-between flex-wrap">
                  <strong style={{ fontSize: 14.5 }}>{c.title}</strong>
                  <div className="flex-row" style={{ gap: 6 }}>
                    <span className={`badge ${c.severity === 'high' ? 'badge-danger' : c.severity === 'medium' ? 'badge-warning' : 'badge-info'}`}>
                      {c.severity} · {c.category.replace(/_/g, ' ')}
                    </span>
                    <span className="badge badge-muted">Inspect →</span>
                  </div>
                </div>
                <p className="text-secondary text-sm mt-2">{c.summary}</p>
                <div className="grid-2 mt-3">
                  <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', padding: 12, borderRadius: 9 }}>
                    <div className="flex-between mb-1">
                      <span className="badge badge-primary">{c.source_a.filename}</span>
                      <span className="mono text-xs text-muted">p.{c.source_a.page}</span>
                    </div>
                    <div className="font-semibold text-xs mt-1">{c.source_a.section}</div>
                    <p className="text-muted text-xs mt-1" style={{ lineHeight: 1.5 }}>{c.source_a.excerpt}</p>
                  </div>
                  {c.source_b && (
                    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', padding: 12, borderRadius: 9 }}>
                      <div className="flex-between mb-1">
                        <span className="badge badge-warning">{c.source_b.filename}</span>
                        <span className="mono text-xs text-muted">p.{c.source_b.page}</span>
                      </div>
                      <div className="font-semibold text-xs mt-1">{c.source_b.section}</div>
                      <p className="text-muted text-xs mt-1" style={{ lineHeight: 1.5 }}>{c.source_b.excerpt}</p>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(view === 'all' || view === 'gaps') && (
        <div id="gaps-section" className="card">
          <div className="card-header">
            <div>
              <div className="card-title">Coverage Gaps & Document Hygiene ({data.knowledge_gaps.length})</div>
              <div className="card-desc">Click any row to view full gap explanation and recommended action</div>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Topic</th><th>Category</th><th>Severity</th><th>Description</th><th>Recommendation</th></tr></thead>
              <tbody>
                {data.knowledge_gaps.map((g: any) => (
                  <tr
                    key={g.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => { setSelectedConflict(null); setSelectedGap(g); }}
                  >
                    <td className="font-semibold">{g.topic}</td>
                    <td><span className="badge badge-muted mono">{g.category}</span></td>
                    <td><span className={`badge ${g.severity === 'medium' ? 'badge-warning' : 'badge-info'}`}>{g.severity}</span></td>
                    <td className="text-sm">{g.description}</td>
                    <td className="text-muted text-sm">{g.recommendation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Slide-Over Detail Inspector Drawer */}
      {(selectedConflict || selectedGap) && (
        <div
          className="drawer-backdrop"
          onClick={() => { setSelectedConflict(null); setSelectedGap(null); }}
        >
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 800 }}>
                  {selectedConflict ? selectedConflict.title : selectedGap.topic}
                </h3>
                <p className="text-xs text-muted mt-1">
                  {selectedConflict
                    ? `Conflict · ${selectedConflict.category.replace(/_/g, ' ')} · Severity: ${selectedConflict.severity}`
                    : `Knowledge Gap · ${selectedGap.category.replace(/_/g, ' ')} · Severity: ${selectedGap.severity}`}
                </p>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => { setSelectedConflict(null); setSelectedGap(null); }}
              >
                <X size={18} />
              </button>
            </div>
            <div className="drawer-body stack-md">
              {selectedConflict && (
                <>
                  <div
                    className="alert alert-danger"
                    style={{ border: '2px solid #dc2626', fontWeight: 600 }}
                  >
                    <ShieldAlert size={16} color="#dc2626" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{selectedConflict.summary}</span>
                  </div>
                  <div className="evidence-card" style={{ marginTop: 0, padding: 14 }}>
                    <div className="flex-between mb-1">
                      <span className="badge badge-primary">Source A · {selectedConflict.source_a.filename}</span>
                      <span className="mono text-xs text-muted">Page {selectedConflict.source_a.page}</span>
                    </div>
                    <div className="font-bold text-sm mt-2">{selectedConflict.source_a.section}</div>
                    <p className="text-secondary text-sm mt-2" style={{ lineHeight: 1.6 }}>{selectedConflict.source_a.excerpt}</p>
                  </div>
                  {selectedConflict.source_b && (
                    <div className="evidence-card" style={{ marginTop: 0, padding: 14 }}>
                      <div className="flex-between mb-1">
                        <span className="badge badge-warning">Source B · {selectedConflict.source_b.filename}</span>
                        <span className="mono text-xs text-muted">Page {selectedConflict.source_b.page}</span>
                      </div>
                      <div className="font-bold text-sm mt-2">{selectedConflict.source_b.section}</div>
                      <p className="text-secondary text-sm mt-2" style={{ lineHeight: 1.6 }}>{selectedConflict.source_b.excerpt}</p>
                    </div>
                  )}
                  <div className="alert alert-info">
                    <Info size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span><strong>Recommended Resolution:</strong> {selectedConflict.resolution_note}</span>
                  </div>
                </>
              )}

              {selectedGap && (
                <>
                  <div className="evidence-card" style={{ marginTop: 0, padding: 16 }}>
                    <div className="text-xs font-bold text-muted" style={{ textTransform: 'uppercase' }}>Finding Description</div>
                    <p className="text-sm mt-2" style={{ lineHeight: 1.6 }}>{selectedGap.description}</p>
                  </div>
                  <div className="alert alert-info">
                    <Info size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span><strong>Recommended Action:</strong> {selectedGap.recommendation}</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
