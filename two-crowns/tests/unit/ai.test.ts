// The AI court against a mock OpenAI Responses API: answers from authorised
// data only, never acts without confirmation, respects the budget, keeps
// threads private, remembers, deduplicates, and falls back to the simulation's
// own reports when the AI is unavailable.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockOpenAI, msg, call, hasToolOutputs, toolOutputs } from './mock-openai';

const mock = await startMockOpenAI();
const dir = mkdtempSync(join(tmpdir(), 'tc-ai-'));
process.env.SQLITE_FILE = join(dir, 'ai.sqlite');
process.env.OPENAI_API_KEY = 'sk-test-not-real';
process.env.OPENAI_BASE_URL = mock.url;
process.env.AI_ADMIN_CODE = 'admin-test-code';
process.env.AI_RATE_PER_MIN = '100';
delete process.env.OPENAI_MODEL;
delete process.env.DATABASE_URL;
const { startServer } = await import('../../src/server/main');
const { fallbackReport, looksInformational } = await import('../../src/server/ai/digest');
const { AiBudget, costMicro } = await import('../../src/server/ai/budget');
const { SECRET_AR } = await import('../../src/sim/actions');
const { buildView } = await import('../../src/sim/view');
const { game } = await import('./helpers');

let srv: Awaited<ReturnType<typeof startServer>>;
let base = '';
const post = async (p: string, b: unknown) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json() };
};
function client(code: string, token: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws?code=${code}&token=${token}`);
  const msgs: any[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
  const opened = new Promise<void>((res, rej) => {
    ws.on('open', () => res());
    ws.on('error', rej);
  });
  const send = (m: unknown) => ws.send(JSON.stringify(m));
  const waitFor = async (pred: (m: any) => boolean, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const hit = msgs.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('timeout');
  };
  const lastView = () => [...msgs].reverse().find((m) => m.type === 'view')?.view;
  return { ws, msgs, opened, send, waitFor, lastView };
}

let S: ReturnType<typeof client>;
let L: ReturnType<typeof client>;
beforeAll(async () => {
  srv = await startServer(0);
  base = `http://127.0.0.1:${srv.port}`;
  const c = await post('/api/rooms', { seat: 'saud', settings: { difficulty: 'sovereign' } });
  const j = await post(`/api/rooms/${c.body.code}/join`, { invite: c.body.invite });
  S = client(c.body.code, c.body.token);
  L = client(c.body.code, j.body.token);
  await S.opened;
  await L.opened;
  S.send({ type: 'lobbyReady', ready: true });
  L.send({ type: 'lobbyReady', ready: true });
  await S.waitFor((m) => m.type === 'view');
  await L.waitFor((m) => m.type === 'view');
});
afterAll(async () => {
  S?.ws.close();
  L?.ws.close();
  await srv?.close();
  await mock.close();
});

let rid = 0;
const nextRid = () => `rid_test_${++rid}_${Date.now()}`;
const allRequests = () => JSON.stringify(mock.calls.map((c) => c.body));

