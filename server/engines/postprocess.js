// Transcript feature pipeline: turns raw recognizer words into the response
// shape (words, transcript, utterances, paragraphs, search hits ...).

const PUNCT = /[^\p{L}\p{N}'’-]+/gu;
export const normalizeWord = (t) => t.toLowerCase().replace(PUNCT, '').replace(/’/g, "'");

const FILLERS = new Set(['uh', 'um', 'uhm', 'umm', 'er', 'erm', 'ah', 'hmm', 'mm', 'mhm']);
const PROFANITY = ['fuck', 'fucking', 'fucked', 'shit', 'shitty', 'bitch', 'bastard', 'asshole', 'dick', 'cunt', 'piss', 'damn', 'goddamn', 'crap', 'motherfucker', 'bullshit'];
const PROFANE = new Set(PROFANITY);

const NUM_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const MULTIPLIERS = { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 };

/** Build word objects from recognizer output. */
export function toWords(raw, { speakerOf } = {}) {
  return raw.map((w) => ({
    word: normalizeWord(w.text) || w.text.toLowerCase(),
    start: w.start,
    end: w.end,
    confidence: 1,
    punctuated_word: w.text,
    ...(speakerOf ? { speaker: speakerOf(w), speaker_confidence: 1 } : {}),
  }));
}

function splitTerms(v) {
  if (v === undefined || v === null || v === '' || v === false) return [];
  return (Array.isArray(v) ? v : [v]).flatMap((x) => String(x).split(/\s*,\s*(?=[^:]*(?::|$))/)).map((s) => s.trim()).filter(Boolean);
}

const levenshtein = (a, b) => {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
};
export const similarity = (a, b) => (a || b ? 1 - levenshtein(a, b) / Math.max(a.length, b.length) : 1);

/** Snap near-miss recognitions onto the caller's keyterms ("acme corp" -> "Acme Corp"). */
function applyKeyterms(words, terms) {
  for (const term of terms) {
    const tWords = term.split(/\s+/);
    const target = tWords.map(normalizeWord).join('');
    if (!target) continue;
    for (let n = Math.max(1, tWords.length - 1); n <= tWords.length + 1; n++) {
      for (let i = 0; i + n <= words.length; i++) {
        const span = words.slice(i, i + n);
        const joined = span.map((w) => w.word).join('');
        if (joined === target && n === tWords.length) {
          span.forEach((w, k) => (w.punctuated_word = keepPunct(w.punctuated_word, tWords[k])));
          continue;
        }
        if (Math.abs(joined.length - target.length) > Math.max(2, target.length * 0.3)) continue;
        if (similarity(joined, target) >= 0.8) {
          const first = span[0];
          const last = span[span.length - 1];
          const trailing = (last.punctuated_word.match(/[.,!?;:]+$/) || [''])[0];
          const merged = { ...first, word: tWords.map(normalizeWord).join(' '), punctuated_word: term + trailing, end: last.end };
          words.splice(i, n, merged);
        }
      }
    }
  }
  return words;
}
const keepPunct = (orig, repl) => repl + ((orig.match(/[.,!?;:]+$/) || [''])[0]);

function applyReplace(words, pairs) {
  for (const pair of pairs) {
    const [find, repl = ''] = pair.split(':');
    const f = find.trim().toLowerCase().split(/\s+/).map(normalizeWord);
    if (!f[0]) continue;
    for (let i = 0; i + f.length <= words.length; i++) {
      if (f.every((t, k) => words[i + k].word === t)) {
        const last = words[i + f.length - 1];
        const trailing = (last.punctuated_word.match(/[.,!?;:]+$/) || [''])[0];
        const merged = { ...words[i], word: repl.toLowerCase(), punctuated_word: repl + trailing, end: last.end };
        words.splice(i, f.length, merged);
      }
    }
  }
  return words.filter((w) => w.punctuated_word.trim() !== '');
}

/** Convert spelled-out numbers ("twenty five") to digits ("25"). */
function applyNumerals(words) {
  const out = [];
  let i = 0;
  while (i < words.length) {
    let j = i;
    let total = 0;
    let current = 0;
    let any = false;
    while (j < words.length) {
      const w = words[j].word.replace(/-/g, ' ');
      const parts = w.split(' ');
      if (!parts.every((p) => p in NUM_WORDS || p in MULTIPLIERS || (p === 'and' && any))) break;
      for (const p of parts) {
        if (p in NUM_WORDS) current += NUM_WORDS[p];
        else if (p === 'hundred') current *= 100;
        else if (p in MULTIPLIERS) { total += current * MULTIPLIERS[p]; current = 0; }
      }
      any = true;
      j++;
      if (/[.,!?;:]$/.test(words[j - 1].punctuated_word)) break;
    }
    if (words[j - 1]?.word === 'and') j--;
    if (any && j > i && !(j - i === 1 && words[i].word === 'one')) {
      const value = String(total + current);
      const trailing = (words[j - 1].punctuated_word.match(/[.,!?;:]+$/) || [''])[0];
      out.push({ ...words[i], word: value, punctuated_word: value + trailing, end: words[j - 1].end });
      i = j;
    } else {
      out.push(words[i]);
      i++;
    }
  }
  return out;
}

const REDACTORS = {
  pci: { label: 'CREDIT_CARD', re: /\b(?:\d[ -]?){13,19}\b/g },
  ssn: { label: 'SSN', re: /\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g },
  email: { label: 'EMAIL', re: /\b[\w.+-]+ ?(?:@| at ) ?[\w-]+(?:\.| dot )[\w.]+\b/gi },
  phone: { label: 'PHONE_NUMBER', re: /(?:\+?\d{1,2}[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/g },
  numbers: { label: 'NUMBER', re: /\b\d+(?:[.,]\d+)*\b/g },
};
REDACTORS.pii = { multi: ['ssn', 'email', 'phone', 'pci'] };
REDACTORS.true = REDACTORS.pii;

function applyRedaction(words, kinds) {
  const list = kinds.flatMap((k) => REDACTORS[k]?.multi || (REDACTORS[k] ? [k] : []));
  if (!list.length) return words;
  // Map character ranges of the joined transcript back to words.
  let text = '';
  const spans = words.map((w) => {
    const s = text.length;
    text += w.punctuated_word + ' ';
    return [s, s + w.punctuated_word.length];
  });
  const label = new Array(words.length).fill(null);
  for (const k of [...new Set(list)]) {
    const { re, label: lab } = REDACTORS[k];
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      const a = m.index;
      const b = a + m[0].trim().length;
      spans.forEach(([s, e], i) => { if (s < b && e > a && !label[i]) label[i] = lab; });
    }
  }
  const counters = {};
  const out = [];
  for (let i = 0; i < words.length; i++) {
    if (!label[i]) { out.push(words[i]); continue; }
    let j = i;
    while (j + 1 < words.length && label[j + 1] === label[i]) j++;
    counters[label[i]] = (counters[label[i]] || 0) + 1;
    const tag = `[${label[i]}_${counters[label[i]]}]`;
    const trailing = (words[j].punctuated_word.match(/[.,!?;:]+$/) || [''])[0];
    out.push({ ...words[i], word: tag.toLowerCase(), punctuated_word: tag + trailing, end: words[j].end });
    i = j;
  }
  return out;
}

function applyProfanity(words) {
  for (const w of words) {
    if (PROFANE.has(w.word)) {
      const mask = (s) => s[0] + '*'.repeat(Math.max(1, s.length - 1));
      w.word = mask(w.word);
      w.punctuated_word = w.punctuated_word.replace(/[\p{L}]+/u, mask);
    }
  }
  return words;
}

/** Find spoken phrases, tolerant to small recognition differences. */
export function searchWords(words, queries) {
  return queries.map((query) => {
    const q = query.toLowerCase().split(/\s+/).map(normalizeWord).filter(Boolean);
    const target = q.join(' ');
    const hits = [];
    for (let i = 0; i + q.length <= words.length; i++) {
      const span = words.slice(i, i + q.length);
      const score = similarity(span.map((w) => w.word).join(' '), target);
      if (score >= 0.7) {
        hits.push({ confidence: Math.round(score * 1000) / 1000, start: span[0].start, end: span[span.length - 1].end, snippet: span.map((w) => w.punctuated_word).join(' ') });
      }
    }
    hits.sort((a, b) => b.confidence - a.confidence);
    return { query, hits: hits.slice(0, 20) };
  });
}

const joinWords = (ws, punctuated) => ws.map((w) => (punctuated ? w.punctuated_word : w.word)).join(' ').replace(/\s+([,.!?;:])/g, '$1');

export function buildUtterances(words, { splitSec = 0.8, channel = 0, punctuated }) {
  const utts = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    utts.push({
      start: cur[0].start, end: cur[cur.length - 1].end, confidence: 1, channel,
      transcript: joinWords(cur, punctuated), words: cur,
      ...(cur[0].speaker !== undefined ? { speaker: cur[0].speaker } : {}),
      id: crypto.randomUUID(),
    });
    cur = [];
  };
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev && (w.start - prev.end > splitSec || w.speaker !== prev.speaker)) flush();
    cur.push(w);
  }
  flush();
  return utts;
}

