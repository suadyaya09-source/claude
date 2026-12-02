// Every order a ruler (human or AI) can give. Each action is validated against
// the realm's real financial, political, logistical and military capacity.
// Infeasible orders are refused with an explanation; partially feasible ones
// are carried out as far as possible and the limitation is reported.

import { BUILDING_INFO, DAYS_PER_YEAR, GOVERNMENTS, PORTFOLIO_AR, SHIP_COST, SHIP_CAPACITY, UNITS, POLICY_AR } from './constants';
import { credit, pay, spend, transferGold } from './ledger';
import type { Rng } from './rng';
import type { Action, Army, Faction, GameState, Proposal, Seat, Treaty } from './types';
import { BUILDINGS, PORTFOLIOS, UNIT_TYPES } from './types';
import {
  addEvent, addMemory, addModifier, armySize, charById, clamp, emptyUnits, findPath, gold, hasTreaty, isAtWar, nextId, num,
  otherSeat, popTotal, seatOfFaction, ageOf, pct,
} from './util';
import { foodPrice, loanOffer, ministerFactor } from './economy';
import { hasAccess } from './military';
import { declareWar, endTreaty, executeProposal } from './diplomacy';
import { candidatesFor, killCharacter } from './characters';
import { resolveDecision } from './crises';
import { bilateralAction } from './bilateral';
import { addBio, approveCustom, foundCustom, manageCustom } from './custom';
import { applyActivityAction } from './activities';
import { applyMysteryAction } from './mystery';
import { applyDelegate } from './delegation';
import { applyAmbitionAction } from './ambitions';
import { applySetStanding } from './standing';

export interface ActionResult {
  ok: boolean;
  msg: string;
  partial?: boolean;
}

const ok = (msg: string, partial = false): ActionResult => ({ ok: true, msg, partial });
const no = (msg: string): ActionResult => ({ ok: false, msg });

function ownArmy(state: GameState, fid: number, armyId: number, allowJoint = true): Army | undefined {
  const a = state.armies.find((x) => x.id === armyId);
  if (!a) return undefined;
  if (a.faction === fid) return a;
  if (allowJoint && a.joint && hasTreaty(state, fid, a.faction, 'jointCommand')) return a;
  return undefined;
}

export function maxTax(f: Faction, kind: 'land' | 'trade' | 'poll' | 'nobles'): number {
  const g = GOVERNMENTS[f.government];
  return kind === 'land' ? g.maxTax : kind === 'trade' ? g.maxTax : kind === 'poll' ? 0.06 : 0.15;
}

export function recruitCost(state: GameState, f: Faction, provId: number, unit: keyof typeof UNITS, count: number) {
  const p = state.provinces[provId];
  const disc = 1 - 0.1 * (p?.buildings.barracks ?? 0);
  return UNITS[unit].raise * count * f.priceLevel * disc;
}

export function buildCost(state: GameState, f: Faction, b: keyof typeof BUILDING_INFO) {
  return Math.round(BUILDING_INFO[b].cost * f.priceLevel / clamp(ministerFactor(state, f, 'infrastructure', 'ste', 0.015), 0.7, 1.3));
}

