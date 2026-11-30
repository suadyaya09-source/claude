// Tunable balance tables. All economic quantities are in dinars per month
// unless noted. Food is measured in monthly rations (one person, one month).

import type { Building, Government, Group, Klass, Portfolio, Terrain, UnitType, FactionKind, Difficulty } from './types';

export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR;
export const FOREVER = 1e9;

export const MONTH_NAMES = [
  'كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران',
  'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول',
];

/** Share of the annual harvest gathered in each month (sums to 1). */
export const HARVEST = [0.0, 0.0, 0.04, 0.12, 0.26, 0.22, 0.06, 0.08, 0.12, 0.07, 0.03, 0.0];

export const BASE_GRAIN_PRICE = 0.05; // dinars per ration at price level 1

export interface TerrainInfo {
  ar: string;
  fertility: number; // food per farmer multiplier
  capacity: number; // population capacity multiplier
  move: number; // movement cost (days per crossing, base)
  defense: number; // defender multiplier
  cavalry: number; // cavalry effectiveness
  archers: number;
  disease: number; // disease transmissibility multiplier
  attrition: number; // monthly attrition for armies
}

export const TERRAIN: Record<Terrain, TerrainInfo> = {
  sea: { ar: 'بحر', fertility: 0, capacity: 0, move: 4, defense: 1, cavalry: 1, archers: 1, disease: 1, attrition: 0 },
  plains: { ar: 'سهول', fertility: 1.1, capacity: 1.0, move: 6, defense: 1.0, cavalry: 1.25, archers: 1.0, disease: 1.0, attrition: 0.004 },
  valley: { ar: 'وادٍ خصيب', fertility: 1.55, capacity: 1.5, move: 6, defense: 1.05, cavalry: 1.05, archers: 1.0, disease: 1.25, attrition: 0.004 },
  desert: { ar: 'صحراء', fertility: 0.22, capacity: 0.2, move: 10, defense: 1.0, cavalry: 1.3, archers: 0.95, disease: 0.6, attrition: 0.03 },
  steppe: { ar: 'بادية', fertility: 0.6, capacity: 0.45, move: 7, defense: 1.0, cavalry: 1.35, archers: 1.05, disease: 0.7, attrition: 0.012 },
  hills: { ar: 'تلال', fertility: 0.8, capacity: 0.7, move: 9, defense: 1.25, cavalry: 0.8, archers: 1.2, disease: 0.85, attrition: 0.008 },
  mountains: { ar: 'جبال', fertility: 0.45, capacity: 0.4, move: 14, defense: 1.5, cavalry: 0.5, archers: 1.25, disease: 0.7, attrition: 0.02 },
  oasis: { ar: 'واحة', fertility: 1.3, capacity: 0.75, move: 8, defense: 1.05, cavalry: 1.2, archers: 1.0, disease: 1.1, attrition: 0.01 },
  marsh: { ar: 'أهوار', fertility: 0.95, capacity: 0.8, move: 12, defense: 1.2, cavalry: 0.5, archers: 0.9, disease: 1.6, attrition: 0.02 },
};

export interface UnitInfo {
  ar: string;
  wage: number; // dinars / man / month (mobilized)
  raise: number; // one-off dinars / man
  food: number; // rations / man / month
  power: number; // melee
  ranged: number; // skirmish phase
  pursuit: number;
  speed: number; // movement multiplier (lower is faster)
  minTrain: number; // starting training
}

export const UNITS: Record<UnitType, UnitInfo> = {
  infantry: { ar: 'مشاة', wage: 0.16, raise: 1.2, food: 1, power: 1.0, ranged: 0.1, pursuit: 0.3, speed: 1.0, minTrain: 0.3 },
  archers: { ar: 'رماة', wage: 0.21, raise: 1.7, food: 1, power: 0.6, ranged: 1.2, pursuit: 0.2, speed: 1.0, minTrain: 0.35 },
  cavalry: { ar: 'فرسان', wage: 0.5, raise: 4.5, food: 2.2, power: 1.8, ranged: 0.3, pursuit: 1.6, speed: 0.65, minTrain: 0.4 },
  guards: { ar: 'حرس الصفوة', wage: 0.95, raise: 7, food: 1.3, power: 2.5, ranged: 0.2, pursuit: 0.6, speed: 0.95, minTrain: 0.75 },
  siege: { ar: 'سلاح الحصار', wage: 0.6, raise: 6, food: 1.2, power: 0.35, ranged: 0.6, pursuit: 0, speed: 1.5, minTrain: 0.4 },
  scouts: { ar: 'طلائع', wage: 0.35, raise: 2.4, food: 1.6, power: 0.6, ranged: 0.4, pursuit: 0.9, speed: 0.6, minTrain: 0.4 },
};

