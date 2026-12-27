import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useProject } from './ConsoleApp.jsx';
import { api } from '../../lib/api.js';
import { useAsync, Modal, Confirm, CopyButton, Spinner, useToast } from '../../components/ui.jsx';
import { IconKey, IconPlus, IconTrash } from '../../components/Icons.jsx';
import { ago, date } from '../../lib/format.js';

const ROLE_INFO = {
  member: 'Call speech APIs and read usage.',
  admin: 'Everything a member can do, plus manage API keys.',
  owner: 'Full access, including creating owner keys.',
};

export default function ApiKeys() {
  const { project, reload } = useProject();
  const [params, setParams] = useSearchParams();
  const keys = useAsync(() => api(`/projects/${project.id}/keys`), [project.id]);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const toast = useToast();
  const canManage = project.role !== 'member';

  useEffect(() => {
    if (params.get('create') && canManage) {
      setCreating(true);
      setParams({}, { replace: true });
    }
  }, [params, setParams, canManage]);

  return (
    <div className="page">
      <div className="page-head">
        <div className="stack-sm">
          <h1 className="page-title">API Keys</h1>
          <p className="muted">Keys authenticate requests to the Cuegram API for this project. Treat them like passwords.</p>
        </div>
        {canManage && <button className="btn btn-primary" onClick={() => setCreating(true)}><IconPlus size={18} /> Create a New API Key</button>}
      </div>
      {!canManage && <div className="notice warn" style={{ marginBottom: 16 }}>You are a member of this project. Ask an admin to create keys for you.</div>}

      {keys.loading ? <Spinner /> : keys.data?.keys.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Key</th><th>Role</th><th>Tags</th><th>Created</th><th>Last used</th><th>Expires</th><th /></tr></thead>
            <tbody>
              {keys.data.keys.map((k) => (
                <tr key={k.id}>
                  <td><strong>{k.comment}</strong>{k.created_by && <div className="muted" style={{ fontSize: 12 }}>by {k.created_by}</div>}</td>
                  <td className="mono muted">{k.hint}</td>
                  <td><span className={`badge ${k.role === 'owner' ? 'badge-violet' : k.role === 'admin' ? 'badge-amber' : ''}`}>{k.role}</span></td>
                  <td>{k.tags.length ? k.tags.map((t) => <span key={t} className="badge" style={{ marginRight: 4 }}>{t}</span>) : <span className="muted">—</span>}</td>
                  <td className="muted">{date(k.created_at)}</td>
                  <td className="muted">{ago(k.last_used_at)}</td>
                  <td className="muted">{k.expires_at ? date(k.expires_at) : 'Never'}</td>
                  <td>{canManage && <button className="icon-btn" aria-label={`Delete ${k.comment}`} onClick={() => setDeleting(k)}><IconTrash size={18} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card empty">
          <IconKey size={36} />
          <h3>No API keys yet</h3>
          <p>Create a key to start calling the API from your code.</p>
          {canManage && <button className="btn btn-primary" onClick={() => setCreating(true)}>Create API Key</button>}
        </div>
      )}

      {creating && <CreateKey project={project} onClose={() => setCreating(false)} onCreated={(k) => { setCreating(false); setCreated(k); keys.reload(); reload(); }} />}
      {created && (
        <Modal title="Your new API key" onClose={() => setCreated(null)} footer={<button className="btn btn-primary" onClick={() => setCreated(null)}>I've saved it</button>}>
          <div className="notice warn">Copy this key now. For your security it will not be shown again.</div>
          <div className="secret-box"><span className="grow">{created.key}</span><CopyButton text={created.key} label="Copy" /></div>
          <div className="stack-sm">
            <span className="label">Try it</span>
            <div className="secret-box" style={{ borderStyle: 'solid', borderColor: 'var(--border)' }}>
              <span className="grow">{`curl -X POST "${location.origin}/v1/speak" -H "Authorization: Token ${created.key}" -H "Content-Type: application/json" -d '{"text":"It works!"}' -o test.mp3`}</span>
            </div>
          </div>
        </Modal>
      )}
      {deleting && (
        <Confirm title="Delete API key?" danger confirmLabel="Delete key"
          message={`"${deleting.comment}" will stop working immediately. Applications using it will receive 401 errors.`}
          onClose={() => setDeleting(null)}
          onConfirm={async () => { await api(`/projects/${project.id}/keys/${deleting.id}`, { method: 'DELETE' }); toast('API key deleted', 'success'); keys.reload(); reload(); }} />
      )}
    </div>
  );
}

function CreateKey({ project, onClose, onCreated }) {
  const [form, setForm] = useState({ comment: '', role: 'member', tags: '', expires: 'never', date: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const roles = project.role === 'owner' ? ['member', 'admin', 'owner'] : ['member', 'admin'];

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const days = { '30': 30, '90': 90, '365': 365 }[form.expires];
    const expiresAt = days ? new Date(Date.now() + days * 864e5).toISOString() : form.expires === 'custom' ? form.date : null;
    try {
      const r = await api(`/projects/${project.id}/keys`, { method: 'POST', body: { comment: form.comment, role: form.role, tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean), expiresAt } });
      onCreated(r);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Create a new API key" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label className="field"><span>Name</span><input className="input" autoFocus required placeholder="e.g. Production backend" value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} /></label>
        <div className="field">
          <span>Permissions</span>
          {roles.map((r) => (
            <label key={r} className="check" style={{ padding: '6px 0' }}>
              <input type="radio" name="role" checked={form.role === r} onChange={() => setForm({ ...form, role: r })} />
              <span><strong style={{ textTransform: 'capitalize' }}>{r}</strong><div className="muted" style={{ fontSize: 13 }}>{ROLE_INFO[r]}</div></span>
            </label>
          ))}
        </div>
        <label className="field"><span>Tags <span className="muted">(optional, comma-separated)</span></span><input className="input" placeholder="prod, backend" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} /></label>
        <div className="grid-2">
          <label className="field"><span>Expiration</span>
            <select className="select" value={form.expires} onChange={(e) => setForm({ ...form, expires: e.target.value })}>
              <option value="never">Never</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option><option value="custom">Custom date</option>
            </select>
          </label>
          {form.expires === 'custom' && <label className="field"><span>Date</span><input className="input" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>}
        </div>
        {error && <p className="error-text">{error}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>Create Key</button>
        </div>
      </form>
    </Modal>
  );
}
