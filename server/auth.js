import crypto from 'node:crypto';
import { db, one, all, run, now, tx } from './db.js';
import { config } from './config.js';
import { PLANS } from './catalog.js';

export const SESSION_COOKIE = 'cg_session';
const SESSION_DAYS = 30;
const ROLE_RANK = { member: 1, admin: 2, owner: 3 };

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const uuid = () => crypto.randomUUID();

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || ({ 400: 'INVALID_REQUEST', 401: 'INVALID_AUTH', 402: 'INSUFFICIENT_CREDITS', 403: 'INSUFFICIENT_PERMISSIONS', 404: 'NOT_FOUND', 409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE', 429: 'TOO_MANY_REQUESTS' }[status] || 'SERVER_ERROR');
  }
}

// ---------- passwords ----------
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
export function verifyPassword(password, stored) {
  const [, salt, hash] = String(stored).split('$');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

// ---------- sessions ----------
export function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), userId, expires.toISOString());
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.isProd && config.publicUrl.startsWith('https'), expires, path: '/' });
}
export function destroySession(req, res) {
  const token = readCookie(req, SESSION_COOKIE);
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}
export function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
export function userFromSession(req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const row = one(
    `SELECT u.id, u.email, u.name, u.company, u.created_at, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    sha256(token),
  );
  if (!row || row.expires_at < now()) return null;
  return row;
}

// ---------- users & projects ----------
export function createUser({ email, name, password, company }) {
  if (one('SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'An account with this email already exists.');
  const userId = uuid();
  return tx(() => {
    run('INSERT INTO users (id, email, name, password_hash, company) VALUES (?, ?, ?, ?, ?)', userId, email, name, hashPassword(password), company || null);
    // Pending invites for this email are accepted automatically on signup.
    const invites = all('SELECT * FROM invites WHERE email = ? AND accepted_at IS NULL', email);
    for (const inv of invites) {
      run('INSERT OR IGNORE INTO members (project_id, user_id, role) VALUES (?, ?, ?)', inv.project_id, userId, inv.role);
      run('UPDATE invites SET accepted_at = ? WHERE id = ?', now(), inv.id);
    }
    const projectId = createProject({ name: `${email}'s Project`, ownerId: userId, company });
    return { userId, projectId };
  });
}

export function createProject({ name, ownerId, company }) {
  const id = uuid();
  run('INSERT INTO projects (id, name, company) VALUES (?, ?, ?)', id, name, company || null);
  run('INSERT INTO members (project_id, user_id, role) VALUES (?, ?, ?)', id, ownerId, 'owner');
  run('INSERT INTO billing_settings (project_id) VALUES (?)', id);
  if (config.signupCredit > 0) {
    run('INSERT INTO transactions (id, project_id, amount, kind, description, created_by) VALUES (?, ?, ?, ?, ?, ?)', uuid(), id, config.signupCredit, 'promo', 'Free credit for new projects', ownerId);
  }
  return id;
}

export function membership(projectId, userId) {
  return one('SELECT role FROM members WHERE project_id = ? AND user_id = ?', projectId, userId)?.role || null;
}

export const hasRole = (role, min) => (ROLE_RANK[role] || 0) >= ROLE_RANK[min];

export function balanceOf(projectId) {
  const credits = one('SELECT COALESCE(SUM(amount), 0) AS v FROM transactions WHERE project_id = ?', projectId).v;
  const spent = one('SELECT COALESCE(SUM(cost), 0) AS v FROM requests WHERE project_id = ?', projectId).v;
  return Math.round((credits - spent) * 1e6) / 1e6;
}

// ---------- API keys ----------
export function createApiKey({ projectId, comment, role = 'member', tags = [], expiresAt = null, createdBy = null, ephemeral = false }) {
  const secret = crypto.randomBytes(20).toString('hex'); // 40 hex chars
  const id = uuid();
  run(
    'INSERT INTO api_keys (id, project_id, comment, key_hash, key_hint, role, tags, ephemeral, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, projectId, comment, sha256(secret), secret.slice(0, 4) + '…' + secret.slice(-4), role, JSON.stringify(tags), ephemeral ? 1 : 0, createdBy, expiresAt,
  );
  return { id, key: secret };
}

