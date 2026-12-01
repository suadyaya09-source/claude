// Start-up self-check after an upgrade: every recent stored campaign is read,
// upgraded in memory to the current save version, and its story is rebuilt
// for the last month as a dry run. Nothing is written: a campaign is only
// saved in its new form when it is next played. The summary (counts only) is
// reported by /api/health; codes appear only in the server log.

import type { Store } from './store';
import { migrateState } from './migrate';
import { buildChapter } from '../sim/story';
import { STATE_VERSION } from '../sim/types';

export interface SelfCheck { at: number; checked: number; ok: number; failed: number; upgraded: number; running: boolean }
export const selfCheckResult: SelfCheck = { at: 0, checked: 0, ok: 0, failed: 0, upgraded: 0, running: false };

export async function selfCheck(store: Store, limit = 40): Promise<SelfCheck> {
  const r = selfCheckResult;
  Object.assign(r, { at: Date.now(), checked: 0, ok: 0, failed: 0, upgraded: 0, running: true });
  try {
    for (const room of await store.listRooms(limit)) {
      const snap = await store.loadSnapshot(room.code);
      if (!snap) continue;
      r.checked++;
      try {
        const raw = JSON.parse(snap.state);
        const from = raw.version;
        const st = migrateState(raw);
        for (const seat of ['saud', 'lina'] as const) {
          if (st.players[seat].ai) continue;
          buildChapter(st, seat, Math.max(0, st.day - 30), st.day + 1, 0, st.turn);
        }
        r.ok++;
        if (from < STATE_VERSION) r.upgraded++;
        console.log(`[selfcheck] ${room.code}: save v${from} → v${STATE_VERSION} in memory, turn ${st.turn}, ${st.events.length} events, story ok`);
      } catch (e) {
        r.failed++;
        console.warn(`[selfcheck] ${room.code}: FAILED: ${(e as Error).message}`);
      }
    }
  } finally {
    r.running = false;
  }
  return r;
}
