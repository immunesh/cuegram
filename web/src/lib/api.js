export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** Console API call (cookie session). */
export async function api(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    signal,
    credentials: 'same-origin',
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' ? { 'x-cuegram': '1' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data?.err_msg || `Request failed (${res.status})`, data);
  return data;
}

// Short-lived keys let the playground call the real public API.
const keyCache = new Map();
export async function playgroundKey(projectId) {
  const cached = keyCache.get(projectId);
  if (cached && cached.expires > Date.now() + 60_000) return cached.key;
  const { key, expiresIn } = await api(`/projects/${projectId}/playground-key`, { method: 'POST', body: {} });
  keyCache.set(projectId, { key, expires: Date.now() + expiresIn * 1000 });
  return key;
}

/** Public API call with an API key. Returns the raw Response. */
export async function v1(path, key, { method = 'POST', body, headers = {}, signal } = {}) {
  const res = await fetch(`/v1${path}`, { method, signal, headers: { Authorization: `Token ${key}`, ...headers }, body });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try { msg = (await res.json()).err_msg || msg; } catch { /* non-JSON error */ }
    throw new ApiError(res.status, msg);
  }
  return res;
}

export function wsUrl(path, params = {}) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    for (const item of [].concat(v)) qs.append(k, String(item));
  }
  const q = qs.toString();
  return `${proto}://${location.host}/v1${path}${q ? `?${q}` : ''}`;
}

export const apiBase = () => `${location.protocol}//${location.host}`;