/** Garrison (demobilized) armies cost this share of full wages. */
export const GARRISON_WAGE = 0.7;
export const SHIP_UPKEEP = 3.2;
export const SHIP_COST = 70;
export const SHIP_CAPACITY = 120; // men per ship

export interface BuildingInfo {
  ar: string;
  cost: number;
  days: number;
  upkeep: number; // monthly
  max: number;
  desc: string;
  needs?: (p: { coastal: boolean; river: boolean; terrain: Terrain }) => boolean;
}

export const BUILDING_INFO: Record<Building, BuildingInfo> = {
  irrigation: { ar: 'قنوات الري', cost: 1400, days: 240, upkeep: 12, max: 3, desc: 'يرفع غلّة الأرض ويخفف أثر الجفاف', needs: (p) => p.terrain !== 'mountains' && p.terrain !== 'desert' },
  granary: { ar: 'الأهراء', cost: 700, days: 120, upkeep: 6, max: 3, desc: 'تحفظ المخزون وتقلل التلف' },
  market: { ar: 'السوق الكبير', cost: 1100, days: 180, upkeep: 8, max: 3, desc: 'يزيد التجارة وفرص العمل في المدن' },
  caravanserai: { ar: 'الخان', cost: 900, days: 150, upkeep: 7, max: 2, desc: 'يجذب القوافل ويؤمّن طرق التجارة' },
  road: { ar: 'الطرق', cost: 800, days: 180, upkeep: 6, max: 3, desc: 'تسرّع حركة الجيوش وتوزيع الغذاء' },
  walls: { ar: 'الأسوار والحصون', cost: 1600, days: 300, upkeep: 14, max: 4, desc: 'تحمي الإقليم من الحصار والاقتحام' },
  port: { ar: 'الميناء', cost: 1500, days: 270, upkeep: 12, max: 3, desc: 'تجارة بحرية وأسطول', needs: (p) => p.coastal },
  madrasa: { ar: 'المدرسة', cost: 900, days: 210, upkeep: 10, max: 3, desc: 'ترفع التعليم وتخرّج العلماء والكتّاب' },
  hospital: { ar: 'البيمارستان', cost: 1000, days: 210, upkeep: 12, max: 2, desc: 'يحسن الصحة العامة ويحد من الأوبئة' },
  aqueduct: { ar: 'قناة المياه', cost: 1300, days: 270, upkeep: 9, max: 2, desc: 'مياه نظيفة للمدن وصحة أفضل' },
  barracks: { ar: 'الثكنات', cost: 1000, days: 180, upkeep: 10, max: 2, desc: 'تدريب أسرع وتجنيد أرخص' },
  workshop: { ar: 'دور الصناعة', cost: 1200, days: 210, upkeep: 9, max: 3, desc: 'تزيد إنتاج الحرفيين والعتاد' },
};

export const KLASS_AR: Record<Klass, string> = {
  farmers: 'الفلاحون',
  artisans: 'الحرفيون',
  merchants: 'التجار',
  nobles: 'الأعيان',
  clergy: 'رجال الدين',
  scholars: 'العلماء',
  officials: 'الكتّاب والموظفون',
};

export const GROUP_AR: Record<Group, string> = {
  farmers: 'الفلاحون',
  merchants: 'التجار',
  artisans: 'الحرفيون',
  nobles: 'الأعيان والنبلاء',
  scholars: 'العلماء',
  officials: 'الكتّاب والموظفون',
  clergy: 'المؤسسة الدينية',
  soldiers: 'الجند',
};

