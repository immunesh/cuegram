import { useState } from 'react';
import { api } from '../../lib/api.js';
import { IconCheck } from '../../components/Icons.jsx';
import { Backdrop, LiquidScene } from '../../components/Liquid.jsx';

export default function Contact() {
  const [form, setForm] = useState({ name: '', email: '', company: '', use_case: 'Voice agents', message: '' });
  const [state, setState] = useState({ sent: false, error: '', busy: false });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setState({ ...state, busy: true, error: '' });
    try {
      await api('/contact', { method: 'POST', body: form });
      setState({ sent: true, error: '', busy: false });
    } catch (err) {
      setState({ sent: false, error: err.message, busy: false });
    }
  }

  return (
    <section className="page-hero contact-hero">
      <Backdrop />
      <LiquidScene scene="page" />
      <div className="hero-wrap grid-2" style={{ gap: 64 }}>
        <div className="stack" style={{ alignContent: 'start' }}>
          <span className="eyebrow">Contact sales</span>
          <h1 className="h-display" style={{ fontSize: 'clamp(36px, 5vw, 56px)' }}>Talk to the Cuegram team</h1>
          <p className="lead">Tell us about your use case — volume pricing, custom deployments, higher concurrency or a live demo.</p>
          <div className="stack-sm" style={{ marginTop: 12 }}>
            {['Volume discounts for high-usage applications', 'Dedicated deployments in your cloud or data center', 'Custom concurrency limits and SLAs', 'Help designing voice agents for your workflows'].map((t) => (
              <div key={t} className="row"><IconCheck size={18} style={{ color: 'var(--accent)' }} /><span className="text-2">{t}</span></div>
            ))}
          </div>
        </div>
        <div className="card">
          {state.sent ? (
            <div className="empty"><IconCheck size={36} style={{ color: 'var(--accent)' }} /><h3>Thanks — we'll be in touch.</h3><p>Your message was received.</p></div>
          ) : (
            <form className="stack" onSubmit={submit}>
              <div className="grid-2">
                <label className="field"><span>Name</span><input className="input" required value={form.name} onChange={set('name')} /></label>
                <label className="field"><span>Work email</span><input className="input" type="email" required value={form.email} onChange={set('email')} /></label>
              </div>
              <label className="field"><span>Company</span><input className="input" value={form.company} onChange={set('company')} /></label>
              <label className="field"><span>Use case</span>
                <select className="select" value={form.use_case} onChange={set('use_case')}>
                  {['Voice agents', 'Contact center analytics', 'Meeting transcription', 'Media & captioning', 'Medical transcription', 'Other'].map((o) => <option key={o}>{o}</option>)}
                </select>
              </label>
              <label className="field"><span>How can we help?</span><textarea className="textarea" value={form.message} onChange={set('message')} /></label>
              {state.error && <p className="error-text">{state.error}</p>}
              <button className="btn btn-primary btn-lg" disabled={state.busy}>Send message</button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