describe('AI status and budget', () => {
  it('reports model, connection, usage and the $1 default limit', async () => {
    const r = await fetch(`${base}/api/ai/status?check=1`);
    const s = await r.json();
    expect(s.configured).toBe(true);
    expect(s.model).toBe('gpt-6-luna');
    expect(s.limitUsd).toBe(1);
    expect(s.connection.state).toBe('ok');
    expect(s.usage.requests).toBe(0);
    expect(JSON.stringify(s)).not.toContain('sk-test-not-real');
  });
  it('prices usage from the table: fresh, cached, cache-write and output tokens', () => {
    // gpt-6-luna: $0.10 in, $0.01 cached, $0.125 cache write, $0.50 out (per 1M)
    expect(costMicro('gpt-6-luna', { input_tokens: 2000, cached_tokens: 1000, cache_write_tokens: 500, output_tokens: 300, reasoning_tokens: 50 })).toBeCloseTo(500 * 0.1 + 1000 * 0.01 + 500 * 0.125 + 300 * 0.5, 6);
    expect(costMicro('gpt-6-luna', { input_tokens: 1000, cached_tokens: 0, cache_write_tokens: 1000, cache_write_12h_tokens: 1000, output_tokens: 0, reasoning_tokens: 0 })).toBeCloseTo(1000 * 0.25, 6);
    expect(costMicro('gpt-6.1-sol', { input_tokens: 1, cached_tokens: 0, output_tokens: 1, reasoning_tokens: 0 })).toBe(Infinity);
  });
  it('refuses retired or unpriced models instead of guessing (never upgrades)', () => {
    for (const m of ['gpt-5-mini', 'gpt-5-nano', 'gpt-6.1-sol']) {
      process.env.OPENAI_MODEL = m;
      const b = new AiBudget(srv.store as any);
      expect(b.configured()).toBe(false);
      expect(b.settings.model).toBe('gpt-6-luna');
    }
    delete process.env.OPENAI_MODEL;
  });
  it('settings need the admin code', async () => {
    expect((await post('/api/ai/settings', { code: 'wrong', limitUsd: 50 })).status).toBe(403);
    const ok = await post('/api/ai/settings', { code: 'admin-test-code', limitUsd: 1 });
    expect(ok.status).toBe(200);
    expect(ok.body.limitUsd).toBe(1);
  });
});

