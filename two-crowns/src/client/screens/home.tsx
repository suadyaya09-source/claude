// The adventure starts here: «الحكاية». The crown opens the game and at once
// sees what happened, what needs it, and what it could do now — in plain
// Arabic — with a field for any order in its own words. Kingdom and Expert
// styles add the numbers (with explanations) and the full command centre; the
// simulation is the same for every style.

import { useState, type ReactNode } from 'react';
import { go, useApp, type ScreenId } from '../store';
import { fastForward } from '../net';
import { Icon, Meter, Section, useView } from '../ui/common';
import { Portrait } from '../ui/art';
import { num, num1, gold, pct, sign, trend, compact, STATUS_AR, TREATY_AR, INCOME_AR, EXPENSE_AR, GROUP_AR, seatTitle } from '../format';
import { DecisionScene, INTENSITY } from './story';
import { CAT_ICON } from '../ui/project';

type Opener = { openDecree: (preset?: string) => void; openOrders: () => void; openDesign: () => void };

export function Home({ trends, openDecree, openOrders, openDesign }: Opener & { trends: Partial<Record<string, number>> }) {
  const v = useView();
  const style = useApp((s) => s.prefs.style);
  const help = useApp((s) => s.prefs.help);
  const chapters = useApp((s) => s.chapters);
  const b = v.briefing;
  const scenes = v.decisions;
  const latest = chapters[0];
  return (
    <div className="home">
      <BriefingCard openDecree={openDecree} />
      <OrderField openDecree={openDecree} />
      {scenes.length > 0 && (
        <section className="home-scenes" aria-label="قرارات تنتظر">
          <div className="ornament">{scenes.length === 1 ? 'مشهد ينتظر قرارك' : `${num(scenes.length)} مشاهد تنتظر قرارك`}</div>
          {scenes.slice(0, 2).map((d) => <DecisionScene key={d.id} d={d} />)}
          {scenes.length > 2 && <button className="btn block" onClick={() => go('crises')}>بقية القرارات ({num(scenes.length - 2)})</button>}
        </section>
      )}
      <SharedNow />
      <FastForwardCard />
      {style !== 'adventure' && <KingdomOverview trends={trends} explain={help.explain} />}
      {style === 'expert' && <CommandCentre trends={trends} openDecree={openDecree} openOrders={openOrders} openDesign={openDesign} />}
      {latest && (
        <Section title="من حكاية العرش" extra={<button className="btn small" onClick={() => go('story')}>الحكاية</button>}>
          <button className="chapter-teaser" onClick={() => go('story')}>
            <span className="ch-kicker">الفصل {num(latest.number)} · {latest.date}</span>
            <span className="ch-title-s">{latest.title}</span>
            <span className={`tag ${INTENSITY[latest.intensity]?.tone ?? ''}`}>{INTENSITY[latest.intensity]?.ar}</span>
          </button>
        </Section>
      )}
      {b.calm && style === 'adventure' && <div className="calm-note">الأيام هادئة. القصر المشترك والمشاريع ينتظران أفكاركم.</div>}
    </div>
  );
}

const TONE_DOT: Record<string, string> = { grave: 'grave', bad: 'bad', gold: 'gold', good: 'good', info: 'info' };

