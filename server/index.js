import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer } from 'ws';
import { config, ROOT } from './config.js';
import { api } from './routes/console.js';
import { v1 } from './routes/v1.js';
import { HttpError, resolveApiKey, keyFromRequest, assertBalance, acquireSlot } from './auth.js';
import { handleListenStream } from './ws/listen.js';
import { handleSpeakStream } from './ws/speak.js';
import { handleAgent } from './ws/agent.js';
import { loadStt } from './engines/stt.js';
import { loadTts } from './engines/tts.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

app.use((req, res, next) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  next();
});

// The public API is callable from any origin (keys, not cookies, authenticate it).
app.use('/v1', (req, res, next) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'authorization, content-type');
  res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('access-control-expose-headers', 'x-request-id, x-cg-model-name, x-cg-char-count, x-cg-sample-rate');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use('/api', api);
app.use('/v1', v1);
app.get('/healthz', (_req, res) => res.json({ ok: true }));

app.use(['/api', '/v1'], (_req, _res, next) => next(new HttpError(404, 'Endpoint not found.')));

// Error format mirrors the public API: { err_code, err_msg, request_id }.
app.use((err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('[error]', req.method, req.originalUrl, err);
  if (res.headersSent) return res.end();
  const message = status >= 500 && !(err instanceof HttpError) ? 'Something went wrong while processing the request.' : err.message;
  res.status(status).json({ err_code: err.code || (status === 413 ? 'PAYLOAD_TOO_LARGE' : 'SERVER_ERROR'), err_msg: message, request_id: err.requestId || res.getHeader('x-request-id') || null });
});

// Production: serve the built web app with SPA fallback.
const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/(api|v1)\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const server = http.createServer(app);

// ---------------------------------------------------------------- WebSockets
const WS_ROUTES = {
  '/v1/listen': { endpoint: 'listen-stream', handler: handleListenStream },
  '/v1/speak': { endpoint: 'speak', handler: handleSpeakStream },
  '/v1/agent/converse': { endpoint: 'agent', handler: handleAgent },
};

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 16 * 1024 * 1024,
  // Browsers authenticate with Sec-WebSocket-Protocol: token, <key>; echo "token" back.
  handleProtocols: (protocols) => (protocols.has('token') ? 'token' : protocols.has('bearer') ? 'bearer' : false),
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  const route = WS_ROUTES[url.pathname];
  const reject = (code, message) => {
    socket.write(`HTTP/1.1 ${code} ${http.STATUS_CODES[code]}\r\ncontent-type: application/json\r\nconnection: close\r\n\r\n${JSON.stringify({ err_msg: message })}`);
    socket.destroy();
  };
  if (!route) return reject(404, 'Unknown WebSocket endpoint.');
  // Query-string tokens are accepted for non-browser clients that cannot set headers.
  const key = resolveApiKey(keyFromRequest(req) || url.searchParams.get('token'));
  if (!key) return reject(401, 'Invalid credentials.');
  let release;
  try {
    assertBalance(key.project_id);
    release = acquireSlot(key.project_id, key.plan, route.endpoint);
  } catch (e) {
    return reject(e.status || 500, e.message);
  }
  const query = Object.fromEntries([...url.searchParams.keys()].map((k) => {
    const vals = url.searchParams.getAll(k);
    return [k, vals.length > 1 ? vals : vals[0]];
  }));
  wss.handleUpgrade(req, socket, head, (ws) => {
    try {
      route.handler(ws, req, key, query, release);
    } catch (e) {
      console.error('[ws]', e);
      release();
      ws.close(1011, 'internal error');
    }
  });
});

server.listen(config.port, config.host, () => {
  console.log(`Cuegram server listening on http://${config.host}:${config.port}`);
  // Warm the default models in the background so the first request is fast.
  if (process.env.WARMUP !== '0') {
    loadStt('cue-base').catch((e) => console.warn('[warmup] STT:', e.message));
    loadTts().catch((e) => console.warn('[warmup] TTS:', e.message));
  }
});
