// Cinematic interludes are derived only from real events in the chronicle, and
// the words on screen come from the simulation: the narrated event, the real
// creation, the real people of the court and their real temperaments.
import type { PlayerView } from '../sim/view';
import type { Cine } from './store';
import { PORTFOLIO_AR, num } from './format';

export type Scene = 'palace' | 'city' | 'caravan' | 'battle' | 'harbour' | 'festival' | 'storm';
export interface RichCine extends Cine {
  kicker?: string;
  scene?: Scene;
  lines?: string[];
  portrait?: { seed: number; gender: 'm' | 'f'; role?: string; age?: number; name?: string };
}

const KICKER: Record<string, string> = {
  coronation: 'تتويج',
  warDeclaration: 'إعلان حرب',
  victory: 'نصر',
  defeat: 'هزيمة',
  union: 'اتحاد',
  celebration: 'احتفال ملكي',
  betrayal: 'خيانة',
  death: 'رحيل',
  capitalFall: 'سقوط العاصمة',
  dynastyCollapse: 'انهيار',
  restoration: 'استعادة العرش',
  inauguration: 'افتتاح',
  activity: 'بين التاجين',
  mystery: 'كشف الستار',
  ambition: 'طموح تحقق',
  legacy: 'حكم التاريخ',
};
const GRAVE = new Set(['warDeclaration', 'defeat', 'betrayal', 'death', 'capitalFall', 'dynastyCollapse']);
export const SCENE_OF: Record<string, Scene> = {
  coronation: 'palace', warDeclaration: 'battle', victory: 'battle', defeat: 'storm', union: 'palace', celebration: 'festival', betrayal: 'storm',
  death: 'storm', capitalFall: 'storm', dynastyCollapse: 'storm', restoration: 'palace', inauguration: 'city', activity: 'caravan', mystery: 'palace',
  ambition: 'city', legacy: 'palace',
};
/** event types of the 3.0 adventure that deserve the stage, and their kind */
const TYPE_KIND: Record<string, string> = {
  'activity.done': 'activity',
  'mystery.solved': 'mystery',
  'mystery.wrong': 'mystery',
  'ambition.achieved': 'ambition',
  'legacy.title': 'legacy',
};

const shown = new Set<number>();
/** For tests: forget which events were already staged. */
export function resetCinematics() {
  shown.clear();
}

const PORTFOLIO_KEY: Record<string, string> = Object.fromEntries(Object.entries(PORTFOLIO_AR).map(([k, v]) => [v, k]));
const g = (c: { gender: 'm' | 'f' }, m: string, f: string) => (c.gender === 'f' ? f : m);

function reaction(c: PlayerView['court'][number], role: 'minister' | 'director', name: string): string {
  const t = c.traits ?? [];
  const who = `${c.name}`;
  const cold = c.loyaltyEst === 'ساخط' || c.loyaltyEst === 'متذمّر';
  if (role === 'director') {
    if (t.includes('طموح')) return `${who}، ${g(c, 'مدير', 'مديرة')} «${name}»، ${g(c, 'يعد', 'تعد')} بأن ${g(c, 'يجعله', 'تجعله')} أعظم ما في المملكة — ويعرف الجميع أن ${g(c, 'طموحه', 'طموحها')} لا يقف عند هذا.`;
    if (t.includes('كسول')) return `${who} ${g(c, 'يتسلّم', 'تتسلّم')} المفاتيح دون حماس كبير؛ سيكون على العرش أن يتابع.`;
    if (t.includes('جشع')) return `${who} ${g(c, 'يتفقد', 'تتفقد')} دفاتر النفقات قبل القاعات.`;
    if (t.includes('حكيم') || t.includes('مثقف')) return `${who} ${g(c, 'يقول', 'تقول')}: «البناء اكتمل، أما العمل فيبدأ اليوم».`;
    if (cold) return `${who} ${g(c, 'يتسلّم', 'تتسلّم')} إدارة «${name}» بوجه بارد.`;
    return `${who} ${g(c, 'يتسلّم', 'تتسلّم')} إدارة «${name}» ${g(c, 'ويشكر', 'وتشكر')} العرش على الثقة.`;
  }
  if (t.includes('متكبر')) return `${who} ${g(c, 'يذكّر', 'تذكّر')} الحاضرين بأن الفضل لتدبير ${g(c, 'وزارته', 'وزارتها')}.`;
  if (t.includes('جشع')) return `${who} ${g(c, 'يسأل', 'تسأل')} عن كلفة التشغيل قبل أن ${g(c, 'يهنئ', 'تهنئ')}.`;
  if (t.includes('حكيم') || t.includes('صبور')) return `${who} ${g(c, 'يوصي', 'توصي')} بالصبر حتى تظهر الثمار.`;
  if (t.includes('متهور')) return `${who} ${g(c, 'يطالب', 'تطالب')} بمثلها في كل إقليم، وفورًا.`;
  if (cold) return `${who} ${g(c, 'يحضر', 'تحضر')} الافتتاح صامتًا.`;
  return `${who} ${g(c, 'يهنئ', 'تهنئ')} العرش ${g(c, 'ويعد', 'وتعد')} بالمتابعة.`;
}