export function applyAction(state: GameState, rng: Rng, fid: number, a: Action, dry = false): ActionResult {
  const f = state.factions[fid];
  if (!f || !f.alive) return no('لم تعد هذه المملكة قائمة');
  const seat = seatOfFaction(state, fid);
  const exiled = f.status === 'exile';
  const exileAllowed = new Set(['shareIntel', 'summit', 'setPace', 'transfer', 'aid', 'propose', 'respond', 'restore', 'gift', 'recruit', 'move', 'stance', 'seekRefuge', 'decide', 'spy', 'reward', 'envoy', 'denounce', 'fundProject', 'abdicate', 'setCommander', 'mobilize']);
  if (exiled && !exileAllowed.has(a.t)) return no('البلاط في المنفى لا يملك أدوات الحكم داخل المملكة');
  switch (a.t) {
    // ------------------------------------------------ royal creations (any institution, law or project the ruler designs)
    case 'customFound':
      if (exiled) return no('البلاط في المنفى لا يبني داخل المملكة');
      return foundCustom(state, rng, fid, a.spec, dry);
    case 'customManage':
      return manageCustom(state, rng, fid, a, dry);
    case 'customApprove':
      return approveCustom(state, fid, a.id, a.accept, dry);
    // ------------------------------------------------ 3.0: adventures, mysteries, ambitions, generals, routine
    case 'activityPropose':
    case 'activityRespond':
    case 'activityChoice':
      return applyActivityAction(state, rng, fid, a, dry);
    case 'mysteryInvestigate':
    case 'mysteryAccuse':
    case 'mysteryClose':
      return applyMysteryAction(state, rng, fid, a, dry);
    case 'ambitionSet':
    case 'ambitionDrop':
      return applyAmbitionAction(state, rng, fid, a, dry);
    case 'delegate':
      return applyDelegate(state, fid, a, dry);
    case 'setStanding':
      return applySetStanding(state, fid, a, dry);
    case 'mentor': {
      // the ruler takes a promising person under the royal wing: real time, real expectations
      const c = charById(state, a.char);
      if (!c || !c.alive || c.faction !== fid || c.imprisonedBy >= 0) return no('هذا الشخص غير متاح');
      if (c.id === f.ruler) return no('لا يرعى العاهل نفسه');
      const age = ageOf(c, state.day);
      if (age > 40) return no(`${c.name} في الـ${num(age)}: الرعاية تنفع الشباب أكثر من أهل الخبرة`);
      const last = f.lastAction['mentor'] ?? -1e9;
      if (state.day - last < 25) return no('يرعى العاهل واحدًا في الشهر');
      if (state.day - (f.lastAction[`mentor_${c.id}`] ?? -1e9) < 180) return no(`${c.name} في رعاية العرش منذ وقت قريب`);
      if (dry) return ok(`رعاية ${c.name} وتعليمه بنفسك هذا الشهر`);
      f.lastAction['mentor'] = state.day;
      f.lastAction[`mentor_${c.id}`] = state.day;
      const ruler = charById(state, f.ruler);
      const keys = ['int', 'mar', 'dip', 'ste', 'itg'] as const;
      const teach = ruler ? keys.reduce((b, k) => (ruler.stats[k] > ruler.stats[b] ? k : b), keys[0]) : keys.reduce((b, k) => (c.stats[k] > c.stats[b] ? k : b), keys[0]);
      const gain = (ruler ? ruler.stats[teach] : 10) > c.stats[teach] && rng.chance(0.55 + c.pers.prudence * 0.25) ? 1 : 0;
      c.stats[teach] = Math.min(20, c.stats[teach] + gain);
      const warm = c.pers.ambition > 0.7 && c.pers.loyalty < 0.4 ? 2 : 6;
      addMemory(c, state.day, 'mentored', warm * 2, 0.15);
      c.loyalty = clamp(c.loyalty + warm, 0, 100);
      c.opinionOfRuler = clamp(c.opinionOfRuler + warm * 1.5, -100, 100);
      const AR: Record<string, string> = { int: 'العلم', mar: 'فنون الحرب', dip: 'الدبلوماسية', ste: 'التدبير', itg: 'الدهاء' };
      addBio(state, c.id, `رعاه العاهل بنفسه وعلّمه ${AR[teach]}${gain ? '، فظهر أثر ذلك عليه' : ''}.`);
      return ok(`أمضى العاهل وقتًا مع ${c.name} يعلّمه ${AR[teach]}${gain ? '؛ وتحسّن فيه' : ''}.`);
    }
    // ------------------------------------------------ economy
    case 'setTax': {
      if (!['land', 'trade', 'poll', 'nobles'].includes(a.kind) || !Number.isFinite(a.rate)) return no('نوع ضريبة غير معروف');
      const mx = maxTax(f, a.kind);
      const rate = clamp(a.rate, 0, mx);
      if (dry) return ok(rate < a.rate ? `الحد الأقصى في نظام الحكم الحالي ${pct(mx)}` : 'تُعدَّل الضريبة');
      f.taxes[a.kind] = rate;
      return ok(rate < a.rate ? `لا يسمح نظام الحكم بأكثر من ${pct(mx)}؛ ضُبطت الضريبة عليه.` : `ضُبطت الضريبة على ${pct(rate)}.`, rate < a.rate);
    }
    case 'setSpending': {
      if (!(a.kind in f.spending) || !Number.isFinite(a.level)) return no('بند إنفاق غير معروف');
      const lvl = clamp(a.level, a.kind === 'militaryPay' || a.kind === 'officialPay' ? 0.5 : 0, 2);
      if (dry) return ok('يُعدَّل الإنفاق');
      f.spending[a.kind] = lvl;
      return ok(`ضُبط الإنفاق على ${pct(lvl)} من المعتاد.`);
    }
    case 'setPolicy': {
      if (!(a.key in f.policies)) return no('سياسة غير معروفة');
      if (a.key === 'conscription' && !['volunteer', 'levy', 'heavy'].includes(a.value)) return no('قيمة غير صالحة');
      if (a.key !== 'conscription' && typeof a.value !== 'boolean') return no('قيمة غير صالحة');
      if (dry) return ok('تُعدَّل السياسة');
      (f.policies as any)[a.key] = a.value;
      return ok(`${POLICY_AR[a.key]?.ar ?? a.key}: ${a.value === true ? 'مُفعّلة' : a.value === false ? 'مُلغاة' : a.value}.`);
    }
    case 'loan': {
      const amount = Math.round(a.amount);
      const months = clamp(Math.round(a.months), 6, 60);
      if (!(amount > 0)) return no('مبلغ غير صالح');
      if (a.lender !== 'merchants') return no('الاقتراض من الممالك يتم بمقترح دبلوماسي');
      const offer = loanOffer(state, f, 'merchants', amount, months);
      if (!offer.ok) {
        // offer what they can
        const can = Math.floor(f.merchantCapital * 0.8);
        if (offer.reason?.includes('السيولة') && can >= 200) {
          if (dry) return ok(`بيوت المال لا تملك إلا نحو ${gold(can)}`, true);
          return applyAction(state, rng, fid, { ...a, amount: can }, false).ok ? ok(`لم يتوفر المبلغ كاملًا؛ اقترضنا ${gold(can)} فقط.`, true) : no(offer.reason!);
        }
        return no(offer.reason ?? 'رُفض القرض');
      }
      if (dry) return ok(`فائدة متوقعة ${pct(offer.rate)} سنويًا`);
      f.merchantCapital -= amount;
      credit(f, 'loan', amount);
      const fam = state.families.find((x) => x.faction === fid && x.kind === 'merchant');
      f.loans.push({ id: nextId(state), lender: { kind: 'merchants', id: fam?.id ?? -1, name: fam?.name ?? 'تجار المدينة' }, principal: amount, rate: offer.rate, startDay: state.day, dueDay: state.day + months * 30, missed: 0 });
      return ok(`اقترض الديوان ${gold(amount)} بفائدة ${pct(offer.rate)} سنويًا لمدة ${num(months)} شهرًا.`);
    }
    case 'repay': {
      const loan = f.loans.find((l) => l.id === a.loanId);
      if (!loan) return no('لا يوجد هذا الدين');
      const amount = Math.min(a.amount, loan.principal, f.treasury);
      if (!(amount > 0)) return no('لا مال في الخزينة للسداد');
      if (dry) return ok(`يُسدَّد ${gold(amount)}`);
      pay(f, 'principal', amount);
      loan.principal -= amount;
      if (loan.lender.kind === 'faction') credit(state.factions[loan.lender.id], 'loanReturn', amount);
      else f.merchantCapital += amount;
      if (loan.principal < 1) f.loans = f.loans.filter((l) => l !== loan);
      return ok(`سُدّد ${gold(amount)} من دين ${loan.lender.name}.`, amount < a.amount);
    }
    case 'debase': {
      const cap = Math.max(200, f.gdp * 2);
      const amount = Math.min(Math.round(a.amount), cap);
      if (!(amount > 0)) return no('مبلغ غير صالح');
      if (f.coinPurity < 0.55) return no('الدينار مغشوش إلى حد لا يحتمل مزيدًا؛ التجار يرفضونه');
      if (dry) return ok('يُسك الدينار بعيار أقل');
      f.coinPurity = clamp(f.coinPurity - amount / Math.max(1000, f.gdp * 25), 0.5, 1);
      credit(f, 'seigniorage', amount);
      f.merchantConfidence = clamp(f.merchantConfidence - amount / Math.max(100, f.gdp) * 4, 0, 100);
      return ok(`سُكّت دنانير بعيار أقل؛ أضافت ${gold(amount)} إلى الخزينة. عيار الدينار الآن ${pct(f.coinPurity)}.`, amount < a.amount);
    }
    case 'importFood': {
      const reachable = state.provinces.some((p) => p.owner === fid && ((p.coastal && p.buildings.port > 0) || state.tradeRoutes.some((r) => !r.disrupted && r.path.includes(p.id))));
      if (!reachable) return no('لا يصلنا طريق تجاري مفتوح ولا ميناء لاستيراد الحبوب');
      const amount = Math.min(Math.round(a.amount), f.treasury);
      if (!(amount > 0)) return no('لا مال في الخزينة');
      const price = foodPrice(state, f) * 1.25;
      if (dry) return ok(`نحو ${num(amount / price)} حصة`);
      pay(f, 'foodImport', amount);
      const rations = amount / price;
      f.granary += rations;
      f.policies.granaryRelief = true;
      return ok(`استُورد نحو ${num(rations)} حصة من الحبوب بسعر ${gold(price * 100)} للمئة حصة.`, amount < a.amount);
    }
    case 'buyGrain': {
      const amount = Math.min(Math.round(a.amount), f.treasury);
      if (!(amount > 0)) return no('لا مال في الخزينة');
      const price = foodPrice(state, f);
      const want = amount / price;
      const sellers = state.provinces.filter((p) => p.owner === fid && p.controller === fid && p.food > popTotal(p) * 2);
      const avail = sellers.reduce((x, p) => x + (p.food - popTotal(p) * 2) * 0.5, 0);
      const got = Math.min(want, avail);
      if (got <= 0) return no('لا فائض في الأسواق المحلية لشرائه');
      if (dry) return ok(`نحو ${num(got)} حصة`);
      for (const p of sellers) p.food -= ((p.food - popTotal(p) * 2) * 0.5 * got) / avail;
      pay(f, 'grainPurchase', got * price);
      f.granary += got;
      return ok(`اشترى الديوان ${num(got)} حصة من الأسواق المحلية للأهراء.`, got < want);
    }
    case 'releaseGrain': {
      const amount = Math.min(a.amount, f.granary);
      if (!(amount > 0)) return no('الأهراء فارغة');
      const targets = a.province !== undefined ? state.provinces.filter((p) => p.id === a.province && p.owner === fid) : state.provinces.filter((p) => p.owner === fid && p.controller === fid);
      if (!targets.length) return no('لا إقليم صالح');
      if (dry) return ok('يُوزَّع المخزون');
      const tp = targets.reduce((x, p) => x + popTotal(p), 0) || 1;
      for (const p of targets) p.food += (amount * popTotal(p)) / tp;
      f.granary -= amount;
      return ok(`وُزّعت ${num(amount)} حصة من الأهراء.`, amount < a.amount);
    }
    case 'build': {
      const p = state.provinces[a.province];
      if (!p || p.owner !== fid) return no('الإقليم ليس من أرضنا');
      if (p.controller !== fid) return no('الإقليم تحت الاحتلال');
      if (!BUILDINGS.includes(a.building)) return no('منشأة غير معروفة');
      const info = BUILDING_INFO[a.building];
      if (info.needs && !info.needs(p)) return no(`لا يمكن بناء ${info.ar} في هذا الإقليم`);
      if (p.buildings[a.building] >= info.max) return no(`${info.ar} في أعلى مستوياتها`);
      if (p.construction) return no('في الإقليم ورشة بناء قائمة');
      const c = buildCost(state, f, a.building) * (1 + p.buildings[a.building] * 0.5);
      if (f.treasury < c) return no(`الكلفة ${gold(c)} والخزينة ${gold(f.treasury)}`);
      if (dry) return ok(`الكلفة ${gold(c)}`);
      spend(f, 'construction', c);
      p.construction = { building: a.building, daysLeft: info.days, cost: c, by: fid };
      return ok(`بدأ بناء ${info.ar} في ${p.settlement.name} بكلفة ${gold(c)}؛ يكتمل بعد نحو ${num(info.days / 30)} أشهر.`);
    }
    // ------------------------------------------------ military
    case 'recruit': {
      const p = state.provinces[a.province];
      if (!UNIT_TYPES.includes(a.unit)) return no('صنف غير معروف');
      let count = Math.round(a.count);
      if (!(count > 0)) return no('عدد غير صالح');
      let host = false;
      if (exiled) {
        if (!p || p.owner !== f.exileHost) return no('في المنفى لا يمكن التجنيد إلا في أرض المضيف');
        host = true;
      } else {
        if (!p || p.owner !== fid || p.controller !== fid) return no('لا يمكن التجنيد إلا في إقليم نملكه ونسيطر عليه');
        if (p.siege) return no('الإقليم محاصر');
      }
      const notes: string[] = [];
      if (!host && count > f.manpower) {
        count = Math.floor(f.manpower);
        notes.push(`الاحتياط البشري المتاح ${num(f.manpower)} رجل فقط`);
      }
      if (host) {
        const cap = Math.floor((f.restorationSupport / 100) * 6000);
        if (count > cap) {
          count = cap;
          notes.push(`الموالون في المنفى لا يتجاوزون ${num(cap)}`);
        }
      }
      const farmersAvail = Math.floor(p.pop.farmers * 0.15);
      if (count > farmersAvail) {
        count = farmersAvail;
        notes.push('لا يتحمّل الإقليم سحب مزيد من الفلاحين');
      }
      const unitCost = recruitCost(state, f, a.province, a.unit, 1);
      if (count * unitCost > f.treasury) {
        count = Math.floor(f.treasury / unitCost);
        notes.push(`الخزينة لا تكفي إلا لـ${num(count)}`);
      }
      if (count < 10) return no(notes.join('؛ ') || 'لا يمكن التجنيد');
      if (dry) return ok(`${num(count)} من ${UNITS[a.unit].ar} بكلفة ${gold(count * unitCost)}${notes.length ? ' — ' + notes.join('؛ ') : ''}`, notes.length > 0);
      spend(f, 'recruitment', count * unitCost);
      if (!host) f.manpower -= count;
      else f.restorationSupport = clamp(f.restorationSupport - count / 300, 0, 100);
      p.pop.farmers -= count;
      let army = a.armyId !== undefined ? state.armies.find((x) => x.id === a.armyId && x.faction === fid && x.location === p.id) : undefined;
      army ??= state.armies.find((x) => x.faction === fid && x.location === p.id && !x.rebel);
      if (!army) {
        army = newArmy(state, fid, p.id, `جيش ${p.settlement.name}`);
        state.armies.push(army);
      }
      const before = armySize(army);
      army.units[a.unit] += count;
      // fresh recruits dilute training and experience
      const tot = before + count;
      army.training = (army.training * before + UNITS[a.unit].minTrain * count) / tot;
      army.experience = (army.experience * before) / tot;
      return ok(`جُنّد ${num(count)} من ${UNITS[a.unit].ar} في ${p.settlement.name}${notes.length ? ' — ' + notes.join('؛ ') : ''}.`, notes.length > 0);
    }
    case 'disband': {
      const army = ownArmy(state, fid, a.armyId, false);
      if (!army) return no('الجيش ليس تحت أمرنا');
      const n = Math.min(Math.round(a.count), army.units[a.unit]);
      if (!(n > 0)) return no('لا رجال من هذا الصنف');
      if (dry) return ok(`يُسرَّح ${num(n)}`);
      army.units[a.unit] -= n;
      const loc = state.provinces[army.location];
      const home = loc.owner === fid ? loc : state.provinces[army.homeProvince];
      home.pop.farmers += n;
      f.manpower += Math.round(n * 0.7);
      addModifier(f, 'demobilized', state.day + 120);
      if (armySize(army) === 0 && army.wounded === 0) state.armies = state.armies.filter((x) => x !== army);
      return ok(`سُرّح ${num(n)} وعادوا إلى قراهم.`);
    }
    case 'move': {
      const army = ownArmy(state, fid, a.armyId);
      if (!army) return no('الجيش ليس تحت أمرنا');
      const target = state.provinces[a.target];
      if (!target || target.terrain === 'sea') return no('وجهة غير صالحة');
      if (army.location === a.target) return no('الجيش هناك بالفعل');
      if (!hasAccess(state, army.faction, target)) return no('لا يحق لجيشنا دخول هذه الأرض: لسنا في حرب معها ولا حلف بيننا');
      let path = findPath(state, army.location, a.target, { avoid: (q) => !hasAccess(state, army.faction, q) });
      let sea = false;
      if (!path) {
        const fl = state.factions[army.faction].fleet;
        const ships = fl.ships;
        if (ships * SHIP_CAPACITY >= armySize(army) && state.provinces[army.location].coastal && target.coastal) {
          path = findPath(state, army.location, a.target, { sea: true, avoid: (q) => q.terrain !== 'sea' && !hasAccess(state, army.faction, q) });
          sea = !!path;
        }
      }
      if (!path) return no('لا طريق سالك إلى هناك (ولا أسطول يكفي لنقل الجيش بحرًا)');
      if (dry) return ok(`طريق من ${num(path.length)} مراحل${sea ? ' عبر البحر' : ''}`);
      army.path = path;
      army.moveDays = 0;
      if (army.stance === 'hold') army.stance = 'defend';
      return ok(`${army.name} يتحرك نحو ${target.settlement.name} (${num(path.length)} مراحل${sea ? '، عبر البحر' : ''}).`);
    }
    case 'stance': {
      const army = ownArmy(state, fid, a.armyId);
      if (!army) return no('الجيش ليس تحت أمرنا');
      if (!['defend', 'siege', 'raid', 'hold', 'assault'].includes(a.stance)) return no('وضع غير معروف');
      if (dry) return ok('');
      army.stance = a.stance;
      return ok(`${army.name}: ${a.stance === 'assault' ? 'الاستعداد لاقتحام الأسوار' : a.stance === 'hold' ? 'الثبات في الموقع' : a.stance === 'siege' ? 'الحصار' : a.stance === 'raid' ? 'الإغارة' : 'الدفاع'}.`);
    }
    case 'mobilize': {
      const army = ownArmy(state, fid, a.armyId, false);
      if (!army) return no('الجيش ليس تحت أمرنا');
      if (dry) return ok('');
      army.mobilized = a.on;
      return ok(a.on ? `عُبّئ ${army.name}: جاهزية أعلى ورواتب كاملة.` : `أُعيد ${army.name} إلى الحاميات: نفقات أقل وجاهزية أدنى.`);
    }
    case 'drill': {
      const army = ownArmy(state, fid, a.armyId, false);
      if (!army) return no('الجيش ليس تحت أمرنا');
      const c = armySize(army) * 0.25 * f.priceLevel;
      if (f.treasury < c) return no(`كلفة التدريب ${gold(c)}`);
      if (dry) return ok(`الكلفة ${gold(c)}`);
      spend(f, 'drill', c);
      addModifier(f, 'drill_' + army.id, state.day + 90);
      return ok(`بدأ تدريب مكثف لـ${army.name} ثلاثة أشهر بكلفة ${gold(c)}.`);
    }
    case 'payArrears': {
      const amount = Math.min(a.amount, f.arrears.army, f.treasury);
      if (!(amount > 0)) return no(f.arrears.army <= 0 ? 'لا متأخرات' : 'لا مال في الخزينة');
      if (dry) return ok('');
      pay(f, 'arrears', amount);
      const k = amount / f.arrears.army;
      f.arrears.army -= amount;
      for (const x of state.armies) if (x.faction === fid) x.arrears = Math.max(0, x.arrears * (1 - k));
      f.groups.soldiers.loyalty = clamp(f.groups.soldiers.loyalty + 8 * k, 0, 100);
      return ok(`دُفع ${gold(amount)} من متأخرات الجند.`);
    }
    case 'splitArmy': {
      const army = ownArmy(state, fid, a.armyId, false);
      if (!army) return no('الجيش ليس تحت أمرنا');
      const share = clamp(a.share, 0.1, 0.9);
      if (armySize(army) < 200) return no('الجيش أصغر من أن يُقسم');
      if (dry) return ok('');
      const b = newArmy(state, fid, army.location, `${army.name} (فرقة)`);
      for (const u of UNIT_TYPES) {
        const n = Math.floor(army.units[u] * share);
        army.units[u] -= n;
        b.units[u] = n;
      }
      Object.assign(b, { training: army.training, experience: army.experience, morale: army.morale, equipment: army.equipment, supply: army.supply, loyalty: army.loyalty, mobilized: army.mobilized, homeProvince: army.homeProvince });
      state.armies.push(b);
      return ok(`انقسم ${army.name} إلى جيشين.`);
    }
    case 'mergeArmies': {
      const A = ownArmy(state, fid, a.a, false);
      const B = ownArmy(state, fid, a.b, false);
      if (!A || !B || A === B) return no('جيشان غير صالحين');
      if (A.location !== B.location) return no('يجب أن يكون الجيشان في الإقليم نفسه');
      if (dry) return ok('');
      const na = armySize(A);
      const nb = armySize(B);
      const w = (x: number, y: number) => (x * na + y * nb) / Math.max(1, na + nb);
      A.training = w(A.training, B.training);
      A.experience = w(A.experience, B.experience);
      A.morale = w(A.morale, B.morale);
      A.equipment = w(A.equipment, B.equipment);
      A.loyalty = w(A.loyalty, B.loyalty);
      for (const u of UNIT_TYPES) A.units[u] += B.units[u];
      A.wounded += B.wounded;
      const cb = charById(state, B.commander);
      if (cb) cb.armyId = undefined;
      state.armies = state.armies.filter((x) => x !== B);
      return ok(`دُمج الجيشان تحت لواء ${A.name}.`);
    }
    case 'setCommander': {
      const army = ownArmy(state, fid, a.armyId, false);
      const c = charById(state, a.char);
      if (!army) return no('الجيش ليس تحت أمرنا');
      if (!c || !c.alive || c.faction !== fid || c.imprisonedBy >= 0) return no('هذا الشخص غير متاح');
      if (ageOf(c, state.day) < 16) return no('أصغر من أن يقود جيشًا');
      if (c.office) return no('يشغل منصبًا في المجلس');
      if (dry) return ok('');
      const old = charById(state, army.commander);
      if (old) {
        old.armyId = undefined;
        if (old.id !== c.id) addMemory(old, state.day, 'replaced', -10, 0.2);
      }
      if (c.armyId !== undefined) {
        const prev = state.armies.find((x) => x.id === c.armyId);
        if (prev) prev.commander = -1;
      }
      army.commander = c.id;
      c.armyId = army.id;
      if (c.role !== 'ruler' && c.role !== 'family') c.role = 'commander';
      return ok(`تولّى ${c.name} قيادة ${army.name}${c.id === f.ruler ? ' بنفسه — والعرش في الميدان معرّض للخطر' : ''}.`);
    }
    case 'buildShips': {
      const port = state.provinces.find((p) => p.owner === fid && p.controller === fid && p.coastal && p.buildings.port > 0);
      if (!port) return no('لا ميناء لدينا لبناء السفن');
      let n = Math.round(a.count);
      const unit = SHIP_COST * f.priceLevel;
      if (n * unit > f.treasury) n = Math.floor(f.treasury / unit);
      if (n < 1) return no(`كلفة السفينة ${gold(unit)}`);
      if (dry) return ok(`${num(n)} سفن`);
      spend(f, 'ships', n * unit);
      f.fleet.ships += n;
      f.fleet.location = port.id;
      return ok(`بُنيت ${num(n)} سفن في ${port.settlement.name}.`, n < a.count);
    }
    // ------------------------------------------------ court
    case 'appoint': {
      if (!PORTFOLIOS.includes(a.office)) return no('منصب غير معروف');
      const c = charById(state, a.char);
      if (!c || !c.alive || c.faction !== fid || c.imprisonedBy >= 0 || c.exiled) return no('هذا الشخص غير متاح');
      if (c.id === f.ruler) return no('العرش لا يشغل منصبًا في المجلس');
      if (ageOf(c, state.day) < 16) return no('أصغر من أن يتولى منصبًا');
      if (dry) return ok('');
      const old = charById(state, f.council[a.office]);
      if (old && old.id !== c.id) {
        old.office = undefined;
        addMemory(old, state.day, 'dismissed', -18, 0.15);
      }
      if (c.office) f.council[c.office] = -1;
      if (c.armyId !== undefined) {
        const army = state.armies.find((x) => x.id === c.armyId);
        if (army) army.commander = -1;
        c.armyId = undefined;
      }
      f.council[a.office] = c.id;
      c.office = a.office;
      if (c.role === 'courtier' || c.role === 'noble') c.role = 'minister';
      addMemory(c, state.day, 'appointed', 15, 0.2);
      addBio(state, c.id, `عُيّن ${PORTFOLIO_AR[a.office]}.`);
      if (old && old.id !== c.id) addBio(state, old.id, `أُعفي من منصب ${PORTFOLIO_AR[a.office]} لصالح ${c.name}.`);
      return ok(`عُيّن ${c.name} ${PORTFOLIO_AR[a.office]}.`);
    }
    case 'dismiss': {
      const c = charById(state, f.council[a.office]);
      if (!c) return no('المنصب شاغر');
      if (dry) return ok('');
      f.council[a.office] = -1;
      c.office = undefined;
      addMemory(c, state.day, 'dismissed', -22, 0.12);
      for (const k of state.characters) if (k.alive && k.family === c.family && k.id !== c.id && k.faction === fid) addMemory(k, state.day, 'kinDismissed', -6, 0.2);
      addBio(state, c.id, `عُزل من منصب ${PORTFOLIO_AR[a.office]}.`);
      return ok(`عُزل ${c.name} من منصبه. أسرته لن تنسى.`);
    }
    case 'reward': {
      const c = charById(state, a.char);
      if (!c || !c.alive || c.faction !== fid) return no('هذا الشخص غير متاح');
      const amount = Math.min(Math.round(a.amount), f.treasury);
      if (!(amount > 0)) return no('لا مال في الخزينة');
      if (dry) return ok('');
      pay(f, 'reward', amount);
      c.wealth += amount;
      const w = clamp((amount / Math.max(50, c.wealth)) * 40, 3, 30);
      addMemory(c, state.day, 'rewarded', w, 0.3);
      c.loyalty = clamp(c.loyalty + w * 0.4, 0, 100);
      for (const k of state.characters) if (k.alive && k.faction === fid && k.office && k.id !== c.id && k.pers.greed > 0.6) addMemory(k, state.day, 'envy', -2, 0.4);
      addBio(state, c.id, `نال عطية من العرش قدرها ${gold(amount)}.`);
      return ok(`نال ${c.name} عطية قدرها ${gold(amount)}.`, amount < a.amount);
    }
    case 'investigate': {
      const c = charById(state, a.char);
      if (!c || !c.alive) return no('هذا الشخص غير متاح');
      const cost = 80 * f.priceLevel;
      if (f.treasury < cost) return no(`كلفة التحقيق ${gold(cost)}`);
      if (dry) return ok(`الكلفة ${gold(cost)}`);
      spend(f, 'investigation', cost);
      const spy = charById(state, f.council.intelligence);
      const skill = spy && spy.alive ? spy.stats.itg : 4;
      const spyLoyal = !spy || spy.secret !== 'foreignAgent';
      const pFind = clamp(0.3 + skill * 0.03 - c.stats.itg * 0.015, 0.1, 0.9) * (spyLoyal ? 1 : 0.3);
      const plot = state.plots.find((p) => p.faction === fid && (p.leader === c.id || p.members.includes(c.id)));
      let msg = '';
      let found = false;
      if (c.secret !== 'none' && rng.chance(pFind)) {
        if (!c.exposedTo.includes(fid)) c.exposedTo.push(fid);
        found = true;
        msg = `كشف التحقيق أن ${c.name} ${SECRET_AR[c.secret]}.`;
      }
      if (plot && rng.chance(pFind)) {
        if (!plot.discovered.includes(fid)) plot.discovered.push(fid);
        found = true;
        msg += ` وتبيّن تورطه في مؤامرة (${plot.kind === 'coup' ? 'انقلاب' : plot.kind === 'assassination' ? 'اغتيال' : plot.kind === 'separatism' ? 'انفصال' : 'انشقاق'}).`;
      }
      if (!found) {
        // an investigation that finds nothing can be wrong — or right
        msg = rng.chance(0.15 + (10 - skill) * 0.02) && c.secret === 'none' ? `يزعم تقرير التحقيق أن ${c.name} يخفي أمرًا، والأدلة ضعيفة.` : `لم يجد التحقيق ما يريب في ${c.name}.`;
        addMemory(c, state.day, 'investigated', -8, 0.3);
      }
      addEvent(state, 'investigation', [fid], [fid], { char: c.id, text: msg });
      return ok(msg);
    }
    case 'imprison': {
      const c = charById(state, a.char);
      if (!c || !c.alive || c.faction !== fid) return no('هذا الشخص غير متاح');
      if (c.id === f.ruler) return no('لا يُسجن العرش');
      if (c.imprisonedBy >= 0) return no('مسجون بالفعل');
      if (dry) return ok('');
      const evidence = c.exposedTo.includes(fid) || state.plots.some((p) => p.discovered.includes(fid) && (p.leader === c.id || p.members.includes(c.id)));
      c.imprisonedBy = fid;
      if (c.office) {
        f.council[c.office] = -1;
        c.office = undefined;
      }
      if (c.armyId !== undefined) {
        const army = state.armies.find((x) => x.id === c.armyId);
        if (army) army.commander = -1;
        c.armyId = undefined;
      }
      state.plots = state.plots.filter((p) => p.leader !== c.id);
      for (const p of state.plots) p.members = p.members.filter((m) => m !== c.id);
      addBio(state, c.id, evidence ? 'سُجن بعد أن ثبتت عليه البيّنة.' : 'سُجن بأمر العرش دون بيّنة معلنة.');
      if (!evidence) {
        f.legitimacy = clamp(f.legitimacy - 6, 0, 100);
        for (const k of state.characters) if (k.alive && k.faction === fid && k.family === c.family) addMemory(k, state.day, 'kinImprisoned', -25, 0.1);
        for (const k of state.characters) if (k.alive && k.faction === fid && k.office) addMemory(k, state.day, 'fear', -5, 0.3);
        return ok(`سُجن ${c.name} دون بيّنة معلنة. أسرته غاضبة، والبلاط خائف.`);
      }
      f.legitimacy = clamp(f.legitimacy + 1, 0, 100);
      return ok(`سُجن ${c.name} بعد أن ثبتت عليه البيّنة.`);
    }
    case 'release': {
      const c = charById(state, a.char);
      if (!c || c.imprisonedBy !== fid) return no('ليس في سجوننا');
      if (dry) return ok('');
      c.imprisonedBy = -1;
      // releasing a foreign captive (e.g. a ruler) improves relations
      if (c.faction !== fid && c.faction >= 0) {
        const o = state.factions[c.faction];
        addMemory(o.relations[fid], state.day, 'released', 20, 0.15);
      } else addMemory(c, state.day, 'pardoned', 12, 0.2);
      addBio(state, c.id, 'أُطلق سراحه.');
      return ok(`أُطلق سراح ${c.name}.`);
    }
    case 'exile': {
      const c = charById(state, a.char);
      if (!c || !c.alive || c.faction !== fid || c.id === f.ruler) return no('هذا الشخص غير متاح');
      if (dry) return ok('');
      c.exiled = true;
      c.imprisonedBy = -1;
      if (c.office) {
        f.council[c.office] = -1;
        c.office = undefined;
      }
      addMemory(c, state.day, 'exiled', -40, 0.05);
      state.plots = state.plots.filter((p) => p.leader !== c.id);
      addBio(state, c.id, 'نُفي خارج المملكة.');
      return ok(`نُفي ${c.name} خارج المملكة.`);
    }
    case 'execute': {
      const c = charById(state, a.char);
      if (!c || !c.alive || c.imprisonedBy !== fid) return no('لا يُعدم إلا من في سجوننا');
      if (dry) return ok('');
      const guilty = c.exposedTo.includes(fid) || state.plots.some((p) => p.discovered.includes(fid) && p.leader === c.id);
      killCharacter(state, c, 'execution');
      state.demo.executed += 1;
      f.legitimacy = clamp(f.legitimacy + (guilty ? 1 : -10), 0, 100);
      for (const k of state.characters) if (k.alive && k.family === c.family && k.faction === fid) addMemory(k, state.day, 'kinExecuted', -50, 0.05);
      if (c.faction !== fid && c.faction >= 0) addMemory(state.factions[c.faction].relations[fid], state.day, 'executed', -40, 0.05);
      const r = charById(state, f.ruler);
      if (r && !r.traits.includes('قاسٍ') && !guilty) r.traits.push('قاسٍ');
      addEvent(state, 'execution', [fid], 'public', { char: c.id, faction: fid, guilty }, { important: true });
      return ok(`نُفذ حكم الإعدام في ${c.name}. ${guilty ? 'رأى الناس فيه عدلًا.' : 'رأى الناس فيه بطشًا.'}`);
    }
    case 'concede': {
      const c = charById(state, a.char);
      if (!c || !c.alive || c.faction !== fid) return no('هذا الشخص غير متاح');
      if (state.day - c.lastPromiseDay < 180) return no('وُعد مؤخرًا؛ وعد جديد لن يُصدَّق');
      if (dry) return ok('');
      c.lastPromiseDay = state.day;
      addMemory(c, state.day, 'promise', 18, 0.35);
      c.loyalty = clamp(c.loyalty + 8, 0, 100);
      state.scheduled.push({ id: nextId(state), day: state.day + 180, faction: fid, kind: 'checkPromise', data: { char: c.id, promise: a.promise, landTax: f.taxes.land } });
      addBio(state, c.id, `وعده العرش بـ${a.promise === 'councilSeat' ? 'مقعد في المجلس' : a.promise === 'lowerTax' ? 'تخفيف الضرائب' : a.promise === 'land' ? 'أرض وإقطاع' : 'منصب رفيع'}.`);
      return ok(`وُعد ${c.name} بـ${a.promise === 'councilSeat' ? 'مقعد في المجلس' : a.promise === 'lowerTax' ? 'تخفيف الضرائب' : a.promise === 'land' ? 'أرض وإقطاع' : 'منصب رفيع'}. الوعد دين.`);
    }
    case 'celebrate': {
      const base = a.kind === 'festival' ? 500 : a.kind === 'tournament' ? 350 : 200;
      const c = base * f.priceLevel * Math.max(0.5, Math.min(3, popTotalOf(state, fid) / 800000));
      if (f.treasury < c) return no(`الكلفة ${gold(c)}`);
      if (state.day - (f.lastAction['celebrate'] ?? -9999) < 150) return no('احتفال قريب لا يزال في الذاكرة؛ تكراره يبدو إسرافًا');
      if (dry) return ok(`الكلفة ${gold(c)}`);
      spend(f, 'celebration', c);
      f.lastAction['celebrate'] = state.day;
      addModifier(f, 'celebration', state.day + 120);
      if (a.kind === 'festival') {
        f.groups.farmers.loyalty = clamp(f.groups.farmers.loyalty + 5, 0, 100);
        f.groups.artisans.loyalty = clamp(f.groups.artisans.loyalty + 5, 0, 100);
      } else if (a.kind === 'tournament') {
        f.groups.soldiers.loyalty = clamp(f.groups.soldiers.loyalty + 6, 0, 100);
        f.groups.nobles.loyalty = clamp(f.groups.nobles.loyalty + 4, 0, 100);
      } else f.groups.nobles.loyalty = clamp(f.groups.nobles.loyalty + 7, 0, 100);
      f.prestige = clamp(f.prestige + 3, 0, 100);
      addEvent(state, 'celebration', [fid], 'public', { faction: fid, kind: a.kind }, { cinematic: seat ? 'celebration' : undefined });
      return ok('أقيمت الاحتفالات وتحدث الناس بكرم العرش.');
    }
    // ------------------------------------------------ diplomacy
    case 'propose': {
      const to = state.factions[a.to];
      if (!to || !to.alive || a.to === fid) return no('جهة غير صالحة');
      const valid: Proposal['type'][] = ['alliance', 'defensive', 'trade', 'nonaggression', 'peace', 'tributary', 'cedeProvince', 'mediation', 'loan', 'marriage', 'federation', 'union', 'jointCommand', 'jointProject', 'secretPact', 'breakUnion'];
      if (!valid.includes(a.ptype)) return no('نوع مقترح غير معروف');
      const toSeat = seatOfFaction(state, a.to);
      if (['federation', 'union', 'jointCommand', 'jointProject', 'breakUnion'].includes(a.ptype) && !(seat && toSeat)) return no('هذا النوع من الاتفاقات خاص بالتاجين');
      if (a.ptype === 'peace') {
        const war = state.wars.find((w) => w.id === a.warId && !w.ended && (w.attackers.includes(fid) || w.defenders.includes(fid)) && (w.attackers.includes(a.to) || w.defenders.includes(a.to)));
        if (!war) return no('لا حرب قائمة بيننا');
      } else if (isAtWar(state, fid, a.to) && a.ptype !== 'mediation') return no('بيننا حرب؛ لا يُقترح إلا الصلح');
      if (a.ptype === 'loan' && !(a.amount && a.amount > 0)) return no('مبلغ القرض مطلوب');
      if (state.proposals.some((p) => p.status === 'pending' && p.from === fid && p.to === a.to && p.type === a.ptype)) return no('مقترح مماثل ينتظر الرد');
      if (a.ptype === 'union' && !hasTreaty(state, fid, a.to, 'federation')) return no('الاتحاد يتطلب قيام اتحاد فدرالي (حلف التاجين) أولًا');
      if (a.ptype === 'jointCommand' && !hasTreaty(state, fid, a.to, 'alliance') && !hasTreaty(state, fid, a.to, 'federation') && !hasTreaty(state, fid, a.to, 'union')) return no('القيادة المشتركة تتطلب حلفًا عسكريًا قائمًا');
      if (dry) return ok('يُرسل المقترح');
      const prop: Proposal = {
        id: nextId(state),
        type: a.ptype,
        from: fid,
        to: a.to,
        warId: a.warId,
        terms: a.terms,
        amount: a.amount,
        months: a.months,
        rate: a.rate,
        province: a.province,
        project: a.project,
        secret: a.secret,
        note: a.note?.slice(0, 600),
        concedes: a.concedes,
        day: state.day,
        expires: state.day + 60,
        status: 'pending',
      };
      state.proposals.push(prop);
      if (toSeat) {
        state.inbox.push({ id: nextId(state), day: state.day, faction: a.to, from: fid, kind: 'proposal', subject: '', body: a.note?.slice(0, 600) ?? '', proposal: prop, status: 'pending', expires: prop.expires });
        addEvent(state, 'proposal.sent', [fid, a.to], [fid, a.to], { proposal: prop.id, type: a.ptype, from: fid, to: a.to });
      }
      return ok('أُرسل المقترح مع رسول خاص؛ يُنتظر الرد.');
    }
    case 'respond': {
      const prop = state.proposals.find((p) => p.id === a.proposalId && p.to === fid && p.status === 'pending');
      if (!prop) return no('لا مقترح معلّق بهذا الرقم');
      if (dry) return ok('');
      return respondToProposal(state, rng, prop, a.accept);
    }
    case 'declareWar': {
      const t = state.factions[a.target];
      if (!t || !t.alive) return no('المملكة المستهدفة غير موجودة');
      if (isAtWar(state, fid, a.target)) return no('الحرب قائمة');
      if (!['conquest', 'tribute', 'subjugate', 'humiliate', 'restore', 'independence'].includes(a.goal)) return no('هدف حرب غير معروف');
      if (dry) {
        const broken = state.treaties.filter((x) => x.until > state.day && ((x.a === fid && x.b === a.target) || (x.b === fid && x.a === a.target)));
        return ok(broken.length ? `سيُنقض ${num(broken.length)} من العهود بيننا، والعالم سيرى ذلك` : f.relations[a.target].truceUntil > state.day ? 'إعلان الحرب الآن خرق للهدنة' : 'تُعلن الحرب');
      }
      const res = declareWar(state, rng, fid, a.target, a.goal, a.provinces ?? []);
      if ('error' in res) return no(res.error);
      for (const x of state.armies) if (x.faction === fid) x.mobilized = true;
      return ok(`أُعلنت الحرب على ${t.name}.`);
    }
    case 'breakTreaty': {
      const t = state.treaties.find((x) => x.id === a.treatyId && x.until > state.day && (x.a === fid || x.b === fid));
      if (!t) return no('لا معاهدة قائمة بهذا الرقم');
      if (t.type === 'tributary' && t.b === fid) {
        if (dry) return ok('التوقف عن دفع الجزية إعلان تمرد على السيد');
        endTreaty(state, t, fid);
        f.overlord = -1;
        const o = state.factions[t.a];
        addMemory(o.relations[fid], state.day, 'rebellion', -40, 0.1);
        o.relations[fid].claimProvinces.push(f.capital);
        return ok('توقفنا عن دفع الجزية. السيد السابق لن يسكت.');
      }
      if (dry) return ok('نقض العهد يضر بالسمعة والثقة');
      endTreaty(state, t, fid);
      if (t.type === 'union' || t.type === 'federation') state.bilateral.trust = clamp(state.bilateral.trust - 30, 0, 100);
      return ok('نُقض العهد. سيتذكر الطرف الآخر — ويتذكر العالم.');
    }
    case 'gift': {
      const to = state.factions[a.to];
      if (!to || !to.alive || a.to === fid) return no('جهة غير صالحة');
      const amount = Math.min(Math.round(a.amount), f.treasury);
      if (!(amount > 0)) return no('لا مال في الخزينة');
      if (dry) return ok('');
      transferGold(f, to, amount, 'gift', 'gift');
      const impact = clamp((amount / Math.max(300, to.treasury * 0.5 + 300)) * 30, 2, 25);
      addMemory(to.relations[fid], state.day, 'gift', impact, 0.5);
      return ok(`وصلت الهدية (${gold(amount)}) إلى ${to.name}.`);
    }
    case 'embargo': {
      const t = state.factions[a.target];
      if (!t || a.target === fid) return no('جهة غير صالحة');
      if (dry) return ok('');
      f.relations[a.target].embargo = a.on;
      if (a.on) {
        addMemory(t.relations[fid], state.day, 'embargo', -15, 0.3);
        for (const x of state.treaties) if (x.type === 'trade' && x.until > state.day && ((x.a === fid && x.b === a.target) || (x.b === fid && x.a === a.target))) endTreaty(state, x, fid);
      }
      return ok(a.on ? `فُرض الحظر التجاري على ${t.name}.` : `رُفع الحظر عن ${t.name}.`);
    }
    case 'denounce': {
      const t = state.factions[a.target];
      if (!t || a.target === fid) return no('جهة غير صالحة');
      if (dry) return ok('');
      addMemory(t.relations[fid], state.day, 'denounced', -20, 0.25);
      f.prestige = clamp(f.prestige + 1, 0, 100);
      for (const o of state.factions) if (o.alive && o.id !== fid && o.id !== a.target && o.relations[a.target].opinion < 0) addMemory(o.relations[fid], state.day, 'sharedEnemy', 3, 0.4);
      return ok(`شجب العرش ${t.name} علنًا.`);
    }
    case 'envoy': {
      const t = state.factions[a.target];
      if (!t || !t.alive || a.target === fid) return no('جهة غير صالحة');
      const c = 60 * f.priceLevel;
      if (f.treasury < c) return no(`كلفة السفارة ${gold(c)}`);
      if (dry) return ok('');
      spend(f, 'envoy', c);
      t.relations[fid].envoyUntil = state.day + 180;
      f.intel[a.target] = clamp(f.intel[a.target] + 0.05, 0, 1);
      return ok(`أقام سفيرنا في بلاط ${t.name}؛ ستتحسن العلاقات وتصلنا أخبارهم.`);
    }
    case 'demand': {
      const t = state.factions[a.target];
      if (!t || !t.alive) return no('جهة غير صالحة');
      if (a.province === undefined && !a.tribute) return no('ماذا نطالب؟');
      if (dry) return ok('');
      const prop: Proposal = { id: nextId(state), type: a.province !== undefined ? 'cedeProvince' : 'tributary', from: fid, to: a.target, province: a.province, day: state.day, expires: state.day + 45, status: 'pending', note: 'demand' };
      state.proposals.push(prop);
      if (seatOfFaction(state, a.target)) state.inbox.push({ id: nextId(state), day: state.day, faction: a.target, from: fid, kind: 'demand', subject: '', body: '', proposal: prop, status: 'pending', expires: prop.expires });
      addMemory(t.relations[fid], state.day, 'demand', -10, 0.3);
      return ok('أُرسل المطلب.');
    }
    case 'spy': {
      const t = state.factions[a.target];
      if (!t || !t.alive || a.target === fid) return no('جهة غير صالحة');
      const agents = clamp(Math.round(a.agents), 1, 10);
      const c = agents * 40 * f.priceLevel;
      if (f.treasury < c) return no(`كلفة تجهيز العملاء ${gold(c)}`);
      if (dry) return ok(`الكلفة ${gold(c)}`);
      spend(f, 'intel', c);
      const ex = f.spyMissions.find((m) => m.target === a.target && m.kind === a.kind);
      if (ex) ex.agents = Math.min(12, ex.agents + agents);
      else f.spyMissions.push({ id: nextId(state), target: a.target, kind: a.kind, progress: 0, agents });
      return ok(`أُرسل ${num(agents)} من العملاء في مهمة ${SPY_AR[a.kind]} إلى ${t.name}.`);
    }
    case 'recallSpies': {
      if (dry) return ok('');
      f.spyMissions = f.spyMissions.filter((m) => m.id !== a.missionId);
      return ok('استُدعي العملاء.');
    }
    case 'decide': {
      const d = state.decisions.find((x) => x.id === a.decisionId && x.faction === fid && !x.resolved);
      if (!d) return no('لا قرار معلّق بهذا الرقم');
      if (d.template === 'callToArms') {
        if (dry) return ok('');
        return respondCallToArms(state, rng, f, d, a.option);
      }
      if (!d.options.some((o) => o.id === a.option)) return no('خيار غير معروف');
      if (dry) return ok('');
      const outcome = resolveDecision(state, rng, d, a.option, a.custom);
      return ok(outcome);
    }
    case 'restore': {
      if (f.status !== 'exile') return no('العرش ليس في المنفى');
      const amount = Math.min(Math.round(a.amount), f.treasury);
      if (!(amount > 0)) return no('لا مال');
      if (dry) return ok('');
      pay(f, 'restoration', amount);
      f.restorationSupport = clamp(f.restorationSupport + amount / 150, 0, 100);
      return ok(`أُنفق ${gold(amount)} على شراء ولاء الأعيان والقبائل في الوطن. الدعم للاستعادة ${num(f.restorationSupport)}٪.`);
    }
    case 'seekRefuge': {
      if (f.status !== 'exile') return no('العرش ليس في المنفى');
      const h = state.factions[a.host];
      if (!h || !h.alive || h.status === 'exile') return no('لا يمكن اللجوء إلى هناك');
      if (h.relations[fid].opinion < -10 && !seatOfFaction(state, a.host)) return no(`${h.name} يرفض استقبالنا`);
      if (dry) return ok('');
      f.exileHost = a.host;
      return ok(`استقر البلاط المنفي في ضيافة ${h.name}.`);
    }
    case 'jointArmy': {
      const army = ownArmy(state, fid, a.armyId, false);
      if (!army) return no('الجيش ليس تحت أمرنا');
      const partner = seat ? state.players[otherSeat(seat)].faction : -1;
      if (a.on && !hasTreaty(state, fid, partner, 'jointCommand')) return no('لا قيادة مشتركة قائمة');
      if (dry) return ok('');
      army.joint = a.on;
      return ok(a.on ? `وُضع ${army.name} تحت القيادة المشتركة.` : `أُعيد ${army.name} إلى قيادتنا المنفردة.`);
    }
    case 'transfer':
    case 'aid':
    case 'fundProject':
    case 'shareIntel':
    case 'summit':
    case 'setPace':
      if (!seat) return no('خاص بالتاجين');
      return bilateralAction(state, rng, seat, a, dry);
    case 'abdicate': {
      const heir = charById(state, f.heir);
      if (!heir || !heir.alive) return no('لا وريث يتسلم العرش');
      if (dry) return ok('التنازل لا رجعة فيه');
      // the old ruler retires to private life; the heir is crowned at once
      const r = charById(state, f.ruler)!;
      r.role = 'family';
      for (const port of PORTFOLIOS) if (f.council[port] === heir.id) f.council[port] = -1;
      f.ruler = heir.id;
      heir.role = 'ruler';
      heir.office = undefined;
      if (seat) state.players[seat].title = `${heir.gender === 'f' ? f.title.f : f.title.m} ${heir.name}`;
      addEvent(state, 'abdication', [fid], 'public', { faction: fid, old: r.id, heir: heir.id }, { important: true, cinematic: 'coronation' });
      return ok(`تنازل ${r.name} عن العرش لـ${heir.name}.`);
    }
  }
  return no('أمر غير معروف');
}

