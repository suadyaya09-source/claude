// The AI court in the interface: conversations with personas, AI answers in
// the decree box, the emergency council, the historian, the shared summit and
// the AI settings page. Nothing here changes the game by itself: proposed
// orders appear with a confirmation button and go through the normal order
// path (validated again by the server, applied when the month resolves).

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp, toast, type AiMsg, type Preview } from '../store';
import { aiAsk, aiLoadThread, aiCouncil, aiNarrate, aiSummit, order } from '../net';
import { num } from '../format';
import { Meter, Section, useView } from './common';
import { ProjectCard } from './project';
import { Portrait } from './art';

export const NOTE_AR: Record<string, string> = {
  budget: 'بلغت ميزانية الذكاء الاصطناعي حدّها الشهري؛ هذا جواب الديوان من سجلاته.',
  error: 'تعذّر الوصول إلى الذكاء الاصطناعي؛ هذا جواب الديوان من سجلاته.',
  disabled: 'الذكاء الاصطناعي معطّل من الإعدادات؛ هذا جواب الديوان من سجلاته.',
  not_configured: 'الذكاء الاصطناعي غير مفعّل على الخادم؛ هذا جواب الديوان من سجلاته.',
  rate: 'طلبات كثيرة في وقت قصير؛ تمهّل قليلًا.',
  deduplicated: 'السؤال نفسه: أُعيد الجواب السابق دون كلفة.',
  cached: 'من سجل المؤرخ دون كلفة.',
};

