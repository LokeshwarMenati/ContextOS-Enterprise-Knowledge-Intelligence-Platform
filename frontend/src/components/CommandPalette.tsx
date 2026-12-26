import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  FileText,
  GitCompare,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Moon,
  ScrollText,
  Search,
  Settings,
  Sun,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { PageId } from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (page: PageId) => void;
  onQuickAsk: (q: string) => void;
  onToggleTheme: () => void;
  onLogout: () => void;
  theme: 'light' | 'dark';
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  sub?: string;
  icon: React.ReactNode;
  action: () => void;
}

const PAGES: Array<{ id: PageId; label: string; icon: React.ReactNode }> = [
  { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={15} /> },
  { id: 'assistant', label: 'AI Assistant', icon: <MessageSquare size={15} /> },
  { id: 'knowledge', label: 'Knowledge Base', icon: <FileText size={15} /> },
  { id: 'compare', label: 'Policy Comparison', icon: <GitCompare size={15} /> },
  { id: 'conflicts', label: 'Conflicts & Gaps', icon: <AlertTriangle size={15} /> },
  { id: 'analytics', label: 'Data Analysis', icon: <BarChart3 size={15} /> },
  { id: 'workflows', label: 'Workflow Drafts', icon: <Workflow size={15} /> },
  { id: 'evaluation', label: 'Evaluation Lab', icon: <Activity size={15} /> },
  { id: 'audit', label: 'Audit Log', icon: <ScrollText size={15} /> },
  { id: 'users', label: 'Users & RBAC', icon: <Users size={15} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={15} /> },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onNavigate,
  onQuickAsk,
  onToggleTheme,
  onLogout,
  theme,
}) => {
  const [query, setQuery] = useState('');
  const [docs, setDocs] = useState<Array<{ id: string; filename: string; title: string }>>([]);
  const [convs, setConvs] = useState<Array<{ id: string; title: string }>>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setTimeout(() => inputRef.current?.focus(), 20);
    apiRequest<Array<{ id: string; filename: string; title: string }>>('/api/v1/documents')
      .then((d) => setDocs(Array.isArray(d) ? d : []))
      .catch(() => {});
    apiRequest<Array<{ id: string; title: string }>>('/api/v1/chat/conversations')
      .then((c) => setConvs(Array.isArray(c) ? c.slice(0, 8) : []))
      .catch(() => {});
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const all: PaletteItem[] = [
      ...PAGES.map((p) => ({
        id: `page-${p.id}`,
        group: 'Pages',
        label: p.label,
        icon: p.icon,
        action: () => {
          onNavigate(p.id);
          onClose();
        },
      })),
      ...docs.map((d) => ({
        id: `doc-${d.id}`,
        group: 'Documents',
        label: d.filename,
        sub: d.title,
        icon: <FileText size={15} />,
        action: () => {
          onNavigate('knowledge');
          onClose();
        },
      })),
      ...convs.map((c) => ({
        id: `conv-${c.id}`,
        group: 'Recent Chats',
        label: c.title,
        icon: <MessageSquare size={15} />,
        action: () => {
          onQuickAsk(c.title);
          onClose();
        },
      })),
      {
        id: 'act-theme',
        group: 'Actions',
        label: `Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`,
        icon: theme === 'light' ? <Moon size={15} /> : <Sun size={15} />,
        action: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: 'act-logout',
        group: 'Actions',
        label: 'Sign Out',
        icon: <LogOut size={15} />,
        action: () => {
          onLogout();
          onClose();
        },
      },
    ];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q) ||
        (i.sub && i.sub.toLowerCase().includes(q)),
    );
  }, [docs, convs, query, theme, onNavigate, onQuickAsk, onToggleTheme, onLogout, onClose]);

  if (!open) return null;

  return (
    <div
      className="drawer-backdrop"
      style={{ alignItems: 'flex-start', justifyContent: 'center', paddingTop: '12vh' }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{ width: 'min(580px, 92vw)', padding: 0, overflow: 'hidden', boxShadow: 'var(--shadow-lg)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex-row" style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', gap: 10 }}>
          <Search size={16} color="var(--text-muted)" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && items.length > 0) items[0].action();
            }}
            placeholder="Jump to page, document, chat, or action... (Esc to close)"
            style={{
              flex: 1,
              border: 'none',
              background: 'transparent',
              outline: 'none',
              fontSize: 14,
              color: 'var(--text)',
              fontFamily: 'inherit',
            }}
          />
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div style={{ maxHeight: 360, overflowY: 'auto', padding: 8 }}>
          {items.length === 0 ? (
            <div className="text-sm text-muted" style={{ padding: 20, textAlign: 'center' }}>
              No matching pages, documents, or actions.
            </div>
          ) : (
            items.slice(0, 18).map((item) => (
              <button
                key={item.id}
                type="button"
                className="btn btn-ghost"
                style={{
                  width: '100%',
                  justifyContent: 'flex-start',
                  padding: '9px 12px',
                  gap: 10,
                  borderRadius: 8,
                  textAlign: 'left',
                }}
                onClick={item.action}
              >
                <span style={{ color: 'var(--primary)' }}>{item.icon}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.label}
                  </div>
                  {item.sub && (
                    <div className="text-xs text-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.sub}
                    </div>
                  )}
                </div>
                <span className="badge badge-muted" style={{ fontSize: 10 }}>{item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
