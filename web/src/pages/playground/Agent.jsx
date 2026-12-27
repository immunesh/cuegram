import { useEffect, useRef, useState } from 'react';
import { useProject } from '../console/ConsoleApp.jsx';
import { useCatalog } from '../../lib/auth.jsx';
import { api, playgroundKey, wsUrl } from '../../lib/api.js';
import { startMic, PcmPlayer } from '../../lib/audio.js';
import { agentSamples } from '../../lib/codegen.js';
import { CodeTabs, Switch, useAsync, useToast } from '../../components/ui.jsx';
import { IconHeadset, IconMic, IconStop } from '../../components/Icons.jsx';

const PRESETS = {
  General: {
    greeting: 'Hello! How may I help you?',
    prompt: '# Role\nYou are a general-purpose virtual assistant speaking to users over the phone. Help them find accurate, helpful information on a wide range of everyday topics.\n\n# Style\n- Be warm, concise and conversational.\n- Ask a clarifying question when a request is ambiguous.\n- If you do not know something, say so plainly.',
  },
  'Customer support': {
    greeting: 'Thanks for calling Northwind support. What can I help you with today?',
    prompt: '# Role\nYou are a customer support agent for Northwind, an online furniture store.\n\n# Policies\n- Orders ship in 3-5 business days.\n- Lost packages: open an investigation and offer a free replacement or a full refund.\n- Returns are accepted within 30 days.\n\n# Style\nEmpathetic, efficient, and always confirm the next step before ending.',
  },
  Healthcare: {
    greeting: "Hello, you've reached the Riverside Clinic scheduling line. How can I help?",
    prompt: '# Role\nYou schedule appointments and answer general questions for Riverside Clinic. Clinic hours are Monday to Friday, 8am to 6pm.\n\n# Rules\n- Never give medical advice or diagnoses. For urgent symptoms, tell the caller to contact emergency services.\n- Collect name, date of birth and preferred time to book.',
  },
  Sales: {
    greeting: 'Hi there! Thanks for your interest in Cuegram. What are you hoping to build?',
    prompt: '# Role\nYou are a friendly sales development rep for Cuegram, a voice AI platform (speech-to-text, text-to-speech, voice agents).\n\n# Goals\n- Understand the caller\'s use case, volume and timeline.\n- Explain relevant products briefly.\n- Offer to book a demo with an account executive.',
  },
  'Financial services': {
    greeting: 'Welcome to Harbor Bank. How can I assist you today?',
    prompt: '# Role\nYou are a virtual assistant for Harbor Bank. You can explain account types, card replacement, and branch hours (9am-5pm weekdays).\n\n# Rules\n- Never ask for full card numbers, PINs or passwords.\n- For account-specific actions, explain that identity verification is required and offer to transfer to a banker.',
  },
  Custom: { greeting: '', prompt: 'You are a helpful voice assistant.' },
};

