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
];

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
  async close() {
    this.db?.close();
  }
}

// ------------------------------------------------------------------ PostgreSQL

export class PgStore implements Store {
  kind = 'postgres';
  pool: any;
  constructor(private url: string) {}
  async init() {
    const pg = await import('pg');
    const Pool = (pg as any).default?.Pool ?? (pg as any).Pool;
    this.pool = new Pool({ connectionString: this.url, max: 8, ssl: /sslmode=require/.test(this.url) ? { rejectUnauthorized: false } : undefined });
    await this.pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at BIGINT NOT NULL)');
    const done = new Set<number>((await this.pool.query('SELECT version FROM schema_migrations')).rows.map((r: any) => Number(r.version)));
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        for (const s of m.sql) await client.query(s.replace(/BLOB_TYPE/g, 'BYTEA'));
        await client.query('INSERT INTO schema_migrations (version, applied_at) VALUES ($1, $2)', [m.version, Date.now()]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }
  }
  async createRoom(room: RoomRow, seats: SeatRow[]) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO rooms (code, phase, settings, setup, creator, turn, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [room.code, room.phase, JSON.stringify(room.settings), JSON.stringify(room.setup), room.creator, room.turn, room.created_at, room.updated_at]);
      for (const s of seats) await client.query('INSERT INTO seats (room_code, seat, token_hash, invite_hash, claimed_at, last_seen) VALUES ($1,$2,$3,$4,$5,$6)', [s.room_code, s.seat, s.token_hash, s.invite_hash, s.claimed_at, s.last_seen]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  async getRoom(code: string) {
    const r = (await this.pool.query('SELECT * FROM rooms WHERE code = $1', [code])).rows[0];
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
    await this.pool.query(`UPDATE rooms SET ${sets.join(', ')} WHERE code = $${i}`, vals);
  }
  async getSeats(code: string) {
    return (await this.pool.query('SELECT * FROM seats WHERE room_code = $1', [code])).rows as SeatRow[];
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
    await this.pool.query(`UPDATE seats SET ${sets.join(', ')} WHERE room_code = $${i} AND seat = $${i + 1}`, vals);
  }
  async saveSnapshot(code: string, turn: number, day: number, stateJson: string) {
    await this.pool.query(
      'INSERT INTO snapshots (room_code, turn, day, state_version, created_at, state) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (room_code, turn) DO UPDATE SET day = EXCLUDED.day, state_version = EXCLUDED.state_version, created_at = EXCLUDED.created_at, state = EXCLUDED.state',
      [code, turn, day, STATE_VERSION_FROM(stateJson), Date.now(), gzipSync(stateJson)],
    );
  }
  async loadSnapshot(code: string, turn?: number) {
    const r = turn === undefined
      ? (await this.pool.query('SELECT turn, state FROM snapshots WHERE room_code = $1 ORDER BY turn DESC LIMIT 1', [code])).rows[0]
      : (await this.pool.query('SELECT turn, state FROM snapshots WHERE room_code = $1 AND turn = $2', [code, turn])).rows[0];
    if (!r) return null;
    return { turn: Number(r.turn), state: gunzipSync(r.state).toString('utf8') };
  }
  async listSnapshotTurns(code: string) {
    return (await this.pool.query('SELECT turn FROM snapshots WHERE room_code = $1 ORDER BY turn', [code])).rows.map((r: any) => Number(r.turn));
  }
  async pruneSnapshots(code: string, keep: number[]) {
    await this.pool.query('DELETE FROM snapshots WHERE room_code = $1 AND NOT (turn = ANY($2::int[]))', [code, keep]);
  }
  async saveGeo(code: string, geoJson: string) {
    await this.pool.query('INSERT INTO geo (room_code, geo) VALUES ($1, $2) ON CONFLICT (room_code) DO UPDATE SET geo = EXCLUDED.geo', [code, gzipSync(geoJson)]);
  }
  async loadGeo(code: string) {
    const r = (await this.pool.query('SELECT geo FROM geo WHERE room_code = $1', [code])).rows[0];
    return r ? gunzipSync(r.geo).toString('utf8') : null;
  }
  async logOrder(code: string, oid: string, seat: string, turn: number, action: string) {
    const r = await this.pool.query('INSERT INTO orders_log (room_code, oid, seat, turn, action, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING', [code, oid, seat, turn, action, Date.now()]);
    return r.rowCount === 1;
  }
  async close() {
    await this.pool?.end();
  }
}

export function openStore(): Store {
  if (process.env.DATABASE_URL) return new PgStore(process.env.DATABASE_URL);
  return new SqliteStore(process.env.SQLITE_FILE ?? './data/two-crowns.sqlite');
}