function popTotalOf(state: GameState, fid: number) {
  let t = 0;
  for (const p of state.provinces) if (p.owner === fid) t += popTotal(p);
  return t;
}

export function newArmy(state: GameState, fid: number, loc: number, name: string): Army {
  return {
    id: nextId(state),
    faction: fid,
    name,
    location: loc,
    units: emptyUnits(),
    wounded: 0,
    training: 0.35,
    experience: 0,
    morale: 0.65,
    equipment: 0.55,
    supply: 2,
    fatigue: 0,
    loyalty: 0.7,
    readiness: 0.4,
    mobilized: false,
    commander: -1,
    path: [],
    stance: 'defend',
    joint: false,
    arrears: 0,
    moveDays: 0,
    homeProvince: loc,
  };
}

export const SECRET_AR: Record<string, string> = {
  embezzler: 'يختلس من أموال الدولة',
  foreignAgent: 'يعمل سرًا لصالح دولة أجنبية',
  pretender: 'يطمع في العرش ويجمع الأنصار',
  zealot: 'متعصب يُخفي عداءه لسياسة العرش الدينية',
  coward: 'جبان يتهرب من الميدان رغم ما يُشاع عنه',
  debtor: 'غارق في الديون ويُخشى أن يُشترى',
  none: 'لا يخفي شيئًا',
};

