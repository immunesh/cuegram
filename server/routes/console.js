import crypto from 'node:crypto';
import express from 'express';
import { one, all, run, now, tx } from '../db.js';
import {
  HttpError, createUser, createSession, destroySession, userFromSession, verifyPassword, hashPassword,
  membership, hasRole, createProject, createApiKey, balanceOf, uuid,
} from '../auth.js';
import { publicCatalog, PLANS } from '../catalog.js';
import { usageSummary, listRequests, getRequest } from '../usage.js';
import { modelStatus } from '../engines/runtime.js';
import { availableProviders, defaultProvider } from '../engines/llm.js';
import { config } from '../config.js';
import { synthesize, resolveVoice, TTS_SAMPLE_RATE } from '../engines/tts.js';
import { encodeAudio } from '../engines/audio.js';
import { createLimiter, assertUnderLimit, clientKey } from '../rate-limit.js';

export const api = express.Router();
api.use(express.json({ limit: '1mb' }));

// Mutating console calls must come from our own frontend (CSRF defence on top of SameSite cookies).
api.use((req, _res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.headers['x-cuegram'] !== '1') {
    return next(new HttpError(403, 'Missing X-Cuegram header.'));
  }
  next();
});

const emailOk = (e) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const userJson = (u) => ({ id: u.id, email: u.email, name: u.name, company: u.company, created_at: u.created_at });

function requireUser(req, _res, next) {
  const user = userFromSession(req);
  if (!user) return next(new HttpError(401, 'Please log in.'));
  req.user = user;
  next();
}

function requireProject(min = 'member') {
  return (req, _res, next) => {
    const role = membership(req.params.pid, req.user.id);
    if (!role) return next(new HttpError(404, 'Project not found.'));
    if (!hasRole(role, min)) return next(new HttpError(403, `You need the ${min} role for this action.`));
    req.role = role;
    next();
  };
}

// ------------------------------------------------------------------ public
api.get('/catalog', (_req, res) => res.json(publicCatalog()));

api.get('/status', (_req, res) => {
  res.json({ models: modelStatus, llm: { providers: availableProviders(), default: defaultProvider(), anthropicModel: config.anthropicModel } });
});

api.post('/contact', (req, res) => {
  const { name, email, company, use_case, message } = req.body || {};
  if (!name || !emailOk(email)) throw new HttpError(400, 'Name and a valid email are required.');
  run('INSERT INTO leads (id, name, email, company, use_case, message) VALUES (?, ?, ?, ?, ?, ?)', uuid(), String(name).slice(0, 200), email, company || null, use_case || null, String(message || '').slice(0, 5000));
  res.json({ ok: true });
});

// Public website demo: short TTS clips, rate-limited per IP, not billed to any project.
const demoHits = new Map();
api.post('/demo/speak', async (req, res) => {
  const ip = req.ip || 'unknown';
  const hour = Math.floor(Date.now() / 3600e3);
  const hits = demoHits.get(ip);
  const count = hits?.hour === hour ? hits.count + 1 : 1;
  demoHits.set(ip, { hour, count });
  if (count > 30) throw new HttpError(429, 'Demo limit reached. Sign up for free to keep going.');
  const text = String(req.body?.text || '').trim().slice(0, 300);
  if (!text) throw new HttpError(400, 'Enter some text to speak.');
  const voice = resolveVoice(req.body?.model);
  const samples = await synthesize(text, { model: voice.id });
  const out = await encodeAudio(samples, TTS_SAMPLE_RATE, { encoding: 'mp3' });
  res.setHeader('content-type', out.mime);
  res.end(out.body);
});

// ------------------------------------------------------------------ auth
const MINUTE = 60 * 1000;
// Only failed password checks count. The tight limit is per client and account, so an
// attacker elsewhere cannot easily lock the real owner out; the wider ones slow down
// password spraying from one client and guessing spread over many clients.
const loginByPair = createLimiter({ max: 10, windowMs: 15 * MINUTE });
const loginByClient = createLimiter({ max: 50, windowMs: 15 * MINUTE });
const loginByAccount = createLimiter({ max: 200, windowMs: 15 * MINUTE });
const passwordChange = createLimiter({ max: 10, windowMs: 15 * MINUTE });
const signupByClient = createLimiter({ max: 10, windowMs: 60 * MINUTE });

