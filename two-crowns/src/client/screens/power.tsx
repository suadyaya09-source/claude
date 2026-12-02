import { DelegateToggle, WarReports } from '../ui/mysteries';
import { useState } from 'react';
import { go, setState, useApp, toast } from '../store';
import { order } from '../net';
import { Act, Meter, Seg, Sheet, Section, Stat, useView } from '../ui/common';
import { MapView, MODE_AR, type MapMode } from '../ui/MapView';
import { Emblem } from '../ui/art';
import { num, gold, pct, BUILDING_AR, KIND_SETTLEMENT, TERRAIN_AR, UNIT_AR, STANCE_AR, KLASS_AR, compact } from '../format';
import type { ProvView, ArmyView } from '../../sim/view';
import { BUILDING_INFO, UNITS } from '../../sim/constants';

export function MapScreen() {
  const v = useView();
  const geo = useApp((s) => s.geo)!;
  const pendingMove = useApp((s) => s.pendingMove);
  const focus = useApp((s) => s.focusProvince);
  const [mode, setMode] = useState<MapMode>('political');
  const [sel, setSel] = useState<number | null>(null);
  const minDay = Math.min(...v.provinces.flatMap((p) => p.hist.map((h) => h.day)), 0);
  const [histDay, setHistDay] = useState(v.meta.day);
  const onSelect = (id: number) => {
    if (pendingMove !== null) {
      order({ t: 'move', armyId: pendingMove, target: id });
      setState({ pendingMove: null });
      return;
    }
    setSel(id);
  };
  return (
    <div>
      <div className="map-modes" style={{ position: 'relative', marginBottom: 8 }}>
        <Seg value={mode} options={MODE_AR} onChange={setMode} />
      </div>
      {pendingMove !== null && (
        <div className="hint row between" style={{ marginBottom: 8 }}>
          <span>اختر على الخريطة وجهة {v.armies.find((a) => a.id === pendingMove)?.name}</span>
          <button className="btn small" onClick={() => setState({ pendingMove: null })}>إلغاء</button>
        </div>
      )}
      {mode === 'history' && (
        <div className="panel" style={{ marginBottom: 8, padding: 10 }}>
          <input className="range" type="range" min={minDay} max={v.meta.day} step={30} value={histDay} onChange={(e) => setHistDay(Number(e.target.value))} />
          <div className="faint center">الحدود كما كانت بعد {num(Math.round((histDay - minDay) / 30))} شهرًا من بدء السجلات</div>
        </div>
      )}
      <MapView geo={geo} v={v} mode={mode} histDay={histDay} selected={sel} onSelect={onSelect} focus={focus} />
      <ProvinceSheet id={sel} onClose={() => setSel(null)} />
    </div>
  );
}

