import net from 'node:net';
import { HttpError } from './auth.js';

const limiters = [];

/** In-memory fixed-window counter: at most `max` hits per key in each window. */
export function createLimiter({ max, windowMs }) {
  const hits = new Map(); // key -> { count, resetAt }
  const current = (key) => {
    const h = hits.get(key);
    return h && h.resetAt > Date.now() ? h : null;
  };
  const limiter = {
    /** Seconds until the key may try again, or 0 when it is under the limit. */
    retryAfter(key) {
      const h = current(key);
      return h && h.count >= max ? Math.max(1, Math.ceil((h.resetAt - Date.now()) / 1000)) : 0;
    },
    hit(key) {
      const h = current(key);
      if (h) h.count++;
      else hits.set(key, { count: 1, resetAt: Date.now() + windowMs });
    },
    reset: (key) => hits.delete(key),
    prune() {
      for (const [k, h] of hits) if (h.resetAt <= Date.now()) hits.delete(k);
    },
  };
  limiters.push(limiter);
  return limiter;
}

/** Throws 429 with a Retry-After header when any [limiter, key] pair is over its limit. */
export function assertUnderLimit(res, pairs, what) {
  const wait = Math.max(...pairs.map(([limiter, key]) => limiter.retryAfter(key)));
  if (!wait) return;
  res.setHeader('retry-after', String(wait));
  const minutes = Math.ceil(wait / 60);
  throw new HttpError(429, `Too many ${what}. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
}

/** Client address for limits. One IPv6 customer controls a whole /64, so those count as one client. */
export function clientKey(req) {
  const ip = String(req.ip || 'unknown').replace(/^::ffff:(?=\d+\.)/i, '');
  if (net.isIP(ip) !== 6) return ip;
  const [head, tail] = ip.split('%')[0].split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':');
}

setInterval(() => limiters.forEach((l) => l.prune()), 10 * 60 * 1000).unref();
