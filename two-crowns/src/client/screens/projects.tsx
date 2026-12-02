// «المشاريع والمؤسسات الملكية»: everything the crown has founded — institutions,
// buildings, laws, programmes, research, cities, joint projects — with their
// real state from the simulation, the crown's management orders, joint
// approvals, and a guided designer for new creations.

import { useEffect, useMemo, useState } from 'react';
import { useApp, toast } from '../store';
import { customPlan, order } from '../net';
import { Act, Meter, Section, Seg, Sheet, Stat, useView } from '../ui/common';
import { ProjectCard, KIND_AR, CATEGORY_AR, SCALE_AR, CAT_ICON } from '../ui/project';
import { num, gold, pctN } from '../format';

type Filter = 'all' | 'building' | 'active' | 'awaiting' | 'ended';
const ENDED = ['closed', 'failed', 'destroyed', 'sold', 'rejected'];
const STATUS_TONE: Record<string, string> = { awaiting: 'gold', building: 'info', active: 'good', suspended: 'bad', closed: '', failed: 'bad', destroyed: 'grave', sold: '', rejected: '' };

export function Projects() {
  const v = useView();
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<number | null>(null);
  const [design, setDesign] = useState(false);
  const list = v.customs;
  const counts = {
    building: list.filter((c) => c.status === 'building').length,
    active: list.filter((c) => c.status === 'active').length,
    awaiting: list.filter((c) => c.status === 'awaiting').length,
  };
  const running = list.filter((c) => c.status === 'active').reduce((a, c) => a + c.monthly * c.share * c.funding, 0);
  const shown = list
    .filter((c) => filter === 'all' ? true : filter === 'ended' ? ENDED.includes(c.status) : filter === 'active' ? c.status === 'active' || c.status === 'suspended' : c.status === filter)
    .sort((a, b) => Number(b.awaitingMe) - Number(a.awaitingMe) || Number(ENDED.includes(a.status)) - Number(ENDED.includes(b.status)) || b.foundedDay - a.foundedDay);
  const exile = v.realm.status === 'exile';
  return (
    <div>
      <div className="screen-title">
        <h1 className="h1">المشاريع والمؤسسات الملكية</h1>
        {!exile && !v.me.defeated && <button className="btn primary small" onClick={() => setDesign(true)}>＋ مشروع جديد</button>}
      </div>
      <div className="grid3 summary-strip">
        <Stat k="قيد الإنشاء" v={num(counts.building)} />
        <Stat k="قائمة وتعمل" v={num(counts.active)} />
        <Stat k="كلفة التشغيل" v={gold(running)} d="شهريًا" />
      </div>
      {counts.awaiting > 0 && <div className="hint" style={{ margin: '10px 0' }}>مشاريع مشتركة تنتظر قرارًا: {num(counts.awaiting)}</div>}
      <div style={{ margin: '12px 0' }}>
        <Seg value={filter} onChange={setFilter} options={[['all', 'الكل'], ['building', 'قيد الإنشاء'], ['active', 'العاملة'], ['awaiting', 'بانتظار الموافقة'], ['ended', 'المنتهية']]} />
      </div>
      {!list.length && (
        <div className="empty-state">
          <div className="empty-mark" aria-hidden>✦</div>
          <div className="title" style={{ fontSize: '1.3rem' }}>لم يؤسس العرش شيئًا بعد</div>
          <p className="muted">اكتب في المرسوم ما تريد بناءه أو تأسيسه — أكاديمية، جامعة، قانون، برنامج، مدينة جديدة، أو مشروعًا مشتركًا مع التاج الآخر — وسيحسب الديوان كلفته ومدته وآثاره قبل أن تعتمده.</p>
          {!exile && <button className="btn primary" onClick={() => setDesign(true)}>صمّم أول مشروع</button>}
        </div>
      )}
      <div className="project-grid">
        {shown.map((c) => <ProjectRow key={c.id} c={c} onOpen={() => setSel(c.id)} />)}
      </div>
      {list.length > 0 && !shown.length && <div className="empty">لا شيء في هذا التصنيف.</div>}
      <ProjectSheet id={sel} onClose={() => setSel(null)} />
      <Sheet open={design} onClose={() => setDesign(false)} title="تصميم مشروع ملكي">
        <Designer onDone={() => setDesign(false)} />
      </Sheet>
    </div>
  );
}

