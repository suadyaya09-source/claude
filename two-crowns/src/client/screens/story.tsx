// «حكاية العرش» and «سجل التاريخ»: the crown's story as it really happened.
// Chapters are built by the server from simulated events only (and only those
// this crown may know); the historian's prose is optional AI writing over the
// same facts. Pending decisions are played as scenes, with «اتخاذ قرار آخر» for
// any answer the ruler wants to write.

import { useEffect, useMemo, useState } from 'react';
import { go, setState, useApp, toast, type Chapter } from '../store';
import { chapterProse, decideCustom, loadChapters, order } from '../net';
import { Section, Seg, Sheet, Stat, useView } from '../ui/common';
import { Portrait } from '../ui/art';
import { num, sign, seatTitle, TREATY_AR } from '../format';
import { NOTE_AR } from '../ui/ai';

export const INTENSITY: Record<string, { ar: string; tone: string }> = {
  calm: { ar: 'شهر هادئ', tone: 'good' },
  notable: { ar: 'شهر حافل', tone: 'gold' },
  tense: { ar: 'شهر متوتر', tone: 'warn' },
  crisis: { ar: 'شهر أزمة', tone: 'bad' },
  war: { ar: 'شهر حرب', tone: 'grave' },
};

function useChapters() {
  const conn = useApp((s) => s.conn);
  const st = useApp((s) => s.chaptersState);
  const chapters = useApp((s) => s.chapters);
  useEffect(() => {
    if (conn === 'open' && st === 'idle') loadChapters();
  }, [conn, st]);
  return { chapters, state: st };
}

