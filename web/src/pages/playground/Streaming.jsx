import { useEffect, useRef, useState } from 'react';
import { useProject } from '../console/ConsoleApp.jsx';
import { useCatalog } from '../../lib/auth.jsx';
import { playgroundKey, wsUrl } from '../../lib/api.js';
import { startMic, fileToPcm16 } from '../../lib/audio.js';
import { streamingSamples } from '../../lib/codegen.js';
import { CodeTabs, Switch, useToast } from '../../components/ui.jsx';
import { IconEar, IconMic, IconStop, IconFile } from '../../components/Icons.jsx';
import { timestamp } from '../../lib/format.js';

export default function StreamingPlayground() {
  const { project } = useProject();
  const catalog = useCatalog();
  const toast = useToast();
  const [cfg, setCfg] = useState({ model: 'cue-base', language: 'en', interim_results: true, smart_format: true, endpointing: 500, vad_events: true, utterance_end_ms: 1000 });
  const [state, setState] = useState('idle'); // idle | connecting | live
  const [finals, setFinals] = useState([]);
  const [interim, setInterim] = useState('');
  const [events, setEvents] = useState([]);
  const [level, setLevel] = useState(0);
  const [tab, setTab] = useState('transcript');
  const ws = useRef(null);
  const mic = useRef(null);
  const feeder = useRef(null);
  const bottom = useRef(null);

  const params = { model: cfg.model, language: cfg.language, interim_results: cfg.interim_results, smart_format: cfg.smart_format, punctuate: true, endpointing: cfg.endpointing, vad_events: cfg.vad_events, utterance_end_ms: cfg.utterance_end_ms, encoding: 'linear16', sample_rate: 16000 };

  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); }, [finals, interim]);

  const log = (dir, data) => setEvents((e) => [...e.slice(-200), { dir, data, t: Date.now() }]);

  async function connect() {
    const key = await playgroundKey(project.id);
    return new Promise((resolve, reject) => {
      const sock = new WebSocket(wsUrl('/listen', params), ['token', key]);
      sock.binaryType = 'arraybuffer';
      sock.onopen = () => resolve(sock);
      sock.onerror = () => reject(new Error('Could not connect to the streaming API.'));
      sock.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        log('in', msg);
        if (msg.type === 'Results') {
          const text = msg.channel.alternatives[0].transcript;
          if (msg.is_final) {
            setInterim('');
            if (text) setFinals((f) => [...f, { text, start: msg.start }]);
          } else setInterim(text);
        }
        if (msg.type === 'Error') toast(msg.description, 'error');
      };
      sock.onclose = () => { setState('idle'); stopInputs(); };
      ws.current = sock;
    });
  }

  async function startMicStream() {
    setState('connecting');
    setFinals([]); setInterim(''); setEvents([]);
    try {
      const sock = await connect();
      mic.current = await startMic({ onChunk: (buf) => sock.readyState === 1 && sock.send(buf), onLevel: setLevel });
      setState('live');
    } catch (e) {
      toast(e.message || 'Microphone permission was denied.', 'error');
      stop();
    }
  }

  async function streamSample() {
    setState('connecting');
    setFinals([]); setInterim(''); setEvents([]);
    try {
      const pcm = await fileToPcm16(await (await fetch('/samples/customer-service.mp3')).blob());
      const sock = await connect();
      setState('live');
      let off = 0;
      const chunk = 3200; // 100 ms
      feeder.current = setInterval(() => {
        if (sock.readyState !== 1) return clearInterval(feeder.current);
        if (off >= pcm.byteLength) {
          clearInterval(feeder.current);
          sock.send(JSON.stringify({ type: 'CloseStream' }));
          log('out', { type: 'CloseStream' });
          return;
        }
        sock.send(pcm.slice(off, off + chunk));
        const view = new Int16Array(pcm, off, Math.min(chunk, pcm.byteLength - off) / 2);
        let peak = 0;
        for (const s of view) peak = Math.max(peak, Math.abs(s));
        setLevel(peak / 32768);
        off += chunk;
      }, 100);
    } catch (e) {
      toast(e.message, 'error');
      stop();
    }
  }

  function stopInputs() {
    mic.current?.stop();
    mic.current = null;
    clearInterval(feeder.current);
    setLevel(0);
  }

  function stop() {
    stopInputs();
    if (ws.current?.readyState === 1) {
      ws.current.send(JSON.stringify({ type: 'CloseStream' }));
      log('out', { type: 'CloseStream' });
    }
  }

  const set = (k) => (v) => setCfg({ ...cfg, [k]: v });

  return (
    <div className="page">
      <div className="pg-head"><h1 className="row" style={{ fontSize: 22, fontWeight: 600 }}><IconEar /> Speech to Text · Streaming</h1></div>
      <div className="pg-wide">
        <div className="stack">
          <div className="card stack" style={{ minHeight: 420 }}>
            <div className="row-between wrap">
              <div className="row">
                {state === 'idle' ? (
                  <>
                    <button className="btn btn-primary btn-lg" onClick={startMicStream}><IconMic size={18} /> Start microphone</button>
                    <button className="btn btn-outline btn-lg" onClick={streamSample}><IconFile size={18} /> Stream a sample call</button>
                  </>
                ) : (
                  <button className="btn btn-danger btn-lg" onClick={stop} disabled={state === 'connecting'}><IconStop size={16} /> {state === 'connecting' ? 'Connecting…' : 'Stop'}</button>
                )}
              </div>
              {state === 'live' && <span className="badge badge-green">● Live</span>}
            </div>
            <div className="meter" aria-hidden="true"><div style={{ width: `${Math.round(level * 100)}%` }} /></div>
            <div className="tabs">
              <button className={`tab ${tab === 'transcript' ? 'active' : ''}`} onClick={() => setTab('transcript')}>Transcript</button>
              <button className={`tab ${tab === 'events' ? 'active' : ''}`} onClick={() => setTab('events')}>Events ({events.length})</button>
              <button className={`tab ${tab === 'code' ? 'active' : ''}`} onClick={() => setTab('code')}>Code Sample</button>
            </div>
            {tab === 'transcript' ? (
              <div className="transcript" style={{ maxHeight: 480, overflowY: 'auto' }}>
                {!finals.length && !interim && <p className="muted">{state === 'live' ? 'Listening… start speaking.' : 'Start the microphone or stream the sample call to see live results.'}</p>}
                {finals.map((f, i) => <p key={i}><span className="badge mono" style={{ marginRight: 8 }}>{timestamp(f.start)}</span>{f.text}</p>)}
                {interim && <p className="interim">{interim}</p>}
                <div ref={bottom} />
              </div>
            ) : tab === 'events' ? (
              <div className="event-log">
                {events.map((e, i) => <div key={i} className={e.dir}>{e.dir === 'in' ? '← ' : '→ '}{JSON.stringify(e.data.type === 'Results' ? { type: e.data.type, is_final: e.data.is_final, speech_final: e.data.speech_final, start: e.data.start, transcript: e.data.channel.alternatives[0].transcript } : e.data)}</div>)}
              </div>
            ) : <CodeTabs samples={streamingSamples(params)} />}
          </div>
        </div>
        <div className="card stack" style={{ alignContent: 'start' }}>
          <h3 style={{ fontSize: 18 }}>Settings</h3>
          <label className="field"><span>Model</span>
            <select className="select" value={cfg.model} disabled={state !== 'idle'} onChange={(e) => set('model')(e.target.value)}>
              {(catalog?.stt || []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Language</span>
            <select className="select" value={cfg.language} disabled={state !== 'idle'} onChange={(e) => set('language')(e.target.value)}>
              {Object.entries(catalog?.languages || { en: 'English' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {[['interim_results', 'Interim results'], ['smart_format', 'Smart format'], ['vad_events', 'VAD events']].map(([k, l]) => (
            <div key={k} className="row-between"><span>{l} <span className="param mono muted" style={{ fontSize: 11 }}>{k}</span></span><Switch label={l} checked={cfg[k]} onChange={(v) => state === 'idle' && set(k)(v)} /></div>
          ))}
          <label className="field"><span>Endpointing: {cfg.endpointing} ms</span>
            <input type="range" min="200" max="2000" step="100" value={cfg.endpointing} disabled={state !== 'idle'} onChange={(e) => set('endpointing')(Number(e.target.value))} style={{ accentColor: 'var(--accent)' }} />
            <span className="hint">Silence needed before an utterance is finalized.</span>
          </label>
          <div className="notice" style={{ fontSize: 13 }}>Audio is sent as 16 kHz linear16 in 100 ms frames. Interim results refresh about once per second.</div>
        </div>
      </div>
    </div>
  );
}
