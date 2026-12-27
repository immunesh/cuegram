import { availableProviders, completeJson } from './llm.js';

// Audio & text intelligence: summaries, topics, intents, sentiment, entities.
// Uses a configured cloud LLM when available; otherwise a deterministic
// on-server analyzer so the features always work.

const STOP = new Set(('a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just let me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves yeah yes okay ok oh uh um like really get got go going know think well also one two thing things lot right just gonna want need im youre dont cant thats its ive id hey hi hello thank thanks please sure').split(' '));

const POS = { good: 1, great: 2, excellent: 3, amazing: 3, awesome: 3, love: 3, loved: 3, like: 1, happy: 2, glad: 2, pleased: 2, perfect: 3, fantastic: 3, wonderful: 3, nice: 1, helpful: 2, thanks: 1, thank: 1, appreciate: 2, easy: 1, fast: 1, resolved: 2, fixed: 1, best: 2, enjoy: 2, enjoyed: 2, excited: 2, recommend: 2, satisfied: 2, smooth: 1, works: 1, success: 2, successful: 2, beautiful: 2, brilliant: 3, fair: 1, reliable: 2, delighted: 3 };
const NEG = { bad: 2, terrible: 3, awful: 3, horrible: 3, hate: 3, hated: 3, angry: 3, upset: 2, frustrated: 3, frustrating: 3, annoyed: 2, annoying: 2, disappointed: 3, disappointing: 3, problem: 1, problems: 1, issue: 1, issues: 1, broken: 2, wrong: 2, never: 1, worst: 3, slow: 1, poor: 2, cancel: 1, refund: 1, complaint: 2, unacceptable: 3, ridiculous: 2, sad: 2, sorry: 1, fail: 2, failed: 2, failure: 2, error: 1, lost: 1, late: 1, delay: 1, delayed: 1, missing: 1, confused: 1, difficult: 1, expensive: 1, worried: 2, scared: 2, pain: 2, sick: 2, hurt: 2 };
const NEGATORS = new Set(['not', "n't", 'no', 'never', 'hardly', "don't", "didn't", "isn't", "wasn't", "won't", "can't", "doesn't"]);

