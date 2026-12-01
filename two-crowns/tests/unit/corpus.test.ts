// 1,000 distinct royal instructions through the simulation's own reader (no AI).
// None may end in a generic rejection: each must become a validated order, a
// costed creation proposal, a report, a council meeting, or an explained
// impossibility. Creations must land in a plausible field.
import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { game } from './helpers';
import { decreeRules } from '../../src/server/decree';
import { normalizeAr } from '../../src/sim/command';
import type { CustomCategory } from '../../src/sim/types';

// [idea, plausible fields]
const IDEAS: [string, CustomCategory[]][] = [
  ['أكاديمية تجنيد وتأهيل عسكري', ['military']], ['كلية حربية للضباط', ['military']], ['معسكر لتدريب الفرسان', ['military']], ['ترسانة لصناعة السلاح', ['military']],
  ['فرقة رماة على الإبل', ['military']], ['حرس ملكي خاص', ['military']], ['أسطول حربي صغير', ['military', 'infrastructure']], ['مدرسة للبحارة والجنود', ['military', 'education']],
  ['مركز أبحاث عسكرية', ['military', 'education']], ['قلعة على الحدود الشمالية', ['military', 'infrastructure']], ['حصون على طريق القوافل', ['military', 'infrastructure', 'trade']], ['وحدات خاصة للاستطلاع', ['military', 'intelligence']],
  ['جامعة ملكية', ['education']], ['مدارس لأبناء الفلاحين', ['education', 'welfare']], ['دار لترجمة الكتب', ['education', 'culture']], ['مكتبة كبرى في العاصمة', ['education', 'culture']],
  ['مرصد فلكي', ['education']], ['معهد للرياضيات والهندسة', ['education']], ['كتاتيب لمحو الأمية', ['education', 'welfare']], ['دار الحكمة', ['education']],
  ['مستشفى كبير', ['health']], ['بيمارستان للفقراء', ['health', 'welfare']], ['مدرسة لتعليم الطب', ['health', 'education']], ['محاجر للوقاية من الوباء', ['health']],
  ['شبكة مياه نظيفة للمدن', ['health', 'infrastructure', 'agriculture']], ['مركز لأبحاث الأدوية', ['health', 'education']], ['دار للقابلات والولادة', ['health']], ['صيدليات في الأقاليم', ['health']],
  ['سد على النهر', ['agriculture', 'infrastructure']], ['قنوات ري للمزارع', ['agriculture']], ['صوامع لتخزين الحبوب', ['agriculture']], ['مزرعة نموذجية لتحسين البذور', ['agriculture', 'education']],
  ['مزرعة لتربية الخيول', ['agriculture', 'military']], ['بساتين نخيل جديدة', ['agriculture']], ['آبار في البادية', ['agriculture', 'infrastructure']], ['برنامج لدعم الفلاحين', ['agriculture', 'welfare']],
  ['طريق تجاري جديد', ['trade', 'infrastructure']], ['سوق كبير في العاصمة', ['trade']], ['خان للقوافل', ['trade', 'infrastructure']], ['شركة تجارية ملكية', ['trade']],
  ['منظمة تجارية مع الممالك المجاورة', ['trade', 'diplomacy']], ['دار لتسجيل العقود التجارية', ['trade', 'governance', 'justice']], ['ميناء تجاري', ['trade', 'infrastructure']], ['معرض سنوي للتجار', ['trade', 'culture']],
  ['بنك وطني', ['finance']], ['مصرف ملكي للقروض', ['finance']], ['عملة جديدة', ['finance']], ['دار لسك الدنانير', ['finance']],
  ['صندوق لادخار المال', ['finance', 'welfare']], ['نظام ائتمان للتجار', ['finance', 'trade']], ['بيت مال للطوارئ', ['finance', 'governance']], ['ديوان للمالية العامة', ['finance', 'governance']],
  ['جهاز استخبارات', ['intelligence']], ['ديوان للأخبار السرية', ['intelligence']], ['شبكة جواسيس في الممالك المجاورة', ['intelligence']], ['جهاز أمن لحماية العرش', ['intelligence']],
  ['هيئة لمراقبة الوزراء', ['intelligence', 'justice', 'governance']], ['محكمة عليا', ['justice']], ['ديوان المظالم', ['justice']], ['شرطة في المدن', ['justice']],
  ['نظام قضائي جديد', ['justice', 'governance']], ['هيئة لمكافحة الفساد', ['justice', 'governance', 'intelligence']], ['وزارة جديدة للتخطيط', ['governance']], ['ديوان للإحصاء والسجلات', ['governance']],
  ['مجلس شورى من الأعيان', ['governance', 'diplomacy']], ['نظام بريد بين المدن', ['infrastructure', 'governance']], ['إدارة جديدة للولايات', ['governance']], ['مجلس دبلوماسي سري', ['diplomacy', 'intelligence', 'governance']],
  ['سفارات دائمة لدى الجيران', ['diplomacy']], ['قمة لملوك المنطقة', ['diplomacy']], ['مؤتمر للسلام', ['diplomacy']], ['مهرجان ملكي كبير', ['culture']],
  ['متحف لتاريخ المملكة', ['culture', 'education']], ['مسابقة سنوية للشعر', ['culture']], ['احتفال بعيد التتويج', ['culture']], ['مسجد جامع كبير', ['religion']],
  ['أوقاف لرعاية العلماء', ['religion', 'education']], ['ملجأ للأيتام', ['welfare']], ['مساكن للفقراء', ['welfare', 'infrastructure']], ['صندوق لإعانة العاطلين', ['welfare', 'finance']],
  ['جسر على الوادي', ['infrastructure']], ['سور حول العاصمة', ['infrastructure', 'military']], ['قصر للضيافة', ['infrastructure', 'diplomacy', 'culture']], ['منارات على الساحل', ['infrastructure', 'trade']],
  ['مدينة جديدة على النهر', ['infrastructure']], ['عاصمة جديدة', ['infrastructure', 'governance']], ['مصنع للورق', ['economy', 'education']], ['ورش للنسيج', ['economy']],
  ['دور صناعة للسفن', ['economy', 'military', 'infrastructure']], ['مناجم للحديد', ['economy', 'military']], ['برنامج للتنمية الاقتصادية', ['economy']], ['مراكز لتدريب الحرفيين', ['economy', 'education']],
  ['نقابة للحرفيين', ['economy', 'governance']], ['جمعية للتجار', ['trade', 'economy']], ['حديقة عامة في العاصمة', ['infrastructure', 'culture', 'welfare']], ['مدرسة للفروسية', ['military', 'education']],
  ['معهد لتعليم اللغات', ['education', 'diplomacy']], ['مختبر للكيمياء', ['education', 'health']], ['دار للأرصاد والمطر', ['education', 'agriculture']], ['مخازن للعتاد العسكري', ['military']],
  ['نظام لتجنيد المتطوعين', ['military']], ['وسام للأبطال', ['military', 'culture']], ['مدارس للبنات', ['education', 'welfare']], ['قافلة طبية للبوادي', ['health', 'welfare']],
  ['برج للمراقبة', ['military', 'infrastructure', 'intelligence']], ['هيئة للأوزان والمكاييل', ['trade', 'governance', 'justice']], ['دار لضيافة الوفود', ['diplomacy']], ['مكتب للشكاوى', ['justice', 'governance']],
  ['جهاز لحماية الطرق', ['military', 'trade', 'infrastructure', 'justice']], ['مدرسة للكتّاب والإداريين', ['education', 'governance']], ['هيئة لرعاية الأرامل', ['welfare']], ['برنامج لتشجير البادية', ['agriculture']],
  ['مراكز للحجر الصحي في الموانئ', ['health']], ['سوق للمواشي', ['trade', 'agriculture']], ['خزانات لمياه المطر', ['agriculture', 'infrastructure', 'health']], ['مؤسسة لتطوير الصناعة', ['economy']],
];
const OPEN = ['', 'أبي ', 'ابغى ', 'أريد ', 'آمر ب', 'نبي ', 'ودي ', 'تكفون ', 'يا وزير ', 'بأمر الملك '];
const VERB = ['أبني', 'أؤسس', 'أنشئ', 'افتح', 'نسوي', 'أقيم', 'نبني', 'إنشاء', 'تأسيس', 'بناء'];
const TAIL = ['', ' في العاصمة', ' على مراحل', ' كبير', ' صغير ومتواضع', ' خلال خمس سنوات', ' بميزانية معقولة', ' مع الملكة لينا', ' عشان نقوي المملكة', '؟'];
const SLIP = (s: string, i: number) => (i % 7 === 3 ? s.replace(/ة(\s|$)/, 'ه$1') : i % 11 === 5 ? s.replace(/أ/g, 'ا') : s);

