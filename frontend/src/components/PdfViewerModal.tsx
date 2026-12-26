import React, { useEffect, useState } from 'react';
import { ExternalLink, FileText, X } from 'lucide-react';
import { getToken } from '../api';

const API_BASE = import.meta.env.VITE_API_BASE || '';

interface PdfViewerModalProps {
  documentId: string | null;
  filename: string;
  page?: number;
  snippet?: string;
  onClose: () => void;
}

export const PdfViewerModal: React.FC<PdfViewerModalProps> = ({
  documentId,
  filename,
  page = 1,
  snippet,
  onClose,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!documentId) return;
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);
    setBlobUrl(null);

    const token = getToken();
    fetch(`${API_BASE}/api/v1/documents/${documentId}/file`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(async (resp) => {
        if (!resp.ok) {
          throw new Error(`Unable to load document (${resp.status})`);
        }
        const blob = await resp.blob();
        objectUrl = URL.createObjectURL(blob);
        if (active) setBlobUrl(objectUrl);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load PDF');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [documentId]);

  if (!documentId) return null;

  const viewerSrc = blobUrl ? `${blobUrl}#page=${page}` : '';

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" style={{ width: 'min(860px, 96vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div className="flex-row" style={{ gap: 8 }}>
            <FileText size={18} color="var(--primary)" />
            <div>
              <h3 style={{ fontSize: 15.5, fontWeight: 800 }}>
                {filename} <span className="badge badge-primary mono" style={{ marginLeft: 6 }}>Page {page}</span>
              </h3>
              <p className="text-xs text-muted">Authenticated workspace source document</p>
            </div>
          </div>
          <div className="flex-row" style={{ gap: 6 }}>
            {viewerSrc && (
              <a className="btn btn-secondary btn-sm" href={viewerSrc} target="_blank" rel="noreferrer">
                <ExternalLink size={12} /> New Tab
              </a>
            )}
            <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} title="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {snippet && (
            <div className="alert alert-info" style={{ fontSize: 12 }}>
              <div>
                <strong>Highlighted Source Snippet (p.{page}):</strong> {snippet}
              </div>
            </div>
          )}

          {loading && <div className="skeleton" style={{ flex: 1, minHeight: 420, borderRadius: 10 }} />}
          {error && <div className="alert alert-danger">{error}</div>}
          {viewerSrc && !loading && (
            <iframe
              title={`${filename} page ${page}`}
              src={viewerSrc}
              style={{
                width: '100%',
                flex: 1,
                minHeight: '72vh',
                border: '1px solid var(--border)',
                borderRadius: 10,
                background: '#fff',
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
