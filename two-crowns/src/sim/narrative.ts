// The fallback narrative system: turns simulation events into Arabic
// chronicle entries, newspaper headlines and royal letters. It only ever
// describes what the simulation actually produced.

import { BUILDING_INFO, GROUP_AR, MONTH_NAMES, PORTFOLIO_AR } from './constants';
import { hashNoise } from './rng';
import { narrateActivity } from './activities';
import { narrateMystery } from './mystery';
import { narrateCommander } from './delegation';
import { narrateAmbition } from './ambitions';
import { narrateLegacy } from './legacy';
import { narrateStanding } from './standing';
import type { GameEvent, GameState, Proposal } from './types';
import { charById, dateStr, g, gold, num, pct, rulerTitle, yearOf } from './util';

export interface Narrated {
  id: number;
  day: number;
  date: string;
  type: string;
  headline: string | null; // newspaper headline (public, notable events)
  text: string;
  tone: 'good' | 'bad' | 'neutral' | 'grave';
  important: boolean;
  cinematic?: string;
  factions: number[];
}

function pick<T>(seed: number, arr: T[]): T {
  return arr[Math.floor(hashNoise(seed, 'n') * arr.length)];
}

/** Arabic preposition لـ: «للأرجوان» not «لـالأرجوان». */
export function li(name: string): string {
  return name.startsWith('ال') ? 'لل' + name.slice(2) : 'ل' + name;
}

function fname(state: GameState, id: number): string {
  if (id < 0) return 'قوم بلا راية';
  return state.factions[id]?.name ?? '؟';
}
function fshort(state: GameState, id: number): string {
  if (id < 0) return 'المتمردين';
  return state.factions[id]?.short ?? '؟';
}
function pname(state: GameState, id: number): string {
  const p = state.provinces[id];
  return p ? p.settlement.name : '؟';
}
function cname(state: GameState, id: number): string {
  const c = charById(state, id);
  return c ? `${c.name} ${c.gender === 'm' ? 'بن' : 'بنت'} ${c.father}` : 'مجهول';
}
function ruler(state: GameState, fid: number): string {
  const f = state.factions[fid];
  return f ? rulerTitle(state, f) : '؟';
}
function rc(state: GameState, fid: number) {
  const f = state.factions[fid];
  return f ? charById(state, f.ruler) : undefined;
}

const PROPOSAL_AR: Record<string, string> = {
  alliance: 'حلف عسكري',
  defensive: 'حلف دفاعي',
  trade: 'اتفاق تجاري',
  nonaggression: 'معاهدة عدم اعتداء',
  peace: 'صلح',
  tributary: 'خضوع وجزية',
  cedeProvince: 'التنازل عن إقليم',
  mediation: 'وساطة',
  loan: 'قرض',
  marriage: 'مصاهرة',
  federation: 'حلف التاجين',
  union: 'الاتحاد الملكي',
  jointCommand: 'قيادة عسكرية مشتركة',
  jointProject: 'مشروع مشترك',
  secretPact: 'عهد سري',
  breakUnion: 'فض الاتحاد',
};
export { PROPOSAL_AR };

