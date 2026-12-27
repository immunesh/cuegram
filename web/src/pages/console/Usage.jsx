import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useProject } from './ConsoleApp.jsx';
import { api } from '../../lib/api.js';
import { useAsync, Spinner, JsonView } from '../../components/ui.jsx';
import BarChart from '../../components/BarChart.jsx';
import { usd, num, duration, dateTime, ENDPOINT_LABEL } from '../../lib/format.js';
import { IconX, IconRefresh } from '../../components/Icons.jsx';

const RANGES = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']];
const METRICS = {
  requests: { label: 'Requests', get: (d) => d.requests, fmt: (v) => num(v) },
  minutes: { label: 'Audio minutes', get: (d) => d.hours * 60, fmt: (v) => num(v, v < 10 ? 2 : 0) },
  characters: { label: 'Characters', get: (d) => d.characters, fmt: (v) => num(v) },
  cost: { label: 'Spend', get: (d) => d.cost, fmt: (v) => usd(v, v < 1 ? 4 : 2) },
};

function rangeQuery(days) {
  const end = new Date();
  const start = new Date(end.getTime() - (Number(days) - 1) * 864e5);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

function Filters({ value, onChange, keys, showStatus }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="row wrap" style={{ marginBottom: 20 }}>
      <select className="select" style={{ width: 170 }} value={value.days} onChange={set('days')} aria-label="Date range">
        {RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <select className="select" style={{ width: 250 }} value={value.endpoint} onChange={set('endpoint')} aria-label="Endpoint">
        <option value="">All endpoints</option>
        {Object.entries(ENDPOINT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <select className="select" style={{ width: 200 }} value={value.key} onChange={set('key')} aria-label="API key">
        <option value="">All API keys</option>
        {keys.map((k) => <option key={k.id} value={k.id}>{k.comment}</option>)}
      </select>
      {showStatus && (
        <select className="select" style={{ width: 160 }} value={value.status} onChange={set('status')} aria-label="Status">
          <option value="">All statuses</option><option value="succeeded">Succeeded</option><option value="failed">Failed</option>
        </select>
      )}
    </div>
  );
}

export function UsageOverview() {
  const { project } = useProject();
  const [f, setF] = useState({ days: '30', endpoint: '', key: '', status: '' });
  const [metric, setMetric] = useState('requests');
  const [asTable, setAsTable] = useState(false);
  const keys = useAsync(() => api(`/projects/${project.id}/keys`), [project.id]);
  const usage = useAsync(() => {
    const q = new URLSearchParams({ ...rangeQuery(f.days), ...(f.endpoint && { endpoint: f.endpoint }), ...(f.key && { key: f.key }) });
    return api(`/projects/${project.id}/usage?${q}`);
  }, [project.id, f.days, f.endpoint, f.key]);

  const m = METRICS[metric];
  const series = useMemo(() => (usage.data?.results || []).map((d) => {
    const dt = new Date(`${d.start}T00:00:00Z`);
    return {
      key: d.start,
      label: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      full: dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
      value: m.get(d),
      detail: `${num(d.requests)} requests · ${usd(d.cost, 4)}`,
    };
  }), [usage.data, m]);
  const t = usage.data?.totals;

  return (
    <div className="page">
      <div className="page-head">
        <div className="stack-sm"><h1 className="page-title">Usage</h1><p className="muted">Requests, audio and spend for this project.</p></div>
        <Link to="logs" className="btn btn-outline">View logs</Link>
      </div>
      <Filters value={f} onChange={setF} keys={keys.data?.keys || []} />
      <div className="grid-4" style={{ marginBottom: 20 }}>
        <Tile label="Requests" value={t ? num(t.requests) : '—'} sub={t && t.failed ? `${num(t.failed)} failed` : 'all succeeded'} />
        <Tile label="Audio processed" value={t ? duration(t.hours * 3600) : '—'} sub={t ? `${num(t.hours * 60, 1)} minutes` : ''} />
        <Tile label="Characters & tokens" value={t ? num(t.characters) : '—'} sub={t ? `${num(t.tokens_in + t.tokens_out)} LLM tokens` : ''} />
        <Tile label="Spend" value={t ? usd(t.cost, 2) : '—'} sub={t ? usd(t.cost, 6) : ''} />
      </div>
      <div className="card stack">
        <div className="row-between wrap">
          <div className="pill-tabs" role="tablist" aria-label="Metric">
            {Object.entries(METRICS).map(([k, v]) => <button key={k} role="tab" aria-selected={metric === k} className={metric === k ? 'active' : ''} onClick={() => setMetric(k)}>{v.label}</button>)}
          </div>
          <div className="row">
            <button className="btn btn-sm btn-ghost" onClick={() => setAsTable(!asTable)}>{asTable ? 'View chart' : 'View as table'}</button>
            <button className="icon-btn" onClick={usage.reload} aria-label="Refresh"><IconRefresh size={18} /></button>
          </div>
        </div>
        <h3 style={{ fontSize: 16 }}>{m.label} per day</h3>
        {usage.loading ? <div className="skeleton" style={{ height: 260 }} /> : asTable ? (
          <div className="table-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
            <table className="table"><thead><tr><th>Date</th><th>{m.label}</th><th>Requests</th><th>Spend</th></tr></thead>
              <tbody>{series.slice().reverse().map((d, i) => { const r = usage.data.results[series.length - 1 - i]; return <tr key={d.key}><td>{d.full}</td><td className="num">{m.fmt(d.value)}</td><td className="num">{num(r.requests)}</td><td className="num">{usd(r.cost, 4)}</td></tr>; })}</tbody>
            </table>
          </div>
        ) : <BarChart data={series} format={m.fmt} label={`${m.label} per day`} />}
      </div>
      <div className="card stack" style={{ marginTop: 20 }}>
        <h3 style={{ fontSize: 16 }}>By model</h3>
        {usage.data?.models.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Model</th><th>Endpoint</th><th>Requests</th><th>Audio</th><th>Characters</th><th>Spend</th></tr></thead>
              <tbody>{usage.data.models.map((r) => (
                <tr key={r.model + r.endpoint}><td className="mono">{r.model}</td><td className="muted">{ENDPOINT_LABEL[r.endpoint]}</td><td className="num">{num(r.requests)}</td><td className="num">{duration(r.seconds)}</td><td className="num">{num(r.characters)}</td><td className="num">{usd(r.cost, 4)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="muted">No usage in this period yet. Try the playground to make your first request.</p>}
      </div>
    </div>
  );
}

const Tile = ({ label, value, sub }) => <div className="card card-tight stat"><span className="l">{label}</span><span className="v">{value}</span><span className="muted" style={{ fontSize: 12 }}>{sub}</span></div>;

export function UsageLogs() {
  const { project } = useProject();
  const [f, setF] = useState({ days: '7', endpoint: '', key: '', status: '' });
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(null);
  const keys = useAsync(() => api(`/projects/${project.id}/keys`), [project.id]);
  const logs = useAsync(() => {
    const q = new URLSearchParams({ ...rangeQuery(f.days), page, limit: 25, ...(f.endpoint && { endpoint: f.endpoint }), ...(f.key && { key: f.key }), ...(f.status && { status: f.status }) });
    return api(`/projects/${project.id}/requests?${q}`);
  }, [project.id, f.days, f.endpoint, f.key, f.status, page]);
  const d = logs.data;

  return (
    <div className="page">
      <div className="page-head">
        <div className="stack-sm"><h1 className="page-title">Logs</h1><p className="muted">Every API and playground request, newest first.</p></div>
        <button className="btn btn-outline" onClick={logs.reload}><IconRefresh size={16} /> Refresh</button>
      </div>
      <Filters value={f} onChange={(v) => { setF(v); setPage(0); }} keys={keys.data?.keys || []} showStatus />
      {logs.loading && !d ? <Spinner /> : d?.requests.length ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Time</th><th>Endpoint</th><th>Model</th><th>Status</th><th>Usage</th><th>Key</th><th>Cost</th></tr></thead>
              <tbody>
                {d.requests.map((r) => (
                  <tr key={r.request_id} className="clickable" onClick={() => setOpen(r)}>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{dateTime(r.created)}</td>
                    <td><span className="mono" style={{ fontSize: 12 }}>{r.method} {r.path}</span><div className="muted" style={{ fontSize: 12 }}>{ENDPOINT_LABEL[r.endpoint]}</div></td>
                    <td className="mono muted" style={{ fontSize: 12 }}>{r.response.details.models[0] || '—'}</td>
                    <td><span className={`badge ${r.response.completed ? 'badge-green' : 'badge-red'}`}>{r.response.code === 101 ? 'WS' : r.response.code}</span></td>
                    <td className="num muted">{r.response.details.characters ? `${num(r.response.details.characters)} chars` : duration(r.response.details.duration)}</td>
                    <td className="muted">{r.source === 'playground' ? <span className="badge">Playground</span> : r.key_comment || '—'}</td>
                    <td className="num">{usd(r.response.details.usd, 4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row-between" style={{ marginTop: 16 }}>
            <span className="muted" style={{ fontSize: 14 }}>{d.page * d.limit + 1}–{Math.min(d.total, (d.page + 1) * d.limit)} of {num(d.total)}</span>
            <div className="row">
              <button className="btn btn-sm btn-outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <button className="btn btn-sm btn-outline" disabled={(page + 1) * d.limit >= d.total} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          </div>
        </>
      ) : <div className="card empty"><h3>No requests found</h3><p>Adjust the filters or make a request from the playground.</p></div>}

      {open && (
        <>
          <div className="overlay" style={{ background: 'rgba(8,11,60,0.55)' }} onClick={() => setOpen(null)} />
          <aside className="drawer" aria-label="Request details">
            <div className="row-between" style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)' }}>
              <h3 style={{ fontSize: 18 }}>Request details</h3>
              <button className="icon-btn" onClick={() => setOpen(null)} aria-label="Close"><IconX /></button>
            </div>
            <div className="stack" style={{ padding: 24 }}>
              <div className="grid-2" style={{ gap: 12 }}>
                {[['Request ID', open.request_id], ['Created', dateTime(open.created)], ['Endpoint', `${open.method} ${open.path}`], ['Status', open.response.code],
                  ['Duration', duration(open.response.details.duration)], ['Characters', num(open.response.details.characters)],
                  ['LLM tokens', `${num(open.response.details.tokens_in)} in / ${num(open.response.details.tokens_out)} out`], ['Cost', usd(open.response.details.usd, 6)],
                  ['Response time', open.response.response_ms != null ? `${num(open.response.response_ms)} ms` : '—'], ['API key', open.source === 'playground' ? 'Playground' : open.key_comment || '—']].map(([k, v]) => (
                  <div key={k} className="stack-sm" style={{ gap: 2 }}><span className="muted" style={{ fontSize: 12 }}>{k}</span><span className="mono" style={{ fontSize: 13, wordBreak: 'break-all' }}>{v}</span></div>
                ))}
              </div>
              {open.response.error && <div className="notice warn">{open.response.error}</div>}
              <span className="label">Raw record</span>
              <JsonView data={open} />
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
