import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProject } from './ConsoleApp.jsx';
import { useAuth } from '../../lib/auth.jsx';
import { api } from '../../lib/api.js';
import { useAsync, Confirm, CopyButton, Spinner, useToast } from '../../components/ui.jsx';
import { IconTrash } from '../../components/Icons.jsx';
import { date } from '../../lib/format.js';

export default function Team() {
  const { project, reload } = useProject();
  const { user, refresh } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const team = useAsync(() => api(`/projects/${project.id}/members`), [project.id]);
  const isAdmin = project.role !== 'member';
  const isOwner = project.role === 'owner';
  const [settings, setSettings] = useState({ name: project.name, company: project.company || '' });
  const [invite, setInvite] = useState({ email: '', role: 'member' });
  const [lastLink, setLastLink] = useState('');
  const [confirm, setConfirm] = useState(null);

  async function saveSettings(e) {
    e.preventDefault();
    try {
      await api(`/projects/${project.id}`, { method: 'PATCH', body: settings });
      await Promise.all([reload(), refresh()]);
      toast('Project updated', 'success');
    } catch (err) { toast(err.message, 'error'); }
  }

  async function sendInvite(e) {
    e.preventDefault();
    try {
      const { token } = await api(`/projects/${project.id}/invites`, { method: 'POST', body: invite });
      setLastLink(`${location.origin}/invite/${token}`);
      setInvite({ email: '', role: 'member' });
      team.reload();
    } catch (err) { toast(err.message, 'error'); }
  }

  async function changeRole(uid, role) {
    try {
      await api(`/projects/${project.id}/members/${uid}`, { method: 'PATCH', body: { role } });
      team.reload();
      toast('Role updated', 'success');
    } catch (err) { toast(err.message, 'error'); }
  }

  return (
    <div className="page stack" style={{ gap: 24 }}>
      <div className="stack-sm"><h1 className="page-title">Project &amp; Team</h1><p className="muted">Settings and people with access to {project.name}.</p></div>

      <div className="card stack">
        <h3 style={{ fontSize: 18 }}>Project settings</h3>
        <form className="grid-2" onSubmit={saveSettings}>
          <label className="field"><span>Project name</span><input className="input" disabled={!isAdmin} value={settings.name} onChange={(e) => setSettings({ ...settings, name: e.target.value })} /></label>
          <label className="field"><span>Company</span><input className="input" disabled={!isAdmin} value={settings.company} onChange={(e) => setSettings({ ...settings, company: e.target.value })} /></label>
          <div className="field"><span>Project ID</span><div className="row mono muted">{project.id}<CopyButton text={project.id} className="icon-btn" /></div></div>
          {isAdmin && <div style={{ alignSelf: 'end', justifySelf: 'end' }}><button className="btn btn-primary">Save changes</button></div>}
        </form>
      </div>

      <div className="card stack">
        <div className="row-between"><h3 style={{ fontSize: 18 }}>Members</h3><span className="muted">{team.data?.members.length ?? ''} people</span></div>
        {team.loading ? <Spinner /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th><th /></tr></thead>
              <tbody>
                {team.data.members.map((m) => (
                  <tr key={m.id}>
                    <td><strong>{m.name}</strong>{m.id === user.id && <span className="badge" style={{ marginLeft: 8 }}>You</span>}</td>
                    <td className="muted">{m.email}</td>
                    <td>
                      {isAdmin && m.id !== user.id && (isOwner || m.role !== 'owner') ? (
                        <select className="select" style={{ width: 130, height: 34 }} value={m.role} onChange={(e) => changeRole(m.id, e.target.value)} aria-label={`Role for ${m.name}`}>
                          <option value="member">member</option><option value="admin">admin</option>{isOwner && <option value="owner">owner</option>}
                        </select>
                      ) : <span className="badge">{m.role}</span>}
                    </td>
                    <td className="muted">{date(m.created_at)}</td>
                    <td>{isAdmin && m.id !== user.id && (isOwner || m.role !== 'owner') && (
                      <button className="icon-btn" aria-label={`Remove ${m.name}`} onClick={() => setConfirm({ title: `Remove ${m.name}?`, message: 'They will lose access to this project immediately.', label: 'Remove', run: async () => { await api(`/projects/${project.id}/members/${m.id}`, { method: 'DELETE' }); team.reload(); } })}><IconTrash size={18} /></button>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isAdmin && (
        <div className="card stack">
          <h3 style={{ fontSize: 18 }}>Invite people</h3>
          <p className="muted" style={{ fontSize: 14 }}>Invites create a link you share with your teammate. They join by opening the link and logging in or signing up with the invited email.</p>
          <form className="row wrap" onSubmit={sendInvite}>
            <input className="input grow" style={{ minWidth: 220 }} type="email" required placeholder="teammate@company.com" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} aria-label="Email" />
            <select className="select" style={{ width: 140 }} value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })} aria-label="Role">
              <option value="member">member</option><option value="admin">admin</option>{isOwner && <option value="owner">owner</option>}
            </select>
            <button className="btn btn-primary">Create invite</button>
          </form>
          {lastLink && <div className="secret-box"><span className="grow">{lastLink}</span><CopyButton text={lastLink} label="Copy link" /></div>}
          {team.data?.invites.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Pending invite</th><th>Role</th><th>Sent</th><th /></tr></thead>
                <tbody>{team.data.invites.map((i) => (
                  <tr key={i.id}>
                    <td>{i.email}</td><td><span className="badge">{i.role}</span></td><td className="muted">{date(i.created_at)}</td>
                    <td className="row" style={{ justifyContent: 'flex-end' }}>
                      <CopyButton text={`${location.origin}/invite/${i.token}`} label="Link" />
                      <button className="icon-btn" aria-label="Revoke invite" onClick={async () => { await api(`/projects/${project.id}/invites/${i.id}`, { method: 'DELETE' }); team.reload(); }}><IconTrash size={18} /></button>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="card stack" style={{ borderColor: 'rgba(248,113,113,0.35)' }}>
        <h3 style={{ fontSize: 18 }}>Danger zone</h3>
        <div className="row wrap">
          <button className="btn btn-danger" onClick={() => setConfirm({ title: 'Leave project?', message: 'You will lose access unless someone invites you again.', label: 'Leave project', run: async () => { await api(`/projects/${project.id}/leave`, { method: 'POST', body: {} }); await refresh(); nav('/console'); } })}>Leave project</button>
          {isOwner && <button className="btn btn-danger" onClick={() => setConfirm({ title: 'Delete project?', message: 'This permanently deletes the project, its API keys, usage history and credit. This cannot be undone.', label: 'Delete project', run: async () => { await api(`/projects/${project.id}`, { method: 'DELETE' }); await refresh(); nav('/console'); } })}>Delete project</button>}
        </div>
      </div>

      {confirm && <Confirm title={confirm.title} message={confirm.message} confirmLabel={confirm.label} danger onClose={() => setConfirm(null)}
        onConfirm={async () => { try { await confirm.run(); } catch (e) { toast(e.message, 'error'); } }} />}
    </div>
  );
}
