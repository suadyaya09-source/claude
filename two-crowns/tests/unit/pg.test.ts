// Runs only when TEST_DATABASE_URL points at a PostgreSQL database.
import { describe, expect, it } from 'vitest';
import { PgStore } from '../../src/server/store';

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)('PostgreSQL store', () => {
  it('migrates, stores rooms, snapshots and de-duplicates orders', async () => {
    const s = new PgStore(url!);
    await s.init();
    await s.init(); // idempotent migrations
    const code = 'PG' + Math.random().toString(36).slice(2, 6).toUpperCase();
    await s.createRoom({ code, phase: 'lobby', settings: { difficulty: 'iron' }, setup: { a: 1 }, creator: 'lina', turn: 0, created_at: Date.now(), updated_at: Date.now() }, [
      { room_code: code, seat: 'lina', token_hash: 'h1', invite_hash: null, claimed_at: 1, last_seen: 1 },
      { room_code: code, seat: 'saud', token_hash: null, invite_hash: 'h2', claimed_at: null, last_seen: null },
    ]);
    const r = await s.getRoom(code);
    expect(r?.settings.difficulty).toBe('iron');
    await s.updateRoom(code, { phase: 'playing', turn: 3 });
    expect((await s.getRoom(code))?.phase).toBe('playing');
    await s.saveSnapshot(code, 1, 0, JSON.stringify({ version: 3, x: 1 }));
    await s.saveSnapshot(code, 2, 30, JSON.stringify({ version: 3, x: 2 }));
    await s.saveSnapshot(code, 2, 30, JSON.stringify({ version: 3, x: 3 }));
    expect(JSON.parse((await s.loadSnapshot(code))!.state).x).toBe(3);
    expect(await s.listSnapshotTurns(code)).toEqual([1, 2]);
    await s.pruneSnapshots(code, [2]);
    expect(await s.listSnapshotTurns(code)).toEqual([2]);
    expect(await s.logOrder(code, 'o1', 'lina', 1, '{}')).toBe(true);
    expect(await s.logOrder(code, 'o1', 'lina', 1, '{}')).toBe(false);
    await s.saveGeo(code, '{"g":1}');
    expect(await s.loadGeo(code)).toBe('{"g":1}');
    await s.close();
  });

  it('survives the database closing every connection (serverless scale-to-zero)', async () => {
    const s = new PgStore(url!);
    await s.init();
    const code = 'PK' + Math.random().toString(36).slice(2, 6).toUpperCase();
    await s.createRoom({ code, phase: 'playing', settings: {}, setup: {}, creator: 'saud', turn: 1, created_at: Date.now(), updated_at: Date.now() }, [
      { room_code: code, seat: 'saud', token_hash: 'h', invite_hash: null, claimed_at: 1, last_seen: 1 },
    ]);
    await s.saveSnapshot(code, 1, 0, JSON.stringify({ version: 3, x: 1 }));
    // what Neon does when its compute suspends: every open connection is terminated
    const pg = await import('pg');
    const admin = new (pg as any).default.Client({ connectionString: url });
    await admin.connect();
    const killed = await admin.query('SELECT count(*)::int AS n FROM (SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()) t');
    await admin.end();
    expect(killed.rows[0].n).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 200)); // the pool notices the dead idle clients (error event, no crash)
    await s.saveSnapshot(code, 2, 30, JSON.stringify({ version: 3, x: 2 }));
    expect(JSON.parse((await s.loadSnapshot(code))!.state).x).toBe(2);
    expect(await s.logOrder(code, 'o_after_kill', 'saud', 2, '{}')).toBe(true);
    await s.close();
  });

  it('stores AI usage atomically, settings and private threads', async () => {
    const s = new PgStore(url!);
    await s.init();
    const month = 'T' + Math.random().toString(36).slice(2, 8);
    await Promise.all([s.aiAddUsage(month, { requests: 1, input_tokens: 100, cache_write_tokens: 40, cost_micro: 50 }), s.aiAddUsage(month, { requests: 1, input_tokens: 200, cache_write_tokens: 2, cost_micro: 70, refused: 1 })]);
    const u = await s.aiGetUsage(month);
    expect(u).toMatchObject({ requests: 2, input_tokens: 300, cache_write_tokens: 42, cost_micro: 120, refused: 1, output_tokens: 0 });
    await s.aiSetSettings({ limitUsd: 1, model: 'gpt-6-luna', enabled: true });
    expect(await s.aiGetSettings()).toMatchObject({ limitUsd: 1, model: 'gpt-6-luna' });
    await s.aiSaveThread('ROOMAI', 'saud', 'char:5', { messages: [{ role: 'user', text: 'سلام', at: 1 }], memory: ['وعد'] });
    expect((await s.aiGetThread('ROOMAI', 'saud', 'char:5'))?.memory).toEqual(['وعد']);
    expect(await s.aiGetThread('ROOMAI', 'lina', 'char:5')).toBeNull();
    await s.close();
  });
});
