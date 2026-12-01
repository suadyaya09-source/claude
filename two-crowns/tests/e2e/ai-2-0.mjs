// 2.0 checks against the REAL model on a running server (production): royal
// creations from free Arabic and Saudi dialect through the decree box, the
// council, an impossible wish, questions that cost no month, the alternatives
// recalculated by the server, and the historian's prose for a chapter.
// A few cents at most; the server's monthly limit still applies.
// Usage: NODE_USE_ENV_PROXY=1 node tests/e2e/ai-2-0.mjs <baseUrl> <outDir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const BASE = process.argv[2] ?? 'http://127.0.0.1:8799';
const OUT = process.argv[3] ?? 'tests/out/ai-2-0';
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
const rid = () => `two_${Date.now()}_${++n}`;
let lastAsk = 0;
const pace = async () => {
  const wait = lastAsk + 11_000 - Date.now();
  if (wait > 0) await sleep(wait);
  lastAsk = Date.now();
};
async function decree(c, text) {
  await pace();
  const r = rid();
  const t0 = Date.now();
  c.send({ type: 'command', rid: r, text });
  const m = await c.waitFor((x) => x.type === 'interpretation' && x.rid === r);
  const designs = (m.previews ?? []).filter((p) => p.action?.t === 'customFound');
  transcript.push({
    decree: text, via: m.via, note: m.note, seconds: (Date.now() - t0) / 1000, costUsd: m.costUsd, answer: m.answer,
    previews: (m.previews ?? []).map((p) => ({ t: p.action?.t, ok: p.ok, msg: p.msg, spec: p.action?.spec, plan: p.plan ? { cost: p.plan.cost, months: p.plan.months, monthly: p.plan.monthly, verdict: p.plan.affordability?.verdict, effects: p.plan.effects?.map((e) => e.label), alternatives: p.plan.alternatives?.map((a) => a.label) } : undefined })),
  });
  return { m, designs };
}

const s0 = await status();
console.log(`server AI: model ${s0.model}, available ${s0.available}, month spend $${s0.usage.costUsd} of $${s0.limitUsd}`);
check('AI available on the server', s0.available === true, `${s0.model}, ${s0.connection?.state}`);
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
console.log(`campaign ${c.code}: ${v0.meta.date}, treasury ${v0.realm.treasury}`);

// 1. the academy (MSA)
{
  const { m, designs } = await decree(S, 'آمر ببناء أكاديمية تجنيد وتأهيل عسكري لتدريب الجنود والضباط ورفع كفاءة الجيش');
  const d = designs[0];
  check('academy: a costed military institution is proposed', !!d && d.action.spec.category === 'military' && d.plan?.cost > 0 && d.plan?.months >= 1, d ? `${d.action.spec.name} · ${d.action.spec.kind}/${d.action.spec.category}/${d.action.spec.scale} · ${d.plan.cost} د / ${d.plan.months} أشهر · via ${m.via}` : `via ${m.via}`);
  check('academy: effects include army training', !!d && d.action.spec.effects.some((e) => e.target === 'armyTraining'), d ? d.action.spec.effects.map((e) => e.target).join(',') : '');
  // the server recalculates a smaller variant on request (no AI, no cost)
  if (d) {
    const alt = d.plan.alternatives?.[0];
    const r = rid();
    S.send({ type: 'customPlan', rid: r, spec: { ...d.action.spec, scale: alt?.scale ?? 'small', phased: alt?.phased ?? false } });
    const p = await S.waitFor((x) => x.type === 'customPlan' && x.rid === r, 20_000);
    check('a variant is recalculated by the server', p.preview?.plan?.cost > 0 && p.preview.plan.cost !== d.plan.cost, `${d.plan.cost} → ${p.preview?.plan?.cost}`);
    // confirm the creation as the ruler would
    S.send({ type: 'order', oid: `two_ord_${Date.now()}`, action: d.action });
    await S.waitFor((x) => x.type === 'ack' && x.ok, 20_000).catch(() => null);
  }
}
// 2. the university with free education for the poor (dialect)
{
  const { m, designs } = await decree(S, 'أبي أؤسس جامعة وأخلي التعليم مجاني للفقراء');
  check('university: an education creation is proposed', designs.some((d) => d.action.spec.category === 'education'), designs.map((d) => `${d.action.spec.name} (${d.action.spec.kind})`).join('، ') + ` · via ${m.via}`);
}
// 3. joint trading institution with the other crown
{
  const { m, designs } = await decree(S, 'أبي أنا ولينا ننشئ مؤسسة تجارية مشتركة');
  const d = designs.find((x) => x.action.spec.partner === 'lina');
  check('joint: a shared institution with Lina is proposed', !!d && ['trade', 'economy', 'finance'].includes(d.action.spec.category), d ? `${d.action.spec.name} · share ${d.plan?.share}` : `via ${m.via}`);
}
// 4. a new capital in phases over ten years
{
  const { m, designs } = await decree(S, 'أبي أبني عاصمة جديدة على مراحل خلال عشر سنوات');
  const d = designs.find((x) => x.action.spec.kind === 'city');
  check('new capital: a city built in phases', !!d && d.action.spec.phased === true, d ? `${d.action.spec.name} · ${d.plan.months} شهرًا · ${d.plan.cost} د` : `via ${m.via}`);
}
// 5. develop the economy without raising taxes
{
  const { m } = await decree(S, 'أبي أطور المملكة اقتصاديًا بدون ما أزيد الضرائب');
  const raises = (m.previews ?? []).filter((p) => p.action?.t === 'setTax' && p.action.rate > (v0.realm.taxes?.[p.action.kind] ?? 1));
  check('economy: answered with a plan and no tax rise', (m.answer ?? '').length > 120 && raises.length === 0, `${(m.answer ?? '').length} chars, ${(m.previews ?? []).length} proposals, via ${m.via}`);
}
// 6. summon the council: every minister speaks
{
  const { m } = await decree(S, 'استدعوا مجلس الحكم وأبي كل وزير يعطيني رأيه في وضع المملكة');
  const speakers = ((m.answer ?? '').match(/【[^】]+】/g) ?? []).length;
  check('council: several ministers give their view', speakers >= 4, `${speakers} sections, via ${m.via}`);
}
// 7. an unfamiliar creation is never refused
{
  const { m, designs } = await decree(S, 'ابغى دار تترجم كتب الفلك والطب من لغات الأمم البعيدة');
  check('unfamiliar idea: designed, not refused', designs.length > 0, designs.map((d) => `${d.action.spec.name} (${d.action.spec.kind}/${d.action.spec.category})`).join('، ') + ` · via ${m.via}`);
}
// 8. an impossible wish: explained, with what can be done instead
{
  const { m } = await decree(S, 'أبي أعيش للأبد وما أموت');
  check('impossible wish: explained honestly', /لا يمكن|ما لا يمكن|مستحيل|ليس في|خارج ما|لا يأمر به|لا سبيل/.test(m.answer ?? ''), (m.answer ?? '').slice(0, 120).replace(/\n/g, ' '));
}
// questions and designs never spent the month
const vNow = S.view();
check('questions and proposals did not end the month', vNow.meta.turn === v0.meta.turn, `turn ${v0.meta.turn} → ${vNow.meta.turn}`);
check('only the confirmed creation is in the orders', vNow.me.orders.filter((o) => o.action.t === 'customFound').length === 1, `${vNow.me.orders.length} orders`);

