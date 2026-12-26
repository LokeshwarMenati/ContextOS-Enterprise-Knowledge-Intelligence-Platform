import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Database,
  FileText,
  Filter,
  GitMerge,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

const STAGES = [
  { id: 0, label: '6 PDFs', sub: '152 pages', icon: <FileText size={18} />, color: '#4f46e5' },
  { id: 1, label: 'Clean & Unwrap', sub: '■ → ₹ fixed', icon: <Filter size={18} />, color: '#0284c7' },
  { id: 2, label: 'Deduplicate', sub: '946 → 210', icon: <GitMerge size={18} />, color: '#7c3aed' },
  { id: 3, label: 'ChromaDB', sub: '384-dim', icon: <Database size={18} />, color: '#059669' },
  { id: 4, label: 'Gemini AI', sub: 'Live LLM', icon: <Sparkles size={18} />, color: '#d97706' },
  { id: 5, label: 'Verified UI', sub: '[1] [2] cites', icon: <ShieldCheck size={18} />, color: '#10b981' },
];

export const AnimatedPipeline: React.FC = () => {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setActive((prev) => (prev + 1) % STAGES.length);
    }, 1150);
    return () => clearInterval(id);
  }, []);

  return (
    <div
      className="card"
      style={{
        padding: '26px 24px',
        marginBottom: 26,
        background: 'var(--surface)',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      <div className="flex-between mb-3" style={{ flexWrap: 'wrap' }}>
        <div className="flex-row" style={{ gap: 8 }}>
          <span className="pulse-dot" />
          <span className="text-xs font-bold" style={{ letterSpacing: '0.06em' }}>
            LIVE RAG DATA PIPELINE
          </span>
        </div>
        <span className="badge badge-primary mono">
          Stage {active + 1}/{STAGES.length}: {STAGES[active].label}
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
          gap: 12,
          position: 'relative',
          alignItems: 'center',
        }}
      >
        {/* Animated traveling progress track */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '6%',
            right: '6%',
            top: 28,
            height: 3,
            background: 'var(--border)',
            borderRadius: 999,
            zIndex: 0,
            overflow: 'hidden',
          }}
        >
          <motion.div
            style={{
              height: '100%',
              background: 'linear-gradient(90deg, #4f46e5, #06b6d4, #10b981)',
              borderRadius: 999,
            }}
            animate={{ width: `${(active / (STAGES.length - 1)) * 100}%` }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>

        {STAGES.map((st, idx) => {
          const isCurrent = idx === active;
          const isPassed = idx < active;
          return (
            <motion.div
              key={st.id}
              onClick={() => setActive(idx)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                cursor: 'pointer',
                position: 'relative',
                zIndex: 1,
              }}
              animate={{
                scale: isCurrent ? 1.09 : 1,
                y: isCurrent ? -4 : 0,
              }}
              transition={{ type: 'spring', stiffness: 360, damping: 22 }}
            >
              <motion.div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 16,
                  display: 'grid',
                  placeItems: 'center',
                  border: `2px solid ${isCurrent || isPassed ? st.color : 'var(--border)'}`,
                  background: isCurrent ? st.color : 'var(--surface)',
                  color: isCurrent ? '#fff' : isPassed ? st.color : 'var(--text-muted)',
                  boxShadow: isCurrent ? `0 10px 26px ${st.color}55` : 'var(--shadow-xs)',
                }}
                animate={{
                  rotate: isCurrent ? [0, -4, 4, 0] : 0,
                }}
                transition={{ duration: 0.45 }}
              >
                {st.icon}
              </motion.div>
              <div
                className="font-bold text-xs mt-2"
                style={{ color: isCurrent ? st.color : 'var(--text)' }}
              >
                {st.label}
              </div>
              <div className="mono text-xs text-muted" style={{ fontSize: 10.5 }}>
                {st.sub}
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};
