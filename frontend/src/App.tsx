import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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
  Settings,
  Sun,
  Users,
  Workflow,
} from 'lucide-react';
import { apiRequest, getToken, setToken } from './api';
import { PageId, UserInfo } from './types';
import { LandingPage } from './pages/LandingPage';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';
import { CommandPalette } from './components/CommandPalette';
import { NeuralCanvas } from './components/NeuralCanvas';

// Lazy-load AuthScreen and all authenticated dashboard/intelligence pages
// so visitors on the landing page never download heavy chart/app bundles upfront.
const AuthScreen = lazy(() => import('./pages/AuthScreen').then((m) => ({ default: m.AuthScreen })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const AssistantPage = lazy(() => import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage })));
const KnowledgePage = lazy(() => import('./pages/KnowledgePage').then((m) => ({ default: m.KnowledgePage })));
const ComparePage = lazy(() => import('./pages/ComparePage').then((m) => ({ default: m.ComparePage })));
const ConflictsPage = lazy(() => import('./pages/ConflictsPage').then((m) => ({ default: m.ConflictsPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const WorkflowsPage = lazy(() => import('./pages/WorkflowsPage').then((m) => ({ default: m.WorkflowsPage })));
const EvaluationPage = lazy(() => import('./pages/EvaluationPage').then((m) => ({ default: m.EvaluationPage })));
const AuditPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AuditPage })));
const UsersPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.UsersPage })));
const SettingsPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.SettingsPage })));

const PageLoader: React.FC = () => (
  <div style={{ padding: 24, display: 'grid', gap: 14 }}>
    <div className="skeleton" style={{ width: '34%', height: 22 }} />
    <div className="skeleton" style={{ width: '100%', height: 120, borderRadius: 12 }} />
    <div className="grid-2" style={{ gap: 14 }}>
      <div className="skeleton" style={{ height: 160, borderRadius: 12 }} />
      <div className="skeleton" style={{ height: 160, borderRadius: 12 }} />
    </div>
  </div>
);

type PublicView = 'landing' | 'login' | 'register';

const NAV_GROUPS: Array<{ label: string; items: Array<{ id: PageId; label: string; icon: React.ReactNode }> }> = [
  {
    label: 'Core Platform',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={16} /> },
      { id: 'assistant', label: 'AI Assistant', icon: <MessageSquare size={16} /> },
      { id: 'knowledge', label: 'Knowledge Base', icon: <FileText size={16} /> },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { id: 'compare', label: 'Policy Comparison', icon: <GitCompare size={16} /> },
      { id: 'conflicts', label: 'Conflicts & Gaps', icon: <AlertTriangle size={16} /> },
      { id: 'analytics', label: 'Data Analysis', icon: <BarChart3 size={16} /> },
      { id: 'workflows', label: 'Workflow Drafts', icon: <Workflow size={16} /> },
    ],
  },
  {
    label: 'Quality & Security',
    items: [
      { id: 'evaluation', label: 'Evaluation Lab', icon: <Activity size={16} /> },
      { id: 'audit', label: 'Audit Log', icon: <ScrollText size={16} /> },
      { id: 'users', label: 'Users & RBAC', icon: <Users size={16} /> },
      { id: 'settings', label: 'Settings', icon: <Settings size={16} /> },
    ],
  },
];

const HEADER_META: Record<PageId, { title: string; sub: string }> = {
  dashboard: { title: 'Intelligence Dashboard', sub: 'Real-time overview of your verified knowledge base & RAG benchmarks' },
  assistant: { title: 'AI FinTech Support Assistant', sub: 'Evidence-grounded Q&A powered by Gemini with citations & refusal guardrails' },
  knowledge: { title: 'Knowledge Base Management', sub: 'Multi-format ingestion, deduplication, chunk inspection & versioning' },
  compare: { title: 'Policy Comparison', sub: 'Side-by-side concept overlap & extracted policy facts' },
  conflicts: { title: 'Conflicts & Knowledge Gaps', sub: 'Automated contradiction, formatting anomaly & missing-policy audit' },
  analytics: { title: 'Data Analysis Workspace', sub: 'Safe CSV / Excel profiling, descriptive stats & validated queries' },
  workflows: { title: 'Controlled Workflow Drafts', sub: 'Policy-grounded drafts requiring human approval before action' },
  evaluation: { title: 'RAG Evaluation Lab', sub: 'Reproducible Recall@K, MRR, Groundedness & Abstention benchmarks' },
  audit: { title: 'Workspace Audit Log', sub: 'Immutable record of queries, uploads, logins & workflow approvals' },
  users: { title: 'Users & RBAC Permissions', sub: 'Tenant-isolated organization workspace access control' },
  settings: { title: 'Application Settings', sub: 'Active embedding, retrieval, vector store & LLM provider config' },
  auth: { title: 'Authentication', sub: 'Sign in or register' },
};

