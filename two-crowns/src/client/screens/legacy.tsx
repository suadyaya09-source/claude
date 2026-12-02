// «الإرث»: what history will remember of the two crowns — titles earned from
// real accomplishments (and shames the record justifies), what was built, the
// people who mattered, shared memories, and «كتاب التاريخ», the whole story of
// the campaign assembled from its monthly chapters.

import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store';
import { loadChapters } from '../net';
import { Section, useView } from '../ui/common';
import { Portrait } from '../ui/art';
import { num, seatTitle } from '../format';
import '../styles/legacy.css';

const END_AR: Record<string, string> = { time: 'انقضى زمن الحملة', bothFallen: 'سقط العرشان', fallen: 'سقط العرش', noHeir: 'مات العاهل بلا وريث', conquest: 'غُزيت المملكة', exileForgotten: 'نسي الناس العرش المنفي', exileEnded: 'طال المنفى حتى انطفأ الأمل', revolution: 'أطاحت الثورة بالحكم', restoration: 'انتهى عهد المغتصب' };

export function Legacy() {
  const v = useView();
  const [book, setBook] = useState(false);
  const titles = v.legacy.titles;
  const glory = titles.filter((t) => t.tone === 'glory');
  const shame = titles.filter((t) => t.tone === 'shame');
  const built = v.customs.filter((c) => c.status === 'active' && (c.mineFounded || c.joint));
  const achieved = v.ambitions.filter((a) => a.achieved);
  const people = useMemo(
    () => v.court.filter((c) => (c.bio?.length ?? 0) >= 2 || c.origin).sort((a, b) => (b.bio?.length ?? 0) - (a.bio?.length ?? 0)).slice(0, 8),
    [v.court],
  );
  const moments = v.bilateral.moments.slice(-12).reverse();
  const whose = (s: string) => (s === 'both' ? 'التاجان' : seatTitle(s));
  return (
    <div className="legacy">
      <div className="screen-title"><h1 className="h1">الإرث</h1></div>
      <section className="legacy-hero parchment">
        <div className="lg-kicker">ما سيذكره التاريخ</div>
        {titles.length === 0 ? (
          <p className="prose" style={{ margin: 0 }}>لم يكتب التاريخ لقبًا بعد. الألقاب لا تُمنح: تُكسب بما يجري فعلًا — نهضة تُبنى، حرب تُصدّ، سلام يدوم — وقد يحفظ التاريخ الأخطاء أيضًا.</p>
        ) : (
          <div className="lg-titles">
            {glory.map((t) => (
              <div key={t.key} className={`lg-title glory ${t.seat === v.me.seat || t.seat === 'both' ? 'mine' : ''}`}>
                <div className="lg-name">«{t.title}»</div>
                <div className="lg-reason">{t.reason}</div>
                <div className="lg-meta">{whose(t.seat)} · {t.date}</div>
              </div>
            ))}
            {shame.map((t) => (
              <div key={t.key} className="lg-title shame">
                <div className="lg-name">«{t.title}»</div>
                <div className="lg-reason">{t.reason}</div>
                <div className="lg-meta">{whose(t.seat)} · {t.date}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      {(built.length > 0 || achieved.length > 0) && (
        <Section title="ما أُنجز">
          <div className="list">
            {achieved.map((a) => (
              <div key={`a${a.id}`} className="item amb-won"><span aria-hidden>✦</span><span className="grow small">تحقق طموح «{a.text}»{a.shared ? ' المشترك' : ''} في {a.achieved}</span></div>
            ))}
            {built.map((c) => (
              <div key={`c${c.id}`} className="item"><span aria-hidden>▦</span><span className="grow small">«{c.name}» — {c.kindAr} {c.categoryAr} في {c.town}، منذ {c.founded}{c.graduates ? ` · ${num(c.graduates)} متخرّج` : ''}</span></div>
            ))}
          </div>
        </Section>
      )}

      {people.length > 0 && (
        <Section title="رجال العهد ونساؤه">
          <div className="lg-people">
            {people.map((c) => (
              <div key={c.id} className="lg-person">
                <Portrait seed={c.portrait} gender={c.gender} role={c.role} size={48} age={c.age} dead={!c.alive} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <b>{c.name}</b>
                  <div className="faint">{c.origin ? `من «${c.origin}» · ` : ''}{c.bio?.length ? c.bio[c.bio.length - 1].text : c.full}</div>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {moments.length > 0 && (
        <Section title="ذكريات مشتركة">
          <div className="col" style={{ gap: 0 }}>
            {moments.map((m: any, i: number) => (
              <div key={i} className="chronicle-entry gold"><div className="when">{m.date}</div><div className="prose" style={{ fontSize: '1.02rem' }}>{m.text}</div></div>
            ))}
          </div>
        </Section>
      )}

      <Section title="كتاب التاريخ" extra={!book ? <button className="btn small" onClick={() => setBook(true)}>افتح الكتاب</button> : undefined}>
        {!book ? <div className="faint small">الحكاية كاملة من أول شهر، مجموعة من فصولها، كما وقعت.</div> : <HistoryBook />}
      </Section>
    </div>
  );
}

/** The whole campaign as one book: preface (titles), then every chapter in order, then the end if it came. */
function HistoryBook() {
  const v = useView();
  const chapters = useApp((s) => s.chapters);
  const st = useApp((s) => s.chaptersState);
  const conn = useApp((s) => s.conn);
  useEffect(() => {
    if (conn !== 'open') return;
    if (st === 'idle') loadChapters();
    else if (st === 'loaded' && chapters.length) loadChapters(chapters[chapters.length - 1].turn);
  }, [st, conn, chapters.length]);
  const ordered = useMemo(() => chapters.slice().sort((a, b) => a.turn - b.turn), [chapters]);
  const titles = v.legacy.titles;
  return (
    <article className="lg-book">
      <header className="lg-book-head">
        <div className="lg-kicker">كتاب التاريخ</div>
        <h2 className="lg-book-title">{v.realm.name} و{v.factions[v.partner.faction]?.name ?? ''}</h2>
        <div className="faint">{ordered.length ? `من ${ordered[0].date} إلى ${ordered[ordered.length - 1].date}` : v.meta.date} · {num(ordered.length)} فصلًا</div>
      </header>
      {titles.length > 0 && (
        <section className="lg-preface">
          <h3 className="ch-h">تقدمة</h3>
          <p>{titles.map((t) => `«${t.title}» (${t.date})`).join('، ')}.</p>
        </section>
      )}
      {st !== 'end' && <div className="row muted small"><div className="spinner small" /> تُجمع الفصول…</div>}
      {ordered.map((ch) => (
        <section key={ch.turn} className="lg-chapter">
          <h3 className="lg-ch-title"><span className="ch-num">{num(ch.number)}</span> {ch.title} <span className="faint">· {ch.date}</span></h3>
          {ch.reconstructed && <div className="faint small">أُعيد بناؤه من سجل الأحداث المحفوظ.</div>}
          {ch.sections.filter((s) => s.key !== 'world').map((s) => (
            <p key={s.key} className="lg-para">{s.items.map((i) => i.text).join(' ')}</p>
          ))}
        </section>
      ))}
      {v.meta.over && v.end && (
        <section className="lg-epilogue">
          <h3 className="ch-h">خاتمة</h3>
          <p>{END_AR[v.end.reason] ?? v.end.reason} بعد {num(v.end.years)} سنة.</p>
          {(v.end.realms ?? []).map((r: any) => (
            <p key={r.seat}><b>{r.title} — {r.name}:</b> {r.alive && !r.defeated ? `بقي العرش قائمًا يحكم ${num(r.provinces)} أقاليم.` : 'سقط العرش.'}{r.causes?.length ? ` ${r.causes.join('؛ ')}.` : ''}</p>
          ))}
        </section>
      )}
    </article>
  );
}
