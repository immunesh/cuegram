import { Link, Navigate, useParams } from 'react-router-dom';
import { Backdrop, LiquidScene } from '../../components/Liquid.jsx';
import { CodeTabs } from '../../components/ui.jsx';
import { IconEar, IconMic, IconHeadset, IconBrain, IconCheck } from '../../components/Icons.jsx';

const PRODUCTS = {
  'speech-to-text': {
    icon: IconEar, color: '#4aa8ff', eyebrow: 'Speech-to-Text API',
    title: 'Transcription that keeps up with every conversation',
    lead: 'Turn pre-recorded files and live audio streams into accurate, formatted transcripts with word-level timestamps.',
    features: [
      ['Real-time streaming', 'Interim and final results over WebSocket with configurable endpointing and VAD events.'],
      ['Speaker diarization', 'Label who spoke when using voice embeddings and clustering.'],
      ['Smart formatting', 'Punctuation, casing, numerals, currency and paragraphs out of the box.'],
      ['Redaction', 'Remove credit cards, SSNs, emails and phone numbers with entity tags.'],
      ['Keyterm prompting', 'Snap near-miss recognitions to your product names and jargon.'],
      ['Search & replace', 'Find spoken phrases with timestamps or rewrite terms in the transcript.'],
      ['Multichannel', 'Transcribe each channel of a call recording independently.'],
      ['40+ languages', 'Pick a language per request or let the model detect it.'],
    ],
    code: {
      cURL: `curl -X POST "https://your-host/v1/listen?model=cue-base&smart_format=true&diarize=true&utterances=true" \\
  -H "Authorization: Token $CUEGRAM_API_KEY" \\
  -H "Content-Type: audio/mpeg" \\
  --data-binary @meeting.mp3`,
      'Remote URL': `curl -X POST "https://your-host/v1/listen?model=cue-pro&redact=pci&redact=ssn" \\
  -H "Authorization: Token $CUEGRAM_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"url": "https://example.com/call.wav"}'`,
    },
    playground: 'playground/stt',
  },
  'text-to-speech': {
    icon: IconMic, color: '#00ffff', eyebrow: 'Text-to-Speech API',
    title: 'Natural voices for real-time applications',
    lead: 'Lyra voices turn text into expressive speech, streamed sentence by sentence so your users hear the first words fast.',
    features: [
      ['27 voices', 'American and British English voices with distinct character.'],
      ['Streaming over WebSocket', 'Send text as your LLM generates it; receive audio as soon as each sentence is ready.'],
      ['Flexible encodings', 'MP3, Opus, FLAC, AAC, WAV, raw linear16, μ-law and A-law for telephony.'],
      ['Speed control', 'Adjust speaking rate from 0.5× to 2×.'],
      ['Per-character billing', 'Simple $0.030 per 1,000 characters.'],
      ['Runs on CPU', 'No GPUs needed to self-host.'],
    ],
    code: {
      cURL: `curl -X POST "https://your-host/v1/speak?model=lyra-heart-en&encoding=mp3" \\
  -H "Authorization: Token $CUEGRAM_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"text": "Your order has shipped and will arrive on Thursday."}' \\
  --output order.mp3`,
      WebSocket: `const ws = new WebSocket("wss://your-host/v1/speak?model=lyra-george-en&encoding=linear16&sample_rate=24000",
  ["token", API_KEY]);
ws.onopen = () => {
  ws.send(JSON.stringify({ type: "Speak", text: "Hello there! " }));
  ws.send(JSON.stringify({ type: "Flush" }));
};
ws.onmessage = (e) => typeof e.data === "string" ? console.log(e.data) : player.play(e.data);`,
    },
    playground: 'playground/tts',
  },
  'voice-agent': {
    icon: IconHeadset, color: '#b3a6ff', eyebrow: 'Voice Agent API',
    title: 'Build voice agents that listen, think and act',
    lead: 'One WebSocket runs speech recognition, an LLM of your choice and speech synthesis — with barge-in, function calling and latency metrics built in.',
    features: [
      ['Natural turn-taking', 'Voice activity detection decides when the user is done and lets them interrupt the agent.'],
      ['Function calling', 'Client-side functions over the socket, or server-side functions that call your HTTP endpoints.'],
      ['Choose your LLM', 'Claude, any OpenAI-compatible endpoint, or a small model that runs locally.'],
      ['Bring your own LLM', 'Point the agent at your own endpoint and pay the lower BYO rate.'],
      ['Live controls', 'Update the prompt or voice mid-call, inject messages, and read the full transcript.'],
      ['Latency metrics', 'Every reply reports time-to-first-token and total response latency.'],
    ],
    code: {
      Settings: `{
  "type": "Settings",
  "audio": {
    "input": { "encoding": "linear16", "sample_rate": 16000 },
    "output": { "encoding": "linear16", "sample_rate": 24000 }
  },
  "agent": {
    "listen": { "provider": { "type": "cuegram", "model": "cue-lite" } },
    "think": {
      "provider": { "type": "anthropic", "model": "claude-opus-5-5" },
      "prompt": "You are a friendly support agent for Acme.",
      "functions": [{ "name": "lookup_order", "description": "Find an order", "parameters": { "type": "object", "properties": { "order_id": { "type": "string" } }, "required": ["order_id"] } }]
    },
    "speak": { "provider": { "type": "cuegram", "model": "lyra-heart-en" } },
    "greeting": "Hi! How can I help you today?"
  }
}`,
    },
    playground: 'playground/agent',
  },
  'audio-intelligence': {
    icon: IconBrain, color: '#4df0d0', eyebrow: 'Audio Intelligence API',
    title: 'Insight from every conversation',
    lead: 'Summaries, topics, intents, sentiment and entities — on transcripts with /v1/listen or on any text with /v1/read.',
    features: [
      ['Summarization', 'Concise summaries of calls, meetings and documents.'],
      ['Topic detection', 'Key topics per segment, with your own custom topics.'],
      ['Intent recognition', 'What each speaker is trying to do, with custom intents.'],
      ['Sentiment analysis', 'Positive, neutral or negative per segment plus an overall average.'],
      ['Entity detection', 'People, organizations, dates, money, emails and more.'],
      ['Works without an LLM key', 'A built-in analyzer keeps every feature working; add an LLM key for higher quality.'],
    ],
    code: {
      cURL: `curl -X POST "https://your-host/v1/read?summarize=true&topics=true&intents=true&sentiment=true" \\
  -H "Authorization: Token $CUEGRAM_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"text": "Hi, I was charged twice for my subscription this month and I would like a refund."}'`,
    },
    playground: 'playground/intelligence',
  },
};

