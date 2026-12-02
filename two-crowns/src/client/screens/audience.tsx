// The royal audience: the ruler speaks with the court's scribe, or summons a
// minister or courtier into a private audience. Answers come from the AI
// within the budget (or from the diwan's own records), always over what this
// crown may know; any order or creation it proposes waits for confirmation.

import { useEffect, useState } from 'react';
import { setState, useApp } from '../store';
import { Section, useView } from '../ui/common';
import { Portrait } from '../ui/art';
import { AiChat, CouncilMeeting } from '../ui/ai';
import { PORTFOLIO_AR, ROLE_AR } from '../format';

const SCRIBE_SEED = 7_041;

export function Audience() {
  const v = useView();
  const ai = useApp((s) => s.aiAssist);
  const summoned = useApp((s) => s.audienceWith);
  const [who, setWho] = useState<number | null>(summoned);
  useEffect(() => {
    if (summoned !== null) {
      setWho(summoned);
      setState({ audienceWith: null });
    }
  }, [summoned]);
  const court = v.court.filter((c) => c.alive && c.faction === v.me.faction && !c.imprisoned && c.id !== v.realm.ruler?.id);
  const ministers = court.filter((c) => c.office);
  const others = court.filter((c) => !c.office).slice(0, 8);
  const sel = who === null ? undefined : court.find((c) => c.id === who);
  const scribe = { name: 'كاتب الديوان', face: <Portrait seed={SCRIBE_SEED} gender="m" role="courtier" size={30} age={52} /> };
  return (
    <div>
      <div className="screen-title"><h1 className="h1">مجلس المقابلات</h1></div>
      <section className="audience-hall">
        <div className="hall-row" role="list" aria-label="من يحضر المجلس">
          <button role="listitem" className={`hall-seat ${who === null ? 'on' : ''}`} onClick={() => setWho(null)}>
            <Portrait seed={SCRIBE_SEED} gender="m" role="courtier" size={52} age={52} />
            <span className="seat-name">كاتب الديوان</span>
            <span className="seat-role">الأوامر والتقارير</span>
          </button>
          {[...ministers, ...others].map((c) => (
            <button role="listitem" key={c.id} className={`hall-seat ${who === c.id ? 'on' : ''}`} onClick={() => setWho(c.id)}>
              <Portrait seed={c.portrait} gender={c.gender} role={c.role} size={52} age={c.age} />
              <span className="seat-name">{c.name}</span>
              <span className="seat-role">{c.office ? PORTFOLIO_AR[c.office] : ROLE_AR[c.role] ?? ''}</span>
            </button>
          ))}
        </div>
      </section>
      {!sel ? (
        <Section title="بين يدي كاتب الديوان">
          <AiChat
            persona="scribe"
            speaker={scribe}
            intro={ai ? 'اسأل عن أي شيء، أو أمر بأي شيء: تقرير، إصلاح، مؤسسة، قانون، مشروع مشترك. الأسئلة لا تستهلك الشهر، ولا يُنفَّذ أمر قبل اعتمادك.' : undefined}
            presets={['أعطني تقريرًا عن أوضاع المملكة', 'كيف أطوّر المملكة اقتصاديًا بدون زيادة الضرائب؟', 'آمر ببناء أكاديمية تجنيد وتأهيل عسكري', 'ما أخطر ما يواجهنا الآن؟']}
          />
        </Section>
      ) : (
        <Section title={`مقابلة خاصة مع ${sel.name}`}>
          <div className="faint small" style={{ marginBottom: 8 }}>{sel.office ? PORTFOLIO_AR[sel.office] : ROLE_AR[sel.role]} · الولاء بتقدير صاحب الخبر: {sel.loyaltyEst}. له طبعه ومصالحه: قد يوافق أو يعترض أو يجامل.</div>
          <AiChat
            key={sel.id}
            persona={`char:${sel.id}`}
            speaker={{ name: sel.name, face: <Portrait seed={sel.portrait} gender={sel.gender} role={sel.role} size={30} age={sel.age} /> }}
            presets={['ما رأيك في أحوال المملكة؟', 'ماذا تنصحني أن أفعل هذا الشهر؟']}
          />
        </Section>
      )}
      {v.advice.length > 0 && <CouncilMeeting />}
    </div>
  );
}
