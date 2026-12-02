import { useEffect, useState, type ReactNode } from 'react';
import { getState, setState, useApp, toast } from '../store';
import { order, command, cancelOrder, decideCustom } from '../net';
import type { Action } from '../../sim/types';
import { sfx } from '../audio';
import { num } from '../format';
import { AiChat, AiText, NOTE_AR } from './ai';
import { ProjectCard } from './project';

const P ={ fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
export const Icon = {
  crown: () => (<svg viewBox="0 0 24 24" {...P}><path d="M3 18 L5 7 L9.5 12 L12 5 L14.5 12 L19 7 L21 18 Z" /><path d="M3 21 H21" /></svg>),
  map: () => (<svg viewBox="0 0 24 24" {...P}><path d="M3 6 L9 4 L15 6 L21 4 V18 L15 20 L9 18 L3 20 Z" /><path d="M9 4 V18 M15 6 V20" /></svg>),
  council: () => (<svg viewBox="0 0 24 24" {...P}><circle cx="8" cy="8" r="3" /><circle cx="16" cy="8" r="3" /><path d="M2 20 C2 15 5 13 8 13 C11 13 12 15 12 15 C12 15 13 13 16 13 C19 13 22 15 22 20" /></svg>),
  coin: () => (<svg viewBox="0 0 24 24" {...P}><ellipse cx="12" cy="7" rx="7" ry="3" /><path d="M5 7 V12 C5 13.7 8 15 12 15 C16 15 19 13.7 19 12 V7" /><path d="M5 12 V17 C5 18.7 8 20 12 20 C16 20 19 18.7 19 17 V12" /></svg>),
  sword: () => (<svg viewBox="0 0 24 24" {...P}><path d="M14 4 L20 4 L20 10 L9 21 L3 15 Z" /><path d="M6 12 L12 18 M4 20 L7 17" /></svg>),
  scroll: () => (<svg viewBox="0 0 24 24" {...P}><path d="M6 4 H17 A3 3 0 0 1 17 10 H7" /><path d="M6 4 A2 2 0 0 0 6 8 V18 A2 2 0 0 0 8 20 H18 A2 2 0 0 0 18 16 V10" /><path d="M10 13 H15 M10 16 H14" /></svg>),
  eye: () => (<svg viewBox="0 0 24 24" {...P}><path d="M2 12 C5 6 19 6 22 12 C19 18 5 18 2 12 Z" /><circle cx="12" cy="12" r="3" /></svg>),
  people: () => (<svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="7" r="3" /><circle cx="5" cy="9" r="2" /><circle cx="19" cy="9" r="2" /><path d="M6 20 C6 15 9 13 12 13 C15 13 18 15 18 20 M1 19 C1 16 3 14 5 14 M23 19 C23 16 21 14 19 14" /></svg>),
  city: () => (<svg viewBox="0 0 24 24" {...P}><path d="M3 21 V10 L8 7 V21 M8 21 V4 L14 7 V21 M14 21 V11 L21 13 V21 M2 21 H22" /></svg>),
  letter: () => (<svg viewBox="0 0 24 24" {...P}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7 L12 13 L21 7" /><circle cx="12" cy="16" r="2" fill="currentColor" /></svg>),
  book: () => (<svg viewBox="0 0 24 24" {...P}><path d="M4 5 C7 4 10 4 12 6 C14 4 17 4 20 5 V19 C17 18 14 18 12 20 C10 18 7 18 4 19 Z" /><path d="M12 6 V20" /></svg>),
  flame: () => (<svg viewBox="0 0 24 24" {...P}><path d="M12 3 C14 7 18 9 18 14 A6 6 0 0 1 6 14 C6 11 8 9 9 7 C10 9 11 10 12 10 C12 7 11 5 12 3 Z" /></svg>),
  gear: () => (<svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="3" /><path d="M12 2 V5 M12 19 V22 M2 12 H5 M19 12 H22 M4.9 4.9 L7 7 M17 17 L19.1 19.1 M4.9 19.1 L7 17 M17 7 L19.1 4.9" /></svg>),
  more: () => (<svg viewBox="0 0 24 24" {...P}><circle cx="5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="19" cy="12" r="1.6" fill="currentColor" /></svg>),
  quill: () => (<svg viewBox="0 0 24 24" {...P}><path d="M20 3 C11 5 7 10 5 19 L7 21 C10 14 13 11 20 3 Z" /><path d="M5 19 L3 21" /></svg>),
  hourglass: () => (<svg viewBox="0 0 24 24" {...P}><path d="M6 3 H18 M6 21 H18 M7 3 C7 9 17 9 17 12 C17 15 7 15 7 21 M17 3 C17 9 7 9 7 12 C7 15 17 15 17 21" /></svg>),
  close: () => (<svg viewBox="0 0 24 24" {...P}><path d="M6 6 L18 18 M18 6 L6 18" /></svg>),
  plus: () => (<svg viewBox="0 0 24 24" {...P}><path d="M12 5 V19 M5 12 H19" /></svg>),
  minus: () => (<svg viewBox="0 0 24 24" {...P}><path d="M5 12 H19" /></svg>),
  bell: () => (<svg viewBox="0 0 24 24" {...P}><path d="M6 16 V11 A6 6 0 0 1 18 11 V16 L20 18 H4 Z" /><path d="M10 21 H14" /></svg>),
  globe: () => (<svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="9" /><path d="M3 12 H21 M12 3 C15 6 15 18 12 21 C9 18 9 6 12 3" /></svg>),
  realm: () => (<svg viewBox="0 0 24 24" {...P}><path d="M4 20 V9 L12 4 L20 9 V20 Z" /><path d="M9 20 V14 H15 V20 M4 9 H20" /></svg>),
  diwan: () => (<svg viewBox="0 0 24 24" {...P}><path d="M4 19 H20 M6 19 V11 M10 19 V11 M14 19 V11 M18 19 V11 M3 11 H21 L12 5 Z" /></svg>),
  project: () => (<svg viewBox="0 0 24 24" {...P}><path d="M3 21 H21 M5 21 V10 L12 6 L19 10 V21" /><path d="M12 6 V2 L16 3.5 L12 5" /><path d="M9 21 V15 H15 V21" /></svg>),
  archive: () => (<svg viewBox="0 0 24 24" {...P}><rect x="3" y="4" width="18" height="5" rx="1" /><path d="M5 9 V20 H19 V9 M10 13 H14" /></svg>),
  story: () => (<svg viewBox="0 0 24 24" {...P}><path d="M5 4 H15 A4 4 0 0 1 19 8 V20 H9 A4 4 0 0 1 5 16 Z" /><path d="M9 9 H15 M9 12 H15 M9 15 H13" /></svg>),
  check: () => (<svg viewBox="0 0 24 24" {...P}><path d="M5 12 L10 17 L19 7" /></svg>),
  wifiOff: () => (<svg viewBox="0 0 24 24" {...P}><path d="M2 8 C8 3 16 3 22 8 M5 12 C9 9 15 9 19 12 M8.5 15.5 C10.5 14 13.5 14 15.5 15.5" /><circle cx="12" cy="19" r="1.2" fill="currentColor" /><path d="M3 3 L21 21" /></svg>),
};

export function Meter({ value, max = 100, tone, target }: { value: number; max?: number; tone?: 'good' | 'bad' | 'auto'; target?: number }) {
  const v = Math.max(0, Math.min(1, value / max));
  const t = tone === 'auto' ? (v > 0.6 ? 'good' : v < 0.35 ? 'bad' : '') : tone ?? '';
  return (
    <div className={`meter ${t}`}>
      <i style={{ width: `${v * 100}%` }} />
      {target !== undefined && <span className="target" style={{ insetInlineStart: `${Math.max(0, Math.min(1, target / max)) * 100}%` }} />}
    </div>
  );
}

export function Stat({ k, v, d, tone }: { k: string; v: ReactNode; d?: ReactNode; tone?: string }) {
  return (
    <div className="stat">
      <span className="k">{k}</span>
      <span className={`v ${tone ?? ''}`}>{v}</span>
      {d !== undefined && <span className="d muted">{d}</span>}
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist">
      {options.map(([v, label]) => (
        <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)} role="tab" aria-selected={v === value}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ label, checked, onChange, desc }: { label: string; checked: boolean; onChange: (v: boolean) => void; desc?: string }) {
  return (
    <label className="switch">
      <span className="col" style={{ gap: 0 }}>
        <span>{label}</span>
        {desc && <span className="faint">{desc}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true">
        <div className="grip" />
        <div className="row between" style={{ marginBottom: 8 }}>
          <div className="h2" style={{ margin: 0 }}>{title}</div>
          <button className="btn icon ghost" onClick={onClose} aria-label="إغلاق">
            <Icon.close />
          </button>
        </div>
        {children}
      </div>
    </>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone ?? ''}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Button that queues an order for this turn. */
export function Act({ action, children, className = 'btn small', confirm, disabled }: { action: Action; children: ReactNode; className?: string; confirm?: string; disabled?: boolean }) {
  const ready = useApp((s) => s.view?.me.ready);
  return (
    <button
      className={className}
      disabled={disabled || ready}
      onClick={(e) => {
        e.stopPropagation();
        if (confirm && !window.confirm(confirm)) return;
        order(action);
        toast('أُضيف الأمر إلى أوامر هذا الشهر', 'good');
      }}
    >
      {children}
    </button>
  );
}

export function useOrders() {
  return useApp((s) => s.view?.me.orders ?? []);
}

export function OrdersPanel() {
  const orders = useOrders();
  const ready = useApp((s) => s.view?.me.ready);
  if (!orders.length) return <div className="faint">لا أوامر بعد في هذا الشهر. كل ما تأمر به يُنفَّذ عند انتهاء الدور، في الوقت نفسه مع قرارات التاج الآخر.</div>;
  return (
    <div className="list">
      {orders.map((o) => (
        <div key={o.oid} className="item" style={{ alignItems: 'center' }}>
          <span className={o.ok ? 'good' : 'bad'} aria-hidden>{o.ok ? '✦' : '✕'}</span>
          <div className="grow small">{o.preview || o.action.t}</div>
          {!ready && (
            <button className="btn small ghost" onClick={() => cancelOrder(o.oid)} aria-label="إلغاء الأمر">
              إلغاء
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** Free-text royal command: interpreted into real, validated actions. */
export function CommandBox({ onDone, preset, activityId, decisionId }: { onDone?: () => void; preset?: string; activityId?: number; decisionId?: number }) {
  const contextual = activityId !== undefined || decisionId !== undefined;
  const [text, setText] = useState(preset ?? '');
  const [rid, setRid] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<number[]>([]);
  const interp = useApp((s) => (rid ? s.interps[rid] : undefined));
  const selectable = (interp?.previews ?? []).filter(p=>!p.plan);
  const selected = selectable.filter((p,i)=>p.ok&&!excluded.includes(i));
  const ai = useApp((s) => s.aiAssist);
  const ready = useApp((s) => !!s.view?.me.ready || !!s.view?.meta.over);
  const connected = useApp((s) => s.conn === 'open');
  const turn = useApp((s) => s.view?.meta.turn);
  const [requestTurn, setRequestTurn] = useState<number | undefined>(turn);
  const stale = rid !== null && requestTurn !== turn;
  const submit = (t: string) => {
    const s = t.trim();
    if (!s) return;
    setText(s);
    setExcluded([]);
    setRequestTurn(turn);
    setRid(decisionId === undefined ? command(s, activityId) : decideCustom(decisionId, s));
  };
  useEffect(() => {
    if (preset) submit(preset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="col">
      <div className="parchment">
        <div className="title" style={{ fontSize: '1.2rem', marginBottom: 6 }}>{!contextual ? 'المرسوم الملكي' : 'قرارك المكتوب في المشهد'}</div>
        <textarea className="textarea" maxLength={2000} aria-label={!contextual ? 'اكتب مرسومك الملكي' : 'اكتب قرارك في المشهد'} placeholder={!contextual ? 'اكتب أمرك أو سؤالك بالعربية أو باللهجة… مثلًا: ارفع المكوس إلى ١٠٪ وجنّد ألفي فارس في العاصمة — أو: وش أوضاع العالم وأعطني تقرير عن أحداث المملكة' : 'وش تبي تسوي؟ اكتب قرارك أو اقتراحك بكلماتك، ولا يلزم أن تختار أحد الأزرار…'} value={text} onChange={(e) => { setText(e.target.value); setRid(null); }} dir="rtl" />
        {!contextual && <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
          {['تقرير شامل عن أوضاع المملكة والعالم', 'ما أخطر ما يواجهنا الآن؟', 'اقترح خطة لتحسين الخزينة'].map((p) => (
            <button key={p} className="btn small ghost" disabled={!connected} onClick={() => submit(p)}>{p}</button>
          ))}
        </div>}
        <div className="row between" style={{ marginTop: 8 }}>
          <span className="muted small">{ai ? 'يجيب الكاتب الذكي من أرقام الديوان، ولا يُنفَّذ أمر إلا بموافقتك' : 'يفسّر الديوان الأمر ويجيب من سجلاته وفق ما تملكه المملكة فعلًا'}</span>
          <button className="btn primary small" disabled={!text.trim() || !connected} onClick={() => submit(text)}>
            {rid && !interp ? 'إعادة الطلب' : 'عرض على الديوان'}
          </button>
        </div>
      </div>
      {stale && <div className="muted small">تغيّر الشهر. اعرض نصّك على الديوان من جديد قبل الاعتماد.</div>}
      {rid && !interp && !stale && (
        <div className="row"><div className="spinner" /> <span className="muted">الديوان يقرأ المرسوم…</span></div>
      )}
      {interp && !stale && (
        <div className="panel col">
          {interp.answer && (
            <div>
              <div className="h3">جواب الديوان {interp.via === 'ai' ? <span className="tag info">الكاتب الذكي</span> : <span className="tag">من سجلات الديوان</span>}</div>
              <AiText text={interp.answer} />
              {interp.note && NOTE_AR[interp.note] && <div className="faint small" style={{ marginTop: 6 }}>{NOTE_AR[interp.note]}</div>}
            </div>
          )}
          {interp.understood.length > 0 && (
            <div>
              <div className="h3">فهم الديوان {interp.via === 'ai' && <span className="tag info">بمساعدة الكاتب الذكي</span>}</div>
              <ul style={{ margin: 0, paddingInlineStart: 18 }}>{interp.understood.map((u, i) => <li key={i}>{u}</li>)}</ul>
            </div>
          )}
          {interp.rejected.length > 0 && (
            <div className="bad small">{interp.rejected.map((r, i) => <div key={i}>• {r}</div>)}</div>
          )}
          {interp.summon && (
            <button className="btn primary block" onClick={() => { setState({ audienceWith: interp.summon!.char, screen: 'audience' }); onDone?.(); }}>
              ادخل إلى مجلس {interp.summon.name}
            </button>
          )}
          {interp.previews.filter((p) => p.plan).map((p, i) => <ProjectCard key={`pc${i}`} preview={p} />)}
          {selectable.map((p, i) => (
            <label key={i} className="item" style={{ alignItems: 'center', cursor:p.ok?'pointer':'default' }}>
              {p.ok ? <input type="checkbox" aria-label={'اعتماد الخطوة '+num(i+1)} checked={!excluded.includes(i)} onChange={e=>setExcluded(xs=>e.target.checked?xs.filter(x=>x!==i):[...xs,i])} disabled={ready||!connected}/> : <span className="bad">✕</span>}
              <span className="grow small">{p.msg}</span>
            </label>
          ))}
          {selectable.some(p=>p.ok) && <div className="small muted">اختر الخطوات التي تريدها فقط؛ الاعتماد لا يعني نجاحها المضمون.</div>}
          {selectable.some(p=>p.ok) && (
            <button
              className="btn primary"
              disabled={ready || !connected || stale || selected.length===0}
              onClick={() => {
                const list = selected;
                for (const p of list) order(p.action);
                toast(`أُضيف ${num(list.length)} ${list.length === 1 ? 'أمر' : 'أوامر'}`, 'good');
                setText('');
                setRid(null);
                onDone?.();
              }}
            >
              {decisionId !== undefined ? 'اعتماد هذا القرار' : !contextual ? 'اعتماد المرسوم' : 'اعتماد القرار المكتوب'}
            </button>
          )}
          {ai && !contextual && (
            <div style={{ marginTop: 8 }}>
              <div className="h3">متابعة الحديث مع كاتب الديوان</div>
              <AiChat persona="scribe" compact after={interp.at ?? Date.now()} placeholder="اسأل سؤالًا تابعًا أو اطلب تعديلًا…" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function Section({ title, children, extra, className = 'panel' }: { title: ReactNode; children: ReactNode; extra?: ReactNode; className?: string }) {
  return (
    <section className={className} style={{ marginBottom: 12 }}>
      <div className="row between" style={{ marginBottom: 8 }}>
        <div className="h2" style={{ margin: 0, fontSize: '1.2rem' }}>{title}</div>
        {extra}
      </div>
      {children}
    </section>
  );
}

export function useView() {
  return useApp((s) => s.view)!;
}

export function factionName(id: number) {
  const v = getState().view;
  if (!v || id < 0) return '—';
  return v.factions[id]?.short ?? '؟';
}

export function playClick() {
  sfx('click');
}

export { setState };
