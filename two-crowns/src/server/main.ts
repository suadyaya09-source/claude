// HTTP + WebSocket entry point. Serves the built client, the small REST API for
// creating and joining private campaigns, and the authoritative real-time channel.

import { selfCheck, selfCheckResult } from './selfcheck';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { openStore } from './store';
import { RoomManager } from './rooms';
import { settingsSchema } from './protocol';
import { AiService } from './ai/engine';
import { MODELS } from './ai/budget';
import { timingSafeEqual, createHash } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 8787);
const aiSettingsSchema = z.object({
  code: z.string().min(1).max(200),
  limitUsd: z.number().finite().min(0).max(1000).optional(),
  model: z.string().refine((m) => m in MODELS, 'model not on the price list').optional(),
  enabled: z.boolean().optional(),
});
// Changes every time the process starts; lets monitoring tell a restart happened.
const BOOT_ID = Math.random().toString(36).slice(2, 10);
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? './dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  // browsers only honour this over HTTPS (production); ignored on local http
  'Strict-Transport-Security': 'max-age=15552000',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' ws: wss:; script-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

// per-IP throttle for the REST endpoints
const hits = new Map<string, number[]>();
function throttled(ip: string, limit = 30, windowMs = 60_000) {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > limit;
}

function json(res: ServerResponse, code: number, body: unknown) {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end(s);
}

async function readBody(req: IncomingMessage, max = 16_000): Promise<any> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > max) throw new Error('too large');
    chunks.push(c as Buffer);
  }
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}

const createSchema = z.object({ seat: z.enum(['saud', 'lina']), settings: settingsSchema.partial().optional() });
const joinSchema = z.object({ invite: z.string().min(4).max(20) });

async function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  let p = decodeURIComponent(url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = normalize(join(STATIC_DIR, p));
  if (!file.startsWith(STATIC_DIR)) {
    res.writeHead(403).end();
    return;
  }
  let target = file;
  try {
    const st = await stat(target);
    if (!st.isFile()) throw new Error('dir');
  } catch {
    target = join(STATIC_DIR, 'index.html'); // SPA fallback (join links, deep links)
  }
  try {
    let body = await readFile(target);
    const ext = extname(target);
    const headers: Record<string, string> = { 'Content-Type': MIME[ext] ?? 'application/octet-stream', ...SECURITY_HEADERS };
    headers['Cache-Control'] = target.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    if (/text|javascript|json|svg|manifest/.test(headers['Content-Type']) && /gzip/.test(String(req.headers['accept-encoding'] ?? ''))) {
      body = gzipSync(body);
      headers['Content-Encoding'] = 'gzip';
    }
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    res.writeHead(404, SECURITY_HEADERS).end('not found');
  }
}

