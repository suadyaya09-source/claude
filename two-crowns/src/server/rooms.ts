// Private campaigns: invitation codes, seat tokens, the lobby, authoritative
// turn resolution, persistence, reconnection, duplicate-order protection and
// per-room serialisation of every mutation.

import { ffBlockers, ffInterruption } from '../sim/fastforward';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { WebSocket } from 'ws';
import { createGame, type PlayerSetup } from '../sim/create';
import { resolveTurn } from '../sim/turn';
import { buildView } from '../sim/view';
import { buildChapter, type Chapter } from '../sim/story';
import { applyAction } from '../sim/actions';
import { sendLetter } from '../sim/bilateral';
import { interpretCommand } from '../sim/command';
import { DIFFICULTY } from '../sim/constants';
import { Rng } from '../sim/rng';
import { STATE_VERSION, type GameState, type Seat, type Settings } from '../sim/types';
import { clientMessage, type ClientMessage } from './protocol';
import type { Store, RoomRow, SeatRow } from './store';
import { AiService, type AiReply, type RoomHandle } from './ai/engine';
import { fallbackReport, looksInformational } from './ai/digest';
import { decreeRules, projectPreview, type Preview } from './decree';
import { activityDecree, scopeActivityProposals } from './activity-decree';
import { decisionDecree, scopeDecisionProposals } from './decision-decree';
import { reconcilePreviews } from './royal-intent';
import type { CustomSpec } from '../sim/types';
import { migrateState } from './migrate';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SEATS: Seat[] = ['saud', 'lina'];
// Debounce for writing the current turn's snapshot after a change. Shutdown
// (SIGTERM, which Render sends before stopping or sleeping) always saves.
const SAVE_DEBOUNCE_MS = Number(process.env.SAVE_DEBOUNCE_MS ?? 400);

export function sha256(s: string) {
  return createHash('sha256').update(s).digest('hex');
}
export function randomCode(n: number) {
  const bytes = randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}
