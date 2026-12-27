import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Backdrop, LiquidScene } from '../../components/Liquid.jsx';
import { useCatalog } from '../../lib/auth.jsx';
import { Spinner } from '../../components/ui.jsx';

const fmt = (v, unit) => `$${unit === 'hour' ? (v * 60).toFixed(3) : v.toFixed(4)}/${unit === 'hour' ? 'hr' : 'min'}`;

const FAQ = [
  ['How much does Speech-to-Text cost per hour?', 'Multiply the per-minute rate by 60. For example Cue Base pre-recorded is $0.0043/min, or $0.258 per audio hour on Pay As You Go. Use the $/hour toggle above to see every model.'],
  ['Do you charge for silence or round up audio time?', 'Pre-recorded audio is billed on its exact duration in seconds. Streaming is billed on the audio you send while the connection is open. Nothing is rounded up to the minute.'],
  ['What is included in the $200 free credit?', 'Every new account receives $200 of credit in its first project that can be spent on any API — speech-to-text, text-to-speech, voice agents and intelligence. It does not expire.'],
  ['How do you calculate costs for multichannel audio?', 'With multichannel=true each channel is transcribed independently, so a two-channel call is billed as twice its duration.'],
  ['What is the difference between Pay As You Go and Growth?', 'Growth is an annual prepaid commitment starting at $4,000 that unlocks 15% lower rates and higher concurrency. Pay As You Go has no minimums.'],
  ['How does pricing work for the Voice Agent API?', 'Voice agents are billed per minute of connection time after Settings are applied. Bringing your own LLM endpoint uses the lower BYO rate.'],
  ['How is Text-to-Speech billed?', 'Per character of input text, at $0.030 per 1,000 characters on Pay As You Go.'],
  ['What happens if I exceed my concurrency limit?', 'Additional requests receive HTTP 429 until an in-flight request finishes. Upgrade or contact sales for higher limits.'],
  ['Can I deploy on-premise or in a private cloud?', 'Yes. Cuegram is self-hostable: the models run on your own CPU servers and the platform stores data in a local database.'],
];

