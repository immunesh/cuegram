import { useState } from 'react';
import { useAuth } from '../../lib/auth.jsx';
import { api } from '../../lib/api.js';
import { useToast } from '../../components/ui.jsx';

export default function Account() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [profile, setProfile] = useState({ name: user.name, company: user.company || '' });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });

  const save = async (body, done) => {
    try {
      await api('/me', { method: 'PATCH', body });
      await refresh();
      toast('Saved', 'success');
      done?.();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="page stack" style={{ gap: 24, maxWidth: 760 }}>
      <h1 className="page-title">Account settings</h1>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); save(profile); }}>
        <h3 style={{ fontSize: 18 }}>Profile</h3>
        <label className="field"><span>Email</span><input className="input" disabled value={user.email} /></label>
        <label className="field"><span>Name</span><input className="input" required value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></label>
        <label className="field"><span>Company</span><input className="input" value={profile.company} onChange={(e) => setProfile({ ...profile, company: e.target.value })} /></label>
        <button className="btn btn-primary" style={{ justifySelf: 'start' }}>Save profile</button>
      </form>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); save(pw, () => setPw({ currentPassword: '', newPassword: '' })); }}>
        <h3 style={{ fontSize: 18 }}>Change password</h3>
        <label className="field"><span>Current password</span><input className="input" type="password" autoComplete="current-password" required value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></label>
        <label className="field"><span>New password</span><input className="input" type="password" autoComplete="new-password" minLength={8} required value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></label>
        <button className="btn btn-primary" style={{ justifySelf: 'start' }}>Update password</button>
      </form>
    </div>
  );
}