/** **bold** spans (some models add them despite instructions) shown as bold, never as asterisks. */
function Inline({ s }: { s: string }) {
  const parts = s.split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p.replace(/^#{1,4}\s+/, '')))}</>;
}

/** Arabic report text: 【headings】 become headings, bullets keep their lines. */
export function AiText({ text }: { text: string }) {
  const parts = text.split(/\n/);
  return (
    <div className="ai-text">
      {parts.map((line, i) => {
        const h = line.match(/^\s*【(.+?)】\s*(.*)$/);
        if (h) return <div key={i}><div className="ai-h"><Inline s={h[1]} /></div>{h[2] && <div><Inline s={h[2]} /></div>}</div>;
        if (!line.trim()) return <div key={i} style={{ height: 6 }} />;
        return <div key={i}><Inline s={line} /></div>;
      })}
    </div>
  );
}

export function Proposals({ list: all, onDone, readOnly = false }: { list: Preview[]; onDone?: () => void; readOnly?: boolean }) {
  const [sent, setSent] = useState(false);
  if (!all.length) return null;
  // royal creations come as full proposal cards, each confirmed on its own
  const projects = all.filter((p) => p.plan);
  const list = all.filter((p) => !p.plan);
  const ok = list.filter((p) => p.ok);
  return (
    <div className="col" style={{ gap: 4, marginTop: 6 }}>
      {projects.map((p, i) => <ProjectCard key={`pc${i}`} preview={p} readOnly={readOnly} />)}
      {list.length > 0 && <div className="h3" style={{ margin: 0 }}>أوامر مقترحة (لا تُنفّذ إلا بموافقتك، وتسري عند نهاية الشهر)</div>}
      {list.map((p, i) => (
        <div key={i} className="item" style={{ alignItems: 'center' }}>
          <span className={p.ok ? 'good' : 'bad'}>{p.ok ? '✦' : '✕'}</span>
          <span className="grow small">{p.msg}</span>
        </div>
      ))}
      {readOnly && ok.length > 0 && <span className="faint small">اقتراح من حديث سابق؛ اطلبه من جديد إن أردت اعتماده.</span>}
      {!readOnly && ok.length > 0 && !sent && (
        <button
          className="btn primary small"
          onClick={() => {
            for (const p of ok) order(p.action);
            setSent(true);
            toast(`أُضيف ${num(ok.length)} أمرًا إلى أوامر الشهر`, 'good');
            onDone?.();
          }}
        >
          اعتماد {num(ok.length)} {ok.length === 1 ? 'أمر' : 'أوامر'}
        </button>
      )}
      {sent && <span className="good small">اعتُمدت وأضيفت إلى أوامر الشهر</span>}
    </div>
  );
}

export interface Speaker { name: string; face?: ReactNode }
function Bubble({ m, seatLabel, speaker }: { m: AiMsg; seatLabel?: string; speaker?: Speaker }) {
  if (m.pending) return <div className="ai-msg ai-bot"><div className="row">{speaker?.face}<div className="spinner small" /> <span className="muted">{speaker ? `${speaker.name}: يُكتب الجواب…` : 'يُكتب الجواب…'}</span></div></div>;
  if (m.role === 'user') return <div className="ai-msg ai-me">{seatLabel && <div className="speaker">{seatLabel}</div>}{m.text}</div>;
  return (
    <div className="ai-msg ai-bot">
      {speaker && <div className="speaker">{speaker.face}<b>{speaker.name}</b></div>}
      {m.council && m.council.length > 0 && (
        <div className="col" style={{ gap: 6, marginBottom: 6 }}>
          {m.council.map((c, i) => (
            <div key={i} className="item" style={{ display: 'block' }}>
              <div className="row between"><span className="speaker"><CouncilFace name={c.speaker} /><b>{c.speaker}</b></span><span className={`tag ${c.stance === 'urgent' || c.stance === 'oppose' ? 'bad' : c.stance === 'support' ? 'good' : 'info'}`}>{STANCE[c.stance] ?? c.stance}</span></div>
              <div className="small" style={{ marginTop: 4 }}>{c.text}</div>
            </div>
          ))}
          <div className="h3" style={{ margin: '4px 0 0' }}>الخلاصة</div>
        </div>
      )}
      <AiText text={m.text} />
      {m.note && NOTE_AR[m.note] && <div className="faint small" style={{ marginTop: 6 }}>{NOTE_AR[m.note]}</div>}
      {m.proposals && <Proposals list={m.proposals} readOnly={m.rid === undefined} />}
    </div>
  );
}
/** The minister's portrait, when the speaker is one of this crown's court. */
function CouncilFace({ name }: { name: string }) {
  const v = useView();
  const c = v?.court.find((x) => name.includes(x.name));
  return c ? <Portrait seed={c.portrait} gender={c.gender} role={c.role} size={30} age={c.age} /> : null;
}
const STANCE: Record<string, string> = { support: 'يؤيد', oppose: 'يعارض', caution: 'يحذّر', urgent: 'عاجل', neutral: 'محايد' };

/** A conversation with one persona (or the shared summit). */
export function AiChat({ persona, intro, presets = [], placeholder = 'اكتب بالعربية أو باللهجة…', summit = false, compact = false, after, speaker }: { persona: string; intro?: ReactNode; presets?: string[]; placeholder?: string; summit?: boolean; compact?: boolean; after?: number; speaker?: Speaker }) {
  const msgs = useApp((s) => s.aiThreads[persona]) ?? [];
  const ai = useApp((s) => s.aiAssist);
  const conn = useApp((s) => s.conn);
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (conn === 'open') aiLoadThread(persona);
  }, [persona, conn]);
  useEffect(() => {
    // braces matter: newer browsers return a Promise from scrollIntoView, and an
    // effect must not return anything but a cleanup function
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [msgs.length]);
  const busy = msgs.some((m) => m.pending);
  const sendIt = (t: string) => {
    const s = t.trim();
    if (!s || busy) return;
    if (summit) aiSummit(s);
    else aiAsk(persona, s);
    setText('');
  };
  // `after`: only what was said after a given server time (e.g. follow-ups to a decree already shown)
  const fresh = after === undefined ? msgs : msgs.filter((m) => m.pending || m.rid !== undefined || m.at > after);
  const shown = compact ? fresh.slice(-6) : fresh;
  return (
    <div className="col ai-chat">
      {intro && <div className="faint small">{intro}</div>}
      {!ai && <div className="hint small">الذكاء الاصطناعي غير متاح الآن؛ ستأتيك الإجابات من سجلات الديوان.</div>}
      <div className="col" style={{ gap: 6 }}>
        {shown.map((m, i) => <Bubble key={i} m={m} speaker={speaker} seatLabel={summit && m.seat ? (m.seat === 'saud' ? 'الملك سعود' : 'الملكة لينا') : m.role === 'user' && speaker ? 'العرش' : undefined} />)}
        <div ref={end} />
      </div>
      {presets.length > 0 && (
        <div className="row wrap" style={{ gap: 6 }}>
          {presets.map((p) => <button key={p} className="btn small ghost" disabled={busy} onClick={() => sendIt(p)}>{p}</button>)}
        </div>
      )}
      <div className="row" style={{ gap: 6, alignItems: 'flex-end' }}>
        <textarea className="textarea grow" rows={2} dir="rtl" placeholder={placeholder} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendIt(text); } }} />
        <button className="btn primary small" disabled={!text.trim() || busy} onClick={() => sendIt(text)}>إرسال</button>
      </div>
    </div>
  );
}

