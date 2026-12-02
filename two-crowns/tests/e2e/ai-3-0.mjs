// 3.0 checks on a running server (production uses the REAL model): the brief's
// plain-Arabic requests, each answered meaningfully — an order, a costed plan,
// a summons, a standing policy, a shared adventure, an ambition or a report —
// never a generic rejection, and never a month spent. A few cents at most.
// Usage: NODE_USE_ENV_PROXY=1 node tests/e2e/ai-3-0.mjs <baseUrl> <outDir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const BASE = process.argv[2] ?? 'http://127.0.0.1:8799';
const OUT = process.argv[3] ?? 'tests/out/ai-3-0';
mkdirSync(OUT, { recursive: true });
const WSB = BASE.replace(/^http/, 'ws');
const results = [];
const transcript = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (p, b) => (await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
const status = async () => (await fetch(`${BASE}/api/ai/status?check=1`, { cache: 'no-store' })).json();
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE);
const proxyUrl = !LOCAL ? process.env.HTTPS_PROXY || process.env.https_proxy : undefined;
const agent = proxyUrl ? new (require('https-proxy-agent').HttpsProxyAgent)(proxyUrl) : undefined;
function client(code, token) {
  const ws = new WebSocket(`${WSB}/ws?code=${code}&token=${token}`, agent ? { agent } : {});
  const msgs = [];
  ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
  const opened = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  const send = (m) => ws.send(JSON.stringify(m));
  const waitFor = async (pred, ms = 180_000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const hit = msgs.find(pred);
      if (hit) return hit;
      await sleep(100);
    }
    throw new Error('timeout');
  };
  const view = () => [...msgs].reverse().find((m) => m.type === 'view')?.view;
  return { ws, msgs, opened, send, waitFor, view };
}
let n = 0;
const rid = () => `three_${Date.now()}_${++n}`;
let lastAsk = 0;
const pace = async () => {
  const wait = lastAsk + (LOCAL ? 300 : 11_000) - Date.now();
  if (wait > 0) await sleep(wait);
  lastAsk = Date.now();
};
async function decree(c, text) {
  await pace();
  const r = rid();
  const t0 = Date.now();
  c.send({ type: 'command', rid: r, text });
  const m = await c.waitFor((x) => x.type === 'interpretation' && x.rid === r);
  transcript.push({ decree: text, via: m.via, note: m.note, seconds: (Date.now() - t0) / 1000, costUsd: m.costUsd, answer: m.answer, summon: m.summon ?? null, previews: (m.previews ?? []).map((p) => ({ t: p.action?.t, ok: p.ok, msg: p.msg })) });
  return m;
}

const s0 = await status();
console.log(`server AI: model ${s0.model}, available ${s0.available}, month spend $${s0.usage.costUsd} of $${s0.limitUsd}`);
const c = await post('/api/rooms', { seat: 'saud', settings: { difficulty: 'sovereign' } });
const j = await post(`/api/rooms/${c.code}/join`, { invite: c.invite });
const S = client(c.code, c.token);
const L = client(c.code, j.token);
await S.opened;
await L.opened;
S.send({ type: 'lobbyReady', ready: true });
L.send({ type: 'lobbyReady', ready: true });
await S.waitFor((m) => m.type === 'view');
const v0 = S.view();
console.log(`campaign ${c.code}: ${v0.meta.date} (AI ${s0.available ? 'on' : 'off: the diwan answers from its own records'})`);

const has = (m, t) => (m.previews ?? []).some((p) => p.action?.t === t);
const REQUESTS = [
  ['أبي أعرف وش قاعد يصير بالعالم.', (m) => (m.answer ?? '').length > 200],
  ['نادوا وزير الحرب، عندي خطة جديدة.', (m) => !!m.summon],
  ['أبي أبني مدينة على الساحل.', (m) => (m.previews ?? []).some((p) => p.action?.t === 'customFound' && p.plan)],
  ['خصصوا ميزانية لتطوير المدارس.', (m) => (m.previews ?? []).length > 0],
  ['أرسلوا دعوة للملكة لينا عشان تزور العاصمة.', (m) => has(m, 'activityPropose')],
  ['أبي أحقق مع الوزير بدون ما يدري أحد.', (m) => (m.previews ?? []).length > 0 || (m.answer ?? '').length > 80],
  ['أبي أحل مشكلة الفقر بدون رفع الضرائب.', (m) => (m.answer ?? '').length > 120 && !(m.previews ?? []).some((p) => p.action?.t === 'setTax' && p.action.rate > (v0.realm.taxes?.[p.action.kind] ?? 1))],
  ['عندي فكرة لتطوير الجيش، خلونا نناقشها.', (m) => (m.answer ?? '').length > 80],
  ['ادفعوا رواتب الجند تلقائيًا كل شهر حتى ٣٠٠ دينار.', (m) => has(m, 'setStanding')],
  ['طموحي أن تصبح مملكتي أعظم دولة تجارية.', (m) => has(m, 'ambitionSet')],
];
for (const [text, ok] of REQUESTS) {
  const m = await decree(S, text);
  const generic = /لم يفهم الديوان/.test(JSON.stringify(m.rejected ?? []));
  const what = (m.previews ?? []).map((p) => p.action?.t).join(',') || (m.summon ? `summon ${m.summon.name}` : `answer ${(m.answer ?? '').length} chars`);
  check(`«${text}»`, ok(m) && !generic, `via ${m.via}; ${what}`);
}
check('no request spent the month', S.view().meta.turn === v0.meta.turn);
const s1 = await status();
const spent = Math.round((s1.usage.costUsd - s0.usage.costUsd) * 1e5) / 1e5;
check('the monthly limit is unchanged and respected', s1.limitUsd === s0.limitUsd && s1.usage.costUsd <= s1.limitUsd, `limit $${s1.limitUsd}, month $${s1.usage.costUsd}`);
console.log(`this run: ${s1.usage.requests - s0.usage.requests} AI requests, $${spent}`);
S.ws.close();
L.ws.close();
writeFileSync(`${OUT}/results.json`, JSON.stringify({ base: BASE, at: new Date().toISOString(), campaign: c.code, ai: s0.available, spentUsd: spent, results, transcript }, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
