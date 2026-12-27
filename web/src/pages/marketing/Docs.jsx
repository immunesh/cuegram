import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { CodeBlock } from '../../components/ui.jsx';
import { Backdrop, LiquidScene } from '../../components/Liquid.jsx';
import { useCatalog } from '../../lib/auth.jsx';

const NAV = [
  ['Getting started', [['intro', 'Introduction'], ['auth', 'Authentication'], ['quickstart', 'Quickstart']]],
  ['Speech-to-Text', [['listen', 'Pre-recorded audio'], ['listen-params', 'Parameters'], ['listen-response', 'Response'], ['listen-stream', 'Live streaming']]],
  ['Text-to-Speech', [['speak', 'REST'], ['speak-stream', 'WebSocket'], ['voices', 'Voices']]],
  ['Voice Agent', [['agent', 'Overview'], ['agent-settings', 'Settings'], ['agent-messages', 'Messages'], ['agent-functions', 'Function calling']]],
  ['Intelligence', [['read', 'Text intelligence']]],
  ['Platform', [['management', 'Management API'], ['grant', 'Temporary tokens'], ['errors', 'Errors & limits']]],
];

const Endpoint = ({ method, path }) => (
  <div className="endpoint"><span className={`method ${method === 'WSS' ? 'ws' : method === 'GET' ? 'get' : method === 'DELETE' ? 'del' : ''}`}>{method}</span>{path}</div>
);

const Params = ({ rows }) => (
  <div className="table-wrap" style={{ margin: '14px 0' }}>
    <table className="table">
      <thead><tr><th>Parameter</th><th>Type</th><th>Description</th></tr></thead>
      <tbody>{rows.map(([n, t, d]) => <tr key={n}><td><code>{n}</code></td><td className="muted">{t}</td><td className="text-2">{d}</td></tr>)}</tbody>
    </table>
  </div>
);