export default function Pricing() {
  const c = useCatalog();
  const [mode, setMode] = useState('streaming');
  const [unit, setUnit] = useState('min');
  if (!c) return <div className="section center"><Spinner /></div>;
  const growth = (v) => v * (1 - c.plans.growth.discount);

  return (
    <>
      <section className="page-hero">
        <Backdrop />
        <LiquidScene scene="page" />
        <div className="hero-wrap"><div className="hero-inner">
          <h1 className="h-display">Cuegram Pricing</h1>
          <p className="lead"><strong style={{ color: 'var(--text)' }}>Straightforward costs for projects at any scale.</strong> Whether you are exploring or deploying at scale, plans are built for building — not contract negotiation.</p>
        </div></div>
      </section>

      <section className="section" style={{ paddingTop: 64, paddingBottom: 48 }}>
        <div className="price-plans">
          <div className="plan featured">
            <span className="badge badge-accent" style={{ justifySelf: 'start' }}>Most popular</span>
            <h3 style={{ fontSize: 22 }}>Pay As You Go</h3>
            <div><div className="price">$200</div><span className="muted">free credit, then pay as you go</span></div>
            <p className="muted">No minimums. No expiration. <strong style={{ color: 'var(--text)' }}>No credit card required.</strong></p>
            <ul>
              <li>All endpoints and public models</li>
              <li>Up to {c.plans.payg.concurrency.listen} concurrent REST transcriptions</li>
              <li>Up to {c.plans.payg.concurrency['listen-stream']} concurrent streams</li>
              <li>Up to {c.plans.payg.concurrency.agent} concurrent voice agents</li>
              <li>Community support</li>
            </ul>
            <Link to="/signup" className="btn btn-primary">Sign Up Free</Link>
          </div>
          <div className="plan">
            <span className="badge badge-violet" style={{ justifySelf: 'start' }}>Save {Math.round(c.plans.growth.discount * 100)}%</span>
            <h3 style={{ fontSize: 22 }}>Growth</h3>
            <div><div className="price">$4K+</div><span className="muted">/ year, prepaid credits</span></div>
            <p className="muted">Credits are redeemed against actual usage.</p>
            <ul>
              <li>Everything in Pay As You Go</li>
              <li>{Math.round(c.plans.growth.discount * 100)}% lower rates on every API</li>
              <li>Up to {c.plans.growth.concurrency['listen-stream']} concurrent streams</li>
              <li>Up to {c.plans.growth.concurrency.agent} concurrent voice agents</li>
              <li>Priority email support</li>
            </ul>
            <Link to="/signup" className="btn btn-white">Get Started</Link>
          </div>
          <div className="plan">
            <span className="badge" style={{ justifySelf: 'start' }}>Custom</span>
            <h3 style={{ fontSize: 22 }}>Enterprise</h3>
            <div><div className="price">Let's talk</div><span className="muted">volume pricing</span></div>
            <p className="muted">For large volumes, data or deployment requirements, or support needs.</p>
            <ul>
              <li>Custom concurrency and SLAs</li>
              <li>Dedicated deployment and model tuning</li>
              <li>Security reviews and DPAs</li>
              <li>Named support engineer</li>
            </ul>
            <Link to="/contact" className="btn btn-outline">Contact Sales</Link>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 48 }}>
        <div className="stack" style={{ gap: 48 }}>
          <div className="stack">
            <h2 className="h-section">Speech to Text</h2>
            <p className="lead">World-class speech recognition with word-level timestamps, speaker diarization, smart formatting, redaction and more.</p>
            <div className="row wrap">
              <div className="pill-tabs">
                <button className={mode === 'streaming' ? 'active' : ''} onClick={() => setMode('streaming')}>Streaming</button>
                <button className={mode === 'prerecorded' ? 'active' : ''} onClick={() => setMode('prerecorded')}>Pre-Recorded</button>
              </div>
              <div className="pill-tabs">
                <button className={unit === 'min' ? 'active' : ''} onClick={() => setUnit('min')}>$/minute</button>
                <button className={unit === 'hour' ? 'active' : ''} onClick={() => setUnit('hour')}>$/hour</button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="table price-table">
                <caption className="muted" style={{ textAlign: 'left', padding: '10px 16px', captionSide: 'top' }}>{mode === 'streaming' ? 'Streaming' : 'Pre-recorded'} pricing</caption>
                <thead><tr><th>Model</th><th>Pay As You Go</th><th>Growth</th></tr></thead>
                <tbody>
                  {c.stt.map((m) => (
                    <tr key={m.id}>
                      <td><strong>{m.name}</strong><div className="muted" style={{ fontSize: 13 }}>{m.description}</div></td>
                      <td className="num">{fmt(m.price[mode], unit)}</td>
                      <td className="num">{fmt(growth(m.price[mode]), unit)}</td>
                    </tr>
                  ))}
                  <tr><td><strong>Custom</strong></td><td><Link className="accent" to="/contact">Contact Sales</Link></td><td><Link className="accent" to="/contact">Contact Sales</Link></td></tr>
                </tbody>
              </table>
            </div>
            <h3 style={{ fontSize: 22, marginTop: 16 }}>Speech-to-Text Add-ons</h3>
            <div className="table-wrap">
              <table className="table price-table">
                <thead><tr><th>Feature</th><th>Pay As You Go</th><th>Growth</th></tr></thead>
                <tbody>
                  {Object.entries(c.prices.addons).map(([k, a]) => (
                    <tr key={k}><td>{a.name}</td><td className="num">{fmt(a.perMin, unit)}</td><td className="num">{fmt(growth(a.perMin), unit)}</td></tr>
                  ))}
                  <tr><td>Smart formatting, punctuation, utterances, paragraphs, search</td><td>Included</td><td>Included</td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="stack">
            <h2 className="h-section">Text to Speech</h2>
            <p className="lead">Natural, low-latency speech for voice assistants and conversational AI.</p>
            <div className="table-wrap">
              <table className="table price-table">
                <thead><tr><th>Model</th><th>Pay As You Go</th><th>Growth</th></tr></thead>
                <tbody>
                  <tr><td><strong>Lyra</strong> <span className="muted">· {c.tts.length} voices</span></td><td className="num">${c.prices.tts.perThousandChars.toFixed(3)}/1k characters</td><td className="num">${growth(c.prices.tts.perThousandChars).toFixed(4)}/1k characters</td></tr>
                </tbody>
              </table>
            </div>
            <ConcurrencyCalculator />
          </div>

          <div className="stack">
            <h2 className="h-section">Voice Agent API</h2>
            <p className="lead">Real-time conversational agents that handle interruptions and take actions.</p>
            <div className="table-wrap">
              <table className="table price-table">
                <thead><tr><th>Tier</th><th>Pay As You Go</th><th>Growth</th></tr></thead>
                <tbody>
                  <tr><td>Standard (Cuegram-hosted LLM)</td><td className="num">{fmt(c.prices.agent.standard, unit)}</td><td className="num">{fmt(growth(c.prices.agent.standard), unit)}</td></tr>
                  <tr><td>Bring your own LLM</td><td className="num">{fmt(c.prices.agent.byoLlm, unit)}</td><td className="num">{fmt(growth(c.prices.agent.byoLlm), unit)}</td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="stack">
            <h2 className="h-section">Audio Intelligence</h2>
            <div className="table-wrap">
              <table className="table price-table">
                <thead><tr><th>Feature</th><th>Pay As You Go</th><th>Growth</th></tr></thead>
                <tbody>
                  <tr><td>Summarization, topics, intents, sentiment</td>
                    <td className="num">${c.prices.intelligence.inputPerThousandTokens}/1k input · ${c.prices.intelligence.outputPerThousandTokens}/1k output tokens</td>
                    <td className="num">${growth(c.prices.intelligence.inputPerThousandTokens).toFixed(5)}/1k input · ${growth(c.prices.intelligence.outputPerThousandTokens).toFixed(5)}/1k output</td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="faq stack-sm">
            <h2 className="h-section" style={{ marginBottom: 12 }}>Frequently Asked Questions</h2>
            {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
          </div>
        </div>
      </section>
    </>
  );
}

