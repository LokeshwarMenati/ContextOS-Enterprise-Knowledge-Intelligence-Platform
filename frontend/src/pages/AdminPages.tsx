import React, { useEffect, useState } from 'react';
import { apiRequest, setToken } from '../api';
import { UserInfo } from '../types';
import { Lock, ScrollText, Settings, Users } from 'lucide-react';

export const AuditPage: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    apiRequest('/api/v1/admin/audit-logs').then(setLogs).catch((e) => setErr(e.message));
  }, []);
  if (err) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '44px 20px' }}>
        <Lock size={28} color="var(--warning)" style={{ margin: '0 auto 10px', display: 'block' }} />
        <div className="font-bold">Admin Access Required</div>
        <p className="text-muted text-sm mt-1">
          {err} Sign in with an <strong>admin</strong> account (e.g., <span className="mono">admin@finbase.local</span>) to view the immutable Audit Log.
        </p>
      </div>
    );
  }
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div className="card-title"><ScrollText size={16} color="var(--primary)" /> Immutable Workspace Audit Log</div>
          <div className="card-desc">Tracks RAG queries, document operations, logins, and workflow approvals</div>
        </div>
        <span className="badge badge-muted">{logs.length} events</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Timestamp</th><th>User</th><th>Action</th><th>Resource</th><th>Details</th></tr></thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="mono text-xs text-muted">{l.created_at?.slice(0, 19).replace('T', ' ')}</td>
                <td className="text-sm font-semibold">{l.user_email}</td>
                <td><span className="badge badge-primary mono">{l.action}</span></td>
                <td className="mono text-xs">{l.resource_type} {l.resource_id?.slice(0, 12)}</td>
                <td className="mono text-xs text-muted">{JSON.stringify(l.details)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const UsersPage: React.FC<{ user: UserInfo | null }> = ({ user }) => {
  const [members, setMembers] = useState<UserInfo[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!user) return;
    apiRequest<UserInfo[]>('/api/v1/auth/members').then(setMembers).catch((e) => setErr(e.message));
  }, [user]);
  if (!user) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '44px 20px' }}>
        <Lock size={28} color="var(--text-muted)" style={{ margin: '0 auto 10px', display: 'block' }} />
        <div className="font-bold">Authentication Required</div>
        <p className="text-muted text-sm mt-1">Sign in using the sidebar button to manage workspace members and RBAC roles.</p>
      </div>
    );
  }
  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title"><Users size={16} color="var(--primary)" /> Workspace Members & RBAC</div>
      </div>
      {err && <div className="alert alert-danger mb-2">{err}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Workspace</th></tr></thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td className="font-semibold">{m.full_name}</td>
                <td className="mono text-sm">{m.email}</td>
                <td><span className="badge badge-primary">{m.role}</span></td>
                <td className="text-sm">{m.workspace_name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const SettingsPage: React.FC = () => {
  const [cfg, setCfg] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    apiRequest('/api/v1/admin/settings').then(setCfg).catch((e) => setErr(e.message));
  }, []);
  if (err) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '44px 20px' }}>
        <Lock size={28} color="var(--warning)" style={{ margin: '0 auto 10px', display: 'block' }} />
        <div className="font-bold">Admin Access Required</div>
        <p className="text-muted text-sm mt-1">
          {err} Sign in with an <strong>admin</strong> account to view runtime configuration settings.
        </p>
      </div>
    );
  }
  if (!cfg) return <div className="skeleton" style={{ height: 220, borderRadius: 12 }} />;
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div className="card-title"><Settings size={16} color="var(--primary)" /> Pipeline & Infrastructure Configuration</div>
          <div className="card-desc">Read-only snapshot of active `.env` runtime configuration</div>
        </div>
      </div>
      <div className="grid-3">
        {Object.entries(cfg).map(([k, v]) => (
          <div key={k} className="evidence-card" style={{ marginTop: 0 }}>
            <div className="text-xs text-muted font-semibold" style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {k.replace(/_/g, ' ')}
            </div>
            <div className="mono font-bold mt-1" style={{ fontSize: 13 }}>{String(v)}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const AuthPage: React.FC<{ onAuth: (u: UserInfo) => void }> = ({ onAuth }) => {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('admin@finbase.local');
  const [password, setPassword] = useState('ChangeMe123!');
  const [fullName, setFullName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [err, setErr] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const path = isRegister ? '/api/v1/auth/register' : '/api/v1/auth/login';
      const body = isRegister
        ? { email, password, full_name: fullName, workspace_name: workspaceName }
        : { email, password };
      const res = await apiRequest(path, { method: 'POST', body: JSON.stringify(body) });
      setToken(res.access_token);
      onAuth(res.user);
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  return (
    <div className="card" style={{ maxWidth: 460, margin: '36px auto', padding: 28 }}>
      <h3 style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em' }}>
        {isRegister ? 'Create Isolated Organization' : 'Sign In to ContextOS'}
      </h3>
      <p className="text-muted text-sm mt-1">
        Demo FinBase admin: <span className="mono font-semibold">admin@finbase.local</span> / <span className="mono font-semibold">ChangeMe123!</span>
      </p>
      {err && <div className="alert alert-danger mt-3">{err}</div>}
      <form className="stack-sm mt-4" onSubmit={submit}>
        {isRegister && (
          <>
            <input className="input" placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            <input className="input" placeholder="Organization / Workspace Name" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} required />
          </>
        )}
        <input className="input" type="email" placeholder="Work Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input className="input" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button className="btn btn-primary" style={{ marginTop: 4 }} type="submit">
          {isRegister ? 'Create Tenant Workspace' : 'Sign In'}
        </button>
      </form>
      <button className="btn btn-ghost btn-sm mt-3" style={{ width: '100%' }} onClick={() => setIsRegister(!isRegister)}>
        {isRegister ? 'Already have an account? Sign In' : 'Need a separate tenant workspace? Register new org'}
      </button>
    </div>
  );
};