describe('royal decree', () => {
  it('answers "معرفة أوضاع العالم…" with a real report built from tool calls, without using the turn', async () => {
    const before = S.lastView();
    mock.setScript((body) => {
      if (!hasToolOutputs(body)) return { output: [call('get_report', { section: 'overview' }), call('get_report', { section: 'events' }), call('get_world', { focus: null })] };
      const outs = toolOutputs(body);
      const treasury = outs.join('\n').match(/الخزينة (\d[\d,]*) دينار/)?.[1] ?? '?';
      return { output: [msg(`【أحوال المملكة】\n• الخزينة ${treasury} دينار.\n【أحوال العالم】\n• تقرير من الأدوات.`)] };
    });
    const n0 = mock.calls.length;
    const r = nextRid();
    S.send({ type: 'command', rid: r, text: 'معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة' });
    const m = await S.waitFor((x) => x.type === 'interpretation' && x.rid === r);
    expect(m.via).toBe('ai');
    expect(m.answer).toContain(`الخزينة ${before.realm.treasury.toLocaleString('en-US')} دينار`);
    expect(m.previews).toEqual([]);
    expect(mock.calls.length - n0).toBe(2); // one tool round, one answer
    // the tools returned the crown's own authorised figures
    const outs = toolOutputs(mock.calls[mock.calls.length - 1].body).join('\n');
    expect(outs).toContain(before.meta.date);
    expect(outs).toContain('الممالك المعروفة');
    // informational: nothing queued, the month did not move
    await new Promise((r) => setTimeout(r, 200));
    const v = S.lastView();
    expect(v.me.orders.length).toBe(0);
    expect(v.meta.turn).toBe(before.meta.turn);
    // requests are configured for cost: capped output, no server-side storage, cache key
    const b = mock.calls[mock.calls.length - 1].body;
    expect(b.store).toBe(false);
    expect(b.max_output_tokens).toBeLessThanOrEqual(2200);
    expect(b.prompt_cache_key).toBe('two-crowns-scribe');
    expect(b.model).toBe('gpt-6-luna');
  });

  it('turns an order into proposals that still need the ruler to confirm', async () => {
    mock.setScript((body) => {
      if (!hasToolOutputs(body)) {
        const o = Object.fromEntries(['kind', 'rate', 'level', 'key', 'value', 'lender', 'amount', 'months', 'loanId', 'province', 'building', 'unit', 'count', 'armyId', 'target', 'stance', 'on', 'share', 'a', 'b', 'char', 'office', 'promise', 'to', 'ptype', 'goal', 'provinces', 'treatyId', 'gold', 'food', 'agents', 'missionId', 'decisionId', 'option', 'custom', 'warId', 'note', 'project', 'projectId', 'proposalId', 'accept', 'reportId', 'tribute', 'secret'].map((k) => [k, null]));
        return { output: [call('propose_orders', { orders: [{ ...o, t: 'setTax', kind: 'land', rate: 0.11 }, { ...o, t: 'gift', to: '99999', amount: 10 }], rationale: 'test' })] };
      }
      return { output: [msg('أعددت أمر الخراج للعرض.')] };
    });
    const r = nextRid();
    S.send({ type: 'command', rid: r, text: 'وش رايك نعدل الخراج شوي ونرسل هدية؟ سوّها لي' });
    const m = await S.waitFor((x) => x.type === 'interpretation' && x.rid === r);
    expect(m.via).toBe('ai');
    expect(m.previews.length).toBe(2);
    expect(m.previews[0]).toMatchObject({ ok: true, action: { t: 'setTax', kind: 'land', rate: 0.11 } });
    expect(m.previews[1].ok).toBe(false); // nonexistent realm: the simulation refuses
    await new Promise((r) => setTimeout(r, 200));
    expect(S.lastView().me.orders.length).toBe(0); // nothing queued until confirmed
    S.send({ type: 'order', oid: 'confirm_tax_1', action: m.previews[0].action });
    await S.waitFor((x) => x.type === 'ack' && x.oid === 'confirm_tax_1');
    await S.waitFor((x) => x.type === 'view' && x.view.me.orders.length === 1);
  });

  it('still lets the model prepare orders in its last round after reading reports', async () => {
    const nulls = Object.fromEntries(['kind', 'rate', 'level', 'key', 'value', 'lender', 'amount', 'months', 'loanId', 'province', 'building', 'unit', 'count', 'armyId', 'target', 'stance', 'on', 'share', 'a', 'b', 'char', 'office', 'promise', 'to', 'ptype', 'goal', 'provinces', 'treatyId', 'gold', 'food', 'agents', 'missionId', 'decisionId', 'option', 'custom', 'warId', 'note', 'project', 'projectId', 'proposalId', 'accept', 'reportId', 'tribute', 'secret'].map((k) => [k, null]));
    const n0 = mock.calls.length;
    mock.setScript((body) => {
      const names = (body.tools ?? []).map((t: any) => t.name);
      // a model that keeps reading until only the order tool is left
      if (names.includes('get_report')) return { output: [call('get_report', { section: 'treasury' })] };
      return { output: [call('propose_orders', { orders: [{ ...nulls, t: 'setSpending', kind: 'education', level: 2 }], rationale: 'r' })] };
    });
    const r = nextRid();
    S.send({ type: 'ai', rid: r, persona: 'scribe', text: 'زيد الصرف على التعليم لأعلى مستوى وجهز الأمر' });
    const m = await S.waitFor((x) => x.type === 'aiReply' && x.rid === r);
    expect(mock.calls.length - n0).toBe(4);
    expect(mock.calls[mock.calls.length - 1].body.tools.map((t: any) => t.name)).toEqual(['design_project', 'propose_orders']);
    expect(m.reply.proposals[0]).toMatchObject({ ok: true, action: { t: 'setSpending', kind: 'education', level: 2 } });
    expect(m.reply.text).toContain('الأوامر');
  });

  it('designs a creation through design_project, with every number computed by the simulation', async () => {
    const v = S.lastView();
    mock.setScript((body) => {
      if (!hasToolOutputs(body)) return { output: [call('design_project', { name: 'أكاديمية التجنيد والتأهيل العسكري', kind: 'institution', category: 'military', scale: 'medium', location: null, purpose: 'تدريب الجنود والضباط', effects: [{ target: 'armyTraining', group: null, building: null }, { target: 'officers', group: null, building: null }, { target: 'health', group: null, building: null }], reactions: [{ group: 'soldiers', sign: 1 }], phased: false, joint_with_other_crown: false, our_share: null, benefits: ['جيش أكفأ'], drawbacks: ['كلفة تشغيل'], risks: ['فساد'], milestones: ['التخرج الأول'] })] };
      return { output: [msg('أعددت تصميم الأكاديمية للعرض.')] };
    });
    const r = nextRid();
    S.send({ type: 'command', rid: r, text: 'آمر ببناء أكاديمية تجنيد وتأهيل عسكري لتدريب الجنود والضباط ورفع كفاءة الجيش' });
    const m = await S.waitFor((x) => x.type === 'interpretation' && x.rid === r);
    const p = m.previews.find((x: any) => x.action.t === 'customFound');
    expect(p.ok).toBe(true);
    expect(p.action.spec.location).toBe(v.realm.capital);
    expect(p.action.spec.effects.map((e: any) => e.target)).toEqual(['armyTraining', 'officers']); // a military academy cannot claim health effects
    expect(p.plan.cost).toBeGreaterThan(1000);
    expect(p.plan.months).toBeGreaterThan(1);
    const toolOut = toolOutputs(mock.calls[mock.calls.length - 1].body).join('\n');
    expect(toolOut).toContain(`الكلفة ${p.plan.cost}`);
    // confirming queues one order; the simulation re-plans it when the month resolves
    S.send({ type: 'order', oid: 'found_academy_1', action: p.action });
    await S.waitFor((x) => x.type === 'ack' && x.oid === 'found_academy_1' && x.ok);
  });

  it('falls back to the simulation report when the AI is disabled', async () => {
    await post('/api/ai/settings', { code: 'admin-test-code', enabled: false });
    const n0 = mock.calls.length;
    const r = nextRid();
    S.send({ type: 'command', rid: r, text: 'معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة' });
    const m = await S.waitFor((x) => x.type === 'interpretation' && x.rid === r);
    expect(m.via).toBe('rules');
    expect(m.answer).toContain('【موجز المملكة】');
    expect(m.answer).toContain('【أحوال العالم】');
    expect(m.answer).toContain('【أحداث المملكة الأخيرة】');
    expect(m.rejected).toEqual([]);
    expect(mock.calls.length).toBe(n0);
    await post('/api/ai/settings', { code: 'admin-test-code', enabled: true });
  });
});

