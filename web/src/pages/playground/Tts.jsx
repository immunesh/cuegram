import { useMemo, useRef, useState } from 'react';
import { useProject } from '../console/ConsoleApp.jsx';
import { useCatalog } from '../../lib/auth.jsx';
import { playgroundKey, v1 } from '../../lib/api.js';
import { speakSamples } from '../../lib/codegen.js';
import { CodeTabs, Spinner, useToast } from '../../components/ui.jsx';
import { IconMic, IconPlay, IconPause, IconDownload, IconLines, IconCode, IconWave, IconFilter, IconCheck } from '../../components/Icons.jsx';
import { orbGradient } from '../marketing/Home.jsx';

const DEFAULT_TEXT = "So I can see here that the package was marked as delivered on Tuesday, but if you're saying it never arrived, then what we'll do is open a lost package investigation for you. That usually takes about 48 hours to resolve.";

export default function TtsPlayground() {
  const { project } = useProject();
  const catalog = useCatalog();
  const toast = useToast();
  const [voice, setVoice] = useState('lyra-heart-en');
  const [speed, setSpeed] = useState(1);
  const [encoding, setEncoding] = useState('mp3');
  const [text, setText] = useState(DEFAULT_TEXT);
  const [tab, setTab] = useState('script');
  const [panel, setPanel] = useState('voices');
  const [filter, setFilter] = useState({ accent: '', gender: '' });
  const [state, setState] = useState('idle');
  const [clip, setClip] = useState(null); // { url, meta }
  const [previewing, setPreviewing] = useState(null);
  const audio = useRef(null);
  const preview = useRef(new Audio());

  const voices = useMemo(() => (catalog?.tts || []).filter((v) => (!filter.accent || v.accent === filter.accent) && (!filter.gender || v.gender === filter.gender)), [catalog, filter]);
  const current = catalog?.tts.find((v) => v.id === voice);
  const params = { model: voice, encoding, ...(speed !== 1 ? { speed } : {}) };

  async function synth(body, p) {
    const key = await playgroundKey(project.id);
    const res = await v1(`/speak?${new URLSearchParams(p)}`, key, { body: JSON.stringify({ text: body }), headers: { 'content-type': 'application/json' } });
    return { blob: await res.blob(), headers: res.headers };
  }

  async function play() {
    if (state === 'playing') { audio.current.pause(); setState('idle'); return; }
    if (clip && clip.key === JSON.stringify([text, params])) { audio.current.play(); setState('playing'); return; }
    setState('loading');
    const t0 = performance.now();
    try {
      const { blob, headers } = await synth(text, params);
      if (clip) URL.revokeObjectURL(clip.url);
      const url = URL.createObjectURL(blob);
      setClip({ url, key: JSON.stringify([text, params]), meta: { requestId: headers.get('x-request-id'), chars: headers.get('x-cg-char-count'), model: headers.get('x-cg-model-name'), rate: headers.get('x-cg-sample-rate'), bytes: blob.size, ms: Math.round(performance.now() - t0), type: blob.type } });
      audio.current.src = url;
      await audio.current.play();
      setState('playing');
    } catch (e) {
      toast(e.message, 'error');
      setState('idle');
    }
  }

  async function playPreview(v) {
    if (previewing === v.id) { preview.current.pause(); setPreviewing(null); return; }
    setPreviewing(v.id);
    try {
      const { blob } = await synth(`Hi, I'm ${v.name}. ${v.character}.`, { model: v.id, encoding: 'mp3' });
      preview.current.src = URL.createObjectURL(blob);
      preview.current.onended = () => setPreviewing(null);
      await preview.current.play();
    } catch (e) {
      toast(e.message, 'error');
      setPreviewing(null);
    }
  }

  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="pg-head"><h1 className="row" style={{ fontSize: 22, fontWeight: 600 }}><IconMic /> Text to Speech</h1></div>
      <div className="pg-wide">
        <div className="stack">
          <div className="notice success" style={{ display: 'grid', gap: 4 }}>
            <span><span className="badge badge-outline">New</span> <strong className="accent" style={{ fontSize: 17 }}>Lyra voices stream sentence by sentence.</strong></span>
            <span>Testing voices for a voice agent? Use the WebSocket API to hear the first sentence while the rest is still generating.</span>
          </div>
          <div className="card stack">
            <div className="row">
              <span className="voice-orb" style={{ width: 36, height: 36, background: orbGradient(voice) }} />
              <div><strong style={{ fontSize: 17 }}>{current?.name}</strong><div className="muted">{current?.accent} {current?.gender} · {current?.character}</div></div>
            </div>
            <audio ref={audio} controls style={{ width: '100%', display: clip ? 'block' : 'none' }} onEnded={() => setState('idle')} onPause={() => setState('idle')} onPlay={() => setState('playing')} />
            <div className="row wrap" style={{ gap: 16 }}>
              <label className="row" style={{ gap: 8 }}>Speed:
                <select className="select" style={{ width: 90, height: 34 }} value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                  {[0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2].map((s) => <option key={s} value={s}>{s}x</option>)}
                </select>
              </label>
              <label className="row" style={{ gap: 8 }}>Format:
                <select className="select" style={{ width: 110, height: 34 }} value={encoding} onChange={(e) => setEncoding(e.target.value)}>
                  {['mp3', 'linear16', 'opus', 'flac', 'aac'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <button className="btn btn-primary" style={{ width: 52, height: 52, borderRadius: '50%', padding: 0, marginLeft: 'auto' }} onClick={play} disabled={!text.trim() || state === 'loading'} aria-label={state === 'playing' ? 'Pause' : 'Play'}>
                {state === 'loading' ? <Spinner /> : state === 'playing' ? <IconPause size={22} /> : <IconPlay size={22} />}
              </button>
              <button className="btn btn-outline btn-sm" disabled={!clip} onClick={() => toast(`Request ${clip.meta.requestId} · ${clip.meta.chars} chars · ${clip.meta.rate} Hz · ${(clip.meta.bytes / 1024).toFixed(0)} KB · ${clip.meta.ms} ms`)}>Metadata</button>
              <a className={`btn btn-outline btn-sm ${clip ? '' : 'disabled'}`} href={clip?.url} download={`cuegram-${voice}.${encoding === 'linear16' ? 'wav' : encoding === 'opus' ? 'ogg' : encoding}`} aria-disabled={!clip} onClick={(e) => !clip && e.preventDefault()}><IconDownload size={16} /> Download</a>
            </div>
          </div>
          <div className="card stack">
            <div className="pill-tabs" style={{ justifySelf: 'start' }}>
              <button className={tab === 'script' ? 'active' : ''} onClick={() => setTab('script')}><IconLines size={14} /> Script</button>
              <button className={tab === 'code' ? 'active' : ''} onClick={() => setTab('code')}><IconCode size={14} /> Code Sample</button>
            </div>
            {tab === 'script' ? (
              <>
                <textarea className="textarea" style={{ minHeight: 200, fontSize: 17, background: 'var(--surface-2)' }} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} aria-label="Script" />
                <span className="muted" style={{ justifySelf: 'end', fontSize: 13 }}>Characters {text.length} / 2000</span>
              </>
            ) : <CodeTabs samples={speakSamples(params, text)} />}
          </div>
        </div>

        <div className="stack" style={{ alignContent: 'start' }}>
          <h2 style={{ fontSize: 20, fontWeight: 500 }}>Voice Controls</h2>
          <hr className="divider" style={{ margin: 0 }} />
          <div className="row">
            <button className={`btn btn-sm ${panel === 'voices' ? 'btn-outline' : 'btn-ghost'}`} onClick={() => setPanel('voices')}><IconWave size={14} /> Voices</button>
            <button className={`btn btn-sm ${panel === 'filter' ? 'btn-outline' : 'btn-ghost'}`} onClick={() => setPanel('filter')}><IconFilter size={14} /> Filter</button>
          </div>
          {panel === 'filter' && (
            <div className="grid-2" style={{ gap: 10 }}>
              <select className="select" value={filter.accent} onChange={(e) => setFilter({ ...filter, accent: e.target.value })} aria-label="Accent"><option value="">Any accent</option><option>American</option><option>British</option></select>
              <select className="select" value={filter.gender} onChange={(e) => setFilter({ ...filter, gender: e.target.value })} aria-label="Gender"><option value="">Any gender</option><option value="feminine">Feminine</option><option value="masculine">Masculine</option></select>
            </div>
          )}
          <span className="muted" style={{ fontSize: 13 }}>{voices.length} Voices</span>
          <div className="stack-sm" style={{ maxHeight: 620, overflowY: 'auto', paddingRight: 4 }}>
            {voices.map((v) => (
              <div key={v.id} className={`voice-row ${voice === v.id ? 'active' : ''}`} onClick={() => setVoice(v.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setVoice(v.id)}>
                {voice === v.id ? <IconCheck size={18} style={{ color: 'var(--accent)' }} /> : (
                  <button className="icon-btn" style={{ width: 22, height: 22 }} aria-label={`Play ${v.name} voice sample`} onClick={(e) => { e.stopPropagation(); playPreview(v); }}>
                    {previewing === v.id ? <IconPause size={14} /> : <IconPlay size={14} />}
                  </button>
                )}
                <span className="voice-orb" style={{ background: orbGradient(v.id) }} />
                <span className="grow"><strong>{v.name}</strong> <span className="muted" style={{ fontSize: 13 }}>{v.accent} {v.gender === 'feminine' ? 'Feminine' : 'Masculine'}</span></span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
