// The notifications centre: everything that asked for the crown's attention,
// with an unread marker that survives reloads (per campaign and seat, on this
// device). Items are derived from the authoritative view; nothing is invented.

import { useMemo, useSyncExternalStore } from 'react';
import { go, useApp, type ScreenId } from '../store';
import { useView } from '../ui/common';
import { num, seatTitle } from '../format';

export interface Notif { id: string; day: number; date: string; text: string; tone: 'good' | 'bad' | 'grave' | 'neutral' | 'gold'; kind: string; go: ScreenId; action?: boolean }

// ---- read markers (localStorage, per campaign and seat)
const subs = new Set<() => void>();
let cacheKey = '';
let cache: Set<string> = new Set();
function keyFor(code: string | null, seat: string | null) {
  return `tc.read.${code ?? '-'}.${seat ?? '-'}`;
}
function load(key: string): Set<string> {
  if (key === cacheKey) return cache;
  cacheKey = key;
  try {
    cache = new Set(JSON.parse(localStorage.getItem(key) ?? '[]'));
  } catch {
    cache = new Set();
  }
  return cache;
}
function save(key: string, set: Set<string>) {
  cache = new Set([...set].slice(-1500));
  cacheKey = key;
  try {
    localStorage.setItem(key, JSON.stringify([...cache]));
  } catch {}
  for (const s of subs) s();
}
let version = 0;
subs.add(() => version++);
function useReadSet(key: string) {
  useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), () => version);
  return load(key);
}

const TYPE_AR: Record<string, string> = { decision: 'قرار', joint: 'مشروع مشترك', proposal: 'دبلوماسية', letter: 'رسالة', event: 'حدث' };

export function useNotifications() {
  const v = useApp((s) => s.view);
  const code = useApp((s) => s.code);
  const seat = useApp((s) => s.seat);
  const key = keyFor(code, seat);
  const read = useReadSet(key);
  const items = useMemo<Notif[]>(() => {
    if (!v) return [];
    const out: Notif[] = [];
    for (const d of v.decisions) out.push({ id: `d:${d.id}`, day: d.created, date: '', text: `مسألة تنتظر قرارك: ${d.title}`, tone: d.urgent ? 'grave' : 'gold', kind: 'decision', go: 'crises', action: true });
    for (const c of v.customs) if (c.awaitingMe) out.push({ id: `c:${c.id}`, day: c.foundedDay, date: c.founded, text: `يدعوك ${v.partner.title} إلى مشروع مشترك: «${c.name}»`, tone: 'gold', kind: 'joint', go: 'projects', action: true });
    for (const i of v.inbox) if (i.status === 'pending') out.push({ id: `p:${i.id}`, day: i.day, date: i.date, text: `${v.factions[i.from]?.short ?? ''}: ${i.subject}`, tone: 'gold', kind: 'proposal', go: 'diplomacy', action: true });
    for (const l of v.bilateral.letters) if (l.to === v.me.seat && l.kind !== 'system') out.push({ id: `l:${l.id}`, day: l.day, date: '', text: `رسالة مختومة من ${seatTitle(l.from)}`, tone: 'neutral', kind: 'letter', go: 'letters' });
    const since = v.meta.day - 360;
    for (const e of v.chronicle) if ((e.important || e.tone === 'grave') && e.day >= since && e.type !== 'order.result') out.push({ id: `e:${e.id}`, day: e.day, date: e.date, text: e.text, tone: e.tone, kind: 'event', go: 'archive' });
    return out.sort((a, b) => b.day - a.day || (b.action ? 1 : 0) - (a.action ? 1 : 0));
  }, [v]);
  const isRead = (n: Notif) => read.has(n.id) || (n.kind === 'letter' && v?.bilateral.letters.find((l: any) => `l:${l.id}` === n.id)?.read);
  const unread = items.filter((n) => !isRead(n));
  return {
    items, unread, isRead,
    markRead: (ids: string[]) => save(key, new Set([...read, ...ids])),
    markAll: () => save(key, new Set([...read, ...items.map((n) => n.id)])),
  };
}

export function Notifications() {
  const v = useView();
  const { items, unread, isRead, markRead, markAll } = useNotifications();
  const actions = items.filter((n) => n.action);
  const rest = items.filter((n) => !n.action);
  const open = (n: Notif) => {
    markRead([n.id]);
    go(n.go);
  };
  const Row = ({ n }: { n: Notif }) => (
    <button className={`notif ${isRead(n) ? 'read' : 'unread'} ${n.tone}`} onClick={() => open(n)}>
      <span className="notif-dot" aria-hidden />
      <span className="grow col" style={{ gap: 0, textAlign: 'start' }}>
        <span className="small">{n.text}</span>
        <span className="faint">{TYPE_AR[n.kind]}{n.date ? ` · ${n.date}` : ''}</span>
      </span>
      <span className="faint" aria-hidden>‹</span>
    </button>
  );
  return (
    <div>
      <div className="screen-title">
        <h1 className="h1">الإشعارات</h1>
        <button className="btn small" disabled={!unread.length} onClick={markAll}>تعليم الكل كمقروء</button>
      </div>
      <div className="faint small" style={{ marginBottom: 10 }}>{unread.length ? `${num(unread.length)} غير مقروء` : 'لا جديد'} · {v.meta.date}</div>
      {actions.length > 0 && (
        <section style={{ marginBottom: 14 }}>
          <div className="ornament" style={{ marginBottom: 8 }}>تنتظر قرارك</div>
          <div className="list">{actions.map((n) => <Row key={n.id} n={n} />)}</div>
        </section>
      )}
      <div className="ornament" style={{ marginBottom: 8 }}>الأرشيف</div>
      <div className="list">{rest.slice(0, 200).map((n) => <Row key={n.id} n={n} />)}</div>
      {!items.length && <div className="empty">لا إشعارات بعد.</div>}
    </div>
  );
}