describe('budget enforcement', () => {
  it('stops before a request that could exceed the monthly limit, without calling the API', async () => {
    const spent = (await (await fetch(`${base}/api/ai/status`)).json()).usage.costUsd;
    // leave less room than one worst-case call needs
    await post('/api/ai/settings', { code: 'admin-test-code', limitUsd: spent + 0.0005 });
    try {
      const n0 = mock.calls.length;
      const before = (await (await fetch(`${base}/api/ai/status`)).json()).usage.refused;
      const r = nextRid();
      S.send({ type: 'ai', rid: r, persona: 'scribe', text: 'كم في الخزينة؟' });
      const m = await S.waitFor((x) => x.type === 'aiReply' && x.rid === r);
      expect(m.reply.note).toBe('budget');
      expect(m.reply.via).toBe('rules');
      expect(m.reply.text).toContain('الخزينة');
      expect(mock.calls.length).toBe(n0);
      const s = await (await fetch(`${base}/api/ai/status`)).json();
      expect(s.usage.refused).toBe(before + 1);
      expect(s.usage.costUsd).toBeLessThanOrEqual(s.limitUsd);
    } finally {
      await post('/api/ai/settings', { code: 'admin-test-code', limitUsd: 1 });
    }
  });
  it('records real token usage and its cost', async () => {
    const s = await (await fetch(`${base}/api/ai/status`)).json();
    expect(s.usage.requests).toBeGreaterThanOrEqual(4);
    expect(s.usage.inputTokens).toBe(s.usage.requests * 2000);
    expect(s.usage.cachedTokens).toBe(s.usage.requests * 1000);
    expect(s.usage.costUsd).toBeCloseTo((s.usage.requests * (1000 * 0.1 + 1000 * 0.01 + 300 * 0.5)) / 1e6, 9);
    expect(s.usage.reservedEstimateUsd).toBeGreaterThan(s.usage.costUsd);
  });
});