export function randomToken() {
  return 'tc_' + randomBytes(32).toString('base64url');
}
function safeEq(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const DEFAULT_SETTINGS: Settings = { difficulty: 'sovereign', solo: false, autoAdvanceMinutes: 0, maxYears: 40, turnLength: 'month' };

interface Conn {
  ws: WebSocket;
  seat: Seat;
  msgTimes: number[];
}

interface Lobby {
  setups: Record<Seat, PlayerSetup>;
  ready: Record<Seat, boolean>;
  joined: Record<Seat, boolean>;
}

export class Room {
  code: string;
  row: RoomRow;
  state: GameState | null = null;
  geoJson: string | null = null;
  conns = new Set<Conn>();
  lock: Promise<unknown> = Promise.resolve();
  saveTimer: NodeJS.Timeout | null = null;
  autoTimer: NodeJS.Timeout | null = null;
  lastResolved = Date.now();
  rewindRequest: Seat | null = null;
  /** peaceful fast-forward asked by one crown, waiting for the other's consent */
  ffRequest: { by: Seat; months: number } | null = null;
  ffRunning = false;
  constructor(row: RoomRow, private mgr: RoomManager) {
    this.code = row.code;
    this.row = row;
  }
  get lobby(): Lobby {
    return this.row.setup as Lobby;
  }
  /** Serialise all mutations of this room. */
  run<T>(fn: () => Promise<T> | T): Promise<T> {
    const p = this.lock.then(fn, fn);
    this.lock = p.catch(() => undefined);
    return p;
  }
  online(): Record<Seat, boolean> {
    const o = { saud: false, lina: false };
    for (const c of this.conns) o[c.seat] = true;
    return o;
  }
  send(c: Conn, msg: unknown) {
    if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
  }
  broadcastLobby() {
    for (const c of this.conns) this.send(c, { type: 'lobby', lobby: this.lobbyView(c.seat) });
  }
  lobbyView(seat: Seat) {
    return { code: this.code, phase: this.row.phase, settings: this.row.settings, creator: this.row.creator, you: seat, setups: this.lobby.setups, ready: this.lobby.ready, joined: this.lobby.joined, online: this.online(), ai: this.mgr.ai.available() };
  }
  pushViews(reason: string, extra: Record<string, unknown> = {}) {
    if (!this.state) return;
    for (const c of this.conns) this.pushView(c, reason, extra);
  }
  pushView(c: Conn, reason: string, extra: Record<string, unknown> = {}) {
    if (!this.state) return;
    const view = buildView(this.state, c.seat);
    this.send(c, { type: 'view', reason, view, online: this.online(), rewindRequest: this.rewindRequest, ff: this.ffRequest, ffBlockers: ffBlockers(this.state), aiAssist: this.mgr.ai.available(), ...extra });
  }
  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.run(() => this.saveNow()).catch((e) => {
        // database unreachable even after retries: keep the state in memory and try again
        console.error(`[room ${this.code}] save failed, retrying in 5 s:`, (e as Error).message);
        setTimeout(() => this.scheduleSave(), 5_000);
      });
    }, SAVE_DEBOUNCE_MS);
  }
  async saveNow() {
    if (!this.state) return;
    await this.mgr.store.saveSnapshot(this.code, this.state.turn, this.state.day, JSON.stringify(this.state));
  }
  armAutoAdvance() {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = null;
    const st = this.state;
    if (!st || st.over) return;
    const mins = st.settings.autoAdvanceMinutes;
    const both = SEATS.every((s) => st.players[s].autoAdvance || st.players[s].ai || st.players[s].defeated);
    if (!mins || !both) return;
    const wait = Math.max(5_000, mins * 60_000 - (Date.now() - this.lastResolved));
    this.autoTimer = setTimeout(() => {
      this.run(() => this.resolve('auto')).catch((e) => {
        console.error(`[room ${this.code}] auto-advance failed:`, (e as Error).message);
        this.scheduleSave();
      });
    }, wait);
  }
  async resolve(trigger: string) {
    const st = this.state;
    if (!st || st.over) return;
    const fromTurn = st.turn;
    const fromDay = st.day;
    resolveTurn(st);
    this.lastResolved = Date.now();
    this.rewindRequest = null;
    await this.saveNow();
    await this.mgr.store.updateRoom(this.code, { turn: st.turn, phase: st.over ? 'over' : 'playing' });
    const keep = this.keepTurns(await this.mgr.store.listSnapshotTurns(this.code));
    await this.mgr.store.pruneSnapshots(this.code, keep);
    // the month that just ended becomes a chapter of each crown's story (from real events only)
    const chapters = new Map<Seat, Chapter>();
    for (const seat of SEATS) {
      if (st.players[seat].ai) continue;
      try {
        const fid = st.players[seat].faction;
        const number = (await this.mgr.store.chapterCount(this.code, fid)) + 1;
        const ch = buildChapter(st, seat, fromDay, st.day + 1, number, fromTurn);
        await this.mgr.store.chapterSave(this.code, fid, fromTurn, JSON.stringify(ch));
        chapters.set(seat, ch);
      } catch (e) {
        console.warn(`[room ${this.code}] chapter not saved:`, (e as Error).message);
      }
    }
    this.pushViews('turn', { fromTurn, trigger });
    for (const c of this.conns) {
      const ch = chapters.get(c.seat);
      if (ch) this.send(c, { type: 'chapter', chapter: { ...ch, prose: null }, fresh: true });
    }
    this.armAutoAdvance();
  }
  keepTurns(all: number[]) {
    const last = all.slice(-30);
    return [...new Set([...last, ...all.filter((t) => t % 12 === 1), all[0]])].filter((x) => x !== undefined);
  }
  allReady(): boolean {
    const st = this.state!;
    return SEATS.every((s) => st.players[s].ready || st.players[s].ai || st.players[s].defeated);
  }
}

export class RoomManager {
  rooms = new Map<string, Room>();
  ai: AiService;
  constructor(public store: Store, ai?: AiService) {
    this.ai = ai ?? new AiService(store);
  }

  /** Send to every open connection of one seat (a reply survives a reconnect to another tab). */
  sendToSeat(room: Room, seat: Seat, msg: unknown) {
    for (const c of room.conns) if (c.seat === seat) room.send(c, msg);
  }
  private handleOf(room: Room): RoomHandle {
    return { code: room.code, state: () => room.state! };
  }
  /**
   * AI work runs OUTSIDE the room lock: a slow model reply must never hold up
   * orders, letters or turn resolution for either player. It only reads the
   * state; nothing it produces is applied without the ruler's confirmation.
   */
  private spawnAi(room: Room, seat: Seat | 'both', job: () => Promise<unknown>, onError: () => unknown) {
    void job().catch((e) => {
      console.error(`[room ${room.code}] ai`, e);
      const msg = onError();
      if (seat === 'both') for (const c of room.conns) room.send(c, msg);
      else this.sendToSeat(room, seat, msg);
    });
  }

  async createRoom(seat: Seat, settings: Partial<Settings> = {}) {
    let code = randomCode(6);
    for (let i = 0; i < 5 && (await this.store.getRoom(code)); i++) code = randomCode(6);
    const token = randomToken();
    const invite = randomCode(10);
    const other: Seat = seat === 'saud' ? 'lina' : 'saud';
    const now = Date.now();
    const s = { ...DEFAULT_SETTINGS, ...settings };
    const lobby: Lobby = { setups: { saud: {}, lina: {} }, ready: { saud: false, lina: false }, joined: { saud: seat === 'saud', lina: seat === 'lina' } };
    const row: RoomRow = { code, phase: 'lobby', settings: s, setup: lobby, creator: seat, turn: 0, created_at: now, updated_at: now };
    const seats: SeatRow[] = [
      { room_code: code, seat, token_hash: sha256(token), invite_hash: null, claimed_at: now, last_seen: now },
      { room_code: code, seat: other, token_hash: null, invite_hash: sha256(invite), claimed_at: null, last_seen: null },
    ];
    await this.store.createRoom(row, seats);
    return { code, token, seat, invite, inviteSeat: other };
  }

