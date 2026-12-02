// Reading the ruler's intention in their own words — Modern Standard Arabic,
// Saudi dialect, imperfect spelling — and turning any "build / found / enact /
// launch …" into a design for a royal creation (src/sim/custom.ts). This works
// without any AI; when the AI is available it does the same through the
// design_project tool, and the simulation computes every number in both cases.
// Nothing here is a list of allowed projects: unfamiliar ideas are mapped to
// the closest field and effect primitives instead of being refused.

import type { CustomCategory, CustomEffect, CustomKind, CustomScale, CustomSpec, GameState, Group, Seat } from './types';
import { normalizeAr } from './command';
import { otherSeat } from './util';

// Patterns are written in ordinary spelling; the text is normalised (إأآ→ا، ى→ي، ة→ه، ؤ→و، ئ→ي),
// so every pattern is normalised the same way before use.
const normSrc = (src: string) => src.replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
const cache = new Map<string, RegExp>();
const N = (re: RegExp, flags = re.flags) => {
  const k = `${flags}/${re.source}`;
  let r = cache.get(k);
  if (!r) cache.set(k, (r = new RegExp(normSrc(re.source), flags)));
  return r;
};
const has = (t: string, re: RegExp) => N(re).test(t);
/** Whole Arabic words (with the usual attached prefixes), for short roots that hide inside other words: ري in تجاري, سك in عسكري. */
const W = (words: string) => `(?<![ء-ي])(?:و|ف|ب|ل|ك)?(?:ال|لل)?(?:${words})(?![ء-ي])`;

// founding / enacting / launching verbs (normalised spelling, MSA + Gulf dialect)
const FOUND = /(^|\s)(ب?بناء|ابني|ابن|نبني|يبني|بنو|ابنوا|ب?انشاء|انشي|انشئ|ننشي|ننشئ|انشئوا|انشيوا|ب?تاسيس|اسس|اوسس|اؤسس|نوسس|نؤسس|اسسوا|اقيم|ب?اقامه|افتح|نفتح|افتتح|ب?افتتاح|سو|سوي|اسوي|نسوي|سوو|سووا|اعمل|نعمل|اطلق|نطلق|ب?اطلاق|اصدر|نصدر|ب?اصدار|سن|اسن|ب?سن|استحدث|ب?استحداث|خصص|اخصص|ب?تخصيص|طور|اطور|نطور|ب?تطوير|نظم|انظم|ب?تنظيم|ادخل|ب?ادخال|اعتمد|ب?اعتماد|شيد|اشيد|ب?تشييد|جهز|اجهز|ب?تجهيز|اعلن|نعلن|ب?اعلان|افرض|ب?فرض|امنع|ب?منع|الغ|الغي|ب?الغاء|كون|اكون|ب?تكوين|شكل|اشكل|ب?تشكيل|رتب|ارتب|ب?ترتيب|اوجد|ب?ايجاد|ادع|ادعو|ب?دعوه|استضف|ب?استضافه|احتفل|ب?احتفال|نظموا|ابدا|نبدا|ب?اصلاح|اصلح|نصلح|قيم|حط|حطو|ابي|ابغى|ابغي|ودي|نبي|نبغى|اريد|نريد|اخلي|نخلي|خل|خلوا|اجعل|نجعل)(?=\s|$)/;
// things a ruler can create (helps tell a creation from a question)
const THING = /(شبكه|منجم|مناجم|وسام|اوسمه|خزان|خزانات|بيت مال|مسار|ساحه|حمام|حمامات|سجن|مستودع|مستودعات|فندق|نزل|مطبعه|اسطبلات|اكاديميه|جامعه|مدرسه|مدارس|معهد|كليه|مكتبه|مستشفى|مستشفيات|بيمارستان|مصحه|سد|سدود|قناه|قنوات|جسر|طريق|طرق|ميناء|مرفا|سور|قلعه|حصن|حصون|ثكنه|ثكنات|ترسانه|مصنع|ورشه|ورش|دار|ديوان|وزاره|هيئه|جهاز|مجلس|محكمه|محاكم|بنك|مصرف|عمله|سوق|اسواق|خان|شركه|منظمه|مؤسسه|موسسه|مركز|مرصد|مختبر|برنامج|مبادره|قانون|نظام|تشريع|اصلاح|عاصمه|مدينه|قريه|حديقه|بستان|مزرعه|اسطبل|مدرج|متحف|مسجد|جامع|قصر|برج|فرقه|كتيبه|وحده|وحدات|جيش|اسطول|حرس|شرطه|بريد|مخازن|صوامع|اهراء|ابار|مشروع|خطه|حمله|صندوق|وقف|اوقاف|ملجا|دار ايتام|احتفال|مهرجان|قمه|مؤتمر|موتمر|تحالف|اتحاد|نقابه|جمعيه)/;

