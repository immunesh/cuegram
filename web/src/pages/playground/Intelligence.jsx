import { useState } from 'react';
import { useProject } from '../console/ConsoleApp.jsx';
import { playgroundKey, v1 } from '../../lib/api.js';
import { readSamples } from '../../lib/codegen.js';
import { CodeTabs, JsonView, Spinner, useToast } from '../../components/ui.jsx';
import { IconBrain, IconPlay } from '../../components/Icons.jsx';

const SAMPLE = `Agent: Thanks for calling Northwind support, this is Sarah. How can I help you today?
Customer: Hi Sarah. I ordered a standing desk two weeks ago and the tracking says it was delivered on Tuesday, but it never arrived. Honestly this is really frustrating, I took the day off to wait for it.
Agent: I'm so sorry about that. I've opened a lost package investigation, and I can ship a replacement today at no charge or issue a full refund of $349.
Customer: A replacement would be great. Can you send the confirmation to my email?
Agent: Absolutely. You'll get an email within the hour and the new desk should arrive by Friday.
Customer: Perfect, thank you so much for sorting it out so quickly. I really appreciate it.`;

const FEATURES = [
  ['summarize', 'Summarization', 'summarize=true', 'Summaries for sections of content.'],
  ['topics', 'Topic Detection', 'topics=true', 'Identify and extract key topics.'],
  ['custom_topic', 'Custom Topics', 'custom_topic=TOPIC', 'Define topics you want detected.', 'list'],
  ['intents', 'Intent Recognition', 'intents=true', 'Recognize speaker intents.'],
  ['custom_intent', 'Custom Intents', 'custom_intent=INTENT', 'Define intents you want recognized.', 'list'],
  ['sentiment', 'Sentiment', 'sentiment=true', 'Positive, neutral or negative, with a score.'],
];