export function ProvinceSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const v = useView();
  const p = id === null ? undefined : v.provinces.find((x) => x.id === id);
  const [tab, setTab] = useState<'info' | 'build' | 'army'>('info');
  if (!p) return <Sheet open={id !== null && false} onClose={onClose}>{null}</Sheet>;
  const owner = p.owner >= 0 ? v.factions[p.owner] : undefined;
  const mine = p.owner === v.me.faction;
  const armiesHere = v.armies.filter((a) => a.location === p.id);
  const myArmies = v.armies.filter((a) => a.controllable);
  return (
    <Sheet open onClose={onClose} title={<span>{p.town} <span className="faint">{p.name}</span></span>}>
      <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
        {owner ? <span className="row" style={{ gap: 6 }}><Emblem emblem={owner.emblem} size={20} /> {owner.name}</span> : <span className="tag">أرض بلا سلطان</span>}
        <span className="tag">{TERRAIN_AR[p.terrain]}</span>
        <span className="tag">{KIND_SETTLEMENT[p.kind]}</span>
        {p.river && <span className="tag info">نهر</span>}
        {p.coastal && <span className="tag info">ساحل</span>}
        {p.walls > 0 && <span className="tag">أسوار {num(p.walls)}</span>}
        {p.controller !== p.owner && p.controller >= 0 && <span className="tag grave">محتلة من {v.factions[p.controller]?.short}</span>}
        {p.siege && <span className="tag grave">محاصرة ({num(p.siege.progress)}٪)</span>}
        {p.rebels && <span className="tag grave">ثورة ({num(p.rebels.strength)})</span>}
        {p.famine && <span className="tag grave">مجاعة</span>}
        {p.disease && <span className="tag bad">وباء</span>}
        {p.claimedByMe && <span className="tag gold">لنا فيها حق</span>}
      </div>
      {mine && <Seg value={tab} options={[['info', 'الأحوال'], ['build', 'العمران'], ['army', 'التجنيد']]} onChange={setTab} />}
      {(tab === 'info' || !mine) && (
        <div className="col" style={{ marginTop: 10 }}>
          <div className="grid3">
            <Stat k="السكان" v={compact(p.popEst)} d={mine ? '' : p.age > 30 ? `معلومات عمرها ~${num(p.age / 30)} شهر` : 'تقدير'} />
            <Stat k="الاضطراب" v={p.unrestEst === null ? '؟' : num(p.unrestEst)} tone={(p.unrestEst ?? 0) > 60 ? 'bad' : ''} />
            <Stat k="الازدهار" v={p.prosperity === null ? '؟' : num(p.prosperity)} />
            <Stat k="مخزون الغذاء" v={p.foodMonths === null ? '؟' : `${num(p.foodMonths)} شهر`} />
            <Stat k="التجارة" v={p.trade === null ? '؟' : num(p.trade)} />
            <Stat k="الخراب" v={`${num(p.devastation)}٪`} />
          </div>
          {mine && p.pop && (
            <div className="kv">
              {Object.entries(p.pop).map(([k, n]) => (
                <span key={k} style={{ display: 'contents' }}><span>{KLASS_AR[k]}</span><span className="num">{num(n)}</span></span>
              ))}
              <span>الولاء للعرش</span><span>{num(p.loyalty!)}</span>
              <span>التعليم</span><span>{num(p.literacy!)}٪</span>
              <span>الصحة</span><span>{num(p.health!)}</span>
              <span>الجوع</span><span className={p.hunger! > 0 ? 'bad' : ''}>{num(p.hunger!)}٪</span>
              <span>النازحون</span><span>{num(p.refugees!)}</span>
              <span>الغلّة السنوية المتوقعة</span><span>{num(p.yieldYear!)} حصة</span>
              <span>المطر</span><span className={p.rain < -0.8 ? 'bad' : p.rain > 1 ? 'good' : ''}>{p.rain < -0.8 ? 'جفاف' : p.rain < 0 ? 'أقل من المعتاد' : p.rain > 1.3 ? 'غزير — خطر فيضان' : 'معتدل'}</span>
            </div>
          )}
          {armiesHere.length > 0 && (
            <div className="list">
              {armiesHere.map((a) => (
                <div key={a.id} className="item"><span className="grow">{a.mine ? a.name : `جيش ${v.factions[a.faction]?.short}`}</span><span className="num">{a.sizeEst ? '~' : ''}{num(a.size)}</span></div>
              ))}
            </div>
          )}
          <div className="row wrap">
            {myArmies.length > 0 && (
              <select className="select" style={{ maxWidth: 260 }} defaultValue="" onChange={(e) => { if (e.target.value) { order({ t: 'move', armyId: Number(e.target.value), target: p.id }); toast('أُضيف أمر التحرك', 'good'); e.target.value = ''; } }}>
                <option value="">أرسل جيشًا إلى هنا…</option>
                {myArmies.filter((a) => a.location !== p.id).map((a) => <option key={a.id} value={a.id}>{a.name} ({num(a.size)})</option>)}
              </select>
            )}
            {owner && !mine && !owner.atWar && owner.id !== v.partner.faction && <Act action={{ t: 'envoy', target: owner.id }}>سفارة</Act>}
            {owner && !mine && !owner.atWar && <Act action={{ t: 'declareWar', target: owner.id, goal: 'conquest', provinces: [p.id] }} className="btn small danger" confirm={`إعلان الحرب على ${owner.name} طمعًا في ${p.town}؟ ستُنقض المعاهدات القائمة وسيرى العالم ذلك.`}>إعلان الحرب للاستيلاء عليها</Act>}
            {owner && !mine && !owner.atWar && p.claimedByMe && <Act action={{ t: 'demand', target: owner.id, province: p.id }}>المطالبة بها</Act>}
          </div>
        </div>
      )}
      {mine && tab === 'build' && <BuildPanel p={p} />}
      {mine && tab === 'army' && <RecruitPanel p={p} />}
    </Sheet>
  );
}

