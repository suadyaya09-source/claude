// Cinematic interludes are derived only from real events in the chronicle.
import type { PlayerView } from '../sim/view';
import type { Cine } from './store';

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
};
const GRAVE = new Set(['warDeclaration', 'defeat', 'betrayal', 'death', 'capitalFall', 'dynastyCollapse']);

export function cinematicsFrom(v: PlayerView, sinceDay: number): Cine[] {
  const me = v.me.faction;
  const partner = v.partner.faction;
  const out: Cine[] = [];
  for (const n of v.chronicle) {
    if (n.day < sinceDay) continue;
    let kind = n.cinematic;
    if (!kind && n.type === 'battle' && n.important && n.factions.includes(me)) kind = n.tone === 'good' ? 'victory' : 'defeat';
    if (!kind) continue;
    const involved = n.factions.includes(me) || n.factions.includes(partner) || kind === 'coronation';
    if (!involved) continue;
    out.push({ id: n.id, kind, headline: n.headline ?? KICKER[kind] ?? '', text: n.text, tone: GRAVE.has(kind) ? 'grave' : 'gold' });
  }
  // the most important three, in order
  return out.slice(-3).map((c) => ({ ...c, kicker: KICKER[c.kind] } as any));
}
export { KICKER };