export function narrate(state: GameState, ev: GameEvent, viewer: number): Narrated {
  const d = ev.data;
  const base = { id: ev.id, day: ev.day, date: dateStr(state, ev.day), type: ev.type, important: !!ev.important, cinematic: ev.cinematic, factions: ev.factions };
  const mine = ev.factions.includes(viewer);
  const out = (text: string, tone: Narrated['tone'] = 'neutral', headline: string | null = null): Narrated => ({ ...base, text, tone, headline });
  switch (ev.type) {
    case 'coronation':
      return out(`في مطلع هذا العهد اعتلى الملك سعود عرش ${fname(state, 0)}، واعتلت الملكة لينا عرش ${fname(state, 1)}. مملكتان متجاورتان، وإرث ثقيل من الديون والخصومات، وعالم لا ينتظر أحدًا.`, 'neutral', 'تاجان جديدان على عرشين متجاورين');
    case 'opening.dispute':
      return out(`ورث العرشان نزاعًا قديمًا على ${pname(state, d.prov)}: يحكمها ${fshort(state, d.holder)}، ويرى ${fshort(state, d.claimant)} أنها من أرضه.`, 'bad');
    case 'opening.tribute':
      return out(`تدفع ${fname(state, d.payer)} جزية سنوية ${li(fname(state, d.to))} بموجب معاهدة خضوع قديمة، والأعيان يرون فيها عارًا.`, 'bad');
    case 'opening.truce':
      return out(`هدنة هشة تفصل ${fname(state, d.a)} عن ${fname(state, d.b)} بعد حرب لم تُنسَ؛ تنتهي في ${dateStr(state, d.until)}.`, 'bad');
    case 'opening.tolls':
      return out(`المكوس على ${state.tradeRoutes[d.route]?.name ?? 'الطريق المشترك'} موضع خلاف بين التاجين، والقوافل تدفع الثمن.`, 'bad');
    case 'climate.droughtOnset':
      return out(pick(ev.id, ['انقطع المطر عن أقاليم واسعة، والرعاة يتحدثون عن سنين عجاف.', 'السماء صافية أكثر مما يحب الفلاحون؛ موسم جاف يبدأ.']), 'bad', pick(ev.id, ['جفاف يزحف على الأقاليم والفلاحون يرقبون السماء', 'السماء تمسك مطرها']));
    case 'loan.repaid':
      return out(`سُدّد دين ${d.lender} البالغ ${gold(d.amount)}.`, 'good');
    case 'loan.rollover':
      return out(`عجزت الخزينة عن رد دين ${d.lender} (${gold(d.amount)})، فمُدّد أجله بفائدة ${pct(d.rate)}.`, 'bad');
    case 'debt.default':
      return out(`أعلنت ${fname(state, ev.factions[0])} عجزها عن سداد ديون قدرها ${gold(d.amount)}. أُغلقت أبواب الصيارفة في وجهها.`, 'grave', `${fshort(state, ev.factions[0])} تتخلف عن سداد ديونها والصيارفة يغلقون الأبواب`);
    case 'battle': {
      const att = fshort(state, d.att);
      const def = fshort(state, d.def);
      const win = d.winner === d.att ? att : def;
      const lose = d.winner === d.att ? def : att;
      const killedW = d.winner === d.att ? d.killedA : d.killedD;
      const killedL = d.winner === d.att ? d.killedD : d.killedA;
      const capt = d.winner === d.att ? d.capturedD : d.capturedA;
      let t = `${d.assault ? 'اقتحام' : 'معركة'} ${pname(state, d.prov)}: ${att} (${num(d.menA)}) في مواجهة ${def} (${num(d.menD)}). `;
      t += d.decisive ? `انتصر ${win} نصرًا حاسمًا` : `انتهى اليوم برجحان ${win} دون حسم`;
      t += `؛ قُتل من ${lose} نحو ${num(killedL)}${capt ? ` وأُسر ${num(capt)}` : ''}، ومن ${win} نحو ${num(killedW)}.`;
      if (d.ambush) t += ` كمين محكم قلب الموازين في الساعات الأولى.`;
      for (const fz of d.fates ?? []) t += ` ${fz.fate === 'killed' ? 'سقط' : 'أُسر'} القائد ${cname(state, fz.char)}.`;
      const smallWon = (d.winner === d.att ? d.menA : d.menD) < (d.winner === d.att ? d.menD : d.menA) * 0.8;
      const good = mine ? (ev.factions[0] === viewer ? d.winner === d.att : d.winner === d.def) : false;
      const head = d.menA + d.menD > 8000 ? (smallWon ? `نصر ${li(win)} على قلة العدد في ${pname(state, d.prov)}` : `نصر ${li(win)} على ${lose} عند ${pname(state, d.prov)}`) : null;
      return out(t, mine ? (good || d.winner === viewer ? 'good' : 'bad') : 'neutral', head);
    }
    case 'army.surrendered':
      return out(`حوصر ${d.army} من جيش ${fshort(state, d.faction)} في ${pname(state, d.prov)} فاستسلم ${num(d.n)} رجل.`, 'grave');
    case 'army.mutiny':
      return out(`تمرد ${d.army} في ${pname(state, d.prov)} بعد أشهر بلا رواتب؛ تفرّق نحو ${num(d.n)} من الجند.`, 'grave', `تمرد في صفوف جيش ${fshort(state, ev.factions[0])} والرواتب لم تُدفع`);
    case 'army.desertion':
      return out(`فرّ ${num(d.n)} من جند ${d.army} عائدين إلى قراهم${d.arrears > 0.5 ? ' بعد أن تأخرت رواتبهم' : ''}.`, 'bad');
    case 'navalBattle':
      return out(`التقت أساطيل ${fshort(state, d.a)} و${fshort(state, d.b)}؛ غرقت ${num(d.lossA)} سفن ${li(fshort(state, d.a))} و${num(d.lossB)} ${li(fshort(state, d.b))}، والغلبة ${li(fshort(state, d.winner))}.`, 'neutral');
    case 'siege.start':
      return out(`ضرب ${fshort(state, d.by)} الحصار على ${pname(state, d.prov)} بنحو ${num(d.men)} رجل.`, mine && d.by !== viewer ? 'bad' : 'neutral');
    case 'siege.lifted':
      return out(`رُفع الحصار عن ${pname(state, d.prov)}.`, 'neutral');
    case 'occupation':
      return out(`سقطت ${pname(state, d.prov)} في يد ${fshort(state, d.by)}${d.stormed ? ' اقتحامًا' : d.starved ? ' بعد أن جاع المدافعون' : ''}.`, d.by === viewer ? 'good' : mine ? 'bad' : 'neutral');
    case 'capital.fallen':
      return out(`سقطت العاصمة ${pname(state, d.prov)} في يد ${fshort(state, d.by)}${d.stormed ? ' بعد اقتحام دامٍ' : ''}.`, 'grave', `سقوط ${pname(state, d.prov)}: ${fshort(state, d.by)} يدخل عاصمة ${fshort(state, d.owner)}`);
    case 'annexation':
      return out(`بسط ${fshort(state, d.by)} سلطانه على ${pname(state, d.prov)} بعد أن خلت من الحكم.`, d.by === viewer ? 'good' : 'neutral');
    case 'capital.moved':
      return out(`نقلت ${fname(state, d.faction)} عاصمتها إلى ${pname(state, d.to)}.`, 'bad');
    case 'revolt.start':
      return out(`ثار أهل ${pname(state, d.prov)} (${REVOLT_AR[d.cause] ?? 'تمرد'})؛ يُقدّر الثائرون بنحو ${num(d.strength)}.`, 'bad', d.strength > 3000 ? `${REVOLT_HEAD[d.cause] ?? 'ثورة'} في ${pname(state, d.prov)}` : null);
    case 'revolt.crushed':
      return out(`أُخمدت الثورة في ${pname(state, d.prov)}.`, 'neutral');
    case 'revolt.fizzled':
      return out(`تفرّق الثائرون في ${pname(state, d.prov)} وعادوا إلى بيوتهم.`, 'neutral');
    case 'revolt.success':
      return out(`انتصر الثائرون في ${pname(state, d.prov)} وطردوا عمّال الدولة.`, 'grave', `الثورة تنتصر في ${pname(state, d.prov)}`);
    case 'revolution':
      return out(`ثورة في عاصمة ${fname(state, d.faction)} تطيح بالحكم${d.leader >= 0 ? `، و${cname(state, d.leader)} يتسلم الأمر` : ''}.`, 'grave', `سقوط الحكم في ${fshort(state, d.faction)} بعد انهيار التحالفات الداخلية`);
    case 'refugees':
      return out(`عبر نحو ${num(d.n)} نازح من ${pname(state, d.from)} إلى ${pname(state, d.to)}.`, 'bad');
    case 'outbreak':
      return out(`ظهرت حمّى خبيثة في ${pname(state, d.prov)}.`, 'bad');
    case 'famine':
      return out(`المجاعة تضرب أقاليم ${fname(state, d.faction)}.`, 'grave', `مجاعة تضرب أقاليم ${fshort(state, d.faction)} والعرش يواجه غضبًا شعبيًا متصاعدًا`);
    case 'epidemic':
      return out(`الوباء ينتشر في ${fname(state, d.faction)}.`, 'grave', `الوباء يحصد الأرواح في ${fshort(state, d.faction)}`);
    case 'char.death': {
      const c = charById(state, d.char);
      const cause = d.cause === 'illness' ? 'بعد مرض' : d.cause === 'age' ? 'عن عمر طويل' : '';
      if (d.role === 'ruler') return out(`توفي ${ruler(state, d.faction).replace(/\S+$/, '')}${c?.name ?? ''} ${cause}. الحزن يعم ${fshort(state, d.faction)}.`, 'grave', `وفاة ${c?.gender === 'f' ? 'عاهلة' : 'عاهل'} ${fshort(state, d.faction)}`);
      return out(`توفي ${cname(state, d.char)}${d.office ? `، ${PORTFOLIO_AR[d.office as keyof typeof PORTFOLIO_AR]}` : d.role === 'commander' ? '، أحد القادة' : ''}، ${cause}.`, mine ? 'bad' : 'neutral');
    }
    case 'ruler.ill':
      return out(`${ruler(state, d.faction)} ${g(rc(state, d.faction), 'طريح', 'طريحة')} الفراش.`, mine ? 'bad' : 'neutral');
    case 'royal.birth': {
      const c = charById(state, d.child);
      return out(`وُلد لبيت ${fshort(state, d.faction)} ${c?.gender === 'f' ? 'أميرة' : 'أمير'} سُمّي${c?.gender === 'f' ? 'ت' : ''} ${c?.name ?? ''}.`, 'good', state.factions[d.faction]?.seat ? `القصر يحتفل بمولود في بيت ${fshort(state, d.faction)}` : null);
    }
    case 'char.escaped':
      return out(`فرّ ${cname(state, d.char)} من الأسر.`, 'neutral');
    case 'ruler.captured':
      return out(`وقع ${ruler(state, d.faction)} في أسر ${fshort(state, d.by)}! مجلس وصاية يتولى الأمر.`, 'grave', `${ruler(state, d.faction)} أسيرًا في يد ${fshort(state, d.by)}`);
    case 'plot.discovered':
      return out(`كشف ديوان الخبر مؤامرة يقودها ${cname(state, d.leader)}${d.members?.length ? ` ومعه ${num(d.members.length)} من الشركاء` : ''}.`, 'bad');
    case 'coup.success':
      return out(`انقلاب في ${fname(state, d.faction)}: ${cname(state, d.leader)} يستولي على السلطة.`, 'grave', `انقلاب يطيح بـ${ruler(state, d.faction)}`);
    case 'coup.failed':
      return out(`فشلت محاولة انقلاب يقودها ${cname(state, d.leader)} في ${fshort(state, d.faction)}، وسيق المتآمرون إلى السجون.`, 'bad', `إحباط انقلاب في ${fshort(state, d.faction)}`);
    case 'assassination':
      return out(`اغتيل ${cname(state, d.target)} في ${fshort(state, d.faction)}.`, 'grave', `اغتيال يهز ${fshort(state, d.faction)}`);
    case 'assassination.failed':
      return out(`نجا ${cname(state, d.target)} من محاولة اغتيال في ${fshort(state, d.faction)}${d.backer >= 0 && ev.factions.includes(viewer) ? `، وتشير الخيوط إلى ${fshort(state, d.backer)}` : ''}.`, 'bad');
    case 'separatism':
      return out(`${cname(state, d.leader)} يعلن انفصال ${pname(state, d.prov)} عن ${fshort(state, d.faction)}.`, 'grave', `حركة انفصالية في ${pname(state, d.prov)}`);
    case 'defection':
      return out(`${cname(state, d.leader)} ينشق بـ${d.army} (${num(d.men)} رجل) وينضم إلى ${fshort(state, d.to)}.`, 'grave', `خيانة في صفوف ${fshort(state, d.from)}: قائد ينشق بجيشه`);
    case 'succession': {
      const c = charById(state, d.ruler);
      return out(`${c?.gender === 'f' ? 'اعتلت' : 'اعتلى'} ${c?.name ?? ''} عرش ${fname(state, d.faction)}${d.regency ? ` وهو في سن ${num(d.age)}؛ مجلس وصاية يحكم باسمه` : ''}.`, 'neutral', d.seat ? `${c?.name ?? ''} على العرش` : null);
    }
    case 'succession.dispute':
      return out(`${cname(state, d.rival)} ينازع ${cname(state, d.ruler)} على العرش في ${fshort(state, d.faction)}.`, 'grave', `أزمة خلافة في ${fshort(state, d.faction)}`);
    case 'regency.end':
      return out(`بلغ ${cname(state, d.ruler)} سن الرشد وانتهت الوصاية في ${fshort(state, d.faction)}.`, 'good');
    case 'dynasty.change':
      return out(`انتهى بيت حاكم في ${fname(state, d.faction)}، و${cname(state, d.ruler)} يؤسس عهدًا جديدًا.`, 'neutral', `بيت جديد يحكم ${fshort(state, d.faction)}`);
    case 'crown.exiled':
      return out(`${d.seat === 'saud' ? 'الملك سعود' : d.seat === 'lina' ? 'الملكة لينا' : ruler(state, d.faction)} يغادر${d.seat === 'lina' ? 'ت' : ''} العاصمة إلى المنفى${d.host >= 0 ? ` في ضيافة ${fname(state, d.host)}` : ''}. ${d.reason === 'coup' ? 'انقلاب أطاح بالعرش.' : d.reason === 'revolution' ? 'ثورة أطاحت بالحكم.' : 'لم يبق من الأرض شيء.'}`, 'grave', `${d.seat === 'lina' ? 'الملكة لينا' : 'الملك سعود'} في المنفى`);
    case 'crown.restored':
      return out(`عاد العرش الشرعي إلى ${fname(state, d.faction)}! دخلت الرايات العاصمة بين هتاف الناس.`, 'good', `عودة العرش الشرعي إلى ${fshort(state, d.faction)}`);
    case 'faction.destroyed':
      return out(`سقطت ${fname(state, d.faction)} ولم يبق منها إلا الاسم في الحوليات.`, 'grave', `نهاية ${fname(state, d.faction)}`);
    case 'war.declared': {
      const head = `${ruler(state, d.attacker)} ${g(rc(state, d.attacker), 'يعلن', 'تعلن')} الحرب على ${fshort(state, d.target)}`;
      return out(`${head}${d.truceBroken ? ' خارقًا الهدنة' : ''}${d.cb ? '' : ' دون ذريعة يعترف بها الآخرون'}.${d.provinces?.length ? ` الهدف: ${d.provinces.map((p: number) => pname(state, p)).join('، ')}.` : ''}`, mine ? 'grave' : 'neutral', head);
    }
    case 'war.joined':
      return out(`${fshort(state, d.ally)} ${d.union ? 'يدخل الحرب بحكم الاتحاد' : 'يلبي نداء الحلفاء ويدخل الحرب'}.`, 'neutral');
    case 'war.refused':
      return out(`${fshort(state, d.ally)} يتخلى عن حليفه ${fshort(state, d.principal)} ولا يدخل الحرب.`, mine ? 'bad' : 'neutral', `${fshort(state, d.ally)} يخذل ${fshort(state, d.principal)}`);
    case 'war.ended':
      return out(`انتهت ${d.name}${d.outcome === 'white' ? ' بصلح لا غالب فيه ولا مغلوب' : d.outcome === 'collapse' || d.outcome === 'annihilation' ? ' بانهيار أحد أطرافها' : d.outcome === 'restored' ? ' بعودة العرش الشرعي' : ''}.`, 'neutral');
    case 'peace': {
      const t = d.terms;
      const parts: string[] = [];
      if (t.cede?.length) parts.push(`تنازل ${fshort(state, d.loser)} عن ${t.cede.map((p: number) => pname(state, p)).join('، ')}`);
      if (t.reparations) parts.push(`غرامة ${gold(t.reparations)}`);
      if (t.tribute) parts.push(`جزية شهرية ${gold(t.tribute)}`);
      if (t.tributary) parts.push(`خضوع ${fshort(state, d.loser)} ${li(fshort(state, d.winner))}`);
      return out(`صلح بين ${fshort(state, d.winner)} و${fshort(state, d.loser)}${parts.length ? ': ' + parts.join('؛ ') : ' بلا شروط'}.`, d.winner === viewer ? 'good' : d.loser === viewer ? 'bad' : 'neutral', t.cede?.length ? `${fshort(state, d.loser)} يتنازل عن أرض في صلح مع ${fshort(state, d.winner)}` : null);
    }
    case 'coalition':
      return out(`تحالفت ${num(d.members.length)} ممالك ضد ${fname(state, d.target)} وأعلنت عليها الحرب.`, 'grave', `الممالك تتكتل ضد ${fshort(state, d.target)}`);
    case 'marriage':
      return out(`مصاهرة بين ${fshort(state, d.fa)} و${fshort(state, d.fb)}: ${cname(state, d.a)} و${cname(state, d.b)}.`, 'good');
    case 'treaty.signed':
      return out(`وقّعت ${fshort(state, d.a)} و${fshort(state, d.b)} ${PROPOSAL_AR[d.type] ?? 'معاهدة'}.`, 'neutral');
    case 'proposal.sent':
      return out(d.from === viewer ? `أُرسل مقترح ${PROPOSAL_AR[d.type]} إلى ${fname(state, d.to)}.` : `وصل من ${fname(state, d.from)} مقترح ${PROPOSAL_AR[d.type]}.`, 'neutral');
    case 'proposal.received':
      return out(`وصل من ${fname(state, d.from)} مقترح ${PROPOSAL_AR[d.type]}.`, 'neutral');
    case 'proposal.answered':
      return out(`${d.accept ? 'قُبل' : 'رُفض'} مقترح ${PROPOSAL_AR[d.type]} بين ${fshort(state, d.from)} و${fshort(state, d.to)}.`, d.accept ? 'good' : 'bad');
    case 'decision.new':
      return out(`مسألة جديدة أمام العرش: ${d.title}.`, d.urgent ? 'bad' : 'neutral');
    case 'decision.result':
      return out(`${d.title} — ${d.note === 'expired' ? 'مرّ الأجل دون قرار، فمضت الأمور على حالها: ' : `قرر العرش: «${d.option}». `}${d.outcome}`, 'neutral');
    case 'order.result':
      return out(d.msg, d.ok ? (d.partial ? 'bad' : 'good') : 'bad');
    case 'mine.rich':
      return out(`المنجم في ${pname(state, d.prov)} غني بالفضة! دخل الخزينة ${gold(d.amount)}.`, 'good');
    case 'caravan.returned':
      return out(`عادت القافلة من البلاد البعيدة محمّلة: دخل الخزينة ${gold(d.ret)} مقابل ${gold(d.paid)} دُفعت.`, 'good');
    case 'caravan.lost':
      return out(`ضاعت القافلة في الرمال أو في البحر، ومعها ${gold(d.paid)}.`, 'bad');
    case 'mine.poor':
      return out(`عرق الفضة في ${pname(state, d.prov)} نفد سريعًا. ضاع الاستثمار.`, 'bad');
    case 'promise.broken':
      return out(d.group ? `نسي العرش وعده ${li(GROUP_AR[d.group as keyof typeof GROUP_AR])}، وهم لم ينسوا.` : `${cname(state, d.char)} يرى أن العرش أخلف وعده.`, 'bad');
    case 'pretender.returned':
      return out(`عاد ${cname(state, d.char)} من سفارته البعيدة.`, 'neutral');
    case 'claim.new':
      return out(`${fname(state, d.from)} يطالب بـ${pname(state, d.prov)} علنًا.`, 'bad', `${fshort(state, d.from)} يطالب بأرض جديدة`);
    case 'construction.done':
      return out(`اكتمل بناء ${BUILDING_INFO[d.building as keyof typeof BUILDING_INFO]?.ar ?? ''} في ${pname(state, d.prov)} (المستوى ${num(d.level)}).`, 'good');
    case 'building.decayed':
      return out(`تداعت ${BUILDING_INFO[d.building as keyof typeof BUILDING_INFO]?.ar ?? ''} في ${pname(state, d.prov)} لقلة الصيانة.`, 'bad');
    case 'spy.caught':
      return out(d.by === viewer ? `قُبض على جاسوس ${li(fshort(state, d.from))}.` : `قُبض على أحد عملائنا في ${fshort(state, d.by)}.`, d.by === viewer ? 'good' : 'bad');
    case 'sabotage':
      return out(`تخريب في ${pname(state, d.prov)}${d.culprit >= 0 ? `؛ الأدلة تشير إلى ${fshort(state, d.culprit)}` : ''}.`, 'bad');
    case 'investigation':
      return out(d.text, 'neutral');
    case 'execution':
      return out(`أُعدم ${cname(state, d.char)} في ${fshort(state, d.faction)}.`, 'grave');
    case 'celebration':
      return out(`أقام ${ruler(state, d.faction)} ${d.kind === 'festival' ? 'احتفالات عامة' : d.kind === 'tournament' ? 'سباقًا للفرسان' : 'وليمة للأعيان'}.`, 'good');
    case 'abdication':
      return out(`تنازل ${cname(state, d.old)} عن عرش ${fname(state, d.faction)} ${li(cname(state, d.heir))}.`, 'neutral', 'تنازل عن العرش');
    case 'bilateral.transfer':
      return out(`أرسل ${d.from === 'saud' ? 'الملك سعود' : 'الملكة لينا'}: ${d.items}.`, 'good');
    case 'bilateral.aid':
      return out(`${d.from === 'saud' ? 'الملك سعود يرسل' : 'الملكة لينا ترسل'} معونة: ${d.gold ? gold(d.gold) : ''}${d.gold && d.food ? ' و' : ''}${d.food ? num(d.food) + ' حصة غذاء' : ''}.`, 'good', d.crisis ? `${d.from === 'saud' ? 'الملك سعود يهب' : 'الملكة لينا تهب'} لنجدة الجار في محنته` : null);
    case 'bilateral.federation':
      return out('قام حلف التاجين بين المملكتين.', 'good', 'حلف التاجين: دفاع مشترك وتجارة حرة');
    case 'bilateral.union':
      return out('اتحدت المملكتان في اتحاد ملكي.', 'good', 'مملكتان وراية واحدة: قيام الاتحاد الملكي');
    case 'bilateral.wedding':
      return out(`عُقد قران ${cname(state, d.a)} و${cname(state, d.b)}.`, 'good', 'زفاف العرشين');
    case 'bilateral.separation':
      return out('انفض الاتحاد بين التاجين.', 'bad', 'افتراق التاجين');
    case 'bilateral.jointCommand':
      return out('قامت قيادة عسكرية مشتركة بين التاجين.', 'good');
    case 'bilateral.project':
      return out(`اتفق التاجان على مشروع مشترك كلفته ${gold(d.cost)}.`, 'good');
    case 'bilateral.moment':
      return out(d.text, d.kind === 'difficult' || d.kind === 'separation' ? 'bad' : 'good');
    case 'summit.called':
      return out(`${d.by === 'saud' ? 'الملك سعود يدعو' : 'الملكة لينا تدعو'} إلى اجتماع طارئ: ${d.agenda || 'شؤون عاجلة'}.`, 'neutral');
    case 'annual.report':
      return out(`التقرير السنوي لعام ${num(d.year)}: السكان ${num(d.pop)}، الإيرادات ${gold(d.revenue)}، النفقات ${gold(d.expenses)}، الخزينة ${gold(d.treasury)}، الدين ${gold(d.debt)}، الجيش ${num(d.army)}.`, 'neutral');
    case 'campaign.end':
      return out(d.reason === 'bothFallen' ? 'سقط العرشان. انتهت الحكاية كما لم يتمنها أحد.' : 'انتهى زمن الحملة. التاريخ سيحكم.', d.reason === 'bothFallen' ? 'grave' : 'neutral', d.reason === 'bothFallen' ? 'التاريخ يطوي صفحة التاجين' : null);
    // ------------------------------------------------ royal creations
    case 'custom.founded': {
      const who = ev.factions.length > 1 ? `${fshort(state, ev.factions[0])} و${fshort(state, ev.factions[1])} معًا` : fshort(state, ev.factions[0]);
      return out(`أعلنت ${who} إنشاء «${d.name}» في ${pname(state, d.prov)}: كلفة مقدّرة ${gold(d.cost)} على نحو ${num(d.months)} ${d.months === 1 ? 'شهر' : 'أشهر'}.${d.joint ? ' مشروع مشترك بين التاجين.' : ''}`, 'neutral', ev.important ? `«${d.name}»: مشروع كبير يبدأ في ${pname(state, d.prov)}` : null);
    }
    case 'custom.joined':
      return out(`وافقت ${fshort(state, d.by)} على المشاركة في «${d.name}»، فبدأ العمل المشترك.`, 'good');
    case 'custom.declined':
      return out(d.expired ? `سقط عرض «${d.name}» المشترك بعد أن بقي بلا جواب.` : `رفضت ${fshort(state, d.by)} المشاركة في «${d.name}».`, 'bad');
    case 'custom.progress':
      return out(`بلغ العمل في «${d.name}» ${num(d.pct)}٪.`, 'neutral');
    case 'custom.delay':
      return out(`تأخر العمل في «${d.name}»: الأيدي العاملة لا تكفي، والمشرفون يطلبون رجالًا.`, 'bad');
    case 'custom.overrun':
      return out(`تجاوزت كلفة «${d.name}» التقدير بـ${gold(d.extra)}؛ صارت الكلفة الكلية نحو ${gold(d.total)}.`, 'bad');
    case 'custom.corruption':
      return out(`نقص من أموال «${d.name}» نحو ${gold(d.amount)} لم يظهر لها أثر في البناء. ${d.director >= 0 && state.characters[d.director] ? `والإشراف بيد ${state.characters[d.director].name}.` : ''}`, 'bad');
    case 'custom.completed':
      return out(`اكتمل «${d.name}» في ${pname(state, d.prov)} وبدأ عمله، بعد إنفاق ${gold(d.spent)}${d.spent > d.planned * 1.05 ? ` (وكان التقدير ${gold(d.planned)})` : ''}.`, 'good', ev.important ? `«${d.name}» يفتح أبوابه في ${pname(state, d.prov)}` : null);
    case 'custom.graduate': {
      const ch = state.characters[d.char];
      const what = d.kind === 'officers' ? 'ضابطًا' : d.kind === 'scholars' ? 'عالمًا' : 'إداريًا';
      return out(`تخرّج ${ch?.name ?? 'أحدهم'} في «${d.name}» ${what}${d.stat >= 16 ? '، ويتحدث أساتذته عن موهبة لم يروا مثلها' : ''}.`, d.stat >= 16 ? 'good' : 'neutral', ev.important ? `«${d.name}» يخرّج موهبة نادرة` : null);
    }
    case 'custom.breakthrough':
      return out(`اكتشاف في «${d.name}»: ${d.what}.`, 'good', `«${d.name}»: اكتشاف يغيّر المملكة`);
    case 'custom.decline':
      return out(`ضعف أداء «${d.name}» (نحو ${num(d.efficiency)}٪ مما ينبغي): المال قليل أو الإدارة سيئة.`, 'bad');
    case 'custom.collapsed':
      return out(`انهار «${d.name}» بعد عام من الإهمال، وذهب ما أُنفق عليه (${gold(d.spent)}).`, 'grave', `«${d.name}» يغلق أبوابه بعد انهيار طويل`);
    case 'custom.abandoned':
      return out(`تُرك «${d.name}» ناقصًا عند ${num(d.progress)}٪ بعد أن انقطع عنه المال؛ ضاع ما أُنفق (${gold(d.spent)}).`, 'grave', `مشروع «${d.name}» يُترك ناقصًا`);
    case 'custom.destroyed':
      return out(`دُمّر «${d.name}» في الحرب بعد سقوط ${pname(state, d.prov)}.`, 'grave', `الحرب تأتي على «${d.name}»`);
    case 'custom.closed':
      return out(`${d.how === 'demolish' ? 'هُدم' : 'أُغلق'} «${d.name}» بأمر العرش.`, 'neutral');
    case 'custom.sold':
      return out(`بيع «${d.name}» للتجار بـ${gold(d.price)}.`, 'neutral');
    case 'custom.suspended':
      return out(`عُلّق العمل في «${d.name}».`, 'neutral');
    case 'custom.resumed':
      return out(`استُؤنف العمل في «${d.name}».`, 'neutral');
    default: {
      // 3.0 modules narrate their own events
      const x = narrateActivity(state, ev, viewer) ?? narrateMystery(state, ev, viewer) ?? narrateCommander(state, ev, viewer) ?? narrateAmbition(state, ev, viewer) ?? narrateLegacy(state, ev, viewer) ?? narrateStanding(state, ev, viewer);
      if (x) return out(x.text, x.tone, x.headline ?? null);
      return out(`حدث: ${ev.type}`, 'neutral');
    }
  }
}

