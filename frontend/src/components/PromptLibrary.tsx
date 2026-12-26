import React, { useEffect, useState } from 'react';
import { BookMarked, Plus, Trash2, X } from 'lucide-react';

interface PromptTemplate {
  id: string;
  category: string;
  title: string;
  prompt: string;
  custom?: boolean;
}

const DEFAULT_TEMPLATES: PromptTemplate[] = [
  {
    id: 'tpl-fd-table',
    category: 'Policy',
    title: 'Fixed Deposit Rate Table',
    prompt: 'List all Fixed Deposit interest rates for regular and senior citizen customers with tenure and compounding.',
  },
  {
    id: 'tpl-foreclose',
    category: 'Conflict',
    title: 'Foreclosure Rules & Exceptions',
    prompt: 'What are the personal loan foreclosure charges before and after 24 months, and note any section mismatch?',
  },
  {
    id: 'tpl-upi-fail',
    category: 'Operations',
    title: 'Failed UPI Reversal SLA',
    prompt: 'What is the refund turnaround time and compensation for a failed UPI transaction exceeding T+2 days?',
  },
  {
    id: 'tpl-exclusions',
    category: 'Compliance',
    title: 'Prohibited Services Summary',
    prompt: 'Which financial products or services does FinBase explicitly NOT offer?',
  },
];

const STORAGE_KEY = 'contextos_prompt_templates';

export const PromptLibrary: React.FC<{
  open: boolean;
  onClose: () => void;
  onUsePrompt: (prompt: string) => void;
}> = ({ open, onClose, onUsePrompt }) => {
  const [customs, setCustoms] = useState<PromptTemplate[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customs));
    } catch {
      // ignore storage errors
    }
  }, [customs]);

  if (!open) return null;

  const all = [...customs, ...DEFAULT_TEMPLATES];

  const addTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !prompt.trim()) return;
    setCustoms((prev) => [
      {
        id: `custom-${Date.now()}`,
        category: 'Saved',
        title: title.trim(),
        prompt: prompt.trim(),
        custom: true,
      },
      ...prev,
    ]);
    setTitle('');
    setPrompt('');
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" style={{ width: 'min(480px, 95vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div className="flex-row" style={{ gap: 8 }}>
            <BookMarked size={18} color="var(--primary)" />
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 800 }}>Prompt Library & Templates</h3>
              <p className="text-xs text-muted">Reuse verified prompts or save your own</p>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body stack-md">
          <form className="card stack-xs" style={{ padding: 14, background: 'var(--bg-subtle)' }} onSubmit={addTemplate}>
            <div className="text-xs font-bold text-secondary">Save New Template</div>
            <input
              className="input"
              placeholder="Template title (e.g., KYC Checklist)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <textarea
              className="input"
              rows={2}
              placeholder="Enter reusable question prompt..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              style={{ resize: 'vertical' }}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={!title.trim() || !prompt.trim()}>
              <Plus size={13} /> Save Template
            </button>
          </form>

          <div className="stack-xs">
            {all.map((tpl) => (
              <div key={tpl.id} className="evidence-card" style={{ marginTop: 0 }}>
                <div className="flex-between">
                  <div className="flex-row" style={{ gap: 6 }}>
                    <span className="badge badge-primary" style={{ fontSize: 10 }}>{tpl.category}</span>
                    <span className="font-bold text-sm">{tpl.title}</span>
                  </div>
                  {tpl.custom && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => setCustoms((prev) => prev.filter((c) => c.id !== tpl.id))}
                      title="Delete template"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
                <p className="text-xs text-muted mt-1" style={{ lineHeight: 1.5 }}>{tpl.prompt}</p>
                <div className="mt-2">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      onUsePrompt(tpl.prompt);
                      onClose();
                    }}
                  >
                    Use Prompt
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