export function keyFromRequest(req) {
  const h = req.headers.authorization || '';
  const m = h.match(/^(?:Token|Bearer)\s+(\S+)$/i);
  if (m) return m[1];
  // Browser WebSockets cannot set headers: accept Sec-WebSocket-Protocol: token, <key>
  const proto = req.headers['sec-websocket-protocol'];
  if (proto) {
    const parts = proto.split(',').map((s) => s.trim());
    const i = parts.findIndex((p) => p.toLowerCase() === 'token' || p.toLowerCase() === 'bearer');
    if (i >= 0 && parts[i + 1]) return parts[i + 1];
  }
  return null;
}

export function resolveApiKey(secret) {
  if (!secret) return null;
  const key = one(
    `SELECT k.*, p.plan, p.name AS project_name FROM api_keys k JOIN projects p ON p.id = k.project_id WHERE k.key_hash = ?`,
    sha256(secret),
  );
  if (!key) return null;
  if (key.expires_at && key.expires_at < now()) return null;
  run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', now(), key.id);
  return key;
}

/** Express middleware for /v1 routes: authenticates the API key. */
export function requireApiKey(req, res, next) {
  const key = resolveApiKey(keyFromRequest(req));
  if (!key) return next(new HttpError(401, 'Invalid credentials. Send your API key as "Authorization: Token <API_KEY>".'));
  req.apiKey = key;
  next();
}

export function requireKeyRole(min) {
  return (req, _res, next) => (hasRole(req.apiKey.role, min) ? next() : next(new HttpError(403, `This API key needs the "${min}" role.`)));
}

/** Every billable call checks there is credit left before doing work. */
export function assertBalance(projectId) {
  if (balanceOf(projectId) <= 0) throw new HttpError(402, 'Your project has no remaining credit. Add credits in Billing to continue.');
}

// ---------- concurrency ----------
const inflight = new Map(); // `${projectId}:${endpoint}` -> count
export function acquireSlot(projectId, plan, endpoint) {
  const limit = (PLANS[plan] || PLANS.payg).concurrency[endpoint] ?? 50;
  const k = `${projectId}:${endpoint}`;
  const n = inflight.get(k) || 0;
  if (n >= limit) throw new HttpError(429, `Concurrency limit of ${limit} reached for ${endpoint} on your plan.`);
  inflight.set(k, n + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    inflight.set(k, Math.max(0, (inflight.get(k) || 1) - 1));
  };
}

// ---------- request log ----------
export function logRequest(entry) {
  const id = entry.id || uuid();
  run(
    `INSERT INTO requests (id, project_id, api_key_id, key_comment, source, endpoint, method, path, model, status, duration_sec, characters, tokens_in, tokens_out, cost, features, response_ms, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, entry.projectId, entry.apiKeyId || null, entry.keyComment || null, entry.source || 'api', entry.endpoint, entry.method, entry.path,
    entry.model || null, entry.status, entry.durationSec || 0, entry.characters || 0, entry.tokensIn || 0, entry.tokensOut || 0,
    entry.cost || 0, JSON.stringify(entry.features || {}), entry.responseMs ?? null, entry.error || null,
  );
  maybeAutoReload(entry.projectId);
  return id;
}

function maybeAutoReload(projectId) {
  const s = one('SELECT * FROM billing_settings WHERE project_id = ?', projectId);
  if (!s?.auto_reload) return;
  if (balanceOf(projectId) < s.reload_threshold) {
    run('INSERT INTO transactions (id, project_id, amount, kind, description) VALUES (?, ?, ?, ?, ?)', uuid(), projectId, s.reload_amount, 'auto_reload', `Auto-reload (balance fell below $${s.reload_threshold})`);
  }
}

// Clean up expired sessions and temporary playground keys periodically.
setInterval(() => {
  run('DELETE FROM sessions WHERE expires_at < ?', now());
  run('DELETE FROM api_keys WHERE ephemeral = 1 AND expires_at < ?', now());
}, 10 * 60 * 1000).unref();

export { db };