describe('characters, privacy and memory', () => {
  it('keeps character secrets out of the model context and remembers across conversations', async () => {
    const v = S.lastView();
    const st = (srv.mgr.rooms.values().next().value as any).state;
    const minister = v.council.find((c: any) => c.minister >= 0);
    const ch = st.characters[minister.minister];
    ch.secret = 'embezzler';
    ch.exposedTo = [];
    let turn = 0;
    mock.setScript((body) => {
      turn++;
      if (!hasToolOutputs(body)) return { output: [call('remember', { note: 'وعدني العاهل بمكافأة في الربيع' })] };
      return { output: [msg('سمعًا وطاعة يا مولاي، وإن كانت الخزينة لا تحتمل الكثير.')] };
    });
    const r = nextRid();
    S.send({ type: 'ai', rid: r, persona: `char:${minister.minister}`, text: 'ابيك تجهز لي خطة للمال، وبكافئك في الربيع' });
    const m = await S.waitFor((x) => x.type === 'aiReply' && x.rid === r);
    expect(m.reply.via).toBe('ai');
    const sent = JSON.stringify(mock.calls[mock.calls.length - 1].body);
    expect(sent).not.toContain(SECRET_AR.embezzler);
    expect(sent).not.toContain('embezzler');
    expect(sent).toContain('تتهرّب بلباقة'); // the secret shapes behaviour only
    // memory persists into the next conversation with the same character
    mock.setScript(() => ({ output: [msg('أذكر وعدك يا مولاي.')] }));
    const r2 = nextRid();
    S.send({ type: 'ai', rid: r2, persona: `char:${minister.minister}`, text: 'تذكر وش وعدتك؟' });
    await S.waitFor((x) => x.type === 'aiReply' && x.rid === r2);
    expect(JSON.stringify(mock.calls[mock.calls.length - 1].body)).toContain('وعدني العاهل بمكافأة في الربيع');
    // Saud can read his thread; Lina asking for the same persona only gets her own (empty) thread
    S.send({ type: 'aiThread', persona: `char:${minister.minister}` });
    const ts = await S.waitFor((x) => x.type === 'aiThread' && x.persona === `char:${minister.minister}`);
    expect(ts.messages.length).toBe(4);
    L.send({ type: 'aiThread', persona: `char:${minister.minister}` });
    const tl = await L.waitFor((x) => x.type === 'aiThread' && x.persona === `char:${minister.minister}`);
    expect(tl.messages.length).toBe(0);
    // and Lina cannot talk to Saud's minister at all
    const r3 = nextRid();
    L.send({ type: 'ai', rid: r3, persona: `char:${minister.minister}`, text: 'مرحبا' });
    const deny = await L.waitFor((x) => x.type === 'aiReply' && x.rid === r3);
    expect(deny.reply.text).toContain('ليس من بلاطك');
  });

  it("never puts the other crown's private orders into a prompt", async () => {
    L.send({ type: 'order', oid: 'lina_private_tax', action: { t: 'setTax', kind: 'trade', rate: 0.137 } });
    await L.waitFor((x) => x.type === 'ack' && x.oid === 'lina_private_tax');
    mock.setScript((body) => (!hasToolOutputs(body) ? { output: [call('get_report', { section: 'partner' }), call('get_world', { focus: null })] } : { output: [msg('تقرير.')] }));
    const r = nextRid();
    S.send({ type: 'ai', rid: r, persona: 'scribe', text: 'وش أخبار الملكة لينا ومملكتها؟' });
    await S.waitFor((x) => x.type === 'aiReply' && x.rid === r);
    expect(allRequests()).not.toContain('0.137');
    expect(allRequests()).not.toContain('13.7%');
  });

  it('foreign monarchs act from the simulation (leanings, no exact figures) and can only invite formal offers to themselves', async () => {
    const v = S.lastView();
    const foreign = v.factions.find((f: any) => f.alive && !f.seat && f.id !== v.me.faction);
    const st = (srv.mgr.rooms.values().next().value as any).state;
    const nulls = Object.fromEntries(['kind', 'rate', 'level', 'key', 'value', 'lender', 'amount', 'months', 'loanId', 'province', 'building', 'unit', 'count', 'armyId', 'target', 'stance', 'on', 'share', 'a', 'b', 'char', 'office', 'promise', 'to', 'ptype', 'goal', 'provinces', 'treatyId', 'gold', 'food', 'agents', 'missionId', 'decisionId', 'option', 'custom', 'warId', 'note', 'project', 'projectId', 'proposalId', 'accept', 'reportId', 'tribute', 'secret'].map((k) => [k, null]));
    mock.setScript((body) => {
      if (!hasToolOutputs(body)) return { output: [call('propose_orders', { orders: [{ ...nulls, t: 'propose', to: String(foreign.id), ptype: 'trade' }, { ...nulls, t: 'setTax', kind: 'land', rate: 0.5 }], rationale: 'x' })] };
      return { output: [msg('أرسلوا عرضكم الرسمي، وسننظر فيه.')] };
    });
    const r = nextRid();
    S.send({ type: 'ai', rid: r, persona: `monarch:${foreign.id}`, text: 'نبي تجارة بيننا، وش رايك؟' });
    const m = await S.waitFor((x) => x.type === 'aiReply' && x.rid === r);
    const ctx = JSON.stringify(mock.calls[mock.calls.length - 2].body);
    expect(ctx).toContain('ميولك الحقيقية');
    expect(ctx).not.toContain(String(Math.round(st.factions[foreign.id].treasury)));
    expect(m.reply.proposals[0]).toMatchObject({ ok: true, action: { t: 'propose', to: foreign.id, ptype: 'trade' } });
    expect(m.reply.proposals[1]).toMatchObject({ ok: false, msg: 'هذا الأمر خارج صلاحية من يقترحه' });
    // the human partner cannot be impersonated
    const r2 = nextRid();
    S.send({ type: 'ai', rid: r2, persona: `monarch:${v.partner.faction}`, text: 'مرحبا' });
    expect((await S.waitFor((x) => x.type === 'aiReply' && x.rid === r2)).reply.text).toContain('لاعب حقيقي');
  });
});

