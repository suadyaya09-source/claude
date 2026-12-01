// Persistent storage with versioned migrations. SQLite (built into Node 22) by
// default; PostgreSQL when DATABASE_URL is set. Game states are stored as
// gzip-compressed, versioned JSON snapshots, one per turn.

import { gzipSync, gunzipSync } from 'node:zlib';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface RoomRow {
  code: string;
  phase: 'lobby' | 'playing' | 'over';
  settings: any;
  setup: any; // per-seat lobby setups and ready flags
  creator: 'saud' | 'lina';
  turn: number;
  created_at: number;
  updated_at: number;
}

export interface SeatRow {
  room_code: string;
  seat: 'saud' | 'lina';
  token_hash: string | null;
  invite_hash: string | null;
  claimed_at: number | null;
  last_seen: number | null;
}

export interface Store {
  kind: string;
  init(): Promise<void>;
  createRoom(room: RoomRow, seats: SeatRow[]): Promise<void>;
  getRoom(code: string): Promise<RoomRow | null>;
  /** most recently active campaigns first (codes and phases only) */
  listRooms(limit: number): Promise<{ code: string; phase: string; turn: number; updated_at: number }[]>;
  updateRoom(code: string, patch: Partial<Pick<RoomRow, 'phase' | 'settings' | 'setup' | 'turn'>>): Promise<void>;
  getSeats(code: string): Promise<SeatRow[]>;
  updateSeat(code: string, seat: string, patch: Partial<SeatRow>): Promise<void>;
  saveSnapshot(code: string, turn: number, day: number, stateJson: string): Promise<void>;
  loadSnapshot(code: string, turn?: number): Promise<{ turn: number; state: string } | null>;
  listSnapshotTurns(code: string): Promise<number[]>;
  pruneSnapshots(code: string, keep: number[]): Promise<void>;
  saveGeo(code: string, geoJson: string): Promise<void>;
  loadGeo(code: string): Promise<string | null>;
  logOrder(code: string, oid: string, seat: string, turn: number, action: string): Promise<boolean>; // false if duplicate
  close(): Promise<void>;
  // --- AI (usage ledger, settings, private conversation threads)
  aiGetUsage(month: string): Promise<AiUsage>;
  aiAddUsage(month: string, d: Partial<AiUsage>): Promise<void>;
  aiGetSettings(): Promise<Record<string, unknown> | null>;
  aiSetSettings(data: Record<string, unknown>): Promise<void>;
  aiGetThread(code: string, seat: string, persona: string): Promise<AiThread | null>;
  aiSaveThread(code: string, seat: string, persona: string, data: AiThread): Promise<void>;
  // --- the story (chapters per crown and month)
  chapterSave(code: string, faction: number, turn: number, data: string): Promise<void>;
  chapterList(code: string, faction: number, beforeTurn: number | null, limit: number): Promise<{ turn: number; data: string; prose: string | null }[]>;
  chapterCount(code: string, faction: number): Promise<number>;
  chapterSetProse(code: string, faction: number, turn: number, prose: string): Promise<void>;
  chapterDeleteFrom(code: string, turn: number): Promise<void>;
}

export interface AiUsage {
  requests: number;
  input_tokens: number;
  cached_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
  cost_micro: number; // computed from the price table, in millionths of a dollar
  est_micro: number; // pre-request worst-case estimates (what the budget reserved)
  refused: number; // requests stopped by the budget
  errors: number;
}
export const AI_USAGE_KEYS = ['requests', 'input_tokens', 'cached_tokens', 'cache_write_tokens', 'output_tokens', 'reasoning_tokens', 'cost_micro', 'est_micro', 'refused', 'errors'] as const;
export const emptyUsage = (): AiUsage => ({ requests: 0, input_tokens: 0, cached_tokens: 0, cache_write_tokens: 0, output_tokens: 0, reasoning_tokens: 0, cost_micro: 0, est_micro: 0, refused: 0, errors: 0 });

export interface AiThread {
  messages: { role: 'user' | 'assistant'; text: string; at: number; seat?: string; day?: number; proposals?: unknown[] }[];
  memory: string[]; // persistent notes (character memories)
  updated?: number;
}