const CAT: [CustomCategory, RegExp][] = [
  ['military', /(جيش|جيوش|جند|جنود|عسكر|عسكري|حرب|اكاديميه تجنيد|تجنيد|ضباط|ضابط|فرسان|فروسيه|سلاح|اسلحه|عتاد|ترسانه|تدريب الجنود|قلعه|حصن|حصون|ثكن|بحريه|اسطول|كتيبه|فرقه|وحدات|رماه|قتال|دفاع|حرس|مقاتل|حربي)/],
  ['health', new RegExp(`(مياه نظيفه|مياه الشرب|مستشفيات|بيمارستان|مصحه|${W('طب|طبي|طبيه')}|اطباء|صحه|علاج|وباء|اوبئه|امراض|دواء|صيدل|جراح|قابلات)`)],
  ['agriculture', new RegExp(`(${W('سد|سدود|ري|ترع|ابار|خزان|خزانات')}|مياه المطر|زراع|قمح|حبوب|غلال|مزارع|مزرعه|بساتين|نخيل|محاصيل|بذور|مواشي|خيول|اسطبل|صوامع|اهراء|مخازن الحبوب)`)],
  ['education', /(جامعه|مدرسه|مدارس|تعليم|يتعلم|طلاب|مكتبه|دار الحكمه|كتاتيب|معهد|كليه|محو الاميه|ترجمه|علوم|علماء|مرصد|معرفه)/],
  ['finance', new RegExp(`(بيت مال|بنك|مصرف|عمله|نقود|دنانير جديده|دينار جديد|${W('سك|سكه')}|ائتمان|اقراض|صندوق مال|ماليه|خزائن|ادخار|تضخم)`)],
  ['trade', /(تجار|تجاره|تجاري|تجاريه|سوق|اسواق|قوافل|منظمه تجاريه|شركه|ارباح التجاره|تصدير|استيراد|خان|موانئ تجاريه)/],
  ['intelligence', /(استخبار|جواسيس|جاسوس|عيون|مخابرات|جهاز امن|امن الدوله|تجسس|رصد الاعداء)/],
  ['justice', /(قضاء|قضاه|محاكم|محكمه|عدل|عداله|شرطه|حسبه|مظالم|سجون|فساد|نزاهه|رقابه)/],
  ['diplomacy', /(سفارات|سفاره|سفراء|دبلوماس|قمه|مؤتمر|موتمر|علاقات|ملوك|منظمه دوليه|مجلس دبلوماسي|حلف|وفود)/],
  ['religion', new RegExp(`(مسجد|مساجد|جامع كبير|اوقاف|${W('وقف|دين|فقه|حج')}|شريعه)`)],
  ['welfare', /(فقراء|فقير|ايتام|ارامل|رعايه|اعانه|اعانات|مجاني|مجانا|صدقات|مساكين|ملجا|اسكان|مساكن|معونه|ضمان|عاطلين)/],
  ['culture', new RegExp(`(وسام|اوسمه|نياشين|احتفال|مهرجان|فنون|${W('شعر|ادب|عيد')}|ثقافه|متحف|تاريخ|سباق|مسابقه|ترفيه)`)],
  ['infrastructure', new RegExp(`(${W('طريق|طرق|جسر|جسور|سور|قصر')}|ميناء|موانئ|مرفا|عاصمه|مدينه|اسوار|قناه|عمران|بريد|ابراج|مباني|تخطيط|منارات)`)],
  ['governance', /(مجلس شورى|مجلس شوري|شورى|شوري|وزارات|ديوان|اداره|اداري|حكومه|نظام حكم|مجلس|بيروقراط|موظفين|كتاب|ولايات|احصاء|سجلات|تنظيم الدوله)/],
  ['economy', /(اقتصاد|اقتصادي|اقتصاديا|ازدهار|انتاج|صناعه|مصنع|مصانع|حرف|ورش|ثروه|تنميه|نمو|منجم|مناجم|تعدين|حديد|نحاس|ذهب|فضه)/],
];

const FIELD_DEFAULT_NAME: Record<CustomCategory, string> = {
  military: 'المؤسسة العسكرية الملكية', economy: 'برنامج التنمية الملكي', trade: 'دار التجارة الملكية', finance: 'المصرف الملكي', education: 'دار العلم الملكية',
  health: 'البيمارستان الملكي', agriculture: 'مشروع الري والزراعة', infrastructure: 'مشروع العمران الملكي', intelligence: 'ديوان الأخبار السري', governance: 'الديوان الإداري الجديد',
  justice: 'ديوان العدل والمظالم', diplomacy: 'المجلس الدبلوماسي', culture: 'المهرجان الملكي', religion: 'ديوان الأوقاف', welfare: 'صندوق رعاية الفقراء',
};

