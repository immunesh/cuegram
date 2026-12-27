import { all, one } from './db.js';

const ENDPOINTS = ['listen', 'listen-stream', 'speak', 'read', 'agent'];

function range(q) {
  const end = q.end ? new Date(q.end) : new Date();
  const start = q.start ? new Date(q.start) : new Date(end.getTime() - 30 * 864e5);
  if (q.end && /^\d{4}-\d{2}-\d{2}$/.test(q.end)) end.setUTCHours(23, 59, 59, 999);
  return { start: start.toISOString(), end: end.toISOString() };
}

function filters(projectId, q) {
  const { start, end } = range(q);
  const where = ['project_id = ?', 'created_at >= ?', 'created_at <= ?'];
  const args = [projectId, start, end];
  if (q.endpoint && ENDPOINTS.includes(q.endpoint)) { where.push('endpoint = ?'); args.push(q.endpoint); }
  if (q.model) { where.push('model = ?'); args.push(q.model); }
  if (q.key || q.accessor) { where.push('api_key_id = ?'); args.push(q.key || q.accessor); }
  if (q.status === 'succeeded') where.push('status < 400');
  else if (q.status === 'failed') where.push('status >= 400');
  if (q.source) { where.push('source = ?'); args.push(q.source); }
  return { where: where.join(' AND '), args, start, end };
}

/** Daily usage buckets plus totals for charts and the management API. */
export function usageSummary(projectId, q = {}) {
  const { where, args, start, end } = filters(projectId, q);
  const rows = all(
    `SELECT substr(created_at, 1, 10) AS day, endpoint,
       COUNT(*) AS requests, SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END) AS failed,
       SUM(duration_sec) AS seconds, SUM(characters) AS characters,
       SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out, SUM(cost) AS cost
     FROM requests WHERE ${where} GROUP BY day, endpoint ORDER BY day`,
    ...args,
  );
  const days = [];
  for (let d = new Date(start.slice(0, 10)); d <= new Date(end); d = new Date(d.getTime() + 864e5)) {
    const day = d.toISOString().slice(0, 10);
    const bucket = { start: day, end: day, requests: 0, failed: 0, hours: 0, characters: 0, tokens_in: 0, tokens_out: 0, cost: 0, by_endpoint: {} };
    for (const r of rows.filter((x) => x.day === day)) {
      bucket.requests += r.requests;
      bucket.failed += r.failed;
      bucket.hours += r.seconds / 3600;
      bucket.characters += r.characters;
      bucket.tokens_in += r.tokens_in;
      bucket.tokens_out += r.tokens_out;
      bucket.cost += r.cost;
      bucket.by_endpoint[r.endpoint] = { requests: r.requests, hours: r.seconds / 3600, characters: r.characters, cost: r.cost };
    }
    days.push(bucket);
  }
  const totals = days.reduce(
    (t, d) => ({ requests: t.requests + d.requests, failed: t.failed + d.failed, hours: t.hours + d.hours, characters: t.characters + d.characters, tokens_in: t.tokens_in + d.tokens_in, tokens_out: t.tokens_out + d.tokens_out, cost: t.cost + d.cost }),
    { requests: 0, failed: 0, hours: 0, characters: 0, tokens_in: 0, tokens_out: 0, cost: 0 },
  );
  const models = all(`SELECT model, endpoint, COUNT(*) AS requests, SUM(duration_sec) AS seconds, SUM(characters) AS characters, SUM(cost) AS cost FROM requests WHERE ${where} AND model IS NOT NULL GROUP BY model, endpoint ORDER BY cost DESC`, ...args);
  return { start, end, resolution: { units: 'day', amount: 1 }, totals, results: days, models };
}

export function listRequests(projectId, q = {}) {
  const { where, args, start, end } = filters(projectId, q);
  const limit = Math.min(100, Math.max(1, Number(q.limit) || 25));
  const page = Math.max(0, Number(q.page) || 0);
  const total = one(`SELECT COUNT(*) AS n FROM requests WHERE ${where}`, ...args).n;
  const rows = all(`SELECT * FROM requests WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...args, limit, page * limit);
  return { start, end, page, limit, total, requests: rows.map(formatRequest) };
}

export function getRequest(projectId, id) {
  const r = one('SELECT * FROM requests WHERE project_id = ? AND id = ?', projectId, id);
  return r ? formatRequest(r) : null;
}

export function formatRequest(r) {
  return {
    request_id: r.id,
    project_uuid: r.project_id,
    created: r.created_at,
    path: r.path,
    api_key_id: r.api_key_id,
    key_comment: r.key_comment,
    source: r.source,
    endpoint: r.endpoint,
    method: r.method,
    response: {
      code: r.status,
      completed: r.status < 400,
      details: { duration: r.duration_sec, characters: r.characters, tokens_in: r.tokens_in, tokens_out: r.tokens_out, usd: r.cost, models: r.model ? [r.model] : [], features: JSON.parse(r.features || '{}') },
      error: r.error,
      response_ms: r.response_ms,
    },
  };
}