function ProjectRow({ c, onOpen }: { c: any; onOpen: () => void }) {
  const ended = ENDED.includes(c.status);
  return (
    <button className={`project-row ${ended ? 'ended' : ''} ${c.awaitingMe ? 'attention' : ''}`} onClick={onOpen}>
      <span className="pc-icon" aria-hidden>{CAT_ICON[c.category] ?? '✦'}</span>
      <span className="grow col" style={{ gap: 3, minWidth: 0, textAlign: 'start' }}>
        <span className="row between" style={{ gap: 6 }}>
          <b className="pr-name">{c.name}</b>
          <span className={`tag ${STATUS_TONE[c.status] ?? ''}`}>{c.awaitingMe ? 'بانتظار موافقتك' : c.statusAr}</span>
        </span>
        <span className="faint">{c.kindAr} {c.categoryAr} · {c.scaleAr} · {c.town}{c.joint ? ' · مشترك' : ''}</span>
        {c.status === 'building' && (
          <span className="col" style={{ gap: 2 }}>
            <Meter value={c.progress} />
            <span className="faint num">أُنجز {pctN(c.progress)} · أُنفق {gold(c.spent)} من {gold(c.costNow)}</span>
          </span>
        )}
        {(c.status === 'active' || c.status === 'suspended') && (
          <span className="col" style={{ gap: 2 }}>
            <Meter value={c.efficiency} tone="auto" />
            <span className="faint num">الكفاءة {pctN(c.efficiency)} · التشغيل {gold(c.monthly * c.share)} شهريًا{c.graduates ? ` · ${num(c.graduates)} متخرّج` : ''}</span>
          </span>
        )}
      </span>
    </button>
  );
}

