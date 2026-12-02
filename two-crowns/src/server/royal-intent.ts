import type { GameState, Seat, Action } from '../sim/types';
import { normalizeAr } from '../sim/command';
import { looksInformational } from './ai/digest';
import { applyAction } from '../sim/actions';
import { Rng } from '../sim/rng';
import type { Preview } from './decree';

export function relationshipGoal(state: GameState, seat: Seat, text: string) {
  const t = normalizeAr(text).replace(/[.,!؟?]/g, '').trim();
  if (looksInformational(text) || /[؟?]/.test(text) || /(?:^|\s)(لا|بدون|لن|عدم|وقف|ايقاف|الغاء|الغ)(?:\s|$)/.test(t)) return null;
  const m = t.match(/^(?:(?:ابي|ابغي|ابغا|اريد|نريد|نبي|خلونا|امر ب)\s+)?(?:ان\s+)?(?:زياده|تحسين|تقويه|تعزيز|توثيق|تطوير|ارفع|نرفع|ازيد|نزيد|نحسن|احسن|اقوي|نقوي|عزز|نعزز|وطد|توطيد)\s+(?:(?:مستوي|معدل)\s+)?(?:العلاقات|العلاقه|علاقاتنا|علاقتنا|علاقتي|الموده|الود|الثقه|الصداقه)\s+(?:مع|بيننا وبين)\s+(?:الملك(?:ه)?\s+)?(.+)$/);
  if (!m) return null;
  const other = seat === 'saud' ? 'lina' : 'saud';
  const target = state.players[other].faction;
  const targetName = m[1].trim();
  const partnerNames = [other === 'lina' ? 'لينا' : 'سعود', 'التاج الاخر', 'المملكه الاخري', 'المملكه الاخره', 'مملكه ' + (other === 'lina' ? 'لينا' : 'سعود'), normalizeAr(state.factions[target].name)];
  const partner = partnerNames.includes(targetName);
  const matches = state.factions.filter(f => f.id !== state.players[seat].faction && normalizeAr(f.name) === targetName);
  const fid = partner ? target : matches.length === 1 ? matches[0].id : undefined;
  if (fid === undefined) return null;
  return { target: fid, partner, name: state.factions[fid].name };
}

export function reconcilePreviews(ai: Preview[], rules: Preview[]): { previews: Preview[]; recovered: boolean } {
  const good = ai.filter(p => p.ok);
  const candidates = good.length ? rules.filter(p => p.ok && ['customFound','activityPropose','ambitionSet','setStanding'].includes(p.action.t) && !good.some(q => q.action.t === p.action.t)) : rules.filter(p => p.ok);
  const seen = new Set<string>();
  const unique = [...good,...candidates].filter(p => {const k=JSON.stringify(p.action);if(seen.has(k))return false;seen.add(k);return true});
  const invalid = ai.filter(p => !p.ok && !unique.some(q => q.action.t === p.action.t) && (!unique.length || !p.msg.startsWith('يحتاج الأمر إلى استكمال')));
  return { previews: [...unique,...invalid, ...(!unique.length ? rules.filter(p=>!p.ok) : [])].slice(0,12), recovered: candidates.length > 0 };
}

export function diplomaticPlan(state: GameState, seat: Seat, goal: NonNullable<ReturnType<typeof relationshipGoal>>, text: string): Preview[] {
  const fid = state.players[seat].faction;
  const f = state.factions[fid];
  const actions: { action: Action; label?: string }[] = [
    {action:{t:'envoy',target:goal.target},label:'إيفاد سفير إلى '+goal.name+' لمدة ٦ أشهر؛ كلفة السفارة '+Math.round(60*f.priceLevel)+' دينار، وتتحسن العلاقات تدريجيًا.'},
  ];
  if (goal.partner) actions.push({action:{t:'activityPropose',kind:'visit',scale:'modest',note:text.slice(0,300)}});
  return actions.map(({action,label})=>{
    const r=applyAction(state,new Rng([1,2,3,4]),fid,action,true);
    return {action,ok:r.ok,msg:r.ok?(label||r.msg):r.msg};
  });
}