export const SPY_AR: Record<string, string> = {
  network: 'بناء شبكة أخبار',
  sabotage: 'تخريب',
  incite: 'إثارة الاضطرابات',
  counter: 'مكافحة الجواسيس',
  steal: 'سرقة الوثائق',
};

function respondCallToArms(state: GameState, rng: Rng, f: Faction, d: GameState['decisions'][number], option: string) {
  const war = state.wars.find((w) => w.id === d.data.war && !w.ended);
  d.resolved = { option, day: state.day };
  if (!war) return ok('انتهت الحرب قبل أن نقرر.');
  if (option === 'honor') {
    war[d.data.side as 'attackers' | 'defenders'].push(f.id);
    for (const x of state.armies) if (x.faction === f.id) x.mobilized = true;
    addMemory(state.factions[d.data.principal].relations[f.id], state.day, 'honored', 20, 0.1);
    addEvent(state, 'war.joined', [f.id, ...war.attackers, ...war.defenders], 'public', { war: war.id, ally: f.id, side: d.data.side });
    return ok('وفينا بالعهد ودخلنا الحرب.');
  }
  const p = state.factions[d.data.principal];
  addMemory(p.relations[f.id], state.day, 'brokePromise', -40, 0.08);
  for (const t of state.treaties) if (t.until > state.day && ((t.a === f.id && t.b === p.id) || (t.b === f.id && t.a === p.id)) && (t.type === 'alliance' || t.type === 'defensive')) t.until = state.day;
  const ps = seatOfFaction(state, p.id);
  if (ps) state.bilateral.trust = clamp(state.bilateral.trust - 25, 0, 100);
  addEvent(state, 'war.refused', [f.id, p.id], 'public', { war: war.id, ally: f.id, principal: p.id }, { important: true });
  return ok('اعتذرنا عن نصرة الحليف. سقط الحلف، وبقيت الذكرى.');
}