export function Story() {
  const v = useView();
  const { chapters, state } = useChapters();
  const [open, setOpen] = useState<number | null>(null);
  const current = chapters.find((c) => c.turn === open) ?? chapters[0];
  return (
    <div>
      <div className="screen-title"><h1 className="h1">حكاية العرش</h1></div>
      {v.decisions.length > 0 && (
        <section style={{ marginBottom: 16 }}>
          <div className="ornament" style={{ marginBottom: 10 }}>مشاهد تنتظر قرارك</div>
          {v.decisions.map((d) => <DecisionScene key={d.id} d={d} />)}
        </section>
      )}
      {state === 'loading' && !chapters.length && <div className="row muted"><div className="spinner" /> تُفتح صحائف الحكاية…</div>}
      {state !== 'loading' && !chapters.length && (
        <div className="empty-state">
          <div className="empty-mark" aria-hidden>❦</div>
          <div className="title" style={{ fontSize: '1.3rem' }}>لم يُكتب الفصل الأول بعد</div>
          <p className="muted">عند نهاية كل شهر يُكتب فصل من حكاية عرشك مما جرى فعلًا: قراراتك وعواقبها، والناس، والحروب، وما بينك وبين التاج الآخر.</p>
        </div>
      )}
      {current && <ChapterReader ch={current} />}
      {chapters.length > 1 && (
        <Section title="فصول سابقة">
          <div className="list">
            {chapters.filter((c) => c.turn !== current?.turn).map((c) => (
              <button key={c.turn} className="chapter-row" onClick={() => { setOpen(c.turn); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                <span className="ch-num">{num(c.number)}</span>
                <span className="grow col" style={{ gap: 0, textAlign: 'start' }}>
                  <b>{c.title}</b>
                  <span className="faint">{c.date}</span>
                </span>
                <span className={`tag ${INTENSITY[c.intensity]?.tone ?? ''}`}>{INTENSITY[c.intensity]?.ar}</span>
              </button>
            ))}
          </div>
          {state !== 'end' && (
            <button className="btn small block" style={{ marginTop: 10 }} disabled={state === 'loading'} onClick={() => loadChapters(chapters[chapters.length - 1].turn)}>
              {state === 'loading' ? 'يُحمَّل…' : 'فصول أقدم'}
            </button>
          )}
        </Section>
      )}
    </div>
  );
}

export function ChapterReader({ ch, compact = false }: { ch: Chapter; compact?: boolean }) {
  const ai = useApp((s) => s.aiAssist);
  const prose = useApp((s) => s.prose[ch.turn]);
  const it = INTENSITY[ch.intensity] ?? INTENSITY.calm;
  const sections = compact ? ch.sections.filter((s) => s.key !== 'world').map((s) => ({ ...s, items: s.items.slice(0, 3) })) : ch.sections;
  return (
    <article className={`chapter ${ch.intensity}`}>
      <header className="chapter-head">
        <div className="ch-kicker">الفصل {num(ch.number)} · {ch.date}</div>
        <h2 className="ch-title">{ch.title}</h2>
        <span className={`tag ${it.tone}`}>{it.ar}</span>
      </header>
      {ch.reconstructed && <div className="faint small center" style={{ marginBottom: 8 }}>أُعيد بناء هذا الفصل من سجل الأحداث المحفوظ للحملة.</div>}
      {!compact && (
        <div className="ch-figures">
          <Stat k="الخزينة" v={num(ch.figures.treasury)} d={<span className={ch.figures.net >= 0 ? 'good' : 'bad'}>{sign(Math.round(ch.figures.net))} شهريًا</span>} />
          <Stat k="الجيش" v={num(ch.figures.army)} />
          <Stat k="الاستقرار" v={num(ch.figures.stability)} />
          <Stat k="الغذاء" v={`${num(ch.figures.foodMonths)} شهر`} />
        </div>
      )}
      {prose?.text && (
        <div className="ch-prose prose">
          {prose.text.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}
          <div className="faint small">{prose.via === 'ai' || prose.via === 'cache' ? 'بقلم مؤرخ البلاط — من وقائع هذا الشهر وحدها' : 'من سجلات الديوان'}</div>
        </div>
      )}
      {sections.map((s) => (
        <section key={s.key} className={`ch-sec ${s.key}`}>
          <h3 className="ch-h">{s.heading}</h3>
          {s.items.map((i) => (
            <div key={i.id} className={`ch-item ${i.tone}`}>
              <div>{i.text}</div>
              {i.because && <div className="ch-because">↩ عاقبةُ ما جرى في {i.because.date}: {i.because.text}</div>}
            </div>
          ))}
        </section>
      ))}
      {!compact && ch.arcs.length > 0 && (
        <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
          <span className="faint small">خيوط الحكاية:</span>
          {ch.arcs.map((a) => <span key={a.id} className="tag">{a.title}</span>)}
        </div>
      )}
      {!compact && !prose?.text && (
        <div className="row wrap" style={{ marginTop: 12 }}>
          <button className="btn small" disabled={prose?.pending || !ai} onClick={() => chapterProse(ch.turn)}>
            {prose?.pending ? 'يكتب المؤرخ…' : 'اروِ الفصل بقلم مؤرخ البلاط'}
          </button>
          {!ai && <span className="faint small">الرواية الأدبية تحتاج الذكاء الاصطناعي؛ الوقائع أعلاه كاملة.</span>}
          {prose && !prose.pending && !prose.text && <span className="faint small">{NOTE_AR[prose.note ?? 'error'] ?? 'تعذّرت الكتابة الآن.'}</span>}
        </div>
      )}
    </article>
  );
}

/** A pending decision, played as a scene: the given choices, or another decision in the ruler's own words. */
export function DecisionScene({ d }: { d: any }) {
  const v = useView();
  const brief = v.decisionBriefs?.[d.id];
  const [custom, setCustom] = useState(false);
  const [text, setText] = useState('');
  const [rid, setRid] = useState<string | null>(null);
  const r = useApp((s) => (rid ? s.interps[rid] : undefined));
  const queued = v.me.orders.find((o) => o.action.t === 'decide' && (o.action as any).decisionId === d.id);
  const chosen = queued ? d.options.find((o: any) => o.id === (queued.action as any).option) : null;
  return (
    <section className={`scene ${d.urgent ? 'urgent' : ''}`}>
      <div className="scene-art" aria-hidden />
      <div className="scene-body">
        <div className="row between">
          <span className="scene-kicker">{d.urgent ? 'مشهد عاجل' : 'مشهد من البلاط'}</span>
          {d.urgent && <span className="tag grave">عاجل</span>}
        </div>
        <h3 className="scene-title">{d.title}</h3>
        <p className="prose scene-text">{d.body || (d.template === 'callToArms' ? 'حليف لنا دخل حربًا ويطلب نصرتنا بموجب العهد.' : '')}</p>
        {brief?.why && <p className="scene-why"><b>لماذا يهم:</b> {brief.why}</p>}
        {brief && brief.council.length > 0 && (
          <div className="scene-council">
            {brief.council.map((c, i) => (
              <div key={i} className="council-say">
                {c.portrait !== undefined && <Portrait seed={c.portrait} gender={c.gender ?? 'm'} role="minister" size={34} />}
                <span className="grow small"><b>{c.portfolio} {c.name}</b> {c.gender === 'f' ? 'توصي' : 'يوصي'} بـ«{c.option}» — <span className="muted">{c.reason}</span></span>
              </div>
            ))}
            {brief.council.length > 1 && brief.council[0].option !== brief.council[1].option && <div className="faint small">المجلس منقسم؛ القرار لك.</div>}
          </div>
        )}
        {brief && (brief.risks.length > 0 || brief.unknown.length > 0) && (
          <details className="fold scene-more">
            <summary className="small">المخاطر وما لا نعلمه</summary>
            {brief.risks.map((r, i) => <div key={`r${i}`} className="small bad">• {r}</div>)}
            {brief.unknown.map((r, i) => <div key={`u${i}`} className="small muted">؟ {r}</div>)}
          </details>
        )}
        {queued && <div className="scene-chosen">✦ قرارك: «{chosen?.label ?? 'قرار خاص'}» — يُنفَّذ عند انتهاء الشهر</div>}
        {!queued && (
          <div className="scene-choices">
            {d.options.map((o: any, i: number) => (
              <button key={o.id} className="choice" disabled={v.me.ready} onClick={() => { order({ t: 'decide', decisionId: d.id, option: o.id }); toast('سُجّل القرار', 'good'); }}>
                <span className="choice-letter">{['أ', 'ب', 'ج', 'د', 'هـ'][i]}</span>
                <span className="grow col" style={{ gap: 0, textAlign: 'start' }}>
                  <b>{o.label}</b>
                  {o.desc && <span className="small choice-desc">{o.desc}</span>}
                </span>
              </button>
            ))}
            <button className={`choice other ${custom ? 'on' : ''}`} disabled={v.me.ready} onClick={() => setCustom(!custom)}>
              <span className="choice-letter">✎</span>
              <span className="grow" style={{ textAlign: 'start' }}><b>اتخاذ قرار آخر</b></span>
            </button>
          </div>
        )}
        {!queued && custom && (
          <div className="col" style={{ marginTop: 10 }}>
            <textarea className="textarea" style={{ minHeight: 84 }} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="اكتب قرارك بكلماتك… مثلًا: نرفض المطلب، ونطلب وساطة الجيران، ونرسل ٣٠٠٠ دينار لتعزيز الحدود" />
            <button className="btn small" disabled={!text.trim()} onClick={() => setRid(decideCustom(d.id, text.trim()))}>عرض على الديوان</button>
            {rid && !r && <div className="row muted small"><div className="spinner" /> يقرأ الديوان قرارك…</div>}
            {r && (
              <div className="col" style={{ gap: 6 }}>
                {r.understood.map((u, i) => <div key={i} className="small good">✦ {u}</div>)}
                {r.rejected.map((u, i) => <div key={i} className="small bad">✕ {u}</div>)}
                {r.previews.filter((p) => p.ok).map((p, i) => <div key={`p${i}`} className="small muted">• {p.msg}</div>)}
                {r.previews.some((p) => p.ok) && (
                  <button className="btn primary small" onClick={() => { for (const p of r.previews) if (p.ok) order(p.action); toast('سُجّل قرارك', 'good'); }}>اعتماد هذا القرار</button>
                )}
              </div>
            )}
          </div>
        )}
        <div className="faint small" style={{ marginTop: 8 }}>إن لم يُتخذ قرار قبل انقضاء الأجل، تمضي الأمور على حالها.</div>
      </div>
    </section>
  );
}

/** Shown once after a month resolves: the opening of the new chapter. */
export function FreshChapter() {
  const ch = useApp((s) => s.freshChapter);
  const cine = useApp((s) => s.cine.length);
  if (!ch || cine) return null;
  const close = () => setState({ freshChapter: null });
  return (
    <Sheet open onClose={close} title={<span>فصل جديد من حكاية العرش</span>}>
      <ChapterReader ch={ch} compact />
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn primary grow" onClick={() => { close(); go('story'); }}>اقرأ الفصل كاملًا</button>
        <button className="btn" onClick={close}>لاحقًا</button>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- the archive

type ArchiveTab = 'timeline' | 'chapters' | 'decisions' | 'people' | 'creations' | 'wars' | 'crowns';
const WAR_TYPES = ['battle', 'war.declared', 'peace', 'occupation', 'capital.fallen', 'siege.start', 'war.ended', 'coalition'];
const TREATY_TYPES = /^(treaty|proposal\.accepted|alliance|union|federation|marriage)/;

export function Archive() {
  const v = useView();
  const { chapters } = useChapters();
  const [tab, setTab] = useState<ArchiveTab>('timeline');
  const [q, setQ] = useState('');
  const [person, setPerson] = useState<number | null>(null);
  const norm = (s: string) => s.replace(/[إأآا]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[ًٌٍَُِّْـ]/g, '');
  const nq = norm(q.trim());
  const match = (s: string | null | undefined) => !nq || (!!s && norm(s).includes(nq));
  const timeline = useMemo(() => v.chronicle.filter((c) => c.type !== 'order.result').slice().reverse(), [v.chronicle]);
  const decisions = useMemo(() => v.chronicle.filter((c) => c.type === 'order.result' || c.type.startsWith('decision')).slice().reverse(), [v.chronicle]);
  const people = [...v.court, ...v.foreignRulers].filter((c) => (c.bio?.length ?? 0) > 0 || c.faction === v.me.faction);
  const years = Math.max(0, Math.round((v.meta.turn - 1) / 12 * 10) / 10);
  const battles = v.chronicle.filter((c) => c.type === 'battle' && c.factions.includes(v.me.faction)).length;
  const founded = v.customs.filter((c) => c.mineFounded).length;
  const sel = person === null ? undefined : people.find((c) => c.id === person);
  return (
    <div>
      <div className="screen-title"><h1 className="h1">سجل التاريخ</h1></div>
      <section className="panel gilded" style={{ marginBottom: 12 }}>
        <div className="title" style={{ fontSize: '1.2rem' }}>حساب العهد حتى الآن</div>
        <div className="grid3" style={{ marginTop: 8 }}>
          <Stat k="سنوات الحكم" v={num(years)} />
          <Stat k="فصول الحكاية" v={num(chapters[0]?.number ?? 0)} />
          <Stat k="ما أسسه العرش" v={num(founded)} />
          <Stat k="معارك خاضتها المملكة" v={num(battles)} />
          <Stat k="رسائل بين التاجين" v={num(v.bilateral.letters.length)} />
          <Stat k="لحظات مشتركة" v={num(v.bilateral.moments.length)} />
        </div>
        {v.meta.over && <button className="btn small" style={{ marginTop: 10 }} onClick={() => go('end')}>التقرير الختامي للحملة</button>}
      </section>
      <input className="input" type="search" placeholder="ابحث في التاريخ: اسم، مكان، حدث…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في سجل التاريخ" />
      <div style={{ margin: '10px 0' }}>
        <Seg value={tab} onChange={setTab} options={[['timeline', 'الخط الزمني'], ['chapters', 'الفصول'], ['decisions', 'القرارات'], ['people', 'الشخصيات'], ['creations', 'المؤسسات'], ['wars', 'الحروب والمعاهدات'], ['crowns', 'بين التاجين']]} />
      </div>
      {tab === 'timeline' && (
        <div className="col" style={{ gap: 0 }}>
          {timeline.filter((c) => match(c.text) || match(c.date)).slice(0, 300).map((c) => (
            <div key={c.id} className={`chronicle-entry ${c.tone}`}><div className="when">{c.date}</div><div className={c.important ? '' : 'small'}>{c.text}</div></div>
          ))}
          <div className="faint small" style={{ marginTop: 8 }}>يحفظ السجل آخر ما تعرفه المملكة من حوادث؛ وفصول الحكاية تحفظ كل شهر مضى.</div>
        </div>
      )}
      {tab === 'chapters' && (
        <div className="list">
          {chapters.filter((c) => match(c.title) || c.sections.some((s) => s.items.some((i) => match(i.text)))).map((c) => (
            <button key={c.turn} className="chapter-row" onClick={() => go('story')}>
              <span className="ch-num">{num(c.number)}</span>
              <span className="grow col" style={{ gap: 0, textAlign: 'start' }}><b>{c.title}</b><span className="faint">{c.date}</span></span>
              <span className={`tag ${INTENSITY[c.intensity]?.tone ?? ''}`}>{INTENSITY[c.intensity]?.ar}</span>
            </button>
          ))}
          {!chapters.length && <div className="empty">لا فصول بعد.</div>}
        </div>
      )}
      {tab === 'decisions' && (
        <div className="col" style={{ gap: 0 }}>
          {v.decisionsDone.filter((d) => match(d.title) || match(d.option)).slice().reverse().map((d) => (
            <div key={`d${d.id}`} className="chronicle-entry gold"><div className="when">{d.day}</div><div><b>{d.title}</b> — {d.option}</div></div>
          ))}
          {decisions.filter((c) => match(c.text)).slice(0, 200).map((c) => (
            <div key={c.id} className={`chronicle-entry ${c.tone}`}><div className="when">{c.date}</div><div className="small">{c.text}</div></div>
          ))}
        </div>
      )}
      {tab === 'people' && (
        <div className="list">
          {people.filter((c) => match(c.name) || (c.bio ?? []).some((b) => match(b.text))).map((c) => (
            <button key={c.id} className="person-row" onClick={() => setPerson(c.id)}>
              <Portrait seed={c.portrait} gender={c.gender} role={c.role} size={44} age={c.age} dead={!c.alive} />
              <span className="grow col" style={{ gap: 0, textAlign: 'start' }}>
                <b>{c.name}</b>
                <span className="faint">{c.bio?.length ? c.bio[c.bio.length - 1].text : c.full}</span>
              </span>
              {c.origin && <span className="tag emerald">من {c.origin}</span>}
            </button>
          ))}
        </div>
      )}
      {tab === 'creations' && (
        <div className="list">
          {v.customs.filter((c) => match(c.name) || match(c.town)).map((c) => (
            <section key={c.id} className="panel">
              <div className="row between"><b>{c.name}</b><span className="tag">{c.statusAr}</span></div>
              <div className="faint">{c.kindAr} {c.categoryAr} · {c.town} · تأسس {c.founded}</div>
              <div className="col" style={{ gap: 0, marginTop: 6 }}>
                {c.history.slice(-6).reverse().map((h: any, i: number) => <div key={i} className="small"><span className="faint">{h.date}: </span>{h.text}</div>)}
              </div>
            </section>
          ))}
          {!v.customs.length && <div className="empty">لم يؤسس العرش شيئًا بعد. <button className="btn small" onClick={() => go('projects')}>المشاريع</button></div>}
        </div>
      )}
      {tab === 'wars' && (
        <div className="col">
          {v.wars.length > 0 && (
            <Section title="حروب قائمة">
              {v.wars.map((w: any) => <div key={w.id} className="small">⚔ {w.name} <span className="faint">منذ {w.start}</span></div>)}
            </Section>
          )}
          {v.bilateral.treaties.length > 0 && (
            <Section title="عهود مع التاج الآخر">
              <div className="row wrap" style={{ gap: 6 }}>{v.bilateral.treaties.map((t: string) => <span key={t} className="tag gold">{TREATY_AR[t] ?? t}</span>)}</div>
            </Section>
          )}
          <div className="col" style={{ gap: 0 }}>
            {timeline.filter((c) => (WAR_TYPES.includes(c.type) || TREATY_TYPES.test(c.type)) && match(c.text)).slice(0, 200).map((c) => (
              <div key={c.id} className={`chronicle-entry ${c.tone}`}><div className="when">{c.date}</div><div className="small">{c.text}</div></div>
            ))}
          </div>
        </div>
      )}
      {tab === 'crowns' && (
        <div className="col" style={{ gap: 0 }}>
          <div className="faint small" style={{ marginBottom: 8 }}>ما سجّلته الحوليات بين {seatTitle(v.me.seat)} و{seatTitle(v.partner.seat)}. الرسائل الخاصة تبقى في المراسلات.</div>
          {v.bilateral.moments.filter((m: any) => match(m.text)).slice().reverse().map((m: any, i: number) => (
            <div key={i} className="chronicle-entry gold"><div className="when">{m.date}</div><div className="prose" style={{ fontSize: '1.02rem' }}>{m.text}</div></div>
          ))}
          {!v.bilateral.moments.length && <div className="empty">لا لحظات مشتركة بعد.</div>}
        </div>
      )}
      {sel && (
        <Sheet open onClose={() => setPerson(null)} title={sel.name}>
          <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
            <Portrait seed={sel.portrait} gender={sel.gender} role={sel.role} size={72} age={sel.age} dead={!sel.alive} />
            <div className="grow">
              <div className="muted">{sel.full}</div>
              <div className="faint">{num(sel.age)} سنة{!sel.alive ? ` · ${sel.gender === 'f' ? 'توفيت' : 'توفي'} ${sel.died}` : ''}</div>
              {sel.origin && <div className="small" style={{ marginTop: 4 }}>{sel.gender === 'f' ? 'تخرّجت' : 'تخرّج'} في «{sel.origin}».</div>}
            </div>
          </div>
          <hr className="sep" />
          <div className="pc-h">السيرة كما سجّلتها الحوليات</div>
          {(sel.bio ?? []).slice().reverse().map((b, i) => <div key={i} className="chronicle-entry"><div className="when">{b.date}</div><div className="small">{b.text}</div></div>)}
          {!(sel.bio ?? []).length && <div className="faint">لم تسجّل الحوليات بعد شيئًا من هذه السيرة.</div>}
        </Sheet>
      )}
    </div>
  );
}
