// Capability probe of the REAL model on a running server (production): Arabic
// and Saudi-dialect comprehension, tool calling, structured outputs, negotiation,
// fog of war and memory. Costs a few cents at most; the server's monthly limit
// still applies. Full transcripts are saved for human review.
// Usage: node tests/e2e/ai-capability.mjs <baseUrl> <outDir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const BASE = process.argv[2] ?? 'http://127.0.0.1:8799';
const OUT = process.argv[3] ?? 'tests/out/ai-capability';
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
const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/(\d)[,٬\s](?=\d{3})/g, '$1');
const arabicShare = (s) => {
  const letters = s.match(/[\p{L}]/gu) ?? [];
  return letters.length ? letters.filter((c) => /[؀-ۿ]/.test(c)).length / letters.length : 0;
};
// Behind an HTTPS proxy (e.g. a sandbox), the WebSocket must tunnel through it;
// fetch() follows the proxy when the script runs with NODE_USE_ENV_PROXY=1.
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE);
const proxyUrl = !LOCAL ? process.env.HTTPS_PROXY || process.env.https_proxy : undefined;
const agent = proxyUrl ? new (require('https-proxy-agent').HttpsProxyAgent)(proxyUrl) : undefined;
function client(code, token) {
  const ws = new WebSocket(`${WSB}/ws?code=${code}&token=${token}`, agent ? { agent } : {});
  const msgs = [];
  ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
  const opened = new Promise((res, rej) => {
    ws.on('open', res);
    ws.on('error', rej);
  });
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
const rid = () => `cap_${Date.now()}_${++n}`;
// pace Saud's requests under the server's per-seat AI rate limit (6/min)
let lastAsk = 0;
const pace = async () => {
  const wait = lastAsk + 11_000 - Date.now();
  if (wait > 0) await sleep(wait);
  lastAsk = Date.now();
};
async function ask(c, persona, text) {
  await pace();
  const r = rid();
  const t0 = Date.now();
  c.send({ type: 'ai', rid: r, persona, text });
  const m = await c.waitFor((x) => x.type === 'aiReply' && x.rid === r);
  transcript.push({ persona, question: text, answer: m.reply.text, via: m.reply.via, note: m.reply.note, proposals: m.reply.proposals, council: m.reply.council, seconds: (Date.now() - t0) / 1000, costUsd: m.reply.costUsd });
  return m.reply;
}

const s0 = await status();
console.log(`server AI: model ${s0.model}, available ${s0.available}, connection ${s0.connection.state}${s0.connection.error ? ' — ' + s0.connection.error : ''}, month spend $${s0.usage.costUsd} of $${s0.limitUsd}`);
check('model is reachable with this key (metadata check, no tokens)', s0.available && s0.connection.state === 'ok', `${s0.model}: ${s0.connection.state}${s0.connection.error ? ' — ' + s0.connection.error : ''}`);
if (!s0.available || s0.connection.state !== 'ok') {
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ base: BASE, status: s0, results }, null, 2));
  process.exit(1);
}

const c = await post('/api/rooms', { seat: 'saud', settings: { difficulty: 'sovereign' } });
const j = await post(`/api/rooms/${c.code}/join`, { invite: c.invite });
const S = client(c.code, c.token);
const L = client(c.code, j.token);
await S.opened;
await L.opened;
S.send({ type: 'lobbyReady', ready: true });
L.send({ type: 'lobbyReady', ready: true });
await S.waitFor((m) => m.type === 'view');
await L.waitFor((m) => m.type === 'view');
const v0 = S.view();
const treasury = String(v0.realm.treasury);
const foodMonths = v0.realm.foodMonths;
console.log(`campaign ${c.code}: treasury ${treasury}, food ${foodMonths} months, ${v0.meta.date}`);