export function CouncilMeeting() {
  const msgs = useApp((s) => s.aiThreads.council) ?? [];
  const conn = useApp((s) => s.conn);
  const [topic, setTopic] = useState('');
  useEffect(() => {
    if (conn === 'open') aiLoadThread('council');
  }, [conn]);
  const last = [...msgs].reverse().find((m) => m.role === 'assistant');
  const busy = msgs.some((m) => m.pending);
  return (
    <Section title="اجتماع طارئ للمجلس">
      <div className="faint small">يجتمع الوزراء فورًا، ويقول كلٌّ رأيه بحسب طبعه وولائه ومصلحته، وقد يختلفون. الاجتماع لا يستهلك الشهر.</div>
      <textarea className="textarea" rows={2} dir="rtl" placeholder="موضوع الاجتماع… مثلًا: جيش الجيران يحتشد على الحدود، ماذا نفعل؟" value={topic} onChange={(e) => setTopic(e.target.value)} />
      <div className="row" style={{ marginTop: 6 }}>
        <button className="btn primary small" disabled={busy} onClick={() => aiCouncil(topic.trim())}>{busy ? 'المجلس منعقد…' : 'اعقد المجلس'}</button>
      </div>
      {busy && <div className="row" style={{ marginTop: 8 }}><div className="spinner" /> <span className="muted">يتداول الوزراء…</span></div>}
      {!busy && last && <div style={{ marginTop: 8 }}><Bubble m={last} /></div>}
    </Section>
  );
}

export function HistorianPanel() {
  const msgs = useApp((s) => s.aiThreads.historian) ?? [];
  const conn = useApp((s) => s.conn);
  useEffect(() => {
    if (conn === 'open') aiLoadThread('historian');
  }, [conn]);
  const last = [...msgs].reverse().find((m) => m.role === 'assistant');
  const busy = msgs.some((m) => m.pending);
  return (
    <Section title="رواية المؤرخ" extra={<button className="btn small" disabled={busy} onClick={() => aiNarrate()}>{busy ? 'يكتب…' : 'اكتب فصل هذه الفترة'}</button>}>
      {busy && <div className="row"><div className="spinner" /> <span className="muted">المؤرخ يكتب…</span></div>}
      {!busy && last ? <Bubble m={last} /> : !busy && <div className="faint small">يكتب مؤرخ البلاط فصلًا أدبيًا عن الوقائع المدونة فقط، دون اختراع أحداث.</div>}
    </Section>
  );
}

interface AiStatus {
  configured: boolean; enabled: boolean; available: boolean; model: string; modelLabel: string; envModelRejected?: string;
  prices: { inputPerM: number; cachedPerM: number; cacheWritePerM?: number; outputPerM: number };
  allowedModels: { id: string; label: string; inputPerM: number; outputPerM: number }[];
  connection: { state: string; at: number; error?: string; lastOkAt?: number };
  month: string;
  usage: { requests: number; inputTokens: number; cachedTokens: number; cacheWriteTokens?: number; outputTokens: number; reasoningTokens: number; costUsd: number; reservedEstimateUsd: number; refused: number; errors: number };
  limitUsd: number; remainingUsd: number; ceilingUsd: number; adminConfigurable: boolean;
}
const usd = (v: number) => `$${v.toFixed(v < 0.1 ? 4 : 2)}`;