export default function IntelligencePlayground() {
  const { project } = useProject();
  const toast = useToast();
  const [text, setText] = useState(SAMPLE);
  const [opts, setOpts] = useState({ summarize: true, topics: true, intents: true, sentiment: true, custom_topic: [], custom_intent: [] });
  const [tab, setTab] = useState('features');
  const [view, setView] = useState('summary');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const params = {};
  for (const [k, v] of Object.entries(opts)) if (!k.endsWith('_on') && (Array.isArray(v) ? v.length : v)) params[k] = Array.isArray(v) ? v : 'true';
  if (opts.custom_topic.length) params.custom_topic_mode = 'extended';
  if (opts.custom_intent.length) params.custom_intent_mode = 'extended';

  async function run() {
    setBusy(true);
    try {
      const key = await playgroundKey(project.id);
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) for (const item of [].concat(v)) qs.append(k, item);
      const res = await v1(`/read?${qs}`, key, { body: JSON.stringify({ text }), headers: { 'content-type': 'application/json' } });
      setResult(await res.json());
      setView(opts.summarize ? 'summary' : 'json');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="pg-head"><h1 className="row" style={{ fontSize: 22, fontWeight: 600 }}><IconBrain /> Text Intelligence</h1></div>
      <div className="card stack" style={{ marginBottom: 28 }}>
        <label className="label" htmlFor="ti-text">Text to analyze</label>
        <textarea id="ti-text" className="textarea" style={{ minHeight: 180 }} maxLength={150000} value={text} onChange={(e) => setText(e.target.value)} />
        <span className="muted" style={{ fontSize: 13, justifySelf: 'end' }}>{text.length.toLocaleString()} characters</span>
      </div>
      <div className="pg">
        <div className="stack">
          <div className="row-between">
            <div className="tabs" style={{ border: 0 }}>
              <button className={`tab ${tab === 'features' ? 'active' : ''}`} onClick={() => setTab('features')}>Features</button>
              <button className={`tab ${tab === 'code' ? 'active' : ''}`} onClick={() => setTab('code')}>Code Sample</button>
            </div>
            <button className="btn btn-primary" onClick={run} disabled={busy || !text.trim() || !(opts.summarize || opts.topics || opts.intents || opts.sentiment)}>{busy ? <Spinner /> : <IconPlay size={16} />} Run</button>
          </div>
          {tab === 'features' ? (
            <div className="card">
              <h3 style={{ fontSize: 20, fontWeight: 500 }}>Text Intelligence</h3>
              <p className="muted" style={{ fontSize: 14, margin: '6px 0 8px' }}>Uses the server's LLM when one is configured, otherwise the built-in analyzer.</p>
              {FEATURES.map(([k, label, param, desc, kind]) => (
                <div className="feature-item" key={k}>
                  <input type="checkbox" id={`ti-${k}`} style={{ accentColor: 'var(--accent)', marginTop: 3 }} checked={kind === 'list' ? opts[k].length > 0 || opts[`${k}_on`] : opts[k]}
                    onChange={(e) => setOpts(kind === 'list' ? { ...opts, [`${k}_on`]: e.target.checked, [k]: e.target.checked ? opts[k] : [] } : { ...opts, [k]: e.target.checked })} />
                  <label htmlFor={`ti-${k}`} style={{ fontWeight: 600 }}>{label} <span className="param" style={{ marginLeft: 6 }}>{param}</span></label>
                  <span className="desc">{desc}</span>
                  {kind === 'list' && (opts[`${k}_on`] || opts[k].length > 0) && (
                    <div className="extra"><input className="input" style={{ height: 34 }} placeholder="comma-separated" defaultValue={opts[k].join(', ')} onBlur={(e) => setOpts({ ...opts, [k]: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} /></div>
                  )}
                </div>
              ))}
            </div>
          ) : <CodeTabs samples={readSamples(params, text)} />}
        </div>
        <div className="stack">
          <div className="tabs">
            {['summary', 'topics', 'intents', 'sentiment', 'json'].map((t) => <button key={t} className={`tab ${view === t ? 'active' : ''}`} onClick={() => setView(t)} style={{ textTransform: t === 'json' ? 'uppercase' : 'capitalize' }}>{t}</button>)}
          </div>
          {busy ? <div className="empty"><Spinner size={28} /></div> : !result ? (
            <div className="empty"><IconBrain size={40} /><p style={{ fontSize: 18 }}>Run a request to see the response here.</p></div>
          ) : view === 'json' ? <JsonView data={result} /> : <IntelligenceResults results={{ ...result.results, summary: result.results.summary ? { short: result.results.summary.text } : undefined }} only={view} engine={result.metadata.summary_info?.model_uuid || result.metadata.topics_info?.model_uuid || result.metadata.sentiment_info?.model_uuid} />}
        </div>
      </div>
    </div>
  );
}

/** Renders summary / topics / intents / sentiment / entities from a listen or read response. */
export function IntelligenceResults({ results, only, engine }) {
  const show = (k) => !only || only === k;
  const entities = results.channels?.[0]?.alternatives?.[0]?.entities;
  const empty = (label) => <p className="muted">No {label} detected. Enable the feature and run again.</p>;
  return (
    <div className="stack">
      {engine && <span className="muted" style={{ fontSize: 13 }}>Analyzed by {engine}</span>}
      {show('summary') && (only || results.summary) && (
        <div className="card stack-sm"><span className="label">Summary</span>{results.summary?.short ? <p style={{ fontSize: 16, lineHeight: 1.6 }}>{results.summary.short}</p> : empty('summary')}</div>
      )}
      {show('sentiment') && (only || results.sentiments) && (
        <div className="card stack">
          <span className="label">Sentiment</span>
          {results.sentiments ? <>
            <div className="row-between"><strong style={{ textTransform: 'capitalize', fontSize: 18 }}>{results.sentiments.average.sentiment}</strong><span className="mono muted">{results.sentiments.average.sentiment_score}</span></div>
            <div className="sent-bar" aria-hidden="true"><i style={{ left: `${(results.sentiments.average.sentiment_score + 1) * 50}%` }} /></div>
            <div className="row-between muted" style={{ fontSize: 12 }}><span>Negative</span><span>Neutral</span><span>Positive</span></div>
            {results.sentiments.segments.map((s, i) => (
              <div key={i} className="segment-card"><div className="row-between"><span className={`badge ${s.sentiment === 'positive' ? 'badge-green' : s.sentiment === 'negative' ? 'badge-red' : ''}`}>{s.sentiment} · {s.sentiment_score}</span></div><span className="text-2" style={{ fontSize: 14 }}>{s.text}</span></div>
            ))}
          </> : empty('sentiment')}
        </div>
      )}
      {['topics', 'intents'].map((k) => show(k) && (only || results[k]) && (
        <div key={k} className="card stack">
          <span className="label" style={{ textTransform: 'capitalize' }}>{k}</span>
          {results[k]?.segments.length ? results[k].segments.map((s, i) => (
            <div key={i} className="segment-card">
              <div className="row wrap">{(s[k] || []).map((t) => <span key={t.topic || t.intent} className="badge badge-violet">{t.topic || t.intent} · {Math.round(t.confidence_score * 100)}%</span>)}</div>
              <span className="text-2" style={{ fontSize: 14 }}>{s.text}</span>
            </div>
          )) : empty(k)}
        </div>
      ))}
      {!only && entities && (
        <div className="card stack-sm">
          <span className="label">Entities</span>
          {entities.length ? <div className="row wrap">{entities.map((e, i) => <span key={i} className="badge"><span className="muted">{e.label}</span>&nbsp;{e.value}</span>)}</div> : empty('entities')}
        </div>
      )}
    </div>
  );
}
