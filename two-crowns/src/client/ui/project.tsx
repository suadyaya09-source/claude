// Royal creations in the interface: the proposal card shown before the crown
// commits to anything (every number on it comes from the server's own plan),
// with smaller, phased or relocated variants recalculated by the server, and
// the seal that marks the order as given.

import { useEffect, useState } from 'react';
import { useApp, toast, type Preview } from '../store';
import { customPlan, order } from '../net';
import { num, gold, pctN, GROUP_AR } from '../format';
import { sfx } from '../audio';
import { Meter, useView } from './common';

export const KIND_AR: Record<string, string> = { institution: 'مؤسسة', building: 'منشأة', law: 'قانون', reform: 'إصلاح', program: 'برنامج', research: 'مشروع بحث', initiative: 'مبادرة', city: 'مدينة' };
export const CATEGORY_AR: Record<string, string> = {
  military: 'عسكري', economy: 'اقتصادي', trade: 'تجاري', finance: 'مالي', education: 'تعليمي', health: 'صحي', agriculture: 'زراعي',
  infrastructure: 'عمراني', intelligence: 'استخباري', governance: 'إداري', justice: 'قضائي', diplomacy: 'دبلوماسي', culture: 'ثقافي', religion: 'ديني', welfare: 'اجتماعي',
};
export const SCALE_AR: Record<string, string> = { small: 'صغير', medium: 'متوسط', large: 'كبير', grand: 'عظيم' };
export const VERDICT: Record<string, { ar: string; tone: string; v: number }> = {
  comfortable: { ar: 'في المتناول', tone: 'good', v: 85 },
  tight: { ar: 'ممكن بحذر', tone: '', v: 55 },
  strained: { ar: 'مرهق للخزينة', tone: 'bad', v: 30 },
  unaffordable: { ar: 'فوق طاقة الخزينة الآن', tone: 'bad', v: 8 },
};
export const CAT_ICON: Record<string, string> = {
  military: '⚔', economy: '⚖', trade: '⛵', finance: '◈', education: '✎', health: '✚', agriculture: '❦', infrastructure: '▦',
  intelligence: '◉', governance: '♜', justice: '⚖', diplomacy: '✉', culture: '✧', religion: '☾', welfare: '❤',
};