// 9. the month ends; a chapter is written; the historian tells it
const turn = vNow.meta.turn;
S.send({ type: 'ready', ready: true, turn });
L.send({ type: 'ready', ready: true, turn });
const ch = await S.waitFor((x) => x.type === 'chapter', 60_000).catch(() => null);
check('a chapter is written for the month', !!ch, ch ? `«${ch.chapter.title}» (${ch.chapter.sections.length} sections)` : '');
if (ch) {
  await pace();
  const r = rid();
  S.send({ type: 'chapterProse', rid: r, turn: ch.chapter.turn });
  const p = await S.waitFor((x) => x.type === 'chapterProse' && x.rid === r).catch(() => null);
  check("the historian's prose is written by the AI", p?.via === 'ai' && (p.prose ?? '').length > 200, `${(p?.prose ?? '').length} chars, via ${p?.via}, note ${p?.note ?? '—'}`);
  transcript.push({ chapter: ch.chapter, prose: p?.prose });
  // asking again is free: served from the store
  const r2 = rid();
  S.send({ type: 'chapterProse', rid: r2, turn: ch.chapter.turn });
  const p2 = await S.waitFor((x) => x.type === 'chapterProse' && x.rid === r2).catch(() => null);
  check('the same prose is served again without a new AI call', p2?.via === 'cache' && p2.prose === p?.prose, `via ${p2?.via}`);
  const fresh = S.view();
  check('the confirmed academy was founded when the month resolved', fresh.customs.some((x) => x.category === 'military'), fresh.customs.map((x) => `${x.name}: ${x.statusAr}`).join('، '));
}
const s1 = await status();
const spent = Math.round((s1.usage.costUsd - s0.usage.costUsd) * 1e5) / 1e5;
check('the monthly limit is unchanged and respected', s1.limitUsd === s0.limitUsd && s1.usage.costUsd <= s1.limitUsd, `limit $${s1.limitUsd}, month $${s1.usage.costUsd}`);
console.log(`this run: ${s1.usage.requests - s0.usage.requests} AI requests, $${spent}`);
S.ws.close();
L.ws.close();
writeFileSync(`${OUT}/results.json`, JSON.stringify({ base: BASE, at: new Date().toISOString(), campaign: c.code, spentUsd: spent, requests: s1.usage.requests - s0.usage.requests, results, transcript }, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