const FUNCTIONS = {
  arithmetic: {
    label: 'Arithmetic (Example)',
    def: { name: 'calculate', description: 'Perform basic arithmetic on two numbers.', parameters: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' }, operation: { type: 'string', enum: ['add', 'subtract', 'multiply', 'divide'] } }, required: ['a', 'b', 'operation'] } },
    run: ({ a, b, operation }) => ({ result: { add: a + b, subtract: a - b, multiply: a * b, divide: b === 0 ? 'undefined (division by zero)' : a / b }[operation] }),
  },
  time: {
    label: 'Current time (Example)',
    def: { name: 'get_current_time', description: "Get the current date and time in the user's timezone.", parameters: { type: 'object', properties: {} } },
    run: () => ({ now: new Date().toLocaleString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  },
  end: {
    label: 'End Conversation (Example)',
    def: { name: 'end_conversation', description: 'End the call when the user says goodbye or has nothing else to discuss.', parameters: { type: 'object', properties: { reason: { type: 'string' } } } },
    run: () => ({ ended: true }),
  },
};

export default function AgentPlayground() {
  const { project } = useProject();
  const catalog = useCatalog();
  const toast = useToast();
  const status = useAsync(() => api('/status'), []);
  const providers = status.data?.llm.providers || {};
  const [preset, setPreset] = useState('General');
  const [cfg, setCfg] = useState({
    voice: 'lyra-heart-en', provider: '', model: '', temperature: '', greeting: PRESETS.General.greeting, prompt: PRESETS.General.prompt,
    functions: { arithmetic: true, time: false, end: true }, listenModel: 'cue-lite', keyterms: [], interruptions: true,
  });
  const [keyterm, setKeyterm] = useState('');
  const [section, setSection] = useState('settings');
  const [right, setRight] = useState('agent');
  const [state, setState] = useState('idle'); // idle | connecting | live
  const [phase, setPhase] = useState('listening'); // listening | user | thinking | speaking
  const [chat, setChat] = useState([]);
  const [events, setEvents] = useState([]);
  const [latency, setLatency] = useState(null);
  const [level, setLevel] = useState(0);
  const [typed, setTyped] = useState('');
  const ws = useRef(null);
  const mic = useRef(null);
  const player = useRef(null);
  const raf = useRef(0);
  const chatEnd = useRef(null);

  useEffect(() => {
    if (!cfg.provider && status.data?.llm.default) {
      const p = status.data.llm.default;
      setCfg((c) => ({ ...c, provider: p, model: p === 'anthropic' ? status.data.llm.anthropicModel : '' }));
    }
  }, [status.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => hangUp(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: 'nearest' }); }, [chat]);

  const settings = {
    type: 'Settings',
    audio: { input: { encoding: 'linear16', sample_rate: 16000 }, output: { encoding: 'linear16', sample_rate: 24000, container: 'none' } },
    agent: {
      language: 'en',
      listen: { provider: { type: 'cuegram', model: cfg.listenModel, keyterms: cfg.keyterms } },
      think: {
        provider: { type: cfg.provider || undefined, model: cfg.model || undefined, ...(cfg.temperature !== '' && cfg.provider !== 'anthropic' ? { temperature: Number(cfg.temperature) } : {}) },
        prompt: cfg.prompt,
        functions: Object.entries(cfg.functions).filter(([, on]) => on).map(([k]) => FUNCTIONS[k].def),
      },
      speak: { provider: { type: 'cuegram', model: cfg.voice } },
      ...(cfg.greeting ? { greeting: cfg.greeting } : {}),
    },
  };

  const log = (dir, data) => setEvents((e) => [...e.slice(-300), { dir, data }]);
  const send = (obj) => { if (ws.current?.readyState === 1) { ws.current.send(JSON.stringify(obj)); log('out', obj); } };

  async function start() {
    setState('connecting');
    setChat([]); setEvents([]); setLatency(null);
    try {
      const key = await playgroundKey(project.id);
      player.current = new PcmPlayer(24000);
      player.current.onIdle = () => setPhase((p) => (p === 'speaking' ? 'listening' : p));
      const sock = new WebSocket(wsUrl('/agent/converse'), ['token', key]);
      sock.binaryType = 'arraybuffer';
      ws.current = sock;
      sock.onmessage = async (e) => {
        if (typeof e.data !== 'string') { player.current?.play(e.data); return; }
        const msg = JSON.parse(e.data);
        log('in', msg);
        switch (msg.type) {
          case 'Welcome': sock.send(JSON.stringify(settings)); log('out', settings); break;
          case 'SettingsApplied':
            mic.current = await startMic({
              onChunk: (buf) => {
                if (sock.readyState !== 1) return;
                if (!cfg.interruptions && player.current?.playing) return;
                sock.send(buf);
              },
              onLevel: (l) => !player.current?.playing && setLevel(l),
            });
            setState('live');
            break;
          case 'UserStartedSpeaking': player.current?.clear(); setPhase('user'); break;
          case 'AgentThinking': setPhase('thinking'); break;
          case 'AgentStartedSpeaking': setPhase('speaking'); setLatency(msg); break;
          case 'ConversationText': setChat((c) => [...c, { role: msg.role, content: msg.content }]); break;
          case 'FunctionCallRequest':
            for (const fn of msg.functions) {
              const entry = Object.values(FUNCTIONS).find((f) => f.def.name === fn.name);
              const result = entry ? entry.run(JSON.parse(fn.arguments || '{}')) : { error: `Unknown function ${fn.name}` };
              setChat((c) => [...c, { role: 'system', content: `⚙ ${fn.name}(${fn.arguments}) → ${JSON.stringify(result)}` }]);
              send({ type: 'FunctionCallResponse', id: fn.id, name: fn.name, content: JSON.stringify(result) });
              if (fn.name === 'end_conversation') setTimeout(hangUp, 4000);
            }
            break;
          case 'Error': toast(msg.description, 'error'); break;
          default:
        }
      };
      sock.onclose = () => { cleanup(); setState('idle'); };
      sock.onerror = () => toast('Connection to the agent failed.', 'error');
      const tick = () => {
        if (player.current?.playing) setLevel(player.current.level());
        raf.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      toast(e.message || 'Microphone permission was denied.', 'error');
      hangUp();
    }
  }

  function cleanup() {
    cancelAnimationFrame(raf.current);
    mic.current?.stop();
    mic.current = null;
    player.current?.close();
    player.current = null;
    setLevel(0);
    setPhase('listening');
  }

  function hangUp() {
    if (ws.current && ws.current.readyState <= 1) ws.current.close();
    cleanup();
    setState('idle');
  }

  const choosePreset = (name) => { setPreset(name); setCfg({ ...cfg, greeting: PRESETS[name].greeting, prompt: PRESETS[name].prompt }); };
  const llmModels = cfg.provider ? catalog?.llm[cfg.provider] || [] : [];
  const live = state !== 'idle';

  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="pg-head"><h1 className="row" style={{ fontSize: 22, fontWeight: 600 }}><IconHeadset /> Voice Agent</h1></div>
      <div className="pg">
        <div className="stack">
          <div className="tabs">
            <button className={`tab ${section === 'settings' ? 'active' : ''}`} onClick={() => setSection('settings')}>Voice Agent Settings</button>
            <button className={`tab ${section === 'code' ? 'active' : ''}`} onClick={() => setSection('code')}>Code Sample</button>
          </div>
          {section === 'code' ? <CodeTabs samples={agentSamples(settings)} /> : (
            <div className="stack">
              <div className="row wrap"><span className="muted">Try a use case:</span>
                {Object.keys(PRESETS).map((p) => <button key={p} className={`preset ${preset === p ? 'active' : ''}`} disabled={live} onClick={() => choosePreset(p)}>{p}</button>)}
              </div>
              {live && <div className="notice info">Settings are locked while you're talking to the agent. Hang up to change them.</div>}
              <fieldset disabled={live} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
                <div className="card stack">
                  <h3 style={{ fontSize: 18 }}>Voice</h3>
                  <label className="field"><span>Provider</span><select className="select" value="cuegram" disabled><option value="cuegram">Cuegram Lyra</option></select></label>
                  <label className="field"><span>Voice</span>
                    <select className="select" value={cfg.voice} onChange={(e) => setCfg({ ...cfg, voice: e.target.value })}>
                      {(catalog?.tts || []).map((v) => <option key={v.id} value={v.id}>{v.name} — {v.accent} {v.gender}</option>)}
                    </select>
                  </label>
                </div>
                <div className="card stack">
                  <h3 style={{ fontSize: 18 }}>LLM</h3>
                  <div className="grid-2">
                    <label className="field"><span>Provider</span>
                      <select className="select" value={cfg.provider} onChange={(e) => setCfg({ ...cfg, provider: e.target.value, model: e.target.value === 'anthropic' ? status.data.llm.anthropicModel : '' })}>
                        {[['anthropic', 'Anthropic (Claude)'], ['open_ai', 'OpenAI-compatible'], ['local', 'Local (on-server)']].map(([k, l]) => <option key={k} value={k} disabled={!providers[k]}>{l}{providers[k] ? '' : ' — not configured'}</option>)}
                      </select>
                    </label>
                    <label className="field"><span>Model</span>
                      <select className="select" value={cfg.model} onChange={(e) => setCfg({ ...cfg, model: e.target.value })}>
                        {cfg.provider !== 'anthropic' && <option value="">Server default</option>}
                        {llmModels.filter((m) => cfg.provider === 'anthropic').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </select>
                    </label>
                  </div>
                  {cfg.provider === 'local' && <div className="notice warn" style={{ fontSize: 13 }}>The local model is small (0.5B parameters) and runs on CPU: good for testing the pipeline offline, but answers can be wrong. Configure ANTHROPIC_API_KEY for production-quality conversations.</div>}
                  <label className="field"><span>Greeting <span className="muted">(optional)</span></span>
                    <input className="input" maxLength={500} value={cfg.greeting} onChange={(e) => setCfg({ ...cfg, greeting: e.target.value })} placeholder="If blank, the agent waits for the user to speak first." />
                    <span className="hint">Characters: {cfg.greeting.length} / 500</span>
                  </label>
                  <label className="field"><span>Agent prompt</span>
                    <textarea className="textarea mono" style={{ minHeight: 200, fontSize: 13 }} maxLength={25000} value={cfg.prompt} onChange={(e) => setCfg({ ...cfg, prompt: e.target.value })} />
                    <span className="hint">Characters: {cfg.prompt.length} / 25000</span>
                  </label>
                  {cfg.provider !== 'anthropic' && (
                    <label className="field"><span>LLM temperature <span className="muted">(optional)</span></span>
                      <input className="input" type="number" min="0" max="2" step="0.1" value={cfg.temperature} onChange={(e) => setCfg({ ...cfg, temperature: e.target.value })} />
                    </label>
                  )}
                </div>
                <div className="card stack">
                  <h3 style={{ fontSize: 18 }}>Functions</h3>
                  <p className="muted" style={{ fontSize: 14 }}>Function calling lets the LLM act: the agent sends a FunctionCallRequest, this page runs it and replies with the result.{cfg.provider === 'local' ? ' Not supported by the local model.' : ''}</p>
                  {Object.entries(FUNCTIONS).map(([k, f]) => (
                    <label key={k} className="check"><input type="checkbox" checked={cfg.functions[k]} onChange={(e) => setCfg({ ...cfg, functions: { ...cfg.functions, [k]: e.target.checked } })} /><span><strong>{f.label}</strong><div className="muted mono" style={{ fontSize: 12 }}>{f.def.name} — {f.def.description}</div></span></label>
                  ))}
                </div>
                <div className="card stack">
                  <h3 style={{ fontSize: 18 }}>Transcription</h3>
                  <label className="field"><span>Transcription model</span>
                    <select className="select" value={cfg.listenModel} onChange={(e) => setCfg({ ...cfg, listenModel: e.target.value })}>
                      {(catalog?.stt || []).map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === 'cue-lite' ? ' (lowest latency)' : ''}</option>)}
                    </select>
                  </label>
                  <div className="field"><span>Keyterms</span>
                    <div className="row"><input className="input" value={keyterm} onChange={(e) => setKeyterm(e.target.value)} placeholder="Product names, jargon…" />
                      <button type="button" className="btn btn-outline" onClick={() => { if (keyterm.trim()) { setCfg({ ...cfg, keyterms: [...cfg.keyterms, keyterm.trim()] }); setKeyterm(''); } }}>+ Add Keyterm</button></div>
                    <div className="row wrap">{cfg.keyterms.map((k) => <button type="button" key={k} className="badge" style={{ border: 0, cursor: 'pointer' }} onClick={() => setCfg({ ...cfg, keyterms: cfg.keyterms.filter((x) => x !== k) })}>{k} ✕</button>)}</div>
                  </div>
                  <div className="row-between"><span>Allow interruptions (barge-in)</span><Switch label="Allow interruptions" checked={cfg.interruptions} onChange={(v) => setCfg({ ...cfg, interruptions: v })} /></div>
                  <span className="hint">Use headphones for the best barge-in experience; speakers can echo the agent's voice back into the mic.</span>
                </div>
              </fieldset>
            </div>
          )}
        </div>

        <div className="stack" style={{ alignContent: 'start', position: 'sticky', top: 96 }}>
          <div className="tabs">
            <button className={`tab ${right === 'agent' ? 'active' : ''}`} onClick={() => setRight('agent')}>Agent</button>
            <button className={`tab ${right === 'console' ? 'active' : ''}`} onClick={() => setRight('console')}>Developer Console ({events.length})</button>
          </div>
          {right === 'agent' ? (
            <div className="card stack" style={{ justifyItems: 'center' }}>
              <div className={`orb ${!live ? 'idle' : phase === 'speaking' ? 'agent' : ''}`} style={{ transform: `scale(${1 + level * 0.25})` }}>
                <span>{!live ? 'Ready' : state === 'connecting' ? 'Connecting…' : { listening: 'Listening', user: 'Hearing you', thinking: 'Thinking…', speaking: 'Speaking' }[phase]}</span>
              </div>
              {!live ? (
                <button className="btn btn-primary btn-lg" onClick={start} disabled={!cfg.provider}><IconMic size={18} /> Talk To Your Agent</button>
              ) : (
                <button className="btn btn-danger btn-lg" onClick={hangUp}><IconStop size={16} /> Hang up</button>
              )}
              {latency && <span className="muted" style={{ fontSize: 13 }}>Last reply: {latency.total_latency.toFixed(2)}s total · {latency.ttt_latency.toFixed(2)}s to first token · {latency.tts_latency.toFixed(2)}s TTS</span>}
              <div className="chat" style={{ width: '100%' }}>
                {chat.map((m, i) => <div key={i} className={`bubble ${m.role}`}>{m.content}</div>)}
                <div ref={chatEnd} />
              </div>
              {state === 'live' && (
                <form className="row" style={{ width: '100%' }} onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { send({ type: 'InjectUserMessage', content: typed.trim() }); setTyped(''); } }}>
                  <input className="input" placeholder="…or type a message" value={typed} onChange={(e) => setTyped(e.target.value)} />
                  <button className="btn btn-outline">Send</button>
                </form>
              )}
            </div>
          ) : (
            <div className="card event-log" style={{ maxHeight: 640 }}>
              {!events.length && <p className="muted">WebSocket messages appear here.</p>}
              {events.map((e, i) => <div key={i} className={e.dir}>{e.dir === 'in' ? '← ' : '→ '}{JSON.stringify(e.data)}</div>)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