export async function startServer(port = PORT) {
  const store = openStore();
  await store.init();
  const ai = new AiService(store);
  await ai.init();
  const mgr = new RoomManager(store, ai);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
    try {
      if (url.pathname === '/api/health') {
        const c = selfCheckResult;
        return json(res, 200, { ok: true, store: store.kind, ai: ai.available(), boot: BOOT_ID, up: Math.round(process.uptime()), version: '2.0', campaigns: { checked: c.checked, ok: c.ok, failed: c.failed, upgraded: c.upgraded, running: c.running } });
      }
      if (url.pathname === '/api/ai/status' && req.method === 'GET') {
        if (throttled(`ai-status:${ip}`, 30)) return json(res, 429, { error: 'طلبات كثيرة؛ حاول بعد قليل' });
        await ai.budget.checkConnection(url.searchParams.get('check') === '1');
        return json(res, 200, await ai.budget.status());
      }
      if (url.pathname === '/api/ai/settings' && req.method === 'POST') {
        // changing the budget or model needs the admin code set on the server (AI_ADMIN_CODE)
        if (throttled(`ai-settings:${ip}`, 10)) return json(res, 429, { error: 'طلبات كثيرة؛ حاول بعد قليل' });
        const body = aiSettingsSchema.safeParse(await readBody(req));
        if (!body.success) return json(res, 400, { error: 'طلب غير صالح' });
        const admin = process.env.AI_ADMIN_CODE;
        if (!admin) return json(res, 403, { error: 'تعديل الإعدادات غير مفعّل: أضف AI_ADMIN_CODE في متغيرات الخادم' });
        const h = (x: string) => createHash('sha256').update(x).digest();
        if (!timingSafeEqual(h(body.data.code), h(admin))) return json(res, 403, { error: 'رمز الإدارة غير صحيح' });
        await ai.budget.updateSettings({ limitUsd: body.data.limitUsd, model: body.data.model, enabled: body.data.enabled });
        return json(res, 200, await ai.budget.status());
      }
      if (url.pathname === '/api/rooms' && req.method === 'POST') {
        if (throttled(ip, 10)) return json(res, 429, { error: 'طلبات كثيرة؛ حاول بعد قليل' });
        const body = createSchema.safeParse(await readBody(req));
        if (!body.success) return json(res, 400, { error: 'طلب غير صالح' });
        return json(res, 200, await mgr.createRoom(body.data.seat, body.data.settings ?? {}));
      }
      const jm = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{6})\/join$/);
      if (jm && req.method === 'POST') {
        if (throttled(ip, 20)) return json(res, 429, { error: 'طلبات كثيرة؛ حاول بعد قليل' });
        const body = joinSchema.safeParse(await readBody(req));
        if (!body.success) return json(res, 400, { error: 'طلب غير صالح' });
        const r = await mgr.join(jm[1], body.data.invite);
        return json(res, 'error' in r ? 400 : 200, r);
      }
      if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method' });
      return serveStatic(req, res);
    } catch (e) {
      if ((e as Error).message === 'too large') return json(res, 413, { error: 'الطلب أكبر من المسموح' });
      if (e instanceof SyntaxError) return json(res, 400, { error: 'طلب غير صالح' });
      console.error(e);
      return json(res, 500, { error: 'خطأ في الخادم' });
    }
  });
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: { threshold: 1024 }, maxPayload: 64 * 1024 });
  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/ws') return socket.destroy();
    const code = url.searchParams.get('code') ?? '';
    const token = url.searchParams.get('token') ?? '';
    if (!/^[A-Za-z0-9]{6}$/.test(code) || !/^tc_[A-Za-z0-9_-]{20,80}$/.test(token)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return socket.destroy();
    }
    const auth = await mgr.authenticate(code, token).catch(() => null);
    if (!auth) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => mgr.attach(auth.room, auth.seat, ws));
  });
  // keep connections alive through proxies
  const beat = setInterval(() => {
    for (const ws of wss.clients) if (ws.readyState === 1) ws.ping();
  }, 25_000);
  await new Promise<void>((r) => server.listen(port, r));
  // after an upgrade: read every recent campaign and upgrade it in memory (writes nothing)
  setTimeout(() => void selfCheck(store).catch((e) => console.warn('[selfcheck] skipped:', (e as Error).message)), 3000).unref?.();
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const aiLine = ai.available() ? `on, ${ai.budget.settings.model}, limit ${ai.budget.settings.limitUsd} USD/month` : ai.budget.envModelRejected ? 'off (OPENAI_MODEL not on the price list)' : 'off';
  console.log(`Two Crowns server on :${actualPort} (store: ${store.kind}, AI: ${aiLine})`);
  const close = async () => {
    clearInterval(beat);
    await mgr.shutdown();
    for (const ws of wss.clients) ws.terminate();
    await new Promise<void>((r) => server.close(() => r()));
    await store.close();
  };
  return { server, mgr, store, port: actualPort, close };
}

const isMain = process.argv[1] && /main\.(t|j)s$/.test(process.argv[1]);
if (isMain) {
  // A stray rejected promise (for example a database blip during a background
  // save) must be logged, not take the whole game server down.
  process.on('unhandledRejection', (e) => console.error('unhandled rejection:', e));
  startServer().then(({ close }) => {
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      console.log('shutting down: saving campaigns…');
      try {
        await close();
      } catch (e) {
        console.error('error while saving on shutdown:', e);
      }
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  }).catch((e) => {
    // e.g. the database stayed unreachable for the whole start-up window: exit so
    // the host restarts the service instead of leaving it half-started
    console.error('server failed to start:', e);
    process.exit(1);
  });
}
