// Saud's private studio: a local-only server for the dashboard.
//   node tools/studio.mjs [--port=8090]   ->  http://127.0.0.1:8090/
// It listens on 127.0.0.1 only and is never deployed: the GitHub Pages
// workflow publishes dist/ alone.
//
// What it can do (all through /api, used by dashboard/index.html):
//   view    every destination with its URL, frame, QR thumbnail, QA and decode results
//   edit    any message, prayer or poem (content/ar/*.json) and any flagship's text
//           (content/flagship/NN.json); every save runs the content registry
//           (duplicates, near-duplicates, placeholders) and rebuilds the sites that use it
//   replace a generated experience: world, palette, type, layout, reveal, intro,
//           signature, or a new message of its own (content/overrides.json)
//   QR      re-render and decode selected film frames; re-encode + validate the film
//   deploy  run the live check of all 600 URLs; see the last result
//   export  download a .tar.gz of the sites, manifest, film media and content
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const port = Number((args.find((a) => a.startsWith('--port=')) || '--port=8090').split('=')[1]);
const rel = (p) => path.join(ROOT, p);
const rd = (p, dflt) => (fs.existsSync(rel(p)) ? JSON.parse(fs.readFileSync(rel(p), 'utf8')) : dflt);
const wr = (p, v) => fs.writeFileSync(rel(p), JSON.stringify(v, null, 1) + '\n');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.md': 'text/plain; charset=utf-8' };

function run(cmd, argv, { timeout = 600000 } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { cwd: ROOT });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => p.kill('SIGTERM'), timeout);
    p.on('close', (code) => { clearTimeout(timer); resolve({ code, out: out.slice(-20000) }); });
  });
}
// long work runs as a job the page can poll
const jobs = new Map();
let jobSeq = 0;
function job(name, steps) {
  const id = String(++jobSeq);
  const j = { id, name, status: 'running', started: Date.now(), log: '' };
  jobs.set(id, j);
  (async () => {
    for (const [cmd, argv, timeout] of steps) {
      j.log += `$ ${cmd} ${argv.join(' ')}\n`;
      const r = await run(cmd, argv, { timeout: timeout || 3600000 });
      j.log += r.out.slice(-6000) + '\n';
      if (r.code !== 0) { j.status = 'failed'; j.ended = Date.now(); return; }
    }
    j.status = 'done'; j.ended = Date.now();
  })();
  return j;
}

function registry() { return run('python3', ['tools/content_registry.py']); }
async function rebuild(slugs) {
  const m = await run('node', ['build/manifest.mjs']);
  if (m.code !== 0) return m;
  return run('node', ['build/build-sites.mjs', '--only', slugs.join(',')]);
}
const manifest = () => rd('manifest/destinations.json', { destinations: [] });
function usersOf(pieceId) { return manifest().destinations.filter((d) => d.piece === pieceId).map((d) => d.slug); }
function poolNames() { return rd('sites/worlds/recipe.json').categories.map((c) => c.id); }

function state() {
  const man = manifest();
  const recipe = rd('sites/worlds/recipe.json');
  const qa = rd('out/qa/qa_all.json', { results: [] });
  const frames = rd('out/validation/frames.json', []);
  const report = rd('out/validation/report.json', null);
  const live = rd('out/validation/live.json', null);
  const stale = rd('out/validation/stale.json', null);
  const pools = Object.fromEntries(poolNames().map((p) => [p, rd(`content/ar/${p}.json`, [])]));
  const text = new Map(Object.values(pools).flat().map((e) => [e.id, e.text]));
  const qaBy = new Map(qa.results.map((r) => [r.slug, r]));
  const frBy = new Map(frames.map((r) => [r.frame, r]));
  const liveBy = new Map(((live && live.results) || []).map((r) => [r.index, r]));
  let commit = '';
  try { commit = execFileSync('git', ['log', '-1', '--format=%h %s (%cr)'], { cwd: ROOT }).toString().trim(); } catch { /* not a checkout */ }
  return {
    baseUrl: man.baseUrl, generated: new Date().toISOString(), commit,
    destinations: man.destinations.map((d) => {
      const fr = frBy.get(d.frame), q = qaBy.get(d.slug), l = liveBy.get(d.index);
      return { ...d, message: d.piece ? text.get(d.piece) : null,
        built: fs.existsSync(rel(`dist/${d.slug}/index.html`)),
        decode: fr ? { zxing: !!fr.png?.zxing, zbar: !!fr.png?.zbar, full: !!fr.png_full_res_zxing, payload: !!fr.payload_ok } : null,
        qa: q ? { ok: q.ok, problems: q.problems } : null,
        live: l ? { ok: l.ok, status: l.status } : null };
    }),
    options: { worlds: recipe.worlds, palettes: recipe.palettes.map((p) => p.id), types: recipe.type.map((t) => t.id), layouts: recipe.layouts,
      reveals: recipe.reveals, intros: recipe.intros, signatures: recipe.signatures, categories: recipe.categories.map((c) => ({ id: c.id, label: c.label })) },
    overrides: rd('content/overrides.json', {}),
    film: report && { generated: report.generated, frames: report.frames, png: report.png, video: report.video, flash: report.flash_safety, payloads: report.payloads, decoders: report.decoders },
    stale, qaGenerated: qa.generated || null, live: live && { checked: live.checked, ok: live.ok, at: fs.existsSync(rel('out/validation/live.json')) ? fs.statSync(rel('out/validation/live.json')).mtime : null },
    media: fs.existsSync(rel('media')) ? fs.readdirSync(rel('media')).filter((f) => !f.startsWith('.')) : [],
    jobs: [...jobs.values()].slice(-8).map(({ log, ...j }) => j),
  };
}

