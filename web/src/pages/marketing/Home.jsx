import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconEar, IconMic, IconHeadset, IconBrain, IconArrowRight, IconRocket, IconPlay, IconStop, IconCode, IconUsers, IconBuilding, IconShield, IconBolt, IconGlobe } from '../../components/Icons.jsx';
import { CodeTabs, Spinner } from '../../components/ui.jsx';
import { useCatalog } from '../../lib/auth.jsx';
import { api } from '../../lib/api.js';

const PRODUCTS = [
  { to: '/product/speech-to-text', icon: IconEar, color: '#3b82f6', title: 'Speech-to-text', text: 'Real-time and pre-recorded transcription with word timings, diarization and smart formatting.' },
  { to: '/product/text-to-speech', icon: IconMic, color: '#ec4899', title: 'Text-to-speech', text: '27 natural voices across American and British English, streamed sentence by sentence.' },
  { to: '/product/voice-agent', icon: IconHeadset, color: '#8b5cf6', title: 'Voice Agent', text: 'Listening, thinking and speaking in one WebSocket — with barge-in and function calling.' },
  { to: '/product/audio-intelligence', icon: IconBrain, color: '#2ce59a', title: 'Audio Intelligence', text: 'Summaries, topics, intents, sentiment and entities from every conversation.' },
];

const PIPELINE = [
  ['User', 'speaks'], ['Audio input', 'linear16 / opus'], ['Speech-to-text', 'Cue models'], ['LLM orchestration', 'Claude, OpenAI-compatible or local'],
  ['Text-to-speech', 'Lyra voices'], ['Business logic', 'function calls'], ['External systems', 'your APIs'],
];

