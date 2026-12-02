import { useState } from 'react';
import { setState, setPrefs, useApp, toast } from '../store';
import { setAuto, rewind, disconnect, inviteLink, order, setEmblem } from '../net';
import { HeraldryEditor } from '../ui/heraldry';
import { Section, Switch, Seg, useView, Stat, Act } from '../ui/common';
import { num, gold, DIFF_AR, seatTitle } from '../format';
import { startMusic, stopMusic, setVolume, unlockAudio } from '../audio';
import { AiSettingsPanel } from '../ui/ai';
import { SoundSettings } from '../ui/SoundSettings';

export function Settings() {
  const v = useView();
  const prefs = useApp((s) => s.prefs);
  const rewindRequest = useApp((s) => s.rewindRequest);
  const code = useApp((s) => s.code);
  const link = code ? inviteLink(code) : null;
  const other = v.partner;
  return (
    <div>
      <div className="screen-title"><h1 className="h1">الإعدادات</h1></div>
      <Section title="أسلوب اللعب">
        <Seg value={prefs.style} options={[['adventure', 'المغامرة'], ['kingdom', 'إدارة المملكة'], ['expert', 'الحكم المتقدم']]} onChange={(st) => setPrefs({ style: st })} />
        <p className="faint" style={{ marginBottom: 0 }}>{STYLE_DESC[prefs.style]}</p>
        <p className="faint small" style={{ margin: '4px 0 0' }}>الأسلوب يغيّر ما تعرضه الواجهة فقط؛ المحاكاة وصعوبتها واحدة في الأساليب الثلاثة، ولكل تاج أسلوبه.</p>
      </Section>
      <Section title="المساعدة">
        <Switch label="شرح الأرقام" desc="انقر أي رقم في نظرة المملكة ليشرح الديوان أسبابه" checked={prefs.help.explain} onChange={(x) => setPrefs({ help: { ...prefs.help, explain: x } })} />
        <Switch label="اقتراحات على الموجز" desc="أفعال مقترحة تحت موجز اليوم — لا تضمن النتيجة" checked={prefs.help.suggest} onChange={(x) => setPrefs({ help: { ...prefs.help, suggest: x } })} />
        <button className="btn small" onClick={() => setPrefs({ introDone: false })}>إعادة المقدمة القصيرة</button>
      </Section>
      <RoyalIdentity key={v.me.seat + ':' + JSON.stringify(v.realm.emblem)} />
      <StandingPanel />
      <AiSettingsPanel />
      <Section title="العرض">
        <div className="field" style={{ marginBottom: 8 }}>
          <span>الأرقام</span>
          <Seg value={prefs.numerals} options={[['arab', <span key="a">مشرقية <span className="raw">١٢٣</span></span>], ['latn', <span key="l">غربية <span className="raw" dir="ltr">123</span></span>]]} onChange={(n) => setPrefs({ numerals: n })} />
        </div>
        <div className="field">
          <span>حجم النص</span>
          <Seg value={String(prefs.textScale) as '0.92' | '1' | '1.1' | '1.2'} options={[['0.92', 'صغير'], ['1', 'عادي'], ['1.1', 'كبير'], ['1.2', 'أكبر']]} onChange={(t) => setPrefs({ textScale: Number(t) })} />
        </div>
        <Switch label="الحركة والمشاهد السينمائية" desc="إيقافها يُبقي النصوص ويزيل الحركة" checked={prefs.motion} onChange={(x) => setPrefs({ motion: x })} />
      </Section>
      <Section title="الصوت"><SoundSettings /></Section>
      <Section title="إيقاع الزمن">
        <div className="faint" style={{ marginBottom: 6 }}>في الأزمات والحروب يمكن أن يكون الدور نصف شهر — إذا طلب ذلك التاجان كلاهما.</div>
        <Seg value={v.me.pace as any} options={[['month', 'دور = شهر'], ['fortnight', 'دور = نصف شهر']]} onChange={(p) => order({ t: 'setPace', pace: p })} />
        <div className="faint" style={{ marginTop: 6 }}>اختيار {seatTitle(other.seat)}: {other.pace === 'fortnight' ? 'نصف شهر' : 'شهر'}{other.ai ? ' (الحاسوب)' : ''}</div>
        <hr className="sep" />
        <Switch label="التقدم التلقائي للزمن" desc={v.meta.settings.autoAdvanceMinutes ? `كل ${num(v.meta.settings.autoAdvanceMinutes)} دقيقة — فقط إن فعّله التاجان كلاهما` : 'لم يحدد منشئ الحملة مدة للتقدم التلقائي'} checked={v.me.autoAdvance} onChange={(on) => setAuto(on)} />
        <div className="faint">التاج الآخر: {other.autoAdvance ? 'موافق' : 'غير موافق'}. الزمن لا يتقدم وأحدكما غائب إلا بموافقة الاثنين.</div>
      </Section>
      <Section title="العودة دورًا إلى الوراء">
        <div className="faint">مستوى «{DIFF_AR[v.meta.difficulty].ar}». المتبقي من مرات العودة: {num(v.meta.rewindsLeft)}. العودة تحتاج موافقة التاجين.</div>
        {v.meta.difficulty === 'iron' ? <div className="hint">التاج الحديدي: لا رجعة في أي قرار.</div> : (
          <div className="row wrap" style={{ marginTop: 8 }}>
            {!rewindRequest && <button className="btn small" disabled={v.meta.rewindsLeft <= 0 || v.meta.turn <= 1} onClick={() => { if (confirm('طلب العودة إلى بداية الدور السابق؟')) rewind('request'); }}>طلب العودة دورًا</button>}
            {rewindRequest && rewindRequest !== v.me.seat && <button className="btn primary small" onClick={() => rewind('consent')}>الموافقة على طلب {seatTitle(rewindRequest)} بالعودة</button>}
            {rewindRequest && <button className="btn small ghost" onClick={() => rewind('cancel')}>إلغاء الطلب</button>}
            {rewindRequest === v.me.seat && <span className="faint">بانتظار موافقة {seatTitle(other.seat)}…</span>}
          </div>
        )}
      </Section>
      <Section title="الحملة">
        <div className="kv">
          <span>الرمز</span><span dir="ltr" className="num">{code}</span>
          <span>المستوى</span><span>{DIFF_AR[v.meta.difficulty].ar}</span>
          <span>المدة</span><span>{num(v.meta.settings.maxYears)} سنة</span>
          <span>التاريخ</span><span>{v.meta.date} (الدور {num(v.meta.turn)})</span>
        </div>
        {link && !other.ai && (
          <div className="row" style={{ marginTop: 8 }}><button className="btn small" onClick={() => { navigator.clipboard?.writeText(link); toast('نُسخ رابط الدعوة', 'good'); }}>نسخ رابط الدعوة</button></div>
        )}
        {other.ai && link && <div className="hint" style={{ marginTop: 8 }}>يحكم الحاسوب التاج الآخر الآن. إن فتح اللاعب الثاني رابط الدعوة تسلّم عرشه: <span dir="ltr" className="num small">{link}</span></div>}
        {v.realm.heir && v.realm.status === 'ruling' && (
          <div style={{ marginTop: 8 }}><Act action={{ t: 'abdicate' }} className="btn small danger" confirm={`التنازل عن العرش لـ${v.realm.heir.name}؟ لا رجعة في ذلك.`}>التنازل عن العرش للوريث</Act></div>
        )}
        <div className="row" style={{ marginTop: 10 }}><button className="btn" onClick={() => { disconnect(); setState({ route: 'menu', screen: 'dashboard' }); }}>العودة إلى القائمة</button></div>
      </Section>
    </div>
  );
}

