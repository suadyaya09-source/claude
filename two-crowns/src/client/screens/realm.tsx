import { useState } from 'react';
import { order } from '../net';
import { toast, setState, go } from '../store';
import { Act, Meter, Section, Seg, Stat, Switch, useView } from '../ui/common';
import { num, num1, gold, pct, sign, INCOME_AR, EXPENSE_AR, GROUP_AR, KLASS_AR, BUILDING_AR, TERRAIN_AR, compact } from '../format';
import { ProvinceSheet } from './power';
import { POLICY_AR, SPENDING_AR, TAX_AR } from '../../sim/constants';

type SpendKey = 'court' | 'welfare' | 'education' | 'maintenance' | 'officialPay' | 'militaryPay' | 'intel';

function Ledger({ ledger, title }: { ledger: { income: Record<string, number>; expense: Record<string, number> }; title: string }) {
  const inc = Object.entries(ledger.income).filter(([, x]) => x > 0.5).sort((a, b) => b[1] - a[1]);
  const exp = Object.entries(ledger.expense).filter(([, x]) => x > 0.5).sort((a, b) => b[1] - a[1]);
  const ti = inc.reduce((a, [, x]) => a + x, 0);
  const te = exp.reduce((a, [, x]) => a + x, 0);
  return (
    <Section title={title} extra={<span className={`tag ${ti - te >= 0 ? 'good' : 'bad'}`}>{sign(Math.round(ti - te))}</span>}>
      <div className="grid2-lg">
        <div>
          <div className="h3 good">الإيرادات {gold(ti)}</div>
          {inc.map(([k, x]) => (
            <div key={k} className="col" style={{ gap: 2, marginBottom: 6 }}>
              <div className="row between small"><span>{INCOME_AR[k] ?? k}</span><span className="num">{num(x)}</span></div>
              <Meter value={x} max={Math.max(1, ti)} tone="good" />
            </div>
          ))}
        </div>
        <div>
          <div className="h3 bad">النفقات {gold(te)}</div>
          {exp.map(([k, x]) => (
            <div key={k} className="col" style={{ gap: 2, marginBottom: 6 }}>
              <div className="row between small"><span>{EXPENSE_AR[k] ?? k}</span><span className="num">{num(x)}</span></div>
              <Meter value={x} max={Math.max(1, te)} tone="bad" />
            </div>
          ))}
        </div>
      </div>
      <div className="faint">كل دينار في هذا الدفتر له مصدر مشروع: ضرائب أو تجارة أو قروض أو غنائم أو تحويلات. لا مال يظهر من العدم.</div>
    </Section>
  );
}

