import { useEffect, useState } from 'react';
import { useProject } from './ConsoleApp.jsx';
import { api } from '../../lib/api.js';
import { useAsync, Spinner, Switch, Modal, useToast } from '../../components/ui.jsx';
import { usd, dateTime } from '../../lib/format.js';

const KIND = { promo: 'Promotional credit', topup: 'Credit purchase', prepaid: 'Prepaid plan', auto_reload: 'Auto-reload' };

export default function Billing() {
  const { project, reload } = useProject();
  const toast = useToast();
  const billing = useAsync(() => api(`/projects/${project.id}/billing`), [project.id]);
  const [buy, setBuy] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  const [settings, setSettings] = useState(null);
  const isAdmin = project.role !== 'member';
  const b = billing.data;
  useEffect(() => { if (b) setSettings(b.settings); }, [b]);

  async function saveSettings(next) {
    setSettings(next);
    try {
      await api(`/projects/${project.id}/billing/settings`, { method: 'PATCH', body: next });
      toast('Billing settings saved', 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  if (!b || !settings) return <div className="page"><Spinner /></div>;
  const lowBalance = b.balance < settings.low_balance_alert;

  return (
    <div className="page stack" style={{ gap: 24 }}>
      <div className="stack-sm"><h1 className="page-title">Billing</h1><p className="muted">Credit, plan and payment history for {project.name}.</p></div>
      {b.testMode && <div className="notice info">Payments run in <strong>&nbsp;test mode&nbsp;</strong> on this server: purchases add credit without charging a card. Connect a payment provider before charging real customers.</div>}
      {lowBalance && <div className="notice warn">Your balance is below your {usd(settings.low_balance_alert, 2)} alert threshold. Add credit to avoid interruptions — requests fail with 402 at $0.</div>}

      <div className="grid-3">
        <div className="card stack-sm"><span className="muted">Current balance</span><span className="big-credit" style={{ fontSize: 44 }}>{usd(b.balance, 2)}</span>
          {isAdmin && <button className="btn btn-primary" style={{ justifySelf: 'start', marginTop: 8 }} onClick={() => setBuy(true)}>Add credits</button>}</div>
        <div className="card stack-sm"><span className="muted">Spend this month</span><span className="big-credit" style={{ fontSize: 44 }}>{usd(b.monthSpend, 2)}</span><span className="muted" style={{ fontSize: 13 }}>{usd(b.monthSpend, 6)}</span></div>
        <div className="card stack-sm"><span className="muted">Plan</span><span style={{ fontSize: 30, fontWeight: 600 }}>{b.plans[b.plan].name}</span>
          <span className="muted" style={{ fontSize: 13 }}>{b.plans[b.plan].discount ? `${Math.round(b.plans[b.plan].discount * 100)}% off list prices` : 'List prices, no commitment'}</span>
          {project.role === 'owner' && b.plan === 'payg' && <button className="btn btn-outline" style={{ justifySelf: 'start', marginTop: 8 }} onClick={() => setUpgrade(true)}>Upgrade to Growth</button>}
          {project.role === 'owner' && b.plan === 'growth' && <button className="btn btn-ghost" style={{ justifySelf: 'start', marginTop: 8 }} onClick={async () => { await api(`/projects/${project.id}/billing/plan`, { method: 'POST', body: { plan: 'payg' } }); billing.reload(); reload(); }}>Switch to Pay As You Go</button>}
        </div>
      </div>

      <div className="card stack">
        <h3 style={{ fontSize: 18 }}>Balance settings</h3>
        <div className="row-between wrap">
          <div><strong>Auto-reload</strong><p className="muted" style={{ fontSize: 14 }}>Automatically add {usd(settings.reload_amount, 0)} when the balance drops below {usd(settings.reload_threshold, 0)}.</p></div>
          <Switch label="Auto-reload" checked={settings.auto_reload} onChange={(v) => isAdmin && saveSettings({ ...settings, auto_reload: v })} />
        </div>
        <div className="grid-3">
          <label className="field"><span>Reload when balance below ($)</span><input className="input" type="number" min="1" disabled={!isAdmin} value={settings.reload_threshold} onChange={(e) => setSettings({ ...settings, reload_threshold: e.target.value })} onBlur={() => saveSettings(settings)} /></label>
          <label className="field"><span>Reload amount ($)</span><input className="input" type="number" min="5" disabled={!isAdmin} value={settings.reload_amount} onChange={(e) => setSettings({ ...settings, reload_amount: e.target.value })} onBlur={() => saveSettings(settings)} /></label>
          <label className="field"><span>Low balance alert ($)</span><input className="input" type="number" min="0" disabled={!isAdmin} value={settings.low_balance_alert} onChange={(e) => setSettings({ ...settings, low_balance_alert: e.target.value })} onBlur={() => saveSettings(settings)} /></label>
        </div>
      </div>

      <div className="card stack">
        <h3 style={{ fontSize: 18 }}>Credit history</h3>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Date</th><th>Type</th><th>Description</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
            <tbody>{b.transactions.map((t) => (
              <tr key={t.id}><td className="muted">{dateTime(t.created_at)}</td><td><span className="badge">{KIND[t.kind] || t.kind}</span></td><td>{t.description}</td><td className="num accent" style={{ textAlign: 'right' }}>+{usd(t.amount, 2)}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>Usage charges are itemized per request in Usage → Logs.</p>
      </div>

      {buy && <BuyCredits project={project} onClose={() => setBuy(false)} onDone={() => { setBuy(false); billing.reload(); reload(); }} />}
      {upgrade && (
        <Modal title="Upgrade to Growth" onClose={() => setUpgrade(false)} footer={<>
          <button className="btn btn-ghost" onClick={() => setUpgrade(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={async () => { try { await api(`/projects/${project.id}/billing/plan`, { method: 'POST', body: { plan: 'growth' } }); toast('Upgraded to Growth', 'success'); setUpgrade(false); billing.reload(); reload(); } catch (e) { toast(e.message, 'error'); } }}>{b.growthPaidUntil ? 'Switch to Growth' : 'Upgrade — $4,000/year'}</button>
        </>}>
          <p className="text-2">{b.growthPaidUntil ? `Your prepaid Growth year runs until ${new Date(b.growthPaidUntil).toLocaleDateString()}, so no new credit is added. Growth lowers` : 'Growth adds $4,000 of prepaid credit, lowers'} every rate by {Math.round(b.plans.growth.discount * 100)}% and raises concurrency to {b.plans.growth.concurrency['listen-stream']} streams and {b.plans.growth.concurrency.agent} voice agents.</p>
          <div className="notice info">Test mode: no card will be charged.</div>
        </Modal>
      )}
    </div>
  );
}

function BuyCredits({ project, onClose, onDone }) {
  const [amount, setAmount] = useState(100);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Modal title="Add credits" onClose={onClose} footer={<>
      <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || !(amount >= 5)} onClick={async () => {
        setBusy(true);
        try { await api(`/projects/${project.id}/billing/credits`, { method: 'POST', body: { amount } }); toast(`${usd(amount, 2)} added`, 'success'); onDone(); }
        catch (e) { toast(e.message, 'error'); setBusy(false); }
      }}>Add {usd(amount || 0, 2)}</button>
    </>}>
      <div className="row wrap">
        {[25, 50, 100, 250, 500].map((v) => <button key={v} className={`preset ${amount === v ? 'active' : ''}`} onClick={() => setAmount(v)}>{usd(v, 0)}</button>)}
      </div>
      <label className="field"><span>Custom amount (USD)</span><input className="input" type="number" min="5" max="10000" value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></label>
      <p className="muted" style={{ fontSize: 13 }}>Credits never expire and are used for all APIs in this project.</p>
    </Modal>
  );
}