export function BuildPanel({ p }: { p: ProvView }) {
  const v = useView();
  return (
    <div className="list" style={{ marginTop: 10 }}>
      {p.construction && <div className="hint">جارٍ بناء {BUILDING_AR[p.construction.building]} — يكتمل بعد نحو {num(p.construction.daysLeft / 30)} أشهر</div>}
      {Object.entries(BUILDING_INFO).map(([b, info]) => {
        const lvl = p.buildings?.[b as keyof typeof p.buildings] ?? 0;
        const allowed = !info.needs || info.needs({ coastal: p.coastal, river: p.river, terrain: p.terrain as any });
        const cost = Math.round(info.cost * v.realm.priceLevel * (1 + lvl * 0.5));
        return (
          <div key={b} className="item" style={{ alignItems: 'center' }}>
            <div className="grow">
              <b>{info.ar}</b> <span className="faint">المستوى {num(lvl)} / {num(info.max)}</span>
              <div className="faint">{info.desc} · صيانة {num(info.upkeep)} شهريًا</div>
            </div>
            <Act action={{ t: 'build', province: p.id, building: b as any }} disabled={!allowed || lvl >= info.max || !!p.construction || v.realm.treasury < cost}>
              {gold(cost)}
            </Act>
          </div>
        );
      })}
    </div>
  );
}

export function RecruitPanel({ p }: { p: ProvView }) {
  const v = useView();
  const [unit, setUnit] = useState<keyof typeof UNITS>('infantry');
  const [count, setCount] = useState(500);
  const info = UNITS[unit];
  const cost = Math.round(info.raise * count * v.realm.priceLevel * (1 - 0.1 * (p.buildings?.barracks ?? 0)));
  const wage = Math.round(info.wage * count * v.realm.priceLevel);
  return (
    <div className="col" style={{ marginTop: 10 }}>
      <div className="grid3">
        {(Object.keys(UNITS) as (keyof typeof UNITS)[]).map((u) => (
          <button key={u} className={`btn small ${unit === u ? 'primary' : ''}`} onClick={() => setUnit(u)}>{UNIT_AR[u]}</button>
        ))}
      </div>
      <label className="field">العدد: {num(count)}<input className="range" type="range" min={50} max={Math.max(100, Math.min(10000, Math.round(v.realm.manpower)))} step={50} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
      <div className="kv">
        <span>كلفة التجنيد</span><span className={cost > v.realm.treasury ? 'bad' : ''}>{gold(cost)}</span>
        <span>الرواتب الشهرية (معبأ)</span><span>{gold(wage)}</span>
        <span>الغذاء الشهري</span><span>{num(info.food * count)} حصة</span>
        <span>الاحتياط البشري</span><span>{num(v.realm.manpower)}</span>
        <span>الفلاحون في الإقليم</span><span>{num(p.pop?.farmers ?? 0)}</span>
      </div>
      <div className="faint">المجنّدون يُسحبون من الفلاحين: حقول أقل وإنتاج أقل ما داموا تحت السلاح.</div>
      <Act action={{ t: 'recruit', province: p.id, unit, count }} className="btn primary">تجنيد</Act>
    </div>
  );
}