describe('council, historian, summit, dedupe, errors', () => {
  it('holds an emergency council with one statement per minister', async () => {
    mock.setScript(() => ({ output: [msg(JSON.stringify({ statements: [{ portfolio: 'finance', stance: 'caution', text: 'الخزينة لا تحتمل حربًا.' }, { portfolio: 'military', stance: 'urgent', text: 'الحدود مكشوفة.' }], summary: 'انقسم المجلس بين الحذر والاستعداد.' }))] }));
    const r = nextRid();
    S.send({ type: 'aiCouncil', rid: r, topic: 'هل نستعد للحرب؟' });
    const m = await S.waitFor((x) => x.type === 'aiReply' && x.rid === r);
    expect(m.reply.council.length).toBe(2);
    expect(m.reply.council[0].speaker).toContain('وزير المال');
    expect(m.reply.text).toContain('انقسم المجلس');
    expect(mock.calls[mock.calls.length - 1].body.text.format.type).toBe('json_schema');
  });
  it("narrates the period once and serves the same chapter again for free", async () => {
    mock.setScript(() => ({ output: [msg('في ذلك الشهر جلس العاهل على عرشه…')] }));
    const n0 = mock.calls.length;
    const r = nextRid();
    S.send({ type: 'aiNarrate', rid: r });
    const a = await S.waitFor((x) => x.type === 'aiReply' && x.rid === r);
    const r2 = nextRid();
    S.send({ type: 'aiNarrate', rid: r2 });
    const b = await S.waitFor((x) => x.type === 'aiReply' && x.rid === r2);
    expect(b.reply.text).toBe(a.reply.text);
    expect(mock.calls.length - n0).toBe(1);
  });
  it('runs one shared summit thread that both crowns see', async () => {
    mock.setScript(() => ({ output: [msg('يقترح الأمين أن يبدأ التاجان بمشروع طريق تجاري.')] }));
    const r = nextRid();
    L.send({ type: 'aiSummit', rid: r, text: 'ما رأيكم في مشروع مشترك؟' });
    await L.waitFor((x) => x.type === 'aiReply' && x.rid === r);
    await S.waitFor((x) => x.type === 'aiReply' && x.rid === `summit_${r}`);
    await S.waitFor((x) => x.type === 'aiSummitMsg' && x.from === 'lina');
    S.send({ type: 'aiThread', persona: 'summit' });
    const t = await S.waitFor((x) => x.type === 'aiThread' && x.persona === 'summit');
    expect(t.messages[0]).toMatchObject({ role: 'user', seat: 'lina' });
  });
  it('sends one API request for identical concurrent questions', async () => {
    mock.setScript(() => ({ output: [msg('الجواب نفسه.')] }));
    const n0 = mock.calls.length;
    const a = nextRid();
    const b = nextRid();
    S.send({ type: 'ai', rid: a, persona: 'scribe', text: 'سؤال مكرر عن الطعام' });
    S.send({ type: 'ai', rid: b, persona: 'scribe', text: 'سؤال مكرر عن الطعام' });
    const da = await S.waitFor((x) => x.type === 'aiReply' && x.rid === a);
    const db = await S.waitFor((x) => x.type === 'aiReply' && x.rid === b);
    expect([da.reply.note, db.reply.note]).toContain('deduplicated');
    expect(da.reply.text).toBe(db.reply.text);
    expect(mock.calls.length - n0).toBe(1);
  });
  it('adapts when the model rejects a reasoning effort, without billing or counting errors', async () => {
    mock.setRejectEfforts(['minimal', 'none']);
    mock.setScript(() => ({ output: [msg('جواب بعد التكيّف.')] }));
    const before = (await (await fetch(`${base}/api/ai/status`)).json()).usage;
    const n0 = mock.calls.length;
    const r = nextRid();
    S.send({ type: 'ai', rid: r, persona: `monarch:${S.lastView().factions.find((f: any) => f.alive && !f.seat && f.id !== S.lastView().me.faction).id}`, text: 'سلام عليكم' });
    const m = await S.waitFor((x) => x.type === 'aiReply' && x.rid === r);
    expect(m.reply.via).toBe('ai');
    expect(mock.rejectedCount()).toBe(2);
    expect(mock.calls[mock.calls.length - 1].body.reasoning.effort).toBe('low');
    const after = (await (await fetch(`${base}/api/ai/status`)).json()).usage;
    expect(after.errors).toBe(before.errors);
    expect(after.requests - before.requests).toBe(mock.calls.length - n0);
    // learned: the next request goes straight to an accepted effort
    const r2 = nextRid();
    S.send({ type: 'ai', rid: r2, persona: 'scribe', text: 'سؤال جديد بعد التكيّف' });
    await S.waitFor((x) => x.type === 'aiReply' && x.rid === r2);
    expect(mock.rejectedCount()).toBe(2);
    mock.setRejectEfforts([]);
  });

  it('keeps the game playable when the API fails', async () => {
    mock.setFail(500);
    const r = nextRid();
    S.send({ type: 'ai', rid: r, persona: 'scribe', text: 'أعطني تقريرًا عن الجيش' });
    const m = await S.waitFor((x) => x.type === 'aiReply' && x.rid === r, 30000);
    expect(m.reply.note).toBe('error');
    expect(m.reply.text).toContain('【الجيش والحروب】');
    mock.setFail(null);
    const s = await (await fetch(`${base}/api/ai/status`)).json();
    expect(s.connection.state).toBe('error');
    expect(s.usage.errors).toBeGreaterThan(0);
  }, 40000);
});