export function ProjectSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const v = useView();
  const c = id === null ? undefined : v.customs.find((x) => x.id === id);
  const [name, setName] = useState('');
  if (!c) return null;
  const live = ['building', 'active', 'suspended'].includes(c.status);
  const own = v.court.filter((x) => x.alive && x.faction === v.me.faction && !x.imprisoned && x.role !== 'ruler');
  const myProvinces = v.provinces.filter((p) => p.owner === v.me.faction && p.controller === v.me.faction && p.id !== c.location);
  const ready = v.me.ready;
  const queued = v.me.orders.filter((o) => (o.action.t === 'customManage' || o.action.t === 'customApprove') && (o.action as any).id === c.id);
  return (
    <Sheet open onClose={onClose} title={c.name}>
      <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
        <span className={`tag ${STATUS_TONE[c.status] ?? ''}`}>{c.statusAr}</span>
        <span className="tag gold">{c.kindAr}</span>
        <span className="tag">{c.categoryAr}</span>
        <span className="tag">حجم {c.scaleAr}</span>
        {c.joint && <span className="tag emerald">مشترك · حصتنا {pctN(c.share * 100)}</span>}
      </div>
      {c.purpose && <p className="prose" style={{ margin: '0 0 10px' }}>{c.purpose}</p>}
      {c.awaitingMe && (
        <div className="parchment" style={{ marginBottom: 12 }}>
          <div className="title" style={{ fontSize: '1.15rem' }}>دعوة إلى مشروع مشترك</div>
          <p className="small" style={{ margin: '4px 0 10px' }}>يقترح التاج الآخر أن نشارك في «{c.name}» في {c.town}. حصتنا من الكلفة {pctN(c.share * 100)}: نحو {gold(c.cost * c.share)} على {num(c.months)} أشهر، وتشغيل {gold(c.monthly * c.share)} شهريًا بعد الاكتمال.</p>
          <div className="row wrap">
            <Act action={{ t: 'customApprove', id: c.id, accept: true }} className="btn primary small">الموافقة والمشاركة</Act>
            <Act action={{ t: 'customApprove', id: c.id, accept: false }} className="btn small">الاعتذار</Act>
          </div>
        </div>
      )}
      <div className="grid2" style={{ marginBottom: 10 }}>
        <Stat k="الموقع" v={c.town} />
        <Stat k="تأسس" v={c.founded} />
        <Stat k="الكلفة" v={gold(c.costNow)} d={`أُنفق ${gold(c.spent)}`} />
        <Stat k="التشغيل" v={gold(c.monthly * c.share)} d={`تمويل ${pctN(c.funding * 100)}`} />
        <Stat k="العاملون" v={num(c.staff)} d={`الطاقة ${num(c.capacity)}`} />
        <Stat k="المدير" v={c.director?.name ?? '—'} d={c.ministry} />
      </div>
      {c.status === 'building' && (
        <div className="col" style={{ gap: 4, marginBottom: 10 }}>
          <div className="row between small"><span>الإنجاز</span><b className="num">{pctN(c.progress)}</b></div>
          <Meter value={c.progress} />
        </div>
      )}
      {c.status !== 'building' && c.status !== 'awaiting' && (
        <div className="col" style={{ gap: 4, marginBottom: 10 }}>
          <div className="row between small"><span>الكفاءة</span><b className="num">{pctN(c.efficiency)}</b></div>
          <Meter value={c.efficiency} tone="auto" />
        </div>
      )}
      {c.damaged > 0 && <div className="small bad" style={{ marginBottom: 8 }}>أضرار الحرب: {pctN(c.damaged)}</div>}
      <div className="pc-h">الآثار</div>
      <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>{c.effects.map((e: any, i: number) => <span key={i} className="tag good">{e.label}</span>)}</div>
      {(c.graduates > 0 || c.breakthroughs > 0) && (
        <div className="kv" style={{ marginBottom: 10 }}>
          {c.graduates > 0 && <><span>المتخرّجون</span><span className="num">{num(c.graduates)}</span></>}
          {c.breakthroughs > 0 && <><span>الاكتشافات</span><span className="num">{num(c.breakthroughs)}</span></>}
        </div>
      )}
      {queued.length > 0 && <div className="hint" style={{ marginBottom: 10 }}>{queued.map((o) => <div key={o.oid}>✦ {o.preview}</div>)}</div>}
      {live && !ready && (
        <>
          <div className="pc-h">أوامر العرش</div>
          <div className="row wrap" style={{ gap: 6 }}>
            {[0.5, 1, 1.5].map((l) => <Act key={l} action={{ t: 'customManage', id: c.id, op: 'fund', level: l }} className={`btn small ${Math.abs(c.funding - l) < 0.01 ? 'on' : ''}`}>تمويل {pctN(l * 100)}</Act>)}
          </div>
          <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
            {c.status === 'suspended' ? <Act action={{ t: 'customManage', id: c.id, op: 'resume' }}>استئناف</Act> : <Act action={{ t: 'customManage', id: c.id, op: 'suspend' }}>تعليق مؤقت</Act>}
            {c.status === 'active' && c.scale !== 'grand' && <Act action={{ t: 'customManage', id: c.id, op: 'expand' }}>توسعة</Act>}
            <Act action={{ t: 'customManage', id: c.id, op: 'reform' }}>تدقيق وإصلاح الإدارة</Act>
            {!c.joint && ['economy', 'trade', 'finance', 'agriculture', 'infrastructure'].includes(c.category) && <Act action={{ t: 'customManage', id: c.id, op: 'sell' }} confirm={`بيع «${c.name}» للتجار؟`}>بيع للتجار</Act>}
            <Act action={{ t: 'customManage', id: c.id, op: 'close' }} className="btn small danger" confirm={`إغلاق «${c.name}» نهائيًا؟ ستغضب الفئات التي استفادت منه.`}>إغلاق</Act>
          </div>
          <div className="grid2" style={{ marginTop: 10 }}>
            <label className="field small">تكليف مدير
              <select className="select" defaultValue="" onChange={(e) => { if (e.target.value) { order({ t: 'customManage', id: c.id, op: 'director', char: Number(e.target.value) }); toast('أُضيف أمر التكليف', 'good'); } }}>
                <option value="">اختر…</option>
                {own.map((x) => <option key={x.id} value={x.id}>{x.name} — {x.loyaltyEst}</option>)}
              </select>
            </label>
            {myProvinces.length > 0 && (
              <label className="field small">نقل إلى (بكلفة {gold(c.cost * 0.4)})
                <select className="select" defaultValue="" onChange={(e) => { if (e.target.value) { order({ t: 'customManage', id: c.id, op: 'relocate', province: Number(e.target.value) }); toast('أُضيف أمر النقل', 'good'); } }}>
                  <option value="">اختر…</option>
                  {myProvinces.map((p) => <option key={p.id} value={p.id}>{p.town}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="row" style={{ gap: 6, marginTop: 8 }}>
            <input className="input" placeholder="اسم جديد…" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            <button className="btn small" disabled={!name.trim()} onClick={() => { order({ t: 'customManage', id: c.id, op: 'rename', name: name.trim() }); setName(''); toast('أُضيف أمر التسمية', 'good'); }}>تسمية</button>
          </div>
        </>
      )}
      {c.history.length > 0 && (
        <>
          <hr className="sep" />
          <div className="pc-h">السجل</div>
          <div className="col" style={{ gap: 0 }}>
            {c.history.slice().reverse().map((h: any, i: number) => (
              <div key={i} className="chronicle-entry"><div className="when">{h.date}</div><div className="small">{h.text}</div></div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

const KINDS = Object.keys(KIND_AR);
const CATS = Object.keys(CATEGORY_AR);
const SCALES = Object.keys(SCALE_AR);
const DEFAULT_EFFECTS: Record<string, string[]> = {
  military: ['armyTraining', 'officers'], economy: ['prosperity', 'revenue'], trade: ['trade', 'merchantConfidence'], finance: ['credit', 'inflation'],
  education: ['literacy', 'scholars'], health: ['health'], agriculture: ['harvest'], infrastructure: ['prosperity', 'trade'], intelligence: ['intel'],
  governance: ['officials', 'corruption'], justice: ['corruption', 'unrest'], diplomacy: ['diplomacy', 'prestige'], culture: ['prestige', 'legitimacy'],
  religion: ['legitimacy', 'unrest'], welfare: ['unrest', 'health'],
};

/** A guided path to the same engine the decree uses: the server checks and prices every design. */
export function Designer({ onDone }: { onDone?: () => void }) {
  const v = useView();
  const myProvinces = useMemo(() => v.provinces.filter((p) => p.owner === v.me.faction && p.controller === v.me.faction), [v]);
  const capital = v.realm.capital ?? myProvinces[0]?.id ?? 0;
  const [name, setName] = useState('');
  const [kind, setKind] = useState('institution');
  const [category, setCategory] = useState('education');
  const [scale, setScale] = useState('medium');
  const [location, setLocation] = useState(capital);
  const [phased, setPhased] = useState(false);
  const [joint, setJoint] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [rid, setRid] = useState<string | null>(null);
  const plan = useApp((s) => (rid ? s.plans[rid] : undefined));
  const partnerAlive = !v.partner.defeated;
  useEffect(() => setRid(null), [name, kind, category, scale, location, phased, joint, purpose]);
  const spec = {
    name: name.trim() || `${KIND_AR[kind]} ${CATEGORY_AR[category]} في ${v.provinces[location]?.town ?? ''}`.slice(0, 60),
    kind, category, scale, location, purpose: purpose.trim().slice(0, 300), phased,
    effects: (DEFAULT_EFFECTS[category] ?? ['prosperity']).map((target) => ({ target })),
    reactions: [], partner: joint ? v.partner.seat : null,
  };
  return (
    <div className="col">
      <div className="faint small">اختر ما تريد، ويحسب الديوان الكلفة والمدة والآثار من حال المملكة الآن. لا يُنفَّذ شيء قبل أن تعتمد البطاقة. يمكنك أيضًا كتابة أي فكرة بنص حر في المرسوم.</div>
      <label className="field">الاسم<input className="input" value={name} maxLength={60} placeholder="مثلًا: دار الحكمة" onChange={(e) => setName(e.target.value)} /></label>
      <div className="grid2">
        <label className="field">النوع<select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((k) => <option key={k} value={k}>{KIND_AR[k]}</option>)}</select></label>
        <label className="field">المجال<select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>{CATS.map((k) => <option key={k} value={k}>{CATEGORY_AR[k]}</option>)}</select></label>
        <label className="field">الحجم<select className="select" value={scale} onChange={(e) => setScale(e.target.value)}>{SCALES.map((k) => <option key={k} value={k}>{SCALE_AR[k]}</option>)}</select></label>
        <label className="field">الموقع<select className="select" value={location} onChange={(e) => setLocation(Number(e.target.value))}>{myProvinces.map((p) => <option key={p.id} value={p.id}>{p.town}</option>)}</select></label>
      </div>
      <label className="field">الغاية (اختياري)<input className="input" value={purpose} maxLength={300} placeholder="لماذا يُنشأ؟" onChange={(e) => setPurpose(e.target.value)} /></label>
      <div className="row wrap">
        <label className="check"><input type="checkbox" checked={phased} onChange={(e) => setPhased(e.target.checked)} /> على مراحل (أطول وأخف قسطًا)</label>
        {partnerAlive && <label className="check"><input type="checkbox" checked={joint} onChange={(e) => setJoint(e.target.checked)} /> مشترك مع {v.partner.title}</label>}
      </div>
      <button className="btn primary" onClick={() => setRid(customPlan(spec))} disabled={!!rid && !plan}>احسب الخطة</button>
      {rid && !plan && <div className="row muted"><div className="spinner" /> يحسب الديوان…</div>}
      {plan && <ProjectCard key={rid!} preview={plan} onDone={onDone} />}
    </div>
  );
}
