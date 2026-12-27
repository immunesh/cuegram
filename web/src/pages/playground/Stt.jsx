import { useEffect, useMemo, useRef, useState } from 'react';
import { useProject } from '../console/ConsoleApp.jsx';
import { useCatalog } from '../../lib/auth.jsx';
import { playgroundKey, v1 } from '../../lib/api.js';
import { listenSamples } from '../../lib/codegen.js';
import { recordClip } from '../../lib/audio.js';
import { CodeTabs, JsonView, Spinner, useToast } from '../../components/ui.jsx';
import { IconEar, IconFile, IconUpload, IconMic, IconStop, IconPlay, IconLink, IconX } from '../../components/Icons.jsx';
import { SPEAKER_COLORS, timestamp } from '../../lib/format.js';
import { IntelligenceResults } from './Intelligence.jsx';

const SAMPLES = [
  ['Phone Call: Customer service issue', '/samples/customer-service.mp3', { diarize: true, smart_format: true, summarize: true, sentiment: true, intents: true }],
  ['Phone Call: Medical dictation', '/samples/medical-dictation.mp3', { smart_format: true, detect_entities: true, summarize: true, topics: true }],
];

export const AI_FEATURES = [
  ['summarize', 'Summarization', 'summarize=v2', 'Provide a short summary of the content.'],
  ['topics', 'Topic Detection', 'topics=true', 'Identify and extract key topics for sections of content.'],
  ['intents', 'Intent Recognition', 'intents=true', 'Recognize speaker intents per section.'],
  ['detect_entities', 'Entity Detection', 'detect_entities=true', 'Identify people, places, dates, money and more.'],
  ['sentiment', 'Sentiment', 'sentiment=true', 'Positive, neutral or negative per segment, plus an average.'],
];

const TX_FEATURES = [
  ['smart_format', 'Smart Format', 'smart_format=true', 'Punctuation, paragraphs and formatting of numbers, currency and more.'],
  ['keyterm', 'Keyterm Prompting', 'keyterm=TERM', 'Boost recognition of names, product terms or jargon.', 'list'],
  ['diarize', 'Diarization', 'diarize=true', 'Recognize speaker changes and label each word with a speaker. Beta.'],
  ['punctuate', 'Punctuation', 'punctuate=true', 'Add punctuation and capitalization.'],
  ['paragraphs', 'Paragraphs', 'paragraphs=true', 'Split the transcript into paragraphs for readability.'],
  ['utterances', 'Utterances', 'utterances=true', 'Segment speech into meaningful semantic units.'],
  ['numerals', 'Numerals', 'numerals=true', 'Convert written numbers to digits ("nine hundred" → 900).'],
  ['profanity_filter', 'Profanity Filter', 'profanity_filter=true', 'Mask profanity in the transcript.'],
  ['redact', 'Redaction', 'redact=OPTION', 'Replace sensitive information with entity tags.', 'redact'],
  ['replace', 'Find and Replace', 'replace=FIND:REPLACE', 'Terms to find and replace in the transcript.', 'list'],
  ['search', 'Search', 'search=TERM', 'Find spoken terms with timestamps.', 'list'],
  ['filler_words', 'Filler Words', 'filler_words=true', 'Keep disfluencies like "uh" and "um".'],
  ['multichannel', 'Multichannel', 'multichannel=true', 'Transcribe each audio channel independently.'],
];