export const PORTFOLIO_AR: Record<Portfolio, string> = {
  finance: 'وزير المال',
  military: 'وزير الحرب',
  foreign: 'وزير الخارجية',
  intelligence: 'صاحب الخبر',
  justice: 'قاضي القضاة',
  agriculture: 'ناظر الزراعة',
  infrastructure: 'ناظر العمران',
  welfare: 'المحتسب وناظر الرعاية',
};

export const PORTFOLIO_STAT: Record<Portfolio, 'int' | 'mar' | 'dip' | 'ste' | 'itg'> = {
  finance: 'ste',
  military: 'mar',
  foreign: 'dip',
  intelligence: 'itg',
  justice: 'int',
  agriculture: 'ste',
  infrastructure: 'ste',
  welfare: 'int',
};

export const KIND_TITLE: Record<FactionKind, { m: string; f: string }> = {
  empire: { m: 'الإمبراطور', f: 'الإمبراطورة' },
  sultanate: { m: 'السلطان', f: 'السلطانة' },
  kingdom: { m: 'الملك', f: 'الملكة' },
  emirate: { m: 'الأمير', f: 'الأميرة' },
  tribal: { m: 'الشيخ', f: 'الشيخة' },
  citystate: { m: 'الحاكم', f: 'الحاكمة' },
  republic: { m: 'رئيس مجلس التجار', f: 'رئيسة مجلس التجار' },
  imamate: { m: 'الإمام', f: 'الإمامة' },
};

export const KIND_AR: Record<FactionKind, string> = {
  empire: 'إمبراطورية',
  sultanate: 'سلطنة',
  kingdom: 'مملكة',
  emirate: 'إمارة',
  tribal: 'حلف قبلي',
  citystate: 'مدينة حرّة',
  republic: 'جمهورية تجارية',
  imamate: 'إمامة',
};

export interface GovInfo {
  ar: string;
  desc: string;
  taxEff: number;
  trade: number;
  manpower: number;
  legitimacy: number; // monthly drift
  corruption: number; // additive to target corruption
  groups: Partial<Record<Group, number>>; // loyalty target shifts
  maxTax: number;
  education: number;
  stability: number;
}

export const GOVERNMENTS: Record<Government, GovInfo> = {
  central: {
    ar: 'الحكم المركزي', desc: 'جباية أقوى وسيطرة أشدّ، لكن الأعيان يتململون من تقليص امتيازاتهم.',
    taxEff: 0.12, trade: 0, manpower: 0.05, legitimacy: 0, corruption: -0.02, groups: { nobles: -10, officials: 8 }, maxTax: 0.35, education: 0, stability: 0,
  },
  shura: {
    ar: 'الشورى', desc: 'شرعية أرسخ ورضا الأعيان والعلماء، مع حدّ أدنى من السقف الضريبي.',
    taxEff: -0.04, trade: 0.02, manpower: 0, legitimacy: 0.15, corruption: -0.01, groups: { nobles: 8, scholars: 8, clergy: 4 }, maxTax: 0.28, education: 0.05, stability: 4,
  },
  mercantile: {
    ar: 'دولة التجارة', desc: 'ازدهار الأسواق وقروض أرخص، والفلاحون يشعرون بالإهمال.',
    taxEff: 0, trade: 0.2, manpower: -0.05, legitimacy: 0, corruption: 0.01, groups: { merchants: 12, artisans: 5, farmers: -7 }, maxTax: 0.32, education: 0.02, stability: 0,
  },
  tribal: {
    ar: 'العرف القبلي', desc: 'رجال وخيل كثيرة وولاء الجند، وجباية ضعيفة ونفور العلماء.',
    taxEff: -0.12, trade: -0.05, manpower: 0.3, legitimacy: 0.05, corruption: 0.02, groups: { soldiers: 10, scholars: -8, officials: -5 }, maxTax: 0.25, education: -0.05, stability: 2,
  },
  justice: {
    ar: 'دولة العلم والعدل', desc: 'قضاء نزيه وتعليم وفساد أقل، وجند يرون الدولة متساهلة.',
    taxEff: 0.02, trade: 0.05, manpower: -0.05, legitimacy: 0.1, corruption: -0.05, groups: { scholars: 12, farmers: 4, soldiers: -6, nobles: -3 }, maxTax: 0.3, education: 0.15, stability: 3,
  },
  pious: {
    ar: 'التاج الحامي للدين', desc: 'شرعية مستمدة من المنابر، وتوجّس التجار والعلماء من القيود.',
    taxEff: 0, trade: -0.05, manpower: 0.05, legitimacy: 0.2, corruption: 0, groups: { clergy: 14, farmers: 4, merchants: -6, scholars: -5 }, maxTax: 0.3, education: -0.02, stability: 3,
  },
};