export function buildParagraphs(words, { diarize }) {
  const sentences = [];
  let cur = [];
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev && (w.speaker !== prev.speaker || w.start - prev.end > 1.2)) { sentences.push(cur); cur = []; }
    cur.push(w);
    if (/[.!?]["')\]]*$/.test(w.punctuated_word)) { sentences.push(cur); cur = []; }
  }
  if (cur.length) sentences.push(cur);

  const paragraphs = [];
  let para = [];
  const flush = () => {
    if (!para.length) return;
    const ws = para.flat();
    paragraphs.push({
      sentences: para.map((s) => ({ text: joinWords(s, true), start: s[0].start, end: s[s.length - 1].end })),
      ...(diarize ? { speaker: ws[0].speaker } : {}),
      num_words: ws.length, start: ws[0].start, end: ws[ws.length - 1].end,
    });
    para = [];
  };
  for (const s of sentences) {
    const last = para[para.length - 1]?.at(-1);
    if (last && (s[0].speaker !== last.speaker || s[0].start - last.end > 1.5 || para.length >= 5)) flush();
    para.push(s);
  }
  flush();
  const transcript = paragraphs
    .map((p) => (diarize ? `Speaker ${p.speaker}: ` : '') + p.sentences.map((s) => s.text).join(' '))
    .join('\n\n');
  return { transcript, paragraphs };
}