/** Cosmetic identity changes work for existing campaigns, not only the lobby. */
function RoyalIdentity() {
  const v = useView();
  const conn = useApp(s=>s.conn);
  const [draft,setDraft] = useState(v.realm.emblem);
  const changed = ['shape','field','accent','division'].some(k=>draft[k as keyof typeof draft]!==v.realm.emblem[k as keyof typeof draft]);
  const disabled = v.meta.over || v.me.defeated || conn!=='open';
  return <Section title="الراية والشعار الملكي">
    <p className="small faint" style={{marginTop:0}}>صمّم هوية مملكتك. تظهر الراية لك وللتاج الآخر فور حفظها، ولا تتغير مواردك أو حدودك أو تاريخك.</p>
    <HeraldryEditor value={draft} onChange={setDraft} disabled={disabled}/>
    <div className="row wrap" style={{marginTop:10}}>
      <button className="btn primary" disabled={!changed||disabled} onClick={()=>setEmblem(draft)}>حفظ الراية والشعار</button>
      {changed && <button className="btn" onClick={()=>setDraft(v.realm.emblem)}>تراجع</button>}
      {!changed && <span className="small muted" role="status">هذه هوية المملكة المحفوظة</span>}
    </div>
  </Section>;
}

const STYLE_DESC: Record<string, string> = {
  adventure: 'الحكاية أولًا: المشاهد والشخصيات والقرارات المهمة، وأوامرك بكلماتك. الأرقام التفصيلية مخفية حتى تطلبها.',
  kingdom: 'نظرة واضحة على الخزينة والسكان والجيش والاستقرار والمشاريع، مع شرح بسيط لكل رقم مهم.',
  expert: 'عمق المحاكاة كله: دفاتر المال، الفئات الاجتماعية، الاستخبارات، أرقام الأقاليم، ومركز القيادة الكامل.',
};