export default function Docs() {
  const loc = useLocation();
  const catalog = useCatalog();
  useEffect(() => {
    if (loc.hash) document.getElementById(loc.hash.slice(1))?.scrollIntoView();
  }, [loc.hash]);

  return (
    <>
    <section className="page-hero short" id="intro">
      <Backdrop />
      <LiquidScene scene="page" />
      <div className="hero-wrap"><div className="hero-inner">
        <h1 className="h-display">Cuegram API</h1>
        <p className="lead">Cuegram exposes REST and WebSocket APIs for speech-to-text, text-to-speech, voice agents and text intelligence. All endpoints live under <code>/v1</code> on your Cuegram host. Requests are billed to the project that owns the API key, and every request appears in the console's usage logs.</p>
      </div></div>
    </section>
    <div className="doc-layout">
      <nav className="doc-nav" aria-label="Documentation">
        {NAV.map(([group, items]) => (
          <div key={group}>
            <div className="group">{group}</div>
            {items.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          </div>
        ))}
      </nav>
      <article className="doc">
        <h2 id="auth">Authentication</h2>
        <p>Create an API key in the console under <strong>API Keys</strong>. Send it in the <code>Authorization</code> header using the <code>Token</code> scheme (<code>Bearer</code> is also accepted):</p>
        <CodeBlock code={'Authorization: Token YOUR_API_KEY'} />
        <p>Browsers cannot set headers on WebSockets, so the key may also be passed as a subprotocol: <code>new WebSocket(url, ["token", key])</code>. For browser apps, mint a short-lived key with <a className="accent" href="#grant">/v1/auth/grant</a> on your backend instead of shipping a long-lived key.</p>
        <p>Keys have a role: <code>member</code> keys can call the speech APIs and read usage; <code>admin</code> keys can also manage keys; <code>owner</code> keys can do everything.</p>

        <h2 id="quickstart">Quickstart</h2>
        <CodeBlock lang="bash" code={`export CUEGRAM_API_KEY=...   # from the console

# Text to speech
curl -X POST "$HOST/v1/speak?model=lyra-heart-en" \\
  -H "Authorization: Token $CUEGRAM_API_KEY" -H "Content-Type: application/json" \\
  -d '{"text": "Hello from Cuegram"}' -o hello.mp3

# Speech to text
curl -X POST "$HOST/v1/listen?smart_format=true" \\
  -H "Authorization: Token $CUEGRAM_API_KEY" --data-binary @hello.mp3`} />

        <h2 id="listen">Pre-recorded audio</h2>
        <Endpoint method="POST" path="/v1/listen" />
        <p>Send audio bytes as the request body (any common container: WAV, MP3, M4A, FLAC, OGG, WebM, MP4 video…), or JSON <code>{'{"url": "https://..."}'}</code> to fetch remote audio. Raw headerless audio needs <code>encoding</code> and <code>sample_rate</code>. Files up to 500 MB are accepted by default.</p>
        <p>Add <code>callback=https://your.app/hook</code> to receive results asynchronously: the API immediately returns <code>{'{"request_id"}'}</code> and later POSTs the full response to your URL.</p>

        <h3 id="listen-params">Parameters</h3>
        <Params rows={[
          ['model', 'string', `Recognition model: ${(catalog?.stt || []).map((m) => m.id).join(', ') || 'cue-lite, cue-base, cue-pro'}. Default cue-base.`],
          ['language', 'string', 'BCP-47 language code (en, es, fr-CA…) or multi to auto-detect. Default en.'],
          ['punctuate', 'boolean', 'Add punctuation and capitalization. Without it, transcripts are lowercase and unpunctuated.'],
          ['smart_format', 'boolean', 'Punctuation plus numerals, currency and other readability formatting.'],
          ['diarize', 'boolean', 'Label speakers (words gain speaker). Beta: works best with 2–4 distinct speakers.'],
          ['utterances', 'boolean', 'Segment speech into utterances; tune the silence gap with utt_split (seconds, default 0.8).'],
          ['paragraphs', 'boolean', 'Group sentences into paragraphs (adds alternatives[].paragraphs).'],
          ['multichannel', 'boolean', 'Transcribe each audio channel independently. Billed per channel.'],
          ['numerals', 'boolean', 'Convert spoken numbers to digits ("twenty five" → 25).'],
          ['profanity_filter', 'boolean', 'Mask profanity in the transcript.'],
          ['redact', 'string[]', 'pci, ssn, email, phone, numbers or pii. Replaced with tags like [CREDIT_CARD_1].'],
          ['keyterm', 'string[]', 'Terms to boost; near-miss recognitions are corrected to the keyterm.'],
          ['search', 'string[]', 'Phrases to locate; returns hits with confidence and timestamps.'],
          ['replace', 'string[]', 'find:replace pairs applied to the transcript.'],
          ['filler_words', 'boolean', 'Keep disfluencies like "uh" and "um" (removed by default).'],
          ['summarize, topics, intents, sentiment, detect_entities', 'boolean', 'Audio intelligence on the transcript (summarize=v2 also accepted).'],
          ['custom_topic, custom_intent', 'string[]', 'Extra topics/intents to detect; custom_topic_mode / custom_intent_mode = extended | strict.'],
          ['tag', 'string[]', 'Labels echoed back in metadata for your own bookkeeping.'],
          ['encoding, sample_rate, channels', 'string, int, int', 'Required for raw audio: linear16, linear32, mulaw, alaw.'],
          ['callback', 'url', 'Deliver results asynchronously to this URL.'],
        ]} />

        <h3 id="listen-response">Response</h3>
        <CodeBlock lang="json" code={`{
  "metadata": {
    "request_id": "5f98b34c-…", "created": "2026-10-20T05:06:26.196Z",
    "duration": 15.19, "channels": 1, "sha256": "…",
    "models": ["5d41d075-…"], "model_info": { "5d41d075-…": { "name": "cue-base", "version": "2026-10-01", "arch": "whisper-base" } }
  },
  "results": {
    "channels": [{
      "search": [{ "query": "refund", "hits": [{ "confidence": 1, "start": 13.02, "end": 13.3, "snippet": "refund" }] }],
      "alternatives": [{
        "transcript": "Hi, I am calling about my order…",
        "confidence": 1,
        "words": [{ "word": "hi", "start": 0.44, "end": 0.72, "confidence": 1, "punctuated_word": "Hi,", "speaker": 0 }],
        "paragraphs": { "transcript": "Speaker 0: …", "paragraphs": [ … ] },
        "entities": [{ "label": "MONEY", "value": "$50", "start_word": 30, "end_word": 31 }]
      }]
    }],
    "utterances": [{ "start": 0.44, "end": 4.1, "speaker": 0, "transcript": "…", "words": [ … ] }],
    "summary": { "result": "success", "short": "…" },
    "topics": { "segments": [ … ] }, "intents": { "segments": [ … ] },
    "sentiments": { "segments": [ … ], "average": { "sentiment": "neutral", "sentiment_score": -0.1 } }
  }
}`} />
        <p>Word <code>confidence</code> is reported as 1.0: the current models do not produce calibrated per-word confidence.</p>

        <h3 id="listen-stream">Live streaming</h3>
        <Endpoint method="WSS" path="/v1/listen" />
        <p>Open a WebSocket with the same query parameters, then send binary audio frames. Containerized audio (WebM/Opus from <code>MediaRecorder</code>, MP3, OGG) is detected automatically; for raw PCM set <code>encoding=linear16&amp;sample_rate=16000</code>.</p>
        <Params rows={[
          ['interim_results', 'boolean', 'Send provisional transcripts (is_final=false) about once per second while someone is speaking.'],
          ['endpointing', 'int | false', 'Milliseconds of silence that finalize an utterance (default 500). false disables silence-based finalization.'],
          ['utterance_end_ms', 'int', 'Emit UtteranceEnd messages after finalized speech.'],
          ['vad_events', 'boolean', 'Emit SpeechStarted when voice activity begins.'],
        ]} />
        <p>Server messages: <code>Results</code> (with <code>is_final</code>, <code>speech_final</code>, <code>start</code>, <code>duration</code>), <code>SpeechStarted</code>, <code>UtteranceEnd</code>, <code>Metadata</code> (on close) and <code>Error</code>. Client control messages: <code>{'{"type":"KeepAlive"}'}</code>, <code>{'{"type":"Finalize"}'}</code> to flush the current utterance, and <code>{'{"type":"CloseStream"}'}</code> to finish. Streams with no audio or KeepAlive for 12 seconds are closed. Diarization is not available on streams.</p>
        <CodeBlock lang="JavaScript" code={`const ws = new WebSocket(\`wss://\${host}/v1/listen?interim_results=true&smart_format=true\`, ["token", key]);
const rec = new MediaRecorder(await navigator.mediaDevices.getUserMedia({ audio: true }));
rec.ondataavailable = (e) => ws.readyState === 1 && ws.send(e.data);
ws.onopen = () => rec.start(250);
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.type === "Results") render(msg.channel.alternatives[0].transcript, msg.is_final);
};`} />

        <h2 id="speak">Text-to-Speech (REST)</h2>
        <Endpoint method="POST" path="/v1/speak" />
        <p>Body: <code>{'{"text": "..."}'}</code> — up to 2,000 characters. Returns audio bytes; headers include <code>x-cg-model-name</code>, <code>x-cg-char-count</code> and <code>x-cg-sample-rate</code>.</p>
        <Params rows={[
          ['model', 'string', 'Voice, e.g. lyra-heart-en. Default lyra-heart-en.'],
          ['encoding', 'string', 'mp3 (default), linear16, mulaw, alaw, opus, flac, aac.'],
          ['container', 'string', 'wav or none for linear16/mulaw/alaw; ogg for opus. linear16 + container=none streams sentence by sentence.'],
          ['sample_rate', 'int', 'Output sample rate (default 24000; 8000 for mulaw/alaw).'],
          ['bit_rate', 'int', 'Bit rate for mp3/opus/aac.'],
          ['speed', 'number', 'Speaking rate 0.5–2.0 (default 1).'],
        ]} />

        <h3 id="speak-stream">WebSocket</h3>
        <Endpoint method="WSS" path="/v1/speak" />
        <p>Send <code>{'{"type":"Speak","text":"..."}'}</code> messages as text becomes available, then <code>{'{"type":"Flush"}'}</code>. Audio arrives as binary frames (one per sentence) followed by <code>{'{"type":"Flushed"}'}</code>. <code>Clear</code> discards pending audio (for interruptions) and <code>Close</code> flushes then closes. Encodings: linear16, mulaw, alaw.</p>

        <h3 id="voices">Voices</h3>
        <p>List models with <code>GET /v1/models</code>. Available voices:</p>
        <div className="table-wrap" style={{ margin: '14px 0' }}>
          <table className="table">
            <thead><tr><th>Model</th><th>Accent</th><th>Gender</th><th>Character</th></tr></thead>
            <tbody>{(catalog?.tts || []).map((v) => <tr key={v.id}><td><code>{v.id}</code></td><td>{v.accent}</td><td>{v.gender}</td><td className="muted">{v.character}</td></tr>)}</tbody>
          </table>
        </div>

        <h2 id="agent">Voice Agent</h2>
        <Endpoint method="WSS" path="/v1/agent/converse" />
        <p>The agent API runs a full conversation loop on the server: voice activity detection → speech-to-text → LLM (with optional function calls) → text-to-speech. The user can interrupt the agent at any time (barge-in). Billing is per minute of connection after <code>Settings</code> is applied.</p>
        <h3 id="agent-settings">Settings</h3>
        <p>After the server sends <code>Welcome</code>, send a <code>Settings</code> message:</p>
        <CodeBlock lang="json" code={`{
  "type": "Settings",
  "audio": {
    "input":  { "encoding": "linear16", "sample_rate": 16000 },
    "output": { "encoding": "linear16", "sample_rate": 24000 }
  },
  "agent": {
    "language": "en",
    "listen": { "provider": { "type": "cuegram", "model": "cue-lite", "keyterms": ["Cuegram"] } },
    "think": {
      "provider": { "type": "anthropic", "model": "claude-opus-5-5" },
      "prompt": "You are a helpful assistant.",
      "functions": [ … ]
    },
    "speak": { "provider": { "type": "cuegram", "model": "lyra-heart-en" } },
    "greeting": "Hello! How can I help?",
    "context": { "messages": [{ "role": "user", "content": "…" }] }
  }
}`} />
        <p><code>think.provider.type</code> is <code>anthropic</code>, <code>open_ai</code> (the server's configured OpenAI-compatible endpoint) or <code>local</code> (a small on-server model). To bring your own LLM, add <code>think.endpoint</code>: <code>{'{"url": "https://…/v1/chat/completions", "headers": {"authorization": "Bearer …"}}'}</code>; the agent then bills at the BYO rate. <code>temperature</code> applies to OpenAI-compatible and local models.</p>
        <h3 id="agent-messages">Messages</h3>
        <Params rows={[
          ['Welcome', 'server', 'Sent on connect with request_id.'],
          ['SettingsApplied', 'server', 'Settings accepted; start streaming microphone audio as binary frames.'],
          ['UserStartedSpeaking', 'server', 'Voice detected. Stop agent playback immediately (barge-in).'],
          ['ConversationText', 'server', '{ role: "user" | "assistant", content } for every turn.'],
          ['AgentThinking', 'server', 'The LLM is generating.'],
          ['AgentStartedSpeaking', 'server', 'First audio is ready; includes total_latency, tts_latency and ttt_latency in seconds.'],
          ['(binary)', 'server', 'Agent speech in the requested output encoding.'],
          ['AgentAudioDone', 'server', 'All audio for this reply has been sent.'],
          ['FunctionCallRequest', 'server', 'functions: [{ id, name, arguments, client_side }]. Reply with FunctionCallResponse.'],
          ['FunctionCallResponse', 'client', '{ id, name, content } — the result of a client-side function.'],
          ['UpdatePrompt', 'client', 'Append instructions to the system prompt mid-conversation.'],
          ['UpdateSpeak', 'client', 'Switch voice: { speak: { provider: { model } } }.'],
          ['InjectAgentMessage', 'client', 'Make the agent say something now (refused while it is speaking).'],
          ['InjectUserMessage', 'client', 'Send a user turn as text instead of audio.'],
          ['KeepAlive', 'client', 'No-op to keep idle connections open.'],
        ]} />
        <h3 id="agent-functions">Function calling</h3>
        <p>Functions use JSON Schema parameters. Functions with an <code>endpoint</code> run on the server (Cuegram POSTs the arguments to your URL and gives the response body to the LLM). All other functions are client-side: you receive a <code>FunctionCallRequest</code> and must answer with a <code>FunctionCallResponse</code> within 30 seconds.</p>
        <CodeBlock lang="json" code={`{
  "name": "get_order_status",
  "description": "Look up the shipping status of an order",
  "parameters": {
    "type": "object",
    "properties": { "order_id": { "type": "string", "description": "Order number" } },
    "required": ["order_id"]
  },
  "endpoint": { "url": "https://api.example.com/orders/status", "method": "POST", "headers": { "authorization": "Bearer …" } }
}`} />

        <h2 id="read">Text intelligence</h2>
        <Endpoint method="POST" path="/v1/read" />
        <p>Body: <code>{'{"text": "..."}'}</code> or <code>{'{"url": "..."}'}</code>. Enable any of <code>summarize</code>, <code>topics</code>, <code>intents</code>, <code>sentiment</code>, plus <code>custom_topic</code>/<code>custom_intent</code>. When the server has an LLM provider configured it is used for analysis; otherwise a built-in analyzer runs. <code>metadata.*_info.model_uuid</code> tells you which.</p>
        <CodeBlock lang="json" code={`{
  "metadata": { "request_id": "…", "language": "en", "summary_info": { "model_uuid": "claude-opus-5-5", "input_tokens": 212, "output_tokens": 95 } },
  "results": {
    "summary": { "text": "The customer reports a missing blender and asks for a replacement or refund." },
    "topics": { "segments": [{ "text": "…", "start_word": 0, "end_word": 24, "topics": [{ "topic": "Missing Delivery", "confidence_score": 0.92 }] }] },
    "intents": { "segments": [{ "text": "…", "intents": [{ "intent": "Request a refund", "confidence_score": 0.9 }] }] },
    "sentiments": { "segments": [ … ], "average": { "sentiment": "negative", "sentiment_score": -0.52 } }
  }
}`} />

        <h2 id="management">Management API</h2>
        <p>Manage projects programmatically with an API key. Key management requires an admin or owner key.</p>
        <div className="stack-sm" style={{ margin: '14px 0' }}>
          {[
            ['GET', '/v1/projects'], ['GET', '/v1/projects/{project_id}'], ['PATCH', '/v1/projects/{project_id}'],
            ['GET', '/v1/projects/{project_id}/keys'], ['POST', '/v1/projects/{project_id}/keys'], ['GET', '/v1/projects/{project_id}/keys/{key_id}'], ['DELETE', '/v1/projects/{project_id}/keys/{key_id}'],
            ['GET', '/v1/projects/{project_id}/members'], ['GET', '/v1/projects/{project_id}/requests'], ['GET', '/v1/projects/{project_id}/requests/{request_id}'],
            ['GET', '/v1/projects/{project_id}/usage'], ['GET', '/v1/projects/{project_id}/balances'], ['GET', '/v1/models'],
          ].map(([m, p]) => <div key={m + p}><Endpoint method={m} path={p} /></div>)}
        </div>
        <p><code>usage</code> and <code>requests</code> accept <code>start</code>, <code>end</code> (ISO dates), <code>endpoint</code>, <code>model</code>, <code>key</code> and <code>status</code> (succeeded | failed); <code>requests</code> also takes <code>limit</code> and <code>page</code>. Creating a key takes <code>{'{"comment", "scopes": ["member"|"admin"|"owner"], "tags", "expiration_date" | "time_to_live_in_seconds"}'}</code> and returns the secret once.</p>

        <h2 id="grant">Temporary tokens</h2>
        <Endpoint method="POST" path="/v1/auth/grant" />
        <p>Exchange a long-lived key (server-side) for a short-lived member key safe to hand to a browser. Body: <code>{'{"ttl_seconds": 30}'}</code> (1–3600). Response: <code>{'{"access_token", "expires_in"}'}</code>.</p>

        <h2 id="errors">Errors &amp; limits</h2>
        <p>Errors return JSON: <code>{'{"err_code", "err_msg", "request_id"}'}</code>.</p>
        <Params rows={[
          ['400 INVALID_REQUEST / BAD_AUDIO', '', 'Invalid parameters or undecodable audio.'],
          ['401 INVALID_AUTH', '', 'Missing, invalid or expired API key.'],
          ['402 INSUFFICIENT_CREDITS', '', 'The project balance is exhausted. Add credits in Billing.'],
          ['403 INSUFFICIENT_PERMISSIONS', '', 'The key role cannot perform this action.'],
          ['413 PAYLOAD_TOO_LARGE', '', 'Audio over the upload limit or text over 2,000 characters (TTS).'],
          ['429 TOO_MANY_REQUESTS', '', 'Concurrency limit reached for your plan.'],
        ]} />
        <p>Concurrency limits on Pay As You Go: 50 pre-recorded transcriptions, 150 streams, 45 TTS requests, 45 voice agents and 10 intelligence requests at once. Growth raises streams to 225 and TTS/agents to 60.</p>
      </article>
    </div>
    </>
  );
}