export function AiSettingsPanel() {
  const [s, setS] = useState<AiStatus | null>(null);
  const [err, setErr] = useState('');
  const [code, setCode] = useState('');
  const [limit, setLimit] = useState('');
  const [model, setModel] = useState('');
  const load = async (check = false) => {
    try {
      const r = await fetch(`/api/ai/status${check ? '?check=1' : ''}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'تعذّر جلب الحالة');
      setS(j);
      setLimit(String(j.limitUsd));
      setModel(j.model);
      setErr('');
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  useEffect(() => {
    void load(true);
  }, []);
  const save = async (patch: Record<string, unknown>) => {
    const r = await fetch('/api/ai/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, ...patch }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.error ?? 'تعذّر الحفظ', 'bad');
    setS(j);
    toast('حُفظت إعدادات الذكاء الاصطناعي', 'good');
  };
  if (!s) return <Section title="الذكاء الاصطناعي">{err ? <div className="bad small">{err}</div> : <div className="row"><div className="spinner" /> <span className="muted">جارٍ الجلب…</span></div>}</Section>;
  const spentPct = s.limitUsd > 0 ? Math.min(100, (s.usage.costUsd / s.limitUsd) * 100) : 100;
  const connAr = !s.configured ? (s.envModelRejected ? `النموذج ${s.envModelRejected} غير مسموح (ليس في جدول الأسعار)` : 'غير مهيأ: لا يوجد مفتاح OpenAI على الخادم') : s.connection.state === 'ok' ? 'متصل' : s.connection.state === 'error' ? `خطأ: ${s.connection.error ?? ''}` : 'لم يُفحص بعد';
  return (
    <Section title="الذكاء الاصطناعي" extra={<button className="btn small ghost" onClick={() => load(true)}>تحديث وفحص</button>}>
      <div className="kv">
        <span>المزوّد</span><span>OpenAI — Responses API</span>
        <span>النموذج</span><span dir="ltr">{s.model} ({s.modelLabel})</span>
        <span>الحالة</span><span className={s.available && s.connection.state !== 'error' ? 'good' : 'bad'}>{s.enabled ? connAr : 'معطّل من الإعدادات'}</span>
        <span>الأسعار لكل مليون رمز</span><span dir="ltr">in ${s.prices.inputPerM} · cached ${s.prices.cachedPerM}{s.prices.cacheWritePerM !== undefined ? ` · cache write $${s.prices.cacheWritePerM}` : ''} · out ${s.prices.outputPerM}</span>
        <span>الشهر</span><span dir="ltr">{s.month}</span>
        <span>الطلبات</span><span>{num(s.usage.requests)} (رُفض بسبب الميزانية {num(s.usage.refused)}، أخطاء {num(s.usage.errors)})</span>
        <span>الرموز</span><span>مدخلة {num(s.usage.inputTokens)} (من الذاكرة المؤقتة {num(s.usage.cachedTokens)}، كُتب إليها {num(s.usage.cacheWriteTokens ?? 0)})، مخرجة {num(s.usage.outputTokens)} (تفكير {num(s.usage.reasoningTokens)})</span>
        <span>الكلفة الفعلية (من الاستهلاك المُبلّغ)</span><span dir="ltr">{usd(s.usage.costUsd)}</span>
        <span>أقصى تقدير محجوز مسبقًا</span><span dir="ltr">{usd(s.usage.reservedEstimateUsd)}</span>
        <span>الحد الشهري</span><span dir="ltr">{usd(s.limitUsd)} — remaining {usd(s.remainingUsd)}</span>
      </div>
      <div style={{ marginTop: 8 }}><Meter value={spentPct} max={100} tone={spentPct > 85 ? 'bad' : undefined} /></div>
      <div className="faint small" style={{ marginTop: 6 }}>
        يُحجز أقصى ما قد يكلفه كل طلب قبل إرساله، ويُرفض الطلب إن كان سيتجاوز الحد. لا يُرقّى النموذج تلقائيًا أبدًا. عند التوقف يعمل الديوان من سجلات المحاكاة.
      </div>
      <hr className="sep" />
      <div className="h3">تعديل الإعدادات</div>
      {!s.adminConfigurable ? (
        <div className="hint small">التعديل يحتاج رمز إدارة: أضف المتغير AI_ADMIN_CODE في إعدادات الخادم (Render → Environment).</div>
      ) : (
        <div className="col" style={{ gap: 6 }}>
          <label className="field">رمز الإدارة<input className="input" type="password" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" /></label>
          <label className="field">الحد الشهري بالدولار (حتى {s.ceilingUsd})<input className="input" type="number" min={0} max={s.ceilingUsd} step={0.5} value={limit} onChange={(e) => setLimit(e.target.value)} dir="ltr" /></label>
          <label className="field">النموذج
            <select className="input" value={model} onChange={(e) => setModel(e.target.value)}>
              {s.allowedModels.map((m) => <option key={m.id} value={m.id}>{m.label} — ${m.inputPerM}/${m.outputPerM}</option>)}
            </select>
          </label>
          <div className="row wrap" style={{ gap: 6 }}>
            <button className="btn primary small" disabled={!code} onClick={() => save({ limitUsd: Number(limit), model })}>حفظ</button>
            <button className="btn small" disabled={!code} onClick={() => save({ enabled: !s.enabled })}>{s.enabled ? 'إيقاف الذكاء الاصطناعي' : 'تشغيل الذكاء الاصطناعي'}</button>
          </div>
        </div>
      )}
    </Section>
  );
}

/** Talk-to button that opens a conversation sheet. */
export function useAiPersonaTitle() {
  const v = useView();
  return (persona: string) => {
    const [k, id] = persona.split(':');
    if (k === 'char') return v.court.find((c) => c.id === Number(id))?.full ?? 'محاور';
    if (k === 'monarch') return v.factions.find((f) => f.id === Number(id))?.ruler ?? 'عاهل';
    return 'كاتب الديوان';
  };
}
