// REST + WebSocket client with automatic reconnection. Orders carry a
// client-generated id so that a resend after a dropped connection can never be
// applied twice (the server de-duplicates).

import { getState, setState, toast, type Interp, type AiMsg, type AiReply, type Chapter } from './store';
import type { Action, Emblem, Seat, Settings } from '../sim/types';
import { cinematicsFrom } from './cinematics';
import { sfx } from './audio';

export interface Saved {
  code: string;
  seat: Seat;
  token: string;
  savedAt: number;
  name?: string;
}

const SAVED_KEY = 'tc.campaigns';
export function savedCampaigns(): Saved[] {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
  } catch {
    return [];
  }
}
function saveCampaign(s: Saved) {
  const list = savedCampaigns().filter((x) => !(x.code === s.code && x.seat === s.seat));
  list.unshift(s);
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {}
}
export function forgetCampaign(code: string, seat: Seat) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(savedCampaigns().filter((x) => !(x.code === code && x.seat === seat))));
  } catch {}
}
function updateSavedName(code: string, seat: Seat, name: string) {
  const list = savedCampaigns();
  const it = list.find((x) => x.code === code && x.seat === seat);
  if (it && it.name !== name) {
    it.name = name;
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    } catch {}
  }
}

/** Wakes a sleeping server (free hosting sleeps after inactivity) as early as
 *  possible, e.g. while the player is still on the menu. */
export function warmUp() {
  fetch('/api/health', { cache: 'no-store' }).catch(() => undefined);
}

const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(path: string, body: unknown) {
  // While a sleeping server starts (up to about a minute on free hosting) the
  // gateway may answer 502/503/504 or drop the connection: the request never
  // reached the game, so it is safe to send it again.
  const started = Date.now();
  let warned = false;
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch {
      res = null;
    }
    if (res && ![502, 503, 504].includes(res.status)) {
      const data = await res.json().catch(() => ({ error: 'تعذّر الاتصال بالخادم' }));
      if (!res.ok || data.error) throw new Error(data.error ?? 'تعذّر الاتصال بالخادم');
      return data;
    }
    if (Date.now() - started > 120_000) throw new Error('تعذّر الاتصال بالخادم؛ تحقّق من الشبكة وحاول مجددًا');
    if (!warned) {
      warned = true;
      toast('الخادم يستيقظ من السكون… قد يستغرق ذلك دقيقة', 'info');
    }
    await sleepMs(Math.min(8_000, 1_000 * 2 ** attempt));
  }
}

export async function createCampaign(seat: Seat, settings: Partial<Settings>) {
  const r = await api('/api/rooms', { seat, settings });
  saveCampaign({ code: r.code, seat: r.seat, token: r.token, savedAt: Date.now() });
  localStorage.setItem(`tc.invite.${r.code}`, r.invite);
  connect(r.code, r.seat, r.token);
  return r as { code: string; token: string; seat: Seat; invite: string; inviteSeat: Seat };
}

export async function joinCampaign(code: string, invite: string) {
  const r = await api(`/api/rooms/${encodeURIComponent(code.trim().toUpperCase())}/join`, { invite });
  saveCampaign({ code: r.code, seat: r.seat, token: r.token, savedAt: Date.now() });
  connect(r.code, r.seat, r.token);
  return r;
}

export function inviteLink(code: string): string | null {
  const k = localStorage.getItem(`tc.invite.${code}`);
  return k ? `${location.origin}/join/${code}/${k}` : null;
}

let ws: WebSocket | null = null;
let current: Saved | null = null;
let retry = 0;
let retryTimer: number | null = null;
const pending = new Map<string, Record<string, unknown>>(); // unacked messages keyed by oid/cid
let pingTimer: number | null = null;
let lastMsgAt = 0; // last time anything arrived from the server
const PING_EVERY = 20_000;
const STALE_AFTER = 50_000; // no message (not even a pong) for this long: the socket is dead

/** Drop the current socket without waiting for a close handshake and connect again. */
function reconnectNow() {
  if (!current) return;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (pingTimer) clearInterval(pingTimer);
  pingTimer = null;
  if (ws) {
    ws.onclose = null;
    ws.onmessage = null;
    try {
      ws.close();
    } catch {}
  }
  ws = null;
  retry = 0;
  setState({ conn: 'connecting' });
  open();
}