const MIGRATIONS: { version: number; sql: string[] }[] = [
  {
    version: 1,
    sql: [
      `CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, phase TEXT NOT NULL, settings TEXT NOT NULL, setup TEXT NOT NULL, creator TEXT NOT NULL, turn INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS seats (room_code TEXT NOT NULL, seat TEXT NOT NULL, token_hash TEXT, invite_hash TEXT, claimed_at BIGINT, last_seen BIGINT, PRIMARY KEY (room_code, seat))`,
      `CREATE TABLE IF NOT EXISTS snapshots (room_code TEXT NOT NULL, turn INTEGER NOT NULL, day INTEGER NOT NULL, state_version INTEGER NOT NULL, created_at BIGINT NOT NULL, state BLOB_TYPE NOT NULL, PRIMARY KEY (room_code, turn))`,
      `CREATE TABLE IF NOT EXISTS geo (room_code TEXT PRIMARY KEY, geo BLOB_TYPE NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS orders_log (room_code TEXT NOT NULL, oid TEXT NOT NULL, seat TEXT NOT NULL, turn INTEGER NOT NULL, action TEXT NOT NULL, created_at BIGINT NOT NULL, PRIMARY KEY (room_code, oid))`,
    ],
  },
  {
    version: 2,
    sql: [`CREATE INDEX IF NOT EXISTS snapshots_room ON snapshots (room_code, turn)`],
  },
  {
    // AI layer: only new tables, existing campaigns are untouched
    version: 3,
    sql: [
      `CREATE TABLE IF NOT EXISTS ai_usage (month TEXT PRIMARY KEY, requests BIGINT NOT NULL DEFAULT 0, input_tokens BIGINT NOT NULL DEFAULT 0, cached_tokens BIGINT NOT NULL DEFAULT 0, output_tokens BIGINT NOT NULL DEFAULT 0, reasoning_tokens BIGINT NOT NULL DEFAULT 0, cost_micro BIGINT NOT NULL DEFAULT 0, est_micro BIGINT NOT NULL DEFAULT 0, refused BIGINT NOT NULL DEFAULT 0, errors BIGINT NOT NULL DEFAULT 0, updated_at BIGINT NOT NULL DEFAULT 0)`,
      `CREATE TABLE IF NOT EXISTS ai_settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at BIGINT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS ai_threads (room_code TEXT NOT NULL, seat TEXT NOT NULL, persona TEXT NOT NULL, data TEXT NOT NULL, updated_at BIGINT NOT NULL, PRIMARY KEY (room_code, seat, persona))`,
    ],
  },
  {
    // newer models bill prompt-cache writes separately
    version: 4,
    sql: [`ALTER TABLE ai_usage ADD COLUMN cache_write_tokens BIGINT NOT NULL DEFAULT 0`],
  },
  {
    // the living story: one chapter per crown per month, built from real events
    version: 5,
    sql: [`CREATE TABLE IF NOT EXISTS chapters (room_code TEXT NOT NULL, faction INTEGER NOT NULL, turn INTEGER NOT NULL, data TEXT NOT NULL, prose TEXT, created_at BIGINT NOT NULL, PRIMARY KEY (room_code, faction, turn))`],
  },
];

const usageRow = (r: any): AiUsage => {
  const u = emptyUsage();
  if (r) for (const k of AI_USAGE_KEYS) u[k] = Number(r[k] ?? 0);
  return u;
};
/** Atomic "add these deltas to this month" (works in SQLite and PostgreSQL). */
function usageUpsert(ph: (i: number) => string): string {
  const cols = ['month', ...AI_USAGE_KEYS, 'updated_at'];
  const values = cols.map((_, i) => ph(i + 1)).join(', ');
  const adds = AI_USAGE_KEYS.map((k) => `${k} = ai_usage.${k} + excluded.${k}`).join(', ');
  return `INSERT INTO ai_usage (${cols.join(', ')}) VALUES (${values}) ON CONFLICT (month) DO UPDATE SET ${adds}, updated_at = excluded.updated_at`;
}

const STATE_VERSION_FROM = (json: string) => {
  const m = json.slice(0, 40).match(/"version":(\d+)/);
  return m ? Number(m[1]) : 0;
};

// ------------------------------------------------------------------ SQLite

