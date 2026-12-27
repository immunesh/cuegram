// Model catalog and price book. Prices are USD.

export const STT_MODELS = {
  'cue-pro': {
    name: 'Cue Pro', repo: 'onnx-community/whisper-small_timestamped', arch: 'whisper-small', version: '2026-10-01',
    description: 'Highest accuracy. Best for pre-recorded audio where quality matters most.',
    price: { prerecorded: 0.0062, streaming: 0.0077 },
  },
  'cue-base': {
    name: 'Cue Base', repo: 'onnx-community/whisper-base_timestamped', arch: 'whisper-base', version: '2026-10-01',
    description: 'Balanced speed and accuracy. The default for most workloads.',
    price: { prerecorded: 0.0043, streaming: 0.0048 }, default: true,
  },
  'cue-lite': {
    name: 'Cue Lite', repo: 'onnx-community/whisper-tiny_timestamped', arch: 'whisper-tiny', version: '2026-10-01',
    description: 'Fastest and cheapest. Good for live captions and voice agents.',
    price: { prerecorded: 0.0025, streaming: 0.0030 },
  },
};
export const DEFAULT_STT = 'cue-base';

export const STT_LANGUAGES = {
  multi: 'Multilingual (auto-detect)', en: 'English', 'en-US': 'English (US)', 'en-GB': 'English (UK)', 'en-AU': 'English (Australia)',
  'en-IN': 'English (India)', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', 'pt-BR': 'Portuguese (Brazil)',
  nl: 'Dutch', hi: 'Hindi', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', ru: 'Russian', uk: 'Ukrainian', pl: 'Polish', tr: 'Turkish',
  sv: 'Swedish', da: 'Danish', no: 'Norwegian', fi: 'Finnish', cs: 'Czech', el: 'Greek', he: 'Hebrew', id: 'Indonesian', ms: 'Malay',
  th: 'Thai', vi: 'Vietnamese', ar: 'Arabic', ta: 'Tamil', te: 'Telugu', bn: 'Bengali', mr: 'Marathi', ur: 'Urdu', ro: 'Romanian',
  hu: 'Hungarian', bg: 'Bulgarian', ca: 'Catalan', tl: 'Tagalog',
};

// Text-to-speech voices (Kokoro-82M voice packs).
const VOICES = [
  ['heart', 'af_heart', 'American', 'feminine', 'Warm, friendly, conversational'],
  ['bella', 'af_bella', 'American', 'feminine', 'Bright, expressive, upbeat'],
  ['nicole', 'af_nicole', 'American', 'feminine', 'Soft, calm, intimate'],
  ['sarah', 'af_sarah', 'American', 'feminine', 'Clear, professional'],
  ['sky', 'af_sky', 'American', 'feminine', 'Light, youthful'],
  ['nova', 'af_nova', 'American', 'feminine', 'Confident, polished'],
  ['river', 'af_river', 'American', 'feminine', 'Relaxed, natural'],
  ['jessica', 'af_jessica', 'American', 'feminine', 'Casual, approachable'],
  ['alloy', 'af_alloy', 'American', 'feminine', 'Neutral, balanced'],
  ['aoede', 'af_aoede', 'American', 'feminine', 'Melodic, smooth'],
  ['kore', 'af_kore', 'American', 'feminine', 'Steady, articulate'],
  ['michael', 'am_michael', 'American', 'masculine', 'Deep, trustworthy'],
  ['adam', 'am_adam', 'American', 'masculine', 'Plain, direct'],
  ['eric', 'am_eric', 'American', 'masculine', 'Professional, measured'],
  ['liam', 'am_liam', 'American', 'masculine', 'Friendly, energetic'],
  ['onyx', 'am_onyx', 'American', 'masculine', 'Rich, low'],
  ['echo', 'am_echo', 'American', 'masculine', 'Crisp, neutral'],
  ['fenrir', 'am_fenrir', 'American', 'masculine', 'Bold, dramatic'],
  ['puck', 'am_puck', 'American', 'masculine', 'Playful, lively'],
  ['emma', 'bf_emma', 'British', 'feminine', 'Refined, warm'],
  ['isabella', 'bf_isabella', 'British', 'feminine', 'Elegant, composed'],
  ['alice', 'bf_alice', 'British', 'feminine', 'Crisp, clear'],
  ['lily', 'bf_lily', 'British', 'feminine', 'Gentle, soft-spoken'],
  ['george', 'bm_george', 'British', 'masculine', 'Authoritative, classic'],
  ['lewis', 'bm_lewis', 'British', 'masculine', 'Calm, narrator'],
  ['daniel', 'bm_daniel', 'British', 'masculine', 'Polished, newsreader'],
  ['fable', 'bm_fable', 'British', 'masculine', 'Storyteller'],
];