export function FeatureList({ items, opts, setOpts }) {
  return items.map(([k, label, param, desc, kind]) => (
    <div className="feature-item" key={k}>
      <input type="checkbox" id={`f-${k}`} checked={!!opts[k]} onChange={(e) => setOpts({ ...opts, [k]: e.target.checked ? (kind === 'list' ? [] : kind === 'redact' ? ['pci', 'ssn'] : true) : false })} style={{ accentColor: 'var(--accent)', marginTop: 3 }} />
      <label htmlFor={`f-${k}`} style={{ fontWeight: 600, cursor: 'pointer' }}>{label} <span className="param" style={{ marginLeft: 6 }}>{param}</span></label>
      <span className="desc">{desc}</span>
      {opts[k] && kind === 'list' && (
        <div className="extra"><input className="input" style={{ height: 34 }} placeholder={k === 'replace' ? 'find:replace, other:another' : 'comma-separated terms'} value={opts[k].join(', ')}
          onChange={(e) => setOpts({ ...opts, [k]: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} /></div>
      )}
      {opts[k] && kind === 'redact' && (
        <div className="extra row wrap" style={{ gap: 14 }}>
          {['pci', 'ssn', 'email', 'phone', 'numbers'].map((r) => (
            <label key={r} className="check" style={{ fontSize: 13 }}><input type="checkbox" checked={opts.redact.includes(r)} onChange={(e) => setOpts({ ...opts, redact: e.target.checked ? [...opts.redact, r] : opts.redact.filter((x) => x !== r) })} />{r}</label>
          ))}
        </div>
      )}
    </div>
  ));
}

export function toParams(opts, extra = {}) {
  const p = { ...extra };
  for (const [k, v] of Object.entries(opts)) {
    if (Array.isArray(v)) { if (v.length) p[k] = v; } else if (v) p[k] = k === 'summarize' ? 'v2' : 'true';
  }
  return p;
}

export default function SttPlayground() {
  const { project } = useProject();
  const catalog = useCatalog();
  const toast = useToast();
  const [model, setModel] = useState('cue-base');
  const [language, setLanguage] = useState('en');
  const [opts, setOpts] = useState({ smart_format: true });
  const [source, setSource] = useState(null); // { kind, name, blob?, url? }
  const [tab, setTab] = useState('features');
  const [resultTab, setResultTab] = useState('transcript');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [recording, setRecording] = useState(null);
  const [urlInput, setUrlInput] = useState('');
  const fileRef = useRef(null);
  const audioUrl = useMemo(() => (source?.blob ? URL.createObjectURL(source.blob) : source?.url || null), [source]);
  useEffect(() => () => { if (source?.blob && audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl, source]);

  const params = toParams(opts, { model, language });

  async function run() {
    if (!source) return;
    setBusy(true);
    setResult(null);
    const t0 = performance.now();
    try {
      const key = await playgroundKey(project.id);
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) for (const item of [].concat(v)) qs.append(k, item);
      let body = source.blob;
      let headers = { 'content-type': source.blob?.type || 'application/octet-stream' };
      if (source.kind === 'sample') body = await (await fetch(source.url)).blob();
      if (source.kind === 'url') { body = JSON.stringify({ url: source.url }); headers = { 'content-type': 'application/json' }; }
      const res = await v1(`/listen?${qs}`, key, { body, headers });
      setResult(await res.json());
      setElapsed((performance.now() - t0) / 1000);
      setResultTab('transcript');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function toggleRecord() {
    if (recording) {
      const blob = await recording.stop();
      setRecording(null);
      setSource({ kind: 'recording', name: 'Microphone recording', blob });
    } else {
      try { setRecording(await recordClip()); } catch { toast('Microphone permission was denied.', 'error'); }
    }
  }

  return (
    <div className="page">
      <div className="pg-head">
        <h1 className="row" style={{ fontSize: 22, fontWeight: 600 }}><IconEar /> Speech to Text · Pre-recorded</h1>
      </div>
      <div className="row wrap" style={{ marginBottom: 24, gap: 16 }}>
        <label className="field" style={{ width: 280 }}><span>Language:</span>
          <select className="select" value={language} onChange={(e) => setLanguage(e.target.value)}>
            {Object.entries(catalog?.languages || { en: 'English' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="field" style={{ width: 280 }}><span>Model:</span>
          <select className="select" value={model} onChange={(e) => setModel(e.target.value)}>
            {(catalog?.stt || []).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.id})</option>)}
          </select>
        </label>
      </div>

      <div className="input-options">
        <h2 className="center" style={{ fontSize: 24, fontWeight: 500, marginBottom: 28 }}>Audio input options</h2>
        <div className="grid-2" style={{ gap: 40, alignItems: 'start' }}>
          <div className="stack">
            <h3 style={{ fontSize: 18, fontWeight: 600 }}>Use your own audio:</h3>
            <div className="row wrap">
              <button className="btn btn-outline" onClick={() => fileRef.current.click()}><IconUpload size={18} /> Upload file</button>
              <button className={`btn ${recording ? 'btn-danger' : 'btn-outline'}`} onClick={toggleRecord}>{recording ? <><IconStop size={16} /> Stop recording</> : <><IconMic size={18} /> Record</>}</button>
              <input ref={fileRef} type="file" accept="audio/*,video/*" hidden onChange={(e) => e.target.files[0] && setSource({ kind: 'file', name: e.target.files[0].name, blob: e.target.files[0] })} />
            </div>
            <form className="row" onSubmit={(e) => { e.preventDefault(); urlInput && setSource({ kind: 'url', name: urlInput, url: urlInput }); }}>
              <input className="input" placeholder="…or paste a public audio URL" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} />
              <button className="btn btn-outline" aria-label="Use URL"><IconLink size={18} /></button>
            </form>
          </div>
          <div className="stack">
            <h3 style={{ fontSize: 18, fontWeight: 600 }}>Pick a sample file:</h3>
            {SAMPLES.map(([name, url, preset]) => (
              <button key={url} className={`sample-btn ${source?.url === url ? 'active' : ''}`} onClick={() => { setSource({ kind: 'sample', name, url }); setOpts({ ...opts, ...preset }); }}>
                <IconFile size={18} /> {name}
              </button>
            ))}
          </div>
        </div>
        {source && (
          <div className="row" style={{ marginTop: 24, padding: 12, borderRadius: 10, background: 'rgba(12,17,69,0.6)' }}>
            <span className="badge badge-green">Selected</span><span className="grow truncate">{source.name}</span>
            {source.kind !== 'url' && audioUrl && <audio src={audioUrl} controls style={{ height: 32 }} />}
            <button className="icon-btn" onClick={() => setSource(null)} aria-label="Clear audio"><IconX size={18} /></button>
          </div>
        )}
      </div>

      <div className="pg" style={{ marginTop: 32 }}>
        <div className="stack">
          <div className="row-between">
            <div className="tabs" style={{ border: 0 }}>
              <button className={`tab ${tab === 'features' ? 'active' : ''}`} onClick={() => setTab('features')}>Features</button>
              <button className={`tab ${tab === 'code' ? 'active' : ''}`} onClick={() => setTab('code')}>Code Sample</button>
            </div>
            <button className="btn btn-primary" disabled={!source || busy} onClick={run} title={source ? '' : 'Select an audio file to make a request'}>
              {busy ? <Spinner /> : <IconPlay size={16} />} Run
            </button>
          </div>
          {tab === 'features' ? (
            <div className="card">
              <h3 style={{ fontSize: 20, fontWeight: 500 }}>Audio Intelligence</h3>
              <p className="muted" style={{ fontSize: 14, margin: '6px 0 8px' }}>Task-specific analysis of the transcript. Enabling one turns on punctuation.</p>
              <FeatureList items={AI_FEATURES} opts={opts} setOpts={setOpts} />
              <h3 style={{ fontSize: 20, fontWeight: 500, marginTop: 24 }}>Transcription</h3>
              <FeatureList items={TX_FEATURES} opts={opts} setOpts={setOpts} />
            </div>
          ) : <CodeTabs samples={listenSamples(params, source?.kind === 'url' ? { url: source.url } : {})} />}
        </div>
        <div className="stack">
          <div className="tabs">
            {['transcript', ...(result && hasIntel(result) ? ['intelligence'] : []), 'json'].map((t) => (
              <button key={t} className={`tab ${resultTab === t ? 'active' : ''}`} onClick={() => setResultTab(t)} style={{ textTransform: t === 'json' ? 'uppercase' : 'capitalize' }}>{t}</button>
            ))}
          </div>
          {busy ? <div className="empty"><Spinner size={28} /><p>Transcribing… the first request loads the model and can take a minute.</p></div>
            : !result ? <div className="empty"><IconEar size={40} /><p style={{ fontSize: 18 }}>Select audio above and run your request to see the response here…</p></div>
            : resultTab === 'json' ? <JsonView data={result} />
            : resultTab === 'intelligence' ? <IntelligenceResults results={result.results} />
            : <TranscriptView result={result} audioUrl={source?.kind !== 'url' ? audioUrl : null} elapsed={elapsed} />}
        </div>
      </div>
    </div>
  );
}

const hasIntel = (r) => r.results.summary || r.results.topics || r.results.intents || r.results.sentiments || r.results.channels[0]?.alternatives[0]?.entities;

export function TranscriptView({ result, audioUrl, elapsed }) {
  const audio = useRef(null);
  const [now, setNow] = useState(-1);
  const channels = result.results.channels;
  const meta = result.metadata;

  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    const on = () => setNow(a.currentTime);
    a.addEventListener('timeupdate', on);
    return () => a.removeEventListener('timeupdate', on);
  }, [audioUrl]);

  const seek = (t) => { if (audio.current) { audio.current.currentTime = t; audio.current.play(); } };

  return (
    <div className="stack">
      <div className="row wrap muted" style={{ fontSize: 13, gap: 16 }}>
        <span>Duration {timestamp(meta.duration)}</span>
        <span>Model {Object.values(meta.model_info)[0]?.name}</span>
        {elapsed > 0 && <span>Processed in {elapsed.toFixed(1)}s ({(meta.duration / elapsed).toFixed(1)}× real time)</span>}
      </div>
      {audioUrl && <audio ref={audio} src={audioUrl} controls style={{ width: '100%' }} />}
      {result.results.summary?.short && <div className="notice info"><strong>Summary:&nbsp;</strong>{result.results.summary.short}</div>}
      {channels.map((ch, ci) => {
        const alt = ch.alternatives[0];
        const hits = new Set((ch.search || []).flatMap((s) => s.hits.map((h) => h.start)));
        const groups = groupBySpeaker(alt.words);
        return (
          <div key={ci} className="card transcript">
            {channels.length > 1 && <span className="badge">Channel {ci}</span>}
            {!alt.words.length && <p className="muted">No speech detected.</p>}
            {groups.map((g, gi) => (
              <div key={gi} className={g.speaker !== undefined ? 'utt' : ''}>
                {g.speaker !== undefined && <span className="spk" style={{ color: SPEAKER_COLORS[g.speaker % SPEAKER_COLORS.length] }}>Speaker {g.speaker}</span>}
                <p>
                  {g.words.map((w, wi) => {
                    const text = w.punctuated_word || w.word;
                    const active = now >= w.start && now < w.end + 0.05;
                    return (
                      <span key={wi}>
                        <span className={`w ${active ? 'now' : ''} ${/^\[[A-Z_]+_\d+\]/.test(text) ? 'redacted' : ''} ${hits.has(w.start) ? 'hit' : ''}`} title={`${timestamp(w.start)} – ${timestamp(w.end)}`} onClick={() => seek(w.start)}>{text}</span>{' '}
                      </span>
                    );
                  })}
                </p>
              </div>
            ))}
            {ch.search?.length > 0 && (
              <div className="stack-sm" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                <span className="label">Search</span>
                {ch.search.map((s) => (
                  <div key={s.query} style={{ fontSize: 14 }}><strong>"{s.query}"</strong> — {s.hits.length ? s.hits.map((h) => <button key={h.start} className="badge" style={{ marginLeft: 6, border: 0, cursor: 'pointer' }} onClick={() => seek(h.start)}>{timestamp(h.start)}</button>) : <span className="muted">no matches</span>}</div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {result.results.utterances && (
        <details className="card"><summary style={{ cursor: 'pointer', fontWeight: 600 }}>Utterances ({result.results.utterances.length})</summary>
          <div className="stack-sm" style={{ marginTop: 12 }}>
            {result.results.utterances.map((u) => (
              <div key={u.id} className="row" style={{ alignItems: 'flex-start', fontSize: 14 }}>
                <button className="badge mono" style={{ border: 0, cursor: 'pointer' }} onClick={() => seek(u.start)}>{timestamp(u.start)}</button>
                {u.speaker !== undefined && <span style={{ color: SPEAKER_COLORS[u.speaker % 5], fontWeight: 600 }}>S{u.speaker}</span>}
                <span>{u.transcript}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function groupBySpeaker(words) {
  const out = [];
  for (const w of words) {
    const last = out[out.length - 1];
    if (last && last.speaker === w.speaker) last.words.push(w);
    else out.push({ speaker: w.speaker, words: [w] });
  }
  return out;
}