export function Military() {
  const v = useView();
  const mine = v.armies.filter((a) => a.mine || a.controllable);
  const myWars = v.wars.filter((w: any) => w.mySide);
  const [sel, setSel] = useState<ArmyView | null>(null);
  const cap = v.provinces.find((p) => p.id === v.realm.capital);
  return (
    <div>
      <div className="screen-title"><h1 className="h1">ديوان الجند</h1></div>
      <div className="grid3" style={{ marginBottom: 12 }}>
        <Stat k="مجموع الجند" v={num(v.realm.armyTotal)} />
        <Stat k="الاحتياط البشري" v={num(v.realm.manpower)} />
        <Stat k="السفن" v={num(v.realm.fleet.ships)} />
        <Stat k="رواتب الجند" v={gold(v.realm.ledger.expense.armyPay ?? 0)} />
        <Stat k="متأخرات" v={gold(v.realm.arrears.army)} tone={v.realm.arrears.army > 0 ? 'bad' : ''} />
        <Stat k="إنهاك الحرب" v={num(v.realm.warExhaustion)} />
      </div>
      {v.realm.arrears.army > 1 && <div className="row" style={{ marginBottom: 12 }}><Act action={{ t: 'payArrears', amount: Math.round(v.realm.arrears.army) }} className="btn primary small">دفع المتأخرات</Act></div>}
      {(v.warReports ?? []).length > 0 && <WarReports items={v.warReports as any} />}
      {myWars.map((w: any) => {
        const myScore = w.mySide === 'attackers' ? w.score : -w.score;
        const enemies: number[] = w.mySide === 'attackers' ? w.defenders : w.attackers;
        return (
          <Section key={w.id} title={w.name} extra={<span className={`tag ${myScore > 15 ? 'good' : myScore < -15 ? 'bad' : ''}`}>الموقف {myScore > 0 ? '+' : ''}{num(myScore)}</span>}>
            <Meter value={myScore + 100} max={200} tone="auto" />
            <div className="faint" style={{ marginTop: 6 }}>بدأت {w.start} · الخصوم: {enemies.map((e) => v.factions[e]?.short).join('، ')} · الحلفاء: {(w.mySide === 'attackers' ? w.attackers : w.defenders).map((e: number) => v.factions[e]?.short).join('، ')}</div>
            {w.goal?.provinces?.length > 0 && <div className="faint">الهدف: {w.goal.provinces.map((id: number) => v.provinces.find((p) => p.id === id)?.town).join('، ')}</div>}
            <div className="list" style={{ marginTop: 6 }}>
              {w.battles.slice(-4).reverse().map((b: any, i: number) => (
                <div key={i} className="small">{b.winner === v.me.faction ? '✦ نصر' : enemies.includes(b.winner) ? '✕ هزيمة' : '•'} عند {v.provinces.find((p) => p.id === b.prov)?.town} — {num(b.killed)} قتيل</div>
              ))}
            </div>
            <div className="row wrap" style={{ marginTop: 8 }}>
              <PeaceButton war={w} enemy={enemies[0]} myScore={myScore} />
            </div>
          </Section>
        );
      })}
      <Section title="الجيوش" extra={cap && <button className="btn small" onClick={() => setSel({ id: -1 } as any)}>تجنيد</button>}>
        <div className="list">
          {mine.map((a) => (
            <div key={a.id} className="item click" onClick={() => setSel(a)} role="button">
              <div className="grow">
                <div className="row between"><b>{a.name}</b><span className="num">{num(a.size)}</span></div>
                <div className="faint">
                  في {v.provinces.find((p) => p.id === a.location)?.town} · {STANCE_AR[a.stance!]} · {a.mobilized ? 'معبأ' : 'حامية'}{a.path?.length ? ` · يتحرك (${num(a.path.length)} مراحل)` : ''}{a.joint ? ' · قيادة مشتركة' : ''}{!a.mine ? ' · جيش التاج الآخر' : ''}
                </div>
                <div className="row" style={{ gap: 8, marginTop: 4 }}>
                  <span className="faint">المعنويات</span><div className="grow"><Meter value={a.morale! * 100} tone="auto" /></div>
                  <span className="faint">التدريب</span><div className="grow"><Meter value={a.training! * 100} /></div>
                </div>
                {(a.arrears ?? 0) > 0.5 && <div className="bad small">رواتب متأخرة {num(a.arrears!)} شهر</div>}
              </div>
            </div>
          ))}
          {!mine.length && <div className="empty">لا جيوش لنا. المملكة بلا سيف.</div>}
        </div>
      </Section>
      <Section title="الأسطول">
        <div className="row between"><span>{num(v.realm.fleet.ships)} سفينة · تحمل نحو {num(v.realm.fleet.ships * 120)} رجل</span><Act action={{ t: 'buildShips', count: 3 }}>بناء ٣ سفن ({gold(70 * 3 * v.realm.priceLevel)})</Act></div>
      </Section>
      {v.realm.prisoners.length > 0 && (
        <Section title="الأسرى">
          {v.realm.prisoners.map((p: any) => <div key={p.faction} className="small">{num(p.n)} أسير من {v.factions[p.faction]?.short} — يُتبادلون عند الصلح</div>)}
        </Section>
      )}
      <ArmySheet army={sel} onClose={() => setSel(null)} />
    </div>
  );
}

