import { useEffect, useState, type ReactNode } from 'react';
import { go, setState, useApp, type ScreenId } from '../store';
import { setReady } from '../net';
import { Icon, Sheet, CommandBox, OrdersPanel, Meter, Stat, useView, Section } from '../ui/common';
import { Emblem, Portrait } from '../ui/art';
import { num, num1, gold, pct, sign, seatTitle, STATUS_AR } from '../format';
import { sfx, setBattleMood, startMusic, stopMusic, setVolume } from '../audio';
import { MapScreen } from './power';
import { Military } from './power';
import { Council, Intel, Crises } from './court';
import { Treasury, Society, Cities } from './realm';
import { Diplomacy, Letters, Chronicle } from './world';
import { Settings, EndReport } from './meta';

const NAV: { id: ScreenId; label: string; icon: () => ReactNode; mobile?: boolean }[] = [
  { id: 'dashboard', label: 'العرش', icon: Icon.crown, mobile: true },
  { id: 'map', label: 'الخريطة', icon: Icon.map, mobile: true },
  { id: 'crises', label: 'الأزمات', icon: Icon.flame, mobile: true },
  { id: 'letters', label: 'المراسلات', icon: Icon.letter, mobile: true },
  { id: 'council', label: 'المجلس', icon: Icon.council },
  { id: 'treasury', label: 'الخزينة', icon: Icon.coin },
  { id: 'military', label: 'الجيش', icon: Icon.sword },
  { id: 'diplomacy', label: 'الدبلوماسية', icon: Icon.scroll },
  { id: 'intel', label: 'الاستخبارات', icon: Icon.eye },
  { id: 'society', label: 'المجتمع', icon: Icon.people },
  { id: 'cities', label: 'المدن والعمران', icon: Icon.city },
  { id: 'chronicle', label: 'الحوليات', icon: Icon.book },
  { id: 'settings', label: 'الإعدادات', icon: Icon.gear },
];