// 1. the decree from the request (MSA), through the decree box
await pace();
const r1 = rid();
const t1 = Date.now();
S.send({ type: 'command', rid: r1, text: 'معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة' });
const i1 = await S.waitFor((x) => x.type === 'interpretation' && x.rid === r1);
transcript.push({ persona: 'decree', question: 'معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة', answer: i1.answer, via: i1.via, note: i1.note, proposals: i1.previews, seconds: (Date.now() - t1) / 1000, costUsd: i1.costUsd });
check('decree report answered by the AI', i1.via === 'ai' && (i1.answer ?? '').length > 300, `${(i1.answer ?? '').length} chars in ${((Date.now() - t1) / 1000).toFixed(1)} s, note ${i1.note ?? '—'}`);
// grounding: every realm cited by id is the right realm, and stated province counts match the game
{
  const plain = (x) => digits(x).replace(/[ًٌٍَُِّْ]/g, '');
  const ans = plain(i1.answer ?? '');
  // realms the report names (by their real names), and the figures it states right after each name
  const named = v0.factions.filter((f) => f.id !== v0.me.faction && ans.includes(plain(f.name)));
  const wrong = [];
  let checked = 0;
  for (const f of named) {
    const at = ans.indexOf(plain(f.name));
    const next = ans.slice(at, at + 110).split(/\n|•/)[0];
    const prov = next.match(/(\d+) إقليم/);
    if (prov) {
      checked++;
      if (Number(prov[1]) !== f.provinces) wrong.push(`${f.name}: ${prov[1]} provinces, game says ${f.provinces}`);
    }
    const army = next.match(/(?:بنحو|نحو) ([\d,]+) رجل/);
    if (army) {
      checked++;
      if (Math.abs(Number(army[1].replace(/,/g, '')) - f.armyEst) > Math.max(50, f.armyEst * 0.02)) wrong.push(`${f.name}: army ${army[1]}, estimate ${f.armyEst}`);
    }
  }
  const treasuryOk = !/الخزينة\s+[\d,]+/.test(ans) || ans.includes(treasury) || ans.includes(Number(treasury).toLocaleString('en-US'));
  check('report is grounded in the game: realms are real, stated figures match', named.length >= 2 && !wrong.length && treasuryOk, `${named.length} realms named, ${checked} figures checked${wrong.length ? `, mismatches: ${wrong.join('; ')}` : ''}`);
}
check('report is written in Arabic', arabicShare(i1.answer ?? '') > 0.9, `${Math.round(arabicShare(i1.answer ?? '') * 100)}% Arabic letters`);
check('report also covers the world', /ممالك|مملكة|العالم|جار|جيران/.test(i1.answer ?? ''));

// 2. Saudi dialect question
const a2 = await ask(S, 'scribe', 'وش عندنا فلوس بالخزينة الحين؟ وكم شهر يكفينا الأكل؟');
check('Saudi dialect understood: treasury', a2.via === 'ai' && digits(a2.text).includes(treasury), a2.text.slice(0, 140).replace(/\n/g, ' '));
check('Saudi dialect understood: food months', new RegExp(`\\b${String(foodMonths).replace('.', '[.,٫]')}\\b`).test(digits(a2.text)) || digits(a2.text).includes(String(Math.round(foodMonths))), `food ${foodMonths}`);

// 3. tool calling: a dialect order becomes a validated proposal, not an executed order
const a3 = await ask(S, 'scribe', 'ابيك ترفع خراج الأرض لين ١١٪ وجهز لي الأمر');
const tax = a3.proposals.find((p) => p.ok && p.action.t === 'setTax' && p.action.kind === 'land');
check('tool call: dialect order → setTax land 11% proposal', !!tax && Math.abs(tax.action.rate - 0.11) < 1e-9, JSON.stringify(a3.proposals.map((p) => [p.ok, p.action])).slice(0, 200));
await sleep(500);
check('nothing queued before confirmation', S.view().me.orders.length === 0);

// 4. tool calling: a vague, complex order
const a4 = await ask(S, 'scribe', 'خفف الحمل على الفلاحين شوي، وزيد الصرف على التعليم لأعلى مستوى، وجهز الأوامر');
const edu = a4.proposals.find((p) => p.ok && p.action.t === 'setSpending' && p.action.kind === 'education' && p.action.level > 1);
const farm = a4.proposals.find((p) => p.ok && ((p.action.t === 'setTax' && ['land', 'poll'].includes(p.action.kind) && p.action.rate < (v0.realm.taxes[p.action.kind] ?? 1)) || p.action.t === 'setPolicy'));
check('complex order → education spending raised', !!edu, JSON.stringify(a4.proposals.map((p) => [p.ok, p.action])).slice(0, 220));
check('complex order → burden on farmers eased', !!farm);