function intakeLine(c: PlayerView['customs'][number]): string | null {
  if (!c.capacity && !c.staff) return null;
  switch (c.category) {
    case 'education': return `تستقبل في دفعتها الأولى نحو ${num(c.capacity)} من طلاب العلم، ويعمل فيها ${num(c.staff)}.`;
    case 'military': return `يدخلها أول المتدربين — والطاقة نحو ${num(c.capacity)} في العام — ويقوم عليها ${num(c.staff)}.`;
    case 'health':
    case 'welfare': return `تفتح أبوابها لنحو ${num(c.capacity)} من المحتاجين، ويخدم فيها ${num(c.staff)}.`;
    default: return `يعمل فيها ${num(c.staff)}، وطاقتها نحو ${num(c.capacity)}.`;
  }
}

/** The opening ceremony of a royal creation, from the creation and the court as they are. */
export function inaugurationFrom(v: PlayerView, n: PlayerView['chronicle'][number]): RichCine | null {
  const c = v.customs.find((x) => n.text.includes(`«${x.name}»`) && (x.status === 'active' || x.status === 'suspended'));
  if (!c) return null;
  const completedBefore = v.customs.filter((x) => x.id !== c.id && x.mineFounded && ['active', 'suspended', 'closed', 'sold', 'destroyed'].includes(x.status)).length;
  const notable = c.scale !== 'small' || c.kind === 'city' || completedBefore === 0;
  if (!notable) return null;
  const lines: string[] = [];
  const intake = intakeLine(c);
  if (intake) lines.push(intake);
  const ministerKey = PORTFOLIO_KEY[c.ministry ?? ''];
  const minister = ministerKey ? v.court.find((x) => x.alive && x.office === ministerKey && x.faction === v.me.faction) : undefined;
  const director = c.director ? v.court.find((x) => x.id === c.director!.id && x.alive) : undefined;
  if (minister && minister.id !== director?.id) lines.push(reaction(minister, 'minister', c.name));
  if (director) lines.push(reaction(director, 'director', c.name));
  if (c.effects.length) lines.push(`المرجوّ منها: ${c.effects.map((e: any) => e.label).join('، ')}.`);
  if (c.joint) lines.push(`افتُتحت باسم التاجين معًا.`);
  const who = director ?? minister;
  return {
    id: n.id, kind: 'inauguration', kicker: KICKER.inauguration, headline: `افتتاح «${c.name}»`,
    text: `${c.kindAr} «${c.name}» ${c.kind === 'city' ? 'تستقبل أول سكانها' : 'تفتح أبوابها'} في ${c.town}.`,
    tone: 'gold', scene: 'city', lines,
    portrait: who ? { seed: who.portrait, gender: who.gender, role: who.role, age: who.age, name: who.name } : undefined,
  };
}

export function cinematicsFrom(v: PlayerView, sinceDay: number): RichCine[] {
  const me = v.me.faction;
  const partner = v.partner.faction;
  const out: RichCine[] = [];
  for (const n of v.chronicle) {
    if (n.day < sinceDay || shown.has(n.id)) continue;
    let kind = n.cinematic;
    if (!kind && n.type === 'battle' && n.important && n.factions.includes(me)) kind = n.tone === 'good' ? 'victory' : 'defeat';
    if (n.type === 'custom.completed' && n.factions.includes(me)) {
      const ina = inaugurationFrom(v, n);
      if (ina) {
        shown.add(n.id);
        out.push(ina);
      }
      continue;
    }
    if (TYPE_KIND[n.type]) kind = TYPE_KIND[n.type];
    if (!kind) continue;
    const involved = n.factions.includes(me) || n.factions.includes(partner) || kind === 'coronation';
    if (!involved) continue;
    shown.add(n.id);
    const grave = GRAVE.has(kind) || ((kind === 'mystery' || kind === 'legacy' || kind === 'activity') && (n.tone === 'grave' || n.tone === 'bad'));
    const ruler = v.realm.ruler;
    out.push({
      id: n.id, kind, kicker: KICKER[kind], headline: n.headline ?? KICKER[kind] ?? '', text: n.text, tone: grave ? 'grave' : 'gold',
      scene: grave && kind !== 'battle' ? (SCENE_OF[kind] === 'battle' ? 'battle' : 'storm') : SCENE_OF[kind] ?? 'palace',
      portrait: (kind === 'legacy' || kind === 'coronation' || kind === 'ambition') && ruler ? { seed: ruler.portrait, gender: ruler.gender, role: 'ruler', age: ruler.age, name: ruler.name } : undefined,
    });
  }
  // the most important three, in order
  return out.slice(-3);
}
export { KICKER };