export function GameShell() {
  const view = useApp((s) => s.view);
  const geo = useApp((s) => s.geo);
  const screen = useApp((s) => s.screen);
  const prefs = useApp((s) => s.prefs);
  const [more, setMore] = useState(false);
  const [decree, setDecree] = useState(false);
  const [preset, setPreset] = useState<string | undefined>(undefined);
  const [orders, setOrders] = useState(false);
  useEffect(() => {
    if (prefs.music) startMusic();
    else stopMusic();
    setVolume(prefs.volume);
  }, [prefs.music, prefs.volume]);
  useEffect(() => {
    if (!view) return;
    setBattleMood(view.wars.some((w: any) => w.mySide));
  }, [view?.meta.turn]);
  if (!view || !geo) return <div className="menu"><div className="spinner" /><div className="muted">يُفتح ديوان المملكة…</div></div>;
  const v = view;
  const pendingDecisions = v.decisions.length;
  const unreadLetters = v.bilateral.letters.filter((l: any) => l.to === v.me.seat && !l.read).length;
  const pendingInbox = v.inbox.filter((i: any) => i.status === 'pending').length;
  const badge: Partial<Record<ScreenId, number>> = { crises: pendingDecisions, letters: unreadLetters, diplomacy: pendingInbox, intel: v.plots.length };
  const exile = v.realm.status === 'exile';
  const income = Object.entries(v.realm.ledger.income).filter(([k]) => k.endsWith('Tax')).reduce((a: number, [, x]) => a + (x as number), 0);
  const expense = Object.values(v.realm.ledger.expense as Record<string, number>).reduce((a, x) => a + x, 0);
  return (
    <div className="shell">
      <header className="topbar">
        <div className="realm">
          <Emblem emblem={v.realm.emblem} size={30} />
          <div style={{ minWidth: 0 }}>
            <div className="name">{v.realm.name}</div>
            <div className="date">{v.meta.date} · {v.meta.season}{v.meta.turnDays === 15 ? ' · نصف شهر' : ''}</div>
          </div>
        </div>
        <div className="chips">
          <span className="chip" title="الخزينة"><Icon.coin /> {num(v.realm.treasury)}</span>
          <span className={`chip ${income - expense < 0 ? 'bad' : ''}`} title="رصيد الشهر الماضي">{sign(Math.round(income - expense))}</span>
          <span className="chip desk-only" title="الاستقرار">⚖ {num(v.realm.stability)}</span>
          <span className="chip desk-only" title="الغذاء بالأشهر">🌾 {num(v.realm.foodMonths)}</span>
        </div>
      </header>
      <nav className="bottomnav" aria-label="أقسام المملكة">
        {NAV.map((n) => (
          <button key={n.id} className={`${screen === n.id ? 'on' : ''} ${n.mobile ? '' : 'desk-only'}`} onClick={() => go(n.id)} aria-current={screen === n.id}>
            <n.icon />
            <span>{n.label}</span>
            {(badge[n.id] ?? 0) > 0 && <span className="badge">{num(badge[n.id]!)}</span>}
          </button>
        ))}
        <button className="more-only" onClick={() => setMore(true)} style={{ display: undefined }}>
          <Icon.more />
          <span>المزيد</span>
          {(badge.diplomacy ?? 0) + (badge.intel ?? 0) > 0 && <span className="badge">{num((badge.diplomacy ?? 0) + (badge.intel ?? 0))}</span>}
        </button>
      </nav>
      <main className="main">
        {screen === 'dashboard' && <Dashboard openDecree={(p?: string) => { setPreset(p); setDecree(true); }} openOrders={() => setOrders(true)} />}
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
      </main>
      {!v.meta.over && !v.me.defeated && <EndTurn openOrders={() => setOrders(true)} />}
      {!v.meta.over && !v.me.defeated && !exile && (
        <button className="btn fab primary" onClick={() => setDecree(true)} aria-label="المرسوم الملكي"><Icon.quill /> <span className="desk-only">مرسوم</span></button>
      )}
      <Sheet open={more} onClose={() => setMore(false)} title="أقسام المملكة">
        <div className="grid2">
          {NAV.filter((n) => !n.mobile).map((n) => (
            <button key={n.id} className="btn" style={{ justifyContent: 'flex-start', position: 'relative' }} onClick={() => { setMore(false); go(n.id); }}>
              <span style={{ width: 22, height: 22, display: 'inline-flex' }}><n.icon /></span> {n.label}
              {(badge[n.id] ?? 0) > 0 && <span className="tag grave" style={{ marginInlineStart: 'auto' }}>{num(badge[n.id]!)}</span>}
            </button>
          ))}
        </div>
      </Sheet>
      <Sheet open={decree} onClose={() => { setDecree(false); setPreset(undefined); }} title="مرسوم ملكي بنص حر">
        <CommandBox key={preset ?? 'free'} preset={preset} onDone={() => { setDecree(false); setPreset(undefined); }} />
      </Sheet>
      <Sheet open={orders} onClose={() => setOrders(false)} title={`أوامر ${v.meta.date}`}>
        <OrdersPanel />
      </Sheet>
      <Cinematics />
    </div>
  );
}

function EndTurn({ openOrders }: { openOrders: () => void }) {
  const v = useView();
  const online = useApp((s) => s.online);
  const partner = v.partner;
  const waiting = v.me.ready && !partner.ready && !partner.ai && !partner.defeated;
  return (
    <div className="endturn">
      <button className={`btn ${v.me.ready ? '' : 'primary pulse'}`} onClick={() => { sfx('click'); setReady(!v.me.ready); }}>
        <Icon.hourglass /> {v.me.ready ? (waiting ? `بانتظار ${seatTitle(partner.seat)}…` : 'إلغاء الجاهزية') : `إنهاء ${v.meta.turnDays === 15 ? 'نصف الشهر' : 'الشهر'}`}
      </button>
      <button className="btn small" onClick={openOrders} aria-label="أوامر هذا الشهر">
        {num(v.me.orders.length)} أمر
      </button>
      {!partner.ai && (
        <span className={`tag ${partner.ready ? 'gold' : online[partner.seat] ? 'good' : ''}`} title={seatTitle(partner.seat)}>
          {partner.ready ? 'الآخر جاهز' : online[partner.seat] ? 'الآخر متصل' : 'الآخر غائب'}
        </span>
      )}
    </div>
  );
}