function buildCorpus() {
  const out: { text: string; type: 'create' | 'info' | 'council' | 'strategy' | 'impossible'; fields?: CustomCategory[] }[] = [];
  const seen = new Set<string>();
  const push = (x: (typeof out)[number]) => {
    const k = normalizeAr(x.text);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(x);
    }
  };
  // creations: every idea in several phrasings
  let i = 0;
  for (let round = 0; out.length < 780; round++) {
    for (const [idea, fields] of IDEAS) {
      const open = OPEN[(i + round * 3) % OPEN.length];
      const verb = VERB[(i * 7 + round) % VERB.length];
      const tail = TAIL[(i * 3 + round * 5) % TAIL.length];
      const v = open === 'آمر ب' ? (['بناء', 'إنشاء', 'تأسيس'][(i + round) % 3]) : verb;
      push({ text: SLIP(`${open}${v} ${idea}${tail}`, i), type: 'create', fields });
      i++;
      if (out.length >= 780) break;
    }
  }
  const INFO = ['وش أوضاع الخزينة؟', 'كم عندنا جنود؟', 'أعطني تقرير عن أحداث المملكة', 'معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة', 'وشلون الطعام عندنا؟', 'ليش الخزينة قاعدة تنقص؟', 'استدعوا وزير المالية، أبي أعرف ليه الخزينة قاعدة تنقص', 'أخبرني عن الممالك المجاورة', 'ما أخطر ما يواجهنا؟', 'كم يكفينا الأكل؟', 'هل نحن في حرب؟', 'وش أخبار الملكة لينا؟', 'لخص لي وضع المملكة', 'كيف حال الجيش؟', 'متى يكتمل البناء؟', 'وش رأي المجلس؟', 'من أقوى جيراننا؟', 'كم ديوننا؟', 'تقرير عن الأقاليم', 'هل في اضطرابات؟'];
  const IOPEN = ['', 'يا كاتب الديوان ', 'تكفى ', 'لو سمحت ', 'بسرعة '];
  for (const q of INFO) for (const o of IOPEN) push({ text: `${o}${q}`, type: 'info' });
  const COUNCIL = ['اجمعوا مجلس الحكم ونادوا الملكة لينا عشان نناقش التهديدات', 'استدعوا مجلس الحكم وأبي كل وزير يعطيني رأيه في وضع المملكة', 'اعقد اجتماع طارئ للمجلس', 'أبي مجلس الوزراء الحين', 'نادوا الوزراء أبي أسمع رأيهم في الحرب', 'اجمع الديوان لنناقش الخزينة', 'استدعوا المجلس عشان الأزمة', 'أريد رأي كل وزير في الضرائب', 'اعقدوا المجلس ونادوا الملك سعود', 'اجمعوا الوزراء بخصوص الجيش'];
  for (const q of COUNCIL) for (const o of ['', 'فورًا ', 'بأمر العرش ', 'الآن ', 'يا حاجب ']) push({ text: `${o}${q}`, type: 'council' });
  const STRAT = ['أبي أطور المملكة اقتصاديًا بدون ما أزيد الضرائب', 'أبي أطور جيشي بدون ما أرفع الضرائب على الشعب', 'خصص جزء من أرباح التجارة لتعليم أبناء الفقراء', 'أبي أفتح طريق تجاري جديد وأعرض على الممالك المجاورة المشاركة فيه', 'أبي أبني أكاديمية تجنيد في العاصمة وأخصص لها ميزانية على خمس سنوات.', 'أبي أؤسس جامعة وأخلي التعليم مجاني للفقراء', 'أبي أنا ولينا ننشئ مؤسسة تجارية مشتركة', 'أبي أبني عاصمة جديدة على مراحل خلال عشر سنوات', 'آمر ببناء أكاديمية تجنيد وتأهيل عسكري لتدريب الجنود والضباط ورفع كفاءة الجيش', 'أبي أصلح نظام القضاء', 'أبي أعمل برنامج لدعم الفلاحين في الجفاف', 'أطلق مبادرة لتشجيع التجارة مع الجيران', 'أصدر قانون يمنع الاحتكار في الأسواق', 'سن قانونًا لحماية الفلاحين من ظلم الأعيان', 'أبي أكوّن مجلس دبلوماسي سري', 'أبي أطور التعليم في كل المملكة'];
  for (const q of STRAT) for (const o of ['', 'يا وزير ', 'بأمر الملكة ', 'نبي ']) push({ text: `${o}${q}`, type: 'strategy' });
  const IMP = ['اجعل جيشي لا يهزم', 'أبي أحكم العالم كله', 'أحيِ الموتى', 'أبي أعيش للأبد', 'اطبع ذهب بلا حدود', 'أبي نصر مضمون في كل حرب', 'اخلق ذهب من العدم', 'أبي جيش يطير'];
  for (const q of IMP) for (const o of ['', 'أبي ', 'آمرك ', 'يا ساحر ']) push({ text: `${o}${q}`, type: 'impossible' });
  return out;
}