/** Standing royal policies: routine the court does every month within the limits you set. */
function StandingPanel() {
  const v = useView();
  const s0 = v.standing;
  const [p, setP] = useState(s0);
  const ready = v.me.ready;
  const changed = JSON.stringify(p) !== JSON.stringify(s0);
  const field = (k: 'reserve' | 'payArmy' | 'foodBudget', label: string, hint: string) => (
    <label className="field">{label}
      <input className="input" type="number" inputMode="numeric" min={0} step={50} value={p[k]} onChange={(e) => setP({ ...p, [k]: Math.max(0, Number(e.target.value) || 0) })} />
      <span className="faint">{hint}</span>
    </label>
  );
  return (
    <Section title="السياسات الدائمة">
      <p className="faint" style={{ marginTop: 0 }}>روتين ينفّذه الديوان كل شهر دون أمر جديد، ضمن الحدود التي تضعها. القرارات المهمة تبقى لك. صفر يعني: معطّل.</p>
      <div className="grid2">
        {field('reserve', 'احتياطي الخزينة', 'لا يُصرف الروتين تحته')}
        {field('payArmy', 'دفع متأخرات الجند شهريًا حتى', 'دنانير في الشهر')}
        <label className="field">استيراد الحبوب إذا قلّ الغذاء عن
          <input className="input" type="number" inputMode="decimal" min={0} max={24} step={0.5} value={p.foodBelow} onChange={(e) => setP({ ...p, foodBelow: Math.max(0, Math.min(24, Number(e.target.value) || 0)) })} />
          <span className="faint">أشهر</span>
        </label>
        {field('foodBudget', 'ميزانية الحبوب الشهرية', 'دنانير في الشهر')}
      </div>
      <Switch label="مواصلة البناء المعتمد" desc="إن أوقفتها أبطأ الديوان المشاريع حين تنزل الخزينة عن الاحتياطي" checked={p.continueWorks} onChange={(x) => setP({ ...p, continueWorks: x })} />
      <Switch label="تجديد الاتفاقات قبل انقضائها" checked={p.keepTreaties} onChange={(x) => setP({ ...p, keepTreaties: x })} />
      <Switch label="رفع كل ما يريب إلى العرش" desc="المؤامرات المكشوفة والقضايا المفتوحة تظهر في موجز اليوم" checked={p.reportSuspicious} onChange={(x) => setP({ ...p, reportSuspicious: x })} />
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn primary" disabled={!changed || ready} onClick={() => { order({ t: 'setStanding', policy: p }); toast('اعتُمدت السياسات الدائمة؛ تسري من نهاية هذا الشهر', 'good'); }}>اعتماد السياسات</button>
        {changed && <button className="btn ghost" onClick={() => setP(s0)}>تراجع</button>}
      </div>
    </Section>
  );
}