// Phones suspend background tabs and kill their sockets (iOS especially), and
// networks change (Wi-Fi to mobile data). Reconnect at once when the player
// comes back instead of waiting for the backoff timer.
function onWake() {
  if (!current) return;
  const stale = Date.now() - lastMsgAt > STALE_AFTER;
  if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING || stale) reconnectNow();
  else if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', t: Date.now() }));
}
if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && onWake());
  window.addEventListener('online', onWake);
  window.addEventListener('pageshow', (e) => (e as PageTransitionEvent).persisted && onWake());
}

export function connect(code: string, seat: Seat, token: string) {
  disconnect();
  current = { code, seat, token, savedAt: Date.now() };
  setState({ code, seat, conn: 'connecting' });
  open();
}

export function disconnect() {
  if (retryTimer) clearTimeout(retryTimer);
  if (pingTimer) clearInterval(pingTimer);
  retryTimer = null;
  current = null;
  pending.clear();
  if (ws) {
    ws.onclose = null;
    ws.close();
  }
  ws = null;
  setState({ conn: 'idle', view: null, lobby: null, geo: null, code: null, seat: null, interps: {}, aiThreads: {}, lastTurnSeen: 0, chapters: [], chaptersState: 'idle', freshChapter: null, prose: {}, plans: {} });
}

function open() {
  if (!current) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock = new WebSocket(`${proto}://${location.host}/ws?code=${current.code}&token=${encodeURIComponent(current.token)}`);
  ws = sock;
  let opened = false;
  sock.onopen = () => {
    opened = true;
    retry = 0;
    lastMsgAt = Date.now();
    setState({ conn: 'open' });
    // resend anything the server never acknowledged (safe: ids are deduplicated)
    for (const m of pending.values()) sock.send(JSON.stringify(m));
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = window.setInterval(() => {
      if (ws !== sock) return;
      if (Date.now() - lastMsgAt > STALE_AFTER) return reconnectNow(); // half-open socket
      if (sock.readyState === 1) sock.send(JSON.stringify({ type: 'ping', t: Date.now() }));
    }, PING_EVERY);
  };
  sock.onmessage = (e) => {
    lastMsgAt = Date.now();
    onMessage(JSON.parse(e.data));
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
    // never opened yet (first connection, e.g. server still waking): stay 'connecting'
    if (opened || getState().conn !== 'connecting') setState({ conn: 'closed' });
    // a sleeping free server takes up to a minute to start: keep trying, never give up
    const delay = Math.min(10_000, 800 * 2 ** retry++);
    retryTimer = window.setTimeout(open, delay);
  };
}