function ConcurrencyCalculator() {
  const [v, setV] = useState({ perDay: 1500, minutes: 5, hours: 8, peak: 5, chunking: true, speaking: 50 });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value) });
  // Average simultaneous conversations, scaled to peak, times the share of time TTS is generating.
  const avg = (v.perDay / Math.max(1, v.hours)) * (v.minutes / 60);
  const peakConversations = avg * v.peak;
  const tts = Math.ceil(peakConversations * (v.speaking / 100) * (v.chunking ? 0.6 : 1));
  return (
    <details className="card" style={{ marginTop: 8 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Calculate the Text-to-Speech concurrency you need</summary>
      <div className="grid-3" style={{ marginTop: 20 }}>
        <label className="field"><span>Conversations per day</span><input className="input" type="number" min="0" value={v.perDay} onChange={set('perDay')} /></label>
        <label className="field"><span>Average duration (minutes)</span><input className="input" type="number" min="0" value={v.minutes} onChange={set('minutes')} /></label>
        <label className="field"><span>Hours per day with conversations</span><input className="input" type="number" min="1" max="24" value={v.hours} onChange={set('hours')} /></label>
        <label className="field"><span>Peak traffic multiplier</span><input className="input" type="number" min="1" value={v.peak} onChange={set('peak')} /></label>
        <label className="field"><span>% of time TTS is speaking</span><input className="input" type="number" min="0" max="100" value={v.speaking} onChange={set('speaking')} /></label>
        <label className="check" style={{ alignSelf: 'end', paddingBottom: 10 }}><input type="checkbox" checked={v.chunking} onChange={set('chunking')} /> Sentence chunking</label>
      </div>
      <div className="row wrap" style={{ marginTop: 20, gap: 32 }}>
        <div className="stat"><span className="v">{Math.ceil(peakConversations)}</span><span className="l">peak concurrent conversations</span></div>
        <div className="stat"><span className="v accent">{tts}</span><span className="l">TTS connections needed</span></div>
        <div className="stat"><span className="v">{tts <= 45 ? 'Pay As You Go' : tts <= 60 ? 'Growth' : 'Enterprise'}</span><span className="l">recommended plan</span></div>
      </div>
    </details>
  );
}
