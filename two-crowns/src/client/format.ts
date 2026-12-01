// Pure formatting and labels (also used by the server: no browser or React imports here).
// Numbers follow the numeral setting (Arabic-Indic by default, Western as an option);
// the client switches it through setNumberSystem (see numerals.ts).
let nf = new Intl.NumberFormat('ar-SA', { maximumFractionDigits: 0 });
let nf1 = new Intl.NumberFormat('ar-SA', { maximumFractionDigits: 1 });
let pctSign = '٪';
export function setNumberSystem(system: 'arab' | 'latn') {
  const loc = system === 'latn' ? 'ar-SA-u-nu-latn' : 'ar-SA';
  nf = new Intl.NumberFormat(loc, { maximumFractionDigits: 0 });
  nf1 = new Intl.NumberFormat(loc, { maximumFractionDigits: 1 });
  pctSign = system === 'latn' ? '%' : '٪';
}
export const num = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : nf.format(Math.round(v)));
export const num1 = (v: number) => nf1.format(v);
export const pct = (v: number) => `${nf.format(Math.round(v * 100))}${pctSign}`;
export const pctN = (v: number) => `${nf.format(Math.round(v))}${pctSign}`;
export const gold = (v: number) => `${num(v)} د`;
export const sign = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v));
/** A change with its direction: ▲ for up, ▼ for down. `good` says which direction is good news. */
export function trend(delta: number | null | undefined, good: 'up' | 'down' = 'up', digits = 0): { text: string; tone: 'good' | 'bad' | 'flat' } | null {
  if (delta === null || delta === undefined || !Number.isFinite(delta)) return null;
  const r = digits ? Math.round(delta * 10 ** digits) / 10 ** digits : Math.round(delta);
  if (r === 0) return { text: '◆ ثابت', tone: 'flat' };
  const up = r > 0;
  return { text: `${up ? '▲' : '▼'} ${digits ? nf1.format(Math.abs(r)) : nf.format(Math.abs(r))}`, tone: up === (good === 'up') ? 'good' : 'bad' };
}
export function compact(v: number) {
  const a = Math.abs(v);
  if (a >= 1e6) return `${nf1.format(v / 1e6)} مليون`;
  if (a >= 1e4) return `${nf1.format(v / 1e3)} ألف`;
  return num(v);
}
export const TERRAIN_AR: Record<string, string> = { plains: 'سهول', valley: 'وادٍ خصيب', desert: 'صحراء', steppe: 'بادية', hills: 'تلال', mountains: 'جبال', oasis: 'واحة', marsh: 'أهوار', sea: 'بحر' };
export const KIND_SETTLEMENT: Record<string, string> = { capital: 'عاصمة', city: 'مدينة', town: 'بلدة', village: 'قرية', none: '' };
export const STATUS_AR: Record<string, string> = { ruling: 'يحكم', regency: 'وصاية', captive: 'العرش في الأسر', exile: 'في المنفى', fallen: 'سقط' };
export const TREATY_AR: Record<string, string> = { alliance: 'حلف عسكري', defensive: 'حلف دفاعي', trade: 'اتفاق تجاري', nonaggression: 'عدم اعتداء', tributary: 'خضوع وجزية', federation: 'حلف التاجين', union: 'الاتحاد الملكي', jointCommand: 'قيادة مشتركة', secretPact: 'عهد سري', marriage: 'مصاهرة' };
export const UNIT_AR: Record<string, string> = { infantry: 'مشاة', archers: 'رماة', cavalry: 'فرسان', guards: 'حرس الصفوة', siege: 'سلاح الحصار', scouts: 'طلائع' };
export const GROUP_AR: Record<string, string> = { farmers: 'الفلاحون', merchants: 'التجار', artisans: 'الحرفيون', nobles: 'الأعيان والنبلاء', scholars: 'العلماء', officials: 'الكتّاب والموظفون', clergy: 'المؤسسة الدينية', soldiers: 'الجند' };
export const KLASS_AR: Record<string, string> = { farmers: 'الفلاحون', artisans: 'الحرفيون', merchants: 'التجار', nobles: 'الأعيان', clergy: 'رجال الدين', scholars: 'العلماء', officials: 'الكتّاب' };
export const PORTFOLIO_AR: Record<string, string> = { finance: 'وزير المال', military: 'وزير الحرب', foreign: 'وزير الخارجية', intelligence: 'صاحب الخبر', justice: 'قاضي القضاة', agriculture: 'ناظر الزراعة', infrastructure: 'ناظر العمران', welfare: 'المحتسب وناظر الرعاية' };
export const ROLE_AR: Record<string, string> = { ruler: 'العاهل', heir: 'ولي العهد', consort: 'القرين', family: 'من الأسرة الحاكمة', minister: 'وزير', commander: 'قائد', noble: 'من الأعيان', merchant: 'تاجر', cleric: 'من رجال الدين', scholar: 'عالِم', courtier: 'من رجال البلاط' };
export const STANCE_AR: Record<string, string> = { defend: 'دفاع', siege: 'حصار', raid: 'إغارة', hold: 'ثبات', assault: 'اقتحام' };
export const BUILDING_AR: Record<string, string> = { irrigation: 'قنوات الري', granary: 'الأهراء', market: 'السوق الكبير', caravanserai: 'الخان', road: 'الطرق', walls: 'الأسوار', port: 'الميناء', madrasa: 'المدرسة', hospital: 'البيمارستان', aqueduct: 'قناة المياه', barracks: 'الثكنات', workshop: 'دور الصناعة' };
export const INCOME_AR: Record<string, string> = { landTax: 'الخراج', tradeTax: 'المكوس', pollTax: 'ضريبة الرؤوس', noblesTax: 'إسهام الأعيان', craftTax: 'رسوم الحِرف', loan: 'قروض', seigniorage: 'سك الدنانير', tribute: 'جزية', loot: 'غنائم', transfer: 'تحويلات', gift: 'هدايا', ransom: 'فدية', reparations: 'تعويضات', aid: 'معونات', confiscation: 'مصادرات', subsidy: 'إعانات', refund: 'مستردات', grainSale: 'بيع الحبوب', project: 'مشاريع', loanReturn: 'سداد ديون لنا', windfall: 'موارد طارئة' };
export const EXPENSE_AR: Record<string, string> = { armyPay: 'رواتب الجند', fleetPay: 'الأسطول', officialPay: 'رواتب الكتّاب والولاة', court: 'البلاط', maintenance: 'الصيانة', welfare: 'الرعاية', education: 'التعليم', intel: 'ديوان الخبر', interest: 'فوائد الديون', principal: 'أقساط الديون', tribute: 'الجزية', construction: 'البناء', recruitment: 'التجنيد', ships: 'بناء السفن', drill: 'التدريب', foodImport: 'استيراد الحبوب', grainPurchase: 'شراء الحبوب', gift: 'هدايا', transfer: 'تحويلات', aid: 'معونات', reward: 'عطايا', celebration: 'احتفالات', patronage: 'الأوقاف', reparations: 'تعويضات', ransom: 'فدية', arrears: 'متأخرات', project: 'مشاريع مشتركة', restoration: 'الاستعادة', bribe: 'رشى', loanOut: 'قروض لغيرنا', investigation: 'تحقيقات', decision: 'قرارات طارئة', envoy: 'سفارات', relief: 'إغاثة' };
export const PROPOSAL_AR: Record<string, string> = { alliance: 'حلف عسكري', defensive: 'حلف دفاعي', trade: 'اتفاق تجاري', nonaggression: 'معاهدة عدم اعتداء', peace: 'صلح', tributary: 'خضوع وجزية', cedeProvince: 'التنازل عن إقليم', mediation: 'وساطة', loan: 'قرض', marriage: 'مصاهرة', federation: 'حلف التاجين', union: 'الاتحاد الملكي', jointCommand: 'قيادة عسكرية مشتركة', jointProject: 'مشروع مشترك', secretPact: 'عهد سري', breakUnion: 'فض الاتحاد' };
export const PLOT_AR: Record<string, string> = { coup: 'انقلاب', assassination: 'اغتيال', defection: 'انشقاق', separatism: 'انفصال', embezzlement: 'اختلاس', mutiny: 'تمرد' };
export const GOV_AR: Record<string, { ar: string; desc: string }> = {
  central: { ar: 'الحكم المركزي', desc: 'جباية أقوى وسيطرة أشدّ، لكن الأعيان يتململون من تقليص امتيازاتهم.' },
  shura: { ar: 'الشورى', desc: 'شرعية أرسخ ورضا الأعيان والعلماء، مع سقف ضريبي أدنى.' },
  mercantile: { ar: 'دولة التجارة', desc: 'ازدهار الأسواق وقروض أرخص، والفلاحون يشعرون بالإهمال.' },
  tribal: { ar: 'العرف القبلي', desc: 'رجال وخيل كثيرة وولاء الجند، وجباية ضعيفة ونفور العلماء.' },
  justice: { ar: 'دولة العلم والعدل', desc: 'قضاء نزيه وتعليم وفساد أقل، وجند يرون الدولة متساهلة.' },
  pious: { ar: 'التاج الحامي للدين', desc: 'شرعية مستمدة من المنابر، وتوجّس التجار والعلماء من القيود.' },
};
export const DIFF_AR: Record<string, { ar: string; desc: string }> = {
  story: { ar: 'حكاية ملكية', desc: 'أيسر مدخلًا، لكن العواقب حقيقية. عشر مرات للعودة دورًا إلى الوراء.' },
  sovereign: { ar: 'السيادة', desc: 'محاكاة تاريخية متوازنة. خمس مرات للعودة.' },
  merciless: { ar: 'بلا رحمة', desc: 'خصوم أشد طموحًا واقتصاد لا يغفر. مرتان للعودة.' },
  iron: { ar: 'التاج الحديدي', desc: 'أقصى واقعية: لا رجعة في أي قرار، ومعلومات أشد غموضًا، وهزيمة دائمة.' },
};
export function seatTitle(seat: string) {
  return seat === 'saud' ? 'الملك سعود' : 'الملكة لينا';
}