api.post('/auth/signup', (req, res) => {
  const { email, password, name, company } = req.body || {};
  if (!emailOk(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (!password || password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters.');
  const client = clientKey(req);
  assertUnderLimit(res, [[signupByClient, client]], 'sign-up attempts');
  signupByClient.hit(client);
  const { userId, projectId } = createUser({ email: email.trim(), password, name: (name || email.split('@')[0]).trim(), company });
  createSession(res, userId);
  res.json({ user: userJson(one('SELECT * FROM users WHERE id = ?', userId)), projectId });
});

api.post('/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const address = String(email || '').trim();
  const account = address.toLowerCase().slice(0, 254);
  const client = clientKey(req);
  const limits = [[loginByPair, `${client} ${account}`], [loginByClient, client], [loginByAccount, account]];
  assertUnderLimit(res, limits, 'failed login attempts');
  const user = one('SELECT * FROM users WHERE email = ?', address);
  if (!user || !verifyPassword(String(password || ''), user.password_hash)) {
    for (const [limiter, key] of limits) limiter.hit(key);
    throw new HttpError(401, 'Incorrect email or password.');
  }
  loginByPair.reset(`${client} ${account}`);
  createSession(res, user.id);
  res.json({ user: userJson(user) });
});

api.post('/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

api.get('/me', requireUser, (req, res) => {
  const projects = all(
    `SELECT p.id, p.name, p.plan, p.company, m.role FROM projects p JOIN members m ON m.project_id = p.id WHERE m.user_id = ? ORDER BY p.created_at`,
    req.user.id,
  );
  res.json({ user: userJson(req.user), projects });
});

api.patch('/me', requireUser, (req, res) => {
  const { name, company, currentPassword, newPassword } = req.body || {};
  if (name !== undefined) run('UPDATE users SET name = ? WHERE id = ?', String(name).slice(0, 120), req.user.id);
  if (company !== undefined) run('UPDATE users SET company = ? WHERE id = ?', String(company).slice(0, 120), req.user.id);
  if (newPassword) {
    const u = one('SELECT password_hash FROM users WHERE id = ?', req.user.id);
    assertUnderLimit(res, [[passwordChange, req.user.id]], 'incorrect password attempts');
    if (!verifyPassword(String(currentPassword || ''), u.password_hash)) {
      passwordChange.hit(req.user.id);
      throw new HttpError(400, 'Current password is incorrect.');
    }
    if (newPassword.length < 8) throw new HttpError(400, 'New password must be at least 8 characters.');
    run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(newPassword), req.user.id);
  }
  res.json({ user: userJson(one('SELECT * FROM users WHERE id = ?', req.user.id)) });
});

// ------------------------------------------------------------------ projects
api.post('/projects', requireUser, (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) throw new HttpError(400, 'Project name is required.');
  const id = tx(() => createProject({ name: name.slice(0, 120), ownerId: req.user.id }));
  res.json({ id });
});

api.get('/projects/:pid', requireUser, requireProject(), (req, res) => {
  const p = one('SELECT * FROM projects WHERE id = ?', req.params.pid);
  const keyCount = one('SELECT COUNT(*) AS n FROM api_keys WHERE project_id = ? AND ephemeral = 0', p.id).n;
  const memberCount = one('SELECT COUNT(*) AS n FROM members WHERE project_id = ?', p.id).n;
  res.json({ ...p, role: req.role, balance: balanceOf(p.id), planInfo: PLANS[p.plan], keyCount, memberCount });
});

api.patch('/projects/:pid', requireUser, requireProject('admin'), (req, res) => {
  const { name, company } = req.body || {};
  if (name !== undefined) {
    if (!String(name).trim()) throw new HttpError(400, 'Project name cannot be empty.');
    run('UPDATE projects SET name = ? WHERE id = ?', String(name).trim().slice(0, 120), req.params.pid);
  }
  if (company !== undefined) run('UPDATE projects SET company = ? WHERE id = ?', String(company).slice(0, 120), req.params.pid);
  res.json({ ok: true });
});

api.delete('/projects/:pid', requireUser, requireProject('owner'), (req, res) => {
  const owned = one(`SELECT COUNT(*) AS n FROM members WHERE user_id = ?`, req.user.id).n;
  if (owned <= 1) throw new HttpError(400, 'You cannot delete your only project.');
  run('DELETE FROM projects WHERE id = ?', req.params.pid);
  res.json({ ok: true });
});

api.post('/projects/:pid/leave', requireUser, requireProject(), (req, res) => {
  if (req.role === 'owner') {
    const owners = one(`SELECT COUNT(*) AS n FROM members WHERE project_id = ? AND role = 'owner'`, req.params.pid).n;
    if (owners <= 1) throw new HttpError(400, 'Transfer ownership before leaving: a project needs at least one owner.');
  }
  run('DELETE FROM members WHERE project_id = ? AND user_id = ?', req.params.pid, req.user.id);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ members & invites
api.get('/projects/:pid/members', requireUser, requireProject(), (req, res) => {
  const members = all('SELECT u.id, u.email, u.name, m.role, m.created_at FROM members m JOIN users u ON u.id = m.user_id WHERE m.project_id = ? ORDER BY m.created_at', req.params.pid);
  const invites = hasRole(req.role, 'admin')
    ? all('SELECT id, email, role, token, created_at FROM invites WHERE project_id = ? AND accepted_at IS NULL ORDER BY created_at DESC', req.params.pid)
    : [];
  res.json({ members, invites });
});

api.post('/projects/:pid/invites', requireUser, requireProject('admin'), (req, res) => {
  const { email, role = 'member' } = req.body || {};
  if (!emailOk(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (!['member', 'admin', 'owner'].includes(role)) throw new HttpError(400, 'Invalid role.');
  if (role === 'owner' && req.role !== 'owner') throw new HttpError(403, 'Only owners can invite owners.');
  const existing = one('SELECT u.id FROM users u JOIN members m ON m.user_id = u.id WHERE m.project_id = ? AND u.email = ?', req.params.pid, email);
  if (existing) throw new HttpError(409, 'That person is already a member.');
  const token = crypto.randomBytes(24).toString('hex');
  run('INSERT INTO invites (id, project_id, email, role, token, invited_by) VALUES (?, ?, ?, ?, ?, ?)', uuid(), req.params.pid, email.trim(), role, token, req.user.id);
  res.json({ token });
});

api.delete('/projects/:pid/invites/:iid', requireUser, requireProject('admin'), (req, res) => {
  run('DELETE FROM invites WHERE project_id = ? AND id = ?', req.params.pid, req.params.iid);
  res.json({ ok: true });
});

api.patch('/projects/:pid/members/:uid', requireUser, requireProject('admin'), (req, res) => {
  const { role } = req.body || {};
  if (!['member', 'admin', 'owner'].includes(role)) throw new HttpError(400, 'Invalid role.');
  const target = membership(req.params.pid, req.params.uid);
  if (!target) throw new HttpError(404, 'Member not found.');
  if ((role === 'owner' || target === 'owner') && req.role !== 'owner') throw new HttpError(403, 'Only owners can change owner roles.');
  if (target === 'owner' && role !== 'owner') {
    const owners = one(`SELECT COUNT(*) AS n FROM members WHERE project_id = ? AND role = 'owner'`, req.params.pid).n;
    if (owners <= 1) throw new HttpError(400, 'A project needs at least one owner.');
  }
  run('UPDATE members SET role = ? WHERE project_id = ? AND user_id = ?', role, req.params.pid, req.params.uid);
  res.json({ ok: true });
});

api.delete('/projects/:pid/members/:uid', requireUser, requireProject('admin'), (req, res) => {
  const target = membership(req.params.pid, req.params.uid);
  if (!target) throw new HttpError(404, 'Member not found.');
  if (target === 'owner' && req.role !== 'owner') throw new HttpError(403, 'Only owners can remove owners.');
  if (target === 'owner' && one(`SELECT COUNT(*) AS n FROM members WHERE project_id = ? AND role = 'owner'`, req.params.pid).n <= 1) {
    throw new HttpError(400, 'A project needs at least one owner.');
  }
  run('DELETE FROM members WHERE project_id = ? AND user_id = ?', req.params.pid, req.params.uid);
  res.json({ ok: true });
});

api.get('/invites/:token', (req, res) => {
  const inv = one('SELECT i.email, i.role, i.accepted_at, p.name AS project FROM invites i JOIN projects p ON p.id = i.project_id WHERE i.token = ?', req.params.token);
  if (!inv) throw new HttpError(404, 'This invite link is invalid or was revoked.');
  res.json(inv);
});

api.post('/invites/:token/accept', requireUser, (req, res) => {
  const inv = one('SELECT * FROM invites WHERE token = ?', req.params.token);
  if (!inv || inv.accepted_at) throw new HttpError(404, 'This invite link is invalid or was already used.');
  if (inv.email.toLowerCase() !== req.user.email.toLowerCase()) throw new HttpError(403, `This invite was sent to ${inv.email}. Log in with that account to accept it.`);
  run('INSERT OR IGNORE INTO members (project_id, user_id, role) VALUES (?, ?, ?)', inv.project_id, req.user.id, inv.role);
  run('UPDATE invites SET accepted_at = ? WHERE id = ?', now(), inv.id);
  res.json({ projectId: inv.project_id });
});

// ------------------------------------------------------------------ API keys
const keyJson = (k) => ({ id: k.id, comment: k.comment, role: k.role, tags: JSON.parse(k.tags), hint: k.key_hint, created_at: k.created_at, expires_at: k.expires_at, last_used_at: k.last_used_at, created_by: k.created_by_name || null });

api.get('/projects/:pid/keys', requireUser, requireProject(), (req, res) => {
  const keys = all('SELECT k.*, u.name AS created_by_name FROM api_keys k LEFT JOIN users u ON u.id = k.created_by WHERE k.project_id = ? AND k.ephemeral = 0 ORDER BY k.created_at DESC', req.params.pid);
  res.json({ keys: keys.map(keyJson) });
});

api.post('/projects/:pid/keys', requireUser, requireProject('admin'), (req, res) => {
  const { comment, role = 'member', tags = [], expiresAt } = req.body || {};
  if (!String(comment || '').trim()) throw new HttpError(400, 'Give the key a name so you can recognise it later.');
  if (!['member', 'admin', 'owner'].includes(role)) throw new HttpError(400, 'Invalid role.');
  if (hasRole(role, 'admin') && !hasRole(req.role, role)) throw new HttpError(403, `You cannot create a key with more permissions than your own (${req.role}).`);
  const exp = expiresAt ? new Date(expiresAt) : null;
  if (exp && (isNaN(exp) || exp < new Date())) throw new HttpError(400, 'Expiration must be a future date.');
  const { id, key } = createApiKey({ projectId: req.params.pid, comment: String(comment).trim().slice(0, 120), role, tags: [].concat(tags).map(String).slice(0, 20), expiresAt: exp?.toISOString() || null, createdBy: req.user.id });
  res.json({ id, key });
});

api.delete('/projects/:pid/keys/:kid', requireUser, requireProject('admin'), (req, res) => {
  const r = run('DELETE FROM api_keys WHERE project_id = ? AND id = ?', req.params.pid, req.params.kid);
  if (!r.changes) throw new HttpError(404, 'API key not found.');
  res.json({ ok: true });
});

// Short-lived key used by the in-console playground to call the real /v1 API.
api.post('/projects/:pid/playground-key', requireUser, requireProject(), (req, res) => {
  const { key } = createApiKey({ projectId: req.params.pid, comment: 'Playground', role: 'member', ephemeral: true, createdBy: req.user.id, expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString() });
  res.json({ key, expiresIn: 1800 });
});

// ------------------------------------------------------------------ usage
api.get('/projects/:pid/usage', requireUser, requireProject(), (req, res) => res.json(usageSummary(req.params.pid, req.query)));
api.get('/projects/:pid/requests', requireUser, requireProject(), (req, res) => res.json(listRequests(req.params.pid, req.query)));
api.get('/projects/:pid/requests/:rid', requireUser, requireProject(), (req, res) => {
  const r = getRequest(req.params.pid, req.params.rid);
  if (!r) throw new HttpError(404, 'Request not found.');
  res.json(r);
});

// ------------------------------------------------------------------ billing
// Payments run in test mode: credit purchases are recorded without charging a card.

/** End of the project's current prepaid Growth year, or null when there is none. */
function growthPaidUntil(projectId) {
  const last = one(`SELECT MAX(created_at) AS at FROM transactions WHERE project_id = ? AND kind = 'prepaid'`, projectId).at;
  if (!last) return null;
  const end = new Date(last);
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  return end > new Date() ? end.toISOString() : null;
}

api.get('/projects/:pid/billing', requireUser, requireProject(), (req, res) => {
  const p = one('SELECT plan FROM projects WHERE id = ?', req.params.pid);
  const settings = one('SELECT auto_reload, reload_threshold, reload_amount, low_balance_alert FROM billing_settings WHERE project_id = ?', req.params.pid);
  const transactions = all('SELECT id, amount, kind, description, created_at FROM transactions WHERE project_id = ? ORDER BY created_at DESC LIMIT 100', req.params.pid);
  const month = new Date().toISOString().slice(0, 7);
  const monthSpend = one(`SELECT COALESCE(SUM(cost), 0) AS v FROM requests WHERE project_id = ? AND substr(created_at, 1, 7) = ?`, req.params.pid, month).v;
  res.json({ plan: p.plan, plans: PLANS, balance: balanceOf(req.params.pid), growthPaidUntil: growthPaidUntil(req.params.pid), monthSpend, settings: { ...settings, auto_reload: !!settings?.auto_reload }, transactions, testMode: true });
});

api.post('/projects/:pid/billing/credits', requireUser, requireProject('admin'), (req, res) => {
  const amount = Math.round(Number(req.body?.amount) * 100) / 100;
  if (!(amount >= 5 && amount <= 10000)) throw new HttpError(400, 'Choose an amount between $5 and $10,000.');
  run('INSERT INTO transactions (id, project_id, amount, kind, description, created_by) VALUES (?, ?, ?, ?, ?, ?)', uuid(), req.params.pid, amount, 'topup', 'Credit purchase (test mode)', req.user.id);
  res.json({ balance: balanceOf(req.params.pid) });
});

api.post('/projects/:pid/billing/plan', requireUser, requireProject('owner'), (req, res) => {
  const { plan } = req.body || {};
  if (!['payg', 'growth'].includes(plan)) throw new HttpError(400, 'Choose payg or growth. Enterprise plans are arranged with sales.');
  tx(() => {
    run('UPDATE projects SET plan = ? WHERE id = ?', plan, req.params.pid);
    // One prepaid credit per year: switching away and back does not buy it again.
    if (plan === 'growth' && !growthPaidUntil(req.params.pid)) {
      run('INSERT INTO transactions (id, project_id, amount, kind, description, created_by) VALUES (?, ?, ?, ?, ?, ?)', uuid(), req.params.pid, 4000, 'prepaid', 'Growth plan annual prepaid credits (test mode)', req.user.id);
    }
  });
  res.json({ ok: true, balance: balanceOf(req.params.pid) });
});

api.patch('/projects/:pid/billing/settings', requireUser, requireProject('admin'), (req, res) => {
  const { auto_reload, reload_threshold, reload_amount, low_balance_alert } = req.body || {};
  const num = (v, lo, hi, d) => (v === undefined ? d : Math.min(hi, Math.max(lo, Number(v) || 0)));
  const cur = one('SELECT * FROM billing_settings WHERE project_id = ?', req.params.pid);
  run(
    'UPDATE billing_settings SET auto_reload = ?, reload_threshold = ?, reload_amount = ?, low_balance_alert = ? WHERE project_id = ?',
    auto_reload === undefined ? cur.auto_reload : auto_reload ? 1 : 0,
    num(reload_threshold, 1, 10000, cur.reload_threshold), num(reload_amount, 5, 10000, cur.reload_amount),
    num(low_balance_alert, 0, 10000, cur.low_balance_alert), req.params.pid,
  );
  res.json({ ok: true });
});