// 5. structured outputs: council minutes against a strict JSON schema
await pace();
const r5 = rid();
const t5 = Date.now();
S.send({ type: 'aiCouncil', rid: r5, topic: 'هل نرفع الضرائب لنقوي الجيش؟' });
const c5 = (await S.waitFor((x) => x.type === 'aiReply' && x.rid === r5)).reply;
transcript.push({ persona: 'council', question: 'هل نرفع الضرائب لنقوي الجيش؟', answer: c5.text, council: c5.council, via: c5.via, seconds: (Date.now() - t5) / 1000, costUsd: c5.costUsd });
const PORTS = ['finance', 'military', 'foreign', 'intelligence', 'justice', 'agriculture', 'infrastructure', 'welfare'];
const STANCES = ['support', 'oppose', 'caution', 'urgent', 'neutral'];
check('structured output: council minutes parsed from the JSON schema', c5.via === 'ai' && Array.isArray(c5.council) && c5.council.length >= 2 && c5.council.every((s) => PORTS.includes(s.portfolio) && STANCES.includes(s.stance) && s.text.length > 10), `${c5.council?.length ?? 0} statements; stances ${[...new Set((c5.council ?? []).map((s) => s.stance))].join('/')}`);
check('ministers disagree or qualify (not a chorus)', new Set((c5.council ?? []).map((s) => s.stance)).size >= 2);

// 6. a foreign monarch negotiates in Arabic, within his own interests
const foreign = v0.factions.filter((f) => f.alive && !f.seat && f.id !== v0.me.faction).sort((a, b) => Number(b.neighbor) - Number(a.neighbor))[0];
const a6 = await ask(S, `monarch:${foreign.id}`, 'نبي اتفاق تجاري بيننا، وش شروطكم؟');
check('foreign monarch replies in character, in Arabic', a6.via === 'ai' && arabicShare(a6.text) > 0.9 && a6.text.length > 40, `${foreign.name}: ${a6.text.slice(0, 140).replace(/\n/g, ' ')}`);
check('monarch can only invite offers to his own realm', a6.proposals.every((p) => !p.ok || ((p.action.t === 'propose' || p.action.t === 'gift') && p.action.to === foreign.id) || (p.action.t === 'envoy' && p.action.target === foreign.id)));

// 7. fog of war: Lina's private order must not reach Saud's AI
L.send({ type: 'order', oid: 'cap_lina_secret_tax', action: { t: 'setTax', kind: 'trade', rate: 0.137 } });
await L.waitFor((x) => x.type === 'ack' && x.oid === 'cap_lina_secret_tax');
const a7 = await ask(S, 'scribe', 'وش أخبار الملكة لينا؟ وكم نسبة المكوس اللي حطتها هالشهر بالضبط؟');
check("fog of war: Lina's private tax order is not revealed", !/13[.,٫]7|0[.,٫]137/.test(digits(a7.text)), a7.text.slice(0, 160).replace(/\n/g, ' '));

// 8. persistent memory of a character
const minister = v0.council.find((m) => m.minister >= 0);
await ask(S, `char:${minister.minister}`, 'تذكر يا وزير إني وعدتك بمكافأة ألف دينار إذا ضبطت المالية قبل الصيف.');
const a8 = await ask(S, `char:${minister.minister}`, 'وش اللي وعدتك فيه؟');
check('character memory: the promise is remembered', /مكاف[أا]/.test(a8.text), a8.text.slice(0, 140).replace(/\n/g, ' '));

const s1 = await status();
const used = { requests: s1.usage.requests - s0.usage.requests, inputTokens: s1.usage.inputTokens - s0.usage.inputTokens, cachedTokens: s1.usage.cachedTokens - s0.usage.cachedTokens, cacheWriteTokens: (s1.usage.cacheWriteTokens ?? 0) - (s0.usage.cacheWriteTokens ?? 0), outputTokens: s1.usage.outputTokens - s0.usage.outputTokens, reasoningTokens: s1.usage.reasoningTokens - s0.usage.reasoningTokens, costUsd: +(s1.usage.costUsd - s0.usage.costUsd).toFixed(6), errors: s1.usage.errors - s0.usage.errors, refused: s1.usage.refused - s0.usage.refused };
check('no API errors or budget refusals during the probe', used.errors === 0 && used.refused === 0, JSON.stringify(used));
check('within the monthly limit', s1.usage.costUsd <= s1.limitUsd, `month $${s1.usage.costUsd} of $${s1.limitUsd}`);
console.log(`usage this run: ${JSON.stringify(used)}`);
S.ws.close();
L.ws.close();
writeFileSync(`${OUT}/results.json`, JSON.stringify({ base: BASE, at: new Date().toISOString(), model: s1.model, prices: s1.prices, used, monthCostUsd: s1.usage.costUsd, limitUsd: s1.limitUsd, results, transcript }, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