  async join(code: string, invite: string) {
    code = code.toUpperCase();
    const room = await this.getRoom(code);
    if (!room) return { error: 'لا توجد حملة بهذا الرمز' };
    return room.run(async () => {
      const seats = await this.store.getSeats(code);
      const target = seats.find((s) => s.invite_hash && safeEq(s.invite_hash, sha256(invite.trim().toUpperCase())));
      if (!target) return { error: 'رمز الدعوة غير صحيح' };
      if (target.token_hash) return { error: 'هذا المقعد محجوز بالفعل؛ استخدم رابطك الخاص للعودة' };
      const token = randomToken();
      await this.store.updateSeat(code, target.seat, { token_hash: sha256(token), claimed_at: Date.now(), invite_hash: null });
      room.lobby.joined[target.seat] = true;
      if (room.row.phase === 'lobby' && room.row.settings.solo) room.row.settings = { ...room.row.settings, solo: false };
      await this.store.updateRoom(code, { setup: room.lobby, settings: room.row.settings });
      if (room.state && room.state.players[target.seat].ai && room.state.settings.solo) {
        // a second human takes over the AI-ruled crown
        room.state.players[target.seat].ai = false;
        room.state.settings.solo = false;
        room.scheduleSave();
      }
      room.broadcastLobby();
      room.pushViews('joined');
      return { code, token, seat: target.seat };
    });
  }

  async getRoom(code: string): Promise<Room | null> {
    code = code.toUpperCase();
    const cached = this.rooms.get(code);
    if (cached) return cached;
    const row = await this.store.getRoom(code);
    if (!row) return null;
    const room = new Room(row, this);
    if (row.phase !== 'lobby') {
      // campaign recovery after restart: load the latest snapshot
      const snap = await this.store.loadSnapshot(code);
      if (snap) room.state = migrateState(JSON.parse(snap.state));
      room.geoJson = await this.store.loadGeo(code);
    }
    // another request may have loaded it meanwhile
    const again = this.rooms.get(code);
    if (again) return again;
    this.rooms.set(code, room);
    room.armAutoAdvance();
    return room;
  }

  async authenticate(code: string, token: string): Promise<{ room: Room; seat: Seat } | null> {
    const room = await this.getRoom(code);
    if (!room) return null;
    const seats = await this.store.getSeats(room.code);
    const h = sha256(token);
    const s = seats.find((x) => x.token_hash && safeEq(x.token_hash, h));
    if (!s) return null;
    await this.store.updateSeat(room.code, s.seat, { last_seen: Date.now() });
    return { room, seat: s.seat };
  }

  attach(room: Room, seat: Seat, ws: WebSocket) {
    const conn: Conn = { ws, seat, msgTimes: [] };
    room.conns.add(conn);
    ws.on('close', () => {
      room.conns.delete(conn);
      room.broadcastLobby();
      if (room.state) for (const c of room.conns) room.send(c, { type: 'presence', online: room.online() });
    });
    ws.on('message', (data) => {
      // simple per-connection rate limit: 40 messages / 10 s
      const now = Date.now();
      conn.msgTimes = conn.msgTimes.filter((t) => now - t < 10_000);
      conn.msgTimes.push(now);
      if (conn.msgTimes.length > 40) return room.send(conn, { type: 'error', msg: 'رسائل كثيرة في وقت قصير؛ تمهّل قليلًا' });
      let parsed: ClientMessage;
      try {
        const raw = JSON.parse(String(data).slice(0, 20_000));
        const r = clientMessage.safeParse(raw);
        if (!r.success) return room.send(conn, { type: 'error', msg: 'رسالة غير صالحة' });
        parsed = r.data;
      } catch {
        return room.send(conn, { type: 'error', msg: 'رسالة غير صالحة' });
      }
      void room.run(() => this.handle(room, conn, parsed)).catch((e) => {
        console.error(`[room ${room.code}]`, e);
        room.send(conn, { type: 'error', msg: 'حدث خطأ في الخادم' });
      });
    });
    void room.run(async () => {
      room.send(conn, { type: 'welcome', seat, code: room.code, phase: room.row.phase, ai: this.ai.available() });
      if (room.row.phase === 'lobby') room.broadcastLobby();
      else {
        if (room.geoJson) room.send(conn, { type: 'geo', geo: JSON.parse(room.geoJson) });
        room.pushView(conn, 'connect');
        for (const c of room.conns) if (c !== conn) room.send(c, { type: 'presence', online: room.online() });
      }
    });
  }