export default function Product() {
  const { slug } = useParams();
  const p = PRODUCTS[slug];
  if (!p) return <Navigate to="/" replace />;
  const Ic = p.icon;
  return (
    <>
      <section className="page-hero">
        <Backdrop />
        <LiquidScene scene="page" />
        <div className="hero-wrap">
          <div className="hero-inner">
            <div className="row"><div className="product-icon" style={{ background: '#fff', color: 'var(--accent-ink)' }}><Ic size={24} /></div><span className="eyebrow">{p.eyebrow}</span></div>
            <h1 className="h-display" style={{ fontSize: 'clamp(36px, 5vw, 56px)' }}>{p.title}</h1>
            <p className="lead">{p.lead}</p>
            <div className="row wrap">
              <Link to="/signup" className="btn btn-primary btn-lg">Start free</Link>
              <Link to="/console" className="btn btn-white btn-lg">Open playground</Link>
            </div>
          </div>
        </div>
      </section>
      <section className="section stack" style={{ gap: 40, paddingTop: 72 }}>
        <CodeTabs samples={p.code} />
        <div className="grid-3">
          {p.features.map(([t, d]) => (
            <div key={t} className="card card-3d stack-sm">
              <IconCheck style={{ color: 'var(--accent)' }} />
              <strong style={{ fontSize: 17 }}>{t}</strong>
              <span className="muted">{d}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="section">
        <div className="cta-band">
          <LiquidScene scene="center" />
          <h2 className="h-section">Try the {p.eyebrow.replace(' API', '')} in your browser</h2>
          <p className="lead">Sign up to get $200 in credit and an interactive playground with code samples.</p>
          <Link to="/signup" className="btn btn-primary btn-lg">Sign up free</Link>
        </div>
      </section>
    </>
  );
}
