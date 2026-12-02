// Shared adventures in the palace (القصر المشترك): invitations to answer,
// scenes where each crown plays its own part, proposals in a few taps, and the
// album of what the two crowns lived together. Nothing here changes the game
// by itself: every tap queues an order that the server validates and applies
// when the month resolves.

import '../styles/activities.css';
import { useState } from 'react';
import { toast } from '../store';
import { order } from '../net';
import { CommandBox, Section, Seg, Sheet, useView } from './common';
import { gold, num } from '../format';

type Kind = 'visit' | 'expedition' | 'hunt' | 'festival' | 'summit' | 'humanitarian' | 'trade' | 'gift' | 'ruins';

/** Mirrors the server's catalogue (src/sim/activities.ts ACTIVITY_INFO); the server is the authority. */
const KINDS: { kind: Kind; ar: string; glyph: string; desc: string; needsPlace: boolean; base: number; place: 'home' | 'crowns' | 'stricken' | 'any' | 'none' }[] = [
  { kind: 'visit', ar: 'زيارة ملكية', glyph: '🏰', desc: 'دعوة إلى عاصمتك: مأدبة وحديث وتفقّد للأحوال', needsPlace: false, base: 140, place: 'none' },
  { kind: 'festival', ar: 'احتفال مشترك', glyph: '🎉', desc: 'عيد عام أمام الناس يحضره التاجان', needsPlace: false, base: 170, place: 'none' },
  { kind: 'hunt', ar: 'رحلة صيد وفروسية', glyph: '🐎', desc: 'خيل وصقور في البرية، بلا بلاط ولا رسميات', needsPlace: true, base: 70, place: 'crowns' },
  { kind: 'expedition', ar: 'رحلة استكشاف', glyph: '🧭', desc: 'قافلة تجوب الطرق البعيدة؛ قد تعود بمعرفة جديدة', needsPlace: true, base: 160, place: 'any' },
  { kind: 'ruins', ar: 'رحلة إلى الأطلال', glyph: '🏺', desc: 'مدينة قديمة ونقوش وألغاز، وربما اكتشاف', needsPlace: true, base: 110, place: 'any' },
  { kind: 'summit', ar: 'قمة ملكية', glyph: '🤝', desc: 'لقاء رسمي لحسم ما بين المملكتين', needsPlace: false, base: 60, place: 'crowns' },
  { kind: 'trade', ar: 'قافلة تجارية مشتركة', glyph: '🐪', desc: 'قافلة بين العاصمتين تربط الأسواق', needsPlace: false, base: 110, place: 'none' },
  { kind: 'humanitarian', ar: 'بعثة إغاثة', glyph: '🌾', desc: 'حبوب وأطباء إلى إقليم منكوب', needsPlace: true, base: 220, place: 'stricken' },
  { kind: 'gift', ar: 'هدية ملكية', glyph: '🎁', desc: 'تصل عند نهاية الشهر دون حاجة إلى موافقة', needsPlace: false, base: 90, place: 'none' },
];
const HOSTED = new Set<Kind>(['visit', 'festival']);

/** A rough figure for the form only; the server computes the real one and shows it in the month's orders. */
function estimate(kind: Kind, scale: 'modest' | 'grand', priceLevel: number, treasury: number) {
  const k = KINDS.find((x) => x.kind === kind)!;
  const means = Math.min(2.5, Math.max(0.6, Math.sqrt(Math.max(200, treasury) / 3000)));
  const share = kind === 'gift' ? 1 : HOSTED.has(kind) ? 0.65 : 0.5;
  return Math.round(k.base * (scale === 'grand' ? 2.8 : 1) * (priceLevel || 1) * means * share);
}

function Glyph({ g }: { g: string }) {
  return <span className="act-glyph" aria-hidden>{g}</span>;
}

/** The same validated decree composer, with server-bound scene context. */
function WrittenSceneOrder({ a, invitation = false }: { a: any; invitation?: boolean }) {
  const v = useView();
  const [open, setOpen] = useState(false);
  return <>
    <button className="btn block" disabled={v.me.ready} onClick={() => setOpen(true)}>{invitation ? 'اكتب ردّك على الدعوة' : 'اتخذ قرارًا بكلماتك'}</button>
    <Sheet open={open} onClose={() => setOpen(false)} title={invitation ? 'ردّ مكتوب على الدعوة' : 'قرارك في ' + a.kindAr}>
      <CommandBox key={a.id + ':' + v.meta.turn} activityId={a.id} onDone={() => setOpen(false)} />
    </Sheet>
  </>;
}

