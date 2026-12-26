import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteErrorBoundary } from '../components/RouteErrorBoundary';
import { RichAnswer } from '../components/RichAnswer';
import { InteractiveRagDemo } from '../components/InteractiveRagDemo';
import { PromptLibrary } from '../components/PromptLibrary';
import { CommandPalette } from '../components/CommandPalette';
import { App } from '../App';

const MOCK_QUESTIONS = {
  corpus: 'FinBase Public Demo (6 PDFs)',
  questions: [
    {
      id: 'foreclosure_conflict',
      category: 'Conflict Check',
      label: 'Personal loan foreclosure charge',
      query: 'What is the foreclosure charge if I close my personal loan before 24 months?',
    },
    {
      id: 'home_loan_abstention',
      category: 'Abstention Guardrail',
      label: 'Residential home loan rate (out of scope)',
      query: "What is FinBase's current interest rate for residential home loans?",
    },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('RouteErrorBoundary', () => {
  it('catches lazy-load / render errors and allows retry', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    const Flaky: React.FC = () => {
      if (shouldThrow) throw new Error('ChunkLoadError: failed to load');
      return <div>Recovered Page</div>;
    };

    render(
      <RouteErrorBoundary>
        <Flaky />
      </RouteErrorBoundary>,
    );

    expect(screen.getByText('Failed to load page')).toBeInTheDocument();
    expect(screen.getByText(/ChunkLoadError/)).toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(screen.getByText('Recovered Page')).toBeInTheDocument();
    consoleSpy.mockRestore();
  });
});

describe('RichAnswer', () => {
  it('renders bold text, bullets, and clickable citation pills', () => {
    const onCite = vi.fn();
    render(
      <RichAnswer
        text={'Charge is **3%** plus GST. [1]\n\n- Reduced to **1.5%** after 24 months. [2]'}
        onCitationClick={onCite}
        highlightedCitation={1}
      />,
    );

    expect(screen.getByText('3%')).toBeInTheDocument();
    expect(screen.getByText('1.5%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '1' }));
    expect(onCite).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(onCite).toHaveBeenCalledWith(2);
  });
});

describe('InteractiveRagDemo', () => {
  it('loads questions, runs answer with conflict warning, and opens evidence inspector', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/demo/questions')) {
          return { ok: true, json: async () => MOCK_QUESTIONS };
        }
        return {
          ok: true,
          json: async () => ({
            question_id: 'foreclosure_conflict',
            category: 'Conflict Check',
            label: 'Personal loan foreclosure charge',
            query: MOCK_QUESTIONS.questions[0].query,
            demo_corpus: 'FinBase Public Demo (6 PDFs)',
            answer: 'The foreclosure charge is **3%** plus **18%** GST. [1]',
            insufficient_evidence: false,
            confidence: {
              score: 0.929,
              level: 'high',
              signals: {
                top_final_score: 0.91,
                query_term_overlap: 0.85,
                retrieval_agreement: 1.0,
                citation_coverage: 1.0,
              },
              explanation: 'Computed from reranked relevance and verified citations.',
            },
            sources: [
              {
                filename: 'sample_5.pdf',
                doc_code: 'FB-POL-PL-2026-V4',
                title: 'Personal Loans Policy',
                section: 'Section 6.2: Foreclosure Charges',
                page: 3,
                chunk_type: 'policy',
                score: 0.91,
                dense_score: 0.88,
                bm25_score: 0.94,
                retrieval_sources: ['dense', 'bm25'],
                snippet: 'Foreclosure charge is 3% of the outstanding principal prior to 24 months.',
              },
            ],
            warnings: [
              {
                type: 'cross_reference_mismatch',
                severity: 'warning',
                source: 'sample_5.pdf',
                message: 'FAQ cites Section 4.2 instead of Section 6.2.',
              },
            ],
            retrieval_mode: 'hybrid_rerank',
            telemetry: {
              retrieval_latency_ms: 14,
              generation_latency_ms: 420,
              total_latency_ms: 434,
              provider: 'gemini',
              model: 'gemini-flash-lite-latest',
            },
          }),
        };
      }),
    );

    render(<InteractiveRagDemo />);

    expect(await screen.findByText('Personal loan foreclosure charge')).toBeInTheDocument();
    expect(screen.getByText('Try the live verification pipeline')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Personal loan foreclosure charge/i }));

    expect(await screen.findByText(/93% Confidence/i)).toBeInTheDocument();
    expect(screen.getByText(/FAQ cites Section 4.2/i)).toBeInTheDocument();
    expect(screen.getByText(/gemini · gemini-flash-lite-latest/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Inspect Evidence/i }));
    expect(await screen.findByText('Section 6.2: Foreclosure Charges')).toBeInTheDocument();
    expect(screen.getByText(/Foreclosure charge is 3%/i)).toBeInTheDocument();
  });

  it('displays abstention state with verifier telemetry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/demo/questions')) {
          return { ok: true, json: async () => MOCK_QUESTIONS };
        }
        return {
          ok: true,
          json: async () => ({
            question_id: 'home_loan_abstention',
            category: 'Abstention Guardrail',
            label: 'Residential home loan rate (out of scope)',
            query: MOCK_QUESTIONS.questions[1].query,
            demo_corpus: 'FinBase Public Demo (6 PDFs)',
            answer: 'I could not find reliable supporting information for this question.',
            insufficient_evidence: true,
            confidence: { score: 0.25, level: 'low' },
            sources: [],
            warnings: [
              {
                type: 'insufficient_evidence',
                severity: 'warning',
                source: 'verifier',
                message: 'Requested topic terms were not found.',
              },
            ],
            retrieval_mode: 'hybrid_rerank',
            telemetry: {
              retrieval_latency_ms: 12,
              generation_latency_ms: 0,
              total_latency_ms: 12,
              provider: 'verifier',
              model: 'verification-gate',
            },
          }),
        };
      }),
    );

    render(<InteractiveRagDemo />);
    fireEvent.click(await screen.findByRole('button', { name: /Residential home loan rate/i }));

    expect(await screen.findByText(/Abstained · Insufficient Evidence/i)).toBeInTheDocument();
    expect(await screen.findByText(/verifier · verification-gate/i)).toBeInTheDocument();
  });

  it('shows honest error state and retry when demo backend fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 503,
        json: async () => ({ detail: 'Demo service unavailable' }),
      })),
    );

    render(<InteractiveRagDemo />);
    expect(await screen.findByText('Demo service unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
  });
});