/** The chamberlain's words: plain Arabic, the most important first, each with a way to act. */
function BriefingCard({ openDecree }: { openDecree: (preset?: string) => void }) {
  const v = useView();
  const b = v.briefing;
  const suggest = useApp((s) => s.prefs.help.suggest);
  const act = (i: { go?: string; decree?: string }) => (i.decree ? openDecree(i.decree) : i.go ? go(i.go as ScreenId) : undefined);
  return (
    <section className={`briefing ${b.mood}`} aria-label="موجز اليوم">
      <div className="brief-head">
        <span className="brief-greet">{b.greeting}</span>
        <span className={`tag ${b.mood === 'war' ? 'grave' : b.mood === 'crisis' ? 'bad' : b.mood === 'tense' ? 'warn' : 'good'}`}>{b.mood === 'war' ? 'حرب' : b.mood === 'crisis' ? 'أزمة' : b.mood === 'tense' ? 'توتر' : 'هدوء'}</span>
      </div>
      <p className="brief-summary">{b.summary}</p>
      {b.since.length > 0 && (
        <details className="brief-since fold">
          <summary>منذ آخر مرة ({num(b.since.length)})</summary>
          <ul>{b.since.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </details>
      )}
      {b.items.length > 0 && (
        <div className="brief-items">
          {b.items.map((i) => (
            <button key={i.key} className={`brief-item ${TONE_DOT[i.tone]}`} onClick={() => act(i)} disabled={!i.go && !i.decree}>
              <span className="alert-dot" aria-hidden />
              <span className="grow col" style={{ gap: 0, textAlign: 'start' }}>
                <span>{i.text}</span>
                {i.why && <span className="faint">{i.why}</span>}
              </span>
              {(i.go || i.decree) && <span className="alert-cta">{i.cta ?? 'افتح'} ‹</span>}
            </button>
          ))}
        </div>
      )}
      {suggest && b.suggestions.length > 0 && (
        <div className="brief-suggest">
          <span className="faint">مما يمكن فعله الآن:</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {b.suggestions.map((s, i) => (
              <button key={i} className="btn small chip-btn" onClick={() => act(s)}>{s.label}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** One field for any order or question, in the ruler's own words (opens the decree with it). */
function OrderField({ openDecree }: { openDecree: (preset?: string) => void }) {
  const [text, setText] = useState('');
  const v = useView();
  if (v.me.defeated || v.meta.over) return null;
  const send = () => {
    const t = text.trim();
    if (!t) return openDecree();
    openDecree(t);
    setText('');
  };
  return (
    <form className="order-field" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <label htmlFor="home-order" className="sr-only">أمر ملكي</label>
      <input id="home-order" className="input" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="بماذا تأمر؟ اكتب بكلماتك… «نادوا وزير الحرب»، «أبي أبني مدينة على الساحل»" dir="rtl" />
      <button className="btn primary" type="submit" aria-label="إرسال الأمر"><Icon.quill /> <span className="hide-xs">أمر</span></button>
    </form>
  );
}

/** What the two crowns share right now: invitations, scenes, joint approvals. */
function SharedNow() {
  const v = useView();
  const acts = (v.activities ?? []) as any[];
  const waiting = acts.filter((a) => a.needsMyResponse || a.needsMyChoice);
  const joint = v.customs.filter((c) => c.awaitingMe);
  if (!waiting.length && !joint.length) return null;
  return (
    <section className="shared-now panel" aria-label="مع التاج الآخر">
      <div className="row between">
        <div className="h3" style={{ margin: 0 }}>مع {v.partner.title}</div>
        <button className="btn small" onClick={() => go('palace')}>القصر المشترك</button>
      </div>
      <div className="list" style={{ marginTop: 8 }}>
        {waiting.map((a) => (
          <button key={a.id} className="brief-item gold" onClick={() => go('palace')}>
            <span className="alert-dot" aria-hidden />
            <span className="grow" style={{ textAlign: 'start' }}>{a.glyph ?? '✦'} {a.kindAr}{a.needsMyChoice ? ': اختر دورك في المشهد' : ': دعوة تنتظر ردّك'}</span>
            <span className="alert-cta">افتح ‹</span>
          </button>
        ))}
        {joint.map((c) => (
          <button key={c.id} className="brief-item gold" onClick={() => go('projects')}>
            <span className="alert-dot" aria-hidden />
            <span className="grow" style={{ textAlign: 'start' }}>مشروع مشترك ينتظر موافقتك: «{c.name}»</span>
            <span className="alert-cta">اطّلع ‹</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Quiet months can pass together — only if both crowns agree; anything important stops them. */
export function FastForwardCard() {
  const v = useView();
  const ff = useApp((s) => s.ff);
  const blockers = useApp((s) => s.ffBlockers);
  const [months, setMonths] = useState(3);
  if (v.meta.over || v.me.defeated) return null;
  const partner = v.partner;
  if (ff && ff.by !== v.me.seat) {
    return (
      <section className="ff-card ask" aria-live="polite">
        <div className="h3" style={{ margin: 0 }}>{seatTitle(ff.by)} {ff.by === 'lina' ? 'تقترح' : 'يقترح'} تقديم الزمن {num(ff.months)} أشهر</div>
        <p className="small muted" style={{ margin: '4px 0 10px' }}>تمضي الأشهر بسلام وتنفّذ السياسات الدائمة، ويتوقف الزمن فورًا عند أي حدث مهم.</p>
        <div className="row"><button className="btn primary" onClick={() => fastForward('consent')}>موافق</button><button className="btn" onClick={() => fastForward('cancel')}>ليس الآن</button></div>
      </section>
    );
  }
  if (ff && ff.by === v.me.seat) {
    return (
      <section className="ff-card mine">
        <span className="small">طلبت تقديم الزمن {num(ff.months)} أشهر؛ بانتظار موافقة {partner.title}.</span>
        <button className="btn small ghost" onClick={() => fastForward('cancel')}>إلغاء</button>
      </section>
    );
  }
  if (blockers.length) return null;
  return (
    <section className="ff-card">
      <div className="grow">
        <div className="h3" style={{ margin: 0 }}>أيام هادئة</div>
        <div className="faint">{partner.ai ? 'يمكنك تقديم الزمن؛ يتوقف عند أول حدث مهم.' : `تقديم الزمن يحتاج موافقة ${partner.title}، ويتوقف عند أول حدث مهم.`}</div>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <select className="select" value={months} onChange={(e) => setMonths(Number(e.target.value))} aria-label="عدد الأشهر" style={{ width: 'auto' }}>
          {[2, 3, 6].map((m) => <option key={m} value={m}>{num(m)} أشهر</option>)}
        </select>
        <button className="btn" onClick={() => fastForward('request', months)}>قدّم الزمن</button>
      </div>
    </section>
  );
}

/** Kingdom style: the essential numbers, each with a plain explanation on demand. */
function KingdomOverview({ trends, explain }: { trends: Partial<Record<string, number>>; explain: boolean }) {
  const v = useView();
  const r = v.realm;
  const [open, setOpen] = useState<string | null>(null);
  const L = r.ledger;
  const top = (o: Record<string, number>, names: Record<string, string>) => Object.entries(o).filter(([, x]) => x > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, x]) => `${names[k] ?? k} ${gold(x)}`).join('، ');
  const income = Object.values(L.income as Record<string, number>).reduce((a, x) => a + x, 0);
  const expense = Object.values(L.expense as Record<string, number>).reduce((a, x) => a + x, 0);
  const groups = Object.entries(r.groups as Record<string, { loyalty: number }>).sort((a, b) => a[1].loyalty - b[1].loyalty);
  const ex: Record<string, ReactNode> = {
    treasury: <>أكبر الموارد: {top(L.income, INCOME_AR) || '—'}. أكبر النفقات: {top(L.expense, EXPENSE_AR) || '—'}. الصافي {sign(Math.round(income - expense))} شهريًا.</>,
    stability: <>أقل الفئات رضا: {groups.slice(0, 2).map(([g, x]) => `${GROUP_AR[g] ?? g} (${num(x.loyalty)})`).join('، ')}. الاستقرار يهبط مع الجوع والضرائب الثقيلة والهزائم، ويرتفع مع العدل والرخاء.</>,
    army: <>الجيش {num(r.armyTotal)} رجل، والاحتياط {num(r.manpower)}{r.arrears.army > 1 ? `، ومتأخرات الرواتب ${gold(r.arrears.army)}` : ''}. الجند بلا أجر يفرّون.</>,
    food: <>المخازن تكفي {num1(r.foodMonths)} شهر، والأسعار ×{num1(r.foodIndex)}. تحت شهرين يبدأ القلق، وتحت شهر تبدأ المجاعة.</>,
    pop: <>عدد السكان في {num(r.provincesCount)} أقاليم. ينمو مع الغذاء والصحة، ويتراجع مع الحرب والوباء والهجرة.</>,
    legit: <>الشرعية رضا الناس بحق العرش في الحكم: تأتي من النسب والعدل والنصر والمنابر، وتضيع مع الظلم والهزائم.</>,
  };
  const K = ({ id, k, val, d }: { id: string; k: string; val: ReactNode; d?: ReactNode }) => (
    <button className={`kpi ${open === id ? 'open' : ''}`} onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id}>
      <span className="k">{k}{explain && <i className="qmark" aria-hidden>؟</i>}</span>
      <span className="v num">{val}</span>
      {d}
    </button>
  );
  return (
    <section className="panel kingdom-overview" aria-label="المملكة بالأرقام">
      <div className="kpis">
        <K id="treasury" k="الخزينة" val={num(r.treasury)} d={<TrendTag d={trends.treasury} />} />
        <K id="stability" k="الاستقرار" val={num(r.stability)} d={<TrendTag d={trends.stability} />} />
        <K id="legit" k="الشرعية" val={num(r.legitimacy)} d={<TrendTag d={trends.legitimacy} />} />
        <K id="army" k="الجيش" val={num(r.armyTotal)} d={<TrendTag d={trends.army} />} />
        <K id="food" k="الغذاء" val={<>{num1(r.foodMonths)} <small>شهر</small></>} d={<TrendTag d={trends.food} digits={1} />} />
        <K id="pop" k="السكان" val={compact(r.pop)} d={<TrendTag d={trends.pop} />} />
      </div>
      {explain && open && <p className="explain">{ex[open]}</p>}
      {explain && !open && <p className="faint small" style={{ margin: '8px 0 0' }}>انقر أي رقم ليشرح الديوان معناه وأسبابه.</p>}
    </section>
  );
}

type Alert = { tone: 'grave' | 'bad' | 'gold' | 'good' | 'info'; text: string; go?: ScreenId; act?: () => void; cta?: string };

function TrendTag({ d, good = 'up', digits = 0 }: { d: number | undefined; good?: 'up' | 'down'; digits?: number }) {
  const t = trend(d, good, digits);
  if (!t) return null;
  return <span className={`trend ${t.tone}`}>{t.text}</span>;
}

export function CommandCentre({ trends, openDecree, openOrders, openDesign }: { trends: Partial<Record<string, number>>; openDecree: (preset?: string) => void; openOrders: () => void; openDesign: () => void }) {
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

