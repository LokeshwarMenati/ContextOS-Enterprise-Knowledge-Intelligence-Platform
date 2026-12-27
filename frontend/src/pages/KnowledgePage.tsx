import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { DocumentItem } from '../types';
import { Eye, FileText, RefreshCw, Search, Trash2, UploadCloud, X } from 'lucide-react';

export const KnowledgePage: React.FC = () => {
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [filter, setFilter] = useState('');
  const [uploading, setUploading] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [chunkView, setChunkView] = useState<any>(null);
  const [showDups, setShowDups] = useState(false);

  const load = () => {
    apiRequest<DocumentItem[]>('/api/v1/documents').then(setDocs).catch((e) => setErr(e.message));
  };
  useEffect(load, []);

  const uploadFile = async (file: File) => {
    setUploading(true);
    setMsg('');
    setErr('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<DocumentItem>('/api/v1/documents/upload', { method: 'POST', body: fd });
      setMsg(`Uploaded & indexed '${res.filename}' — ${res.unique_chunk_count} canonical chunks (${res.duplicate_chunk_count} clones collapsed).`);
      load();
    } catch (ex: any) {
      setErr(ex.message);
    } finally {
      setUploading(false);
    }
  };

  const handleLoadDemo = async () => {
    setLoadingDemo(true);
    setMsg('');
    setErr('');
    try {
      const res = await apiRequest<{ loaded: number; skipped: number }>('/api/v1/documents/load-demo-corpus', {
        method: 'POST',
      });
      setMsg(`Loaded ${res.loaded} FinBase demo PDFs into your isolated workspace (${res.skipped} already present).`);
      load();
    } catch (ex: any) {
      setErr(ex.message || 'Failed to load demo PDFs.');
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleReindex = async (id: string) => {
    setMsg('');
    setErr('');
    try {
      const res = await apiRequest<DocumentItem>(`/api/v1/documents/${id}/reindex`, { method: 'POST' });
      setMsg(`Re-indexed '${res.filename}' (v${res.version}).`);
      load();
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`Delete '${name}' and all its vectors from this workspace?`)) return;
    await apiRequest(`/api/v1/documents/${id}`, { method: 'DELETE' });
    setMsg(`Deleted '${name}'.`);
    setChunkView(null);
    load();
  };

  const openChunks = async (id: string, includeDuplicates = false) => {
    const res = await apiRequest(`/api/v1/documents/${id}/chunks?include_duplicates=${includeDuplicates}&limit=60`);
    setShowDups(includeDuplicates);
    setChunkView(res);
  };

  const visible = docs.filter(
    (d) =>
      d.filename.toLowerCase().includes(filter.toLowerCase()) ||
      d.title.toLowerCase().includes(filter.toLowerCase()) ||
      d.doc_code.toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <div className="stack-lg">
      {/* Drag & Drop Upload Zone */}
      <label
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) uploadFile(f);
        }}
      >
        <UploadCloud size={28} color="var(--primary)" style={{ margin: '0 auto 8px', display: 'block' }} />
        <div className="font-bold" style={{ fontSize: 14.5 }}>
          {uploading ? 'Extracting, deduplicating & embedding...' : 'Drop a document here or click to upload'}
        </div>
        <div className="text-muted text-sm mt-1">
          Supports PDF, DOCX, TXT, MD, CSV, and XLSX · Automatic SHA-256 duplicate detection & version tracking
        </div>
        <input
          type="file"
          hidden
          accept=".pdf,.docx,.txt,.md,.csv,.xlsx,.xls"
          disabled={uploading}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) uploadFile(f);
            e.target.value = '';
          }}
        />
      </label>

      {msg && <div className="alert alert-success">{msg}</div>}
      {err && <div className="alert alert-danger">{err}</div>}

      {docs.length === 0 && (
        <div className="card flex-between flex-wrap" style={{ gap: 12 }}>
          <div>
            <div className="font-bold" style={{ fontSize: 14.5 }}>Your isolated workspace has no documents yet</div>
            <div className="text-muted text-sm mt-1">
              Upload your own files above, or load the 6 pre-indexed FinBase policy PDFs (152 pages) in 1 click to explore AI Assistant, Policy Comparison & Conflicts.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleLoadDemo}
            disabled={loadingDemo}
          >
            {loadingDemo ? 'Loading 6 PDFs...' : 'Load FinBase Demo PDFs (6)'}
          </button>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title"><FileText size={16} /> Indexed Knowledge Corpus ({visible.length})</div>
            <div className="card-desc">Click the eye icon to open the slide-over Chunk & Deduplication Inspector</div>
          </div>
          <div style={{ position: 'relative', width: 260 }}>
            <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: 10, top: 11 }} />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Filter by file, title, or code..."
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Document</th>
                <th>Code</th>
                <th>Pages</th>
                <th>Deduplication Efficiency</th>
                <th>Ver</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => {
                const ratio = Math.round((d.unique_chunk_count / Math.max(1, d.chunk_count)) * 100);
                return (
                  <tr key={d.id}>
                    <td>
                      <div className="font-semibold">{d.filename}</div>
                      <div className="text-muted text-xs mt-1">{d.title}</div>
                    </td>
                    <td className="mono text-xs">{d.doc_code || '—'}</td>
                    <td className="mono">{d.page_count}</td>
                    <td style={{ minWidth: 180 }}>
                      <div className="flex-between text-xs mb-1" style={{ marginBottom: 4 }}>
                        <span className="font-semibold">{d.unique_chunk_count} unique</span>
                        <span className="text-muted">{d.duplicate_chunk_count} dup</span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${ratio}%`, background: 'var(--primary)' }} />
                      </div>
                    </td>
                    <td className="mono text-xs">v{d.version}</td>
                    <td>
                      <span className={`badge ${d.status === 'indexed' ? 'badge-success' : 'badge-warning'}`}>
                        {d.status}
                      </span>
                    </td>
                    <td>
                      <div className="flex-row" style={{ gap: 5 }}>
                        <button className="btn btn-secondary btn-icon btn-sm" onClick={() => openChunks(d.id, false)} title="Inspect Chunks"><Eye size={13} /></button>
                        <button className="btn btn-secondary btn-icon btn-sm" onClick={() => handleReindex(d.id)} title="Re-index"><RefreshCw size={13} /></button>
                        <button className="btn btn-danger btn-icon btn-sm" onClick={() => handleDelete(d.id, d.filename)} title="Delete"><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Slide-over Chunk Inspector Drawer */}
      {chunkView && (
        <div className="drawer-backdrop" onClick={() => setChunkView(null)}>
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <div>
                <h3 style={{ fontSize: 15, fontWeight: 700 }}>{chunkView.filename}</h3>
                <p className="text-xs text-muted mt-1">
                  {chunkView.total_chunks} total · {chunkView.unique_chunks} canonical · {chunkView.duplicate_chunks} clones collapsed
                </p>
              </div>
              <div className="flex-row" style={{ gap: 8 }}>
                <button
                  className={`btn btn-sm ${showDups ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => openChunks(chunkView.document_id, !showDups)}
                >
                  {showDups ? 'Showing Clones' : 'Show Clones'}
                </button>
                <button className="btn btn-ghost btn-icon" onClick={() => setChunkView(null)}>
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="drawer-body stack-sm">
              {chunkView.chunks.map((c: any) => (
                <div
                  key={c.id}
                  className="evidence-card"
                  style={{
                    marginTop: 0,
                    opacity: c.is_duplicate ? 0.65 : 1,
                    borderStyle: c.is_duplicate ? 'dashed' : 'solid',
                  }}
                >
                  <div className="flex-between">
                    <span className="badge badge-primary">{c.section}</span>
                    <div className="flex-row" style={{ gap: 5 }}>
                      {c.is_duplicate && <span className="badge badge-warning">duplicate clone</span>}
                      <span className="text-xs text-muted mono">p.{c.page} · {c.chunk_type}</span>
                    </div>
                  </div>
                  <p className="text-sm mt-2" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{c.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
