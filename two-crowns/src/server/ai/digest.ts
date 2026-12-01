// Compact, authorised summaries of what ONE crown may know. Everything here is
// derived from buildView(state, seat) — the same fog-of-war view the player's
// own screens use — so neither the AI nor the fallback reports can see hidden
// plots, NPC intentions, RNG state, other realms' true figures, or the other
// player's private papers.

import type { PlayerView, ProvView, FactionView, CharView, ArmyView } from '../../sim/view';
import {
  BUILDING_AR, EXPENSE_AR, GROUP_AR, INCOME_AR, PORTFOLIO_AR, PROPOSAL_AR, ROLE_AR, STANCE_AR, STATUS_AR, TREATY_AR, UNIT_AR,
} from '../../client/format';
import { normalizeAr } from '../../sim/command';

const n0 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '?' : Math.round(v).toLocaleString('en-US'));
const p0 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '?' : `${Math.round(v * 100)}%`); // for fractions (0.12)
const pc = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '?' : `${Math.round(v)}%`); // for values already in percent (0..100)
const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1) + '…' : s);
const sum = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);

export function provName(v: PlayerView, id: number): string {
  const p = v.provinces[id];
  return p ? `${p.town || p.name}` : `#${id}`;
}
export function facName(v: PlayerView, id: number): string {
  return v.factions.find((f) => f.id === id)?.name ?? (id === v.realm.id ? v.realm.name : `#${id}`);
}
function myProvinces(v: PlayerView): ProvView[] {
  return v.provinces.filter((p) => p.owner === v.me.faction);
}
function lastLedger(v: PlayerView) {
  const L = v.realm.ledgerPrev && (Object.keys(v.realm.ledgerPrev.income ?? {}).length || Object.keys(v.realm.ledgerPrev.expense ?? {}).length) ? v.realm.ledgerPrev : v.realm.ledger;
  return { income: L?.income ?? {}, expense: L?.expense ?? {} };
}
function top(r: Record<string, number>, labels: Record<string, string>, k = 5) {
  return Object.entries(r)
    .filter(([, x]) => Math.abs(x) >= 1)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, k)
    .map(([key, x]) => `${labels[key] ?? key} ${n0(x)}`)
    .join('، ');
}

export const SECTIONS = ['overview', 'treasury', 'food', 'military', 'society', 'provinces', 'court', 'crises', 'advice', 'partner', 'intel', 'events', 'projects'] as const;
export type Section = (typeof SECTIONS)[number];