function detectCategory(t: string): CustomCategory | null {
  // a few strong compound phrases first
  if (has(t, /(اكاديميه|كليه|معهد).*(عسكري|تجنيد|حرب|ضباط|فروسيه)|(تجنيد|عسكري).*(اكاديميه|معهد|كليه)/)) return 'military';
  if (has(t, /(عاصمه|مدينه) جديده/)) return 'infrastructure';
  if (has(t, /(تعليم|مدارس|جامعه).*(الفقراء|مجاني|ابناء)/)) return 'education';
  if (has(t, /طريق (تجاري|للقوافل|تجاره)|مؤسسه تجاريه|شركه تجاريه|منظمه تجاريه/)) return 'trade';
  let best: CustomCategory | null = null;
  let bestScore = 0;
  for (const [c, re] of CAT) {
    const m = t.match(N(re, 'g'));
    const score = m ? m.length : 0;
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

function detectKind(t: string, cat: CustomCategory): CustomKind {
  if (has(t, /(عاصمه|مدينه) جديده|(بناء|ابني|انشي|انشئ|اسس) (مدينه|عاصمه)/)) return 'city';
  if (has(t, /(قانون|قوانين|تشريع|يمنع|امنع|حظر|الزام|يلزم|الغاء|تحريم)/)) return 'law';
  if (has(t, /(مرصد|مختبر|مراكز البحث|مركز بحث|ابحاث|اختراع|دراسات)/)) return 'research';
  if (has(t, INSTITUTION_NOUN)) return has(t, /(بحث|تطوير الاسلحه)/) && !has(t, /(اكاديميه|جامعه|مستشفى|بيمارستان)/) ? 'research' : 'institution';
  if (has(t, /(اصلاح|اصلح|اعاده تنظيم|نظام حكم جديد|نظام جديد|نظام)/) && !has(t, THING_PHYSICAL)) return 'reform';
  if (has(t, THING_PHYSICAL)) return has(t, /طريق (تجاري|للقوافل)/) ? 'initiative' : 'building';
  if (has(t, /(برنامج|مجاني|مجانا|اعانه|دعم|منح|منحه|حمله|خصص|تخصيص)/)) return 'program';
  if (has(t, /(مبادره|دعوه|ادع|استضاف|قمه|مؤتمر|موتمر|احتفال|مهرجان)/)) return 'initiative';
  if (!has(t, THING)) return 'program'; // a strategic wish ("develop the economy") becomes a programme
  return cat === 'governance' || cat === 'justice' ? 'reform' : 'institution';
}
const INSTITUTION_NOUN = /(اكاديميه|جامعه|معهد|كليه|مدرسه|مكتبه|مستشفى|بيمارستان|مصحه|بنك|مصرف|ديوان|وزاره|هيئه|جهاز|مركز|شركه|مؤسسه|موسسه|منظمه|نقابه|جمعيه|دار [ء-ي]+|ترسانه|مصنع|ورشه|فرقه|كتيبه|وحده|حرس|شرطه|بريد|صندوق|ملجا)/;
const THING_PHYSICAL = new RegExp(`(${W('سد|سدود|جسر|طريق|طرق|سور|قصر|خان|برج|ابار')}|قناه|ميناء|مرفا|اسوار|قلعه|حصن|ثكنه|مخازن|صوامع|اهراء|منارات)`);

function detectScale(t: string, kind: CustomKind): CustomScale {
  if (has(t, /(عظيم|عظيمه|ضخم|ضخمه|كبرى|عملاق|اعظم|عشر سنوات|عشر سنين|عقد كامل|عشره اعوام)/)) return 'grand';
  if (has(t, /(كبير|كبيره|واسع|واسعه|خمس سنوات|خمس سنين|خمسه اعوام|سنوات|متكامل|شامل)/)) return kind === 'city' ? 'grand' : 'large';
  if (has(t, /(صغير|صغيره|متواضع|بسيط|بسيطه|تجريبي|تجريبيه|نواه|اولي)/)) return 'small';
  return kind === 'city' ? 'large' : 'medium';
}

function effectsFor(t: string, cat: CustomCategory, kind: CustomKind): CustomEffect[] {
  const e: CustomEffect[] = [];
  const add = (x: CustomEffect, when = true) => {
    if (when && !e.some((y) => y.target === x.target && y.group === x.group && y.building === x.building)) e.push(x);
  };
  switch (cat) {
    case 'military':
      add({ target: 'armyTraining' }, has(t, /(تدريب|تاهيل|كفاءه|اكاديميه|معسكر|كليه)/) || true);
      add({ target: 'officers' }, has(t, /(ضباط|ضابط|قاده|قائد|اكاديميه|كليه|تخريج|تاهيل)/));
      add({ target: 'armyEquipment' }, has(t, /(سلاح|اسلحه|عتاد|ترسانه|حداده|دروع|سيوف)/));
      add({ target: 'manpower' }, has(t, /(تجنيد|مجندين|متطوعين|احتياط|عدد الجنود)/));
      add({ target: 'armyMorale' }, has(t, /(معنويات|اوسمه|نياشين|شرف|حماسه)/));
      add({ target: 'research' }, has(t, /(بحث|ابحاث|تطوير|اختراع)/));
      add({ target: 'grantBuilding', building: 'walls' }, has(t, /(سور|قلعه|حصن|حصون|تحصين)/));
      add({ target: 'grantBuilding', building: 'barracks' }, has(t, /(ثكنه|ثكنات|معسكر)/));
      break;
    case 'education':
      add({ target: 'literacy' });
      add({ target: 'scholars' }, has(t, /(جامعه|علماء|تخريج|معهد|دار الحكمه|كليه|مرصد|ترجمه)/));
      add({ target: 'research' }, has(t, /(بحث|ابحاث|مرصد|اختراع|دراسات)/));
      add({ target: 'officials' }, has(t, /(اداره|كتاب|موظفين|دواوين)/));
      add({ target: 'groupLoyalty', group: 'farmers' }, has(t, /(فقراء|ابناء الفقراء|الفلاحين|مجاني)/));
      add({ target: 'grantBuilding', building: 'madrasa' }, has(t, /(مدرسه|مدارس|كتاتيب)/));
      break;
    case 'health':
      add({ target: 'health' });
      add({ target: 'grantBuilding', building: 'hospital' }, has(t, /(مستشفى|مستشفيات|بيمارستان|مصحه)/));
      add({ target: 'grantBuilding', building: 'aqueduct' }, has(t, /(مياه|قناه مياه|مياه نظيفه)/));
      add({ target: 'research' }, has(t, /(طب|ابحاث|بحث|دواء|علاج جديد)/));
      add({ target: 'unrest' }, has(t, /(فقراء|مجاني)/));
      break;
    case 'agriculture':
      add({ target: 'harvest' });
      add({ target: 'grantBuilding', building: 'irrigation' }, has(t, /(ري|سد|سدود|قنوات|ترع|ابار)/));
      add({ target: 'grantBuilding', building: 'granary' }, has(t, /(مخازن|اهراء|صوامع)/));
      add({ target: 'research' }, has(t, /(بحث|بذور|تطوير زراع|اختبار)/));
      add({ target: 'prosperity' });
      break;
    case 'infrastructure':
      add({ target: 'capital' }, kind === 'city' && has(t, /عاصمه/));
      add({ target: 'prosperity' });
      add({ target: 'grantBuilding', building: 'road' }, has(t, /(طريق|طرق|جسر|جسور)/));
      add({ target: 'grantBuilding', building: 'port' }, has(t, /(ميناء|مرفا|موانئ)/));
      add({ target: 'grantBuilding', building: 'walls' }, has(t, /(سور|اسوار)/));
      add({ target: 'trade' }, has(t, /(تجاره|قوافل|بريد)/));
      break;
    case 'trade':
      add({ target: 'trade' });
      add({ target: 'revenue' }, has(t, /(رسوم|ارباح|عوائد|دخل|مكوس)/));
      add({ target: 'diplomacy' }, has(t, /(ممالك|مجاوره|الجيران|دول|دولي|اعرض على|مشاركه)/));
      add({ target: 'grantBuilding', building: 'caravanserai' }, has(t, /(خان|قوافل|طريق تجاري)/));
      add({ target: 'grantBuilding', building: 'market' }, has(t, /سوق|اسواق/));
      add({ target: 'merchantConfidence' });
      break;
    case 'finance':
      add({ target: 'credit' }, has(t, /(بنك|مصرف|قروض|ائتمان|اقراض|ادخار)/));
      add({ target: 'inflation' }, has(t, /(عمله|نقود|دينار جديد|دنانير جديده|سك|تضخم|اسعار)/));
      add({ target: 'revenue' }, has(t, /(ارباح|عوائد|رسوم)/));
      add({ target: 'merchantConfidence' });
      break;
    case 'intelligence':
      add({ target: 'intel' });
      add({ target: 'corruption' }, has(t, /(فساد|رقابه|تفتيش|مراقبه|الوزراء|مشبوه)/));
      add({ target: 'legitimacy' }, has(t, /(امن الدوله|حمايه العرش)/));
      break;
    case 'justice':
      add({ target: 'corruption' });
      add({ target: 'unrest' });
      add({ target: 'legitimacy' }, has(t, /(عدل|عداله|مظالم|انصاف)/));
      break;
    case 'governance':
      add({ target: 'corruption' });
      add({ target: 'officials' }, has(t, /(موظفين|كتاب|اداره|وزاره|ديوان)/));
      add({ target: 'legitimacy' });
      add({ target: 'capital' }, kind === 'city');
      break;
    case 'diplomacy':
      add({ target: 'diplomacy' });
      add({ target: 'prestige' });
      add({ target: 'intel' }, has(t, /(سري|سريه|سرا)/));
      break;
    case 'culture':
      add({ target: 'prestige' });
      add({ target: 'legitimacy' });
      add({ target: 'unrest' }, has(t, /(احتفال|مهرجان|عيد)/));
      break;
    case 'religion':
      add({ target: 'legitimacy' });
      add({ target: 'groupLoyalty', group: 'clergy' });
      add({ target: 'unrest' });
      break;
    case 'welfare':
      add({ target: 'unrest' });
      add({ target: 'literacy' }, has(t, /(تعليم|مدارس|يتعلم)/));
      add({ target: 'health' }, has(t, /(علاج|صحه|طب)/));
      add({ target: 'groupLoyalty', group: 'farmers' }, has(t, /(فقراء|فلاحين|مساكين|العامه|الشعب)/));
      break;
    case 'economy':
      add({ target: 'prosperity' });
      add({ target: 'trade' });
      add({ target: 'merchantConfidence' }, has(t, /(تجار|ثقه|استثمار)/));
      add({ target: 'research' }, has(t, /(اختراع|تطوير|صناعه)/));
      break;
  }
  const abstract = kind === 'law' || kind === 'reform' || kind === 'program' || kind === 'initiative';
  return e.filter((x) => !(abstract && (x.target === 'grantBuilding' || x.target === 'capital'))).slice(0, 3);
}

const GROUP_WORDS: [Group, RegExp][] = [
  ['farmers', /(فلاح|فلاحين|فقراء|الشعب|العامه|مساكين|ابناء الفقراء)/],
  ['merchants', /(تجار|التجار|اسواق)/],
  ['scholars', /(علماء|طلاب|العلم)/],
  ['soldiers', /(جند|جنود|جيش|عسكر)/],
  ['nobles', /(اعيان|نبلاء|الاشراف)/],
  ['clergy', /(رجال الدين|الفقهاء|المساجد)/],
  ['officials', /(موظفين|كتاب|الدواوين)/],
  ['artisans', /(حرفيين|صناع|الحرف)/],
];
const DEFAULT_REACTIONS: Record<CustomCategory, { group: Group; sign: 1 | -1 }[]> = {
  military: [{ group: 'soldiers', sign: 1 }], economy: [{ group: 'merchants', sign: 1 }], trade: [{ group: 'merchants', sign: 1 }], finance: [{ group: 'merchants', sign: 1 }],
  education: [{ group: 'scholars', sign: 1 }], health: [{ group: 'farmers', sign: 1 }], agriculture: [{ group: 'farmers', sign: 1 }], infrastructure: [{ group: 'artisans', sign: 1 }],
  intelligence: [{ group: 'officials', sign: -1 }], governance: [{ group: 'officials', sign: 1 }], justice: [{ group: 'farmers', sign: 1 }, { group: 'nobles', sign: -1 }],
  diplomacy: [{ group: 'merchants', sign: 1 }], culture: [{ group: 'artisans', sign: 1 }], religion: [{ group: 'clergy', sign: 1 }], welfare: [{ group: 'farmers', sign: 1 }, { group: 'nobles', sign: -1 }],
};

function reactionsFor(t: string, cat: CustomCategory, kind: CustomKind): { group: Group; sign: 1 | -1 }[] {
  const out = [...DEFAULT_REACTIONS[cat]];
  for (const [g, re] of GROUP_WORDS) {
    if (!has(t, re) || out.some((r) => r.group === g)) continue;
    // "against" words turn it into resentment
    const against = has(t, new RegExp(`(ضد|على حساب|من|امنع|منع|يمنع|ضريبه على|نقلل)\\s*(ال)?${re.source}`));
    out.push({ group: g, sign: against ? -1 : 1 });
  }
  if (kind === 'law' && !out.some((r) => r.sign === -1)) out.push({ group: 'nobles', sign: -1 }); // every new law has someone who resents it
  return out.slice(0, 3);
}

// cut the object phrase out of the original text: "آمر ببناء أكاديمية تجنيد وتأهيل عسكري لتدريب…" -> "أكاديمية تجنيد وتأهيل عسكري"
const VERB_RAW = /(?:^|\s)(?:آمر\s+)?(?:أ?ب?بناء|أبني|ابني|نبني|ب?إنشاء|ب?انشاء|أنشئ|انشئ|ننشئ|أنشي|ب?تأسيس|ب?تاسيس|أسس|اسس|أؤسس|اؤسس|نؤسس|أقيم|ب?إقامة|افتح|أفتح|نفتح|ب?افتتاح|سوّ|سو|سوي|أسوي|اسوي|نسوي|اطلق|أطلق|ب?إطلاق|اصدر|أصدر|ب?إصدار|سن|أسن|استحدث|ب?استحداث|خصص|أخصص|ب?تخصيص|طوّر|طور|أطور|اطور|ب?تطوير|نظّم|نظم|ب?تنظيم|شيّد|شيد|ب?تشييد|جهّز|جهز|أجهز|أعلن|اعلن|ب?إعلان|ب?فرض|ب?منع|امنع|أمنع|ب?إلغاء|كوّن|كون|ب?تكوين|شكّل|شكل|ب?تشكيل|أوجد|ب?إيجاد|ب?إصلاح|أصلح|اصلح|ب?استضافة|ب?دعوة|ادع|أدع)\s+/;
const CUT = /(\s+(?:لت|لل|ل(?=[ء-ي]{3,}\s)|في\s|فى\s|على\s|بحيث|عشان|علشان|حتى|كي\s|لأجل|من أجل|يكون|تكون|وأ|وا(?=خصص|عطي|عرض|بي)|بميزانية|بتكلفة|خلال|مع\s|ونخلي|وأخلي|واخلي|وتخلي)|[،,.؟!:])/;

export function extractName(text: string): string {
  const m = text.match(VERB_RAW);
  if (!m || m.index === undefined) return '';
  let rest = text.slice(m.index + m[0].length).trim();
  rest = rest.replace(/^(لي|لنا|لنا\s|ال(?=\s))\s*/, '');
  const cut = rest.match(CUT);
  if (cut && cut.index !== undefined && cut.index > 2) rest = rest.slice(0, cut.index);
  const words = rest.split(/\s+/).filter(Boolean).slice(0, 7);
  if (words[0]) words[0] = words[0].replace(/(ًا|اً)$/, '');
  const name = words.join(' ').replace(/^(جديد|جديدة)\s+/, '').trim();
  return name.length >= 3 && name.length <= 60 ? name : '';
}

function findPlace(state: GameState, fid: number, t: string): number | undefined {
  // a town or province of ours named in the order
  for (const p of state.provinces) {
    if (p.owner !== fid) continue;
    for (const nm of [p.settlement.name, p.name]) {
      const n = normalizeAr(nm).replace(/^ال/, '');
      if (n.length >= 3 && t.includes(n)) return p.id;
    }
  }
  if (has(t, /(العاصمه|عاصمتنا|القصر)/) && !has(t, /عاصمه جديده/)) return state.factions[fid].capital;
  return undefined;
}

export interface DesignOutcome {
  spec: CustomSpec;
  /** short Arabic note on how the order was read (shown to the player) */
  note: string;
}

// a verb that creates something by itself ("build", "found", "open", "issue"…), as opposed to a bare wish ("I want")
const STRONG = /(^|\s)(ب?بناء|ابني|نبني|يبني|ابنوا|ب?انشاء|انشي|انشئ|ننشي|ننشئ|انشئوا|ب?تاسيس|اسس|اوسس|اؤسس|نوسس|نؤسس|اسسوا|اقيم|ب?اقامه|افتح|نفتح|افتتح|ب?افتتاح|سو|سوي|اسوي|نسوي|سووا|اعمل|نعمل|اطلق|نطلق|ب?اطلاق|اصدر|نصدر|ب?اصدار|سن|اسن|استحدث|ب?استحداث|شيد|اشيد|ب?تشييد|اعلن|نعلن|كون|اكون|ب?تكوين|شكل|اشكل|ب?تشكيل|اوجد|ب?ايجاد|ب?استضافه|استضف|احفر|ب?حفر|اصنع|نصنع|ب?صناعه|امنح|ب?منح|ارسل|جهز|اجهز|ب?تجهيز)(?=\s|$)/;

/** Is this order (also) a request to create something? */
export function wantsCreation(text: string): boolean {
  const t = normalizeAr(text);
  // "build/found/open/issue … anything" is a creation even if the thing is unheard of;
  // a bare wish ("I want …") needs something creatable named in it
  if (has(t, STRONG) && extractName(text)) return true;
  return has(t, FOUND) && (has(t, THING) || detectCategory(t) !== null);
}

/** Turn the ruler's words into a design. Returns null only when nothing creatable is asked. */
export function designFromText(state: GameState, seat: Seat, text: string, whole = text): DesignOutcome | null {
  const t = normalizeAr(text);
  const all = normalizeAr(whole); // size, pace and partners may be said elsewhere in the order
  if (!wantsCreation(text)) return null;
  const fid = state.players[seat].faction;
  const cat = detectCategory(t) ?? (has(t, /(قانون|نظام|تشريع)/) ? 'justice' : has(t, /(وسام|اوسمه|نياشين)/) ? 'culture' : 'economy');
  const kind = detectKind(t, cat);
  const scale = detectScale(all, kind);
  const phased = has(all, /(مراحل|تدريجي|تدريجيا|على سنوات|على خمس|على عشر|خلال عشر|خلال خمس|اقساط|ميزانيه على|سنوات)/);
  const joint = has(all, seat === 'saud' ? /(لينا|الملكه|انا ولينا|نحن الاثنين|مشترك|مشتركه|بيننا|مع التاج الاخر)/ : /(سعود|الملك|انا وسعود|نحن الاثنين|مشترك|مشتركه|بيننا|مع التاج الاخر)/);
  const name = (has(t, THING) ? extractName(text) : '') || programName(cat, kind, t);
  const location = (kind === 'city' ? findPlace(state, fid, t) ?? pickNewCityPlace(state, fid) : findPlace(state, fid, t)) ?? state.factions[fid].capital;
  const spec: CustomSpec = {
    name,
    kind,
    category: cat,
    scale,
    location,
    purpose: text.trim().slice(0, 300),
    effects: effectsFor(t, cat, kind),
    reactions: reactionsFor(t, cat, kind),
    phased,
    partner: joint ? otherSeat(seat) : null,
    share: joint ? 0.5 : undefined,
  };
  const notes: string[] = [`قرأ الديوان الأمر: ${kindAr(kind)} في المجال ${fieldAr(cat)}`];
  if (phased) notes.push('على مراحل');
  if (joint) notes.push('مشروعًا مشتركًا مع التاج الآخر');
  return { spec, note: notes.join('، ') + '.' };
}

function programName(cat: CustomCategory, kind: CustomKind, t: string): string {
  if (kind !== 'program') return FIELD_DEFAULT_NAME[cat];
  if (cat === 'education') return has(t, /(فقراء|مجاني)/) ? 'برنامج التعليم المجاني للفقراء' : 'برنامج التعليم الملكي';
  if (cat === 'welfare') return 'برنامج رعاية المحتاجين';
  if (cat === 'health') return 'برنامج العلاج والرعاية الصحية';
  if (cat === 'economy') return has(t, /(بدون|دون|من غير).{0,12}ضرائب/) ? 'برنامج التنمية الاقتصادية بلا ضرائب جديدة' : 'برنامج التنمية الاقتصادية';
  if (cat === 'military') return 'برنامج تطوير الجيش';
  if (cat === 'agriculture') return 'برنامج دعم الزراعة';
  if (cat === 'trade') return 'برنامج تنشيط التجارة';
  return FIELD_DEFAULT_NAME[cat];
}

function pickNewCityPlace(state: GameState, fid: number): number | undefined {
  const f = state.factions[fid];
  const options = state.provinces
    .filter((p) => p.owner === fid && p.controller === fid && p.id !== f.capital && p.terrain !== 'desert' && p.terrain !== 'mountains')
    .sort((a, b) => Number(b.river) + Number(b.coastal) - (Number(a.river) + Number(a.coastal)) || b.prosperity - a.prosperity);
  return options[0]?.id;
}

const kindAr = (k: CustomKind) => ({ institution: 'مؤسسة', building: 'منشأة', law: 'قانون', reform: 'إصلاح', program: 'برنامج', research: 'مشروع بحث', initiative: 'مبادرة', city: 'مدينة' })[k];
const fieldAr = (c: CustomCategory) => ({ military: 'العسكري', economy: 'الاقتصادي', trade: 'التجاري', finance: 'المالي', education: 'التعليمي', health: 'الصحي', agriculture: 'الزراعي', infrastructure: 'العمراني', intelligence: 'الاستخباري', governance: 'الإداري', justice: 'القضائي', diplomacy: 'الدبلوماسي', culture: 'الثقافي', religion: 'الديني', welfare: 'الاجتماعي' })[c];

/** Split a multi-part order into clauses ("أؤسس جامعة وأخلي التعليم مجاني") and design each one that creates something. */
export function designsFromText(state: GameState, seat: Seat, text: string): DesignOutcome[] {
  const parts = text.split(/\s+(?:و(?=(?:أ|ا|ن|ن?ب)?(?:بني|نشئ|نشي|سس|ؤسس|خلي|خصص|طلق|صدر|فتح|سوي|عمل|جعل|طور|قيم))|ثم\s+|وكذلك\s+|وأيضًا\s+|وايضا\s+)/).map((x) => x.trim()).filter((x) => x.length > 3);
  const out: DesignOutcome[] = [];
  if (parts.length > 1) for (const p of parts.slice(0, 3)) {
    const d = designFromText(state, seat, p, text);
    if (d) out.push({ ...d, spec: { ...d.spec, purpose: text.trim().slice(0, 300) } });
  }
  if (!out.length) {
    const d = designFromText(state, seat, text);
    if (d) out.push(d);
  }
  // the same thing twice is one design
  return out.filter((d, i) => out.findIndex((x) => x.spec.name === d.spec.name) === i);
}

/** Requests that ask the council to sit (and maybe the other crown to join). */
export function wantsCouncil(text: string): { council: boolean; summit: boolean } {
  const t = normalizeAr(text);
  const founding = has(t, /(اسس|اوسس|انشي|انشئ|ب?تاسيس|ب?انشاء|شكل|اشكل|كون|اكون|ب?تشكيل|ب?تكوين|استحدث)\s+(ال)?مجلس/);
  const council = !founding && (has(t, /(اجمع|اجمعوا|اعقد|اعقدوا|استدع|استدعوا|نادوا|ادع|ادعوا|احضر|احضروا)[^.]{0,30}(مجلس|الوزراء|الديوان|كل وزير)/) || has(t, /(ابي|ابغى|اريد|نبي)\s+(مجلس الوزراء|مجلس الحكم|الوزراء|اجتماع)/) || has(t, /كل وزير يعطيني رايه|راي كل وزير|اجتماع (طارئ|للمجلس)/));
  const summit = council && has(t, /(لينا|الملكه|سعود|الملك|التاج الاخر)/);
  return { council, summit };
}

/** Plainly impossible wishes, with the reason the world gives. */
export function impossibility(text: string): string | null {
  const t = normalizeAr(text);
  if (has(t, /(لا يهزم|لا يقهر|ينتصر دائما|نصر مضمون|اهزم كل|اقضي على كل|احكم العالم كله|سيطر على العالم)/)) return 'لا يملك أحد في هذا العالم ضمان النصر ولا السيطرة على الدنيا بأمر واحد؛ يمكن الاستعداد والتحالف والتدريب، والنتيجة يقررها الميدان.';
  if (has(t, /(احي الموتى|احيي الموتى|الخلود|اعيش للابد|اعيش الى الابد|لا اموت|للابد|خالد الى الابد|لا يموت|سحر|معجزه|طيران|يطير|اله)/)) return 'هذا خارج ما تسمح به طبيعة العالم ومعارف ذلك العصر؛ يمكن العناية بالصحة والأطباء، أما ما فوق ذلك فلا يأمر به ملك.';
  if (has(t, /(مليون دينار|ذهب بلا حدود|مال لا ينتهي|اطبع ذهب|اخلق ذهب)/) && !has(t, /(ابني|بنك|مصرف)/)) return 'المال في هذا العالم يُجبى ويُكسب ويُقترض ولا يُخلق بأمر؛ يمكن إصلاح الضرائب والتجارة أو الاقتراض، ولكل منها ثمن.';
  return null;
}

// ------------------------------------------------------------------ 3.0: routine, summons, ambitions

const firstNumber = (t: string, near?: RegExp): number | null => {
  const m = near ? t.match(new RegExp(`(\\d[\\d,]*)\\s*${near.source}`)) : t.match(/(\d[\d,]*)/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};

/** Standing policies asked in plain words: «ادفعوا رواتب الجند تلقائيًا»، «لا تنزل الخزينة عن ٢٠٠٠». */
export function standingFromText(text: string): Partial<import('./types').StandingPolicies> | null {
  const t = normalizeAr(text);
  const routine = has(t, /(تلقاي|دايما|كل شهر|بشكل دايم|سياسه دايمه|باستمرار|من نفسكم|بدون ما ارجع لي|دون الرجوع)/);
  const out: Partial<import('./types').StandingPolicies> = {};
  const rm = N(/(احتياطي|لا تنزل الخزينه عن|لا تقل الخزينه عن|ابقوا في الخزينه|خلوا في الخزينه|حد ادنى للخزينه)/).exec(t);
  if (rm) {
    const n = firstNumber(t.slice(rm.index));
    if (n !== null) out.reserve = n;
  }
  const pm = routine ? N(/(رواتب|متاخرات|اجور|معاشات)/).exec(t) : null;
  if (pm && has(t, /(الجند|الجيش|العسكر|الجنود)/)) {
    const tail = rm && rm.index > pm.index ? t.slice(pm.index, rm.index) : t.slice(pm.index);
    out.payArmy = firstNumber(tail) ?? 500;
  }
  if (routine && has(t, /(حبوب|قمح|غذا|طعام|ميره)/) && has(t, /(استورد|اشتر|وفر|جيبوا|اجلبوا)/)) {
    out.foodBelow = firstNumber(t, /(شهر|اشهر|شهور)/) ?? 2;
    out.foodBudget = firstNumber(t, /(دينار|د)/) ?? 400;
  }
  if (has(t, /(جددوا|جدد|تجديد)/) && has(t, /(الاتفاقات|الاتفاقيات|المعاهدات|العهود|التحالفات)/)) out.keepTreaties = true;
  if (has(t, /(كملوا|واصلوا|استمروا في)\s+(البناء|المشاريع|العمل)/) && routine) out.continueWorks = true;
  return Object.keys(out).length ? out : null;
}

const OFFICE_WORDS: [RegExp, import('./types').Portfolio][] = [
  [/وزير الحرب|وزير الدفاع|قايد الجيش|وزير الجيش/, 'military'],
  [/وزير المال|وزير الماليه|وزير الخزينه|وزير الماليه/, 'finance'],
  [/وزير الخارجيه|السفير/, 'foreign'],
  [/صاحب الخبر|الاستخبارات|المخابرات|رييس العيون/, 'intelligence'],
  [/قاضي القضاه|القاضي|وزير العدل/, 'justice'],
  [/ناظر الزراعه|وزير الزراعه/, 'agriculture'],
  [/ناظر العمران|وزير البناء|وزير العمران/, 'infrastructure'],
  [/المحتسب|ناظر الرعايه|وزير الرعايه/, 'welfare'],
];

/** «نادوا وزير الحرب، عندي خطة» — summon one person to a private audience. */
export function summonFromText(state: GameState, seat: Seat, text: string): { char: number; name: string } | null {
  const t = normalizeAr(text);
  if (!has(t, /(نادوا|ناد|ادعوا|استدعوا|استدع|احضروا|ابي اكلم|ابغى اكلم|اريد ان اكلم|ابي اقابل|ابغى اقابل|ابي اجتمع مع|خلوني اكلم|اجمعوني مع|ابي اناقش مع)/)) return null;
  const f = state.factions[state.players[seat].faction];
  for (const [re, port] of OFFICE_WORDS) {
    if (!has(t, re)) continue;
    const c = state.characters.find((x) => x.id === f.council[port]);
    if (c && c.alive && c.imprisonedBy < 0) return { char: c.id, name: c.name };
  }
  for (const c of state.characters) {
    if (!c.alive || c.faction !== f.id || c.id === f.ruler || c.name.length < 3) continue;
    if (t.includes(normalizeAr(c.name))) return { char: c.id, name: c.name };
  }
  return null;
}

/** Words of ambition («طموحي…»، «هدفنا…»), as opposed to a single order. */
export function wantsAmbition(text: string): { explicit: boolean; shared: boolean } {
  const t = normalizeAr(text);
  const explicit = has(t, /(طموحي|طموحنا|هدفي|هدفنا|حلمي|حلمنا|اطمح|نطمح|غايتي|غايتنا|ابي اصير|نبي نصير|ابي اكون|نبي نكون|اريد ان اصبح|نريد ان نصبح|ابي يذكرني التاريخ)/);
  const superlative = has(t, /(اعظم|اقوى|اجمل|اغنى|اكبر)\s+\S+\s+(في|بال)\s*(العالم|الدنيا|التاريخ)/);
  const shared = has(t, /(لينا|سعود|الملكه|التاج الاخر|معا|مع بعض|سوا|نحن الاثنين|كلنا)/) && has(t, /(نبي|نريد|نطمح|هدفنا|طموحنا|حلمنا|نصير|نكون|معا|مع بعض|سوا)/);
  return { explicit: explicit || superlative, shared };
}

// ------------------------------------------------------------------ 3.0: budgets, discussions, goals

const BUDGET_WORDS: [RegExp, keyof import('./types').Faction['spending'], string][] = [
  [/(مدارس|المدارس|التعليم|تعليم|العلم|الكتاتيب|المعلمين)/, 'education', 'التعليم'],
  [/(الفقرا|الفقراء|الرعايه|المحتاجين|الايتام|الصحه|المستشفيات|البيمارستان)/, 'welfare', 'الرعاية'],
  [/(الطرق|الجسور|الصيانه|الاسوار|القنوات|البنيه)/, 'maintenance', 'الصيانة والعمران'],
  [/(الجند|الجيش|العسكر|الجنود)/, 'militaryPay', 'رواتب الجند'],
  [/(العيون|الجواسيس|الاستخبارات|صاحب الخبر|ديوان الخبر)/, 'intel', 'ديوان الخبر'],
  [/(الموظفين|الكتاب|الولاه|الاداره)/, 'officialPay', 'رواتب الكتّاب والولاة'],
];

/** «خصصوا ميزانية لتطوير المدارس» → a real spending order. */
export function budgetFromText(state: GameState, seat: Seat, text: string): { kind: keyof import('./types').Faction['spending']; level: number; label: string } | null {
  const t = normalizeAr(text);
  if (!has(t, /(خصص|خصصوا|زيد|زيدوا|ارفع|ارفعوا|ضاعف|ضاعفوا|ادعم|ادعموا|انفق|انفقوا|صرف|اصرفوا|ابي اصرف)/) || !has(t, /(ميزانيه|ميزانيات|انفاق|مخصص|مخصصات|اموال|فلوس|دعم|مال)/)) return null;
  const f = state.factions[state.players[seat].faction];
  for (const [re, kind, label] of BUDGET_WORDS) {
    if (!has(t, re)) continue;
    const pctM = t.match(/(\d+)\s*%/);
    const level = pctM ? Math.min(2, Math.max(0, Number(pctM[1]) / 100)) : Math.min(2, Math.round((f.spending[kind] + 0.3) * 100) / 100);
    return { kind, level, label };
  }
  return null;
}

const DISCUSS_DOMAIN: [RegExp, import('./types').Portfolio][] = [
  [/(الجيش|الجند|العسكر|الحرب|الدفاع)/, 'military'],
  [/(المال|الخزينه|الضرايب|الاقتصاد|التجاره)/, 'finance'],
  [/(الجيران|السفارات|الدبلوماسيه|الممالك|الحلف)/, 'foreign'],
  [/(الزراعه|المحاصيل|القمح|الري)/, 'agriculture'],
  [/(البناء|العمران|الطرق|المدن)/, 'infrastructure'],
  [/(الفقرا|الرعايه|الصحه|الناس)/, 'welfare'],
  [/(العدل|القضاء|الفساد)/, 'justice'],
  [/(الجواسيس|الامن|المؤامرات|المخابرات)/, 'intelligence'],
];

/** «عندي فكرة لتطوير الجيش، خلونا نناقشها» — talk it through with the minister of that field. */
export function discussionFromText(state: GameState, seat: Seat, text: string): { char: number; name: string } | null {
  const t = normalizeAr(text);
  if (!has(t, /(نناقش|نتناقش|نتكلم|نتباحث|عندي فكره|عندي خطه|عندي اقتراح|ابي اشاور|ابي استشير|خلونا نشوف|ابي رايكم)/)) return null;
  const f = state.factions[state.players[seat].faction];
  for (const [re, port] of DISCUSS_DOMAIN) {
    if (!has(t, re)) continue;
    const c = state.characters.find((x) => x.id === f.council[port]);
    if (c && c.alive && c.imprisonedBy < 0) return { char: c.id, name: c.name };
  }
  return null;
}

/** «أبي أحقق مع الوزير بدون ما يدري أحد» — a quiet investigation of a named or suspected minister. */
export function investigationFromText(state: GameState, seat: Seat, text: string): { chars: { id: number; name: string }[]; named: boolean } | null {
  const t = normalizeAr(text);
  if (!has(t, /(احقق|حققوا|تحقيق|تحققوا|راقبوا|ابي اعرف حقيقه|تحروا|تحري)/)) return null;
  const f = state.factions[state.players[seat].faction];
  for (const [re, port] of OFFICE_WORDS) {
    if (!has(t, re)) continue;
    const c = state.characters.find((x) => x.id === f.council[port]);
    if (c && c.alive) return { chars: [{ id: c.id, name: c.name }], named: true };
  }
  for (const c of state.characters) if (c.alive && c.faction === f.id && c.id !== f.ruler && c.name.length >= 3 && t.includes(normalizeAr(c.name))) return { chars: [{ id: c.id, name: c.name }], named: true };
  if (!has(t, /(الوزير|وزير|المسوول|احد الوزرا|الوزرا)/)) return null;
  // no name given: the ministers the crown has least reason to trust, as far as it can know
  const ministers = Object.values(f.council).map((id) => state.characters.find((x) => x.id === id)).filter((c): c is NonNullable<typeof c> => !!c && c.alive && c.imprisonedBy < 0);
  ministers.sort((a, b) => a.opinionOfRuler - b.opinionOfRuler);
  return { chars: ministers.slice(0, 3).map((c) => ({ id: c.id, name: c.name })), named: false };
}

/** Broad goals («أبي أحل مشكلة الفقر بدون رفع الضرائب»): the levers the realm really has. */
export function goalFromText(text: string): 'poverty' | 'economy' | 'army' | 'learning' | 'health' | 'stability' | null {
  const t = normalizeAr(text);
  if (!has(t, /(احل|حل|نحل|اعالج|نعالج|اطور|نطور|تطوير|احسن|نحسن|تحسين|ارفع مستوى|اقضي على|مشكله|ازمه|خطه)/)) return null;
  if (has(t, /(الفقر|الفقرا|الفقراء|العوز|الجوع)/)) return 'poverty';
  if (has(t, /(الاقتصاد|التجاره|الخزينه|الدخل|الثروه)/)) return 'economy';
  if (has(t, /(الجيش|الجند|العسكر|الدفاع)/)) return 'army';
  if (has(t, /(التعليم|المدارس|العلم|الجهل)/)) return 'learning';
  if (has(t, /(الصحه|الوبا|الامراض|المستشفيات)/)) return 'health';
  if (has(t, /(الاستقرار|الفوضى|الاضطراب|الثوره|الامن)/)) return 'stability';
  return null;
}