describe('story chapters through the server', () => {
  it('gives each crown its own chapter when the month ends, lists them, and writes prose on demand', async () => {
    const v0 = S.lastView();
    const turn = v0.meta.turn;
    S.send({ type: 'ready', ready: true, turn });
    L.send({ type: 'ready', ready: true, turn });
    const cs = await S.waitFor((x) => x.type === 'chapter' && x.chapter.turn === turn, 30000);
    const cl = await L.waitFor((x) => x.type === 'chapter' && x.chapter.turn === turn, 30000);
    expect(cs.chapter.number).toBeGreaterThanOrEqual(1);
    expect(cs.chapter.title.length).toBeGreaterThan(2);
    // Lina's private tax order never appears in Saud's chapter
    expect(JSON.stringify(cs.chapter)).not.toContain('13.7');
    expect(cl.chapter.turn).toBe(turn);
    S.send({ type: 'chapters' });
    const list = await S.waitFor((x) => x.type === 'chapters');
    expect(list.chapters[0].turn).toBe(turn);
    mock.setScript(() => ({ output: [msg('في ذلك الشهر سار العمل في الورش، وانتظر الناس ما ستأتي به الأيام.')] }));
    const r = nextRid();
    S.send({ type: 'chapterProse', rid: r, turn });
    const p = await S.waitFor((x) => x.type === 'chapterProse' && x.rid === r);
    expect(p.prose).toContain('في ذلك الشهر');
    // the prose request carries the chapter's real facts, and the result is cached
    expect(JSON.stringify(mock.calls[mock.calls.length - 1].body)).toContain(cs.chapter.title);
    const n0 = mock.calls.length;
    const r2 = nextRid();
    S.send({ type: 'chapterProse', rid: r2, turn });
    const p2 = await S.waitFor((x) => x.type === 'chapterProse' && x.rid === r2);
    expect(p2.via).toBe('cache');
    expect(mock.calls.length).toBe(n0);
  }, 60000);
});