/** Apply all word-level features. Returns { words, transcript, search?, paragraphs? }. */
export function applyFeatures(words, opts) {
  // Like the reference API: without punctuate/smart_format the transcript is lowercase and unpunctuated.
  const punctuated = Boolean(opts.punctuate || opts.smart_format || opts.paragraphs);
  let ws = words;
  if (!opts.filler_words) ws = ws.filter((w) => !FILLERS.has(w.word));
  const keyterms = splitTerms(opts.keyterm).concat(splitTerms(opts.keywords).map((k) => k.split(':')[0]));
  if (keyterms.length) ws = applyKeyterms(ws, keyterms);
  if (opts.numerals || opts.smart_format) ws = applyNumerals(ws);
  const replace = splitTerms(opts.replace);
  if (replace.length) ws = applyReplace(ws, replace);
  const redact = splitTerms(opts.redact);
  if (redact.length) ws = applyRedaction(ws, redact);
  if (opts.profanity_filter) ws = applyProfanity(ws);
  if (!punctuated) for (const w of ws) delete w.punctuated_word;

  const out = { transcript: joinWords(ws, punctuated), confidence: ws.length ? 1 : 0, words: ws };
  const search = splitTerms(opts.search);
  if (search.length) out.search = searchWords(ws, search);
  if (opts.paragraphs || (opts.smart_format && opts.diarize)) out.paragraphs = buildParagraphs(ws, { diarize: !!opts.diarize });
  return out;
}

export { joinWords, splitTerms };
