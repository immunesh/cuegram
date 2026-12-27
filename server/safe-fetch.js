import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { Readable, pipeline } from 'node:stream';
import { config } from './config.js';
import { HttpError } from './auth.js';

/**
 * fetch() for URLs supplied by customers (remote audio, callbacks, BYO LLM and
 * function endpoints). It only connects to public internet addresses, so a
 * customer cannot use the server to reach internal services.
 *
 * The check runs inside the connection's own DNS lookup, so the address that is
 * checked is the address that is used, and it is repeated for every redirect.
 */

const MAX_REDIRECTS = 5;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
// Set by the HTTP client itself; customer-supplied values could desync or spoof the request.
const RESERVED_HEADERS = ['host', 'connection', 'content-length', 'transfer-encoding', 'upgrade', 'expect', 'te', 'trailer', 'keep-alive', 'proxy-connection'];

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(address, prefix, 'ipv4');
// Ranges inside 2000::/3 that are not ordinary public hosts (Teredo and 6to4 can embed private IPv4 addresses).
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(address, prefix, 'ipv6');
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  // Everything outside 2000::/3 is loopback, link-local, private, multicast or an IPv4-mapped form.
  if (family === 6) return globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  return false;
}

const notAllowed = () => new HttpError(400, 'This URL points to a private or internal address. Use a public http(s) URL.', 'URL_NOT_ALLOWED');

/** Checks that need no DNS lookup: syntax, protocol, port and literal IP addresses. */
export function parsePublicUrl(url) {
  let u;
  try { u = new URL(url); } catch { throw new HttpError(400, 'The URL is not valid.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new HttpError(400, 'Only http(s) URLs are supported.');
  if (config.allowPrivateUrls) return u;
  // Ports below 1024 other than the web ports belong to services such as SSH and SMTP.
  if (u.port && Number(u.port) < 1024 && !['80', '443'].includes(u.port)) throw new HttpError(400, `Port ${u.port} is not allowed in URLs.`, 'URL_NOT_ALLOWED');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isPublicAddress(host)) throw notAllowed();
  return u;
}

/** dns.lookup that fails when a name resolves to any non-public address. */
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) return callback(notAllowed());
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

/** Full check including DNS, for rejecting a bad URL before it is needed (callbacks). */
export async function assertPublicUrl(url) {
  const u = parsePublicUrl(url);
  if (config.allowPrivateUrls || net.isIP(u.hostname.replace(/^\[|\]$/g, ''))) return;
  await new Promise((resolve, reject) => {
    publicLookup(u.hostname, { all: true }, (err) => {
      if (!err) resolve();
      else reject(err instanceof HttpError ? err : new HttpError(400, `Could not resolve the host "${u.hostname}".`));
    });
  });
}

function send(u, { method, headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method, headers, signal, agent: false, ...(config.allowPrivateUrls ? {} : { lookup: publicLookup }),
    });
    req.on('response', resolve);
    req.on('error', reject);
    req.end(body);
  });
}

/**
 * Returns a standard Response. `timeoutMs` covers the whole exchange, including
 * reading the body; `maxBytes` caps the body after decompression.
 */
export async function safeFetch(url, { method = 'GET', headers = {}, body, signal, timeoutMs = 30000, maxBytes = Infinity } = {}) {
  let u = parsePublicUrl(url);
  let verb = String(method).toUpperCase();
  if (!METHODS.includes(verb)) throw new HttpError(400, `HTTP method must be one of ${METHODS.join(', ')}.`);
  let payload = body === undefined ? undefined : Buffer.from(body);
  let h = { 'user-agent': 'Cuegram/1.0', accept: '*/*' };
  for (const [k, v] of Object.entries(headers || {})) if (!RESERVED_HEADERS.includes(k.toLowerCase())) h[k.toLowerCase()] = String(v);
  h['accept-encoding'] = 'identity';
  const deadline = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);

  for (let hop = 0; ; hop++) {
    let res;
    try {
      res = await send(u, { method: verb, headers: h, body: payload, signal: deadline });
    } catch (e) {
      throw deadline.aborted ? deadline.reason : e;
    }
    const { statusCode: status } = res;
    if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
      res.destroy();
      if (hop >= MAX_REDIRECTS) throw new HttpError(400, 'The URL redirected too many times.');
      let target;
      try { target = new URL(res.headers.location, u).href; } catch { throw new HttpError(400, 'The URL redirected to an invalid address.'); }
      const next = parsePublicUrl(target);
      // Customer headers may hold credentials for the first host only.
      if (next.origin !== u.origin) h = Object.fromEntries(Object.entries(h).filter(([k]) => ['user-agent', 'accept', 'accept-encoding', 'content-type'].includes(k)));
      if (status === 303 || (status < 303 && verb === 'POST')) {
        verb = 'GET';
        payload = undefined;
        delete h['content-type'];
      }
      u = next;
      continue;
    }
    return toResponse(res, maxBytes, deadline);
  }
}

function toResponse(res, maxBytes, deadline) {
  const tooLarge = () => new HttpError(413, 'The remote response is too large.');
  if (Number(res.headers['content-length'] || 0) > maxBytes) {
    res.destroy();
    throw tooLarge();
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(res.headers)) for (const x of [].concat(v)) headers.append(k, x);

  const decoder = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[res.headers['content-encoding']];
  async function* limited(source) {
    let total = 0;
    try {
      for await (const chunk of source) {
        total += chunk.length;
        if (total > maxBytes) throw tooLarge();
        yield chunk;
      }
    } catch (e) {
      // Report a timeout or cancellation as such, not as a dropped connection.
      throw deadline.aborted && !(e instanceof HttpError) ? deadline.reason : e;
    }
  }
  if ([204, 205, 304].includes(res.statusCode)) {
    res.resume();
    return new Response(null, { status: res.statusCode, headers });
  }
  const source = decoder ? pipeline(res, decoder(), () => {}) : res; // errors surface to whoever reads the body
  return new Response(Readable.toWeb(Readable.from(limited(source), { objectMode: false })), { status: res.statusCode, headers });
}
