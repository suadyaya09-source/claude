// «القصر المشترك»: the space that belongs to Saud and Lina — what waits for
// both of them, their shared adventures, private letters, shared ambitions,
// gifts, and the album of what they lived through together. Nothing here is
// decorative: every adventure and agreement goes through the simulation, and
// consequential shared actions need both crowns' approval.

import { useState } from 'react';
import { go } from '../store';
import { KingdomCity } from '../ui/CityView';
import { ProjectSheet } from './projects';
import { MysteriesPanel } from '../ui/mysteries';
import { Meter, Section, useView } from '../ui/common';
import { Portrait, RoyalFlag } from '../ui/art';
import { num, TREATY_AR } from '../format';
import { FastForwardCard } from './home';
import { Legacy } from './legacy';
import { AmbitionsPanel } from '../ui/ambitions';
import { ActivitiesPanel } from '../ui/activities';

export function Palace() {
  const v = useView();
  const B = v.bilateral;
  const me = v.realm.ruler;
  const them = B.partnerRuler;
  const letters = (B.letters as any[]).filter((l) => l.kind !== 'system').slice(-3).reverse();
  const unread = (B.letters as any[]).filter((l) => l.to === v.me.seat && !l.read).length;
  return (
    <div className="palace">
      <section className="palace-hero">
        <div className="pal-crown">
          {me && <Portrait seed={me.portrait} gender={me.gender} role="ruler" size={72} age={me.age} />}
          <span className="pal-name">{v.me.title}</span>
        </div>
        <div className="pal-bond">
          <div className="pal-title">القصر المشترك</div>
          <div className="pal-meter"><span>المودّة</span><Meter value={B.bond} /><b className="num">{num(B.bond)}</b></div>
          <div className="pal-meter"><span>الثقة</span><Meter value={B.trust} /><b className="num">{num(B.trust)}</b></div>
        </div>
        <div className="pal-crown">
          {them && <Portrait seed={them.portrait} gender={them.gender} role="ruler" size={72} age={them.age} />}
          <span className="pal-name">{v.partner.title}</span>
        </div>
      </section>
      <div className="palace-standards" aria-label="رايتا المملكتين">
        <div><RoyalFlag emblem={v.realm.emblem} size={135}/><span>{v.realm.name}</span></div>
        {v.factions[v.partner.faction] && <div><RoyalFlag emblem={v.factions[v.partner.faction].emblem} size={135}/><span>{v.factions[v.partner.faction].name}</span></div>}
      </div>
      {B.treaties.length > 0 && (
        <div className="row wrap" style={{ gap: 6, margin: '0 0 12px' }}>
          {B.treaties.map((t: string) => <span key={t} className="tag gold">{TREATY_AR[t] ?? t}</span>)}
        </div>
      )}
      <PalaceSlots />
      <FastForwardCard />
      <Section title="الرسائل الخاصة" extra={<button className="btn small" onClick={() => go('letters')}>{unread ? `${num(unread)} جديدة` : 'كل الرسائل'}</button>}>
        <p className="faint small" style={{ marginTop: 0 }}>ما يُكتب بين العرشين يبقى بينهما.</p>
        <div className="list">
          {letters.map((l: any) => (
            <button key={l.id} className="pal-letter" onClick={() => go('letters')}>
              <span className={`seal-mark ${l.from}`} aria-hidden>{l.from === 'saud' ? 'س' : 'ل'}</span>
              <span className="grow" style={{ textAlign: 'start' }}>{String(l.text).slice(0, 110)}{String(l.text).length > 110 ? '…' : ''}</span>
            </button>
          ))}
          {!letters.length && <div className="faint">لم تُكتب رسالة بعد. ابدأ أنت.</div>}
        </div>
      </Section>
      <Section title="ذكريات العرشين">
        <div className="col" style={{ gap: 0 }}>
          {(B.moments as any[]).slice(-6).reverse().map((m, i) => (
            <div key={i} className="chronicle-entry gold"><div className="when">{m.date}</div><div className="prose" style={{ fontSize: '1.02rem' }}>{m.text}</div></div>
          ))}
          {!B.moments.length && <div className="faint">لا ذكريات مشتركة بعد.</div>}
        </div>
      </Section>
    </div>
  );
}

/** Shared adventures, then ambitions (the crowns' shared ones first). */
function PalaceSlots() {
  return (
    <>
      <ActivitiesPanel />
      <Section title="الطموحات">
        <AmbitionsPanel shared />
      </Section>
    </>
  );
}

export function LegacyScreen() {
  return <Legacy />;
}
/** The kingdom you can see: the real buildings and institutions of each city. */
export function CityScreen() {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div>
      <div className="screen-title"><h1 className="h1">المدينة</h1></div>
      <KingdomCity onOpenProject={(id: number) => setOpen(id)} />
      <ProjectSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
export function MysteriesScreen() {
  const cases = useView().mysteries ?? [];
  return (
    <div>
      <div className="screen-title"><h1 className="h1">القضايا</h1></div>
      <p className="faint" style={{ marginTop: 0 }}>لكل قضية حقيقة ثابتة لا تتغير. الأدلة تُجمع بالتحقيق، والاتهام الخاطئ ممكن — وعواقبه حقيقية.</p>
      {cases.length === 0 ? (
        <div className="empty-state">
          <div className="empty-mark" aria-hidden>⚖</div>
          <div className="title" style={{ fontSize: '1.25rem' }}>لا قضايا مفتوحة الآن</div>
          <p className="muted">لا تُختلق القضايا: تنشأ من وقائع حقيقية في البلاط — أموال تختفي من الخزينة، أو همسات مؤامرة لم تُكشف، أو أسرار تتسرب إلى الجيران. حين تنشأ قضية تظهر هنا وفي موجز اليوم.</p>
          <button className="btn small" onClick={() => go('audience')}>إلى مجلس المقابلات</button>
        </div>
      ) : (
        <MysteriesPanel />
      )}
    </div>
  );
}