export function respondToProposal(state: GameState, rng: Rng, prop: Proposal, accept: boolean): ActionResult {
  prop.status = accept ? 'accepted' : 'rejected';
  const fromSeat = seatOfFaction(state, prop.from);
  const toSeat = seatOfFaction(state, prop.to);
  for (const it of state.inbox) if (it.proposal?.id === prop.id) it.status = prop.status;
  let msg = accept ? 'قُبل المقترح.' : 'رُفض المقترح.';
  if (accept) {
    if (fromSeat && toSeat) {
      const r = bilateralAction(state, rng, toSeat, { t: 'respond', proposalId: prop.id, accept: true } as any, false, prop);
      msg = r.msg;
    } else {
      const res = executeProposal(state, rng, prop);
      msg = res === 'none' || res === 'noWar' ? 'تعذّر تنفيذ المقترح.' : 'قُبل المقترح ونُفّذ.';
    }
  } else if (fromSeat && toSeat) {
    state.bilateral.refusals[toSeat]++;
  }
  addEvent(state, 'proposal.answered', [prop.from, prop.to], [prop.from, prop.to], { proposal: prop.id, type: prop.type, accept, from: prop.from, to: prop.to });
  return ok(msg);
}

export type { Seat, Treaty };
void DAYS_PER_YEAR;