const INTENT_RULES = [
  [/\b(cancel|terminate|close) (my|the|our)? ?(account|subscription|order|plan|membership)/i, 'Cancel subscription or order'],
  [/\b(refund|money back|reimburse)/i, 'Request a refund'],
  [/\b(track|where is|status of) (my|the)? ?(order|package|delivery|shipment)/i, 'Track an order'],
  [/\b(never arrived|didn't arrive|not delivered|lost package|missing package)/i, 'Report a missing delivery'],
  [/\b(reset|forgot|change) (my|the)? ?password/i, 'Reset password'],
  [/\b(book|schedule|make|set up) (an?|the)? ?(appointment|meeting|call|demo|reservation)/i, 'Schedule an appointment'],
  [/\b(reschedule|move) (my|the)? ?(appointment|meeting|call)/i, 'Reschedule an appointment'],
  [/\b(upgrade|downgrade|change) (my|the)? ?(plan|subscription|tier)/i, 'Change plan'],
  [/\b(pay|payment|bill|invoice|charge[ds]?)\b/i, 'Discuss billing or payment'],
  [/\b(speak|talk) (to|with) (a|an|the)? ?(manager|human|person|agent|representative|supervisor)/i, 'Escalate to a human'],
  [/\b(complain|complaint|unacceptable|disappointed)/i, 'File a complaint'],
  [/\b(how (do|can|does)|what is|what's|can you explain|tell me about)\b/i, 'Ask for information'],
  [/\b(buy|purchase|pricing|price|quote|how much does)\b/i, 'Inquire about purchasing'],
  [/\b(prescri|medication|symptom|dosage|diagnos)/i, 'Discuss medical care'],
  [/\b(update|change) (my|the)? ?(address|email|phone|details|information)/i, 'Update account details'],
  [/\b(help|assist|support)\b/i, 'Get support'],
  [/\b(follow up|get back to|call back)\b/i, 'Arrange a follow-up'],
];

export function splitSentencesWithWords(text) {
  // Split on sentence punctuation followed by whitespace, so "example.com" or "3.5" stay intact.
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?]["')\]]*)\s+/).map((s) => s.trim()).filter(Boolean);
  let wordIndex = 0;
  return sentences.map((s) => {
    const n = s.split(/\s+/).length;
    const out = { text: s, start_word: wordIndex, end_word: wordIndex + n - 1 };
    wordIndex += n;
    return out;
  });
}

function segmentize(text, perSegment = 3) {
  const sents = splitSentencesWithWords(text);
  const segs = [];
  for (let i = 0; i < sents.length; i += perSegment) {
    const g = sents.slice(i, i + perSegment);
    segs.push({ text: g.map((s) => s.text).join(' '), start_word: g[0].start_word, end_word: g[g.length - 1].end_word });
  }
  return segs;
}

const tokens = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}'\s-]/gu, ' ').split(/\s+/).filter(Boolean);
const sentimentLabel = (score) => (score >= 0.333 ? 'positive' : score <= -0.333 ? 'negative' : 'neutral');

function lexiconSentiment(text) {
  const ws = tokens(text);
  let score = 0;
  let hits = 0;
  ws.forEach((w, i) => {
    const neg = NEGATORS.has(ws[i - 1]) || NEGATORS.has(ws[i - 2]);
    const v = (POS[w] || 0) - (NEG[w] || 0);
    if (v) { score += neg ? -v * 0.8 : v; hits++; }
  });
  if (!hits) return 0;
  return Math.max(-1, Math.min(1, score / (hits * 2.2) * Math.min(1, 0.6 + hits * 0.1)));
}

function keyphrases(text) {
  const ws = tokens(text);
  const freq = new Map();
  for (let n = 1; n <= 3; n++) {
    for (let i = 0; i + n <= ws.length; i++) {
      const g = ws.slice(i, i + n);
      if (g.some((w) => STOP.has(w) || w.length < 3 || /^\d+$/.test(w))) continue;
      const k = g.join(' ');
      freq.set(k, (freq.get(k) || 0) + n);
    }
  }
  return [...freq.entries()].sort((a, b) => b[1] - a[1]);
}
const titleCase = (s) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

function extractiveSummary(text) {
  const sents = splitSentencesWithWords(text).map((s) => s.text);
  if (sents.length <= 2) return sents.join(' ');
  const freq = new Map();
  for (const w of tokens(text)) if (!STOP.has(w) && w.length > 2) freq.set(w, (freq.get(w) || 0) + 1);
  const scored = sents.map((s, i) => {
    const ws = tokens(s).filter((w) => !STOP.has(w));
    const score = ws.reduce((a, w) => a + (freq.get(w) || 0), 0) / Math.sqrt(ws.length + 1) + (i === 0 ? 0.5 : 0);
    return { s, i, score };
  });
  const k = Math.max(1, Math.min(3, Math.round(sents.length / 6)));
  return scored.sort((a, b) => b.score - a.score).slice(0, k).sort((a, b) => a.i - b.i).map((x) => x.s).join(' ');
}

const ENTITY_PATTERNS = [
  ['EMAIL', /\b[\w.+-]+ ?@ ?[\w-]+\.[\w.]+\b/g],
  ['PHONE_NUMBER', /(?:\+?\d{1,2}[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g],
  ['MONEY', /(?:\$|€|£|₹)\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)? (?:dollars|euros|pounds|rupees|cents)\b/gi],
  ['DATE', /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|yesterday|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?(?:,? \d{4})?|\d{1,2}\/\d{1,2}\/\d{2,4})\b/gi],
  ['TIME', /\b\d{1,2}(?::\d{2})? ?(?:am|pm|a\.m\.|p\.m\.)/gi],
  ['PERCENT', /\b\d+(?:\.\d+)? ?(?:%|percent)/gi],
  ['CARDINAL', /\b\d[\d,]*(?:\.\d+)?\b/g],
];

export function heuristicEntities(text) {
  const out = [];
  const taken = [];
  const overlaps = (a, b) => taken.some(([s, e]) => s < b && e > a);
  for (const [label, re] of ENTITY_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const a = m.index, b = a + m[0].length;
      if (overlaps(a, b)) continue;
      taken.push([a, b]);
      out.push({ label, value: m[0], confidence: 0.9, start_char: a, end_char: b });
    }
  }
  // Capitalised multi-word names not at sentence start.
  for (const m of text.matchAll(/(?<![.!?]\s|^)\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/g)) {
    const a = m.index, b = a + m[0].length;
    if (overlaps(a, b)) continue;
    taken.push([a, b]);
    out.push({ label: 'NAME', value: m[0], confidence: 0.6, start_char: a, end_char: b });
  }
  return out.sort((x, y) => x.start_char - y.start_char);
}

function heuristicAnalysis(text, opts) {
  const segs = segmentize(text);
  const phrases = keyphrases(text);
  const customTopics = opts.custom_topic || [];
  const customIntents = opts.custom_intent || [];
  const result = {};
  if (opts.summarize) result.summary = extractiveSummary(text);
  if (opts.topics) {
    result.topics = segs.map((s) => {
      const low = s.text.toLowerCase();
      const picked = [];
      for (const [p, f] of phrases) {
        if (picked.length >= 2) break;
        // Skip phrases contained in (or containing) one already chosen: "package never" vs "package never arrived".
        if (low.includes(p) && !picked.some(([q]) => q.includes(p) || p.includes(q))) picked.push([p, f]);
      }
      let topics = opts.custom_topic_mode === 'strict' ? [] : picked.map(([p, f]) => ({ topic: titleCase(p), confidence_score: Math.min(0.95, 0.5 + f / 20) }));
      for (const ct of customTopics) if (tokens(ct).some((t) => !STOP.has(t) && low.includes(t))) topics.push({ topic: ct, confidence_score: 0.7 });
      return { ...s, topics };
    }).filter((s) => s.topics.length);
  }
  if (opts.intents) {
    result.intents = segs.map((s) => {
      let intents = opts.custom_intent_mode === 'strict' ? [] : INTENT_RULES.filter(([re]) => re.test(s.text)).slice(0, 2).map(([, intent]) => ({ intent, confidence_score: 0.75 }));
      for (const ci of customIntents) if (tokens(ci).some((t) => !STOP.has(t) && s.text.toLowerCase().includes(t))) intents.push({ intent: ci, confidence_score: 0.65 });
      return { ...s, intents };
    }).filter((s) => s.intents.length);
  }
  if (opts.sentiment) {
    result.sentiments = segs.map((s) => {
      const score = lexiconSentiment(s.text);
      return { ...s, sentiment: sentimentLabel(score), sentiment_score: round(score) };
    });
  }
  if (opts.detect_entities) result.entities = heuristicEntities(text);
  return { result, engine: 'cuegram-analyzer', usage: { input: Math.ceil(text.length / 4), output: 0 } };
}

const round = (n) => Math.round(n * 1000) / 1000;

const SCORED = (key) => ({
  type: 'array',
  items: { type: 'object', properties: { [key]: { type: 'string' }, confidence_score: { type: 'number' } }, required: [key, 'confidence_score'], additionalProperties: false },
});

async function llmAnalysis(text, opts, provider) {
  const segs = segmentize(text);
  const wantSegments = opts.topics || opts.intents || opts.sentiment;
  const props = {};
  const required = [];
  if (opts.summarize) { props.summary = { type: 'string' }; required.push('summary'); }
  if (wantSegments) {
    const segProps = { index: { type: 'integer' } };
    const segReq = ['index'];
    if (opts.topics) { segProps.topics = SCORED('topic'); segReq.push('topics'); }
    if (opts.intents) { segProps.intents = SCORED('intent'); segReq.push('intents'); }
    if (opts.sentiment) { segProps.sentiment = { type: 'string', enum: ['positive', 'neutral', 'negative'] }; segProps.sentiment_score = { type: 'number' }; segReq.push('sentiment', 'sentiment_score'); }
    props.segments = { type: 'array', items: { type: 'object', properties: segProps, required: segReq, additionalProperties: false } };
    required.push('segments');
  }
  if (opts.detect_entities) {
    props.entities = { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'], additionalProperties: false } };
    required.push('entities');
  }
  const schema = { type: 'object', properties: props, required, additionalProperties: false };
  const guidance = [
    opts.summarize && 'summary: 1-3 sentences capturing what happened and any outcome.',
    opts.topics && `topics: for each segment, 0-3 short noun-phrase topics in Title Case.${opts.custom_topic?.length ? ` Also detect these custom topics when present: ${opts.custom_topic.join('; ')}.${opts.custom_topic_mode === 'strict' ? ' Only return the custom topics.' : ''}` : ''}`,
    opts.intents && `intents: for each segment, 0-2 speaker intents phrased as a verb phrase ("Request a refund").${opts.custom_intent?.length ? ` Also detect these custom intents: ${opts.custom_intent.join('; ')}.${opts.custom_intent_mode === 'strict' ? ' Only return the custom intents.' : ''}` : ''}`,
    opts.sentiment && 'sentiment: label each segment; sentiment_score in [-1, 1] (<= -0.333 negative, >= 0.333 positive).',
    opts.detect_entities && 'entities: people, organizations, locations, dates, times, money, phone numbers, emails, products; label in UPPER_SNAKE_CASE.',
    'confidence_score in [0, 1].',
  ].filter(Boolean).join('\n');
  const prompt = `Analyze this ${opts.source === 'audio' ? 'transcript' : 'text'}. Segments are numbered.\n\n${segs.map((s, i) => `[${i}] ${s.text}`).join('\n')}`;
  const { json, usage, model } = await completeJson({
    provider,
    system: `You are a precise conversation-analytics engine.\n${guidance}`,
    prompt,
    schema,
    signal: opts.signal,
  });
  const result = {};
  if (opts.summarize) result.summary = json.summary;
  const bySeg = new Map((json.segments || []).map((s) => [s.index, s]));
  if (opts.topics) result.topics = segs.map((s, i) => ({ ...s, topics: bySeg.get(i)?.topics || [] })).filter((s) => s.topics.length);
  if (opts.intents) result.intents = segs.map((s, i) => ({ ...s, intents: bySeg.get(i)?.intents || [] })).filter((s) => s.intents.length);
  if (opts.sentiment) {
    result.sentiments = segs.map((s, i) => {
      const score = bySeg.get(i)?.sentiment_score ?? lexiconSentiment(s.text);
      return { ...s, sentiment: sentimentLabel(score), sentiment_score: round(score) };
    });
  }
  if (opts.detect_entities) {
    result.entities = (json.entities || []).map((e) => {
      const at = text.indexOf(e.value);
      return { label: e.label, value: e.value, confidence: 0.9, start_char: at, end_char: at >= 0 ? at + e.value.length : -1 };
    });
  }
  return { result, engine: model, usage };
}

/** Run requested analyses. Returns { result, engine, usage }. */
export async function analyze(text, opts) {
  const wanted = opts.summarize || opts.topics || opts.intents || opts.sentiment || opts.detect_entities;
  if (!wanted || !text.trim()) return { result: {}, engine: null, usage: { input: 0, output: 0 } };
  const providers = availableProviders();
  const provider = providers.anthropic ? 'anthropic' : providers.open_ai ? 'open_ai' : null;
  if (provider) {
    try {
      return await llmAnalysis(text, opts, provider);
    } catch (e) {
      console.warn('[intelligence] LLM analysis failed, using built-in analyzer:', e.message);
    }
  }
  return heuristicAnalysis(text, opts);
}

/** Overall sentiment, weighting segments by length. */
export function averageSentiment(segments) {
  if (!segments?.length) return { sentiment: 'neutral', sentiment_score: 0 };
  let total = 0, weight = 0;
  for (const s of segments) { const w = s.end_word - s.start_word + 1; total += s.sentiment_score * w; weight += w; }
  const score = round(total / weight);
  return { sentiment: sentimentLabel(score), sentiment_score: score };
}