function onMessage(m: any) {
  switch (m.type) {
    case 'welcome':
      setState({ seat: m.seat, route: m.phase === 'lobby' ? 'lobby' : 'game', aiAssist: !!m.ai });
      return;
    case 'lobby':
      setState({ lobby: m.lobby, route: m.lobby.phase === 'lobby' ? 'lobby' : getState().route, online: m.lobby.online });
      return;
    case 'geo':
      setState({ geo: m.geo });
      return;
    case 'view': {
      const prev = getState().view;
      const v = m.view;
      const patch: any = { view: v, route: 'game', online: m.online ?? getState().online, rewindRequest: m.rewindRequest ?? null, aiAssist: !!m.aiAssist, ff: m.ff ?? null, ffBlockers: m.ffBlockers ?? [] };
      if (current) updateSavedName(current.code, current.seat, v.realm?.name ?? '');
      // drop orders the server now lists (acknowledged)
      for (const o of v.me.orders) pending.delete(o.oid);
      if (m.reason === 'turn' || (prev && prev.meta.turn !== v.meta.turn)) {
        const sinceDay = prev ? prev.meta.day : -1;
        const cines = cinematicsFrom(v, sinceDay);
        if (cines.length) patch.cine = [...getState().cine, ...cines];
        toast(`بدأ ${v.meta.date}`, 'info');
        sfx('turn');
        if (v.meta.over && v.end) patch.screen = 'end';
      } else if (!prev) {
        const cines = cinematicsFrom(v, -1).filter((c) => c.kind === 'coronation' && v.meta.turn <= 1);
        if (cines.length) patch.cine = cines;
      }
      if (m.reason === 'letter' && m.letterFrom && m.letterFrom !== getState().seat) {
        toast('وصلت رسالة مختومة من البلاط الآخر', 'good');
        sfx('letter');
      }
      if (m.reason === 'joined') toast('انضم التاج الآخر إلى الحملة', 'good');
      setState(patch);
      return;
    }
    case 'presence':
      setState({ online: m.online });
      return;
    case 'ack': {
      pending.delete(m.oid);
      if (!m.ok) {
        toast(m.msg || 'رُفض الأمر', 'bad');
        sfx('error');
      } else if (!m.dup) sfx('quill');
      return;
    }
    case 'interpretation':
      setState((s) => ({ interps: { ...s.interps, [m.rid]: m as Interp } }));
      return;
    case 'aiThread':
      setState((s) => ({ aiThreads: { ...s.aiThreads, [m.persona]: (m.messages as AiMsg[]).concat((s.aiThreads[m.persona] ?? []).filter((x) => x.pending)) } }));
      return;
    case 'aiReply': {
      const r = m.reply as AiReply;
      const key = r.persona;
      // a repeated question reuses the earlier answer: its orders are already offered above, never twice
      const msg: AiMsg = { role: 'assistant', text: r.text, at: Date.now(), proposals: r.note === 'deduplicated' ? [] : r.proposals, note: r.note, council: r.council, rid: m.rid };
      setState((s) => {
        // the shared summit: the other crown's placeholder has no rid of its own
        const list = (s.aiThreads[key] ?? []).filter((x) => !(x.pending && (x.rid === m.rid || `summit_${x.rid}` === m.rid || (key === 'summit' && x.rid === ''))));
        if (list.some((x) => x.rid === m.rid && x.role === 'assistant')) return {};
        return { aiThreads: { ...s.aiThreads, [key]: [...list, msg] } };
      });
      if (r.note === 'budget') toast('بلغت ميزانية الذكاء الاصطناعي حدّها الشهري', 'bad');
      return;
    }
    case 'aiSummitMsg':
      if (m.from !== getState().seat) {
        setState((s) => ({ aiThreads: { ...s.aiThreads, summit: [...(s.aiThreads.summit ?? []), { role: 'user', text: m.text, at: m.at, seat: m.from }, { role: 'assistant', text: '', at: m.at, pending: true, rid: '' }] } }));
      }
      return;
    case 'chapter': {
      // a new chapter of this crown's story, written when the month resolved
      const ch = m.chapter as Chapter;
      setState((s) => ({
        chapters: [ch, ...s.chapters.filter((c) => c.turn !== ch.turn)].sort((a, b) => b.turn - a.turn),
        freshChapter: m.fresh ? ch : s.freshChapter,
      }));
      return;
    }
    case 'chapters': {
      const list = (m.chapters as (Chapter & { prose?: string | null })[]) ?? [];
      setState((s) => {
        const byTurn = new Map(s.chapters.map((c) => [c.turn, c]));
        for (const c of list) byTurn.set(c.turn, c);
        const prose = { ...s.prose };
        for (const c of list) if (c.prose) prose[c.turn] = { text: c.prose, via: 'cache' };
        return { chapters: [...byTurn.values()].sort((a, b) => b.turn - a.turn), chaptersState: list.length < 8 ? 'end' : 'loaded', prose };
      });
      return;
    }
    case 'chapterProse':
      setState((s) => ({ prose: { ...s.prose, [m.turn]: { text: m.prose ?? null, via: m.via, note: m.note } } }));
      if (m.note === 'budget') toast('بلغت ميزانية الذكاء الاصطناعي حدّها الشهري', 'bad');
      return;
    case 'ffDone': {
      setState({ ffResult: { months: m.months, reason: m.reason ?? null, asked: m.asked, at: Date.now() } });
      if (m.months > 0) toast(`مضى ${m.months === 1 ? 'شهر' : `${m.months} أشهر`}${m.reason ? `، وتوقف الزمن: ${m.reason}` : ' بسلام'}`, m.reason ? 'info' : 'good');
      else if (m.reason) toast(`لم يتقدم الزمن: ${m.reason}`, 'bad');
      return;
    }
    case 'customPlan':
      setState((s) => ({ plans: { ...s.plans, [m.rid]: m.preview } }));
      return;
    case 'error':
      toast(m.msg, 'bad');
      return;
  }
}

function send(m: Record<string, unknown>, key?: string) {
  if (key) pending.set(key, m);
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(m));
  else if (!key) toast('لا اتصال بالخادم الآن؛ سنعيد المحاولة', 'bad');
}