/** One section of the realm report, as compact Arabic text with Western digits. */
export function realmSection(v: PlayerView, s: Section): string {
  const r = v.realm;
  switch (s) {
    case 'overview': {
      const L = lastLedger(v);
      const wars = v.wars.filter((w: any) => w.mySide);
      return [
        `التاريخ: ${v.meta.date} (الدور ${v.meta.turn}، الصعوبة: ${v.meta.difficultyAr})`,
        `المملكة: ${r.name} — الحكم: ${r.governmentAr} — حال العرش: ${STATUS_AR[r.status] ?? r.status}`,
        `العاهل: ${r.ruler?.full ?? '؟'}${r.ruler ? `، العمر ${r.ruler.age}، الصحة: ${r.ruler.health}` : ''}${r.heir ? `؛ ولي العهد: ${r.heir.name}` : '؛ لا ولي عهد'}`,
        `الخزينة ${n0(r.treasury)} دينار؛ الدين ${n0(r.debt)}؛ دخل الشهر الماضي ${n0(sum(L.income))} ومصروفه ${n0(sum(L.expense))}`,
        `الاستقرار ${r.stability}/100، الشرعية ${r.legitimacy}/100، الهيبة ${r.prestige}/100، إنهاك الحرب ${r.warExhaustion}/100`,
        `الطعام: مخزون يكفي ${r.foodMonths} شهرًا؛ مؤشر سعر الحبوب ${r.foodIndex}`,
        `الجيش ${n0(r.armyTotal)} رجل؛ الاحتياط البشري ${n0(r.manpower)}؛ الأقاليم ${r.provincesCount}`,
        `الحروب الجارية: ${wars.length ? wars.map((w: any) => `${w.name} (النتيجة ${Math.round(w.mySide === 'attackers' ? w.score : -w.score)})`).join('، ') : 'لا حرب'}`,
        `قرارات معلّقة: ${v.decisions.length}؛ مؤامرات مكشوفة: ${v.plots.length}؛ رسائل غير مقروءة: ${v.inbox.filter((i: any) => !i.read).length}`,
        v.me.defeated ? `تنبيه: هذا التاج سقط (${v.me.defeatReason ?? ''}).` : '',
      ].filter(Boolean).join('\n');
    }
    case 'treasury': {
      const L = lastLedger(v);
      const loans = (r.loans ?? []).map((l: any) => `قرض ${n0(l.principal)} بفائدة ${p0(l.rate)} يستحق ${l.due}`).slice(0, 5);
      return [
        `الخزينة ${n0(r.treasury)} دينار؛ إجمالي الدين ${n0(r.debt)}؛ الجدارة الائتمانية ${r.creditworthiness}؛ فائدة الاقتراض المعروضة ${p0(r.loanRate)}`,
        `أهم الدخل (الشهر الماضي): ${top(L.income, INCOME_AR) || 'لا شيء'}`,
        `أهم المصروفات: ${top(L.expense, EXPENSE_AR) || 'لا شيء'}`,
        `صافي الشهر: ${n0(sum(L.income) - sum(L.expense))}`,
        `الضرائب: خراج ${p0(r.taxes.land)}، مكوس ${p0(r.taxes.trade)}، رؤوس ${p0(r.taxes.poll)}، أعيان ${p0(r.taxes.nobles)} (الحد الأعلى ${p0(r.maxTax)})`,
        `المتأخرات: جند ${n0(r.arrears.army)}، موظفون ${n0(r.arrears.officials)}، صيانة ${n0(r.arrears.maintenance)}`,
        `التضخم الشهري ${p0(r.inflation)}؛ نقاء العملة ${p0(r.coinPurity)}؛ ثقة التجار ${r.merchantConfidence}/100؛ الفساد ${p0(r.corruption)}`,
        `الناتج ${n0(r.gdp)} (النمو ${p0(r.gdpGrowth)})؛ البطالة ${p0(r.unemployment)}؛ الفقر ${p0(r.poverty)}`,
        loans.length ? `القروض: ${loans.join('؛ ')}` : 'لا قروض قائمة',
      ].join('\n');
    }
    case 'food': {
      const hungry = myProvinces(v).filter((p) => p.famine || (p.foodMonths !== null && p.foodMonths < 2)).map((p) => `${p.town || p.name} (${p.famine ? 'مجاعة' : `${p.foodMonths} شهر`})`);
      return [
        `مخزون الطعام ${n0(r.foodStock)} حصة، يكفي ${r.foodMonths} شهرًا؛ الأهراء الملكية ${n0(r.granary)}`,
        `سعر الحبوب ${r.foodPrice} دينار للحصة (مؤشر ${r.foodIndex}؛ سعر السوق العالمي ${v.meta.worldPrice})`,
        `سياسة الإغاثة من الأهراء: ${r.policies.granaryRelief ? 'مفعلة' : 'معطلة'}؛ التسعير الجبري: ${r.policies.priceControls ? 'مفعل' : 'معطل'}؛ التقنين: ${r.policies.rationing ? 'مفعل' : 'معطل'}`,
        hungry.length ? `أقاليم في خطر: ${hungry.join('، ')}` : 'لا إقليم في خطر غذائي واضح',
        `الموسم: ${v.meta.season}`,
      ].join('\n');
    }
    case 'military': {
      const mine = v.armies.filter((a) => a.mine);
      const wars = v.wars.filter((w: any) => w.mySide);
      return [
        `مجموع الجيش ${n0(r.armyTotal)}؛ الاحتياط ${n0(r.manpower)}؛ الأسطول ${n0(r.fleet?.ships)} سفينة؛ التجنيد: ${r.policies.conscription}`,
        ...mine.slice(0, 10).map((a) => armyLine(v, a)),
        wars.length ? `الحروب: ${wars.map((w: any) => `${w.name}: نحن ${w.mySide === 'attackers' ? 'المهاجمون' : 'المدافعون'}، النتيجة ${Math.round(w.mySide === 'attackers' ? w.score : -w.score)}، الخصوم ${(w.mySide === 'attackers' ? w.defenders : w.attackers).map((id: number) => facName(v, id)).join('/')}`).join('؛ ')}` : 'لا حرب جارية',
        enemyNear(v),
      ].filter(Boolean).join('\n');
    }
    case 'society': {
      const g = Object.entries(r.groups ?? {}).map(([k, x]: any) => `${GROUP_AR[k] ?? k}: ولاء ${Math.round(x.loyalty)} نفوذ ${Math.round(x.influence)}`);
      const unrest = myProvinces(v).filter((p) => (p.unrestEst ?? 0) > 35 || p.rebels).map((p) => `${p.town || p.name} (اضطراب ${pc(p.unrestEst)}${p.rebels ? `، متمردون: ${p.rebels.cause}` : ''})`);
      return [
        `السكان ${n0(sum(r.pop))}؛ الفقر ${p0(r.poverty)}؛ البطالة ${p0(r.unemployment)}؛ التفاوت ${p0(r.inequality)}`,
        `الفئات: ${g.join('؛ ')}`,
        unrest.length ? `اضطرابات: ${unrest.join('، ')}` : 'لا اضطرابات كبيرة',
        `الإنفاق: البلاط ${r.spending.court}، الرعاية ${r.spending.welfare}، التعليم ${r.spending.education}، الصيانة ${r.spending.maintenance}، رواتب الموظفين ${r.spending.officialPay}، رواتب الجند ${r.spending.militaryPay}، ديوان الخبر ${r.spending.intel} (1 = المعتاد)`,
      ].join('\n');
    }
    case 'provinces':
      return myProvinces(v)
        .slice(0, 24)
        .map((p) => `#${p.id} ${p.town || p.name} (${p.kind}): سكان ${n0(p.popEst)}، ولاء ${p.loyalty ?? '?'}، اضطراب ${pc(p.unrestEst)}، طعام ${p.foodMonths ?? '?'} شهر، ازدهار ${pc(p.prosperity)}${p.construction ? `، يُبنى ${BUILDING_AR[p.construction.building]} (${p.construction.daysLeft} يومًا)` : ''}${p.siege ? `، تحت حصار ${facName(v, p.siege.by)}` : ''}${p.famine ? '، مجاعة' : ''}${p.disease ? '، وباء' : ''}`)
        .join('\n');
    case 'court': {
      const council = v.council.map((c) => {
        const ch = v.court.find((x) => x.id === c.minister);
        return `${PORTFOLIO_AR[c.portfolio] ?? c.portfolio}: ${ch ? `${ch.name} (#${ch.id}) — ولاء مقدَّر ${ch.loyaltyEst}، صفات: ${ch.traits.join('، ') || '—'}` : 'شاغر'}`;
      });
      const plots = v.plots.map((p: any) => `مؤامرة مكشوفة (${p.kind}) يقودها ${v.court.find((c) => c.id === p.leader)?.name ?? '؟'} — تقدّمها نحو ${p.progress}%`);
      return [...council, ...plots, `عدد رجال البلاط المعروفين: ${v.court.length}`].join('\n');
    }
    case 'crises':
      return v.decisions.length
        ? v.decisions.map((d: any) => `#${d.id} ${d.title}${d.urgent ? ' (عاجل)' : ''}: ${clip(d.body, 260)} — الخيارات: ${d.options.map((o: any) => o.label).join(' / ')}`).join('\n')
        : 'لا قرارات معلّقة أمام العرش';
    case 'advice':
      return v.advice.map((a) => `${a.title}: ${clip(a.text, 220)}${a.actions.length ? ` [يقترح: ${a.actions.map((x) => x.label).join('، ')}]` : ''}`).join('\n') || 'المجلس صامت';
    case 'partner': {
      const b = v.bilateral;
      const pr = b.partnerRuler as CharView | null;
      return [
        `${v.partner.title}: ${pr?.full ?? '؟'}${v.partner.defeated ? ' (سقط)' : ''}`,
        `الرابطة ${b.bond}/100، الثقة ${b.trust}/100، الترابط ${b.interdependence}/100`,
        `المعاهدات بين التاجين: ${b.treaties.map((t: string) => TREATY_AR[t] ?? t).join('، ') || 'لا شيء'}`,
        `المشاريع المشتركة: ${b.projects.map((p: any) => `${p.ar} (${Math.round((p.progress ?? 0) * 100)}%)`).join('، ') || 'لا شيء'}`,
        `آخر الرسائل بينكما: ${b.letters.slice(-3).map((l: any) => `${l.from === v.me.seat ? 'منك' : 'إليك'}: «${clip(l.text, 90)}»`).join(' | ') || 'لا رسائل'}`,
      ].join('\n');
    }
    case 'intel':
      return v.intel.slice(-8).reverse().map((i) => `${i.date} — عن ${i.about >= 0 ? facName(v, i.about) : 'الداخل'} (موثوقية ${p0(i.reliability)}): ${clip(i.text, 200)}`).join('\n') || 'لا تقارير استخبارية حديثة';
    case 'events':
      return v.chronicle.slice(-14).map((e) => `${e.date}: ${clip(e.text, 220)}`).join('\n') || 'لا أحداث مدوّنة بعد';
    case 'projects':
      return (v.customs ?? []).length
        ? v.customs.map((c) => `#${c.id} «${c.name}» (${c.kindAr} ${c.categoryAr}، ${c.scaleAr}) في ${c.town}: ${c.statusAr}${c.status === 'building' ? ` ${c.progress}%` : c.status === 'active' ? `، أداء ${c.efficiency}%` : ''}؛ أُنفق ${n0(c.spent)} من ${n0(c.costNow)}؛ تشغيل ${n0(c.monthly)} شهريًا بتمويل ${Math.round(c.funding * 100)}%${c.joint ? '؛ مشترك' : ''}${c.awaitingMe ? '؛ ينتظر موافقتنا' : ''}${c.produced.length ? `؛ خرّج ${c.produced.length} شخصية بارزة` : ''}؛ الإدارة: ${c.director?.name ?? c.ministry}`).join('\n')
        : 'لا مشاريع ولا مؤسسات ملكية بعد';
  }
}

function armyLine(v: PlayerView, a: ArmyView): string {
  return `جيش #${a.id} «${a.name}» في ${provName(v, a.location)}: ${n0(a.size)} رجل (${Object.entries(a.units ?? {}).filter(([, x]) => (x as number) > 0).map(([k, x]) => `${UNIT_AR[k] ?? k} ${n0(x as number)}`).join('، ')})، معنويات ${a.morale ?? '?'}، تموين ${a.supply ?? '?'}، تدريب ${a.training ?? '?'}، القائد ${a.commanderName ?? '—'}، الوضع ${STANCE_AR[a.stance ?? ''] ?? a.stance ?? '—'}${a.path?.length ? `، يسير نحو ${provName(v, a.path[a.path.length - 1])}` : ''}${a.arrears ? `، متأخرات ${n0(a.arrears)}` : ''}`;
}

function enemyNear(v: PlayerView): string {
  const mineIds = new Set(myProvinces(v).map((p) => p.id));
  const hostile = v.armies.filter((a) => !a.mine && v.factions.find((f) => f.id === a.faction)?.atWar && mineIds.has(a.location));
  return hostile.length ? `جيوش معادية داخل أرضنا: ${hostile.map((a) => `${facName(v, a.faction)} نحو ${n0(a.size)}${a.sizeEst ? ' (تقدير)' : ''} في ${provName(v, a.location)}`).join('، ')}` : '';
}

/** The world as this crown's diplomats and spies see it. */
export function worldReport(v: PlayerView, focus?: string): string {
  const fs = v.factions.filter((f) => f.alive && f.id !== v.me.faction);
  const wanted = focus ? fs.filter((f) => matches(f.name, focus) || matches(f.short, focus)) : [];
  const list = (wanted.length ? wanted : fs.sort((a, b) => Number(b.neighbor) - Number(a.neighbor) || b.armyEst - a.armyEst).slice(0, 12)).map((f) => factionLine(v, f));
  const otherWars = v.wars.filter((w: any) => !w.mySide).slice(0, 6).map((w: any) => `${w.name}: ${w.attackers.map((i: number) => facName(v, i)).join('/')} ضد ${w.defenders.map((i: number) => facName(v, i)).join('/')}`);
  const heads = v.news.slice(-8).map((n) => `${n.date}: ${n.headline}`);
  return [
    `الممالك المعروفة (تقديرات دبلوماسيينا وجواسيسنا):`,
    ...list,
    otherWars.length ? `حروب الآخرين: ${otherWars.join('؛ ')}` : 'لا حروب معروفة بين الآخرين',
    heads.length ? `عناوين الأخبار: ${heads.join(' | ')}` : '',
  ].filter(Boolean).join('\n');
}

export function factionLine(v: PlayerView, f: FactionView): string {
  // say WITH WHOM each treaty is: one realm's treaties with third parties are not treaties with us
  const tr = f.treaties as (FactionView['treaties'][number] & { other?: number })[];
  const withUs = tr.filter((t) => t.other === v.me.faction).map((t) => TREATY_AR[t.type] ?? t.type);
  const withOthers = tr.filter((t) => t.other !== undefined && t.other !== v.me.faction).map((t) => `${TREATY_AR[t.type] ?? t.type} مع ${facName(v, t.other!)}`);
  return `#${f.id} ${f.name} (${f.kindAr})${f.seat ? ' [التاج الآخر]' : ''}: العاهل ${f.ruler} (${f.rulerAge})، ${STATUS_AR[f.status] ?? f.status}، أقاليم ${f.provinces}، جيش نحو ${n0(f.armyEst)} (هامش الخطأ ±${pc(f.armyErr)})، خزينة ${f.treasuryEst}، استقرار ${f.stabilityEst}، رأينا فيهم ${Math.round(f.opinionOfThem)}، رأيهم فينا ${f.theirOpinion}، الثقة ${f.trust}${f.atWar ? '، في حرب معنا' : ''}${f.neighbor ? '، جار' : ''}، معاهداتهم معنا: ${withUs.join('/') || 'لا شيء'}${withOthers.length ? `، معاهداتهم مع غيرنا: ${withOthers.join('، ')}` : ''}${f.embargo ? '، حظر تجاري' : ''}، توسّع عدواني ${f.aggressiveExpansion}`;
}

export function matches(name: string, q: string): boolean {
  const a = normalizeAr(name).replace(/^ال/, '');
  const b = normalizeAr(q).replace(/^ال/, '');
  return !!b && (a.includes(b) || b.includes(a));
}

export function findProvince(v: PlayerView, q: string | number): ProvView | undefined {
  if (typeof q === 'number' || /^\d+$/.test(String(q))) return v.provinces[Number(q)];
  return v.provinces.find((p) => matches(p.town || '', String(q)) || matches(p.name, String(q)));
}
export function findFaction(v: PlayerView, q: string | number): FactionView | undefined {
  if (typeof q === 'number' || /^\d+$/.test(String(q))) return v.factions.find((f) => f.id === Number(q));
  return v.factions.find((f) => matches(f.name, String(q)) || matches(f.short, String(q)) || matches(f.ruler, String(q)));
}
export function findCharacter(v: PlayerView, q: string | number): CharView | undefined {
  const all = [...v.court, ...v.foreignRulers, ...(v.bilateral.partnerRuler ? [v.bilateral.partnerRuler] : [])];
  if (typeof q === 'number' || /^\d+$/.test(String(q))) return all.find((c) => c.id === Number(q));
  return all.find((c) => matches(c.name, String(q)) || matches(c.full, String(q)));
}

export function provinceDetail(v: PlayerView, p: ProvView): string {
  const own = p.owner === v.me.faction;
  return [
    `#${p.id} ${p.town || p.name} — ${p.name}؛ المالك ${facName(v, p.owner)}${p.controller !== p.owner ? `، يسيطر عليه ${facName(v, p.controller)}` : ''}؛ التضاريس ${p.terrain}${p.river ? '، على نهر' : ''}${p.coastal ? '، ساحلي' : ''}`,
    `معلوماتنا عمرها ${p.age} يومًا؛ السكان نحو ${n0(p.popEst)}؛ الأسوار ${p.walls}؛ الدمار ${pc(p.devastation)}`,
    own
      ? `ولاء ${p.loyalty}، اضطراب ${pc(p.unrestEst)}، طعام ${p.foodMonths} شهر، صحة ${pc(p.health)}، تعليم ${pc(p.literacy)}، جوع ${pc(p.hunger)}، لاجئون ${n0(p.refugees)}، المباني: ${Object.entries(p.buildings ?? {}).filter(([, x]) => (x as number) > 0).map(([k, x]) => `${BUILDING_AR[k] ?? k} ${x}`).join('، ') || 'لا شيء'}`
      : `اضطراب ${p.unrestEst === null ? 'غير معروف' : pc(p.unrestEst)}، ازدهار ${p.prosperity === null ? 'غير معروف' : pc(p.prosperity)}`,
    p.siege ? `تحت حصار ${facName(v, p.siege.by)} (تقدّم الحصار ${pc(p.siege.progress)})` : '',
    p.rebels ? `متمردون: ${p.rebels.cause} بقوة ${n0(p.rebels.strength)}` : '',
    `الجيوش هناك: ${v.armies.filter((a) => a.location === p.id).map((a) => `${facName(v, a.faction)} ${n0(a.size)}${a.sizeEst ? ' (تقدير)' : ''}`).join('، ') || 'لا جيوش معروفة'}`,
  ].filter(Boolean).join('\n');
}

export function characterDetail(v: PlayerView, c: CharView): string {
  return [
    `#${c.id} ${c.full} — ${ROLE_AR[c.role] ?? c.role}${c.office ? ` (${PORTFOLIO_AR[c.office] ?? c.office})` : ''} من ${facName(v, c.faction)}؛ العمر ${c.age}؛ الصحة ${c.health}`,
    `القدرات: علم ${c.stats.int}، حرب ${c.stats.mar}، دبلوماسية ${c.stats.dip}، إدارة ${c.stats.ste}، دهاء ${c.stats.itg}؛ السمعة ${c.reputation}`,
    `الصفات المعروفة: ${c.traits.join('، ') || '—'}؛ الولاء المقدّر: ${c.loyaltyEst}${c.beliefs ? `؛ الميول: ${c.beliefs.hawk}، ${c.beliefs.reform}، ${c.beliefs.central}` : ''}`,
    c.secret ? `سرّ مكشوف لنا: ${c.secret}` : '',
    c.imprisoned ? 'مسجون' : c.exiled ? 'منفي' : '',
  ].filter(Boolean).join('\n');
}

export function proposalsDigest(v: PlayerView): string {
  const pend = v.proposals.filter((p: any) => p.status === 'pending');
  return pend.length ? pend.map((p: any) => `${PROPOSAL_AR[p.type] ?? p.type}: ${p.from === v.me.faction ? `منا إلى ${facName(v, p.to)}` : `من ${facName(v, p.from)} إلينا`}`).join('، ') : 'لا عروض معلّقة';
}

/**
 * A full report written without any AI, from the simulation's own figures.
 * Used for informational decrees ("أخبرني عن أحوال المملكة والعالم") when the AI
 * is off, out of budget or unreachable, so the decree box always answers.
 */
export function fallbackReport(v: PlayerView, text: string): string {
  const t = normalizeAr(text);
  const want = (re: RegExp) => re.test(t);
  const parts: string[] = [];
  const all = !want(/خزين|مال|ميزاني|دخل|ضريب|قرض|دين|طعام|غذا|حبوب|مجاع|جيش|جند|عسكر|حرب|عالم|دول|ممالك|جيران|اخبار|احداث|مجلس|وزرا|ازم|قرار|شعب|سكان|اضطراب|ولاي|اقاليم|مدن|لينا|سعود|التاج الاخر|استخبار|جواسيس/) || want(/وضاع|احوال|تقرير|تقارير|ملخص|كل شي/);
  const add = (title: string, body: string) => body && parts.push(`【${title}】\n${body}`);
  add('موجز المملكة', realmSection(v, 'overview'));
  if (want(/مشاريع|مشروع|مؤسسات|مؤسسه|اكاديميه|جامعه|بناء/)) add('المشاريع والمؤسسات', realmSection(v, 'projects'));
  if (all || want(/خزين|مال|ميزاني|دخل|ضريب|قرض|دين/)) add('الخزينة والاقتصاد', realmSection(v, 'treasury'));
  if (all || want(/طعام|غذا|حبوب|مجاع/)) add('الطعام', realmSection(v, 'food'));
  if (all || want(/جيش|جند|عسكر|حرب/)) add('الجيش والحروب', realmSection(v, 'military'));
  if (all || want(/شعب|سكان|اضطراب|فئات/)) add('المجتمع', realmSection(v, 'society'));
  if (want(/اقاليم|مدن|ولاي/)) add('الأقاليم', realmSection(v, 'provinces'));
  if (all || want(/ازم|قرار/)) add('القرارات المعلّقة', realmSection(v, 'crises'));
  if (all || want(/احداث|اخبار/)) add('أحداث المملكة الأخيرة', realmSection(v, 'events'));
  if (all || want(/عالم|دول|ممالك|جيران/)) add('أحوال العالم', worldReport(v));
  if (want(/مجلس|وزرا|نصيح|راي/)) add('آراء المجلس', realmSection(v, 'advice'));
  if (want(/لينا|سعود|التاج الاخر|شريك/)) add('التاج الآخر', realmSection(v, 'partner'));
  if (want(/استخبار|جواسيس|خبر/)) add('تقارير الاستخبارات', realmSection(v, 'intel'));
  return parts.join('\n\n');
}

/** Does this text ask for information rather than give orders? (rule-based) */
export function looksInformational(text: string): boolean {
  // polite or vocative openings do not hide the question: "يا كاتب الديوان كم عندنا…", "تكفى وش…"
  const t = normalizeAr(text).replace(/^(?:(?:يا|ايها|يا ايها) [^ ]+(?: [^ ]+)?|تكفي|تكفون|لو سمحت|من فضلك|بسرعه|الحين|طال عمرك)[,،]?\s+/, '');
  if (/[?؟]\s*$/.test(text) && !/(ابني|اسس|انشي|انشئ|افتح|سوي|اصدر|اطلق|ارفع|خفض|جند|حرك|اعلن)/.test(t)) return true;
  return /^(ما|ماذا|كم|كيف|هل|متى|اين|من|لماذا|ليش|وش|ايش|شو|وشلون|كيفه|عطني|اعطني|اعطيني|ابي اعرف|ابغى اعرف|ابغي اعرف|اريد ان اعرف|اريد معرفه|معرفه|اخبرني|خبرني|قل لي|قولي|بلغني|اطلعني|وضح|اشرح|لخص|تقرير|تقارير|ملخص)/.test(t) ||
    /(اوضاع|احوال|تقرير|تقارير|ملخص|اخبار|معرفه|اعرف)/.test(t);
}