export const TTS_VOICES = Object.fromEntries(
  VOICES.map(([slug, voice, accent, gender, character]) => [
    `lyra-${slug}-en`,
    { name: slug[0].toUpperCase() + slug.slice(1), voice, accent, gender, character, language: 'en' },
  ]),
);
export const DEFAULT_TTS = 'lyra-heart-en';

export const LLM_MODELS = {
  anthropic: [
    { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', default: true },
    { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
    { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
  ],
  open_ai: [{ id: 'custom', name: 'OpenAI-compatible endpoint (configured model)' }],
  local: [{ id: 'qwen2.5-0.5b-instruct', name: 'Qwen 2.5 0.5B Instruct (runs locally)' }],
};

export const PLANS = {
  payg: { name: 'Pay As You Go', discount: 0, concurrency: { listen: 50, 'listen-stream': 150, speak: 45, agent: 45, read: 10 } },
  growth: { name: 'Growth', discount: 0.15, concurrency: { listen: 50, 'listen-stream': 225, speak: 60, agent: 60, read: 10 } },
  enterprise: { name: 'Enterprise', discount: 0.3, concurrency: { listen: 500, 'listen-stream': 1000, speak: 500, agent: 500, read: 100 } },
};

export const PRICES = {
  addons: {
    redact: { name: 'Redaction', perMin: 0.002 },
    keyterm: { name: 'Keyterm prompting', perMin: 0.0013 },
    diarize: { name: 'Speaker diarization', perMin: 0.002 },
    detect_entities: { name: 'Entity detection', perMin: 0.0017 },
  },
  tts: { perThousandChars: 0.03 },
  agent: { standard: 0.075, byoLlm: 0.059 },
  intelligence: { inputPerThousandTokens: 0.0003, outputPerThousandTokens: 0.0006 },
};

const round = (n) => Math.round(n * 1e6) / 1e6;

export function sttCost({ model, minutes, streaming, features = {}, plan = 'payg' }) {
  const m = STT_MODELS[model] || STT_MODELS[DEFAULT_STT];
  let perMin = streaming ? m.price.streaming : m.price.prerecorded;
  for (const [k, a] of Object.entries(PRICES.addons)) if (features[k]) perMin += a.perMin;
  return round(perMin * minutes * (1 - PLANS[plan].discount));
}

export function ttsCost({ characters, plan = 'payg' }) {
  return round((characters / 1000) * PRICES.tts.perThousandChars * (1 - PLANS[plan].discount));
}

export function agentCost({ minutes, byoLlm, plan = 'payg' }) {
  return round(minutes * (byoLlm ? PRICES.agent.byoLlm : PRICES.agent.standard) * (1 - PLANS[plan].discount));
}

export function intelligenceCost({ tokensIn, tokensOut, plan = 'payg' }) {
  const p = PRICES.intelligence;
  return round(((tokensIn / 1000) * p.inputPerThousandTokens + (tokensOut / 1000) * p.outputPerThousandTokens) * (1 - PLANS[plan].discount));
}

export function publicCatalog() {
  return {
    stt: Object.entries(STT_MODELS).map(([id, m]) => ({ id, name: m.name, arch: m.arch, version: m.version, description: m.description, price: m.price, default: !!m.default, languages: Object.keys(STT_LANGUAGES) })),
    languages: STT_LANGUAGES,
    tts: Object.entries(TTS_VOICES).map(([id, v]) => ({ id, ...v, default: id === DEFAULT_TTS })),
    llm: LLM_MODELS,
    plans: PLANS,
    prices: PRICES,
  };
}
