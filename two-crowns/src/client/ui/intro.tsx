// A short, skippable introduction for someone who has never played a strategy
// game: four cards and a choice of playing style. Shown once per device.

import { useState } from 'react';
import { setPrefs, useApp, type PlayStyle } from '../store';

const CARDS: { title: string; text: string; glyph: string }[] = [
  { glyph: '♛', title: 'أهلًا بك على العرش', text: 'تحكم مملكة حقيقية في عالم حي، إلى جانب تاج آخر. لكل قرار عواقب، والتاريخ يتذكر كل شيء — النصر والهزيمة.' },
  { glyph: '❦', title: 'موجز اليوم', text: 'كلما دخلت أخبرك الديوان بما جرى، وبما يحتاجك أولًا، وبما يمكنك فعله الآن. انقر أي سطر لتتصرف فيه.' },
  { glyph: '✎', title: 'أوامرك بكلماتك', text: 'اكتب ما تريد كما تقوله: «نادوا وزير الحرب»، «أبي أبني مدينة على الساحل». الأسئلة لا تستهلك الشهر، ولا يُنفَّذ أمر قبل أن تعتمده.' },
  { glyph: '⌛', title: 'الشهر والتاج الآخر', text: 'حين تنتهي اضغط «إنهاء الشهر». يمضي الشهر حين يجهز التاجان معًا. القصر المشترك مساحتكما: رسائل، مغامرات، أهداف، وذكريات.' },
];
const STYLES: [PlayStyle, string, string][] = [
  ['adventure', 'المغامرة', 'الحكاية والشخصيات والقرارات المهمة. الأنسب للبداية.'],
  ['kingdom', 'إدارة المملكة', 'الأرقام الأساسية مع شرح كل رقم.'],
  ['expert', 'الحكم المتقدم', 'عمق المحاكاة كله.'],
];

export function Intro() {
  const done = useApp((s) => s.prefs.introDone);
  const style = useApp((s) => s.prefs.style);
  const busy = useApp((s) => s.cine.length > 0);
  const [i, setI] = useState(0);
  // after the coronation and other ceremonies, never on top of them
  if (done || busy) return null;
  const last = i === CARDS.length;
  const close = () => setPrefs({ introDone: true });
  return (
    <div className="intro-scrim" role="dialog" aria-modal="true" aria-label="مقدمة قصيرة">
      <div className="intro-card">
        <button className="btn ghost small intro-skip" onClick={close}>تخطَّ</button>
        {!last ? (
          <>
            <div className="intro-glyph" aria-hidden>{CARDS[i].glyph}</div>
            <h2 className="intro-title">{CARDS[i].title}</h2>
            <p className="intro-text">{CARDS[i].text}</p>
          </>
        ) : (
          <>
            <h2 className="intro-title">كيف تحب أن تلعب؟</h2>
            <div className="col" style={{ gap: 8 }}>
              {STYLES.map(([id, ar, desc]) => (
                <button key={id} className={`choice ${style === id ? 'on' : ''}`} onClick={() => setPrefs({ style: id })} aria-pressed={style === id}>
                  <span className="choice-letter">{style === id ? '✓' : ''}</span>
                  <span className="grow col" style={{ gap: 0, textAlign: 'start' }}><b>{ar}</b><span className="small choice-desc">{desc}</span></span>
                </button>
              ))}
            </div>
            <p className="faint small">يمكنك التغيير في أي وقت من الإعدادات. الصعوبة لا تتغير.</p>
          </>
        )}
        <div className="intro-dots" aria-hidden>{[...CARDS, 0].map((_, k) => <i key={k} className={k === i ? 'on' : ''} />)}</div>
        <button className="btn primary block" onClick={() => (last ? close() : setI(i + 1))}>{last ? 'ابدأ الحكم' : 'التالي'}</button>
      </div>
    </div>
  );
}
