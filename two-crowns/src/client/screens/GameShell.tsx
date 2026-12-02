import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { go, setState, useApp, type ScreenId } from '../store';
import { loadChapters, setReady } from '../net';
import { Icon, Sheet, CommandBox, OrdersPanel, Meter, useView, Section } from '../ui/common';
import { Emblem, Portrait } from '../ui/art';
import { num, num1, gold, pct, sign, trend, compact, seatTitle, STATUS_AR, TREATY_AR } from '../format';
import { sfx, startMusic, stopMusic, setVolume, setMood, moodFor } from '../audio';
import { Cinematics } from '../ui/Cinematic';
// heavier screens load on first use, so the story opens fast on a phone
const pick = <K extends string>(load: () => Promise<Record<K, any>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const MapScreen = pick(() => import('./power'), 'MapScreen');
const Military = pick(() => import('./power'), 'Military');
const Council = pick(() => import('./court'), 'Council');
const Intel = pick(() => import('./court'), 'Intel');
const Crises = pick(() => import('./court'), 'Crises');
const Treasury = pick(() => import('./realm'), 'Treasury');
const Society = pick(() => import('./realm'), 'Society');
const Cities = pick(() => import('./realm'), 'Cities');
const Diplomacy = pick(() => import('./world'), 'Diplomacy');
const Letters = pick(() => import('./world'), 'Letters');
const Chronicle = pick(() => import('./world'), 'Chronicle');
const Settings = pick(() => import('./meta'), 'Settings');
const EndReport = pick(() => import('./meta'), 'EndReport');
import { Projects, Designer } from './projects';
import { Story, Archive, FreshChapter, INTENSITY } from './story';
import { Notifications, useNotifications } from './notify';
import { Audience } from './audience';
import { Home } from './home';
import { Intro } from '../ui/intro';
import { Palace, LegacyScreen, CityScreen, MysteriesScreen } from './palace';

// Five places: the story (where every session starts), the world, the court,
// the kingdom and the shared palace. The playing style only decides how much of
// the simulation's depth is shown; nothing in the simulation changes with it.
type TabId = 'story' | 'world' | 'diwan' | 'realm' | 'palace';
type Level = 0 | 1 | 2; // 0 adventure, 1 kingdom, 2 expert
const TABS: { id: TabId; label: string; icon: () => ReactNode; screens: { id: ScreenId; label: string; min?: Level }[] }[] = [
  { id: 'story', label: 'الحكاية', icon: Icon.story, screens: [{ id: 'dashboard', label: 'اليوم' }, { id: 'story', label: 'الفصول' }, { id: 'archive', label: 'سجل التاريخ', min: 1 }, { id: 'chronicle', label: 'الحوليات', min: 2 }] },
  { id: 'world', label: 'العالم', icon: Icon.globe, screens: [{ id: 'map', label: 'الخريطة' }, { id: 'diplomacy', label: 'الدبلوماسية' }, { id: 'intel', label: 'الاستخبارات', min: 2 }] },
  { id: 'diwan', label: 'الديوان', icon: Icon.diwan, screens: [{ id: 'audience', label: 'المقابلات' }, { id: 'crises', label: 'القرارات' }, { id: 'council', label: 'المجلس' }, { id: 'mysteries', label: 'القضايا' }] },
  { id: 'realm', label: 'المملكة', icon: Icon.realm, screens: [{ id: 'city', label: 'المدينة' }, { id: 'projects', label: 'المشاريع' }, { id: 'military', label: 'الجيش' }, { id: 'treasury', label: 'الاقتصاد', min: 1 }, { id: 'society', label: 'المجتمع', min: 1 }, { id: 'cities', label: 'العمران', min: 2 }] },
  { id: 'palace', label: 'القصر', icon: Icon.crown, screens: [{ id: 'palace', label: 'القصر المشترك' }, { id: 'letters', label: 'المراسلات' }, { id: 'legacy', label: 'الإرث' }] },
];
const LEVEL: Record<string, Level> = { adventure: 0, kingdom: 1, expert: 2 };
const OUTSIDE: Partial<Record<ScreenId, TabId>> = { notifications: 'story', settings: 'story', end: 'story' };
const tabOf = (s: ScreenId): TabId => TABS.find((t) => t.screens.some((x) => x.id === s))?.id ?? OUTSIDE[s] ?? 'story';
const lastScreen: Partial<Record<TabId, ScreenId>> = {};

// Key figures at the start of each month (on this device), for ▲▼ changes.
interface Figures { treasury: number; stability: number; legitimacy: number; pop: number; army: number; food: number; prestige: number }
function useTrends(v: any, code: string | null): Partial<Record<keyof Figures, number>> {
  const key = `tc.fig.${code}.${v?.me.seat}`;
  const turn = v?.meta.turn ?? 0;
  const cur: Figures | null = v ? { treasury: v.realm.treasury, stability: v.realm.stability, legitimacy: v.realm.legitimacy, pop: v.realm.pop, army: v.realm.armyTotal, food: v.realm.foodMonths, prestige: v.realm.prestige } : null;
  const snap = useMemo(() => {
    let all: Record<string, Figures> = {};
    try {
      all = JSON.parse(localStorage.getItem(key) ?? '{}');
    } catch {}
    if (cur && !all[turn]) {
      all[turn] = cur;
      const keep = Object.keys(all).map(Number).sort((a, b) => b - a).slice(0, 4);
      all = Object.fromEntries(keep.map((k) => [k, all[k]]));
      try {
        localStorage.setItem(key, JSON.stringify(all));
      } catch {}
    }
    return all[turn - 1] ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, turn]);
  if (!snap || !cur) return {};
  const out: Partial<Record<keyof Figures, number>> = {};
  for (const k of Object.keys(cur) as (keyof Figures)[]) out[k] = cur[k] - snap[k];
  return out;
}

export function GameShell() {
  const view = useApp((s) => s.view);
  const geo = useApp((s) => s.geo);
  const screen = useApp((s) => s.screen);
  const prefs = useApp((s) => s.prefs);
  const code = useApp((s) => s.code);
  const [decree, setDecree] = useState(false);
  const [preset, setPreset] = useState<string | undefined>(undefined);
  const [orders, setOrders] = useState(false);
  const [design, setDesign] = useState(false);
  const notif = useNotifications();
  const trends = useTrends(view, code);
  useEffect(() => {
    if (prefs.music) startMusic();
    else stopMusic();
    setVolume(prefs.volume);
  }, [prefs.music, prefs.volume]);
  useEffect(() => {
    if (view) setMood(moodFor(view, screen));
  }, [view?.meta.turn, screen]);
  useEffect(() => {
    lastScreen[tabOf(screen)] = screen;
  }, [screen]);
  // the story: (re)load this crown's chapters whenever the connection opens (a reconnect may have missed one)
  const conn = useApp((s) => s.conn);
  const hasView = !!view;
  useEffect(() => {
    if (conn === 'open' && hasView) loadChapters();
  }, [conn, hasView]);
  if (!view || !geo) return <div className="menu"><div className="spinner" /><div className="muted">يُفتح ديوان المملكة…</div></div>;
  const v = view;
  const unreadLetters = v.bilateral.letters.filter((l: any) => l.to === v.me.seat && !l.read).length;
  const pendingInbox = v.inbox.filter((i: any) => i.status === 'pending').length;
  const awaiting = v.customs.filter((c) => c.awaitingMe).length;
  const acts = (v.activities ?? []) as any[];
  const shared = acts.filter((a) => a.needsMyResponse || a.needsMyChoice).length;
  const openCases = ((v.mysteries ?? []) as any[]).filter((m) => m.status === 'open').length;
  const badge: Partial<Record<ScreenId, number>> = { crises: v.decisions.length, letters: unreadLetters, diplomacy: pendingInbox, intel: v.plots.length, projects: awaiting, notifications: notif.unread.length, palace: shared, mysteries: openCases };
  const tabBadge = (t: (typeof TABS)[number]) => t.screens.reduce((a, s) => a + (badge[s.id] ?? 0), 0);
  const exile = v.realm.status === 'exile';
  const net = v.realm.ledger ? Object.values(v.realm.ledger.income as Record<string, number>).reduce((a, x) => a + x, 0) - Object.values(v.realm.ledger.expense as Record<string, number>).reduce((a, x) => a + x, 0) : 0;
  const tab = tabOf(screen);
  const level = LEVEL[prefs.style] ?? 0;
  const tabs = TABS.map((t) => ({ ...t, screens: t.screens.filter((x) => (x.min ?? 0) <= level || x.id === screen) }));
  const tabDef = tabs.find((t) => t.id === tab)!;
  const openDecree = (p?: string) => { setPreset(p); setDecree(true); };
  const active = !v.meta.over && !v.me.defeated;
  const tt = trend(trends.treasury);
  return (
    <div className={`shell ${active ? 'with-status' : ''}`}>
      <header className="topbar">
        <div className="realm">
          <Emblem emblem={v.realm.emblem} size={30} />
          <div style={{ minWidth: 0 }}>
            <div className="name">{v.realm.name}</div>
            <div className="date">{v.meta.date} · {v.meta.season}{v.meta.turnDays === 15 ? ' · نصف شهر' : ''}</div>
          </div>
        </div>
        <div className="chips">
          <span className="chip" title="الخزينة"><Icon.coin /> <span className="num">{num(v.realm.treasury)}</span>{tt && tt.tone !== 'flat' && <i className={`tr ${tt.tone}`} aria-label={`تغير ${tt.text}`}>{tt.text.slice(0, 1)}</i>}</span>
          <span className={`chip ${net < 0 ? 'bad' : ''} hide-xs`} title="صافي الشهر الماضي">{sign(Math.round(net))}</span>
          <span className="chip desk-only" title="الاستقرار">⚖ {num(v.realm.stability)}</span>
          <span className="chip desk-only" title="الغذاء بالأشهر">🌾 {num(v.realm.foodMonths)}</span>
          <button className="btn icon ghost" onClick={() => go('settings')} aria-label="الإعدادات"><Icon.gear /></button>
          <button className="btn icon ghost bell" onClick={() => go('notifications')} aria-label={`الإشعارات${notif.unread.length ? `: ${num(notif.unread.length)} غير مقروء` : ''}`}>
            <Icon.bell />
            {notif.unread.length > 0 && <span className="badge">{num(Math.min(99, notif.unread.length))}</span>}
          </button>
        </div>
      </header>
      <nav className="bottomnav" aria-label="أقسام المملكة">
        {tabs.map((t) => (
          <div key={t.id} className="navgroup">
            <button data-nav={t.id} className={`tabbtn ${tab === t.id ? 'on' : ''}`} onClick={() => { sfx('click'); go(t.id === tab ? t.screens[0].id : lastScreen[t.id] ?? t.screens[0].id); }} aria-current={tab === t.id ? 'page' : undefined}>
              <t.icon />
              <span>{t.label}</span>
              {tabBadge(t) > 0 && <span className="badge">{num(Math.min(99, tabBadge(t)))}</span>}
            </button>
            {t.screens.length > 1 && (
              <div className="desk-sub">
                {t.screens.map((s) => (
                  <button key={s.id} data-screen={s.id} className={`subbtn ${screen === s.id ? 'on' : ''}`} onClick={() => go(s.id)} aria-current={screen === s.id ? 'page' : undefined}>
                    {s.label}
                    {(badge[s.id] ?? 0) > 0 && <span className="count">{num(badge[s.id]!)}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </nav>
      <main className="main" key={prefs.numerals}>
        {tabDef.screens.length > 1 && (
          <div className="subtabs" role="tablist" aria-label={tabDef.label}>
            {tabDef.screens.map((s) => (
              <button key={s.id} data-screen={s.id} role="tab" aria-selected={screen === s.id} className={screen === s.id ? 'on' : ''} onClick={() => go(s.id)}>
                {s.label}
                {(badge[s.id] ?? 0) > 0 && <span className="count">{num(badge[s.id]!)}</span>}
              </button>
            ))}
          </div>
        )}
        <Suspense fallback={<div className="screen-loading"><div className="spinner" /></div>}>
        {screen === 'dashboard' && <Home trends={trends} openDecree={openDecree} openOrders={() => setOrders(true)} openDesign={() => setDesign(true)} />}
        {screen === 'palace' && <Palace />}
        {screen === 'legacy' && <LegacyScreen />}
        {screen === 'city' && <CityScreen />}
        {screen === 'mysteries' && <MysteriesScreen />}
        {screen === 'map' && <MapScreen />}
        {screen === 'council' && <Council />}
        {screen === 'treasury' && <Treasury />}
        {screen === 'military' && <Military />}
        {screen === 'diplomacy' && <Diplomacy />}
        {screen === 'intel' && <Intel />}
        {screen === 'society' && <Society />}
        {screen === 'cities' && <Cities />}
        {screen === 'letters' && <Letters />}
        {screen === 'chronicle' && <Chronicle />}
        {screen === 'crises' && <Crises />}
        {screen === 'settings' && <Settings />}
        {screen === 'end' && <EndReport />}
        {screen === 'projects' && <Projects />}
        {screen === 'story' && <Story />}
        {screen === 'archive' && <Archive />}
        {screen === 'notifications' && <Notifications />}
        {screen === 'audience' && <Audience />}
        </Suspense>
      </main>
      {active && <TurnBar openOrders={() => setOrders(true)} openDecree={exile ? undefined : () => openDecree()} />}
      <Sheet open={decree} onClose={() => { setDecree(false); setPreset(undefined); }} title="مرسوم ملكي بنص حر">
        <CommandBox key={preset ?? 'free'} preset={preset} onDone={() => { setDecree(false); setPreset(undefined); }} />
      </Sheet>
      <Sheet open={orders} onClose={() => setOrders(false)} title={`أوامر ${v.meta.date}`}>
        <OrdersPanel />
      </Sheet>
      <Sheet open={design} onClose={() => setDesign(false)} title="تصميم مشروع ملكي">
        <Designer onDone={() => setDesign(false)} />
      </Sheet>
      <Cinematics />
      <FreshChapter />
      <Intro />
    </div>
  );
}

/** The turn status bar: both crowns' readiness, the connection, the month's orders and the end-of-month control.
 *  It sits above the navigation in its own reserved space, so it never covers content. */
function TurnBar({ openOrders, openDecree }: { openOrders: () => void; openDecree?: () => void }) {
  const v = useView();
  const online = useApp((s) => s.online);
  const conn = useApp((s) => s.conn);
  const partner = v.partner;
  const partnerDone = partner.ready || partner.ai || partner.defeated;
  const resolving = v.me.ready && partnerDone;
  const waiting = v.me.ready && !partnerDone;
  const pState = partner.ai ? 'ai' : partner.defeated ? 'fallen' : partner.ready ? 'ready' : online[partner.seat] ? 'online' : 'away';
  const P_AR: Record<string, string> = { ai: 'يحكمه الحاسوب', fallen: 'سقط عرشه', ready: 'جاهز', online: 'يفكّر…', away: 'غائب' };
  const short = (s: string) => (s === 'saud' ? 'سعود' : 'لينا');
  return (
    <div className="turnbar" role="region" aria-label="حالة الشهر">
      <div className="tb-crowns" aria-live="polite">
        <span className={`crown-pill ${v.me.ready ? 'ready' : 'thinking'} ${v.me.seat}`} title={seatTitle(v.me.seat)}>
          <i aria-hidden>{v.me.ready ? '✓' : '…'}</i>{short(v.me.seat)}
        </span>
        <span className={`crown-pill ${pState} ${partner.seat}`} title={`${seatTitle(partner.seat)}: ${P_AR[pState]}`}>
          <i aria-hidden>{pState === 'ready' ? '✓' : pState === 'away' ? '○' : pState === 'ai' ? '⚙' : pState === 'fallen' ? '✕' : '…'}</i>{short(partner.seat)}
          <span className="pill-state">{P_AR[pState]}</span>
        </span>
        {conn !== 'open' && <span className="conn-warn" title="الاتصال بالخادم"><Icon.wifiOff /> <span className="hide-xs">يعاد الاتصال…</span></span>}
      </div>
      <div className="tb-actions">
        {openDecree && <button className="btn ghost written-decree-btn" onClick={openDecree} aria-label="مرسوم ملكي بنص حر" title="اكتب أي أمر أو سؤال"><Icon.quill /><span>اكتب</span></button>}
        <button className="btn ghost orders-btn" onClick={openOrders} aria-label={`أوامر هذا الشهر: ${num(v.me.orders.length)}`}>
          <Icon.scroll />{v.me.orders.length > 0 && <span className="orders-count num">{num(v.me.orders.length)}</span>}
        </button>
        <button className={`btn end-btn ${v.me.ready ? '' : 'primary'}`} aria-busy={resolving} disabled={resolving || conn !== 'open'} onClick={() => { sfx('click'); setReady(!v.me.ready); }}>
          {resolving ? <><span className="spinner small" /> يُحسم الشهر…</> : v.me.ready ? (waiting ? <>إلغاء · بانتظار {short(partner.seat)}</> : 'إلغاء الجاهزية') : <><Icon.hourglass /> إنهاء {v.meta.turnDays === 15 ? 'نصف الشهر' : 'الشهر'}</>}
        </button>
      </div>
    </div>
  );
}

export function Placeholder({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
