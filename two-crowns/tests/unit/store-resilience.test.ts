// Behaviour of the PostgreSQL store when the database connection is unreliable
// (serverless Postgres closes idle connections and sleeps between sessions).
import { describe, expect, it } from 'vitest';
import { PgStore, isTransientDbError, pgConfig } from '../../src/server/store';

describe('pgConfig', () => {
  it('always verifies TLS certificates when the URL asks for TLS', () => {
    const c = pgConfig('postgresql://u:p@ep-x.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require');
    const u = new URL(c.connectionString);
    expect(u.searchParams.get('sslmode')).toBe('verify-full');
    expect(u.searchParams.has('channel_binding')).toBe(false);
    expect(c.enableChannelBinding).toBe(true);
    expect(c.idleTimeoutMillis).toBeGreaterThan(0);
    expect(c.connectionTimeoutMillis).toBeGreaterThanOrEqual(10_000);
  });
  it('leaves plain local URLs alone', () => {
    const c = pgConfig('postgres://u:p@localhost:5432/db');
    expect(new URL(c.connectionString).searchParams.get('sslmode')).toBeNull();
    expect(c.enableChannelBinding).toBe(false);
  });
});

describe('isTransientDbError', () => {
  it('recognises dropped or sleeping connections', () => {
    expect(isTransientDbError(Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' }))).toBe(true);
    expect(isTransientDbError(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }))).toBe(true);
    expect(isTransientDbError(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(isTransientDbError(new Error('timeout exceeded when trying to connect'))).toBe(true);
  });
  it('does not retry real query errors', () => {
    expect(isTransientDbError(Object.assign(new Error('duplicate key value'), { code: '23505' }))).toBe(false);
    expect(isTransientDbError(Object.assign(new Error('syntax error'), { code: '42601' }))).toBe(false);
    expect(isTransientDbError(null)).toBe(false);
  });
});

/** A fake pg pool whose first `failures` queries fail as if the connection dropped. */
function flakyPool(failures: number, onQuery: (sql: string, params: unknown[]) => { rows: any[]; rowCount: number }) {
  let left = failures;
  const calls: string[] = [];
  return {
    calls,
    query: async (sql: string, params: unknown[] = []) => {
      calls.push(sql);
      const res = onQuery(sql, params); // the statement reaches the database…
      if (left-- > 0) throw Object.assign(new Error('Connection terminated unexpectedly'), {}); // …but the reply is lost
      return res;
    },
  };
}

describe('PgStore retries', () => {
  process.env.PG_RETRIES = '4';
  it('retries a read after a dropped connection', async () => {
    const s = new PgStore('postgres://x');
    s.pool = flakyPool(2, () => ({ rows: [{ turn: 7 }], rowCount: 1 }));
    expect(await s.listSnapshotTurns('ROOM01')).toEqual([7]);
    expect(s.pool.calls.length).toBe(3);
  }, 20_000);
  it('gives up after the retry budget and surfaces the error', async () => {
    const s = new PgStore('postgres://x');
    s.pool = flakyPool(99, () => ({ rows: [], rowCount: 0 }));
    await expect(s.listSnapshotTurns('ROOM01')).rejects.toThrow(/terminated/);
  }, 20_000);
  it('does not mistake its own committed-but-unacknowledged order for a duplicate', async () => {
    const rows = new Map<string, { created_at: number; seat: string }>();
    const s = new PgStore('postgres://x');
    s.pool = flakyPool(1, (sql, p) => {
      if (sql.startsWith('INSERT INTO orders_log')) {
        const key = `${p[0]}/${p[1]}`;
        if (rows.has(key)) return { rows: [], rowCount: 0 };
        rows.set(key, { created_at: p[5] as number, seat: p[2] as string });
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('SELECT created_at')) {
        const r = rows.get(`${p[0]}/${p[1]}`);
        return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
      }
      throw new Error('unexpected ' + sql);
    });
    // first INSERT commits but its reply is lost; the retry must still say "fresh"
    expect(await s.logOrder('ROOM01', 'o_abc', 'saud', 3, '{}')).toBe(true);
    // a genuine resend later is a duplicate
    await new Promise((r) => setTimeout(r, 2));
    expect(await s.logOrder('ROOM01', 'o_abc', 'saud', 3, '{}')).toBe(false);
  }, 20_000);
});
