import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Logo } from '../../components/Icons.jsx';
import { Backdrop, LiquidScene } from '../../components/Liquid.jsx';
import { useAuth } from '../../lib/auth.jsx';

function AuthShell({ title, subtitle, children }) {
  return (
    <div className="auth-page">
      <div className="auth-art">
        <Backdrop drop={false} />
        <LiquidScene scene="hero" />
        <Link to="/" style={{ position: 'absolute', top: 40, left: 48 }}><Logo /></Link>
        <div className="stack" style={{ maxWidth: 460 }}>
          <h2 style={{ fontSize: 44, fontWeight: 700 }}>Build with voice AI in minutes.</h2>
          <p className="lead">Speech-to-text, text-to-speech, voice agents and intelligence — with $200 in free credit and no credit card.</p>
        </div>
      </div>
      <div className="auth-form">
        <div style={{ width: 'min(400px, 100%)' }} className="stack">
          <Link to="/" className="only-mobile"><Logo /></Link>
          <h1 style={{ fontSize: 30 }}>{title}</h1>
          <p className="muted">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

const safeNext = (next) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/console');

export function Login() {
  const { user, login } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={safeNext(params.get('next'))} replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(form.email, form.password);
      nav(safeNext(params.get('next')), { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Welcome back" subtitle="Log in to your Cuegram console.">
      <form className="stack" onSubmit={submit}>
        <label className="field"><span>Email</span><input className="input" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
        <label className="field"><span>Password</span><input className="input" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
        {error && <p className="error-text">{error}</p>}
        <button className="btn btn-primary btn-lg" disabled={busy}>Log in</button>
        <p className="muted center">New to Cuegram? <Link className="accent" to={`/signup${params.get('next') ? `?next=${encodeURIComponent(params.get('next'))}` : ''}`}>Create an account</Link></p>
      </form>
    </AuthShell>
  );
}

export function Signup() {
  const { user, signup } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [form, setForm] = useState({ name: '', email: params.get('email') || '', company: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={safeNext(params.get('next'))} replace />;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await signup(form);
      nav(params.get('next') ? safeNext(params.get('next')) : `/project/${r.projectId}`, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Create your account" subtitle="Start with $200 in free credit. No credit card required.">
      <form className="stack" onSubmit={submit}>
        <label className="field"><span>Full name</span><input className="input" autoComplete="name" required value={form.name} onChange={set('name')} /></label>
        <label className="field"><span>Work email</span><input className="input" type="email" autoComplete="email" required value={form.email} onChange={set('email')} /></label>
        <label className="field"><span>Company <span className="muted">(optional)</span></span><input className="input" autoComplete="organization" value={form.company} onChange={set('company')} /></label>
        <label className="field"><span>Password</span><input className="input" type="password" autoComplete="new-password" minLength={8} required value={form.password} onChange={set('password')} /><span className="hint">At least 8 characters.</span></label>
        {error && <p className="error-text">{error}</p>}
        <button className="btn btn-primary btn-lg" disabled={busy}>Sign up free</button>
        <p className="muted center">Already have an account? <Link className="accent" to="/login">Log in</Link></p>
      </form>
    </AuthShell>
  );
}