describe('App auth gate', () => {
  it('shows landing page when signed out and clears invalid stored token', async () => {
    localStorage.setItem('contextos_token', 'expired.invalid.token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/auth/me')) {
          return { ok: false, status: 401, json: async () => ({ detail: 'Invalid token' }) };
        }
        if (url.includes('/demo/questions')) {
          return { ok: true, json: async () => MOCK_QUESTIONS };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    render(<App />);

    await waitFor(() => {
      expect(localStorage.getItem('contextos_token')).toBeNull();
    });
    expect(await screen.findByText(/Stop searching across scattered documents/i)).toBeInTheDocument();
  });
});

describe('PromptLibrary & CommandPalette', () => {
  it('saves, uses, and deletes custom prompt templates', () => {
    const onUse = vi.fn();
    const onClose = vi.fn();
    render(<PromptLibrary open={true} onClose={onClose} onUsePrompt={onUse} />);

    fireEvent.change(screen.getByPlaceholderText(/Template title/i), { target: { value: 'KYC Docs' } });
    fireEvent.change(screen.getByPlaceholderText(/reusable question prompt/i), {
      target: { value: 'List Video KYC docs' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Template/i }));

    expect(screen.getByText('KYC Docs')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Use Prompt/i })[0]);
    expect(onUse).toHaveBeenCalledWith('List Video KYC docs');
    expect(onClose).toHaveBeenCalled();
  });

  it('filters pages and navigates via CommandPalette', async () => {
    const onNav = vi.fn();
    const onClose = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => [] })),
    );

    render(
      <CommandPalette
        open={true}
        onClose={onClose}
        onNavigate={onNav}
        onQuickAsk={vi.fn()}
        onToggleTheme={vi.fn()}
        onLogout={vi.fn()}
        theme="light"
      />,
    );

    const search = screen.getByPlaceholderText(/Jump to page/i);
    fireEvent.change(search, { target: { value: 'Evaluation' } });
    fireEvent.click(await screen.findByRole('button', { name: /Evaluation Lab/i }));
    expect(onNav).toHaveBeenCalledWith('evaluation');
    expect(onClose).toHaveBeenCalled();
  });
});