export interface DifficultyInfo {
  ar: string;
  desc: string;
  eventSeverity: number;
  eventRate: number;
  aiAggression: number;
  aiSkill: number; // 0..1 how well AI reasons (no resource bonuses ever)
  fog: number; // noise multiplier on intelligence
  lendingRate: number; // add to interest rates
  startDebt: number;
  rewinds: number;
  famineMortality: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyInfo> = {
  story: { ar: 'حكاية ملكية', desc: 'أيسر مدخلًا، لكن العواقب حقيقية.', eventSeverity: 0.7, eventRate: 0.75, aiAggression: 0.7, aiSkill: 0.55, fog: 0.6, lendingRate: -0.01, startDebt: 0.6, rewinds: 10, famineMortality: 0.75 },
  sovereign: { ar: 'السيادة', desc: 'محاكاة تاريخية متوازنة.', eventSeverity: 1, eventRate: 1, aiAggression: 1, aiSkill: 0.8, fog: 1, lendingRate: 0, startDebt: 1, rewinds: 5, famineMortality: 1 },
  merciless: { ar: 'بلا رحمة', desc: 'خصوم أقوياء واقتصاد لا يغفر.', eventSeverity: 1.25, eventRate: 1.2, aiAggression: 1.25, aiSkill: 1, fog: 1.25, lendingRate: 0.02, startDebt: 1.35, rewinds: 2, famineMortality: 1.2 },
  iron: { ar: 'التاج الحديدي', desc: 'أقصى واقعية: قرارات لا رجعة فيها، ومعلومات خفية، وهزيمة دائمة.', eventSeverity: 1.3, eventRate: 1.25, aiAggression: 1.3, aiSkill: 1, fog: 1.5, lendingRate: 0.02, startDebt: 1.4, rewinds: 0, famineMortality: 1.25 },
};

export const POLICY_AR: Record<string, { ar: string; desc: string }> = {
  granaryRelief: { ar: 'إغاثة الأهراء', desc: 'توزيع مخزون الدولة تلقائيًا على الأقاليم الجائعة' },
  priceControls: { ar: 'تسعير الحبوب', desc: 'يخفف الغلاء على العامة ويغضب التجار ويقلل الاستيراد' },
  conscription: { ar: 'نظام التجنيد', desc: 'تطوع، أو حشد، أو تجنيد ثقيل' },
  merchantCharter: { ar: 'امتيازات التجار', desc: 'إعفاءات ومحاكم تجارية: ثقة التجار مقابل تذمر الفلاحين' },
  landReform: { ar: 'إصلاح الأراضي', desc: 'توزيع أراضٍ على الفلاحين: رضاهم وغضب الأعيان' },
  religiousPatronage: { ar: 'رعاية المؤسسة الدينية', desc: 'هبات للأوقاف ترفع الشرعية وتكلف المال' },
  openBorders: { ar: 'فتح الحدود', desc: 'استقبال المهاجرين واللاجئين' },
  rationing: { ar: 'التقنين', desc: 'تقليل الاستهلاك في المجاعات على حساب الرضا' },
};

export const SPENDING_AR: Record<string, string> = {
  court: 'نفقات البلاط',
  welfare: 'الرعاية والصدقات',
  education: 'التعليم',
  maintenance: 'صيانة المنشآت',
  officialPay: 'رواتب الكتّاب',
  militaryPay: 'رواتب الجند',
  intel: 'ديوان الخبر',
};

export const TAX_AR: Record<string, string> = {
  land: 'الخراج (ضريبة الأرض)',
  trade: 'المكوس (رسوم التجارة)',
  poll: 'ضريبة الرؤوس',
  nobles: 'إسهام الأعيان',
};