export default function Home() {
  const [hot, setHot] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setHot((h) => (h + 1) % PIPELINE.length), 1100);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      <section className="hero">
        <Wave />
        <div className="hero-inner">
          <Link to="/product/voice-agent" className="promo-pill"><IconRocket size={18} style={{ color: 'var(--accent)' }} /> Voice agents with function calling are here <IconArrowRight size={18} style={{ color: 'var(--accent)' }} /></Link>
          <h1 className="h-display">Voice AI built for real conversations.</h1>
          <p className="lead" style={{ color: '#e5e7ff', maxWidth: 780 }}>
            Cue models listen. Lyra voices speak. One platform for speech-to-text, text-to-speech, voice agents and audio intelligence —
            in real time or batch, running on infrastructure you control.
          </p>
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            <Link to="/signup" className="btn btn-white btn-lg">Try for free</Link>
            <Link to="/contact" className="btn btn-lg" style={{ background: '#000', border: '1px solid var(--accent)' }}>Get a demo</Link>
          </div>
        </div>
      </section>

      <section className="section section-sm center">
        <p className="muted" style={{ fontWeight: 600, fontSize: 18, marginBottom: 28 }}>Everything you need to ship voice products</p>
        <div className="grid-4" style={{ textAlign: 'left' }}>
          {[
            [IconBolt, 'Low latency', 'Sentence-level streaming for TTS and endpointing-aware live transcription.'],
            [IconGlobe, '40+ languages', 'Multilingual recognition with language selection per request.'],
            [IconShield, 'Your data stays put', 'Models run on your servers. Nothing leaves unless you call an external LLM.'],
            [IconCode, 'Familiar API', 'REST and WebSocket endpoints with SDK-friendly JSON responses.'],
          ].map(([Ic, t, d]) => (
            <div key={t} className="stack-sm">
              <Ic size={22} style={{ color: 'var(--accent)' }} />
              <strong>{t}</strong>
              <span className="muted" style={{ fontSize: 14 }}>{d}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 32 }}>
        <TryTts />
      </section>

      <section className="section">
        <div className="center stack" style={{ marginBottom: 48, justifyItems: 'center' }}>
          <span className="eyebrow">Our platform</span>
          <h2 className="h-section">One platform to power your entire voice AI stack.</h2>
        </div>
        <div className="grid-4">
          {PRODUCTS.map(({ to, icon: Ic, color, title, text }) => (
            <Link to={to} key={title} className="product-card">
              <div className="product-icon" style={{ background: `${color}22`, color }}><Ic size={24} /></div>
              <h3 style={{ fontSize: 20 }}>{title}</h3>
              <p className="muted" style={{ fontSize: 14 }}>{text}</p>
              <span className="row accent" style={{ gap: 6, fontWeight: 600, fontSize: 14 }}>Learn more <IconArrowRight size={16} /></span>
            </Link>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="center stack" style={{ marginBottom: 40, justifyItems: 'center' }}>
          <span className="eyebrow">Voice Agent API</span>
          <h2 className="h-section">A single, unified Voice Agent API</h2>
          <p className="lead" style={{ maxWidth: 760 }}>Instead of stitching together separate services, Cuegram runs speech-to-text, LLM orchestration and text-to-speech behind one WebSocket — reducing complexity, latency and cost.</p>
        </div>
        <div className="pipeline">
          {PIPELINE.map(([t, s], i) => (
            <div key={t} className={`pipe-step ${i === hot ? 'hot' : ''}`}>
              <span className="badge">{i + 1}</span>
              {t}
              <small>{s}</small>
            </div>
          ))}
        </div>
        <div className="center" style={{ marginTop: 32 }}>
          <Link to="/console" className="btn btn-primary btn-lg">Try It Now</Link>
        </div>
      </section>

      <section className="section">
        <div className="grid-2" style={{ alignItems: 'center', gap: 48 }}>
          <div className="stack">
            <span className="eyebrow">Developers</span>
            <h2 className="h-section">Unlock voice AI with an API call</h2>
            <p className="lead">Send audio, get a transcript. Send text, get speech. Every request is metered per project, visible in usage logs and billed against your credit.</p>
            <div className="row wrap">
              <Link to="/docs" className="btn btn-outline">Read the docs</Link>
              <Link to="/signup" className="btn btn-primary">Get an API key</Link>
            </div>
          </div>
          <CodeTabs samples={{
            cURL: `curl -X POST "https://your-host/v1/listen?model=cue-base&smart_format=true&diarize=true" \\
  -H "Authorization: Token $CUEGRAM_API_KEY" \\
  -H "Content-Type: audio/wav" \\
  --data-binary @call.wav`,
            Python: `import os, requests

r = requests.post(
    "https://your-host/v1/speak",
    params={"model": "lyra-heart-en"},
    headers={"Authorization": f"Token {os.environ['CUEGRAM_API_KEY']}"},
    json={"text": "Hello from Cuegram!"},
)
open("hello.mp3", "wb").write(r.content)`,
            JavaScript: `const ws = new WebSocket("wss://your-host/v1/listen?interim_results=true",
  ["token", process.env.CUEGRAM_API_KEY]);
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.type === "Results") console.log(msg.channel.alternatives[0].transcript);
};`,
          }} />
        </div>
      </section>

      <section className="section">
        <div className="center stack" style={{ marginBottom: 40, justifyItems: 'center' }}>
          <h2 className="h-section">Choose your Voice AI journey</h2>
          <p className="lead">Pick the path that fits your business and technical requirements.</p>
        </div>
        <div className="grid-3">
          {[
            [IconCode, 'Build with APIs', 'For developers and product teams ready to move fast with flexible APIs.', '/signup', 'Start Building'],
            [IconUsers, 'Integrate Cuegram', 'For platforms embedding voice AI for their own customers, with per-project keys and usage.', '/contact', 'Become a Partner'],
            [IconBuilding, 'Custom deployments', 'For enterprises with unique workflows, volume pricing and compliance needs.', '/contact', 'Talk to Sales'],
          ].map(([Ic, t, d, to, cta]) => (
            <div key={t} className="card stack">
              <Ic size={28} style={{ color: 'var(--accent)' }} />
              <h3 style={{ fontSize: 22 }}>{t}</h3>
              <p className="muted">{d}</p>
              <Link to={to} className="btn btn-outline" style={{ justifySelf: 'start' }}>{cta}</Link>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="cta-band">
          <h2 className="h-section">Start building with $200 in free credit</h2>
          <p className="lead">No credit card required. Create a project, get an API key and make your first request in minutes.</p>
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            <Link to="/signup" className="btn btn-primary btn-lg">Sign up for free</Link>
            <Link to="/contact" className="btn btn-outline btn-lg">Get a demo</Link>
          </div>
        </div>
      </section>
    </>
  );
}

function Wave() {
  const bars = Array.from({ length: 96 }, (_, i) => 20 + Math.abs(Math.sin(i * 0.35) * 60 + Math.sin(i * 0.11) * 40));
  return (
    <svg className="wave" viewBox="0 0 960 160" preserveAspectRatio="none" aria-hidden="true">
      {bars.map((h, i) => <rect key={i} x={i * 10} y={160 - h} width="5" height={h} rx="2.5" fill="#fff" opacity={0.25 + (i % 5) * 0.08} />)}
    </svg>
  );
}

const DEMO_TEXT = "Hi! I'm a Lyra voice from Cuegram. I can read your product updates, answer customer calls, or narrate your next podcast.";

function TryTts() {
  const catalog = useCatalog();
  const [voice, setVoice] = useState('lyra-heart-en');
  const [text, setText] = useState(DEMO_TEXT);
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');
  const audio = useRef(null);
  const urlRef = useRef(null);

  async function play() {
    if (state === 'playing') { audio.current?.pause(); setState('idle'); return; }
    setState('loading');
    setError('');
    try {
      const res = await fetch('/api/demo/speak', { method: 'POST', headers: { 'content-type': 'application/json', 'x-cuegram': '1' }, body: JSON.stringify({ text, model: voice }) });
      if (!res.ok) throw new Error((await res.json()).err_msg);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(await res.blob());
      audio.current.src = urlRef.current;
      await audio.current.play();
      setState('playing');
    } catch (e) {
      setError(e.message);
      setState('idle');
    }
  }

  return (
    <div className="demo-box">
      <div className="stack">
        <span className="eyebrow">Live demo</span>
        <h2 style={{ fontSize: 32 }}>Hear a Lyra voice</h2>
        <textarea className="textarea" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} aria-label="Text to speak" />
        <div className="row-between">
          <span className="muted" style={{ fontSize: 13 }}>{text.length} / 300</span>
          <button className="btn btn-primary" onClick={play} disabled={!text.trim() || state === 'loading'}>
            {state === 'loading' ? <Spinner /> : state === 'playing' ? <IconStop size={16} /> : <IconPlay size={16} />}
            {state === 'playing' ? 'Stop' : 'Speak'}
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
        <audio ref={audio} onEnded={() => setState('idle')} hidden />
      </div>
      <div style={{ background: 'var(--bg-2)', borderLeft: '1px solid var(--border)', maxHeight: 360, overflowY: 'auto' }} className="stack-sm">
        <span className="label">Voice</span>
        {(catalog?.tts || []).slice(0, 12).map((v) => (
          <button key={v.id} className={`voice-row ${voice === v.id ? 'active' : ''}`} onClick={() => setVoice(v.id)}>
            <span className="voice-orb" style={{ background: orbGradient(v.id) }} />
            <span className="grow"><strong>{v.name}</strong> <span className="muted" style={{ fontSize: 13 }}>{v.accent} {v.gender}</span></span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function orbGradient(seed) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `radial-gradient(circle at 35% 30%, hsl(${h} 90% 80%), hsl(${(h + 40) % 360} 85% 55%) 45%, hsl(${(h + 200) % 360} 70% 30%))`;
}
