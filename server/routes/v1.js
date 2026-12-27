import crypto from 'node:crypto';
import express from 'express';
import { config } from '../config.js';
import { one, all, run, now } from '../db.js';
import {
  HttpError, requireApiKey, requireKeyRole, assertBalance, acquireSlot, logRequest, createApiKey, balanceOf, uuid,
} from '../auth.js';
import { publicCatalog, sttCost, ttsCost, intelligenceCost, STT_MODELS, TTS_VOICES } from '../catalog.js';
import { decodeAudio } from '../engines/audio.js';
import { parseListenOptions, transcribeFile, billableFeatures, enabledFeatures } from '../listen.js';
import { synthesize, resolveVoice, TTS_SAMPLE_RATE } from '../engines/tts.js';
import { encodeAudio, floatToInt16, resample, parseOutputRate } from '../engines/audio.js';
import { analyze, averageSentiment } from '../engines/intelligence.js';
import { usageSummary, listRequests, getRequest } from '../usage.js';
import { safeFetch, assertPublicUrl } from '../safe-fetch.js';

export const v1 = express.Router();
const rawBody = express.raw({ type: () => true, limit: config.maxUploadBytes });

const sourceOf = (key) => (key.ephemeral ? 'playground' : 'api');

/** Shared wrapper: auth context, concurrency slot, request logging and error capture. */
function billable(endpoint, handler) {
  return async (req, res, next) => {
    const started = Date.now();
    const requestId = uuid();
    const ctx = { requestId, model: null, durationSec: 0, characters: 0, tokensIn: 0, tokensOut: 0, cost: 0, features: {} };
    let release = () => {};
    try {
      assertBalance(req.apiKey.project_id);
      release = acquireSlot(req.apiKey.project_id, req.apiKey.plan, endpoint);
      res.setHeader('x-request-id', requestId);
      await handler(req, res, ctx);
      logRequest({ id: requestId, projectId: req.apiKey.project_id, apiKeyId: req.apiKey.id, keyComment: req.apiKey.comment, source: sourceOf(req.apiKey), endpoint, method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ...ctx, responseMs: Date.now() - started });
    } catch (err) {
      const status = err.status || 500;
      if (status !== 402 && status !== 429 && status !== 401) {
        logRequest({ id: requestId, projectId: req.apiKey.project_id, apiKeyId: req.apiKey.id, keyComment: req.apiKey.comment, source: sourceOf(req.apiKey), endpoint, method: req.method, path: req.originalUrl.split('?')[0], status, model: ctx.model, features: ctx.features, responseMs: Date.now() - started, error: err.message });
      }
      err.requestId = requestId;
      next(err);
    } finally {
      release();
    }
  };
}

async function fetchRemote(url) {
  try {
    const r = await safeFetch(url, { timeoutMs: 5 * 60 * 1000, maxBytes: config.maxUploadBytes });
    if (!r.ok) {
      r.body?.cancel().catch(() => {});
      throw new HttpError(400, `Could not fetch the remote file (HTTP ${r.status}).`, 'REMOTE_CONTENT_ERROR');
    }
    return Buffer.from(await r.arrayBuffer());
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, `Could not fetch the remote file: ${e.name === 'TimeoutError' ? 'it took too long' : e.code || e.message}.`, 'REMOTE_CONTENT_ERROR');
  }
}

