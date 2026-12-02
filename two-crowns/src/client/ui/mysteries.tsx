// Mysteries and generals in the interface (3.0): the case file of an open
// investigation (suspects, the clues found so far, methods and their costs, a
// final accusation that asks for confirmation), the switch that entrusts an
// army to its commander, and the war reports the briefing hands over.
// Nothing here knows the answer to a case: the server never sends it.

import { useState } from 'react';
import { toast, useApp } from '../store';
import { order } from '../net';
import { gold } from '../format';
import { Section, Switch, useView } from './common';
import { Portrait } from './art';
import '../styles/mysteries.css';

type Case = ReturnType<typeof useView>['mysteries'][number];

export function MysteriesPanel({ title = 'قضايا مفتوحة' }: { title?: string }) {
  const v = useView();
  const cases = v.mysteries ?? [];
  if (!cases.length) return null;
  const open = cases.filter((c) => c.status === 'open');
  const closed = cases.filter((c) => c.status !== 'open');
  return (
    <Section title={title}>
      <div className="mys-list">
        {open.map((c) => <CaseFile key={c.id} c={c} />)}
        {closed.map((c) => <ClosedCase key={c.id} c={c} />)}
      </div>
    </Section>
  );
}

function CaseFile({ c }: { c: Case }) {
  const v = useView();
  const ready = useApp((s) => s.view?.me.ready);
  const [sel, setSel] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<'accuse' | 'close' | null>(null);
  const queued = v.me.orders.filter((o) => (o.action.t === 'mysteryInvestigate' || o.action.t === 'mysteryAccuse' || o.action.t === 'mysteryClose') && (o.action as any).id === c.id);
  const accusing = queued.some((o) => o.action.t === 'mysteryAccuse');
  const suspect = c.suspects.find((s) => s.char === sel);
  const busy = ready || accusing || queued.length + c.pending.length >= 2;
  const investigate = (method: string) => {
    order({ t: 'mysteryInvestigate', id: c.id, method: method as any, ...(method === 'interrogate' && sel !== null ? { suspect: sel } : {}) });
    toast('أُضيف التحقيق إلى أوامر الشهر', 'good');
  };
  return (
    <article className="mys-case" aria-label={c.title}>
      <header className="mys-head">
        <span className="tag bad">{c.kindAr}</span>
        <h3 className="mys-title">{c.title}</h3>
        <span className="faint">منذ {c.opened} · {c.investigations ? `${c.investigations} تحقيقات` : 'لم يبدأ التحقيق'}</span>
      </header>

      <div className="mys-h">المشتبه بهم</div>
      <div className="mys-suspects" role="radiogroup" aria-label="المشتبه بهم">
        {c.suspects.map((s) => (
          <button
            key={s.char}
            role="radio"
            aria-checked={sel === s.char}
            className={`mys-suspect ${sel === s.char ? 'on' : ''} ${s.free ? '' : 'gone'}`}
            onClick={() => { setSel(sel === s.char ? null : s.char); setConfirm(null); }}
            disabled={!s.free}
          >
            <Portrait seed={s.portrait} gender={s.gender} role={s.role} size={48} />
            <span className="mys-name">{s.name}</span>
            {s.office && <span className="faint">{s.office}</span>}
            <span className="mys-motive">{s.motive}</span>
          </button>
        ))}
      </div>

      <div className="mys-h">ما بين أيدينا</div>
      {c.evidence.length ? (
        <ul className="mys-board">
          {c.evidence.map((e) => (
            <li key={e.id} className="mys-clue">
              <span className="mys-clue-meta">{e.methodAr} · {e.date}</span>
              <span>{e.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="faint small">لا شيء بعد غير الشبهات. اختر طريقة للتحقيق.</div>
      )}
      <div className="faint small mys-caveat">ليس كل ما يُقال صحيحًا: بعض الشهادات قد تضلّل، والمتهم الذكي قد يخفي نفسه.</div>

      {(c.pending.length > 0 || queued.length > 0) && (
        <div className="hint small">
          {c.pending.map((p, i) => <div key={`p${i}`}>⏳ {p.methodAr}{p.suspectName ? ` مع ${p.suspectName}` : ''} — النتيجة آخر الشهر</div>)}
          {queued.map((o) => <div key={o.oid}>✦ {o.preview}</div>)}
        </div>
      )}

      {!ready && !accusing && (
        <>
          <div className="mys-h">التحقيق</div>
          <div className="mys-methods">
            {c.methods.filter((m) => m.id !== 'interrogate').map((m) => (
              <button key={m.id} className="btn small" disabled={busy} onClick={() => investigate(m.id)}>
                {m.ar} <span className="faint num">{gold(m.cost)}</span>
              </button>
            ))}
            {c.methods.filter((m) => m.id === 'interrogate').map((m) => (
              <button key={m.id} className="btn small" disabled={busy || !suspect} onClick={() => investigate('interrogate')} title={suspect ? '' : 'اختر مشتبهًا أولًا'}>
                {suspect ? `استجواب ${suspect.name}` : 'استجواب (اختر مشتبهًا)'} <span className="faint num">{gold(m.cost)}</span>
              </button>
            ))}
          </div>
          {busy && !ready && <div className="faint small">تحقيقان في الشهر على الأكثر.</div>}

          {confirm === null && (
            <div className="row wrap mys-final">
              <button className="btn small danger" disabled={!suspect} onClick={() => setConfirm('accuse')}>{suspect ? `اتهام ${suspect.name}` : 'اتهام (اختر مشتبهًا)'}</button>
              <button className="btn small ghost" onClick={() => setConfirm('close')}>طيّ الملف</button>
            </div>
          )}
          {confirm === 'accuse' && suspect && (
            <div className="mys-confirm" role="alertdialog" aria-label="تأكيد الاتهام">
              <b>اتهام {suspect.name} قرار لا رجعة فيه.</b>
              <p className="small">
                إن صحّ الاتهام: يُسجن الفاعل، وينكشف الأمر{c.kind === 'missingFunds' ? '، ويُسترد ما يمكن استرداده من المال' : ''}.
                <br />
                وإن أخطأت: يُسجن بريء، ويغضب ذووه، وتهتز شرعية العرش، ويبقى الفاعل الحقيقي طليقًا. ولن يقول لك أحد إنك أخطأت.
              </p>
              <div className="row wrap">
                <button className="btn small danger" onClick={() => { order({ t: 'mysteryAccuse', id: c.id, suspect: suspect.char }); setConfirm(null); toast('أُضيف الاتهام إلى أوامر الشهر', 'info'); }}>أؤكد الاتهام</button>
                <button className="btn small" onClick={() => setConfirm(null)}>تراجع</button>
              </div>
            </div>
          )}
          {confirm === 'close' && (
            <div className="mys-confirm" role="alertdialog" aria-label="تأكيد طي الملف">
              <b>طيّ ملف «{c.title}»؟</b>
              <p className="small">يتوقف التحقيق، ويبقى ما جرى بلا جواب.</p>
              <div className="row wrap">
                <button className="btn small" onClick={() => { order({ t: 'mysteryClose', id: c.id }); setConfirm(null); toast('أُضيف أمر طي الملف', 'info'); }}>نعم، اطوِه</button>
                <button className="btn small ghost" onClick={() => setConfirm(null)}>تراجع</button>
              </div>
            </div>
          )}
        </>
      )}
      {accusing && <div className="hint small">قُضي الأمر: يُنفَّذ الاتهام عند نهاية الشهر.</div>}
    </article>
  );
}

function ClosedCase({ c }: { c: Case }) {
  const outcome =
    c.status === 'solved' ? `انكشف الفاعل: ${c.culpritName}${c.recovered ? `، واستُرد ${gold(c.recovered)}` : ''}.`
    : c.status === 'accused' ? `أُغلقت القضية باتهام ${c.accusedName}. ما زال بعض الناس يتهامسون.`
    : c.status === 'cold' ? (c.fledName ? `فرّ ${c.fledName} من المملكة بعد الاستجواب، وانقطعت الخيوط.` : 'انقطعت الخيوط ولم يُعرف الفاعل.')
    : 'طُوي الملف بأمر العرش.';
  return (
    <div className={`mys-closed ${c.status}`}>
      <div className="row between"><b>{c.title}</b><span className={`tag ${c.status === 'solved' ? 'good' : c.status === 'accused' ? 'warn' : ''}`}>{c.statusAr}</span></div>
      <div className="small">{outcome}</div>
      {c.evidence.length > 0 && (
        <details className="fold">
          <summary className="faint small">ما جُمع من أدلة ({c.evidence.length})</summary>
          <ul className="mys-board">{c.evidence.map((e) => <li key={e.id} className="mys-clue"><span className="mys-clue-meta">{e.methodAr}</span><span>{e.text}</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** Entrust an army to its commander, or take it back. Shows only what the crown can see of the commander. */
export function DelegateToggle({ armyId }: { armyId: number }) {
  const v = useView();
  const ready = useApp((s) => s.view?.me.ready);
  const army = v.armies.find((a) => a.id === armyId && a.mine);
  if (!army) return null;
  const cmd = v.court.find((c) => c.id === army.commander && c.alive);
  const delegated = !!(army as any).delegated;
  const queued = v.me.orders.find((o) => o.action.t === 'delegate' && (o.action as any).armyId === armyId);
  const pending = queued ? !!(queued.action as any).on : delegated;
  const mar = cmd?.stats?.mar ?? 0;
  const skill = mar >= 14 ? 'قائد متمرّس' : mar >= 8 ? 'قائد كفء' : 'قائد قليل الخبرة';
  const young = cmd && cmd.age < 25;
  const desc = cmd
    ? `${cmd.name}: ${skill}${young ? '، حديث السن' : ''}${cmd.traits.length ? `، يُعرف بأنه ${cmd.traits.slice(0, 3).join('، ')}` : ''}. ${cmd.gender === 'f' ? 'ستقرر' : 'سيقرر'} التقدم والانسحاب بحسب ${cmd.gender === 'f' ? 'رأيها وطبعها' : 'رأيه وطبعه'}، ${cmd.gender === 'f' ? 'وترفع' : 'ويرفع'} تقاريره إلى العرش.`
    : 'لا قائد لهذا الجيش؛ عيّن قائدًا أولًا.';
  return (
    <div className={`mys-delegate ${pending ? 'on' : ''}`}>
      <Switch
        label="تفويض القائد"
        desc={desc}
        checked={pending}
        onChange={(on) => {
          if (ready) return;
          if (on && !cmd) return toast('لا قائد لهذا الجيش', 'bad');
          order({ t: 'delegate', armyId, on });
          toast(on ? 'أُضيف أمر التفويض' : 'أُضيف أمر استعادة القيادة', 'good');
        }}
      />
      {pending && <div className="faint small">الأوامر التي تعطيها لهذا الجيش بنفسك تبقى نافذة حتى يبلغ وجهتها.</div>}
    </div>
  );
}

export interface WarReportItem { text: string; tone: 'good' | 'bad' | 'grave' | 'neutral'; armyId?: number }

/** Reports from the field, as the briefing hands them over. */
export function WarReports({ items, title = 'تقارير الميدان' }: { items: WarReportItem[]; title?: string }) {
  if (!items.length) return null;
  return (
    <section className="mys-reports" aria-label={title}>
      <div className="mys-h">{title}</div>
      <ul>
        {items.map((r, i) => (
          <li key={i} className={`mys-report ${r.tone}`}>
            <span className="mys-dot" aria-hidden />
            <span>{r.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