function Spark({ values, color = '#c9a24a' }: { values: number[]; color?: string }) {
  if (values.length < 2) return <span className="faint">لا سجل بعد</span>;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const w = 220;
  const h = 46;
  const pts = values.map((x, i) => `${(i / (values.length - 1)) * w},${h - ((x - min) / Math.max(1, max - min)) * h}`).join(' ');
  return (
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ height: 46 }} aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Treasury() {
  const v = useView();
  const r = v.realm;
  const [tab, setTab] = useState<'budget' | 'taxes' | 'debt' | 'food' | 'policy'>('budget');
  const [taxes, setTaxes] = useState({ ...r.taxes });
  const [spend, setSpend] = useState<Record<SpendKey, number>>({ ...r.spending });
  const [loan, setLoan] = useState({ amount: 3000, months: 24 });
  const [food, setFood] = useState(1000);
  const [debase, setDebase] = useState(1000);
  const hist = r.history as any[];
  return (
    <div>
      <div className="screen-title"><h1 className="h1">بيت المال</h1></div>
      <div className="grid3" style={{ marginBottom: 12 }}>
        <Stat k="الخزينة" v={num(r.treasury)} />
        <Stat k="الدين" v={num(r.debt)} tone={r.debt > r.treasury * 3 ? 'bad' : ''} />
        <Stat k="الناتج الشهري" v={num(r.gdp)} d={<span className={r.gdpGrowth >= 0 ? 'good' : 'bad'}>{r.gdpGrowth >= 0 ? '+' : ''}{pct(r.gdpGrowth)}</span>} />
        <Stat k="التضخم السنوي" v={pct(r.inflation * 12)} tone={r.inflation * 12 > 0.06 ? 'bad' : ''} d={`مستوى الأسعار ×${num1(r.priceLevel)}`} />
        <Stat k="ثقة التجار" v={num(r.merchantConfidence)} />
        <Stat k="الفساد" v={pct(r.corruption)} tone={r.corruption > 0.2 ? 'bad' : ''} />
      </div>
      <Seg value={tab} options={[['budget', 'الميزانية'], ['taxes', 'الضرائب والإنفاق'], ['debt', 'الديون والعملة'], ['food', 'الغذاء'], ['policy', 'السياسات']]} onChange={setTab} />
      <div style={{ height: 12 }} />
      {tab === 'budget' && (
        <>
          <Ledger ledger={r.ledger} title="دفتر الشهر الماضي" />
          {Object.keys(r.ledgerYear.income).length > 0 && <Ledger ledger={r.ledgerYear} title="منذ مطلع العام" />}
          {hist.length > 1 && (
            <Section title="السنوات الماضية">
              <div className="grid2-lg">
                <div><div className="faint">الخزينة</div><Spark values={hist.map((h) => h.treasury)} /></div>
                <div><div className="faint">الدين</div><Spark values={hist.map((h) => h.debt)} color="#c9644f" /></div>
                <div><div className="faint">الإيرادات السنوية</div><Spark values={hist.map((h) => h.revenue)} color="#7fae6b" /></div>
                <div><div className="faint">السكان</div><Spark values={hist.map((h) => h.pop)} color="#7ea3c4" /></div>
              </div>
            </Section>
          )}
        </>
      )}
      {tab === 'taxes' && (
        <>
          <Section title="الضرائب">
            {(['land', 'trade', 'poll', 'nobles'] as const).map((k) => {
              const max = k === 'poll' ? 0.06 : k === 'nobles' ? 0.15 : r.maxTax;
              return (
                <label key={k} className="field" style={{ marginBottom: 8 }}>
                  <span className="row between"><span>{TAX_AR[k]}</span><b>{pct(taxes[k])}</b></span>
                  <input className="range" type="range" min={0} max={max} step={0.005} value={taxes[k]} onChange={(e) => setTaxes({ ...taxes, [k]: Number(e.target.value) })} />
                </label>
              );
            })}
            <div className="faint">الضرائب الأعلى تملأ الخزينة اليوم، وتُبطئ الاقتصاد وتُغضب من يدفعها غدًا. سقف نظام الحكم {pct(r.maxTax)}.</div>
            <button className="btn primary" style={{ marginTop: 8 }} onClick={() => {
              let n = 0;
              for (const k of ['land', 'trade', 'poll', 'nobles'] as const) if (Math.abs(taxes[k] - r.taxes[k]) > 0.001) { order({ t: 'setTax', kind: k, rate: taxes[k] }); n++; }
              toast(n ? 'أُضيفت أوامر الضرائب' : 'لا تغيير', n ? 'good' : 'info');
            }}>اعتماد الضرائب</button>
          </Section>
          <Section title="الإنفاق">
            {(Object.keys(spend) as SpendKey[]).map((k) => (
              <label key={k} className="field" style={{ marginBottom: 8 }}>
                <span className="row between"><span>{SPENDING_AR[k]}</span><b>{pct(spend[k])}</b></span>
                <input className="range" type="range" min={k === 'militaryPay' || k === 'officialPay' ? 0.5 : 0} max={k === 'militaryPay' || k === 'officialPay' ? 1.5 : 2} step={0.05} value={spend[k]} onChange={(e) => setSpend({ ...spend, [k]: Number(e.target.value) })} />
              </label>
            ))}
            <div className="faint">خفض رواتب الجند أو الكتّاب يوفر المال ويغذّي الفساد والتذمر؛ تقليص الصيانة يترك المنشآت تتداعى.</div>
            <button className="btn primary" style={{ marginTop: 8 }} onClick={() => {
              let n = 0;
              for (const k of Object.keys(spend) as SpendKey[]) if (Math.abs(spend[k] - r.spending[k]) > 0.001) { order({ t: 'setSpending', kind: k, level: spend[k] }); n++; }
              toast(n ? 'أُضيفت أوامر الإنفاق' : 'لا تغيير', n ? 'good' : 'info');
            }}>اعتماد الإنفاق</button>
          </Section>
        </>
      )}
      {tab === 'debt' && (
        <>
          <Section title="الديون القائمة">
            <div className="list">
              {r.loans.map((l: any) => (
                <div key={l.id} className="item" style={{ alignItems: 'center' }}>
                  <div className="grow">
                    <b>{l.lender.name}</b> — {gold(l.principal)} بفائدة {pct(l.rate)}
                    <div className="faint">قسط الفائدة {gold(l.monthly)} شهريًا · الاستحقاق {l.due}{l.missed >= 1 ? ' · أقساط متأخرة!' : ''}</div>
                  </div>
                  <Act action={{ t: 'repay', loanId: l.id, amount: Math.min(l.principal, r.treasury) }} disabled={r.treasury < 1}>سداد</Act>
                </div>
              ))}
              {!r.loans.length && <div className="faint">لا ديون. حرية قد لا تدوم.</div>}
            </div>
          </Section>
          <Section title="الاقتراض من بيوت المال">
            <div className="kv"><span>الجدارة الائتمانية</span><span>{pct(r.creditworthiness)}</span><span>الفائدة المتوقعة</span><span>{pct(r.loanRate)}</span><span>سيولة التجار</span><span>{gold(r.merchantCapital)}</span></div>
            <label className="field">المبلغ: {gold(loan.amount)}<input className="range" type="range" min={500} max={Math.max(1000, Math.round(r.merchantCapital * 0.8))} step={250} value={loan.amount} onChange={(e) => setLoan({ ...loan, amount: Number(e.target.value) })} /></label>
            <label className="field">المدة: {num(loan.months)} شهرًا<input className="range" type="range" min={6} max={60} step={6} value={loan.months} onChange={(e) => setLoan({ ...loan, months: Number(e.target.value) })} /></label>
            <Act action={{ t: 'loan', lender: 'merchants', amount: loan.amount, months: loan.months }} className="btn primary">اقتراض</Act>
          </Section>
          <Section title="سك الدنانير بعيار أقل">
            <div className="hint">يضيف مالًا للخزينة من إعادة سك العملة — ويرفع الأسعار ويهز ثقة التجار. عيار الدينار الآن {pct(r.coinPurity)}.</div>
            <label className="field">المبلغ: {gold(debase)}<input className="range" type="range" min={200} max={Math.max(400, r.gdp * 2)} step={100} value={debase} onChange={(e) => setDebase(Number(e.target.value))} /></label>
            <Act action={{ t: 'debase', amount: debase }} className="btn danger" confirm="خفض عيار الدينار؟ سيرتفع التضخم وتهتز الثقة.">سك</Act>
          </Section>
        </>
      )}
      {tab === 'food' && (
        <>
          <div className="grid3" style={{ marginBottom: 12 }}>
            <Stat k="المخزون كله" v={num(r.foodStock)} d={`يكفي ${num(r.foodMonths)} شهر`} />
            <Stat k="أهراء الدولة" v={num(r.granary)} />
            <Stat k="سعر الحبوب" v={`×${num1(r.foodIndex)}`} tone={r.foodIndex > 1.5 ? 'bad' : ''} d={`${num(r.foodPrice * 100)} د/١٠٠ حصة`} />
          </div>
          <Section title="أوامر الغذاء">
            <label className="field">المبلغ: {gold(food)}<input className="range" type="range" min={100} max={Math.max(200, Math.round(r.treasury))} step={100} value={food} onChange={(e) => setFood(Number(e.target.value))} /></label>
            <div className="row wrap">
              <Act action={{ t: 'buyGrain', amount: food }}>شراء من الأسواق المحلية للأهراء</Act>
              <Act action={{ t: 'importFood', amount: food }}>استيراد من الخارج</Act>
              <Act action={{ t: 'releaseGrain', amount: Math.round(r.granary * 0.5) }} disabled={r.granary < 1}>توزيع نصف الأهراء</Act>
            </div>
          </Section>
        </>
      )}
      {tab === 'policy' && (
        <Section title="السياسات">
          {(['granaryRelief', 'priceControls', 'merchantCharter', 'landReform', 'religiousPatronage', 'openBorders', 'rationing'] as const).map((k) => (
            <Switch key={k} label={POLICY_AR[k].ar} desc={POLICY_AR[k].desc} checked={!!r.policies[k]} onChange={(val) => { order({ t: 'setPolicy', key: k, value: val }); toast('أُضيف الأمر', 'good'); }} />
          ))}
          <div className="field" style={{ marginTop: 6 }}>
            <span>نظام التجنيد</span>
            <Seg value={r.policies.conscription} options={[['volunteer', 'تطوع'], ['levy', 'حشد'], ['heavy', 'تجنيد ثقيل']]} onChange={(val) => order({ t: 'setPolicy', key: 'conscription', value: val })} />
          </div>
        </Section>
      )}
    </div>
  );
}