export class SqliteStore implements Store {
  kind = 'sqlite';
  db: any;
  constructor(private file: string) {}
  async init() {
    const { DatabaseSync } = await import('node:sqlite');
    if (this.file !== ':memory:') mkdirSync(dirname(this.file), { recursive: true });
    this.db = new DatabaseSync(this.file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    this.db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at BIGINT NOT NULL)');
    const done = new Set<number>(this.db.prepare('SELECT version FROM schema_migrations').all().map((r: any) => Number(r.version)));
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      this.db.exec('BEGIN');
      try {
        for (const s of m.sql) this.db.exec(s.replace(/BLOB_TYPE/g, 'BLOB'));
        this.db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(m.version, Date.now());
        this.db.exec('COMMIT');
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      }
    }
  }
  async createRoom(room: RoomRow, seats: SeatRow[]) {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('INSERT INTO rooms (code, phase, settings, setup, creator, turn, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)').run(room.code, room.phase, JSON.stringify(room.settings), JSON.stringify(room.setup), room.creator, room.turn, room.created_at, room.updated_at);
      for (const s of seats) this.db.prepare('INSERT INTO seats (room_code, seat, token_hash, invite_hash, claimed_at, last_seen) VALUES (?,?,?,?,?,?)').run(s.room_code, s.seat, s.token_hash, s.invite_hash, s.claimed_at, s.last_seen);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  async listRooms(limit: number) {
    return (this.db.prepare('SELECT code, phase, turn, updated_at FROM rooms ORDER BY updated_at DESC LIMIT ?').all(limit) as any[]).map((r) => ({ code: r.code, phase: r.phase, turn: Number(r.turn), updated_at: Number(r.updated_at) }));
  }
  async getRoom(code: string) {
    const r = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
    if (!r) return null;
    return { ...r, settings: JSON.parse(r.settings), setup: JSON.parse(r.setup), turn: Number(r.turn), created_at: Number(r.created_at), updated_at: Number(r.updated_at) } as RoomRow;
  }
  async updateRoom(code: string, patch: any) {
    const sets: string[] = [];
    const vals: any[] = [];
    for (const [k, v] of Object.entries(patch)) {
      sets.push(`${k} = ?`);
      vals.push(typeof v === 'object' ? JSON.stringify(v) : v);
    }
    sets.push('updated_at = ?');
    vals.push(Date.now());
    this.db.prepare(`UPDATE rooms SET ${sets.join(', ')} WHERE code = ?`).run(...vals, code);
  }
  async getSeats(code: string) {
    return this.db.prepare('SELECT * FROM seats WHERE room_code = ?').all(code) as SeatRow[];
  }
  async updateSeat(code: string, seat: string, patch: Partial<SeatRow>) {
    const sets: string[] = [];
    const vals: any[] = [];
    for (const [k, v] of Object.entries(patch)) {
      sets.push(`${k} = ?`);
      vals.push(v);
    }
    this.db.prepare(`UPDATE seats SET ${sets.join(', ')} WHERE room_code = ? AND seat = ?`).run(...vals, code, seat);
  }
  async saveSnapshot(code: string, turn: number, day: number, stateJson: string) {
    this.db.prepare('INSERT INTO snapshots (room_code, turn, day, state_version, created_at, state) VALUES (?,?,?,?,?,?) ON CONFLICT(room_code, turn) DO UPDATE SET day = excluded.day, state_version = excluded.state_version, created_at = excluded.created_at, state = excluded.state').run(
      code, turn, day, STATE_VERSION_FROM(stateJson), Date.now(), gzipSync(stateJson),
    );
  }
  async loadSnapshot(code: string, turn?: number) {
    const r = turn === undefined
      ? this.db.prepare('SELECT turn, state FROM snapshots WHERE room_code = ? ORDER BY turn DESC LIMIT 1').get(code)
      : this.db.prepare('SELECT turn, state FROM snapshots WHERE room_code = ? AND turn = ?').get(code, turn);
    if (!r) return null;
    return { turn: Number(r.turn), state: gunzipSync(Buffer.from(r.state)).toString('utf8') };
  }
  async listSnapshotTurns(code: string) {
    return this.db.prepare('SELECT turn FROM snapshots WHERE room_code = ? ORDER BY turn').all(code).map((r: any) => Number(r.turn));
  }
  async pruneSnapshots(code: string, keep: number[]) {
    const all = await this.listSnapshotTurns(code);
    const k = new Set(keep);
    for (const t of all) if (!k.has(t)) this.db.prepare('DELETE FROM snapshots WHERE room_code = ? AND turn = ?').run(code, t);
  }
  async saveGeo(code: string, geoJson: string) {
    this.db.prepare('INSERT INTO geo (room_code, geo) VALUES (?, ?) ON CONFLICT(room_code) DO UPDATE SET geo = excluded.geo').run(code, gzipSync(geoJson));
  }
  async loadGeo(code: string) {
    const r = this.db.prepare('SELECT geo FROM geo WHERE room_code = ?').get(code);
    return r ? gunzipSync(Buffer.from(r.geo)).toString('utf8') : null;
  }
  async logOrder(code: string, oid: string, seat: string, turn: number, action: string) {
    try {
      this.db.prepare('INSERT INTO orders_log (room_code, oid, seat, turn, action, created_at) VALUES (?,?,?,?,?,?)').run(code, oid, seat, turn, action, Date.now());
      return true;
    } catch {
      return false;
    }
  }
  async aiGetUsage(month: string) {
    return usageRow(this.db.prepare('SELECT * FROM ai_usage WHERE month = ?').get(month));
  }
  async aiAddUsage(month: string, d: Partial<AiUsage>) {
    this.db.prepare(usageUpsert(() => '?')).run(month, ...AI_USAGE_KEYS.map((k) => Math.round(d[k] ?? 0)), Date.now());
  }
  async aiGetSettings() {
    const r = this.db.prepare('SELECT data FROM ai_settings WHERE id = 1').get();
    return r ? JSON.parse(r.data) : null;
  }
  async aiSetSettings(data: Record<string, unknown>) {
    this.db.prepare('INSERT INTO ai_settings (id, data, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').run(JSON.stringify(data), Date.now());
  }
  async aiGetThread(code: string, seat: string, persona: string) {
    const r = this.db.prepare('SELECT data FROM ai_threads WHERE room_code = ? AND seat = ? AND persona = ?').get(code, seat, persona);
    return r ? (JSON.parse(r.data) as AiThread) : null;
  }
  async aiSaveThread(code: string, seat: string, persona: string, data: AiThread) {
    this.db.prepare('INSERT INTO ai_threads (room_code, seat, persona, data, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(room_code, seat, persona) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').run(code, seat, persona, JSON.stringify(data), Date.now());
  }
  async chapterSave(code: string, faction: number, turn: number, data: string) {
    this.db.prepare('INSERT INTO chapters (room_code, faction, turn, data, prose, created_at) VALUES (?,?,?,?,NULL,?) ON CONFLICT(room_code, faction, turn) DO UPDATE SET data = excluded.data, prose = NULL').run(code, faction, turn, data, Date.now());
  }
  async chapterList(code: string, faction: number, beforeTurn: number | null, limit: number) {
    const rows = beforeTurn === null
      ? this.db.prepare('SELECT turn, data, prose FROM chapters WHERE room_code = ? AND faction = ? ORDER BY turn DESC LIMIT ?').all(code, faction, limit)
      : this.db.prepare('SELECT turn, data, prose FROM chapters WHERE room_code = ? AND faction = ? AND turn < ? ORDER BY turn DESC LIMIT ?').all(code, faction, beforeTurn, limit);
    return rows.map((r: any) => ({ turn: Number(r.turn), data: r.data, prose: r.prose ?? null }));
  }
  async chapterCount(code: string, faction: number) {
    return Number(this.db.prepare('SELECT COUNT(*) AS n FROM chapters WHERE room_code = ? AND faction = ?').get(code, faction).n);
  }
  async chapterSetProse(code: string, faction: number, turn: number, prose: string) {
    this.db.prepare('UPDATE chapters SET prose = ? WHERE room_code = ? AND faction = ? AND turn = ?').run(prose, code, faction, turn);
  }
  async chapterDeleteFrom(code: string, turn: number) {
    this.db.prepare('DELETE FROM chapters WHERE room_code = ? AND turn >= ?').run(code, turn);
  }
  async close() {
    this.db?.close();
  }
}

