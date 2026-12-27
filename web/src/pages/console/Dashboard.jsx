import { Link } from 'react-router-dom';
import { useProject } from './ConsoleApp.jsx';
import { api } from '../../lib/api.js';
import { useAsync, CodeTabs, CopyButton } from '../../components/ui.jsx';
import { usd, num, duration } from '../../lib/format.js';
import { IconEar, IconMic, IconHeadset, IconBrain, IconLines, IconWave } from '../../components/Icons.jsx';

const PLAN_NAME = { payg: 'Pay As You Go', growth: 'Growth', enterprise: 'Enterprise' };

export default function Dashboard() {
  const { project } = useProject();
  const base = `/project/${project.id}`;
  const usage = useAsync(() => api(`/projects/${project.id}/usage`), [project.id]);
  const status = useAsync(() => api('/status'), []);
  const t = usage.data?.totals;

  return (
    <div className="page">
      <h1 className="page-title" style={{ fontSize: 'clamp(30px, 4vw, 48px)' }}>{project.name}</h1>
      <div className="row mono muted" style={{ marginTop: 8, marginBottom: 32, gap: 8 }}>
        Project ID: {project.id} <CopyButton text={project.id} className="icon-btn" />
      </div>

      <div className="grid-2">
        <div className="card" style={{ display: 'grid', alignContent: 'space-between', gap: 40, minHeight: 300 }}>
          <div className="stack-sm">
            <h2 style={{ fontSize: 26, fontWeight: 500 }}>Create API Key</h2>
            <p className="muted" style={{ fontSize: 18 }}>Authenticate your API requests.</p>
            <p className="muted" style={{ fontSize: 14 }}>{project.keyCount ? `${project.keyCount} active key${project.keyCount === 1 ? '' : 's'} in this project.` : 'You have no keys yet.'}</p>
          </div>
          <Link to={`${base}/keys?create=1`} className="btn btn-primary btn-lg" style={{ justifySelf: 'start' }}>Create API Key</Link>
        </div>
        <div className="card" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, minHeight: 300 }}>
          <div style={{ display: 'grid', alignContent: 'space-between', gap: 24, borderRight: '1px solid var(--border)', paddingRight: 24 }}>
            <div>
              <h2 style={{ fontSize: 26, fontWeight: 500 }}>Credit</h2>
              <div className="big-credit">{usd(project.balance, 2)}</div>
            </div>
            <Link to={`${base}/billing`} className="btn btn-outline btn-lg">View Billing &amp; Plans</Link>
          </div>
          <div className="stack-sm" style={{ alignContent: 'start', paddingTop: 30 }}>
            <span className="muted" style={{ fontSize: 18 }}>Your plan:</span>
            <span style={{ fontSize: 34, fontWeight: 500, lineHeight: 1.15 }}>{PLAN_NAME[project.plan]}</span>
            {project.plan === 'payg' && <p className="muted" style={{ fontSize: 16 }}><Link className="accent" to={`${base}/billing`}>Upgrade</Link> to receive better rates &amp; benefits.</p>}
          </div>
        </div>
      </div>

      <div className="grid-4" style={{ marginTop: 20 }}>
        <Tile label="Requests (30 days)" value={t ? num(t.requests) : '—'} />
        <Tile label="Audio processed" value={t ? duration(t.hours * 3600) : '—'} />
        <Tile label="Characters synthesized" value={t ? num(t.characters) : '—'} />
        <Tile label="Spend (30 days)" value={t ? usd(t.cost) : '—'} />
      </div>

      <div className="row" style={{ margin: '48px 0 20px', gap: 14 }}>
        <span style={{ fontSize: 34 }} aria-hidden="true">🎙️</span>
        <h2 style={{ fontSize: 32, fontWeight: 500 }}>Explore APIs</h2>
      </div>
      <div className="grid-3">
        <Explore to={`${base}/playground/stt`} a={IconWave} b={IconLines} ca="#60a5fa" cb="#3b82f6" title="Speech to Text" text="Transcribe recordings or live audio with diarization, formatting and intelligence." />
        <Explore to={`${base}/playground/tts`} a={IconLines} b={IconWave} ca="#f472b6" cb="#db2777" title="Text to Speech" text="Turn text into natural speech with 27 Lyra voices." />
        <Explore to={`${base}/playground/agent`} a={IconHeadset} ca="#a78bfa" title="Voice Agent" text="Talk to an agent that listens, thinks and speaks — with function calling." />
      </div>

      <div className="grid-2" style={{ marginTop: 20 }}>
        <div className="card stack">
          <h3 style={{ fontSize: 20 }}>Make your first request</h3>
          <p className="muted">Create a key, export it, then transcribe a file or generate speech.</p>
          <CodeTabs samples={{
            'Speech to Text': `export CUEGRAM_API_KEY="your-key"\n\ncurl -X POST "${location.origin}/v1/listen?smart_format=true&model=cue-base" \\\n  -H "Authorization: Token $CUEGRAM_API_KEY" \\\n  --data-binary @audio.mp3`,
            'Text to Speech': `curl -X POST "${location.origin}/v1/speak?model=lyra-heart-en" \\\n  -H "Authorization: Token $CUEGRAM_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"text": "Hello from Cuegram!"}' -o hello.mp3`,
          }} />
        </div>
        <div className="card stack">
          <h3 style={{ fontSize: 20 }}>Platform status</h3>
          <p className="muted" style={{ fontSize: 14 }}>Models load on first use and stay in memory.</p>
          {status.data && (
            <div className="stack-sm">
              {[['cue-lite', 'Cue Lite (STT)'], ['cue-base', 'Cue Base (STT)'], ['cue-pro', 'Cue Pro (STT)'], ['tts', 'Lyra (TTS)'], ['diarizer', 'Speaker diarization'], ['llm', 'Local LLM']].map(([k, label]) => {
                const s = status.data.models[k];
                return (
                  <div key={k} className="row-between" style={{ fontSize: 14 }}>
                    <span>{label}</span>
                    {s?.state === 'ready' ? <span className="badge badge-green">Ready</span>
                      : s?.state === 'loading' ? <span className="badge badge-amber">Loading {s.progress ? `${s.progress}%` : ''}</span>
                      : s?.state === 'error' ? <span className="badge badge-red" title={s.error}>Error</span>
                      : <span className="badge">Loads on first use</span>}
                  </div>
                );
              })}
              <div className="divider" style={{ margin: '6px 0' }} />
              <div className="row-between" style={{ fontSize: 14 }}>
                <span>LLM for agents &amp; intelligence</span>
                <span className="badge badge-violet">{status.data.llm.default === 'anthropic' ? status.data.llm.anthropicModel : status.data.llm.default === 'open_ai' ? 'OpenAI-compatible' : status.data.llm.default === 'local' ? 'Local Qwen 0.5B' : 'None'}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const Tile = ({ label, value }) => <div className="card card-tight stat"><span className="l">{label}</span><span className="v">{value}</span></div>;

function Explore({ to, a: A, b: B, ca, cb, title, text }) {
  return (
    <Link to={to} className="explore-card">
      <div className="flow-icons">
        <span className="ic" style={{ background: ca, color: '#fff' }}><A /></span>
        {B && <><span className="muted">→</span><span className="ic" style={{ background: cb, color: '#fff' }}><B /></span></>}
      </div>
      <h3 style={{ fontSize: 20 }}>{title}</h3>
      <p className="muted" style={{ fontSize: 14 }}>{text}</p>
    </Link>
  );
}

export { IconEar, IconMic, IconBrain };