export function newId(prefix = 'o') {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return prefix + '_' + Array.from(a, (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

export function order(action: Action) {
  const oid = newId('o');
  send({ type: 'order', oid, action }, oid);
  return oid;
}
export function setEmblem(emblem: Emblem) {
  send({ type: 'setEmblem', emblem });
}
export function cancelOrder(oid: string) {
  send({ type: 'cancel', oid });
}
export function command(text: string, activityId?: number): string {
  const rid = newId('c');
  send({ type: 'command', rid, text, ...(activityId === undefined ? {} : { activityId }) });
  return rid;
}
export function decideCustom(decisionId: number, text: string): string {
  const rid = newId('c');
  send({ type: 'decideCustom', rid, decisionId, text });
  return rid;
}
export function setReady(ready: boolean) {
  const v = getState().view;
  if (!v) return;
  send({ type: 'ready', ready, turn: v.meta.turn });
}
export function sendLetterMsg(text: string, kind: 'letter' | 'meeting' = 'letter') {
  const cid = newId('l');
  send({ type: 'letter', cid, text, kind }, cid);
}
export function markRead(letters: number[], inbox: number[]) {
  send({ type: 'read', letters, inbox });
}
export function setAuto(on: boolean) {
  send({ type: 'autoAdvance', on });
}
export function rewind(op: 'request' | 'consent' | 'cancel') {
  send({ type: 'rewind', op });
}
export function lobbySetup(setup: Record<string, unknown>) {
  send({ type: 'setup', setup });
}
export function lobbySettings(settings: Settings) {
  send({ type: 'settings', settings });
}
export function lobbyReady(ready: boolean) {
  send({ type: 'lobbyReady', ready });
}
// ---------------------------------------------------------------- AI court
function pushPending(persona: string, rid: string, text: string, seat?: AiMsg['seat']) {
  setState((s) => ({
    aiThreads: { ...s.aiThreads, [persona]: [...(s.aiThreads[persona] ?? []), { role: 'user', text, at: Date.now(), seat, rid }, { role: 'assistant', text: '', at: Date.now(), pending: true, rid }] },
  }));
}
/** Ask a persona (scribe, char:<id>, monarch:<id>). Never changes the game by itself. */
export function aiAsk(persona: string, text: string): string {
  const rid = newId('a');
  pushPending(persona, rid, text);
  send({ type: 'ai', rid, persona, text });
  return rid;
}
export function aiLoadThread(persona: string) {
  send({ type: 'aiThread', persona });
}
export function aiCouncil(topic: string): string {
  const rid = newId('a');
  pushPending('council', rid, topic || 'اجتماع طارئ');
  send({ type: 'aiCouncil', rid, topic });
  return rid;
}
export function aiNarrate(): string {
  const rid = newId('a');
  pushPending('historian', rid, 'فصل جديد من الحوليات');
  send({ type: 'aiNarrate', rid });
  return rid;
}
export function aiSummit(text: string): string {
  const rid = newId('a');
  pushPending('summit', rid, text, getState().seat ?? undefined);
  send({ type: 'aiSummit', rid, text });
  return rid;
}

// ---------------------------------------------------------------- the story
/** This crown's chapters, newest first; `before` pages back through older ones. */
export function loadChapters(before?: number) {
  setState({ chaptersState: 'loading' });
  send(before === undefined ? { type: 'chapters' } : { type: 'chapters', before });
}
/** Ask the royal historian to tell a chapter as prose (AI, within the budget; cached once written). */
export function chapterProse(turn: number) {
  const rid = newId('h');
  setState((s) => ({ prose: { ...s.prose, [turn]: { text: null, pending: true } } }));
  send({ type: 'chapterProse', rid, turn });
}
// ---------------------------------------------------------------- creations
/** The server's plan for a design or a variant of it (smaller, phased, elsewhere…). Changes nothing. */
export function customPlan(spec: unknown): string {
  const rid = newId('p');
  send({ type: 'customPlan', rid, spec });
  return rid;
}

// ---------------------------------------------------------------- peaceful fast-forward (both crowns must agree)
export function fastForward(op: 'request' | 'consent' | 'cancel', months?: number) {
  send(months ? { type: 'ff', op, months } : { type: 'ff', op });
}

export function resume(s: Saved) {
  connect(s.code, s.seat, s.token);
}
