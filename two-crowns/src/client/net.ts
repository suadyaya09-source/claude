// REST + WebSocket client with automatic reconnection. Orders carry a
// client-generated id so that a resend after a dropped connection can never be
// applied twice (the server de-duplicates).

import { getState, setState, toast, type Interp } from './store';
import type { Action, Seat, Settings } from '../sim/types';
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

async function api(path: string, body: unknown) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: 'تعذّر الاتصال بالخادم' }));
  if (!res.ok || data.error) throw new Error(data.error ?? 'تعذّر الاتصال بالخادم');
  return data;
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
  setState({ conn: 'idle', view: null, lobby: null, geo: null, code: null, seat: null, interps: {}, lastTurnSeen: 0 });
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
    setState({ conn: 'open' });
    // resend anything the server never acknowledged (safe: ids are deduplicated)
    for (const m of pending.values()) sock.send(JSON.stringify(m));
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = window.setInterval(() => sock.readyState === 1 && sock.send(JSON.stringify({ type: 'ping', t: Date.now() })), 30_000);
  };
  sock.onmessage = (e) => onMessage(JSON.parse(e.data));
  sock.onclose = (ev) => {
    if (ws !== sock) return;
    if (!opened && retry > 2 && ev.code === 1006 && getState().conn !== 'open') {
      // never connected after several tries: maybe the token is invalid
    }
    setState({ conn: 'closed' });
    const delay = Math.min(15_000, 800 * 2 ** retry++);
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
      const patch: any = { view: v, route: 'game', online: m.online ?? getState().online, rewindRequest: m.rewindRequest ?? null, aiAssist: !!m.aiAssist };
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
export function cancelOrder(oid: string) {
  send({ type: 'cancel', oid });
}
export function command(text: string): string {
  const rid = newId('c');
  send({ type: 'command', rid, text });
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
export function resume(s: Saved) {
  connect(s.code, s.seat, s.token);
}
