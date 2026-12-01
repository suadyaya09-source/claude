import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { go, setState, useApp, type ScreenId } from '../store';
import { loadChapters, setReady } from '../net';
import { Icon, Sheet, CommandBox, OrdersPanel, Meter, useView, Section } from '../ui/common';
import { Emblem, Portrait } from '../ui/art';
import { num, num1, gold, pct, sign, trend, compact, seatTitle, STATUS_AR, TREATY_AR } from '../format';
import { sfx, setBattleMood, startMusic, stopMusic, setVolume } from '../audio';
import { MapScreen } from './power';
import { Military } from './power';
import { Council, Intel, Crises } from './court';
import { Treasury, Society, Cities } from './realm';
import { Diplomacy, Letters, Chronicle } from './world';
import { Settings, EndReport } from './meta';
import { Projects, Designer } from './projects';
import { Story, Archive, FreshChapter, INTENSITY } from './story';
import { Notifications, useNotifications } from './notify';
import { Audience } from './audience';
import { CAT_ICON } from '../ui/project';

// Five sections, each with its own screens. The phone shows them as a bottom
// bar plus a strip of sub-sections; wide screens show one sidebar.
type TabId = 'throne' | 'world' | 'diwan' | 'realm' | 'more';
const TABS: { id: TabId; label: string; icon: () => ReactNode; screens: { id: ScreenId; label: string }[] }[] = [
  { id: 'throne', label: 'العرش', icon: Icon.crown, screens: [{ id: 'dashboard', label: 'مركز القيادة' }] },
  { id: 'world', label: 'العالم', icon: Icon.globe, screens: [{ id: 'map', label: 'الخريطة' }, { id: 'diplomacy', label: 'الدبلوماسية' }, { id: 'letters', label: 'التاج الآخر' }] },
  { id: 'diwan', label: 'الديوان', icon: Icon.diwan, screens: [{ id: 'council', label: 'المجلس' }, { id: 'crises', label: 'القرارات' }, { id: 'audience', label: 'كاتب الديوان' }, { id: 'intel', label: 'الاستخبارات' }] },
  { id: 'realm', label: 'المملكة', icon: Icon.realm, screens: [{ id: 'treasury', label: 'الاقتصاد' }, { id: 'projects', label: 'المشاريع' }, { id: 'military', label: 'الجيش' }, { id: 'society', label: 'المجتمع' }, { id: 'cities', label: 'العمران' }] },
  { id: 'more', label: 'المزيد', icon: Icon.more, screens: [{ id: 'story', label: 'حكاية العرش' }, { id: 'archive', label: 'سجل التاريخ' }, { id: 'chronicle', label: 'الحوليات' }, { id: 'notifications', label: 'الإشعارات' }, { id: 'settings', label: 'الإعدادات' }] },
];
const tabOf = (s: ScreenId): TabId => TABS.find((t) => t.screens.some((x) => x.id === s))?.id ?? 'throne';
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
    if (!view) return;
    setBattleMood(view.wars.some((w: any) => w.mySide));
  }, [view?.meta.turn]);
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
  const badge: Partial<Record<ScreenId, number>> = { crises: v.decisions.length, letters: unreadLetters, diplomacy: pendingInbox, intel: v.plots.length, projects: awaiting, notifications: notif.unread.length };
  const tabBadge = (t: (typeof TABS)[number]) => t.screens.reduce((a, s) => a + (badge[s.id] ?? 0), 0);
  const exile = v.realm.status === 'exile';
  const net = v.realm.ledger ? Object.values(v.realm.ledger.income as Record<string, number>).reduce((a, x) => a + x, 0) - Object.values(v.realm.ledger.expense as Record<string, number>).reduce((a, x) => a + x, 0) : 0;
  const tab = tabOf(screen);
  const tabDef = TABS.find((t) => t.id === tab)!;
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
          <button className="btn icon ghost bell" onClick={() => go('notifications')} aria-label={`الإشعارات${notif.unread.length ? `: ${num(notif.unread.length)} غير مقروء` : ''}`}>
            <Icon.bell />
            {notif.unread.length > 0 && <span className="badge">{num(Math.min(99, notif.unread.length))}</span>}
          </button>
        </div>
      </header>
      <nav className="bottomnav" aria-label="أقسام المملكة">
        {TABS.map((t) => (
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
        {screen === 'dashboard' && <Dashboard trends={trends} openDecree={openDecree} openOrders={() => setOrders(true)} openDesign={() => setDesign(true)} />}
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
        {openDecree && <button className="btn icon ghost" onClick={openDecree} aria-label="مرسوم ملكي بنص حر" title="مرسوم ملكي"><Icon.quill /></button>}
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

type Alert = { tone: 'grave' | 'bad' | 'gold' | 'good' | 'info'; text: string; go?: ScreenId; act?: () => void; cta?: string };

function TrendTag({ d, good = 'up', digits = 0 }: { d: number | undefined; good?: 'up' | 'down'; digits?: number }) {
  const t = trend(d, good, digits);
  if (!t) return null;
  return <span className={`trend ${t.tone}`}>{t.text}</span>;
}

function Dashboard({ trends, openDecree, openOrders, openDesign }: { trends: Partial<Record<string, number>>; openDecree: (preset?: string) => void; openOrders: () => void; openDesign: () => void }) {
  const v = useView();
  const chapters = useApp((s) => s.chapters);
  const r = v.realm;
  const ruler = r.ruler;
  const income = Object.values(r.ledger.income as Record<string, number>).reduce((a, x) => a + x, 0);
  const expense = Object.values(r.ledger.expense as Record<string, number>).reduce((a, x) => a + x, 0);
  const net = income - expense;
  const myWars = v.wars.filter((w: any) => w.mySide);
  const own = v.provinces.filter((p) => p.owner === v.me.faction);
  const famine = own.filter((p) => p.famine);
  const sick = own.filter((p) => p.disease);
  const revolts = own.filter((p) => p.rebels);
  const sieges = own.filter((p) => p.siege);
  const B = v.bilateral;
  const exile = r.status === 'exile';
  const building = v.customs.filter((c) => c.status === 'building');
  const activeC = v.customs.filter((c) => c.status === 'active');

  const urgent: Alert[] = [];
  const important: Alert[] = [];
  const routine: Alert[] = [];
  const chances: Alert[] = [];
  for (const d of v.decisions) urgent.push({ tone: d.urgent ? 'grave' : 'bad', text: `قرار مطلوب: ${d.title}`, go: 'crises', cta: 'قرّر' });
  for (const c of v.customs) if (c.awaitingMe) urgent.push({ tone: 'gold', text: `${v.partner.title} يدعوك إلى مشروع مشترك: «${c.name}»`, go: 'projects', cta: 'اطّلع' });
  if (revolts.length) urgent.push({ tone: 'grave', text: `ثورة في ${revolts.map((p) => p.town).join('، ')}`, go: 'map' });
  if (sieges.length) urgent.push({ tone: 'grave', text: `حصار على ${sieges.map((p) => p.town).join('، ')}`, go: 'military' });
  if (famine.length) urgent.push({ tone: 'grave', text: `مجاعة في ${num(famine.length)} ${famine.length === 1 ? 'إقليم' : 'أقاليم'}`, go: 'society' });
  if (r.foodMonths < 1.5) urgent.push({ tone: 'bad', text: `الغذاء يكفي ${num1(r.foodMonths)} شهر فقط`, go: 'treasury' });
  if (r.arrears.army > 1) urgent.push({ tone: 'bad', text: `رواتب الجند متأخرة: ${gold(r.arrears.army)}`, go: 'military' });
  if (myWars.length) important.push({ tone: 'bad', text: `في حرب: ${myWars.map((w: any) => w.name).join('، ')}`, go: 'military' });
  if (v.plots.length) important.push({ tone: 'bad', text: 'مؤامرة مكشوفة في البلاط', go: 'intel' });
  if (sick.length) important.push({ tone: 'bad', text: `وباء في ${num(sick.length)} ${sick.length === 1 ? 'إقليم' : 'أقاليم'}`, go: 'society' });
  if (v.inbox.some((i: any) => i.status === 'pending')) important.push({ tone: 'gold', text: 'مقترحات دبلوماسية تنتظر الرد', go: 'diplomacy' });
  const unread = B.letters.filter((l: any) => l.to === v.me.seat && !l.read).length;
  if (unread) important.push({ tone: 'gold', text: `${num(unread)} ${unread === 1 ? 'رسالة' : 'رسائل'} من ${v.partner.title}`, go: 'letters' });
  if (r.loans.some((l: any) => l.missed >= 1)) important.push({ tone: 'bad', text: 'أقساط ديون متأخرة', go: 'treasury' });
  if (r.stability < 35) important.push({ tone: 'bad', text: `الاستقرار منخفض (${num(r.stability)})`, go: 'society' });
  if (net < 0 && r.treasury < -net * 6) important.push({ tone: 'bad', text: `عجز شهري ${gold(-net)} والخزينة لا تحتمله طويلًا`, go: 'treasury' });
  if (v.council.some((c: any) => c.minister < 0)) important.push({ tone: 'info', text: 'مناصب شاغرة في المجلس', go: 'council' });
  routine.push({ tone: 'info', text: v.me.orders.length ? `${num(v.me.orders.length)} ${v.me.orders.length === 1 ? 'أمر' : 'أوامر'} تُنفَّذ عند نهاية الشهر` : 'لم تُصدر أوامر لهذا الشهر بعد', act: openOrders, cta: 'الأوامر' });
  for (const c of building.slice(0, 3)) routine.push({ tone: 'info', text: `«${c.name}» قيد الإنشاء: ${num(c.progress)}٪`, go: 'projects' });
  if (activeC.length) routine.push({ tone: 'good', text: `${num(activeC.length)} ${activeC.length === 1 ? 'مؤسسة قائمة' : 'مؤسسات قائمة'} تعمل بكفاءة متوسطة ${num(activeC.reduce((a, c) => a + c.efficiency, 0) / activeC.length)}٪`, go: 'projects' });
  for (const a of v.advice) if (a.stance === 'opportunity') chances.push({ tone: 'good', text: a.title, go: 'council' });
  if (!exile && net > 0 && r.treasury > expense * 4 && building.length < 2) chances.push({ tone: 'good', text: 'الخزينة تسمح بمشروع ملكي جديد', act: openDesign, cta: 'صمّم' });
  if (!exile && !v.partner.defeated && B.bond >= 55 && !v.customs.some((c) => c.joint && ['awaiting', 'building', 'active'].includes(c.status))) chances.push({ tone: 'good', text: `المودّة مع ${v.partner.title} تسمح بمشروع مشترك`, act: () => openDecree(`أبي أنا و${v.partner.seat === 'lina' ? 'لينا' : 'سعود'} ننشئ مؤسسة تجارية مشتركة`), cta: 'اقترح' });
  const latest = chapters[0];
  const Block = ({ title, list, tone }: { title: string; list: Alert[]; tone: string }) =>
    list.length ? (
      <section className={`cc-block ${tone}`}>
        <h2 className="cc-h">{title} <span className="count">{num(list.length)}</span></h2>
        <div className="list">
          {list.map((a, i) => (
            <button key={i} className={`alert ${a.tone}`} onClick={() => (a.act ? a.act() : a.go && go(a.go))}>
              <span className="alert-dot" aria-hidden />
              <span className="grow" style={{ textAlign: 'start' }}>{a.text}</span>
              <span className="alert-cta">{a.cta ?? 'افتح'} ‹</span>
            </button>
          ))}
        </div>
      </section>
    ) : null;
  return (
    <div className="dashboard">
      {v.me.defeated && (
        <div className="parchment" style={{ marginBottom: 12 }}>
          <div className="title" style={{ fontSize: '1.4rem' }}>سقط العرش</div>
          <p className="prose" style={{ margin: 0 }}>لم يعد لك عرش تحكمه في هذه الحملة. يمكنك متابعة الحوليات ومراسلة التاج الآخر إن بقي قائمًا.</p>
          <button className="btn small" onClick={() => go('end')}>التقرير الختامي</button>
        </div>
      )}
      {exile && (
        <div className="parchment" style={{ marginBottom: 12 }}>
          <div className="title" style={{ fontSize: '1.4rem' }}>البلاط في المنفى</div>
          <p className="prose" style={{ margin: 0 }}>
            يقيم {v.me.title} {r.exileHost >= 0 ? `في ضيافة ${v.factions[r.exileHost]?.name}` : 'بلا مضيف'}. الموالون في الوطن: {num(r.restorationSupport)}٪. لاستعادة العرش يلزم مال وجيش ودعم — وتحرير العاصمة.
          </p>
        </div>
      )}
      <section className="hero panel gilded">
        <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
          {ruler && <Portrait seed={ruler.portrait} gender={ruler.gender} role="ruler" size={72} age={ruler.age} />}
          <div className="grow">
            <div className="hero-title">{v.me.title}</div>
            <div className="muted small">{r.name} · {r.governmentAr} · {STATUS_AR[r.status]}{ruler ? ` · ${num(ruler.age)} سنة` : ''}</div>
            {r.heir ? <div className="faint">ولي العهد: {r.heir.name} ({num(r.heir.age)})</div> : <div className="faint bad">لا وريث للعرش</div>}
          </div>
        </div>
        <div className="kpis">
          <div className="kpi"><span className="k">الخزينة</span><span className="v num">{num(r.treasury)}</span><TrendTag d={trends.treasury} /></div>
          <div className="kpi"><span className="k">صافي الشهر</span><span className={`v num ${net >= 0 ? 'good' : 'bad'}`}>{sign(Math.round(net))}</span><span className="d">دخل {num(income)}</span></div>
          <div className="kpi"><span className="k">الاستقرار</span><span className="v num">{num(r.stability)}</span><TrendTag d={trends.stability} /></div>
          <div className="kpi"><span className="k">الشرعية</span><span className="v num">{num(r.legitimacy)}</span><TrendTag d={trends.legitimacy} /></div>
          <div className="kpi"><span className="k">الجيش</span><span className="v num">{num(r.armyTotal)}</span><TrendTag d={trends.army} /></div>
          <div className="kpi"><span className="k">الغذاء</span><span className={`v num ${r.foodMonths < 1.5 ? 'bad' : ''}`}>{num1(r.foodMonths)} <small>شهر</small></span><TrendTag d={trends.food} digits={1} /></div>
          <div className="kpi"><span className="k">السكان</span><span className="v num">{compact(r.pop)}</span><TrendTag d={trends.pop} /></div>
          <div className="kpi"><span className="k">الدين</span><span className="v num">{num(r.debt)}</span><span className="d">{r.debt ? `فائدة ${pct(r.loans.reduce((a: number, l: any) => a + l.rate * l.principal, 0) / Math.max(1, r.debt))}` : 'لا ديون'}</span></div>
        </div>
      </section>

      <div className="cc-grid">
        <Block title="العاجل" list={urgent} tone="urgent" />
        <Block title="المهم" list={important} tone="important" />
        <Block title="الروتين" list={routine} tone="routine" />
        <Block title="الفرص" list={chances} tone="chances" />
      </div>
      {!urgent.length && !important.length && <div className="calm-note">لا شيء عاجل على مكتب العرش هذا الشهر.</div>}

      <div className="quick">
        {!exile && <button className="btn primary" onClick={() => openDecree()}><Icon.quill /> مرسوم بنص حر</button>}
        {!exile && <button className="btn" onClick={openDesign}><Icon.project /> مشروع جديد</button>}
        <button className="btn" onClick={() => openDecree('استدعوا مجلس الحكم وأبي كل وزير يعطيني رأيه في وضع المملكة')}><Icon.council /> مجلس الحكم</button>
        <button className="btn" onClick={() => openDecree('تقرير مفصل عن أوضاع المملكة وأحداثها الأخيرة')}><Icon.scroll /> تقرير المملكة</button>
        <button className="btn" onClick={() => openDecree('تقرير عن أوضاع العالم والممالك المجاورة والمخاطر')}><Icon.globe /> تقرير العالم</button>
      </div>

      <div className="grid2-lg">
        <Section title="من حكاية العرش" extra={<button className="btn small" onClick={() => go('story')}>الحكاية</button>}>
          {latest ? (
            <button className="chapter-teaser" onClick={() => go('story')}>
              <span className="ch-kicker">الفصل {num(latest.number)} · {latest.date}</span>
              <span className="ch-title-s">{latest.title}</span>
              <span className={`tag ${INTENSITY[latest.intensity]?.tone ?? ''}`}>{INTENSITY[latest.intensity]?.ar}</span>
              {latest.sections.slice(0, 1).flatMap((s) => s.items.slice(0, 2)).map((i) => <span key={i.id} className="small muted">{i.text}</span>)}
            </button>
          ) : (
            <div className="faint small">يُكتب أول فصل عند نهاية هذا الشهر، من الوقائع وحدها.</div>
          )}
        </Section>
        <Section title={`مع ${v.partner.title}`} extra={<button className="btn small" onClick={() => go('letters')}>المراسلات</button>}>
          <div className="row" style={{ gap: 12 }}>
            {B.partnerRuler && <Portrait seed={B.partnerRuler.portrait} gender={B.partnerRuler.gender} role="ruler" size={52} age={B.partnerRuler.age} />}
            <div className="grow col" style={{ gap: 4 }}>
              <div className="row between small"><span>المودّة</span><b className="num">{num(B.bond)}</b></div>
              <Meter value={B.bond} />
              <div className="row between small"><span>الثقة السياسية</span><b className="num">{num(B.trust)}</b></div>
              <Meter value={B.trust} />
              <div className="row wrap" style={{ gap: 6 }}>
                {B.treaties.map((t: string) => <span key={t} className="tag gold">{TREATY_AR[t] ?? t}</span>)}
                {v.customs.filter((c) => c.joint && ['building', 'active'].includes(c.status)).map((c) => <span key={c.id} className="tag emerald">{CAT_ICON[c.category] ?? '✦'} {c.name}</span>)}
                {v.partner.defeated && <span className="tag grave">سقط عرشه</span>}
              </div>
            </div>
          </div>
          {B.moments.length > 0 && <p className="prose small muted" style={{ marginBottom: 0 }}>{B.moments[B.moments.length - 1].text}</p>}
        </Section>
      </div>

      <Section title="أخبار الأمصار" extra={<button className="btn small" onClick={() => go('chronicle')}>الحوليات</button>}>
        <div className="list">
          {v.news.slice(-4).reverse().map((n) => (
            <div key={n.id} className="col" style={{ gap: 0 }}>
              <b className={n.tone === 'grave' ? 'grave' : ''} style={{ fontFamily: 'var(--f-prose)', fontSize: '1.05rem' }}>{n.headline}</b>
              <span className="faint">{n.date}</span>
            </div>
          ))}
          {!v.news.length && <div className="faint">لا أخبار بعد.</div>}
        </div>
      </Section>

      <Section title="ما جرى في الشهر الماضي">
        <div className="col" style={{ gap: 0 }}>
          {v.chronicle.filter((c) => c.day >= v.meta.day - v.meta.turnDays && c.type !== 'order.result').slice(-8).reverse().map((c) => (
            <div key={c.id} className={`chronicle-entry ${c.tone}`}><div className="small">{c.text}</div></div>
          ))}
          {v.chronicle.filter((c) => c.type === 'order.result' && c.day >= v.meta.day - v.meta.turnDays).length > 0 && (
            <details className="fold">
              <summary className="muted small">نتائج أوامرك</summary>
              {v.chronicle.filter((c) => c.type === 'order.result' && c.day >= v.meta.day - v.meta.turnDays).map((c) => <div key={c.id} className={`small ${c.tone === 'good' ? 'good' : 'bad'}`}>• {c.text}</div>)}
            </details>
          )}
        </div>
      </Section>
    </div>
  );
}

function Cinematics() {
  const cine = useApp((s) => s.cine);
  const motion = useApp((s) => s.prefs.motion);
  const [out, setOut] = useState(false);
  const c = cine[0] as any;
  useEffect(() => {
    if (!c) return;
    const kind = c.kind;
    sfx(kind === 'warDeclaration' || kind === 'defeat' ? 'war' : kind === 'death' || kind === 'dynastyCollapse' || kind === 'capitalFall' ? 'death' : kind === 'victory' ? 'victory' : 'celebration');
    if (!motion) {
      const t = setTimeout(() => setState((s) => ({ cine: s.cine.slice(1) })), 2500);
      return () => clearTimeout(t);
    }
  }, [c?.id]);
  if (!c) return null;
  const close = () => {
    setOut(true);
    setTimeout(() => {
      setOut(false);
      setState((s) => ({ cine: s.cine.slice(1) }));
    }, 500);
  };
  return (
    <div className={`cine ${c.tone === 'grave' ? 'grave' : ''} ${out ? 'out' : ''}`} onClick={close} role="dialog" aria-label={c.headline}>
      <div className="rays" />
      <div className="content">
        <svg className="seal" width="92" height="92" viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r="44" fill="none" stroke={c.tone === 'grave' ? '#c9644f' : '#e8c97a'} strokeWidth="2" />
          <circle cx="50" cy="50" r="36" fill="none" stroke={c.tone === 'grave' ? '#c9644f' : '#c9a24a'} strokeWidth="1" strokeDasharray="3 4" />
          <path d="M28 62 L33 36 L43 50 L50 30 L57 50 L67 36 L72 62 Z" fill={c.tone === 'grave' ? '#c9644f' : '#e8c97a'} />
        </svg>
        <div className="kicker">{c.kicker}</div>
        <div className="headline">{c.headline}</div>
        <div className="text">{c.text}</div>
        <div className="tap">انقر للمتابعة</div>
      </div>
    </div>
  );
}

export function Placeholder({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