/** The server's plan for a design: costs, timing, effects, politics, prerequisites and variants. */
export function ProjectCard({ preview: initial, readOnly = false, onDone }: { preview: Preview; readOnly?: boolean; onDone?: () => void }) {
  const v = useView();
  const [preview, setPreview] = useState<Preview>(initial);
  const [rid, setRid] = useState<string | null>(null);
  const [sealed, setSealed] = useState(false);
  const plans = useApp((s) => s.plans);
  const ready = useApp((s) => s.view?.me.ready);
  useEffect(() => {
    if (rid && plans[rid]) {
      setPreview(plans[rid]);
      setRid(null);
    }
  }, [rid, plans]);
  const plan = preview.plan;
  const spec = (preview.action as any).spec;
  if (!plan || !spec) return null;
  const verdict = VERDICT[plan.affordability.verdict] ?? VERDICT.tight;
  const myProvinces = v.provinces.filter((p) => p.owner === v.me.faction && p.controller === v.me.faction);
  const variant = (patch: Record<string, unknown>) => {
    setRid(customPlan({ ...spec, ...patch }));
  };
  const queued = v.me.orders.some((o) => o.action.t === 'customFound' && (o.action as any).spec?.name === spec.name);
  return (
    <article className={`project-card ${sealed ? 'sealed' : ''}`} aria-label={`مشروع ${spec.name}`}>
      <header className="pc-head">
        <span className="pc-icon" aria-hidden>{CAT_ICON[spec.category] ?? '✦'}</span>
        <div className="grow">
          <div className="pc-name">{spec.name}</div>
          <div className="row wrap" style={{ gap: 5 }}>
            <span className="tag gold">{KIND_AR[spec.kind]}</span>
            <span className="tag">{CATEGORY_AR[spec.category]}</span>
            <span className="tag">حجم {SCALE_AR[spec.scale]}</span>
            {spec.phased && <span className="tag info">على مراحل</span>}
            {spec.partner && <span className="tag emerald">مشترك مع التاج الآخر</span>}
          </div>
        </div>
      </header>
      {preview.note && <p className="pc-note">{preview.note}</p>}
      <div className="pc-place small muted">الموقع: <b>{v.provinces[spec.location]?.town ?? '—'}</b>{plan.director ? ` · المدير المقترح: ${plan.director.name}` : ''}</div>

      <div className="pc-figures">
        <div><span className="k">الكلفة الكلية</span><span className="v num">{gold(plan.cost)}</span>{plan.share < 1 && <span className="d">حصتنا {pctN(plan.share * 100)}</span>}</div>
        <div><span className="k">المدة</span><span className="v num">{num(plan.months)} {plan.months === 1 ? 'شهر' : 'أشهر'}</span><span className="d">قسط {gold(plan.instalment)} شهريًا</span></div>
        <div><span className="k">التشغيل</span><span className="v num">{gold(plan.monthly)}</span><span className="d">شهريًا بعد الاكتمال</span></div>
        <div><span className="k">العاملون</span><span className="v num">{num(plan.staff)}</span><span className="d">الطاقة {num(plan.capacity)} {plan.capacityUnit}</span></div>
      </div>

      <div className="pc-afford">
        <div className="row between small"><span>القدرة على الدفع</span><b className={verdict.tone}>{verdict.ar}</b></div>
        <Meter value={verdict.v} tone={verdict.tone === 'good' ? 'good' : verdict.tone === 'bad' ? 'bad' : undefined} />
        <div className="faint">الخزينة {gold(plan.affordability.treasury)} · صافي الشهر الماضي {plan.affordability.netMonthly >= 0 ? '+' : '−'}{num(Math.abs(plan.affordability.netMonthly))}</div>
      </div>

      {plan.effects.length > 0 && (
        <section>
          <div className="pc-h">الفوائد المتوقعة</div>
          <ul className="pc-list good-list">
            {plan.effects.map((e: any, i: number) => <li key={i}><b>{e.label}</b>: {e.perMonth}{e.detail ? <span className="faint"> — {e.detail}</span> : null}</li>)}
          </ul>
        </section>
      )}
      {plan.politics.length > 0 && (
        <section>
          <div className="pc-h">ردود الفئات</div>
          <div className="row wrap" style={{ gap: 6 }}>
            {plan.politics.map((p: any, i: number) => <span key={i} className={`tag ${p.delta > 0 ? 'good' : 'bad'}`}>{GROUP_AR[p.group] ?? p.label} {p.delta > 0 ? '▲' : '▼'} {num(Math.abs(p.delta))}</span>)}
          </div>
        </section>
      )}
      {(plan.warnings.length > 0 || spec.notes?.risks?.length) && (
        <section>
          <div className="pc-h">المخاطر</div>
          <ul className="pc-list warn-list">
            {plan.warnings.map((w: string, i: number) => <li key={i}>{w}</li>)}
            {(spec.notes?.risks ?? []).map((w: string, i: number) => <li key={`r${i}`}>{w}</li>)}
          </ul>
        </section>
      )}
      {plan.prerequisites.length > 0 && (
        <section>
          <div className="pc-h">الشروط</div>
          <ul className="pc-list plain">
            {plan.prerequisites.map((p: any, i: number) => <li key={i} className={p.ok ? 'good' : 'bad'}>{p.ok ? '✓' : '✕'} {p.text}</li>)}
          </ul>
        </section>
      )}
      {plan.problems.length > 0 && <div className="pc-problems">{plan.problems.map((p: string, i: number) => <div key={i}>✕ {p}</div>)}</div>}

      {!readOnly && !sealed && !queued && (
        <>
          {plan.alternatives.length > 0 && (
            <section>
              <div className="pc-h">بدائل يحسبها الديوان</div>
              <div className="pc-alts">
                {plan.alternatives.map((a: any, i: number) => (
                  <button key={i} className="btn small" disabled={!!rid} onClick={() => variant({ scale: a.scale, phased: a.phased })}>
                    <span>{a.label}</span>
                    <span className="faint num">{gold(a.cost)} · {num(a.months)} شهر</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {myProvinces.length > 1 && spec.kind !== 'law' && spec.kind !== 'reform' && (
            <label className="field small">موقع آخر
              <select className="select" value={spec.location} disabled={!!rid} onChange={(e) => variant({ location: Number(e.target.value) })}>
                {myProvinces.map((p) => <option key={p.id} value={p.id}>{p.town}</option>)}
              </select>
            </label>
          )}
          {rid && <div className="row small muted"><div className="spinner small" /> يعيد الديوان الحساب…</div>}
          <button
            className="btn primary block"
            disabled={!preview.ok || ready || !!rid}
            onClick={() => {
              order(preview.action);
              setSealed(true);
              sfx('quill');
              toast(`خُتم مرسوم «${spec.name}»؛ يبدأ العمل عند نهاية الشهر`, 'good');
              onDone?.();
            }}
          >
            {preview.ok ? 'اعتماد وختم المرسوم' : 'لا يمكن الاعتماد بهذا الشكل'}
          </button>
          {!preview.ok && preview.msg && <div className="small bad">{preview.msg}</div>}
        </>
      )}
      {(sealed || queued) && (
        <div className="pc-seal" role="status">
          <svg viewBox="0 0 100 100" width="64" height="64" aria-hidden>
            <circle cx="50" cy="50" r="44" fill="#7a1f2b" />
            <circle cx="50" cy="50" r="36" fill="none" stroke="#e8c97a" strokeWidth="2" strokeDasharray="4 3" />
            <path d="M30 60 L34 38 L43 50 L50 32 L57 50 L66 38 L70 60 Z" fill="#e8c97a" />
          </svg>
          <span>مختوم — في أوامر هذا الشهر</span>
        </div>
      )}
    </article>
  );
}
