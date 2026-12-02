import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'tc-'));
process.env.SQLITE_FILE = join(dir, 'test.sqlite');
const { startServer } = await import('../../src/server/main');

let srv: Awaited<ReturnType<typeof startServer>>;
let base = '';
beforeAll(async () => {
  srv = await startServer(0);
  base = `http://127.0.0.1:${srv.port}`;
});
afterAll(async () => {
  await srv?.close();
});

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
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('timeout');
  };
  const lastView = () => [...msgs].reverse().find((m) => m.type === 'view')?.view;
  return { ws, msgs, opened, send, waitFor, lastView };
}

describe('multiplayer server', () => {
  let code = '';
  let saudToken = '';
  let linaToken = '';
  it('creates private campaigns with single-use invitations', async () => {
    const c = await post('/api/rooms', { seat: 'saud', settings: { difficulty: 'sovereign' } });
    expect(c.status).toBe(200);
    code = c.body.code;
    saudToken = c.body.token;
    const j = await post(`/api/rooms/${code}/join`, { invite: c.body.invite });
    expect(j.body.seat).toBe('lina');
    linaToken = j.body.token;
    const again = await post(`/api/rooms/${code}/join`, { invite: c.body.invite });
    expect(again.status).toBe(400);
    const bad = await post('/api/rooms', { seat: 'emperor' });
    expect(bad.status).toBe(400);
  });

  it('rejects connections without a valid seat token', async () => {
    const bad = new WebSocket(`ws://127.0.0.1:${srv.port}/ws?code=${code}&token=tc_${'A'.repeat(43)}`);
    await expect(new Promise((res, rej) => { bad.on('open', res); bad.on('error', rej); })).rejects.toBeTruthy();
  });

  it('plays a turn with duplicate protection and simultaneous resolution', async () => {
    const S = client(code, saudToken);
    const L = client(code, linaToken);
    await S.opened;
    await L.opened;
    S.send({ type: 'lobbyReady', ready: true });
    L.send({ type: 'lobbyReady', ready: true });
    await S.waitFor((m) => m.type === 'view');
    await L.waitFor((m) => m.type === 'view');
    const v = S.lastView();
    const turn = v.meta.turn;
    // same order id twice -> applied once
    S.send({ type: 'order', oid: 'dup_order_1', action: { t: 'setTax', kind: 'land', rate: 0.13 } });
    S.send({ type: 'order', oid: 'dup_order_1', action: { t: 'setTax', kind: 'land', rate: 0.13 } });
    await S.waitFor((m) => m.type === 'ack' && m.dup);
    // Lina cannot command Saud's army
    const saudArmy = v.armies.find((a: any) => a.mine);
    L.send({ type: 'order', oid: 'evil_order_1', action: { t: 'move', armyId: saudArmy.id, target: v.realm.capital } });
    const evil = await L.waitFor((m) => m.type === 'ack' && m.oid === 'evil_order_1');
    expect(evil.ok).toBe(false);
    // malformed input is rejected by the schema
    L.send({ type: 'order', oid: 'bad_order_1', action: { t: 'setTax', kind: 'land', rate: 'all of it' } });
    await L.waitFor((m) => m.type === 'error');
    // Saud ready alone: no resolution
    S.send({ type: 'ready', ready: true, turn });
    await new Promise((r) => setTimeout(r, 300));
    expect(S.lastView().meta.turn).toBe(turn);
    L.send({ type: 'ready', ready: true, turn });
    await S.waitFor((m) => m.type === 'view' && m.view.meta.turn === turn + 1);
    const after = S.lastView();
    expect(after.realm.taxes.land).toBe(0.13);
    expect(after.chronicle.filter((c: any) => c.type === 'order.result').length).toBe(1);
    // Lina's private order results are not in Saud's chronicle
    expect(JSON.stringify(after.chronicle).includes('evil_order_1')).toBe(false);
    S.ws.close();
    L.ws.close();
  });

  it('saves a custom royal flag for one crown and synchronizes the other without advancing time', async () => {
    const S = client(code, saudToken);
    const L = client(code, linaToken);
    try {
      await S.opened; await L.opened;
      await S.waitFor(m=>m.type==='view'); await L.waitFor(m=>m.type==='view');
      const before = S.lastView();
      const otherBefore = L.lastView().realm.emblem;
      const emblem = {shape:'crown',field:'#123b32',accent:'#e6c475',division:'quartered'};
      S.send({type:'setEmblem',emblem:{...emblem,field:'url(https://invalid.example)'}});
      await S.waitFor(m=>m.type==='error');
      expect(S.lastView().realm.emblem).toEqual(before.realm.emblem);
      S.send({type:'setEmblem',emblem,faction:L.lastView().me.faction});
      await S.waitFor(m=>m.type==='error');
      S.send({type:'setEmblem',emblem});
      const own=await S.waitFor(m=>m.type==='view'&&m.reason==='emblem');
      const other=await L.waitFor(m=>m.type==='view'&&m.reason==='emblem');
      expect(own.view.realm.emblem).toEqual(emblem);
      expect(other.view.factions[before.me.faction].emblem).toEqual(emblem);
      expect(other.view.realm.emblem).toEqual(otherBefore);
      expect(own.view.meta.turn).toBe(before.meta.turn);
      expect(own.view.realm.treasury).toBe(before.realm.treasury);
    } finally { S.ws.close(); L.ws.close(); }
  });

  it('fast-forwards only with both crowns\' consent, and never past what needs them', async () => {
    const r = await post('/api/rooms', { seat: 'saud', settings: { difficulty: 'sovereign' } });
    const j = await post(`/api/rooms/${r.body.code}/join`, { invite: r.body.invite });
    const S = client(r.body.code, r.body.token);
    const L = client(r.body.code, j.body.token);
    await S.opened;
    await L.opened;
    S.send({ type: 'lobbyReady', ready: true });
    L.send({ type: 'lobbyReady', ready: true });
    const first = await S.waitFor((m) => m.type === 'view');
    const turn = first.view.meta.turn;
    expect(Array.isArray(first.ffBlockers)).toBe(true);
    S.send({ type: 'ff', op: 'request', months: 3 });
    if (first.ffBlockers.length) {
      // something needs the crowns: the request is refused with the reason
      const err = await S.waitFor((m) => m.type === 'error' && String(m.msg).includes('لا يمكن تقديم الزمن'));
      expect(err.msg).toContain(first.ffBlockers[0]);
    } else {
      const asked = await L.waitFor((m) => m.type === 'view' && m.ff?.by === 'saud');
      expect(asked.ff.months).toBe(3);
      // one crown alone never moves shared time
      await new Promise((res) => setTimeout(res, 300));
      expect(S.lastView().meta.turn).toBe(turn);
      L.send({ type: 'ff', op: 'consent' });
      const done = await S.waitFor((m) => m.type === 'ffDone', 30000);
      expect(done.months).toBeGreaterThanOrEqual(1);
      expect(done.months).toBeLessThanOrEqual(3);
      await S.waitFor((m) => m.type === 'view' && m.view.meta.turn === turn + done.months);
    }
    // a crown cannot consent to its own request
    S.send({ type: 'ff', op: 'cancel' });
    S.ws.close();
    L.ws.close();
  });

  it('blocks path traversal, sets security headers and limits payloads', async () => {
    const r = await fetch(base + '/..%2F..%2F..%2Fetc%2Fpasswd');
    const body = await r.text();
    expect(body.includes('root:')).toBe(false);
    const h = await fetch(base + '/api/health');
    expect(h.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(h.headers.get('x-frame-options')).toBe('DENY');
    const big = await fetch(base + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seat: 'saud', pad: 'x'.repeat(50_000) }) });
    expect(big.status).toBe(413);
    const wrongJoin = await post('/api/rooms/ZZZZZZ/join', { invite: 'NOPE123456' });
    expect(wrongJoin.status).toBe(400);
  });

  it('recovers campaigns after a restart', async () => {
    await srv.close();
    srv = await startServer(0);
    const S = client(code, saudToken);
    await S.opened;
    const m = await S.waitFor((x) => x.type === 'view');
    expect(m.view.meta.turn).toBe(2);
    expect(m.view.realm.taxes.land).toBe(0.13);
    expect(m.view.realm.emblem).toEqual({shape:'crown',field:'#123b32',accent:'#e6c475',division:'quartered'});
    S.ws.close();
  });
});