// ------------------------------------------------------------------ PostgreSQL

// Errors that mean "the connection went away", not "the query was wrong".
// Serverless Postgres (Neon) closes idle connections when its compute scales to
// zero and takes a moment to wake up again, so these are retried.
const TRANSIENT_CODES = new Set(['57P01', '57P02', '57P03', '08000', '08001', '08003', '08004', '08006', '53300', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);
export function isTransientDbError(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  if (!err) return false;
  if (err.code && TRANSIENT_CODES.has(err.code)) return true;
  return /Connection terminated|connection timeout|timeout exceeded when trying to connect|terminating connection|Client has encountered a connection error|Connection ended unexpectedly|socket hang up|compute is not ready|endpoint is disabled/i.test(err.message ?? '');
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Connection options for a DATABASE_URL: verified TLS whenever the URL asks for
 *  TLS, and SCRAM channel binding when the URL requires it (Neon does). */
export function pgConfig(url: string) {
  const u = new URL(url);
  const mode = u.searchParams.get('sslmode');
  // pg already treats require/prefer/verify-ca as verify-full; say so explicitly
  // so the certificate is always checked against the system CA store.
  if (mode && ['require', 'prefer', 'verify-ca'].includes(mode)) u.searchParams.set('sslmode', 'verify-full');
  const channelBinding = u.searchParams.get('channel_binding') === 'require';
  u.searchParams.delete('channel_binding');
  return {
    connectionString: u.toString(),
    enableChannelBinding: channelBinding,
    max: Number(process.env.PG_POOL_MAX ?? 4),
    // Close idle connections quickly so a serverless database can scale to zero
    // between play sessions (saves free-tier compute hours).
    idleTimeoutMillis: Number(process.env.PG_IDLE_MS ?? 20_000),
    // A sleeping Neon compute needs a few seconds to wake.
    connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS ?? 20_000),
    keepAlive: true,
  };
}

export class PgStore implements Store {
  kind = 'postgres';
  pool: any;
  constructor(private url: string) {}
  /** Runs fn, retrying with backoff when the connection (not the query) failed. */
  async retry<T>(fn: () => Promise<T>, attempts = Number(process.env.PG_RETRIES ?? 5)): Promise<T> {
    for (let i = 0; ; i++) {
      try {
        return await fn();
      } catch (e) {
        if (i >= attempts - 1 || !isTransientDbError(e)) throw e;
        console.warn(`database connection problem (${(e as Error).message}); retry ${i + 1}/${attempts - 1}`);
        await sleep(Math.min(8_000, 400 * 2 ** i));
      }
    }
  }
  q(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount: number }> {
    return this.retry(() => this.pool.query(sql, params));
  }
  /** One transaction; the whole transaction is retried if the connection drops. */
  tx(fn: (client: any) => Promise<void>) {
    return this.retry(async () => {
      const client = await this.pool.connect();
      let broken = false;
      try {
        await client.query('BEGIN');
        await fn(client);
        await client.query('COMMIT');
      } catch (e) {
        broken = isTransientDbError(e);
        if (!broken) await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release(broken ? true : undefined);
      }
    });
  }
  async init() {
    const pg = await import('pg');
    const Pool = (pg as any).default?.Pool ?? (pg as any).Pool;
    this.pool = new Pool(pgConfig(this.url));
    // An idle connection closed by the server must not crash the process; the
    // pool drops it and opens a fresh one on the next query.
    this.pool.on('error', (e: Error) => console.warn('database connection closed by server:', e.message));
    // At start-up the database may still be waking up: keep trying for ~2 min.
    await this.retry(() => this.pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at BIGINT NOT NULL)'), 12);
    const done = new Set<number>((await this.q('SELECT version FROM schema_migrations')).rows.map((r: any) => Number(r.version)));
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      await this.tx(async (client) => {
        for (const s of m.sql) await client.query(s.replace(/BLOB_TYPE/g, 'BYTEA'));
        await client.query('INSERT INTO schema_migrations (version, applied_at) VALUES ($1, $2) ON CONFLICT DO NOTHING', [m.version, Date.now()]);
      });
    }
  }
  async createRoom(room: RoomRow, seats: SeatRow[]) {
    await this.tx(async (client) => {
      await client.query('INSERT INTO rooms (code, phase, settings, setup, creator, turn, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [room.code, room.phase, JSON.stringify(room.settings), JSON.stringify(room.setup), room.creator, room.turn, room.created_at, room.updated_at]);
      for (const s of seats) await client.query('INSERT INTO seats (room_code, seat, token_hash, invite_hash, claimed_at, last_seen) VALUES ($1,$2,$3,$4,$5,$6)', [s.room_code, s.seat, s.token_hash, s.invite_hash, s.claimed_at, s.last_seen]);
    });
  }
  async listRooms(limit: number) {
    return (await this.q('SELECT code, phase, turn, updated_at FROM rooms ORDER BY updated_at DESC LIMIT $1', [limit])).rows.map((r: any) => ({ code: r.code, phase: r.phase, turn: Number(r.turn), updated_at: Number(r.updated_at) }));
  }
  async getRoom(code: string) {
    const r = (await this.q('SELECT * FROM rooms WHERE code = $1', [code])).rows[0];
    if (!r) return null;
    return { ...r, settings: JSON.parse(r.settings), setup: JSON.parse(r.setup), turn: Number(r.turn), created_at: Number(r.created_at), updated_at: Number(r.updated_at) } as RoomRow;
  }
  async updateRoom(code: string, patch: any) {
    const sets: string[] = [];
    const vals: any[] = [];
    let i = 1;
    for (const [k, v] of Object.entries(patch)) {
      sets.push(`${k} = $${i++}`);
      vals.push(typeof v === 'object' ? JSON.stringify(v) : v);
    }
    sets.push(`updated_at = $${i++}`);
    vals.push(Date.now());
    vals.push(code);
    await this.q(`UPDATE rooms SET ${sets.join(', ')} WHERE code = $${i}`, vals);
  }
  async getSeats(code: string) {
    return (await this.q('SELECT * FROM seats WHERE room_code = $1', [code])).rows as SeatRow[];
  }
  async updateSeat(code: string, seat: string, patch: Partial<SeatRow>) {
    const sets: string[] = [];
    const vals: any[] = [];
    let i = 1;
    for (const [k, v] of Object.entries(patch)) {
      sets.push(`${k} = $${i++}`);
      vals.push(v);
    }
    vals.push(code, seat);
    await this.q(`UPDATE seats SET ${sets.join(', ')} WHERE room_code = $${i} AND seat = $${i + 1}`, vals);
  }
  async saveSnapshot(code: string, turn: number, day: number, stateJson: string) {
    await this.q(
      'INSERT INTO snapshots (room_code, turn, day, state_version, created_at, state) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (room_code, turn) DO UPDATE SET day = EXCLUDED.day, state_version = EXCLUDED.state_version, created_at = EXCLUDED.created_at, state = EXCLUDED.state',
      [code, turn, day, STATE_VERSION_FROM(stateJson), Date.now(), gzipSync(stateJson)],
    );
  }
  async loadSnapshot(code: string, turn?: number) {
    const r = turn === undefined
      ? (await this.q('SELECT turn, state FROM snapshots WHERE room_code = $1 ORDER BY turn DESC LIMIT 1', [code])).rows[0]
      : (await this.q('SELECT turn, state FROM snapshots WHERE room_code = $1 AND turn = $2', [code, turn])).rows[0];
    if (!r) return null;
    return { turn: Number(r.turn), state: gunzipSync(r.state).toString('utf8') };
  }
  async listSnapshotTurns(code: string) {
    return (await this.q('SELECT turn FROM snapshots WHERE room_code = $1 ORDER BY turn', [code])).rows.map((r: any) => Number(r.turn));
  }
  async pruneSnapshots(code: string, keep: number[]) {
    await this.q('DELETE FROM snapshots WHERE room_code = $1 AND NOT (turn = ANY($2::int[]))', [code, keep]);
  }
  async saveGeo(code: string, geoJson: string) {
    await this.q('INSERT INTO geo (room_code, geo) VALUES ($1, $2) ON CONFLICT (room_code) DO UPDATE SET geo = EXCLUDED.geo', [code, gzipSync(geoJson)]);
  }
  async loadGeo(code: string) {
    const r = (await this.q('SELECT geo FROM geo WHERE room_code = $1', [code])).rows[0];
    return r ? gunzipSync(r.geo).toString('utf8') : null;
  }
  async logOrder(code: string, oid: string, seat: string, turn: number, action: string) {
    const now = Date.now();
    return this.retry(async () => {
      const r = await this.pool.query('INSERT INTO orders_log (room_code, oid, seat, turn, action, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING', [code, oid, seat, turn, action, now]);
      if (r.rowCount === 1) return true;
      // After a dropped connection the first attempt may have been committed
      // without us seeing the reply: that row is ours, not a duplicate.
      const ex = (await this.pool.query('SELECT created_at, seat FROM orders_log WHERE room_code = $1 AND oid = $2', [code, oid])).rows[0];
      return !!ex && Number(ex.created_at) === now && ex.seat === seat;
    });
  }
  async aiGetUsage(month: string) {
    return usageRow((await this.q('SELECT * FROM ai_usage WHERE month = $1', [month])).rows[0]);
  }
  async aiAddUsage(month: string, d: Partial<AiUsage>) {
    await this.q(usageUpsert((i) => '$' + i), [month, ...AI_USAGE_KEYS.map((k) => Math.round(d[k] ?? 0)), Date.now()]);
  }
  async aiGetSettings() {
    const r = (await this.q('SELECT data FROM ai_settings WHERE id = 1')).rows[0];
    return r ? JSON.parse(r.data) : null;
  }
  async aiSetSettings(data: Record<string, unknown>) {
    await this.q('INSERT INTO ai_settings (id, data, updated_at) VALUES (1, $1, $2) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at', [JSON.stringify(data), Date.now()]);
  }
  async aiGetThread(code: string, seat: string, persona: string) {
    const r = (await this.q('SELECT data FROM ai_threads WHERE room_code = $1 AND seat = $2 AND persona = $3', [code, seat, persona])).rows[0];
    return r ? (JSON.parse(r.data) as AiThread) : null;
  }
  async aiSaveThread(code: string, seat: string, persona: string, data: AiThread) {
    await this.q('INSERT INTO ai_threads (room_code, seat, persona, data, updated_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (room_code, seat, persona) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at', [code, seat, persona, JSON.stringify(data), Date.now()]);
  }
  async chapterSave(code: string, faction: number, turn: number, data: string) {
    await this.q('INSERT INTO chapters (room_code, faction, turn, data, prose, created_at) VALUES ($1,$2,$3,$4,NULL,$5) ON CONFLICT (room_code, faction, turn) DO UPDATE SET data = EXCLUDED.data, prose = NULL', [code, faction, turn, data, Date.now()]);
  }
  async chapterList(code: string, faction: number, beforeTurn: number | null, limit: number) {
    const rows = beforeTurn === null
      ? (await this.q('SELECT turn, data, prose FROM chapters WHERE room_code = $1 AND faction = $2 ORDER BY turn DESC LIMIT $3', [code, faction, limit])).rows
      : (await this.q('SELECT turn, data, prose FROM chapters WHERE room_code = $1 AND faction = $2 AND turn < $3 ORDER BY turn DESC LIMIT $4', [code, faction, beforeTurn, limit])).rows;
    return rows.map((r: any) => ({ turn: Number(r.turn), data: r.data, prose: r.prose ?? null }));
  }
  async chapterCount(code: string, faction: number) {
    return Number((await this.q('SELECT COUNT(*) AS n FROM chapters WHERE room_code = $1 AND faction = $2', [code, faction])).rows[0].n);
  }
  async chapterSetProse(code: string, faction: number, turn: number, prose: string) {
    await this.q('UPDATE chapters SET prose = $1 WHERE room_code = $2 AND faction = $3 AND turn = $4', [prose, code, faction, turn]);
  }
  async chapterDeleteFrom(code: string, turn: number) {
    await this.q('DELETE FROM chapters WHERE room_code = $1 AND turn >= $2', [code, turn]);
  }
  async close() {
    await this.pool?.end();
  }
}

export function openStore(): Store {
  if (process.env.DATABASE_URL) return new PgStore(process.env.DATABASE_URL);
  return new SqliteStore(process.env.SQLITE_FILE ?? './data/two-crowns.sqlite');
}
