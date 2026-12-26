import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { apiRequest, setToken } from '../api';
import { UserInfo } from '../types';
import { ArrowLeft, CheckCircle2, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { NeuralCanvas } from '../components/NeuralCanvas';

declare global {
  interface Window {
    google?: any;
  }
}

let googleInitializedForClientId: string | null = null;
let latestGoogleCredentialHandler: ((cred: string) => void) | null = null;

interface AuthScreenProps {
  initialMode: 'login' | 'register';
  onAuth: (u: UserInfo) => void;
  onBack: () => void;
}

const TRUST_ITEMS = [
  'Hybrid Dense + BM25 + Live Gemini AI',
  'Strict citation verification & refusal gates',
  'Tenant-isolated ChromaDB workspaces & RBAC',
];

export const AuthScreen: React.FC<AuthScreenProps> = ({ initialMode, onAuth, onBack }) => {
  const [isRegister, setIsRegister] = useState(initialMode === 'register');
  const [email, setEmail] = useState(initialMode === 'register' ? '' : 'admin@finbase.local');
  const [password, setPassword] = useState(initialMode === 'register' ? '' : 'ChangeMe123!');
  const [fullName, setFullName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [googleCfg, setGoogleCfg] = useState<{ google_enabled: boolean; google_client_id: string }>({
    google_enabled: false,
    google_client_id: '',
  });
  const googleBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsRegister(initialMode === 'register');
    setErr('');
    setInfo('');
  }, [initialMode]);

  useEffect(() => {
    apiRequest('/api/v1/auth/config')
      .then(setGoogleCfg)
      .catch(() => {});
  }, []);

  useEffect(() => {
    latestGoogleCredentialHandler = async (credential: string) => {
      setErr('');
      setBusy(true);
      try {
        const res = await apiRequest('/api/v1/auth/google', {
          method: 'POST',
          body: JSON.stringify({
            credential,
            workspace_name: isRegister ? workspaceName : '',
          }),
        });
        setToken(res.access_token);
        onAuth(res.user);
      } catch (ex: any) {
        setErr(ex.message);
      } finally {
        setBusy(false);
      }
    };
  }, [isRegister, workspaceName, onAuth]);

  useEffect(() => {
    if (!googleCfg.google_enabled || !googleCfg.google_client_id || !googleBtnRef.current) return;
    const initGoogle = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      if (googleInitializedForClientId !== googleCfg.google_client_id) {
        window.google.accounts.id.initialize({
          client_id: googleCfg.google_client_id,
          callback: (response: { credential: string }) => {
            latestGoogleCredentialHandler?.(response.credential);
          },
        });
        googleInitializedForClientId = googleCfg.google_client_id;
      }
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 368,
        text: isRegister ? 'signup_with' : 'signin_with',
        shape: 'rectangular',
      });
    };
    initGoogle();
    const timer = setTimeout(initGoogle, 600);
    return () => clearTimeout(timer);
  }, [googleCfg, isRegister]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setInfo('');
    setBusy(true);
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
    } finally {
      setBusy(false);
    }
  };

  const handleGooglePlaceholderClick = () => {
    setInfo(
      'To enable live Google Sign-In, add GOOGLE_CLIENT_ID=... to .env and restart the backend.',
    );
  };

  return (
    <div className="auth-split">
      {/* Left Animated Brand Panel */}
      <motion.aside
        className="auth-brand-panel"
        initial={{ opacity: 0, x: -32 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="auth-orb auth-orb-1" />
        <div className="auth-orb auth-orb-2" />
        <NeuralCanvas />

        <div className="auth-brand-inner">
          <motion.button
            whileHover={{ x: -3 }}
            whileTap={{ scale: 0.96 }}
            className="btn btn-sm"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', alignSelf: 'flex-start', border: '1px solid rgba(255,255,255,0.18)' }}
            onClick={onBack}
          >
            <ArrowLeft size={14} /> Back to Home
          </motion.button>

          <div style={{ margin: 'auto 0' }}>
            <motion.div
              className="flex-row"
              style={{ gap: 14, marginBottom: 24 }}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12, duration: 0.5 }}
            >
              <motion.div
                className="brand-mark nav-brand-mark"
                whileHover={{ rotate: 10, scale: 1.08 }}
                transition={{ type: 'spring', stiffness: 360, damping: 18 }}
              >
                C
              </motion.div>
              <div>
                <div className="flex-row" style={{ gap: 8 }}>
                  <span style={{ color: '#fff', fontSize: 24, fontWeight: 800, letterSpacing: '-0.03em' }}>ContextOS</span>
                  <span className="live-blink-badge" style={{ background: 'rgba(16,185,129,0.2)', color: '#6ee7b7', borderColor: 'rgba(110,231,183,0.4)' }}>
                    <span className="live-blink-dot" /> LIVE
                  </span>
                </div>
                <div style={{ color: 'rgba(224,231,255,0.8)', fontSize: 12.5 }}>Enterprise Knowledge & Intelligence</div>
              </div>
            </motion.div>

            <motion.h2
              style={{ fontSize: 31, fontWeight: 800, lineHeight: 1.18, letterSpacing: '-0.03em', color: '#fff' }}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.55 }}
            >
              Verified answers across every policy, SOP, and dataset.
            </motion.h2>

            <div className="stack-sm mt-4" style={{ color: 'rgba(238,242,255,0.92)', fontSize: 14 }}>
              {TRUST_ITEMS.map((item, i) => (
                <motion.div
                  key={item}
                  className="flex-row"
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.32 + i * 0.1, duration: 0.4 }}
                >
                  <CheckCircle2 size={17} color="#6ee7b7" /> {item}
                </motion.div>
              ))}
            </div>

            <motion.div
              className="auth-glass-pill"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.65, duration: 0.45 }}
            >
              <span className="live-blink-dot" />
              <span>152 Pages Indexed</span>
              <span style={{ opacity: 0.45 }}>•</span>
              <span>100% Recall@5</span>
              <span style={{ opacity: 0.45 }}>•</span>
              <span>Gemini Live</span>
            </motion.div>
          </div>

          <div className="flex-row text-xs" style={{ color: 'rgba(224,231,255,0.78)', gap: 8 }}>
            <ShieldCheck size={14} /> Protected with JWT + bcrypt & Google OAuth 2.0
          </div>
        </div>
      </motion.aside>

      {/* Right Animated Form Panel */}
      <main className="auth-form-panel">
        <motion.div
          className="card auth-card-animated"
          style={{ width: '100%', maxWidth: 436, padding: 32 }}
          initial={{ opacity: 0, y: 28, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={isRegister ? 'reg-head' : 'log-head'}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <div className="flex-row" style={{ gap: 6, marginBottom: 8 }}>
                <span className="badge badge-primary">
                  <Sparkles size={11} /> {isRegister ? 'New Workspace' : 'Welcome Back'}
                </span>
                <span className="live-blink-badge" style={{ padding: '2px 8px', fontSize: 10 }}>
                  <span className="live-blink-dot" /> READY
                </span>
              </div>
              <h1 style={{ fontSize: 23, fontWeight: 800, letterSpacing: '-0.025em' }}>
                {isRegister ? 'Create your ContextOS account' : 'Sign in to ContextOS'}
              </h1>
              <p className="text-muted text-sm mt-1">
                {isRegister
                  ? 'Provision a private, tenant-isolated knowledge workspace.'
                  : 'Access your AI Assistant, Knowledge Base, and Evaluation Lab.'}
              </p>
            </motion.div>
          </AnimatePresence>

          {/* Google Sign-In Section */}
          <motion.div
            className="mt-4"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15, duration: 0.4 }}
          >
            {googleCfg.google_enabled ? (
              <div ref={googleBtnRef} style={{ display: 'flex', justifyContent: 'center' }} />
            ) : (
              <button
                type="button"
                className="google-btn"
                onClick={handleGooglePlaceholderClick}
              >
                <span>{isRegister ? 'Sign up with Google' : 'Continue with Google'}</span>
              </button>
            )}
          </motion.div>

          <div className="auth-divider"><span>or continue with email</span></div>

          {err && <div className="alert alert-danger mb-2">{err}</div>}
          {info && <div className="alert alert-info mb-2">{info}</div>}
          {googleCfg.google_enabled && window.location.hostname === '127.0.0.1' && (
            <div className="alert alert-warning mb-2" style={{ fontSize: 11.5 }}>
              Google Sign-In requires an authorized origin. If Google rejects <span className="mono">127.0.0.1</span>, open via{' '}
              <a href={window.location.href.replace('127.0.0.1', 'localhost')} style={{ color: 'inherit', fontWeight: 700 }}>
                localhost:5173
              </a>.
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.form
              key={isRegister ? 'reg-form' : 'log-form'}
              className="stack-sm"
              onSubmit={submit}
              initial={{ opacity: 0, x: isRegister ? 12 : -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: isRegister ? -12 : 12 }}
              transition={{ duration: 0.22 }}
            >
              {isRegister && (
                <>
                  <input className="input" placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
                  <input className="input" placeholder="Organization / Workspace Name" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} required />
                </>
              )}
              <input className="input" type="email" placeholder="Work Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <input className="input" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                className="btn btn-primary nav-cta-btn"
                style={{ marginTop: 6 }}
                type="submit"
                disabled={busy}
              >
                <Lock size={14} /> {busy ? 'Please wait...' : isRegister ? 'Create Account & Open Dashboard' : 'Sign In & Open Dashboard'}
              </motion.button>
            </motion.form>
          </AnimatePresence>

          {!isRegister && (
            <div className="alert alert-success mt-3" style={{ fontSize: 11.5 }}>
              <div>
                <strong>Demo Admin Credentials:</strong>{' '}
                <span className="mono">admin@finbase.local</span> / <span className="mono">ChangeMe123!</span>
              </div>
            </div>
          )}

          <div style={{ textAlign: 'center', marginTop: 18, fontSize: 13 }} className="text-muted">
            {isRegister ? 'Already have an account? ' : "Don't have an account? "}
            <button
              type="button"
              style={{ background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 700, cursor: 'pointer', fontSize: 13 }}
              onClick={() => {
                setIsRegister(!isRegister);
                setErr('');
                setInfo('');
              }}
            >
              {isRegister ? 'Sign In' : 'Create Account'}
            </button>
          </div>
        </motion.div>
      </main>
    </div>
  );
};