function readJsonBody(buf) {
  try { return JSON.parse(buf.toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Request body must be valid JSON.'); }
}
const isJson = (req) => (req.headers['content-type'] || '').includes('application/json');

// ------------------------------------------------------------------ models
v1.get('/models', (_req, res) => {
  const c = publicCatalog();
  res.json({
    stt: c.stt.map((m) => ({ name: m.name, canonical_name: m.id, architecture: m.arch, languages: m.languages, version: m.version, streaming: true, formatted_output: true, uuid: crypto.createHash('sha1').update(m.id).digest('hex').slice(0, 32) })),
    tts: c.tts.map((v) => ({ name: v.name, canonical_name: v.id, architecture: 'lyra', languages: ['en-US', 'en-GB'], version: '2026-10-01', metadata: { accent: v.accent, gender: v.gender, character: v.character } })),
  });
});

// ------------------------------------------------------------------ listen (pre-recorded)
v1.post('/listen', requireApiKey, rawBody, billable('listen', async (req, res, ctx) => {
  const o = parseListenOptions(req.query);
  ctx.model = o.model;
  ctx.features = enabledFeatures(o);
  let audio = req.body;
  if (isJson(req)) {
    const { url } = readJsonBody(req.body);
    if (!url) throw new HttpError(400, 'JSON bodies must include a "url" to remote audio.');
    audio = await fetchRemote(url);
  }
  if (!audio?.length) throw new HttpError(400, 'Request body is empty. Send audio bytes or JSON {"url": "..."}.');
  const sha256 = crypto.createHash('sha256').update(audio).digest('hex');

  const work = async () => {
    const decoded = await decodeAudio(audio, { multichannel: o.multichannel, encoding: o.encoding, sample_rate: o.sample_rate, channels: o.channels });
    const { response, usage } = await transcribeFile(decoded, o, { requestId: ctx.requestId, sha256 });
    ctx.durationSec = decoded.duration * decoded.channels.length;
    ctx.tokensIn = usage.input;
    ctx.tokensOut = usage.output;
    ctx.cost = sttCost({ model: o.model, minutes: ctx.durationSec / 60, streaming: false, features: billableFeatures(o), plan: req.apiKey.plan })
      + intelligenceCost({ tokensIn: usage.input, tokensOut: usage.output, plan: req.apiKey.plan });
    return response;
  };

  if (o.callback) {
    await assertPublicUrl(o.callback); // reject a bad URL now, not after the work is done
    // Asynchronous mode: acknowledge now, POST results to the callback URL when done.
    res.json({ request_id: ctx.requestId });
    const response = await work();
    safeFetch(o.callback, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(response) })
      .then((r) => r.body?.cancel())
      .catch((e) => console.warn('[callback] delivery failed:', e.message));
    return;
  }
  res.json(await work());
}));

// ------------------------------------------------------------------ speak (TTS)
v1.post('/speak', requireApiKey, rawBody, billable('speak', async (req, res, ctx) => {
  const voice = resolveVoice(req.query.model);
  ctx.model = voice.id;
  const body = isJson(req) ? readJsonBody(req.body) : { text: req.body?.toString('utf8') };
  const text = String(body.text || '').trim();
  if (!text) throw new HttpError(400, 'Body must be JSON: {"text": "..."}');
  if (text.length > 2000) throw new HttpError(413, 'Text must be 2000 characters or fewer per request.');
  const encoding = String(req.query.encoding || 'mp3');
  const container = req.query.container ? String(req.query.container) : undefined;
  const speed = Number(req.query.speed || 1);
  const sampleRate = parseOutputRate(req.query.sample_rate);
  ctx.characters = text.length;
  ctx.features = { encoding, ...(container ? { container } : {}), ...(speed !== 1 ? { speed } : {}) };
  ctx.cost = ttsCost({ characters: text.length, plan: req.apiKey.plan });

  res.setHeader('x-cg-model-name', voice.id);
  res.setHeader('x-cg-char-count', String(text.length));

  // Raw linear16 without a container streams sentence by sentence for low latency.
  if (encoding === 'linear16' && container === 'none') {
    const rate = sampleRate || TTS_SAMPLE_RATE;
    res.setHeader('content-type', 'audio/l16');
    res.setHeader('x-cg-sample-rate', String(rate));
    let total = 0;
    await synthesize(text, { model: voice.id, speed, onChunk: (chunk) => { total += chunk.length; res.write(floatToInt16(resample(chunk, TTS_SAMPLE_RATE, rate))); } });
    ctx.durationSec = total / TTS_SAMPLE_RATE;
    res.end();
    return;
  }
  const samples = await synthesize(text, { model: voice.id, speed });
  ctx.durationSec = samples.length / TTS_SAMPLE_RATE;
  const out = await encodeAudio(samples, TTS_SAMPLE_RATE, { encoding, container, sample_rate: sampleRate, bit_rate: req.query.bit_rate });
  res.setHeader('content-type', out.mime);
  res.setHeader('x-cg-sample-rate', String(out.sampleRate));
  res.setHeader('content-length', String(out.body.length));
  res.end(out.body);
}));

// ------------------------------------------------------------------ read (text intelligence)
v1.post('/read', requireApiKey, rawBody, billable('read', async (req, res, ctx) => {
  const q = req.query;
  const flag = (k) => q[k] !== undefined && !['false', '0'].includes(String(q[k]));
  const body = readJsonBody(req.body);
  let text = body.text;
  if (!text && body.url) text = (await fetchRemote(body.url)).toString('utf8');
  if (!text || !String(text).trim()) throw new HttpError(400, 'Body must be JSON: {"text": "..."} or {"url": "..."}');
  text = String(text);
  if (text.length > 150000) throw new HttpError(413, 'Text must be 150,000 characters or fewer.');
  const list = (k) => (q[k] === undefined ? [] : [].concat(q[k]).flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean));
  const opts = {
    summarize: flag('summarize'), topics: flag('topics'), intents: flag('intents'), sentiment: flag('sentiment'),
    custom_topic: list('custom_topic'), custom_intent: list('custom_intent'),
    custom_topic_mode: q.custom_topic_mode, custom_intent_mode: q.custom_intent_mode,
  };
  if (!opts.summarize && !opts.topics && !opts.intents && !opts.sentiment) {
    throw new HttpError(400, 'Enable at least one feature: summarize, topics, intents or sentiment.');
  }
  ctx.features = Object.fromEntries(Object.entries(opts).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
  const { result, engine, usage } = await analyze(text, opts);
  ctx.model = engine;
  ctx.characters = text.length;
  ctx.tokensIn = usage.input;
  ctx.tokensOut = usage.output;
  ctx.cost = intelligenceCost({ tokensIn: usage.input, tokensOut: usage.output, plan: req.apiKey.plan });
  const info = { model_uuid: engine, input_tokens: usage.input, output_tokens: usage.output };
  const metadata = { request_id: ctx.requestId, created: new Date().toISOString(), language: String(q.language || 'en') };
  const results = {};
  if (opts.summarize) { results.summary = { text: result.summary || '' }; metadata.summary_info = info; }
  if (opts.topics) { results.topics = { segments: result.topics || [] }; metadata.topics_info = info; }
  if (opts.intents) { results.intents = { segments: result.intents || [] }; metadata.intents_info = info; }
  if (opts.sentiment) { results.sentiments = { segments: result.sentiments || [], average: averageSentiment(result.sentiments) }; metadata.sentiment_info = info; }
  res.json({ metadata, results });
}));

// ------------------------------------------------------------------ temporary tokens
v1.post('/auth/grant', requireApiKey, express.json(), (req, res) => {
  // Otherwise a leaked short-lived token could renew itself forever.
  if (req.apiKey.ephemeral) throw new HttpError(403, 'Temporary tokens cannot create new tokens. Use a regular API key.');
  const ttl = Math.min(3600, Math.max(1, Number(req.body?.ttl_seconds) || 30));
  const { key } = createApiKey({ projectId: req.apiKey.project_id, comment: `Temporary token (from ${req.apiKey.comment})`, role: 'member', ephemeral: true, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() });
  res.json({ access_token: key, expires_in: ttl });
});

// ------------------------------------------------------------------ management API
const sameProject = (req, _res, next) => (req.params.pid === req.apiKey.project_id ? next() : next(new HttpError(404, 'Project not found for this API key.')));
const mgmt = express.Router({ mergeParams: true });
v1.use('/projects', requireApiKey, express.json(), mgmt);

const projectJson = (p) => ({ project_id: p.id, name: p.name, company: p.company, plan: p.plan, created: p.created_at });
const keyJson = (k) => ({ api_key_id: k.id, comment: k.comment, scopes: [k.role], tags: JSON.parse(k.tags), created: k.created_at, expiration_date: k.expires_at, last_used: k.last_used_at, hint: k.key_hint });

mgmt.get('/', (req, res) => res.json({ projects: [projectJson(one('SELECT * FROM projects WHERE id = ?', req.apiKey.project_id))] }));
mgmt.get('/:pid', sameProject, (req, res) => res.json(projectJson(one('SELECT * FROM projects WHERE id = ?', req.params.pid))));
mgmt.patch('/:pid', sameProject, requireKeyRole('admin'), (req, res) => {
  const { name, company } = req.body || {};
  if (name !== undefined) run('UPDATE projects SET name = ? WHERE id = ?', String(name).slice(0, 120), req.params.pid);
  if (company !== undefined) run('UPDATE projects SET company = ? WHERE id = ?', String(company).slice(0, 120), req.params.pid);
  res.json({ message: 'Successfully updated project info.' });
});

mgmt.get('/:pid/keys', sameProject, requireKeyRole('admin'), (req, res) => {
  res.json({ api_keys: all('SELECT * FROM api_keys WHERE project_id = ? AND ephemeral = 0 ORDER BY created_at DESC', req.params.pid).map((k) => ({ member: null, api_key: keyJson(k) })) });
});
mgmt.get('/:pid/keys/:kid', sameProject, requireKeyRole('admin'), (req, res) => {
  const k = one('SELECT * FROM api_keys WHERE project_id = ? AND id = ?', req.params.pid, req.params.kid);
  if (!k) throw new HttpError(404, 'API key not found.');
  res.json({ item: { member: null, api_key: keyJson(k) } });
});
mgmt.post('/:pid/keys', sameProject, requireKeyRole('admin'), (req, res) => {
  const { comment, scopes = ['member'], tags = [], expiration_date, time_to_live_in_seconds } = req.body || {};
  if (!comment) throw new HttpError(400, 'comment is required.');
  const role = ['owner', 'admin', 'member'].find((r) => scopes.includes(r)) || 'member';
  if (role === 'owner' && req.apiKey.role !== 'owner') throw new HttpError(403, 'Only owner keys can create owner keys.');
  const expiresAt = time_to_live_in_seconds ? new Date(Date.now() + Number(time_to_live_in_seconds) * 1000).toISOString() : expiration_date ? new Date(expiration_date).toISOString() : null;
  const { id, key } = createApiKey({ projectId: req.params.pid, comment: String(comment), role, tags, expiresAt });
  res.json({ api_key_id: id, key, comment, scopes: [role], tags, created: now(), expiration_date: expiresAt });
});
mgmt.delete('/:pid/keys/:kid', sameProject, requireKeyRole('admin'), (req, res) => {
  const r = run('DELETE FROM api_keys WHERE project_id = ? AND id = ?', req.params.pid, req.params.kid);
  if (!r.changes) throw new HttpError(404, 'API key not found.');
  res.json({ message: 'Successfully deleted the API key.' });
});

mgmt.get('/:pid/members', sameProject, requireKeyRole('admin'), (req, res) => {
  const members = all('SELECT u.id, u.email, u.name, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.project_id = ?', req.params.pid);
  res.json({ members: members.map((m) => ({ member_id: m.id, email: m.email, first_name: m.name, scopes: [m.role] })) });
});

mgmt.get('/:pid/requests', sameProject, (req, res) => res.json(listRequests(req.params.pid, req.query)));
mgmt.get('/:pid/requests/:rid', sameProject, (req, res) => {
  const r = getRequest(req.params.pid, req.params.rid);
  if (!r) throw new HttpError(404, 'Request not found.');
  res.json(r);
});
mgmt.get('/:pid/usage', sameProject, (req, res) => res.json(usageSummary(req.params.pid, req.query)));
mgmt.get('/:pid/balances', sameProject, (req, res) => {
  res.json({ balances: [{ balance_id: `${req.params.pid}-usd`, amount: balanceOf(req.params.pid), units: 'usd', purchase_order_id: null }] });
});
mgmt.get('/:pid/models', sameProject, (_req, res) => res.json({ stt: Object.keys(STT_MODELS), tts: Object.keys(TTS_VOICES) }));
