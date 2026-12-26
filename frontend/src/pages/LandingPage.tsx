import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useScroll, useSpring } from 'framer-motion';
import { NeuralCanvas } from '../components/NeuralCanvas';
import { TiltCard } from '../components/TiltCard';
import { AnimatedPipeline } from '../components/AnimatedPipeline';
import { InteractiveRagDemo } from '../components/InteractiveRagDemo';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileSearch,
  Layers,
  Lock,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Workflow,
  Zap,
} from 'lucide-react';

interface LandingPageProps {
  onSignIn: () => void;
  onCreateAccount: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const FEATURES = [
  {
    icon: <FileSearch size={20} />,
    tint: 'var(--primary-soft)',
    ink: 'var(--primary-ink)',
    title: 'Hybrid Dense + BM25 Retrieval',
    desc: 'Combines semantic vector search with exact keyword matching via Reciprocal Rank Fusion so policy terms, clause IDs, and key figures are never missed.',
  },
  {
    icon: <ShieldCheck size={20} />,
    tint: 'var(--success-soft)',
    ink: 'var(--success-ink)',
    title: 'Verified Evidence & Guardrails',
    desc: 'Every answer carries clickable inline citations, transparent confidence signals, and automatic refusal whenever supporting evidence is missing.',
  },
  {
    icon: <AlertTriangle size={20} />,
    tint: 'var(--warning-soft)',
    ink: 'var(--warning-ink)',
    title: 'Conflict & Gap Intelligence',
    desc: 'Detects cross-reference mismatches (e.g., Section 4.2 vs 6.2), formatting anomalies, and missing policy coverage across organizational documents.',
  },
  {
    icon: <Layers size={20} />,
    tint: 'var(--info-soft)',
    ink: 'var(--info-ink)',
    title: 'Smart Deduplication Engine',
    desc: 'Canonical fingerprinting collapses repeated templates and boilerplate clones automatically—reducing index noise by 77.8% on the FinBase demo corpus.',
  },
  {
    icon: <BarChart3 size={20} />,
    tint: 'var(--primary-soft)',
    ink: 'var(--primary-ink)',
    title: 'Safe CSV / Excel Analytics',
    desc: 'Upload business spreadsheets for missing-value profiling, descriptive statistics, and validated natural-language queries with interactive charts.',
  },
  {
    icon: <Workflow size={20} />,
    tint: 'var(--success-soft)',
    ink: 'var(--success-ink)',
    title: 'Controlled Approval Workflows',
    desc: 'Prepare policy-grounded replies, reports, and summaries as draft-only workflows with human approval and immutable audit logs.',
  },
];

const STEPS = [
  {
    num: '01',
    title: 'Ingest & Clean',
    desc: 'Upload PDF, DOCX, TXT, CSV, or XLSX files. ContextOS unwraps PDF line breaks, normalizes currency artifacts (■ → ₹), and preserves tables.',
  },
  {
    num: '02',
    title: 'Deduplicate & Index',
    desc: 'Structure-aware chunking keeps sections and Q&A intact while collapsing repeated clones into a tenant-isolated ChromaDB vector index.',
  },
  {
    num: '03',
    title: 'Retrieve & Verify',
    desc: 'Hybrid Dense + BM25 search with RRF fusion and relevance gates checks evidence sufficiency before any answer is generated.',
  },
  {
    num: '04',
    title: 'Answer & Act Safely',
    desc: 'Live Gemini AI synthesizes grounded answers with clickable [1] [2] citations, mismatch warnings, and human-approved workflow drafts.',
  },
];

const TICKER_ITEMS = [
  'PyMuPDF • 152 Pages Parsed',
  'ChromaDB • Tenant Isolated Vectors',
  'BM25 + Dense + RRF Hybrid Search',
  'Gemini Flash Lite • Live Inference',
  '77.8% Duplicate Clones Collapsed',
  'Cross-Reference Conflict Detection',
  'Safe CSV / Excel Pandas Analytics',
  'Google OAuth 2.0 + JWT RBAC',
  '100% Recall@5 & Groundedness',
];

const STACK_TICKER = [
  'React 18 • TypeScript',
  'Vite 8 • Rolldown (1.15s build)',
  'FastAPI • Pydantic v2',
  'SQLAlchemy 2.0 • PostgreSQL 16',
  'Redis 7 • Atomic Lua Rate Limit',
  'ChromaDB • ONNX all-MiniLM-L6-v2',
  'Google OAuth 2.0 • JWT RBAC',
  'Docker Compose • Nginx SSE',
  'Playwright • Vitest • Pytest',
];

const USE_CASES = [
  {
    id: 'fintech',
    label: 'FinTech & Banking',
    badge: 'Live Demo Dataset',
    question: 'What is the foreclosure charge if I close my personal loan before 24 months?',
    value: 'Flags Section 4.2 vs 6.2 cross-reference mismatches, verifies rates/GST, and abstains on unoffered products like home loans.',
    docs: 'Policies, Loan SOPs, Card Manuals, Fee Schedules',
  },
  {
    id: 'hr',
    label: 'HR & People Ops',
    badge: 'Platform Ready',
    question: 'How many carryover leave days are allowed for full-time employees?',
    value: 'Consolidates employee handbooks and regional addendums into citation-backed answers with draft-only reply approvals.',
    docs: 'Handbooks, Leave Policies, Onboarding Guides, FAQs',
  },
  {
    id: 'legal',
    label: 'Legal & Compliance',
    badge: 'Platform Ready',
    question: 'Do any vendor MSAs conflict with our updated 30-day data deletion clause?',
    value: 'Compares contracts side by side, surfaces conflicting clauses with exact page numbers, and logs every query in an audit trail.',
    docs: 'MSAs, DPAs, Compliance Manuals, Policy Amendments',
  },
  {
    id: 'it',
    label: 'IT & Engineering',
    badge: 'Platform Ready',
    question: 'What is the escalation SLA when a P1 production webhook fails?',
    value: 'Retrieves exact error codes and runbook steps using hybrid BM25 + dense search without hallucinating commands.',
    docs: 'Runbooks, Incident Postmortems, Architecture Docs, API Specs',
  },
  {
    id: 'healthcare',
    label: 'Healthcare Admin',
    badge: 'Platform Ready',
    question: 'Which pre-authorization forms are required for outpatient diagnostics?',
    value: 'Keeps department documents isolated per tenant workspace while ensuring every policy claim maps back to an approved source.',
    docs: 'Admin SOPs, Billing Policies, Compliance Checklists',
  },
];

const ENGINEERING_PROOF = [
  { value: '22 / 22', label: 'Backend Pytest Passed', sub: 'Auth, RBAC, isolation & E2E RAG' },
  { value: '6 / 6', label: 'Vitest + RTL Passed', sub: 'Demo UI, error boundary & auth gate' },
  { value: '8 / 8', label: 'Playwright E2E Passed', sub: 'Desktop, tablet & mobile Chromium' },
  { value: '0', label: 'npm Vulnerabilities', sub: 'Vite 8 + Vitest 5 audited clean' },
  { value: '349 kB', label: 'Initial Landing JS', sub: '−60.9% from original 893 kB' },
  { value: '1.15s', label: 'Production Build', sub: 'Code-split Rolldown bundle' },
];

const CountUp: React.FC<{ target: number; decimals?: number; suffix?: string }> = ({
  target,
  decimals = 0,
  suffix = '',
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const [val, setVal] = useState(0);

  useEffect(() => {
    if (!inView) return;
    if (target === 0) {
      setVal(0);
      return;
    }
    const start = performance.now();
    const duration = 1200;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // easeOutExpo
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      setVal(target * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, target]);

  return (
    <div ref={ref} className="landing-metric-val">
      {val.toFixed(decimals)}
      {suffix}
    </div>
  );
};

export const LandingPage: React.FC<LandingPageProps> = ({
  onSignIn,
  onCreateAccount,
  theme,
  onToggleTheme,
}) => {
  const [activeUseCase, setActiveUseCase] = useState(USE_CASES[0].id);
  const [navScrolled, setNavScrolled] = useState(false);
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 160, damping: 28, restDelta: 0.001 });
  const currentUseCase = USE_CASES.find((u) => u.id === activeUseCase) || USE_CASES[0];

  useEffect(() => {
    const onScroll = () => setNavScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="landing-shell">
      <div className="landing-fixed-bg" aria-hidden="true">
        <div className="hero-bg-grid" />
        <NeuralCanvas />
        <div className="aurora-orb aurora-orb-1" />
        <div className="aurora-orb aurora-orb-2" />
        <div className="aurora-orb aurora-orb-3" />
        <div className="hero-pulse-ring hero-pulse-ring-1" />
        <div className="hero-pulse-ring hero-pulse-ring-2" />
        <span className="hero-beam hero-beam-1" />
        <span className="hero-beam hero-beam-2" />
        <span className="hero-glass-shape hero-glass-shape-1" />
        <span className="hero-glass-shape hero-glass-shape-2" />
      </div>
      <motion.div className="scroll-progress" style={{ scaleX }} />
      {/* Top Navbar */}
      <motion.header
        className={`landing-nav ${navScrolled ? 'scrolled' : ''}`}
        initial={{ y: -24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="landing-nav-inner">
          <div className="flex-row" style={{ gap: 12 }}>
            <motion.div
              className="brand-mark nav-brand-mark"
              whileHover={{ rotate: 10, scale: 1.1 }}
              transition={{ type: 'spring', stiffness: 380, damping: 18 }}
            >
              C
            </motion.div>
            <div>
              <div className="flex-row" style={{ gap: 8 }}>
                <span className="nav-brand-title">ContextOS</span>
                <span className="live-blink-badge">
                  <span className="live-blink-dot" /> LIVE
                </span>
              </div>
              <div className="nav-brand-sub">Enterprise Intelligence</div>
            </div>
          </div>

          <nav className="landing-links">
            <a href="#features">Features</a>
            <a href="#how-it-works">How It Works</a>
            <a href="#benchmarks">Benchmarks</a>
            <a href="#security">Security</a>
          </nav>

          <div className="flex-row" style={{ gap: 10 }}>
            <button
              className="btn btn-ghost btn-icon"
              onClick={onToggleTheme}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              style={{ width: 40, height: 40 }}
            >
              {theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}
            </button>
            <button className="btn btn-secondary nav-signin-btn" onClick={onSignIn}>
              Sign In
            </button>
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.96 }}
              className="btn btn-primary nav-cta-btn"
              onClick={onCreateAccount}
            >
              Create Account <ArrowRight size={15} />
            </motion.button>
          </div>
        </div>
      </motion.header>

      {/* Hero Section */}
      <section className="landing-hero">

        <div className="landing-container landing-hero-grid">
          <motion.div
            initial={{ opacity: 0, y: 26 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          >
            <motion.span
              className="badge badge-primary"
              style={{ padding: '5px 12px', fontSize: 12 }}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.1, duration: 0.4 }}
            >
              <Sparkles size={13} /> Powered by Live Gemini AI + Hybrid RAG
            </motion.span>

            <motion.h1
              className="landing-h1"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.16, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            >
              Stop searching across scattered documents.{' '}
              <span className="gradient-text">Make decisions with verified evidence.</span>
            </motion.h1>

            <motion.p
              className="landing-lead"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.26, duration: 0.55 }}
            >
              ContextOS transforms enterprise documents and business data into verified, citation-backed answers,
              intelligent document comparisons, conflict detection, and approval-ready workflows—helping teams make
              informed decisions with confidence.
            </motion.p>

            <motion.div
              className="flex-row flex-wrap mt-4"
              style={{ gap: 12 }}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.36, duration: 0.5 }}
            >
              <motion.button
                whileHover={{ scale: 1.03, y: -1 }}
                whileTap={{ scale: 0.97 }}
                className="btn btn-primary"
                style={{ padding: '12px 24px', fontSize: 14 }}
                onClick={onCreateAccount}
              >
                Get Started Free <ArrowRight size={16} />
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.02, y: -1 }}
                whileTap={{ scale: 0.98 }}
                className="btn btn-secondary"
                style={{ padding: '12px 24px', fontSize: 14 }}
                onClick={onSignIn}
              >
                Sign In to Workspace
              </motion.button>
            </motion.div>

            <motion.div
              className="flex-row flex-wrap mt-4"
              style={{ gap: 16, fontSize: 12.5, color: 'var(--text-muted)' }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.5, duration: 0.5 }}
            >
              <span className="flex-row" style={{ gap: 5 }}><CheckCircle2 size={14} color="var(--success)" /> Zero hallucination guardrails</span>
              <span className="flex-row" style={{ gap: 5 }}><CheckCircle2 size={14} color="var(--success)" /> Google Sign-In live</span>
              <span className="flex-row" style={{ gap: 5 }}><CheckCircle2 size={14} color="var(--success)" /> Multi-tenant isolation</span>
            </motion.div>
          </motion.div>

          {/* Interactive Live RAG Product Demonstration */}
          <motion.div
            initial={{ opacity: 0, y: 30, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ delay: 0.25, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          >
            <InteractiveRagDemo />
          </motion.div>
        </div>
      </section>

      {/* Animated CountUp Metrics Strip */}
      <section id="benchmarks" className="landing-metrics">
        <div className="landing-container">
          <div className="grid-4">
            {[
              { target: 152, decimals: 0, suffix: '', label: 'Demo PDF Pages Indexed', bar: 100, color: 'var(--primary)' },
              { target: 77.8, decimals: 1, suffix: '%', label: 'Duplicate Clones Collapsed (736 / 946)', bar: 77.8, color: '#0284c7' },
              { target: 100, decimals: 0, suffix: '%', label: 'Recall@5 & Groundedness', bar: 100, color: 'var(--success)' },
              { target: 0, decimals: 0, suffix: '%', label: 'Unsupported Answer Rate', bar: 2, color: 'var(--success)' },
            ].map((m, idx) => (
              <div key={m.label} className="landing-metric-item">
                <CountUp target={m.target} decimals={m.decimals} suffix={m.suffix} />
                <div className="text-sm text-muted">{m.label}</div>
                <div className="bench-bar-track">
                  <motion.div
                    className="bench-bar-fill"
                    initial={{ scaleX: 0 }}
                    whileInView={{ scaleX: m.bar / 100 }}
                    viewport={{ once: true, amount: 0.4 }}
                    transition={{ delay: 0.15 + idx * 0.08, duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                    style={{ background: m.color }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted" style={{ textAlign: 'center', marginTop: 12 }}>
            Measured on the 6 FinBase demo policy PDFs using the 22-question verified evaluation dataset (<span className="mono">eval/datasets/finbase_eval_v1.json</span>). Actual results vary by corpus.
          </p>
        </div>
      </section>

      {/* Infinite Marquee Capability Ticker */}
      <div className="marquee-band" aria-hidden="true">
        <div className="marquee-track">
          {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, i) => (
            <span key={i} className="marquee-item">
              <span className="marquee-dot" />
              {item}
            </span>
          ))}
        </div>
      </div>

      {/* Features with Scroll-Reveal Stagger & 3D Tilt Spotlight */}
      <section id="features" className="landing-section">
        <div className="landing-container">
          <motion.div
            style={{ textAlign: 'center', maxWidth: 620, margin: '0 auto 38px' }}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.5 }}
          >
            <span className="badge badge-primary">Platform Capabilities</span>
            <h2 className="landing-h2 mt-2">Built for verified enterprise knowledge</h2>
            <p className="text-muted mt-2">
              Everything required for reliable enterprise knowledge intelligence — an intelligent, modular platform for understanding business documents, discovering insights, and supporting informed decisions.
            </p>
          </motion.div>
          <div className="grid-3">
            {FEATURES.map((f, idx) => (
              <motion.div
                key={f.title}
                initial={{ opacity: 0, y: 26 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ delay: idx * 0.06, duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
              >
                <TiltCard className="card feature-card-saas" maxTilt={4} style={{ height: '100%' }}>
                  <div className="kpi-icon feature-card-icon" style={{ background: f.tint, color: f.ink, width: 42, height: 42, borderRadius: 11 }}>
                    {f.icon}
                  </div>
                  <h3 style={{ fontSize: 15.5, fontWeight: 700, marginTop: 14 }}>{f.title}</h3>
                  <p className="text-muted text-sm mt-2" style={{ lineHeight: 1.6 }}>{f.desc}</p>
                </TiltCard>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works with Animated Connector */}
      <section id="how-it-works" className="landing-section landing-section-tint">
        <div className="landing-container">
          <motion.div
            style={{ textAlign: 'center', maxWidth: 600, margin: '0 auto 38px' }}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.5 }}
          >
            <span className="badge badge-info"><Zap size={12} /> How It Works</span>
            <h2 className="landing-h2 mt-2">From raw PDFs to verified answers in 4 steps</h2>
          </motion.div>
          <AnimatedPipeline />
          <div className="grid-4" style={{ marginTop: 12 }}>
            {STEPS.map((s, idx) => (
              <motion.div
                key={s.num}
                className="card card-interactive"
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ delay: idx * 0.08, duration: 0.45 }}
              >
                <div className="mono font-bold" style={{ fontSize: 28, color: 'var(--primary)', opacity: 0.5, lineHeight: 1 }}>
                  {s.num}
                </div>
                <h3 style={{ fontSize: 15.5, fontWeight: 700, marginTop: 10 }}>{s.title}</h3>
                <p className="text-muted text-sm mt-2" style={{ lineHeight: 1.6 }}>{s.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Enterprise Use-Case Switcher (Reusable Across Teams) */}
      <section className="landing-section">
        <div className="landing-container">
          <motion.div
            style={{ textAlign: 'center', maxWidth: 660, margin: '0 auto 30px' }}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.5 }}
          >
            <span className="badge badge-primary">Reusable Architecture</span>
            <h2 className="landing-h2 mt-2">One platform. Every document-heavy team.</h2>
            <p className="text-muted mt-2">
              FinBase is the live demonstration dataset — swap in your own policies, contracts, or runbooks without rewriting the pipeline.
            </p>
          </motion.div>

          <div className="flex-row flex-wrap" style={{ justifyContent: 'center', gap: 8, marginBottom: 22 }}>
            {USE_CASES.map((uc) => (
              <button
                key={uc.id}
                type="button"
                className={`dash-style-pill ${activeUseCase === uc.id ? 'active' : ''}`}
                onClick={() => setActiveUseCase(uc.id)}
              >
                {uc.label}
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={currentUseCase.id}
              className="card proof-runner-card"
              style={{ maxWidth: 880, margin: '0 auto', padding: '26px 28px' }}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.28 }}
            >
              <div className="flex-between flex-wrap" style={{ gap: 10 }}>
                <h3 style={{ fontSize: 19, fontWeight: 800 }}>{currentUseCase.label}</h3>
                <span className={`badge ${currentUseCase.id === 'fintech' ? 'badge-success' : 'badge-info'}`}>
                  {currentUseCase.badge}
                </span>
              </div>
              <div
                className="mt-3"
                style={{
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  borderRadius: 11,
                  padding: '12px 15px',
                  fontSize: 13.5,
                }}
              >
                <span className="text-xs font-bold text-muted" style={{ display: 'block', marginBottom: 3 }}>
                  EXAMPLE QUESTION
                </span>
                <strong>“{currentUseCase.question}”</strong>
              </div>
              <p className="text-secondary text-sm mt-3" style={{ lineHeight: 1.65 }}>
                {currentUseCase.value}
              </p>
              <div className="text-xs text-muted mt-3 mono">
                Supported knowledge types: {currentUseCase.docs}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      {/* Reverse Running Tech-Stack Marquee */}
      <div className="marquee-band" aria-hidden="true">
        <div className="marquee-track marquee-track-reverse">
          {[...STACK_TICKER, ...STACK_TICKER].map((item, i) => (
            <span key={i} className="marquee-item">
              <span className="marquee-dot" style={{ background: '#06b6d4' }} />
              {item}
            </span>
          ))}
        </div>
      </div>

      {/* Verified Engineering & Quality Scorecard (Real Measured Results) */}
      <section className="landing-section landing-section-tint">
        <div className="landing-container">
          <motion.div
            style={{ textAlign: 'center', maxWidth: 640, margin: '0 auto 34px' }}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.5 }}
          >
            <span className="badge badge-success"><ShieldCheck size={12} /> Verified Engineering Proof</span>
            <h2 className="landing-h2 mt-2">Built, tested & audited end-to-end</h2>
            <p className="text-muted mt-2">
              Every metric below comes from real automated test runs, security audits, and production builds in this repository.
            </p>
          </motion.div>
          <div className="grid-3">
            {ENGINEERING_PROOF.map((m, idx) => (
              <motion.div
                key={m.label}
                className="card card-interactive proof-runner-card"
                initial={{ opacity: 0, y: 22 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ delay: idx * 0.06, duration: 0.42 }}
              >
                <div className="mono font-bold" style={{ fontSize: 30, color: 'var(--primary)', lineHeight: 1.1 }}>
                  {m.value}
                </div>
                <div className="font-bold mt-2" style={{ fontSize: 15 }}>{m.label}</div>
                <div className="text-xs text-muted mt-1">{m.sub}</div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Security CTA Banner — Frosted Glass */}
      <section id="security" className="landing-section">
        <div className="landing-container">
          <motion.div
            className="cta-glass-card"
            initial={{ opacity: 0, scale: 0.97, y: 20 }}
            whileInView={{ opacity: 1, scale: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="cta-glass-orb cta-glass-orb-1" aria-hidden="true" />
            <span className="cta-glass-orb cta-glass-orb-2" aria-hidden="true" />
            <div style={{ position: 'relative', zIndex: 2 }}>
              <motion.span
                className="badge badge-primary"
                style={{ padding: '6px 14px', fontSize: 12 }}
                initial={{ opacity: 0, scale: 0.88 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true, amount: 0.5 }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              >
                <Lock size={12} /> Enterprise Security & Isolation
              </motion.span>
              <h2 className="cta-glass-title">
                Bring Your Enterprise Knowledge Together.
              </h2>
              <p className="cta-glass-desc">
                Connect your documents, discover insights, and make decisions backed by verifiable evidence.
              </p>
              <div className="flex-row flex-wrap" style={{ justifyContent: 'center', gap: 18, marginBottom: 22, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {['Tenant-isolated workspaces', 'JWT + Google OAuth 2.0', 'Immutable audit trail'].map((item, idx) => (
                  <motion.span
                    key={item}
                    className="flex-row"
                    style={{ gap: 6 }}
                    initial={{ opacity: 0, y: 8 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.5 }}
                    transition={{ delay: 0.14 + idx * 0.1, duration: 0.4 }}
                  >
                    <CheckCircle2 size={14} color="var(--success)" /> {item}
                  </motion.span>
                ))}
              </div>
              <div className="flex-row" style={{ justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
                <motion.button
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.96 }}
                  className="btn btn-primary"
                  style={{ padding: '12px 24px', fontSize: 14 }}
                  onClick={onCreateAccount}
                >
                  Create Account <ArrowRight size={15} />
                </motion.button>
                <motion.button
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.96 }}
                  className="btn btn-secondary"
                  style={{
                    padding: '12px 24px',
                    fontSize: 14,
                    background: 'color-mix(in srgb, var(--surface) 70%, transparent)',
                    backdropFilter: 'blur(8px)',
                  }}
                  onClick={onSignIn}
                >
                  Sign In
                </motion.button>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="landing-container flex-between flex-wrap">
          <div className="flex-row" style={{ gap: 8 }}>
            <Activity size={15} color="var(--primary)" />
            <span className="text-sm font-semibold">ContextOS — Enterprise Knowledge & Intelligence Platform</span>
          </div>
          <span className="text-xs text-muted">
            © 2026 Lokeshwar Menati. All rights reserved. · ARTH AI/ML Engineering Assignment
          </span>
        </div>
      </footer>
    </div>
  );
};