  async handle(room: Room, conn: Conn, m: ClientMessage) {
    const seat = conn.seat;
    if (room.row.phase === 'lobby') return this.handleLobby(room, conn, m);
    const st = room.state;
    if (!st) return;
    const slot = st.players[seat];
    switch (m.type) {
      case 'order': {
        if (st.over) return room.send(conn, { type: 'ack', oid: m.oid, ok: false, msg: 'انتهت الحملة' });
        if (slot.ready) return room.send(conn, { type: 'ack', oid: m.oid, ok: false, msg: 'أعلنت جاهزيتك؛ ألغِ الجاهزية لتعديل الأوامر' });
        // duplicate protection: same oid never applied twice (memory, state and database)
        if (slot.orders.some((o) => o.oid === m.oid) || st.processed.includes(m.oid)) return room.send(conn, { type: 'ack', oid: m.oid, ok: true, dup: true, msg: 'الأمر مسجّل مسبقًا' });
        // A new confirmed scene choice replaces the old one atomically, but
        // only after validation and the durable order log have succeeded.
        const sceneOrder = m.action.t === 'activityChoice' || m.action.t === 'activityRespond' ? m.action : null;
        const decisionOrder = m.action.t === 'decide' ? m.action : null;
        const replaces = slot.orders.filter((o) =>
          (sceneOrder !== null && (o.action.t === 'activityChoice' || o.action.t === 'activityRespond') &&
            o.action.t === sceneOrder.t && o.action.id === sceneOrder.id) ||
          (decisionOrder !== null && o.action.t === 'decide' && o.action.decisionId === decisionOrder.decisionId));
        if (slot.orders.length - replaces.length >= 60) return room.send(conn, { type: 'ack', oid: m.oid, ok: false, msg: 'أوامر كثيرة لهذا الشهر' });
        const dry = applyAction(st, new Rng([1, 2, 3, 4]), slot.faction, m.action as any, true);
        if (!dry.ok) return room.send(conn, { type: 'ack', oid: m.oid, ok: false, msg: dry.msg });
        const fresh = await this.store.logOrder(room.code, m.oid, seat, st.turn, JSON.stringify(m.action));
        if (!fresh) return room.send(conn, { type: 'ack', oid: m.oid, ok: true, dup: true, msg: 'الأمر مسجّل مسبقًا' });
        if (replaces.length) {
          const old = new Set(replaces.map((o) => o.oid));
          slot.orders = slot.orders.filter((o) => !old.has(o.oid));
        }
        slot.orders.push({ oid: m.oid, action: m.action as any, submittedDay: st.day });
        room.send(conn, { type: 'ack', oid: m.oid, ok: true, msg: dry.msg });
        room.scheduleSave();
        // The other crown sees only the "has chosen" flag in its own
        // authorised view, never the private choice or written instruction.
        if (sceneOrder) room.pushViews('order');
        else room.pushView(conn, 'order');
        return;
      }
      case 'cancel': {
        if (slot.ready) return;
        const cancelled = slot.orders.find((o) => o.oid === m.oid);
        slot.orders = slot.orders.filter((o) => o.oid !== m.oid);
        room.scheduleSave();
        if (cancelled?.action.t === 'activityChoice' || cancelled?.action.t === 'activityRespond') room.pushViews('order');
        else room.pushView(conn, 'order');
        return;
      }
      case 'command': {
        // The royal decree box: standard orders, questions, reports, council and
        // summit requests, and the creation of anything the ruler can imagine.
        const text = m.text;
        const rid = m.rid;
        if (m.activityId !== undefined) {
          const id = m.activityId;
          const context = activityDecree(st, seat, id, text);
          const base = { type: 'interpretation', rid, via: 'rules', understood: [], rejected: [], at: Date.now() };
          const stale = { ...base, previews: [], answer: 'انتهى المشهد أو تغيّر الشهر؛ افتح المشهد الحالي واكتب قرارك من جديد.' };
          if (!context) return room.send(conn, stale);
          if (context.direct) return room.send(conn, { ...base, previews: [context.direct], answer: 'هذا هو الدور الذي فهمه الديوان من كلامك. راجعه واعتمده إن كان يطابق قصدك.' });
          const fallback = () => ({ ...base, ...context.fallback() });
          if (!this.ai.available()) return room.send(conn, fallback());
          const turn = st.turn;
          this.spawnAi(room, seat, async () => {
            const r = await this.ai.chat(this.handleOf(room), seat, 'scribe', context.prompt);
            const live = room.state;
            if (!live || live.turn !== turn || !activityDecree(live, seat, id, text)) return this.sendToSeat(room, seat, stale);
            if (r.via !== 'ai') return this.sendToSeat(room, seat, { ...fallback(), note: r.note });
            const previews = scopeActivityProposals(live, seat, id, r.proposals);
            const hasScene = previews.some((p) => p.ok && (p.action.t === 'activityChoice' || p.action.t === 'activityRespond'));
            this.sendToSeat(room, seat, {
              ...base, via: 'ai', previews, costUsd: r.costUsd, note: r.note,
              answer: [r.text, hasScene ? 'لم يُعتمد دورك بعد؛ راجع الأمر المقترح.' : 'لم يُعتمد دور في هذا المشهد. أي أوامر مستقلة مقترحة لا تغيّر دورك تلقائيًا.'].filter(Boolean).join('\n\n'),
            });
          }, () => room.state?.turn === turn ? fallback() : stale);
          return;
        }
        const rd = decreeRules(st, seat, text);
        const summitPreview = rd.previews.filter((p) => p.action.t === 'summit');
        // 1. "summon the council": every minister speaks (AI minutes, or the council's own counsel)
        if (rd.council) {
          this.spawnAi(room, seat, async () => {
            const r = await this.ai.council(this.handleOf(room), seat, text);
            const minutes = r.council?.length ? `${r.council.map((c) => `【${c.speaker}】\n${c.text}`).join('\n\n')}\n\n【الخلاصة】\n${r.text}` : r.text;
            this.sendToSeat(room, seat, { type: 'interpretation', rid, persona: 'council', via: r.via, understood: [], rejected: [], previews: [...r.proposals, ...summitPreview], answer: minutes, note: r.note, costUsd: r.costUsd, at: Date.now() });
          }, () => ({ type: 'interpretation', rid, via: 'rules', understood: [], rejected: [], previews: summitPreview, answer: rd.answer, at: Date.now() }));
          return;
        }
        // 2. the AI scribe: questions, complex orders, creations (with the design_project tool)
        if (this.ai.available() && !rd.complete) {
          this.spawnAi(room, seat, async () => {
            const r = await this.ai.chat(this.handleOf(room), seat, 'scribe', text);
            const aiOk = r.via === 'ai';
            const combined = aiOk ? reconcilePreviews(r.proposals, rd.info ? [] : rd.previews) : {previews: rd.previews, recovered:false};
            const previews: Preview[] = combined.previews;
            const recovered = combined.recovered ? rd.answer : undefined;
            const noAction = !rd.info && !previews.some(p=>p.ok) && r.proposals.length > 0;
            const response = [rd.impossible, noAction ? 'فهم الديوان غايتك، لكن لا توجد خطوة صالحة للاعتماد في هذه الخطة. يمكن تعديلها دون فرض قرار أو نتيجة.' : r.text, recovered, noAction ? rd.answer : undefined].filter(Boolean).join('\n\n');
            this.sendToSeat(room, seat, {
              type: 'interpretation', rid, persona: 'scribe', via: aiOk ? 'ai' : 'rules',
              understood: aiOk ? [] : rd.interp.understood, rejected: aiOk || rd.info || rd.designs.length ? [] : rd.interp.rejected,
              previews, answer: aiOk ? response : rd.answer ?? r.text, note: r.note, costUsd: r.costUsd, at: Date.now(), summon: rd.summon ?? null,
            });
          }, () => ({ type: 'interpretation', rid, via: 'rules', understood: rd.interp.understood, rejected: rd.interp.rejected, previews: rd.previews, answer: rd.answer, at: Date.now() }));
          return;
        }
        // 3. no AI (or a plain order the rules fully understood): the simulation's own reading
        room.send(conn, { type: 'interpretation', rid, persona: 'scribe', via: 'rules', understood: rd.interp.understood, rejected: rd.info || rd.designs.length ? [] : rd.interp.rejected, previews: rd.previews, answer: rd.answer, note: rd.answer && !this.ai.available() ? 'not_configured' : undefined, at: Date.now(), summon: rd.summon ?? null });
        return;
      }
      case 'setEmblem': {
        // Purely cosmetic and scoped to the authenticated seat. Map ownership,
        // faction colours, resources, diplomacy and the clock never change.
        const realm = st.factions[slot.faction];
        if (st.over || slot.defeated || !realm?.alive) return room.send(conn, { type: 'error', msg: 'لا يمكن تغيير راية عرش ساقط أو حملة منتهية' });
        const previous = realm.emblem;
        realm.emblem = { ...m.emblem };
        try {
          await room.saveNow();
        } catch {
          realm.emblem = previous;
          return room.send(conn, { type: 'error', msg: 'تعذّر حفظ الراية؛ حاول مجددًا' });
        }
        room.pushViews('emblem');
        return;
      }
      case 'customPlan': {
        // dry run: the server's numbers for a variant of a design (smaller, phased, elsewhere…)
        const pv = projectPreview(st, slot.faction, m.spec as CustomSpec, '');
        room.send(conn, { type: 'customPlan', rid: m.rid, preview: pv });
        return;
      }
      case 'ai': {
        const { rid, persona, text } = m;
        this.spawnAi(room, seat, async () => {
          const r = await this.ai.chat(this.handleOf(room), seat, persona, text);
          this.sendToSeat(room, seat, { type: 'aiReply', rid, reply: r });
        }, () => ({ type: 'aiReply', rid, reply: { persona, title: '', text: 'تعذّر الجواب الآن.', proposals: [], via: 'rules', note: 'error' } satisfies AiReply }));
        return;
      }
      case 'aiCouncil': {
        const { rid, topic } = m;
        this.spawnAi(room, seat, async () => {
          const r = await this.ai.council(this.handleOf(room), seat, topic);
          this.sendToSeat(room, seat, { type: 'aiReply', rid, reply: r });
        }, () => ({ type: 'aiReply', rid, reply: { persona: 'council', title: '', text: 'تعذّر عقد المجلس الآن.', proposals: [], via: 'rules', note: 'error' } }));
        return;
      }
      case 'aiNarrate': {
        const { rid } = m;
        this.spawnAi(room, seat, async () => {
          const r = await this.ai.narrate(this.handleOf(room), seat);
          this.sendToSeat(room, seat, { type: 'aiReply', rid, reply: r });
        }, () => ({ type: 'aiReply', rid, reply: { persona: 'historian', title: '', text: 'تعذّر على المؤرخ الكتابة الآن.', proposals: [], via: 'rules', note: 'error' } }));
        return;
      }
      case 'aiSummit': {
        const { rid, text } = m;
        // the question itself is shown to both crowns at once
        for (const c of room.conns) room.send(c, { type: 'aiSummitMsg', from: seat, text, at: Date.now() });
        this.spawnAi(room, 'both', async () => {
          const r = await this.ai.summit(this.handleOf(room), seat, text);
          for (const c of room.conns) room.send(c, { type: 'aiReply', rid: c.seat === seat ? rid : `summit_${rid}`, reply: r });
        }, () => ({ type: 'aiReply', rid, reply: { persona: 'summit', title: '', text: 'تعذّر على أمين المجلس الرد الآن.', proposals: [], via: 'rules', note: 'error' } }));
        return;
      }
      case 'chapters': {
        // this crown's story, newest first; older campaigns get chapters rebuilt from their real event log
        const fid = slot.faction;
        let rows = await this.store.chapterList(room.code, fid, m.before ?? null, 8);
        if (!rows.length && m.before === undefined && st.turn > 1) {
          const months = Math.min(12, st.turn - 1);
          for (let k = months; k >= 1; k--) {
            const from = st.day - k * 30;
            const ch = { ...buildChapter(st, seat, from, from + 30, months - k + 1, st.turn - k), reconstructed: true };
            if (ch.sections.length) await this.store.chapterSave(room.code, fid, ch.turn, JSON.stringify(ch));
          }
          rows = await this.store.chapterList(room.code, fid, null, 8);
        }
        room.send(conn, { type: 'chapters', before: m.before ?? null, chapters: rows.map((r) => ({ ...JSON.parse(r.data), prose: r.prose })) });
        return;
      }
      case 'chapterProse': {
        const fid = slot.faction;
        const { rid, turn } = m;
        this.spawnAi(room, seat, async () => {
          const row = (await this.store.chapterList(room.code, fid, turn + 1, 1))[0];
          if (!row || row.turn !== turn) return this.sendToSeat(room, seat, { type: 'chapterProse', rid, turn, prose: null, note: 'missing' });
          if (row.prose) return this.sendToSeat(room, seat, { type: 'chapterProse', rid, turn, prose: row.prose, via: 'cache' });
          const r = await this.ai.chapterProse(this.handleOf(room), seat, JSON.parse(row.data));
          if (r.via === 'ai') await this.store.chapterSetProse(room.code, fid, turn, r.text);
          this.sendToSeat(room, seat, { type: 'chapterProse', rid, turn, prose: r.text, via: r.via, note: r.note });
        }, () => ({ type: 'chapterProse', rid, turn, prose: null, note: 'error' }));
        return;
      }
      case 'aiThread': {
        // a seat can only ever read its own threads, and the shared summit thread
        const persona = m.persona;
        const t = await this.ai.thread(room.code, persona === 'summit' ? 'both' : seat, persona);
        room.send(conn, { type: 'aiThread', persona, messages: t.messages.slice(-30).map((x) => ({ role: x.role, text: x.text, at: x.at, seat: x.seat })) });
        return;
      }
      case 'decideCustom': {
        const { decisionId: id, text, rid } = m;
        const context = decisionDecree(st, seat, id, text);
        const base = { type: 'interpretation', rid, via: 'rules', understood: [], rejected: [], at: Date.now() };
        const stale = { ...base, previews: [], answer: 'تغيّرت المسألة أو انتهى الشهر؛ اكتب قرارك من المشهد الحالي.' };
        if (!context) return room.send(conn, stale);
        if (context.direct?.length) return room.send(conn, { ...base, previews: context.direct, answer: 'هذا هو المسار الذي طلبته. راجعه واعتمده إن كان يطابق قصدك.' });
        const fallback = () => ({ ...base, ...context.fallback() });
        if (!this.ai.available()) return room.send(conn, fallback());
        const turn = st.turn;
        this.spawnAi(room, seat, async () => {
          const reply = await this.ai.chat(this.handleOf(room), seat, 'scribe', context.prompt);
          const live = room.state;
          if (!live || live.turn !== turn || !decisionDecree(live, seat, id, text)) return this.sendToSeat(room, seat, stale);
          if (reply.via !== 'ai') return this.sendToSeat(room, seat, { ...fallback(), note: reply.note });
          const previews = scopeDecisionProposals(live, seat, id, text, reply.proposals);
          const hasDecision = previews.some((p) => p.ok && p.action.t === 'decide');
          this.sendToSeat(room, seat, { ...base, via: 'ai', previews, note: reply.note, costUsd: reply.costUsd,
            answer: [reply.text, hasDecision ? 'لم يُعتمد قرارك بعد.' : 'لم يُحسم هذا الحدث. الأوامر المستقلة لا تحسمه تلقائيًا.'].filter(Boolean).join('\n\n') });
        }, () => room.state?.turn === turn ? fallback() : stale);
        return;
      }
      case 'ready': {
        if (m.turn !== st.turn) return room.send(conn, { type: 'error', msg: 'انتهى هذا الدور بالفعل' });
        slot.ready = m.ready;
        room.scheduleSave();
        if (room.allReady()) await room.resolve('ready');
        else room.pushViews('ready');
        return;
      }
      case 'letter': {
        if (st.bilateral.letters.some((l) => (l as any).cid === m.cid)) return;
        const l = sendLetter(st, seat, m.text, m.kind);
        if (l) (l as any).cid = m.cid;
        if (m.kind === 'meeting' && st.bilateral.summit && !st.bilateral.summit.attending.includes(seat)) st.bilateral.summit.attending.push(seat);
        room.scheduleSave();
        room.pushViews('letter', { letterFrom: seat });
        return;
      }
      case 'read': {
        for (const l of st.bilateral.letters) if (l.to === seat && m.letters.includes(l.id)) l.read = true;
        for (const i of st.inbox) if (i.faction === slot.faction && m.inbox.includes(i.id)) i.read = true;
        room.scheduleSave();
        return;
      }
      case 'autoAdvance': {
        slot.autoAdvance = m.on;
        room.scheduleSave();
        room.armAutoAdvance();
        room.pushViews('settings');
        return;
      }
      case 'rewind': {
        const allowed = DIFFICULTY[st.settings.difficulty].rewinds;
        const me = st.factions[slot.faction];
        if (allowed === 0) return room.send(conn, { type: 'error', msg: 'في وضع التاج الحديدي لا رجعة في القرارات' });
        if (m.op === 'cancel') room.rewindRequest = null;
        else if (m.op === 'request') {
          if (me.rewinds >= allowed) return room.send(conn, { type: 'error', msg: 'استنفدت مرات العودة المسموحة في هذا المستوى' });
          room.rewindRequest = seat;
          const other: Seat = seat === 'saud' ? 'lina' : 'saud';
          if (st.players[other].ai || st.players[other].defeated) await this.doRewind(room);
        } else if (m.op === 'consent' && room.rewindRequest && room.rewindRequest !== seat) await this.doRewind(room);
        room.pushViews('rewind');
        return;
      }
      case 'ff': {
        // several quiet months at once — only with both crowns' consent, stopping at the first thing that matters
        const other: Seat = seat === 'saud' ? 'lina' : 'saud';
        if (m.op === 'cancel') room.ffRequest = null;
        else if (m.op === 'request') {
          const why = ffBlockers(st);
          if (why.length) return room.send(conn, { type: 'error', msg: `لا يمكن تقديم الزمن الآن: ${why.join('، ')}` });
          room.ffRequest = { by: seat, months: m.months ?? 3 };
          if (st.players[other].ai || st.players[other].defeated) await this.runFastForward(room);
        } else if (m.op === 'consent' && room.ffRequest && room.ffRequest.by !== seat) await this.runFastForward(room);
        room.pushViews('ff');
        return;
      }
      case 'ping':
        room.send(conn, { type: 'pong', t: m.t ?? 0 });
        return;
      default:
        return;
    }
  }