function PeaceButton({ war, enemy, myScore }: { war: any; enemy: number; myScore: number }) {
  const v = useView();
  const occupied = v.provinces.filter((p) => p.owner === enemy && p.controller === v.me.faction).map((p) => p.id);
  const lost = v.provinces.filter((p) => p.owner === v.me.faction && p.controller === enemy).map((p) => p.id);
  return (
    <>
      <Act action={{ t: 'propose', to: enemy, ptype: 'peace', warId: war.id, terms: { cede: [], reparations: 0, tribute: 0, tributeMonths: 0, white: true, tributary: false }, concedes: 'from' }}>عرض صلح أبيض</Act>
      {myScore > 10 && occupied.length > 0 && (
        <Act action={{ t: 'propose', to: enemy, ptype: 'peace', warId: war.id, terms: { cede: occupied.slice(0, 2), reparations: 0, tribute: 0, tributeMonths: 0, white: false, tributary: false }, concedes: 'to' }}>المطالبة بما احتللناه</Act>
      )}
      {myScore < -20 && lost.length > 0 && (
        <Act action={{ t: 'propose', to: enemy, ptype: 'peace', warId: war.id, terms: { cede: lost.slice(0, 1), reparations: 0, tribute: 0, tributeMonths: 0, white: false, tributary: false }, concedes: 'from' }} className="btn small danger" confirm="التنازل عن الإقليم المحتل مقابل الصلح؟">التنازل عن المحتل مقابل الصلح</Act>
      )}
      {myScore < -10 && (
        <Act action={{ t: 'propose', to: enemy, ptype: 'peace', warId: war.id, terms: { cede: [], reparations: Math.round(v.realm.treasury * 0.3), tribute: 0, tributeMonths: 0, white: false, tributary: false }, concedes: 'from' }}>دفع تعويض مقابل الصلح</Act>
      )}
    </>
  );
}