describe('fallback reports (no AI at all)', () => {
  it('builds a full Arabic report from the fog-of-war view', () => {
    const g = game('fallback');
    const v = buildView(g.state, 'saud');
    const rep = fallbackReport(v, 'معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة');
    for (const h of ['【موجز المملكة】', '【الخزينة والاقتصاد】', '【الطعام】', '【الجيش والحروب】', '【أحوال العالم】', '【أحداث المملكة الأخيرة】']) expect(rep).toContain(h);
    expect(rep).toContain(`الخزينة ${v.realm.treasury.toLocaleString('en-US')} دينار`);
    expect(looksInformational('معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة')).toBe(true);
    expect(looksInformational('وش اخبار الجيش؟')).toBe(true);
    expect(looksInformational('ارفع الخراج إلى ١٢٪')).toBe(false);
  });
  it('states estimate margins in the right unit and says with whom each treaty is', async () => {
    const { factionLine } = await import('../../src/server/ai/digest');
    const g = game('digest-units');
    const v = buildView(g.state, 'saud');
    const f = { ...v.factions.find((x) => x.id !== v.me.faction && !x.seat)!, armyErr: 33 };
    const third = v.factions.find((x) => x.id !== v.me.faction && x.id !== f.id)!;
    (f as any).treaties = [{ id: 1, type: 'tributary', secret: false, until: null, other: third.id, a: f.id, b: third.id }];
    const line = factionLine(v, f);
    expect(line).toContain('±33%');
    expect(line).not.toContain('3300%');
    expect(line).toContain('معاهداتهم معنا: لا شيء');
    expect(line).toContain(`مع ${third.name}`);
  });
});
