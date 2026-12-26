import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { Check, Workflow, X } from 'lucide-react';
import { RichAnswer } from '../components/RichAnswer';

export const WorkflowsPage: React.FC = () => {
  const [items, setItems] = useState<any[]>([]);
  const [workflowType, setWorkflowType] = useState('customer_reply');
  const [title, setTitle] = useState('Delayed UPI Refund Compensation Reply');
  const [prompt, setPrompt] = useState('What compensation applies when a failed UPI transaction reversal exceeds T+2 business days?');
  const [busy, setBusy] = useState(false);

  const load = () => {
    apiRequest('/api/v1/workflows').then(setItems).catch(() => {});
  };
  useEffect(load, []);

  const createDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/v1/workflows/draft', {
        method: 'POST',
        body: JSON.stringify({ workflow_type: workflowType, title, prompt }),
      });
      load();
    } finally {
      setBusy(false);
    }
  };

  const decide = async (id: string, decision: 'approved' | 'rejected') => {
    await apiRequest(`/api/v1/workflows/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, note: `Reviewed via ContextOS UI (${decision})` }),
    });
    load();
  };

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title"><Workflow size={17} color="var(--primary)" /> Controlled Workflow Composer (Draft-Only)</div>
            <div className="card-desc">Generates policy-grounded drafts requiring explicit human approval. Never executes financial transactions.</div>
          </div>
        </div>
        <form className="stack-sm" onSubmit={createDraft}>
          <div className="grid-2">
            <select className="select" value={workflowType} onChange={(e) => setWorkflowType(e.target.value)}>
              <option value="customer_reply">Customer Support Reply</option>
              <option value="incident_report">Internal Incident Report</option>
              <option value="policy_clarification">Policy Clarification Request</option>
              <option value="action_summary">Action-Item Summary</option>
            </select>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Draft title" required />
          </div>
          <textarea className="textarea" rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the policy question or customer scenario..." required />
          <div>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Generating Grounded Draft...' : 'Generate Draft for Approval'}
            </button>
          </div>
        </form>
      </div>

      <div className="stack-md">
        {items.map((w) => (
          <div key={w.id} className="card">
            <div className="flex-between flex-wrap mb-3">
              <div className="flex-row flex-wrap">
                <strong style={{ fontSize: 14.5 }}>{w.title}</strong>
                <span className="badge badge-muted mono">{w.workflow_type}</span>
                <span className={`badge ${w.status === 'approved' ? 'badge-success' : w.status === 'rejected' ? 'badge-danger' : 'badge-warning'}`}>
                  {w.status.replace(/_/g, ' ')}
                </span>
              </div>
              {w.status === 'pending_approval' && (
                <div className="flex-row">
                  <button className="btn btn-success btn-sm" onClick={() => decide(w.id, 'approved')}><Check size={13} /> Approve</button>
                  <button className="btn btn-danger btn-sm" onClick={() => decide(w.id, 'rejected')}><X size={13} /> Reject</button>
                </div>
              )}
            </div>
            <div className="evidence-card" style={{ marginTop: 0, padding: 14 }}>
              <RichAnswer text={w.draft_content} />
            </div>
            {w.approved_by && (
              <div className="text-xs text-muted mt-2">
                Reviewed by <strong>{w.approved_by}</strong> — {w.approval_note}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