function ArmySheet({ army, onClose }: { army: ArmyView | null; onClose: () => void }) {
  const v = useView();
  const [split, setSplit] = useState(0.5);
  if (!army) return null;
  if (army.id === -1) {
    const cap = v.provinces.find((p) => p.id === v.realm.capital)!;
    return (
      <Sheet open onClose={onClose} title={`تجنيد في ${cap.town}`}>
        <RecruitPanel p={cap} />
      </Sheet>
    );
  }
  const a = v.armies.find((x) => x.id === army.id) ?? army;
  const commanders = v.court.filter((c) => c.alive && !c.imprisoned && !c.office && (c.role === 'commander' || c.role === 'family' || c.role === 'noble' || c.role === 'ruler' || c.role === 'courtier'));
  const sameLoc = v.armies.filter((x) => x.mine && x.id !== a.id && x.location === a.location);
  const partnerJoint = v.bilateral.treaties.includes('jointCommand');
  return (
    <Sheet open onClose={onClose} title={a.name}>
      {a.mine && <DelegateToggle armyId={a.id} />}
      <div className="grid3">
        <Stat k="الرجال" v={num(a.size)} d={a.wounded ? `جرحى ${num(a.wounded)}` : undefined} />
        <Stat k="المؤن" v={`${num((a.supply ?? 0) * 30)} يومًا`} tone={(a.supply ?? 0) < 0.3 ? 'bad' : ''} />
        <Stat k="الرواتب" v={gold(a.wage ?? 0)} />
      </div>
      <div className="kv" style={{ marginTop: 8 }}>
        {Object.entries(a.units ?? {}).filter(([, n]) => n > 0).map(([u, n]) => <span key={u} style={{ display: 'contents' }}><span>{UNIT_AR[u]}</span><span className="num">{num(n)}</span></span>)}
        <span>التدريب</span><span>{pct(a.training ?? 0)}</span>
        <span>الخبرة</span><span>{pct(a.experience ?? 0)}</span>
        <span>المعنويات</span><span>{pct(a.morale ?? 0)}</span>
        <span>العتاد</span><span>{pct(a.equipment ?? 0)}</span>
        <span>الإرهاق</span><span>{pct(a.fatigue ?? 0)}</span>
        <span>الولاء</span><span>{pct(a.loyalty ?? 0)}</span>
        <span>الجاهزية</span><span>{pct(a.readiness ?? 0)}</span>
        <span>القائد</span><span>{a.commanderName ?? 'بلا قائد'}</span>
      </div>
      <hr className="sep" />
      <div className="col">
        <button className="btn" onClick={() => { setState({ pendingMove: a.id }); go('map'); onClose(); }}>تحريك: اختر الوجهة على الخريطة</button>
        <Seg value={(a.stance ?? 'defend') as any} options={[['defend', 'دفاع'], ['siege', 'حصار'], ['assault', 'اقتحام'], ['hold', 'ثبات']]} onChange={(s) => order({ t: 'stance', armyId: a.id, stance: s })} />
        {a.mine && (
          <div className="row wrap">
            <Act action={{ t: 'mobilize', armyId: a.id, on: !a.mobilized }}>{a.mobilized ? 'إعادة إلى الحاميات' : 'تعبئة كاملة'}</Act>
            <Act action={{ t: 'drill', armyId: a.id }}>تدريب مكثف ({gold(a.size * 0.25 * v.realm.priceLevel)})</Act>
            {partnerJoint && <Act action={{ t: 'jointArmy', armyId: a.id, on: !a.joint }}>{a.joint ? 'إخراجه من القيادة المشتركة' : 'وضعه تحت القيادة المشتركة'}</Act>}
          </div>
        )}
        {a.mine && (
          <select className="select" defaultValue="" onChange={(e) => { if (e.target.value) order({ t: 'setCommander', armyId: a.id, char: Number(e.target.value) }); }}>
            <option value="">تعيين قائد…</option>
            {commanders.map((c) => <option key={c.id} value={c.id}>{c.name} — فروسية {num(c.stats.mar)}{c.role === 'ruler' ? ' (العاهل بنفسه)' : ''}</option>)}
          </select>
        )}
        {a.mine && (
          <div className="row">
            <input className="range grow" type="range" min={0.1} max={0.9} step={0.1} value={split} onChange={(e) => setSplit(Number(e.target.value))} />
            <Act action={{ t: 'splitArmy', armyId: a.id, share: split }}>فصل {pct(split)}</Act>
          </div>
        )}
        {sameLoc.map((b) => <Act key={b.id} action={{ t: 'mergeArmies', a: a.id, b: b.id }}>دمج مع {b.name}</Act>)}
        {a.mine && (
          <div className="row wrap">
            {Object.entries(a.units ?? {}).filter(([, n]) => n > 0).map(([u, n]) => (
              <Act key={u} action={{ t: 'disband', armyId: a.id, unit: u as any, count: Math.ceil(n * 0.25) }} className="btn small ghost">تسريح ربع {UNIT_AR[u]}</Act>
            ))}
          </div>
        )}
        {a.mine && v.partner && !v.partner.defeated && <Act action={{ t: 'transfer', to: v.partner.seat, armyId: a.id }} confirm={`إهداء ${a.name} إلى ${v.partner.title}؟ سيصبح تحت إمرته بالكامل.`} className="btn small ghost">إهداء الجيش إلى التاج الآخر</Act>}
      </div>
    </Sheet>
  );
}