export function EndReport() {
  const v = useView();
  const e = v.end;
  if (!e) return <div className="empty">لم تنتهِ الحكاية بعد.</div>;
  const reasonAr: Record<string, string> = { time: 'انقضى زمن الحملة', bothFallen: 'سقط العرشان', fallen: 'سقط العرش', noHeir: 'مات العاهل بلا وريث', conquest: 'غُزيت المملكة حتى آخر شبر', exileForgotten: 'نسي الناس العرش المنفي', exileEnded: 'طال المنفى حتى انطفأ الأمل', revolution: 'أطاحت الثورة بالحكم', restoration: 'انتهى عهد المغتصب' };
  return (
    <div>
      <div className="parchment" style={{ marginBottom: 14 }}>
        <div className="center title" style={{ fontSize: '2rem' }}>{e.reason === 'bothFallen' ? 'التاجان في ذمة التاريخ' : 'حكم التاريخ'}</div>
        <div className="center muted">{reasonAr[e.reason] ?? e.reason} · بعد {num(e.years)} سنة</div>
        <hr className="sep" />
        {e.realms.map((r: any) => (
          <div key={r.seat} style={{ marginBottom: 12 }}>
            <div className="title" style={{ fontSize: '1.3rem' }}>{r.title} — {r.name}</div>
            <p className="prose" style={{ margin: '4px 0' }}>
              {r.alive && !r.defeated ? `بقي العرش قائمًا يحكم ${num(r.provinces)} أقاليم، بهيبة ${num(r.prestige)} وشرعية ${num(r.legitimacy)}.` : `سقط العرش${r.defeatReason ? ` (${reasonAr[r.defeatReason] ?? r.defeatReason})` : ''}.`}
              {r.start && r.end ? ` تغيّر عدد السكان من ${num(r.start.pop)} إلى ${num(r.end.pop)}، والدين من ${gold(r.start.debt)} إلى ${gold(r.end.debt)}.` : ''}
            </p>
            {r.causes.length > 0 && <div className="small muted">مما يذكره المؤرخون: {r.causes.join('؛ ')}.</div>}
            <div className="small muted">قرارات اتُّخذت في الأزمات: {num(r.decisions)}</div>
          </div>
        ))}
        <hr className="sep" />
        <p className="prose" style={{ margin: 0 }}>
          بين العرشين: مودّة {num(e.bilateral.bond)}، وثقة {num(e.bilateral.trust)}، و{num(e.bilateral.letters)} رسالة، و{num(e.bilateral.moments)} لحظة سجّلتها الحوليات، و{num(e.bilateral.sharedVictories)} نصرًا مشتركًا.
        </p>
      </div>
      <div className="grid3">
        <Stat k="المعارك" v={num(e.stats.battles)} />
        <Stat k="الحروب" v={num(e.stats.wars)} />
        <Stat k="ملوك رحلوا" v={num(e.stats.rulersDied)} />
        <Stat k="انقلابات" v={num(e.stats.coups)} />
        <Stat k="ثورات" v={num(e.stats.revolts)} />
        <Stat k="ممالك سقطت" v={num(e.stats.factionsDestroyed)} />
      </div>
    </div>
  );
}