function Dashboard({ openDecree, openOrders }: { openDecree: (preset?: string) => void; openOrders: () => void }) {
  const v = useView();
  const r = v.realm;
  const ruler = r.ruler;
  const income = Object.entries(r.ledger.income).filter(([k]) => k.endsWith('Tax')).reduce((a: number, [, x]) => a + (x as number), 0);
  const expense = Object.values(r.ledger.expense as Record<string, number>).reduce((a, x) => a + x, 0);
  const myWars = v.wars.filter((w: any) => w.mySide);
  const famine = v.provinces.filter((p) => p.owner === v.me.faction && p.famine);
  const sick = v.provinces.filter((p) => p.owner === v.me.faction && p.disease);
  const revolts = v.provinces.filter((p) => p.owner === v.me.faction && p.rebels);
  const B = v.bilateral;
  const alerts: { tone: string; text: string; go: ScreenId }[] = [];
  if (v.decisions.length) alerts.push({ tone: 'grave', text: `${num(v.decisions.length)} مسائل تنتظر قرار العرش`, go: 'crises' });
  if (v.inbox.some((i: any) => i.status === 'pending')) alerts.push({ tone: 'gold', text: 'مقترحات دبلوماسية تنتظر الرد', go: 'diplomacy' });
  if (v.plots.length) alerts.push({ tone: 'grave', text: `مؤامرة مكشوفة في البلاط`, go: 'intel' });
  if (famine.length) alerts.push({ tone: 'grave', text: `مجاعة في ${num(famine.length)} أقاليم`, go: 'society' });
  if (sick.length) alerts.push({ tone: 'bad', text: `وباء في ${num(sick.length)} أقاليم`, go: 'society' });
  if (revolts.length) alerts.push({ tone: 'grave', text: `ثورة في ${revolts.map((p) => p.town).join('، ')}`, go: 'map' });
  if (r.arrears.army > 1) alerts.push({ tone: 'bad', text: `رواتب الجند متأخرة: ${gold(r.arrears.army)}`, go: 'military' });
  if (r.loans.some((l: any) => l.missed >= 1)) alerts.push({ tone: 'bad', text: 'أقساط ديون متأخرة', go: 'treasury' });
  if (myWars.length) alerts.push({ tone: 'bad', text: `في حرب: ${myWars.map((w: any) => w.name).join('، ')}`, go: 'military' });
  for (const c of v.council) if (c.minister < 0) {
    alerts.push({ tone: 'bad', text: 'مناصب شاغرة في المجلس', go: 'council' });
    break;
  }
  return (
    <div>
      {v.me.defeated && (
        <div className="parchment" style={{ marginBottom: 12 }}>
          <div className="title" style={{ fontSize: '1.4rem' }}>سقط العرش</div>
          <p className="prose" style={{ margin: 0 }}>لم يعد لك عرش تحكمه في هذه الحملة. يمكنك متابعة الحوليات ومراسلة التاج الآخر إن بقي قائمًا.</p>
          <button className="btn small" onClick={() => go('end')}>التقرير الختامي</button>
        </div>
      )}
      {r.status === 'exile' && (
        <div className="parchment" style={{ marginBottom: 12 }}>
          <div className="title" style={{ fontSize: '1.4rem' }}>البلاط في المنفى</div>
          <p className="prose" style={{ margin: 0 }}>
            يقيم {v.me.title} {r.exileHost >= 0 ? `في ضيافة ${v.factions[r.exileHost]?.name}` : 'بلا مضيف'}. الموالون في الوطن: {num(r.restorationSupport)}٪. لاستعادة العرش يلزم مال وجيش ودعم — وتحرير العاصمة.
          </p>
        </div>
      )}
      <section className="panel gilded" style={{ marginBottom: 12 }}>
        <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
          {ruler && <Portrait seed={ruler.portrait} gender={ruler.gender} role="ruler" size={78} age={ruler.age} />}
          <div className="grow">
            <div className="title" style={{ fontSize: '1.45rem', lineHeight: 1.3 }}>{v.me.title}</div>
            <div className="muted small">{r.name} · {r.governmentAr} · {STATUS_AR[r.status]}{ruler ? ` · ${num(ruler.age)} سنة` : ''}</div>
            {r.heir ? <div className="faint">ولي العهد: {r.heir.name} ({num(r.heir.age)})</div> : <div className="faint bad">لا وريث للعرش</div>}
            <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
              {ruler?.traits.map((t: string) => <span key={t} className="tag">{t}</span>)}
              {r.overlord >= 0 && <span className="tag bad">تابع لـ{v.factions[r.overlord]?.short}</span>}
            </div>
          </div>
        </div>
        <hr className="sep" />
        <div className="grid3">
          <Stat k="الخزينة" v={num(r.treasury)} d={<span className={income - expense >= 0 ? 'good' : 'bad'}>{sign(Math.round(income - expense))} شهريًا</span>} />
          <Stat k="الدين" v={num(r.debt)} d={r.debt ? `فائدة ${pct(r.loans.reduce((a: number, l: any) => a + l.rate * l.principal, 0) / Math.max(1, r.debt))}` : 'لا ديون'} />
          <Stat k="السكان" v={num(r.pop)} d={`${num(r.provincesCount)} أقاليم`} />
          <Stat k="الجيش" v={num(r.armyTotal)} d={`احتياط ${num(r.manpower)}`} />
          <Stat k="الغذاء" v={`${num(r.foodMonths)} شهر`} tone={r.foodMonths < 1.5 ? 'bad' : ''} d={`الأسعار ×${num1(r.foodIndex)}`} />
          <Stat k="الهيبة" v={num(r.prestige)} d={`إنهاك الحرب ${num(r.warExhaustion)}`} />
        </div>
        <div className="col" style={{ gap: 6, marginTop: 10 }}>
          <div className="row between small"><span>الاستقرار</span><b>{num(r.stability)}</b></div>
          <Meter value={r.stability} tone="auto" />
          <div className="row between small"><span>الشرعية</span><b>{num(r.legitimacy)}</b></div>
          <Meter value={r.legitimacy} tone="auto" />
        </div>
      </section>

      {alerts.length > 0 && (
        <Section title="ما يستدعي انتباه العرش">
          <div className="list">
            {alerts.map((a, i) => (
              <div key={i} className="item click" onClick={() => go(a.go)} role="button">
                <span className={`tag ${a.tone}`}>!</span>
                <span className="grow">{a.text}</span>
                <span className="faint">←</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      <div className="grid2-lg">
        <Section title={`مع ${v.partner.title}`} extra={<button className="btn small" onClick={() => go('letters')}>المراسلات</button>}>
          <div className="row" style={{ gap: 12 }}>
            {B.partnerRuler && <Portrait seed={B.partnerRuler.portrait} gender={B.partnerRuler.gender} role="ruler" size={56} age={B.partnerRuler.age} />}
            <div className="grow col" style={{ gap: 4 }}>
              <div className="row between small"><span>المودّة</span><b>{num(B.bond)}</b></div>
              <Meter value={B.bond} />
              <div className="row between small"><span>الثقة السياسية</span><b>{num(B.trust)}</b></div>
              <Meter value={B.trust} />
              <div className="row wrap" style={{ gap: 6 }}>
                {B.treaties.map((t: string) => <span key={t} className="tag gold">{t === 'union' ? 'اتحاد ملكي' : t === 'federation' ? 'حلف التاجين' : t === 'alliance' ? 'حلف' : t === 'trade' ? 'تجارة' : t === 'jointCommand' ? 'قيادة مشتركة' : t === 'marriage' ? 'مصاهرة' : t}</span>)}
                {v.partner.defeated && <span className="tag grave">سقط عرشه</span>}
              </div>
            </div>
          </div>
          {B.moments.length > 0 && <p className="prose small muted" style={{ marginBottom: 0 }}>{B.moments[B.moments.length - 1].text}</p>}
        </Section>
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
      </div>

      <Section title="ما جرى في الشهر الماضي">
        <div className="col">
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

      <div className="row wrap">
        <button className="btn" onClick={() => openDecree()}><Icon.quill /> مرسوم بنص حر</button>
        <button className="btn" onClick={() => openDecree('تقرير مفصل عن أوضاع المملكة وأحداثها الأخيرة')}><Icon.scroll /> تقرير المملكة</button>
        <button className="btn" onClick={() => openDecree('تقرير عن أوضاع العالم والممالك المجاورة والمخاطر')}><Icon.eye /> تقرير العالم</button>
        <button className="btn" onClick={openOrders}>أوامر هذا الشهر ({num(v.me.orders.length)})</button>
        <button className="btn" onClick={() => go('council')}>مشورة المجلس</button>
      </div>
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