/** A shared scene: the crown picks its own part; the other crown's pick stays hidden until it is over. */
export function ActivityScene({ a }: { a: any }) {
  const v = useView();
  const ready = v.me.ready;
  const pick = (choice: string) => {
    order({ t: 'activityChoice', id: a.id, choice });
    toast('سُجّل دورك في المشهد', 'good');
  };
  const partner = v.partner.title;
  const pf = partner.startsWith('الملكة');
  return (
    <section className="scene act-scene" aria-label={a.kindAr}>
      <div className={`scene-art act-art act-${a.kind}`} aria-hidden><span>{a.glyph}</span></div>
      <div className="scene-body">
        <div className="row between">
          <span className="scene-kicker">{a.status === 'invited' ? 'استعداد للمشهد' : 'مشهد مشترك'} · {a.town}</span>
          <span className="tag gold">{a.scale === 'grand' ? 'كبيرة' : 'متواضعة'}</span>
        </div>
        <h3 className="scene-title">{a.kindAr}{a.kind === 'inauguration' && a.note ? `: «${a.note}»` : ''}</h3>
        {a.note && a.kind !== 'inauguration' && <p className="act-note">«{a.note}»</p>}
        <p className="scene-text small muted">
          {a.role === 'host' ? 'أنت المضيف في هذا المشهد.' : a.role === 'guest' ? 'أنت الضيف في هذا المشهد.' : 'لكلٍّ من التاجين دوره.'} اختر ما تفعله أنت؛ ولن يعرف أحدكما اختيار الآخر حتى ينتهي المشهد عند نهاية الشهر.
        </p>
        {a.options.length > 0 && (
          <div className="scene-choices">
            {a.options.map((o: any) => (
              <button key={o.id} className={`choice ${a.myChoiceId === o.id ? 'on' : ''}`} disabled={ready} onClick={() => pick(o.id)} aria-pressed={a.myChoiceId === o.id}>
                <span className="choice-letter">{a.myChoiceId === o.id ? '✓' : '·'}</span>
                <span className="grow col" style={{ gap: 0, textAlign: 'start' }}>
                  <b>{o.label}</b>
                  <span className="small choice-desc">{o.desc}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        <WrittenSceneOrder a={a} />
        <div className="act-status small">
          <span className={a.myChoice ? 'good' : 'muted'}>{a.myChoice ? `دورك: ${a.myChoice}` : 'لم تختر دورك بعد'}</span>
          <span className={a.otherChose ? 'good' : 'muted'}>{a.otherChose ? `${pf ? 'اختارت' : 'اختار'} ${partner} ${pf ? 'دورها' : 'دوره'}` : `${partner} ${pf ? 'لم تختر' : 'لم يختر'} بعد`}</span>
        </div>
        <div className="faint small">حصتك من الكلفة نحو {gold(a.costMe)}. إن لم تختر، كان حضورك رسميًا متحفظًا.</div>
      </div>
    </section>
  );
}

function Invitation({ a }: { a: any }) {
  const v = useView();
  const ready = v.me.ready;
  const queued = v.me.orders.find((o) => o.action.t === 'activityRespond' && (o.action as any).id === a.id);
  return (
    <div className="act-invite">
      <Glyph g={a.glyph} />
      <div className="grow col" style={{ gap: 2, minWidth: 0 }}>
        <b>{a.byTitle} {a.byTitle.startsWith('الملكة') ? (a.kind === 'gift' ? 'ترسل إليك' : 'تدعوك إلى') : (a.kind === 'gift' ? 'يرسل إليك' : 'يدعوك إلى')} {a.kindAr}</b>
        <span className="small muted">{a.kind === 'trade' ? 'بين العاصمتين' : `في ${a.town}`} · {a.scale === 'grand' ? 'كبيرة' : 'متواضعة'} · حصتك نحو {gold(a.costMe)}</span>
        {a.note && <span className="act-note">«{a.note}»</span>}
        {queued ? (
          <span className="good small">✦ {(queued.action as any).accept ? 'قبلت؛ يبدأ المشهد عند نهاية الشهر' : 'اعتذرت'}</span>
        ) : (
          <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>
            <button className="btn primary small" disabled={ready} onClick={() => { order({ t: 'activityRespond', id: a.id, accept: true }); toast('قبلت الدعوة', 'good'); }}>قبول</button>
            <button className="btn small" disabled={ready} onClick={() => { order({ t: 'activityRespond', id: a.id, accept: false }); toast('اعتذرت عن الدعوة', 'info'); }}>اعتذار</button>
            <WrittenSceneOrder a={a} invitation />
          </div>
        )}
      </div>
    </div>
  );
}

function Propose() {
  const v = useView();
  const [kind, setKind] = useState<Kind | null>(null);
  const [scale, setScale] = useState<'modest' | 'grand'>('modest');
  const [place, setPlace] = useState<string>('');
  const [note, setNote] = useState('');
  const ready = v.me.ready;
  const mine = v.me.faction;
  const theirs = v.partner.faction;
  const k = KINDS.find((x) => x.kind === kind);
  const places = !k ? [] : v.provinces.filter((p) => p.terrain !== 'sea' && (
    k.place === 'crowns' ? p.owner === mine || p.owner === theirs
      : k.place === 'stricken' ? (p.famine || p.disease)
        : k.place === 'any' ? p.owner === mine || p.owner === theirs || p.vis !== 'far'
          : false));
  const atWar = v.wars.some((w: any) => w.mySide && ((w.attackers ?? []).includes(theirs) || (w.defenders ?? []).includes(theirs)));
  const blocked = (x: Kind) => atWar && !['summit', 'gift', 'humanitarian'].includes(x);
  const submit = () => {
    if (!k) return;
    order({ t: 'activityPropose', kind: k.kind, scale, place: place ? Number(place) : undefined, note: note.trim() || undefined });
    toast(k.kind === 'gift' ? 'أُعدّت الهدية؛ تصل عند نهاية الشهر' : `أُضيفت الدعوة إلى أوامر الشهر`, 'good');
    setKind(null);
    setNote('');
    setPlace('');
  };
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="act-kinds" role="list">
        {KINDS.map((x) => (
          <button key={x.kind} role="listitem" className={`act-kind ${kind === x.kind ? 'on' : ''}`} disabled={ready || blocked(x.kind)} onClick={() => { setKind(kind === x.kind ? null : x.kind); setPlace(''); }} aria-pressed={kind === x.kind}>
            <Glyph g={x.glyph} />
            <b>{x.ar}</b>
            <span className="small muted">{x.desc}</span>
          </button>
        ))}
      </div>
      {atWar && <div className="hint small">بين المملكتين حرب: تبقى القمة والهدية والإغاثة ممكنة.</div>}
      {k && (
        <div className="act-form">
          <div className="row between wrap" style={{ gap: 8 }}>
            <b>{k.glyph} {k.ar}</b>
            <span className="small muted">تقديريًا: حصتك نحو {gold(estimate(k.kind, scale, v.realm.priceLevel, v.realm.treasury))}</span>
          </div>
          <Seg value={scale} onChange={setScale} options={[['modest', 'متواضعة'], ['grand', 'كبيرة']]} />
          {k.needsPlace && (
            <label className="field small">المكان
              <select className="select" value={place} onChange={(e) => setPlace(e.target.value)}>
                <option value="">{k.place === 'stricken' ? 'أشد الأقاليم حاجة' : 'يختاره الديوان'}</option>
                {places.slice(0, 60).map((p) => <option key={p.id} value={p.id}>{p.town}{p.famine ? ' — جوع' : ''}{p.disease ? ' — وباء' : ''}</option>)}
              </select>
            </label>
          )}
          {k.place === 'stricken' && !places.length && <div className="small muted">لا نعلم الآن إقليمًا منكوبًا؛ قد يرفض الديوان البعثة.</div>}
          <label className="field small">بكلماتك (اختياري)
            <input className="input" value={note} maxLength={300} placeholder={k.kind === 'gift' ? 'مثلًا: جواد عربي أصيل' : 'رسالة قصيرة مع الدعوة'} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button className="btn primary block" disabled={ready} onClick={submit}>{k.kind === 'gift' ? 'أرسل الهدية' : `أرسل الدعوة إلى ${v.partner.title}`}</button>
          <div className="faint small">{k.kind === 'gift' ? 'تُدفع من خزينتك عند نهاية الشهر.' : `لا يُدفع شيء حتى يقبل ${v.partner.title}. بعد القبول يختار كلٌّ منكما دوره في المشهد.`}</div>
        </div>
      )}
    </div>
  );
}

function Album({ list }: { list: any[] }) {
  if (!list.length) return <div className="faint small">لم يعش التاجان مغامرة مشتركة بعد.</div>;
  return (
    <div className="act-album">
      {list.map((a) => (
        <article key={a.id} className={`act-memory ${a.outcome?.tone ?? ''}`}>
          <div className="row between" style={{ gap: 8 }}>
            <span className="row" style={{ gap: 6 }}><Glyph g={a.glyph} /><b>{a.kindAr}</b></span>
            <span className="faint small">{a.sceneDate ?? a.date}</span>
          </div>
          {a.status === 'done' ? (
            <>
              <p className="prose act-story">{a.outcome?.text}</p>
              {a.outcome?.effects?.length > 0 && (
                <div className="row wrap" style={{ gap: 5 }}>{a.outcome.effects.map((x: string, i: number) => <span key={i} className="tag">{x}</span>)}</div>
              )}
              <div className="faint small">دورك: {a.myChoice ?? '—'} · دور الآخر: {a.otherChoice ?? '—'}{a.costMe ? ` · دفعت ${gold(a.costMe)}` : ''}</div>
            </>
          ) : (
            <div className="small muted">{a.statusAr}</div>
          )}
        </article>
      ))}
    </div>
  );
}

/** Everything the two crowns do together, in one panel. */
export function ActivitiesPanel() {
  const v = useView();
  const list: any[] = v.activities ?? [];
  const invites = list.filter((a) => a.needsMyResponse);
  const myPending = list.filter((a) => a.status === 'invited' && a.mine);
  const scenes = list.filter((a) => a.status === 'scene');
  const answered = list.filter((a) => a.status === 'invited' && !a.mine && !a.needsMyResponse);
  const past = list.filter((a) => !['invited', 'scheduled', 'scene'].includes(a.status));
  const exile = v.realm.status === 'exile';
  const partnerGone = v.partner.defeated;
  return (
    <div className="activities">
      {invites.length > 0 && (
        <Section title={<span>تنتظر ردّك <span className="count">{num(invites.length)}</span></span>}>
          <div className="list">{invites.map((a) => <Invitation key={a.id} a={a} />)}</div>
        </Section>
      )}
      {[...scenes, ...answered].map((a) => <ActivityScene key={a.id} a={a} />)}
      {myPending.length > 0 && (
        <Section title="دعواتك">
          <div className="list">
            {myPending.map((a) => (
              <div key={a.id} className="act-invite">
                <Glyph g={a.glyph} />
                <div className="grow col" style={{ gap: 2 }}>
                  <b>{a.kindAr} {a.kind === 'trade' ? '' : `في ${a.town}`}</b>
                  <span className="small muted">بانتظار رد {v.partner.title} · أُرسلت {a.date}</span>
                  {a.options.length > 0 && (
                    <details className="fold">
                      <summary className="small">اختر دورك مسبقًا {a.myChoice ? `(${a.myChoice})` : ''}</summary>
                      <div className="scene-choices" style={{ marginTop: 6 }}>
                        {a.options.map((o: any) => (
                          <button key={o.id} className={`choice ${a.myChoiceId === o.id ? 'on' : ''}`} disabled={v.me.ready} onClick={() => {
                            order({ t: 'activityChoice', id: a.id, choice: o.id });
                          }}>
                            <span className="choice-letter">{a.myChoiceId === o.id ? '✓' : '·'}</span>
                            <span className="grow col" style={{ gap: 0, textAlign: 'start' }}><b>{o.label}</b><span className="small choice-desc">{o.desc}</span></span>
                          </button>
                        ))}
                      </div>
                      <WrittenSceneOrder a={a} />
                    </details>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}
      {!exile && !partnerGone && (
        <Section title="اقترح مغامرة مشتركة">
          <Propose />
        </Section>
      )}
      <Section title="ذكريات مشتركة">
        <Album list={past} />
      </Section>
    </div>
  );
}
