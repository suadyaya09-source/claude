// The royal council. Each minister sees the realm through their own
// competence, beliefs and interests — and sometimes through a patron's eyes.
// Advice can be sound, mistaken, biased, incomplete or deliberately misleading.

import { BASE_GRAIN_PRICE, BUILDING_INFO, PORTFOLIO_AR, PORTFOLIO_STAT } from './constants';
import { hashNormal, hashNoise } from './rng';
import type { Action, Building, Character, Faction, GameState, Portfolio } from './types';
import { PORTFOLIOS } from './types';
import {
  armiesOf, armySize, charById, clamp, debtOf, factionArmy, gold, hasTreaty, isAtWar, neighborsOfFaction, num, pct, popTotal, warsOf,
} from './util';
import { foodPrice, creditworthiness } from './economy';
import { militaryPower } from './diplomacy';

export interface Advice {
  portfolio: Portfolio;
  minister: number; // -1 vacant
  title: string;
  text: string;
  actions: { label: string; action: Action }[];
  confidence: number; // minister's stated confidence 0..1
  stance: 'urgent' | 'caution' | 'opportunity' | 'routine';
}

function est(state: GameState, c: Character | undefined, key: string, truth: number): number {
  const skill = c ? c.stats[PORTFOLIO_STAT[(c.office ?? 'finance') as Portfolio]] : 3;
  const err = hashNormal(state.seed, 'adv', key, c?.id ?? -1, Math.floor(state.day / 30)) * (0.45 - skill * 0.018);
  return Math.max(0, truth * (1 + err));
}

export function councilAdvice(state: GameState, f: Faction): Advice[] {
  const out: Advice[] = [];
  for (const port of PORTFOLIOS) {
    const c = charById(state, f.council[port]);
    const valid = c && c.alive && c.imprisonedBy < 0 && c.faction === f.id;
    if (!valid) {
      out.push({ portfolio: port, minister: -1, title: `${PORTFOLIO_AR[port]}: المنصب شاغر`, text: 'لا أحد يتولى هذا الديوان. الأعمال تتعطل والفرص تضيع حتى يُعيَّن من يقوم بها.', actions: [], confidence: 0, stance: 'urgent' });
      continue;
    }
    out.push(adviceFor(state, f, port, c!));
  }
  return out;
}

