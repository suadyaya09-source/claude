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
});