export function Society() {
  const v = useView();
  const r = v.realm;
  const [sel, setSel] = useState<number | null>(null);
  const own = v.provinces.filter((p) => p.owner === v.me.faction);
  const totals: Record<string, number> = {};
  for (const p of own) for (const [k, n] of Object.entries(p.pop ?? {})) totals[k] = (totals[k] ?? 0) + n;
  const pop = Object.values(totals).reduce((a, b) => a + b, 0);
  return (
    <div>
      <div className="screen-title"><h1 className="h1">الرعية والمجتمع</h1></div>
      <div className="grid3" style={{ marginBottom: 12 }}>
        <Stat k="السكان" v={compact(pop)} />
        <Stat k="الفقر" v={pct(r.poverty)} tone={r.poverty > 0.35 ? 'bad' : ''} />
        <Stat k="البطالة" v={pct(r.unemployment)} tone={r.unemployment > 0.15 ? 'bad' : ''} />
        <Stat k="التفاوت" v={pct(r.inequality)} />
        <Stat k="الاستقرار" v={num(r.stability)} />
        <Stat k="الشرعية" v={num(r.legitimacy)} />
      </div>
      <Section title="الطبقات وولاؤها">
        <div className="hint" style={{ marginBottom: 8 }}>لكل فئة مصالحها؛ ما يرضي التجار قد يغضب الفلاحين. الخط الأبيض: إلى أين يتجه الولاء إن بقيت السياسات على حالها.</div>
        {Object.entries(r.groups).map(([g, s]: any) => (
          <div key={g} className="col" style={{ gap: 2, marginBottom: 10 }}>
            <div className="row between small"><b>{GROUP_AR[g]}</b><span>الولاء {num(s.loyalty)} · النفوذ {num(s.influence)}</span></div>
            <Meter value={s.loyalty} tone="auto" target={r.groupTargets[g]} />
          </div>
        ))}
      </Section>
      <Section title="تركيبة السكان">
        <div className="kv">
          {Object.entries(totals).map(([k, n]) => <span key={k} style={{ display: 'contents' }}><span>{KLASS_AR[k]}</span><span className="num">{num(n)} ({pct(n / Math.max(1, pop))})</span></span>)}
        </div>
      </Section>
      <Section title="الأقاليم">
        <div className="scroll-x">
          <table className="table">
            <thead><tr><th>الإقليم</th><th>السكان</th><th>الاضطراب</th><th>الولاء</th><th>الغذاء</th><th>الصحة</th><th>الحال</th></tr></thead>
            <tbody>
              {own.sort((a, b) => (b.unrestEst ?? 0) - (a.unrestEst ?? 0)).map((p) => (
                <tr key={p.id} className="click" onClick={() => setSel(p.id)}>
                  <td>{p.town}</td>
                  <td className="num">{compact(p.popEst)}</td>
                  <td className={(p.unrestEst ?? 0) > 60 ? 'bad' : ''}>{num(p.unrestEst)}</td>
                  <td>{num(p.loyalty)}</td>
                  <td className={p.famine ? 'grave' : ''}>{num(p.foodMonths)}</td>
                  <td>{num(p.health)}</td>
                  <td>{[p.famine && 'مجاعة', p.disease && 'وباء', p.rebels && 'ثورة', p.siege && 'حصار', (p.refugees ?? 0) > 2000 && 'نازحون'].filter(Boolean).join('، ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <ProvinceSheet id={sel} onClose={() => setSel(null)} />
    </div>
  );
}

export function Cities() {
  const v = useView();
  const [sel, setSel] = useState<number | null>(null);
  const own = v.provinces.filter((p) => p.owner === v.me.faction);
  const building = own.filter((p) => p.construction);
  return (
    <div>
      <div className="screen-title"><h1 className="h1">المدن والعمران</h1></div>
      {building.length > 0 && (
        <Section title="ورش قائمة">
          {building.map((p) => <div key={p.id} className="small">{p.town}: {BUILDING_AR[p.construction!.building]} — بعد نحو {num(p.construction!.daysLeft / 30)} أشهر</div>)}
        </Section>
      )}
      <div className="grid2-lg">
        {own.sort((a, b) => b.popEst - a.popEst).map((p) => (
          <div key={p.id} className="panel click" onClick={() => setSel(p.id)} role="button" style={{ cursor: 'pointer' }}>
            <div className="row between">
              <div><b className="title" style={{ fontSize: '1.15rem' }}>{p.town}</b> <span className="faint">{p.name}</span></div>
              <span className="tag">{p.kind === 'capital' ? 'العاصمة' : TERRAIN_AR[p.terrain]}</span>
            </div>
            <div className="faint">{compact(p.popEst)} نسمة · ازدهار {num(p.prosperity)} · تجارة {num(p.trade)}</div>
            <div className="row wrap" style={{ gap: 4, marginTop: 6 }}>
              {Object.entries(p.buildings ?? {}).filter(([, l]) => l > 0).map(([b, l]) => <span key={b} className="tag gold">{BUILDING_AR[b]} {num(l)}</span>)}
              {!Object.values(p.buildings ?? {}).some((l) => l > 0) && <span className="faint">لا منشآت</span>}
            </div>
            <button className="btn small" style={{ marginTop: 8 }} onClick={(e) => { e.stopPropagation(); setState({ focusProvince: p.id }); go('map'); }}>على الخريطة</button>
          </div>
        ))}
      </div>
      <ProvinceSheet id={sel} onClose={() => setSel(null)} />
    </div>
  );
}