  async runFastForward(room: Room) {
    const st = room.state!;
    const req = room.ffRequest;
    room.ffRequest = null;
    if (!req || room.ffRunning) return;
    const why = ffBlockers(st);
    if (why.length) {
      for (const c of room.conns) room.send(c, { type: 'ffDone', months: 0, reason: why[0] });
      return;
    }
    room.ffRunning = true;
    let done = 0;
    let reason: string | null = null;
    try {
      // orders already given stand for the first month; both crowns stop being "ready"
      for (let i = 0; i < req.months; i++) {
        const since = st.events.length ? st.events[st.events.length - 1].id : 0;
        const defeated = SEATS.map((s) => st.players[s].defeated);
        await room.resolve('ff');
        done++;
        if (st.over) { reason = 'انتهت الحملة'; break; }
        if (SEATS.some((s, k) => st.players[s].defeated && !defeated[k])) { reason = 'سقط أحد العرشين'; break; }
        reason = ffInterruption(st, since);
        if (reason) break;
      }
    } finally {
      room.ffRunning = false;
    }
    for (const c of room.conns) room.send(c, { type: 'ffDone', months: done, reason: reason ?? null, asked: req.months });
  }

  async doRewind(room: Room) {
    const st = room.state!;
    const prev = await this.store.loadSnapshot(room.code, st.turn - 1);
    if (!prev) {
      room.rewindRequest = null;
      for (const c of room.conns) room.send(c, { type: 'error', msg: 'لا توجد نسخة محفوظة للدور السابق' });
      return;
    }
    const old = migrateState(JSON.parse(prev.state)) as GameState;
    for (const s of SEATS) {
      old.factions[old.players[s].faction].rewinds = st.factions[st.players[s].faction].rewinds + 1;
      old.players[s].ready = false;
      old.players[s].orders = [];
      old.players[s].ai = st.players[s].ai;
    }
    // letters already exchanged are not un-sent
    old.bilateral.letters = st.bilateral.letters;
    const current = st.turn;
    room.state = old;
    room.rewindRequest = null;
    await room.saveNow();
    await this.store.pruneSnapshots(room.code, (await this.store.listSnapshotTurns(room.code)).filter((t) => t < current));
    await this.store.updateRoom(room.code, { turn: old.turn });
    // the undone months leave the story too
    await this.store.chapterDeleteFrom(room.code, old.turn).catch(() => undefined);
  }