function adviceFor(state: GameState, f: Faction, port: Portfolio, c: Character): Advice {
  const nm = `${c.name}`;
  const skill = c.stats[PORTFOLIO_STAT[port]];
  const conf = clamp(0.3 + skill * 0.03 + (c.pers.prudence - 0.5) * -0.2, 0.15, 0.95);
  const agentFor = c.secret === 'foreignAgent' ? c.secretTarget : -1;
  const pop = state.provinces.filter((p) => p.owner === f.id).reduce((a, p) => a + popTotal(p), 0);
  const L = Object.keys(f.ledger.income).length ? f.ledger : f.ledgerPrev;
  const income = Object.entries(L.income).filter(([k]) => k.endsWith('Tax')).reduce((a, [, v]) => a + v, 0);
  const expense = Object.values(L.expense).reduce((a, v) => a + v, 0);
  const A = (label: string, action: Action) => ({ label, action });
  switch (port) {
    case 'finance': {
      const bal = est(state, c, 'bal', Math.abs(income - expense)) * Math.sign(income - expense || 1);
      const debt = debtOf(f);
      if (c.secret === 'embezzler')
        return { portfolio: port, minister: c.id, title: 'الخزينة بخير', text: `يا صاحب العرش، الحسابات منتظمة والفائض يتنامى. أقترح رفع رواتب الكتّاب ليزداد إخلاصهم وتقل أخطاؤهم، ولا حاجة لتحقيقات تربك الديوان.`, actions: [A('رفع رواتب الكتّاب', { t: 'setSpending', kind: 'officialPay', level: Math.min(1.5, f.spending.officialPay + 0.25) })], confidence: 0.9, stance: 'routine' };
      if (bal < 0 || f.treasury < expense * 2) {
        const hawk = c.beliefs.hawk > 0.3;
        return {
          portfolio: port, minister: c.id, title: 'عجز في الميزانية',
          text: `أقدّر أن العجز الشهري نحو ${gold(Math.abs(bal))}، والخزينة لا تحتمل طويلًا. ${hawk ? 'أرى رفع الخراج قليلًا؛ الجيش ليس موضع التوفير.' : 'أرى تقليص الجيش المرابط في الحاميات، فهو أثقل بنود النفقة.'}${debt > 0 ? ` الدين القائم ${gold(debt)}${creditworthiness(state, f) < 0.3 ? '، والصيارفة لم يعودوا يثقون بنا' : ''}.` : ''}`,
          actions: hawk
            ? [A('رفع الخراج نقطة', { t: 'setTax', kind: 'land', rate: f.taxes.land + 0.01 }), A(`اقتراض ${gold(Math.abs(bal) * 6)}`, { t: 'loan', lender: 'merchants', amount: Math.round(Math.abs(bal) * 6), months: 24 })]
            : [A('خفض نفقات البلاط', { t: 'setSpending', kind: 'court', level: Math.max(0.5, f.spending.court - 0.25) })],
          confidence: conf, stance: 'urgent',
        };
      }
      const costly = [...f.loans].sort((a, b) => b.rate - a.rate)[0];
      if (costly && f.treasury > costly.principal * 1.5)
        return { portfolio: port, minister: c.id, title: 'سداد الدين الأغلى', text: `لدينا فائض. دين ${costly.lender.name} بفائدة ${pct(costly.rate)} يأكل من دخلنا كل شهر؛ سداده الآن أربح من أي استثمار.`, actions: [A(`سداد ${gold(costly.principal)}`, { t: 'repay', loanId: costly.id, amount: costly.principal })], confidence: conf, stance: 'opportunity' };
      return { portfolio: port, minister: c.id, title: 'الميزانية متوازنة', text: `الدخل يغطي النفقات بفائض نحو ${gold(Math.max(0, bal))} شهريًا. ${c.beliefs.reform > 0.3 ? 'هذا وقت الاستثمار في الأسواق والطرق.' : 'أنصح بالادخار؛ السنوات العجاف لا تُعلن قدومها.'}`, actions: [], confidence: conf, stance: 'routine' };
    }
    case 'military': {
      let worst = -1;
      let worstP = 0;
      for (const n of neighborsOfFaction(state, f.id)) {
        const hostile = isAtWar(state, f.id, n) || f.relations[n].opinion < -15 || state.factions[n].relations[f.id].claimProvinces.length > 0;
        if (!hostile) continue;
        const p = est(state, c, 'mil' + n, factionArmy(state, n));
        if (p > worstP) {
          worstP = p;
          worst = n;
        }
      }
      const mine = factionArmy(state, f.id);
      if (agentFor >= 0 && worst === agentFor)
        return { portfolio: port, minister: c.id, title: 'لا خطر وشيكًا', text: `جيوش ${state.factions[agentFor].short} أضعف مما يُشاع، ونواياهم سلمية. تكاليف التعبئة ترهق الخزينة بلا داعٍ؛ أقترح تسريح بعض الحاميات.`, actions: armiesOf(state, f.id).slice(0, 1).map((a) => A('تسريح ألف من المشاة', { t: 'disband', armyId: a.id, unit: 'infantry', count: Math.min(1000, a.units.infantry) })), confidence: 0.85, stance: 'routine' };
      if (worst >= 0 && worstP > mine * 1.1) {
        return {
          portfolio: port, minister: c.id, title: `${state.factions[worst].short} تتفوق علينا`,
          text: `تقديري أن جيوش ${state.factions[worst].short} تبلغ نحو ${num(Math.round(worstP / 100) * 100)} رجل، وجيشنا ${num(mine)}. ${c.beliefs.hawk > 0.2 ? 'علينا التجنيد الآن قبل أن يفوت الأوان.' : 'لنحصّن الحدود ونطلب الأحلاف بدل سباق لا نقدر عليه.'}`,
          actions: c.beliefs.hawk > 0.2 ? [A('تجنيد ألفين من المشاة في العاصمة', { t: 'recruit', province: f.capital, unit: 'infantry', count: 2000 })] : armiesOf(state, f.id).slice(0, 1).map((a) => A('تدريب مكثف للجيش', { t: 'drill', armyId: a.id })),
          confidence: conf, stance: 'urgent',
        };
      }
      // hawks look for opportunities
      if (c.beliefs.hawk > 0.4 && !warsOf(state, f.id).length) {
        const weak = neighborsOfFaction(state, f.id).find((n) => f.relations[n].claimProvinces.some((p) => state.provinces[p].owner === n) && est(state, c, 'mil' + n, factionArmy(state, n)) < mine * 0.7);
        if (weak !== undefined)
          return { portfolio: port, minister: c.id, title: 'فرصة لاسترداد الحق', text: `${state.factions[weak].short} أضعف منا اليوم، ولنا عندهم أرض مغتصبة. التاريخ لا يمنح الفرص مرتين.`, actions: [A(`إعلان الحرب على ${state.factions[weak].short}`, { t: 'declareWar', target: weak, goal: 'conquest' })], confidence: conf * 0.9, stance: 'opportunity' };
      }
      const arrears = armiesOf(state, f.id).some((a) => a.arrears > 0.5);
      if (arrears) return { portfolio: port, minister: c.id, title: 'الجند بلا رواتب', text: 'رواتب الجند متأخرة. الجندي الجائع لا يقاتل، والجندي الغاضب قد يقاتل في الاتجاه الخطأ.', actions: [A('دفع المتأخرات', { t: 'payArrears', amount: f.arrears.army })], confidence: conf, stance: 'urgent' };
      return { portfolio: port, minister: c.id, title: 'الجيش في حاله', text: `جيشنا ${num(mine)} رجل. ${c.beliefs.hawk > 0 ? 'لا بأس بتدريب إضافي.' : 'لا حاجة لنفقات جديدة الآن.'}`, actions: [], confidence: conf, stance: 'routine' };
    }
    case 'foreign': {
      if (agentFor >= 0) {
        const p = state.factions[agentFor];
        return { portfolio: port, minister: c.id, title: `التقارب مع ${p.short}`, text: `${p.name} قوة لا يُستهان بها، ومصلحتنا في مهادنتها. أقترح هدية تليق بها، وأن نتجنب أي حلف يُفهم أنه موجّه ضدها.`, actions: [A(`هدية إلى ${p.short}`, { t: 'gift', to: p.id, amount: Math.round(Math.max(200, f.treasury * 0.1)) })], confidence: 0.8, stance: 'opportunity' };
      }
      const nbs = neighborsOfFaction(state, f.id);
      const threat = nbs.map((n) => ({ n, p: est(state, c, 'fp' + n, militaryPower(state, n)) })).filter((x) => f.relations[x.n].opinion < -10).sort((a, b) => b.p - a.p)[0];
      if (threat) {
        const friend = state.factions.filter((o) => o.alive && o.id !== f.id && o.id !== threat.n && f.relations[o.id].opinion > 5 && o.relations[threat.n]?.opinion < 0 && !hasTreaty(state, f.id, o.id, 'defensive') && !hasTreaty(state, f.id, o.id, 'alliance'))[0];
        if (friend)
          return { portfolio: port, minister: c.id, title: `حلف ضد ${state.factions[threat.n].short}`, text: `${friend.name} يخشى ${state.factions[threat.n].short} كما نخشاها. حلف دفاعي معهم يجعل أي عدوان علينا مغامرة.`, actions: [A(`عرض حلف دفاعي على ${friend.short}`, { t: 'propose', to: friend.id, ptype: 'defensive' })], confidence: conf, stance: 'opportunity' };
        return { portfolio: port, minister: c.id, title: 'سفارة لتهدئة الخصم', text: `لا حليف طبيعي لنا ضد ${state.factions[threat.n].short}. سفير مقيم في بلاطهم قد يخفف العداء ويأتينا بأخبارهم.`, actions: [A(`إرسال سفير إلى ${state.factions[threat.n].short}`, { t: 'envoy', target: threat.n })], confidence: conf, stance: 'caution' };
      }
      const tradeP = nbs.find((n) => f.relations[n].opinion > 5 && !hasTreaty(state, f.id, n, 'trade'));
      if (tradeP !== undefined) return { portfolio: port, minister: c.id, title: 'اتفاق تجاري', text: `${state.factions[tradeP].name} جار ودود. اتفاق تجاري يفتح الأسواق ويرفع المكوس.`, actions: [A(`عرض اتفاق تجاري على ${state.factions[tradeP].short}`, { t: 'propose', to: tradeP, ptype: 'trade' })], confidence: conf, stance: 'opportunity' };
      return { portfolio: port, minister: c.id, title: 'الحدود هادئة', text: 'علاقاتنا مستقرة. أقترح الحفاظ على السفارات القائمة.', actions: [], confidence: conf, stance: 'routine' };
    }
    case 'intelligence': {
      const plots = state.plots.filter((p) => p.faction === f.id && p.discovered.includes(f.id));
      if (plots.length) {
        const pl = plots[0];
        const leader = charById(state, pl.leader);
        if (c.secret === 'foreignAgent' && pl.backer === c.secretTarget) return { portfolio: port, minister: c.id, title: 'لا شيء يستحق القلق', text: 'الشائعات عن المؤامرات مبالغ فيها؛ البلاط مخلص.', actions: [], confidence: 0.85, stance: 'routine' };
        return { portfolio: port, minister: c.id, title: 'مؤامرة مكشوفة', text: `${leader?.name ?? 'أحدهم'} يقود مؤامرة بلغت مرحلة متقدمة. أنصح بالقبض عليه قبل أن يتحرك.`, actions: leader ? [A(`سجن ${leader.name}`, { t: 'imprison', char: leader.id })] : [], confidence: conf, stance: 'urgent' };
      }
      // suspicion — accurate or not, depending on skill and honesty
      const candidates = state.characters.filter((x) => x.alive && x.faction === f.id && x.id !== c.id && x.id !== f.ruler && (x.office || x.role === 'noble' || x.role === 'family'));
      if (candidates.length) {
        const real = candidates.find((x) => x.secret !== 'none' && !x.exposedTo.includes(f.id));
        const accurate = hashNoise(state.seed, 'susp', c.id, Math.floor(state.day / 90)) < 0.3 + skill * 0.03 && c.secret !== 'foreignAgent';
        const target = accurate && real ? real : candidates[Math.floor(hashNoise(state.seed, 'susp2', c.id, Math.floor(state.day / 90)) * candidates.length)];
        if (hashNoise(state.seed, 'suspOn', c.id, Math.floor(state.day / 60)) < 0.55)
          return { portfolio: port, minister: c.id, title: 'اسم يستحق المراقبة', text: `لا أملك دليلًا، لكن تحركات ${target.name} ${target.gender === 'm' ? 'بن' : 'بنت'} ${target.father} تقلقني. تحقيق هادئ قد يكشف شيئًا — أو لا شيء.`, actions: [A(`التحقيق مع ${target.name}`, { t: 'investigate', char: target.id })], confidence: conf * 0.7, stance: 'caution' };
      }
      const rival = neighborsOfFaction(state, f.id).sort((a, b) => f.intel[a] - f.intel[b])[0];
      if (rival !== undefined && f.intel[rival] < 0.4) return { portfolio: port, minister: c.id, title: 'نحن عميان', text: `أخبارنا عن ${state.factions[rival].short} شحيحة وقديمة. شبكة عيون هناك ستكلف قليلًا وتنفع كثيرًا.`, actions: [A(`بناء شبكة عيون في ${state.factions[rival].short}`, { t: 'spy', target: rival, kind: 'network', agents: 2 })], confidence: conf, stance: 'opportunity' };
      return { portfolio: port, minister: c.id, title: 'العيون مفتوحة', text: 'لا جديد يستحق الإزعاج.', actions: [], confidence: conf, stance: 'routine' };
    }
    case 'justice': {
      const corr = est(state, c, 'corr', f.corruption);
      if (corr > 0.18)
        return { portfolio: port, minister: c.id, title: 'الفساد ينخر الديوان', text: `أقدّر أن ${pct(corr)} من الجباية تضيع قبل وصولها إلى الخزينة. ${c.beliefs.reform > 0 ? 'رفع رواتب الكتّاب يقلل حاجتهم إلى الرشوة.' : 'المحاسبة الصارمة أنجع من الرواتب.'}`, actions: c.beliefs.reform > 0 ? [A('رفع رواتب الكتّاب', { t: 'setSpending', kind: 'officialPay', level: Math.min(1.5, f.spending.officialPay + 0.2) })] : [], confidence: conf, stance: 'caution' };
      return { portfolio: port, minister: c.id, title: 'القضاء مستقر', text: `الشكاوى في حدودها المعتادة، والشرعية ${f.legitimacy > 60 ? 'راسخة' : 'تحتاج إلى عناية'}.`, actions: [], confidence: conf, stance: 'routine' };
    }
    case 'agriculture': {
      const own = state.provinces.filter((p) => p.owner === f.id);
      const dry = own.filter((p) => est(state, c, 'rain' + p.climate, Math.max(0, -state.climate[p.climate].rain)) > 0.7);
      let stock = f.granary;
      for (const p of own) stock += p.food;
      const months = stock / Math.max(1, pop);
      const fp = foodPrice(state, f) / (BASE_GRAIN_PRICE * f.priceLevel);
      if (dry.length || months < 2.5)
        return { portfolio: port, minister: c.id, title: dry.length ? 'موسم جاف يلوح' : 'المخزون قليل', text: `المخزون يكفي نحو ${num(est(state, c, 'stock', months) * 30)} يومًا${dry.length ? `، والجفاف يهدد ${num(dry.length)} أقاليم` : ''}. سعر الحبوب ${fp > 1.3 ? 'مرتفع' : 'معتدل'}. أنصح بملء الأهراء الآن.`, actions: [A(`شراء حبوب بقيمة ${gold(Math.min(f.treasury * 0.15, 2000))}`, { t: 'buyGrain', amount: Math.round(Math.min(f.treasury * 0.15, 2000)) }), A('استيراد الحبوب', { t: 'importFood', amount: Math.round(Math.min(f.treasury * 0.15, 2000)) })], confidence: conf, stance: 'caution' };
      const best = own.filter((p) => p.buildings.irrigation < 3 && (p.river || p.terrain === 'plains' || p.terrain === 'valley')).sort((a, b) => popTotal(b) - popTotal(a))[0];
      return { portfolio: port, minister: c.id, title: 'الحقول بخير', text: `المخزون يكفي نحو ${num(months * 30)} يومًا.${best ? ` قنوات ري في ${best.settlement.name} ستضاعف حصادها في السنوات العجاف.` : ''}`, actions: best ? [A(`بناء قنوات الري في ${best.settlement.name}`, { t: 'build', province: best.id, building: 'irrigation' })] : [], confidence: conf, stance: 'routine' };
    }
    case 'infrastructure': {
      const own = state.provinces.filter((p) => p.owner === f.id && p.controller === f.id && !p.construction);
      const greedy = c.pers.greed > 0.65;
      let pick: { p: number; b: Building } | null = null;
      const cap = own.find((p) => p.id === f.capital);
      const order: Building[] = greedy ? ['walls', 'market', 'aqueduct'] : c.beliefs.reform > 0 ? ['road', 'market', 'madrasa', 'aqueduct'] : ['walls', 'granary', 'road'];
      for (const b of order) {
        const tgt = (b === 'walls' ? own.filter((p) => p.neighbors.some((n) => state.provinces[n].owner !== f.id && state.provinces[n].owner >= 0)) : [cap ?? own[0]]).find((p) => p && p.buildings[b] < BUILDING_INFO[b].max && (!BUILDING_INFO[b].needs || BUILDING_INFO[b].needs!(p)));
        if (tgt) {
          pick = { p: tgt.id, b };
          break;
        }
      }
      if (!pick) return { portfolio: port, minister: c.id, title: 'لا مشاريع ملحّة', text: 'المنشآت قائمة وتحتاج صيانة لا توسعة.', actions: [], confidence: conf, stance: 'routine' };
      const p = state.provinces[pick.p];
      return { portfolio: port, minister: c.id, title: `${BUILDING_INFO[pick.b].ar} في ${p.settlement.name}`, text: `أقترح ${BUILDING_INFO[pick.b].ar} في ${p.settlement.name}: ${BUILDING_INFO[pick.b].desc}.${greedy ? ' وأعرف مقاولين أكفاء لهذا العمل.' : ''}`, actions: [A('الشروع في البناء', { t: 'build', province: p.id, building: pick.b })], confidence: conf, stance: 'opportunity' };
    }
    case 'welfare': {
      const sick = state.provinces.filter((p) => p.owner === f.id && p.disease > 0.01);
      if (sick.length) return { portfolio: port, minister: c.id, title: 'العدوى تنتشر', text: `الحمّى في ${num(sick.length)} أقاليم. البيمارستان والمياه النظيفة خط الدفاع الأول.`, actions: [A(`بيمارستان في ${sick[0].settlement.name}`, { t: 'build', province: sick[0].id, building: 'hospital' })], confidence: conf, stance: 'urgent' };
      if (f.poverty > 0.35) return { portfolio: port, minister: c.id, title: 'الفقر يتسع', text: `قرابة ${pct(est(state, c, 'pov', f.poverty))} من الناس تحت خط الكفاف. زيادة الصدقات والرعاية تكسب القلوب وتحفظ الأمن.`, actions: [A('زيادة الرعاية', { t: 'setSpending', kind: 'welfare', level: Math.min(2, f.spending.welfare + 0.3) })], confidence: conf, stance: 'caution' };
      return { portfolio: port, minister: c.id, title: 'الأحوال مستورة', text: `الفقر ${pct(f.poverty)}، والبطالة ${pct(f.unemployment)}. لا ما يستدعي التدخل الآن.`, actions: [], confidence: conf, stance: 'routine' };
    }
  }
}

export { armySize };
