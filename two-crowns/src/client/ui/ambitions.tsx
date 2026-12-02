// Royal ambitions in the interface: the ruler writes an aim in their own words,
// the court proposes how it will be measured, and progress is read from the
// simulation every month. Nothing here grants anything by itself.

import { useMemo, useState } from 'react';
import { toast, useApp } from '../store';
import { order } from '../net';
import { Meter, useView } from './common';
import { num } from '../format';
import { AMBITION_AR, ambitionFromText } from '../../sim/ambitions';
import { AMBITION_KINDS, type AmbitionKind } from '../../sim/types';
import '../styles/legacy.css';

const EXAMPLES = ['أبي أأسس أعظم جامعة في العالم', 'أبي أقضي على الفقر بدون رفع الضرائب', 'نبي نصير إمبراطورية مع بعض', 'أبني أجمل عاصمة في المشرق'];

export function AmbitionsPanel({ shared = false }: { shared?: boolean }) {
  const v = useView();
  const ready = useApp((s) => s.view?.me.ready);
  const [text, setText] = useState('');
  const [kind, setKind] = useState<AmbitionKind | ''>('');
  const [isShared, setShared] = useState(shared);
  const [open, setOpen] = useState(false);
  const detected = useMemo(() => (text.trim() ? ambitionFromText(text) : null), [text]);
  const chosen: AmbitionKind | null = (kind || detected || null) as AmbitionKind | null;
  const list = v.ambitions.filter((a) => (shared ? a.shared : true));
  const live = list.filter((a) => !a.achieved && !a.dropped);
  const past = list.filter((a) => a.achieved || a.dropped);
  const mineLive = v.ambitions.filter((a) => a.mine && !a.achieved && !a.dropped).length;
  const partnerUp = !v.partner.defeated;
  const queued = v.me.orders.filter((o) => o.action.t === 'ambitionSet' || o.action.t === 'ambitionDrop');
  const submit = () => {
    if (!chosen || !text.trim()) return;
    order({ t: 'ambitionSet', text: text.trim().slice(0, 200), kind: chosen, shared: isShared || chosen === 'empire' });
    toast('أُضيف الطموح إلى أوامر هذا الشهر؛ يُقاس من نهاية الشهر', 'good');
    setText('');
    setKind('');
    setOpen(false);
  };
  return (
    <div className="amb-panel">
      {live.length === 0 && !open && (
        <div className="amb-empty">
          <p className="prose">{shared ? 'لا طموح مشترك بعد. ما الذي تريدان أن يذكره التاريخ عنكما؟' : 'ما الذي تريد أن يذكره التاريخ عن عهدك؟ اكتبه بكلماتك، ويقيسه الديوان من أحوال المملكة نفسها.'}</p>
        </div>
      )}
      <div className="amb-list">
        {live.map((a) => (
          <article key={a.id} className={`amb-card ${a.shared ? 'shared' : ''}`}>
            <header className="amb-head">
              <div className="grow">
                <div className="amb-title">«{a.text}»</div>
                <div className="faint">{a.kindAr}{a.shared ? ` · طموح مشترك${a.mine ? '' : ` أعلنه ${v.partner.title}`}` : ''} · منذ {a.created}</div>
              </div>
              <span className="amb-pct num">{num(a.progress)}٪</span>
            </header>
            <ol className="amb-steps">
              {a.milestones.map((m, i) => (
                <li key={i} className={m.done ? 'done' : ''}>
                  <div className="row between small"><span>{m.done ? '✓ ' : ''}{m.label}</span>{m.done ? <span className="faint">{m.done}</span> : <span className="faint num">{num(m.value)}</span>}</div>
                  {!m.done && <Meter value={m.progress} />}
                </li>
              ))}
            </ol>
            <div className="faint small">{a.desc}</div>
            {a.mine && !ready && (
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn small ghost" onClick={() => { order({ t: 'ambitionDrop', id: a.id }); toast('سيُتخلّى عن هذا الطموح عند نهاية الشهر', 'info'); }}>التخلي عنه</button>
              </div>
            )}
          </article>
        ))}
      </div>
      {queued.length > 0 && <div className="hint small">{queued.map((o) => <div key={o.oid}>✦ {o.preview}</div>)}</div>}
      {!open && mineLive < 3 && !ready && !v.me.defeated && (
        <button className="btn block" onClick={() => setOpen(true)}>{shared ? '＋ طموح مشترك جديد' : '＋ طموح جديد'}</button>
      )}
      {open && (
        <div className="amb-form col">
          <label className="field">بكلماتك
            <textarea className="textarea" rows={2} maxLength={200} value={text} placeholder={EXAMPLES[(v.meta.turn + (shared ? 2 : 0)) % EXAMPLES.length]} onChange={(e) => setText(e.target.value)} />
          </label>
          <label className="field">يقيسه الديوان بـ
            <select className="select" value={kind || detected || ''} onChange={(e) => setKind(e.target.value as AmbitionKind)}>
              <option value="">{text.trim() ? 'لم يتبيّن للديوان: اختر' : 'اختر…'}</option>
              {AMBITION_KINDS.map((k) => <option key={k} value={k}>{AMBITION_AR[k].ar}</option>)}
            </select>
          </label>
          {chosen && <div className="faint small">{AMBITION_AR[chosen].desc}. تُحدَّد ثلاث مراحل من حال المملكة اليوم.</div>}
          {partnerUp && chosen !== 'empire' && (
            <label className="check"><input type="checkbox" checked={isShared} onChange={(e) => setShared(e.target.checked)} /> طموح مشترك مع {v.partner.title}</label>
          )}
          <div className="row">
            <button className="btn primary grow" disabled={!chosen || !text.trim()} onClick={submit}>إعلان الطموح</button>
            <button className="btn" onClick={() => setOpen(false)}>إلغاء</button>
          </div>
        </div>
      )}
      {past.length > 0 && (
        <details className="fold">
          <summary className="muted small">طموحات سابقة ({num(past.length)})</summary>
          <div className="list">
            {past.map((a) => (
              <div key={a.id} className={`item ${a.achieved ? 'amb-won' : ''}`}>
                <span aria-hidden>{a.achieved ? '✦' : '—'}</span>
                <span className="grow small">«{a.text}» — {a.achieved ? `تحقق في ${a.achieved}` : 'تُخلّي عنه'}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