  async handleLobby(room: Room, conn: Conn, m: ClientMessage) {
    const seat = conn.seat;
    const lobby = room.lobby;
    if (m.type === 'setup') {
      lobby.setups[seat] = m.setup;
      lobby.ready[seat] = false;
    } else if (m.type === 'settings') {
      if (seat !== room.row.creator) return room.send(conn, { type: 'error', msg: 'إعدادات الحملة بيد منشئها' });
      room.row.settings = { ...m.settings, solo: m.settings.solo && !lobby.joined[seat === 'saud' ? 'lina' : 'saud'] };
      lobby.ready = { saud: false, lina: false };
    } else if (m.type === 'lobbyReady') {
      lobby.ready[seat] = m.ready;
    } else if (m.type === 'ping') {
      return room.send(conn, { type: 'pong', t: m.t ?? 0 });
    } else return;
    await this.store.updateRoom(room.code, { setup: lobby, settings: room.row.settings });
    const other: Seat = seat === 'saud' ? 'lina' : 'saud';
    const solo = room.row.settings.solo && !lobby.joined[other];
    const go = solo ? lobby.ready[room.row.creator] : lobby.ready.saud && lobby.ready.lina;
    if (go) await this.startCampaign(room);
    else room.broadcastLobby();
  }

  async startCampaign(room: Room) {
    const settings: Settings = { ...room.row.settings, solo: room.row.settings.solo && !(room.lobby.joined.saud && room.lobby.joined.lina) };
    const seed = `${room.code}-${randomBytes(6).toString('hex')}`;
    const { state, geo } = createGame({ seed, settings, saud: room.lobby.setups.saud, lina: room.lobby.setups.lina, createdAt: Date.now() });
    if (settings.solo) {
      const other: Seat = room.row.creator === 'saud' ? 'lina' : 'saud';
      for (const s of SEATS) state.players[s].ai = s === other;
    }
    room.state = state;
    room.geoJson = JSON.stringify(geo);
    room.row.phase = 'playing';
    await this.store.saveGeo(room.code, room.geoJson);
    await room.saveNow();
    await this.store.updateRoom(room.code, { phase: 'playing', turn: state.turn, settings });
    for (const c of room.conns) {
      room.send(c, { type: 'geo', geo });
      room.pushView(c, 'start');
    }
    room.armAutoAdvance();
  }

  async shutdown() {
    for (const r of this.rooms.values()) {
      if (r.saveTimer) clearTimeout(r.saveTimer);
      if (r.autoTimer) clearTimeout(r.autoTimer);
      await r.run(() => r.saveNow()).catch((e) => console.error(`[room ${r.code}] save on shutdown failed:`, (e as Error).message));
    }
  }
}

export { STATE_VERSION };