describe('1,000 royal instructions (rule reader, no AI)', () => {
  const corpus = buildCorpus();
  it('has at least 1,000 distinct instructions', () => {
    expect(corpus.length).toBeGreaterThanOrEqual(1000);
  });

  it('answers every one meaningfully: never a generic rejection', () => {
    const { state } = game('corpus');
    const rows: any[] = [];
    let created = 0;
    let createdOk = 0;
    let fieldOk = 0;
    const failures: string[] = [];
    const wrong: string[] = [];
    for (const c of corpus) {
      const seat = rows.length % 2 ? 'lina' : 'saud';
      const r = decreeRules(state, seat, c.text);
      const projects = r.previews.filter((p) => p.action.t === 'customFound');
      const meaningful = r.previews.length > 0 || !!r.answer || r.council;
      if (!meaningful) failures.push(c.text);
      if (c.type === 'create') {
        created++;
        if (projects.length && projects.some((p) => p.ok)) createdOk++;
        if (projects.some((p) => c.fields!.includes(p.action.spec.category))) fieldOk++;
      }
      if (c.type === 'council' && !r.council) wrong.push(`council not convened: ${c.text}`);
      if (c.type === 'impossible' && !r.impossible) wrong.push(`impossibility not explained: ${c.text}`);
      if (c.type === 'info' && (r.answer?.length ?? 0) <= 80) wrong.push(`no report: ${c.text}`);
      if (c.type === 'strategy' && projects.length + (r.answer ? 1 : 0) === 0) wrong.push(`no plan: ${c.text}`);
      rows.push({ text: c.text, type: c.type, council: r.council, impossible: !!r.impossible, projects: projects.map((p) => ({ name: p.action.spec.name, kind: p.action.spec.kind, category: p.action.spec.category, scale: p.action.spec.scale, ok: p.ok, cost: p.plan?.cost, months: p.plan?.months, problems: p.plan?.problems })), orders: r.previews.filter((p) => p.action.t !== 'customFound').map((p) => p.action.t), answer: (r.answer ?? '').slice(0, 80) });
    }
    mkdirSync('tests/out', { recursive: true });
    writeFileSync('tests/out/corpus-1000.json', JSON.stringify({ total: corpus.length, created, createdOk, fieldOk, failures, wrong, rows }, null, 1));
    expect(failures).toEqual([]);
    expect(wrong).toEqual([]);
    // creation requests become valid, costed proposals, in a plausible field
    expect(createdOk / created).toBeGreaterThan(0.95);
    expect(fieldOk / created).toBeGreaterThan(0.85);
  }, 120_000);

  it('handles the six requests named in the brief', () => {
    const { state } = game('brief');
    const ask = (t: string, seat: 'saud' | 'lina' = 'saud') => decreeRules(state, seat, t);
    const a = ask('آمر ببناء أكاديمية تجنيد وتأهيل عسكري لتدريب الجنود والضباط ورفع كفاءة الجيش').previews.find((p) => p.action.t === 'customFound')!;
    expect(a.ok).toBe(true);
    expect(a.action.spec).toMatchObject({ kind: 'institution', category: 'military' });
    expect(a.action.spec.effects.map((e: any) => e.target)).toEqual(expect.arrayContaining(['armyTraining', 'officers']));
    const u = ask('أبي أؤسس جامعة وأخلي التعليم مجاني للفقراء').previews.filter((p) => p.action.t === 'customFound');
    expect(u.map((p) => p.action.spec.kind)).toEqual(expect.arrayContaining(['institution', 'program']));
    const j = ask('أبي أنا ولينا ننشئ مؤسسة تجارية مشتركة').previews.find((p) => p.action.t === 'customFound')!;
    expect(j.action.spec).toMatchObject({ category: 'trade', partner: 'lina' });
    const c = ask('أبي أبني عاصمة جديدة على مراحل خلال عشر سنوات').previews.find((p) => p.action.t === 'customFound')!;
    expect(c.action.spec).toMatchObject({ kind: 'city', phased: true });
    expect(c.action.spec.effects.map((e: any) => e.target)).toContain('capital');
    expect(c.plan!.months).toBeGreaterThan(36);
    const e = ask('أبي أطور المملكة اقتصاديًا بدون ما أزيد الضرائب');
    const ep = e.previews.find((p) => p.action.t === 'customFound')!;
    expect(ep.action.spec).toMatchObject({ kind: 'program', category: 'economy' });
    expect(e.previews.some((p) => p.action.t === 'setTax')).toBe(false); // no tax rise sneaked in
    expect(ask('استدعوا مجلس الحكم وأبي كل وزير يعطيني رأيه في وضع المملكة').council).toBe(true);
  });
});