const REVOLT_AR: Record<string, string> = { peasant: 'ثورة فلاحين', noble: 'تمرد أعيان', separatist: 'حركة انفصالية', religious: 'فتنة مذهبية', pretender: 'أنصار مدّعٍ للعرش' };
const REVOLT_HEAD: Record<string, string> = { peasant: 'الفلاحون يحملون السلاح', noble: 'تمرد الأعيان', separatist: 'نزعة انفصالية', religious: 'فتنة مذهبية', pretender: 'أنصار المدّعي يثورون' };

/** A letter from an AI ruler answering a proposal; voice depends on personality. */
export function narrateProposalReply(state: GameState, p: Proposal, accept: boolean, reason: string, result: string): { subject: string; body: string } {
  const sender = state.factions[p.to];
  const r = charById(state, sender.ruler);
  const warm = sender.relations[p.from].opinion > 20;
  const proud = sender.ai.aggression > 0.6;
  const opening = warm ? pick(p.id, ['إلى الأخ الكريم', 'إلى صاحب العرش الصديق', 'إلى الجار العزيز']) : proud ? pick(p.id, ['إلى من يهمه الأمر', 'إلى صاحب الكتاب']) : pick(p.id, ['إلى صاحب العرش', 'إلى الجار الكريم']);
  const subject = `${accept ? 'قبول' : 'رد على'} ${PROPOSAL_AR[p.type] ?? 'مقترح'}`;
  const verdict = accept
    ? pick(p.id + 1, ['وقد نظرنا فيما عرضتم، فرأينا فيه خيرًا للطرفين، وقبلناه.', 'قبلنا ما عرضتم، والعهد بيننا شاهد.', 'رأى مجلسنا أن عرضكم حسن، فوافقنا عليه.'])
    : proud
      ? pick(p.id + 2, ['لا نرى فيما عرضتم ما يليق بنا.', 'عرضكم مردود، والأيام بيننا.', 'لم يجد مجلسنا في كتابكم ما يستحق الموافقة.'])
      : pick(p.id + 3, ['نعتذر عن قبول ما عرضتم في هذا الوقت.', 'نظرنا في عرضكم، ونرى أن الوقت لم يحن له.', 'مع تقديرنا لكتابكم، لا نستطيع الموافقة.']);
  const why = reason ? ` ${reason}.` : '';
  const sign = `\n— ${rulerTitle(state, sender)}`;
  void result;
  void r;
  return { subject, body: `${opening}،\n\n${verdict}${why}${sign}` };
}

export function monthName(day: number) {
  return MONTH_NAMES[Math.floor(day / 30) % 12];
}
export { yearOf };