async function body(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 2e6) throw new Error('too large'); }
  return s ? JSON.parse(s) : {};
}
const send = (res, code, v) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // after 'api'
  const M = req.method;
  if (M === 'GET' && parts[0] === 'state') return send(res, 200, state());
  if (M === 'GET' && parts[0] === 'pools') {
    const usage = new Map(manifest().destinations.filter((d) => d.piece).map((d) => [d.piece, d.slug]));
    return send(res, 200, Object.fromEntries(poolNames().map((p) => [p, rd(`content/ar/${p}.json`, []).map((e) => ({ ...e, used_by: usage.get(e.id) || null }))])));
  }
  // edit one message in a pool:  PUT /api/pools/<pool>/<id> {text}
  if (M === 'PUT' && parts[0] === 'pools' && parts.length === 3) {
    const [, pool, id] = parts;
    if (!poolNames().includes(pool)) return send(res, 404, { error: 'no such pool' });
    const { text } = await body(req);
    if (typeof text !== 'string' || !text.trim()) return send(res, 400, { error: 'empty text' });
    const file = `content/ar/${pool}.json`, before = rd(file);
    const item = before.find((e) => e.id === id);
    if (!item) return send(res, 404, { error: 'no such message' });
    const after = before.map((e) => (e.id === id ? { ...e, text: text.trim() } : e));
    wr(file, after);
    const reg = await registry();
    if (reg.code !== 0) { wr(file, before); await registry(); return send(res, 422, { error: 'the registry refused this text', detail: reg.out }); }
    const slugs = usersOf(id);
    const b = slugs.length ? await rebuild(slugs) : { code: 0, out: 'not used by any site yet' };
    return send(res, b.code ? 500 : 200, { ok: !b.code, rebuilt: slugs, log: b.out.slice(-1500), registry: reg.out.slice(-600) });
  }
  // a flagship's whole text:  GET/PUT /api/flagship/<id>
  if (parts[0] === 'flagship' && /^\d\d$/.test(parts[1] || '')) {
    const file = `content/flagship/${parts[1]}.json`;
    if (!fs.existsSync(rel(file))) return send(res, 404, { error: 'no such flagship' });
    if (M === 'GET') return send(res, 200, rd(file));
    if (M === 'PUT') {
      const before = rd(file);
      const next = await body(req);
      if (!next || typeof next !== 'object' || Array.isArray(next)) return send(res, 400, { error: 'expected a JSON object' });
      const missing = Object.keys(before).filter((k) => !(k in next));
      if (missing.length) return send(res, 400, { error: `keys the page needs are missing: ${missing.join(', ')}` });
      wr(file, next);
      const reg = await registry();
      if (reg.code !== 0) { wr(file, before); await registry(); return send(res, 422, { error: 'the registry refused this text', detail: reg.out }); }
      const d = manifest().destinations.find((x) => x.kind === 'flagship' && x.id === parts[1]);
      const b = await rebuild([d.slug]);
      return send(res, b.code ? 500 : 200, { ok: !b.code, rebuilt: [d.slug], log: b.out.slice(-1500) });
    }
  }
  // replace or tune a generated experience:  PUT /api/site/<slug> {world, palette, ..., text}
  if (M === 'PUT' && parts[0] === 'site' && parts[1]) {
    const slug = parts[1];
    const d = manifest().destinations.find((x) => x.slug === slug);
    if (!d) return send(res, 404, { error: 'no such site' });
    if (d.kind !== 'world') return send(res, 400, { error: 'flagships are edited through their text' });
    const q = await body(req);
    const keys = ['world', 'palette', 'type', 'layout', 'reveal', 'intro', 'signature'];
    const before = rd('content/overrides.json', {});
    const o = { ...(before[slug] || {}) };
    for (const k of keys) if (k in q) { if (q[k] === null || q[k] === '') delete o[k]; else o[k] = String(q[k]); }
    let poolBefore = null, poolFile = null;
    if (typeof q.newText === 'string' && q.newText.trim()) {
      // a new message of its own: added to the site's category, the old one stays spare
      poolFile = `content/ar/${d.category}.json`; poolBefore = rd(poolFile);
      const n = Math.max(0, ...poolBefore.map((e) => Number((/(\d+)$/.exec(e.id) || [0, 0])[1]))) + 1;
      const id = `${d.category}-${String(n).padStart(3, '0')}`;
      wr(poolFile, [...poolBefore, { id, text: q.newText.trim() }]);
      o.piece = id;
    }
    const next = { ...before };
    if (Object.keys(o).length) next[slug] = o; else delete next[slug];
    wr('content/overrides.json', next);
    const reg = await registry();
    if (reg.code !== 0) { wr('content/overrides.json', before); if (poolFile) wr(poolFile, poolBefore); await registry(); return send(res, 422, { error: 'the registry refused this text', detail: reg.out }); }
    const b = await rebuild([slug]);
    if (b.code) { wr('content/overrides.json', before); if (poolFile) wr(poolFile, poolBefore); await rebuild([slug]); return send(res, 500, { error: 'build failed, change undone', log: b.out.slice(-2000) }); }
    return send(res, 200, { ok: true, rebuilt: [slug], override: next[slug] || null });
  }
  // QR frames: re-render + decode now (a few seconds per frame)
  if (M === 'POST' && parts[0] === 'frames') {
    const { frames } = await body(req);
    const list = (frames || []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < 600).slice(0, 40);
    if (!list.length) return send(res, 400, { error: 'no frames' });
    const r = await run('python3', ['tools/frame_tool.py', ...list.map(String)], { timeout: 900000 });
    const rows = r.out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
    return send(res, 200, { ok: r.code === 0, rows, log: r.code ? r.out.slice(-2000) : '' });
  }
  if (M === 'POST' && parts[0] === 'job') {
    const kind = parts[1];
    const { slugs } = await body(req).catch(() => ({}));
    const steps = {
      'build-all': [['node', ['build/manifest.mjs']], ['python3', ['tools/content_registry.py']], ['node', ['build/build-sites.mjs', '--strict']]],
      'film-encode': [['python3', ['-m', 'engine.film.sound']], ['python3', ['-m', 'engine.film.encode']], ['python3', ['-m', 'engine.validate.validate_film']], ['bash', ['-c', 'rm -f out/validation/stale.json']]],
      'film-validate': [['python3', ['-m', 'engine.validate.validate_film']]],
      'live-check': [['node', ['tools/check_live.mjs']]],
      qa: [['node', ['tests/qa_all.mjs', ...(Array.isArray(slugs) ? slugs.filter((s) => /^[a-z0-9-]+$/.test(s)) : [])]]],
    }[kind];
    if (!steps) return send(res, 404, { error: 'unknown job' });
    return send(res, 200, job(kind, steps));
  }
  if (M === 'GET' && parts[0] === 'job' && jobs.has(parts[1])) return send(res, 200, jobs.get(parts[1]));
  if (M === 'GET' && parts[0] === 'export') {
    const name = `infinite-secret-export-${new Date().toISOString().slice(0, 10)}.tar.gz`;
    res.writeHead(200, { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="${name}"` });
    const have = ['dist', 'manifest', 'media', 'content', 'out/validation'].filter((p) => fs.existsSync(rel(p)));
    const t = spawn('tar', ['-czf', '-', ...have], { cwd: ROOT });
    t.stdout.pipe(res);
    return;
  }
  return send(res, 404, { error: 'not found' });
}

const mounts = [['/site/', rel('dist')], ['/thumbs/', rel('out/thumbs')], ['/qa/', rel('out/qa')], ['/media/', rel('media')], ['/', rel('dashboard')]];
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname.startsWith('/api/')) {
      // only pages served by this studio may change things
      if (req.method !== 'GET') {
        const origin = req.headers.origin || '';
        if (origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) return send(res, 403, { error: 'forbidden origin' });
      }
      return await api(req, res, url);
    }
    const p = decodeURIComponent(url.pathname);
    const [prefix, dir] = mounts.find(([m]) => p.startsWith(m));
    let file = path.join(dir, p.slice(prefix.length));
    if (!file.startsWith(dir)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    send(res, 500, { error: String(e.message || e) });
  }
}).listen(port, '127.0.0.1', () => console.log(`studio: http://127.0.0.1:${port}/  (local only, never deployed)`));
