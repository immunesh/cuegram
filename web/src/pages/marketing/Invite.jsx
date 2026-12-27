import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Backdrop, LiquidScene } from '../../components/Liquid.jsx';
import { useAuth } from '../../lib/auth.jsx';
import { useAsync, Spinner } from '../../components/ui.jsx';
import { Logo } from '../../components/Icons.jsx';

export default function Invite() {
  const { token } = useParams();
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const invite = useAsync(() => api(`/invites/${token}`), [token]);
  const [error, setError] = useState('');
  const next = `/invite/${token}`;

  async function accept() {
    setError('');
    try {
      const { projectId } = await api(`/invites/${token}/accept`, { method: 'POST', body: {} });
      await refresh();
      nav(`/project/${projectId}`);
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <div className="invite-page">
      <Backdrop />
      <LiquidScene scene="center" />
      <div className="card stack" style={{ width: 'min(460px, 100%)', textAlign: 'center', justifyItems: 'center' }}>
        <Logo />
        {invite.loading ? <Spinner /> : invite.error ? (
          <p className="error-text">{invite.error.message}</p>
        ) : invite.data.accepted_at ? (
          <>
            <p className="muted">This invite has been accepted{user ? ' — you can find the project in your project switcher' : ''}.</p>
            <Link className="btn btn-primary" to="/console">Open console</Link>
          </>
        ) : (
          <>
            <h2 style={{ fontSize: 24 }}>Join {invite.data.project}</h2>
            <p className="muted">You were invited as <strong style={{ color: 'var(--text)' }}>{invite.data.role}</strong> ({invite.data.email}).</p>
            {user ? (
              <button className="btn btn-primary btn-lg" onClick={accept}>Accept invite</button>
            ) : (
              <div className="row">
                <Link className="btn btn-outline" to={`/login?next=${encodeURIComponent(next)}`}>Log in</Link>
                <Link className="btn btn-primary" to={`/signup?email=${encodeURIComponent(invite.data.email)}&next=${encodeURIComponent(next)}`}>Create account</Link>
              </div>
            )}
            {error && <p className="error-text">{error}</p>}
          </>
        )}
      </div>
    </div>
  );
}