export const App: React.FC = () => {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(!!getToken());
  const [publicView, setPublicView] = useState<PublicView>('landing');
  const [page, setPage] = useState<PageId>('dashboard');
  const [pendingQuery, setPendingQuery] = useState<string>('');
  const [cmdOpen, setCmdOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('contextos_theme') as 'light' | 'dark') || 'light';
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (user) {
          e.preventDefault();
          setCmdOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('contextos_theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!getToken()) {
      setCheckingAuth(false);
      return;
    }
    apiRequest<UserInfo>('/api/v1/auth/me')
      .then((u) => {
        setUser(u);
        setPage('dashboard');
      })
      .catch(() => {
        setToken(null);
        setUser(null);
      })
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleAuthSuccess = (u: UserInfo) => {
    setUser(u);
    setPage('dashboard');
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setPublicView('landing');
    setPage('dashboard');
  };

  const quickAsk = (q: string) => {
    setPendingQuery(q);
    setPage('assistant');
  };

  if (checkingAuth) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
        <div className="flex-row text-muted">
          <div className="typing-dots"><span /><span /><span /></div>
          <span>Loading ContextOS...</span>
        </div>
      </div>
    );
  }

  // Signed-out experience: Landing Page -> Sign In / Create Account (with Google Auth)
  if (!user) {
    if (publicView === 'login' || publicView === 'register') {
      return (
        <RouteErrorBoundary resetKey={publicView}>
          <Suspense
            fallback={
              <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
                <div className="flex-row text-muted">
                  <div className="typing-dots"><span /><span /><span /></div>
                  <span>Loading sign-in...</span>
                </div>
              </div>
            }
          >
            <AuthScreen
              initialMode={publicView}
              onAuth={handleAuthSuccess}
              onBack={() => setPublicView('landing')}
            />
          </Suspense>
        </RouteErrorBoundary>
      );
    }
    return (
      <LandingPage
        onSignIn={() => setPublicView('login')}
        onCreateAccount={() => setPublicView('register')}
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
      />
    );
  }

  // Authenticated experience: Full Dashboard & Intelligence Platform
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">C</div>
          <div>
            <div className="brand-title">ContextOS</div>
            <div className="brand-sub">Enterprise Intelligence</div>
          </div>
        </div>

        {NAV_GROUPS.map((g) => (
          <div className="nav-group" key={g.label}>
            <div className="nav-group-label">{g.label}</div>
            {g.items.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${page === item.id ? 'active' : ''}`}
                onClick={() => setPage(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        ))}

        <div className="sidebar-footer">
          <div className="sidebar-profile">
            <div className="avatar">{user.full_name.slice(0, 2).toUpperCase()}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ color: '#f8fafc', fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.full_name}
              </div>
              <div style={{ color: '#94a3b8', fontSize: 11 }}>{user.role} · {user.workspace_slug}</div>
            </div>
          </div>
          <button className="btn btn-secondary btn-sm" style={{ width: '100%' }} onClick={logout}>
            <LogOut size={13} /> Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <div className="app-aurora-layer" aria-hidden="true">
          <NeuralCanvas />
          <span className="app-aurora-orb app-aurora-orb-1" />
          <span className="app-aurora-orb app-aurora-orb-2" />
          <span className="app-aurora-orb app-aurora-orb-3" />
          <span className="bg-runner bg-runner-1" />
          <span className="bg-runner bg-runner-2" />
          <span className="bg-floater bg-floater-1" />
          <span className="bg-floater bg-floater-2" />
          <span className="bg-floater bg-floater-3" />
          <span className="bg-floater bg-floater-4" />
        </div>
        <header className="topbar">
          <div className="topbar-title-wrap">
            <span className="topbar-title">{HEADER_META[page].title}</span>
            <span className="topbar-sub">{HEADER_META[page].sub}</span>
          </div>
          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setCmdOpen(true)}
              title="Quick Search (Ctrl+K)"
            >
              Search <span className="badge badge-muted mono" style={{ fontSize: 10, padding: '1px 5px' }}>Ctrl+K</span>
            </button>
            <span className="badge badge-success"><span className="pulse-dot" /> Live Gemini RAG</span>
            <span className="badge badge-primary mono">{user.workspace_slug}</span>
            <button
              className="btn btn-secondary btn-icon"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          </div>
        </header>

        <main className="content">
          <RouteErrorBoundary resetKey={page}>
            <Suspense fallback={<PageLoader />}>
              <AnimatePresence mode="wait">
                <motion.div
                  key={page}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                >
                  {page === 'dashboard' && <DashboardPage onNavigate={setPage} onQuickAsk={quickAsk} />}
                  {page === 'assistant' && <AssistantPage initialQuery={pendingQuery} onClearInitial={() => setPendingQuery('')} />}
                  {page === 'knowledge' && <KnowledgePage />}
                  {page === 'compare' && <ComparePage />}
                  {page === 'conflicts' && <ConflictsPage />}
                  {page === 'analytics' && <AnalyticsPage />}
                  {page === 'workflows' && <WorkflowsPage />}
                  {page === 'evaluation' && <EvaluationPage />}
                  {page === 'audit' && <AuditPage />}
                  {page === 'users' && <UsersPage user={user} />}
                  {page === 'settings' && <SettingsPage />}
                </motion.div>
              </AnimatePresence>
            </Suspense>
          </RouteErrorBoundary>
        </main>
      </div>
      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={setPage}
        onQuickAsk={quickAsk}
        onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        onLogout={logout}
        theme={theme}
      />
    </div>
  );
};
