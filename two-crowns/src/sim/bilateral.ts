// The special relationship between the two crowns: letters, summits, shared
// intelligence, transfers and aid, joint projects, joint command, federation,
// union — and the moments, good and bad, that the two rulers live through.

import { DAYS_PER_YEAR } from './constants';
import { credit, pay, transferGold } from './ledger';
import type { Rng } from './rng';
import type { Action, GameState, JointProject, JointProjectKind, Letter, Proposal, Seat } from './types';
import {
  addEvent, approach, armySize, charById, clamp, gold, hasTreaty, isAtWar, nextId, num, otherSeat, popTotal, warsOf, ageOf,
} from './util';
import { addTreaty, arrangeMarriage, executeProposal } from './diplomacy';
import type { ActionResult } from './actions';

export const PROJECT_INFO: Record<JointProjectKind, { ar: string; cost: number; desc: string }> = {
  tradeRoad: { ar: 'طريق التاجين التجاري', cost: 3200, desc: 'طريق ممهد بين العاصمتين يرفع التجارة في المملكتين' },
  borderFortress: { ar: 'حصن الحدود المشترك', cost: 2600, desc: 'أسوار وحامية على الحدود المشتركة لكل مملكة' },
  granaryNetwork: { ar: 'شبكة الأهراء المشتركة', cost: 2400, desc: 'أهراء متصلة تتبادل الحبوب وقت المجاعة' },
  academy: { ar: 'دار الحكمة المشتركة', cost: 2800, desc: 'مدرسة كبرى في كل عاصمة ونهضة في التعليم' },
  canal: { ar: 'القناة الكبرى', cost: 3600, desc: 'قنوات ري في أخصب أقاليم المملكتين' },
  navalYard: { ar: 'دار صناعة السفن', cost: 3000, desc: 'أسطول مشترك وحماية للتجارة البحرية' },
};

const ok = (msg: string, partial = false): ActionResult => ({ ok: true, msg, partial });
const no = (msg: string): ActionResult => ({ ok: false, msg });

export function sendLetter(state: GameState, from: Seat, text: string, kind: Letter['kind'] = 'letter'): Letter | null {
  const clean = text.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 4000);
  if (!clean) return null;
  const letter: Letter = { id: nextId(state), day: state.day, from, to: otherSeat(from), text: clean, read: false, seal: from === 'saud' ? 'ختم السُّهى' : 'ختم الزُّهرة', kind };
  state.bilateral.letters.push(letter);
  if (state.bilateral.letters.length > 600) state.bilateral.letters.splice(0, state.bilateral.letters.length - 600);
  return letter;
}

export function bilateralAction(state: GameState, rng: Rng, seat: Seat, a: Action | any, dry: boolean, prop?: Proposal): ActionResult {
  const B = state.bilateral;
  const me = state.factions[state.players[seat].faction];
  const otherS = otherSeat(seat);
  const them = state.factions[state.players[otherS].faction];
  if (a.t === 'respond' && prop) return executeBilateralProposal(state, rng, prop);
  if (!them.alive && a.t !== 'shareIntel') return no('المملكة الأخرى لم تعد قائمة');
  switch (a.t) {
    case 'transfer': {
      const parts: string[] = [];
      if (a.gold && a.gold > 0) {
        const amt = Math.min(Math.round(a.gold), me.treasury);
        if (amt <= 0) return no('لا مال في الخزينة');
        if (!dry) {
          transferGold(me, them, amt, 'transfer', 'transfer');
          B.interdependence = clamp(B.interdependence + amt / 500, 0, 100);
        }
        parts.push(gold(amt));
      }
      if (a.food && a.food > 0) {
        const amt = Math.min(Math.round(a.food), me.granary);
        if (amt <= 0) return no('الأهراء فارغة');
        if (!dry) {
          me.granary -= amt;
          them.granary += amt;
        }
        parts.push(`${num(amt)} حصة غذاء`);
      }
      if (a.armyId !== undefined) {
        const army = state.armies.find((x) => x.id === a.armyId && x.faction === me.id);
        if (!army) return no('الجيش ليس تحت أمرنا');
        if (!dry) {
          army.faction = them.id;
          army.loyalty = clamp(army.loyalty - 0.15, 0, 1);
          army.joint = false;
          const cmd = charById(state, army.commander);
          if (cmd) {
            cmd.faction = them.id;
            cmd.loyalty = 55;
          }
        }
        parts.push(`${army.name} (${num(armySize(army))} رجل)`);
      }
      if (!parts.length) return no('لا شيء يُنقل');
      if (dry) return ok('');
      addEvent(state, 'bilateral.transfer', [me.id, them.id], [me.id, them.id], { from: seat, items: parts.join('، ') });
      return ok(`أُرسل إلى ${state.players[otherS].title}: ${parts.join('، ')}.`);
    }
    case 'aid': {
      const g = Math.min(Math.round(a.gold ?? 0), me.treasury);
      const f = Math.min(Math.round(a.food ?? 0), me.granary);
      if (g <= 0 && f <= 0) return no('لا شيء يُرسل');
      if (dry) return ok('');
      if (g > 0) transferGold(me, them, g, 'aid', 'aid');
      if (f > 0) {
        me.granary -= f;
        them.granary += f;
        them.policies.granaryRelief = true;
      }
      const crisis = warsOf(state, them.id).length > 0 || state.provinces.some((p) => p.owner === them.id && p.famine > 1) || them.treasury < 500;
      B.aidGiven[seat] += g + f * 0.05;
      B.bond = clamp(B.bond + (crisis ? 6 : 2) + Math.min(6, (g + f * 0.05) / 800), 0, 100);
      B.trust = clamp(B.trust + (crisis ? 5 : 2), 0, 100);
      them.relations[me.id].memories.push({ day: state.day, kind: 'aid', weight: crisis ? 25 : 10, decay: 0.15, note: 'نجدة' });
      if (crisis) moment(state, 'rescue', `في ساعة الضيق وصلت قوافل ${state.players[seat].title}: ${g > 0 ? gold(g) : ''}${g > 0 && f > 0 ? ' و' : ''}${f > 0 ? num(f) + ' حصة من الحبوب' : ''}. في ${them.short} لن يُنسى هذا.`, 'rescue');
      addEvent(state, 'bilateral.aid', [me.id, them.id], 'public', { from: seat, gold: g, food: f, crisis }, { important: crisis });
      return ok('أُرسلت المعونة.');
    }
    case 'fundProject': {
      const pr = B.projects.find((x) => x.id === a.projectId && !x.done);
      if (!pr) return no('لا مشروع قائم بهذا الرقم');
      const amt = Math.min(Math.round(a.amount), me.treasury, pr.cost - pr.paid.saud - pr.paid.lina);
      if (amt <= 0) return no('لا مال، أو المشروع مموّل بالكامل');
      if (dry) return ok('');
      pay(me, 'project', amt);
      pr.paid[seat] += amt;
      pr.progress = (pr.paid.saud + pr.paid.lina) / pr.cost;
      B.interdependence = clamp(B.interdependence + amt / 600, 0, 100);
      return ok(`أُضيف ${gold(amt)} إلى ${PROJECT_INFO[pr.kind].ar}.`);
    }
    case 'shareIntel': {
      const rep = state.intel.find((r) => r.id === a.reportId && r.faction === me.id);
      if (!rep) return no('لا تقرير بهذا الرقم');
      if (dry) return ok('');
      state.intel.push({ ...rep, id: nextId(state), faction: them.id, sharedBy: seat, kind: rep.kind === 'shared' ? 'shared' : rep.kind });
      B.trust = clamp(B.trust + 1.5, 0, 100);
      return ok('أُرسل التقرير مختومًا إلى البلاط الآخر.');
    }
    case 'summit': {
      if (B.summit && state.day - B.summit.day < 60) return no('اجتماع طارئ منعقد بالفعل');
      if (dry) return ok('');
      B.summit = { calledBy: seat, day: state.day, agenda: String(a.agenda ?? '').slice(0, 300), attending: [seat], notes: [] };
      addEvent(state, 'summit.called', [me.id, them.id], [me.id, them.id], { by: seat, agenda: B.summit.agenda }, { important: true });
      return ok('أُرسلت الدعوة إلى اجتماع طارئ.');
    }
    case 'setPace': {
      if (dry) return ok('');
      state.players[seat].pace = a.pace === 'fortnight' ? 'fortnight' : 'month';
      return ok(a.pace === 'fortnight' ? 'طلبنا أن تكون الأدوار نصف شهرية؛ يسري ذلك إذا وافق التاج الآخر.' : 'عادت الأدوار شهرية من جهتنا.');
    }
  }
  return no('أمر غير معروف');
}

function executeBilateralProposal(state: GameState, rng: Rng, prop: Proposal): ActionResult {
  const B = state.bilateral;
  const A = state.factions[prop.from];
  const C = state.factions[prop.to];
  switch (prop.type) {
    case 'federation':
      addTreaty(state, 'federation', A.id, C.id);
      if (!hasTreaty(state, A.id, C.id, 'trade')) addTreaty(state, 'trade', A.id, C.id);
      B.trust = clamp(B.trust + 10, 0, 100);
      B.bond = clamp(B.bond + 6, 0, 100);
      moment(state, 'federation', 'وُقّع ميثاق حلف التاجين: دفاع مشترك وتجارة حرة وسياسة خارجية متشاورة. أُضيئت القناديل على الحدود بين المملكتين.', 'celebration');
      addEvent(state, 'bilateral.federation', [A.id, C.id], 'public', {}, { important: true, cinematic: 'union' });
      return ok('قام حلف التاجين.');
    case 'union':
      addTreaty(state, 'union', A.id, C.id);
      B.trust = clamp(B.trust + 12, 0, 100);
      B.bond = clamp(B.bond + 10, 0, 100);
      for (const f of [A, C]) {
        f.legitimacy = clamp(f.legitimacy + 5, 0, 100);
        f.prestige = clamp(f.prestige + 10, 0, 100);
      }
      moment(state, 'union', 'اتحدت المملكتان تحت تاجين: لكل عرش أرضه وديوانه، وللاثنين راية واحدة أمام العالم. حرب إحداهما حرب الأخرى، وسلامها سلامها.', 'union');
      addEvent(state, 'bilateral.union', [A.id, C.id], 'public', {}, { important: true, cinematic: 'union' });
      return ok('قام الاتحاد الملكي.');
    case 'jointCommand':
      addTreaty(state, 'jointCommand', A.id, C.id);
      B.trust = clamp(B.trust + 4, 0, 100);
      addEvent(state, 'bilateral.jointCommand', [A.id, C.id], [A.id, C.id], {});
      return ok('قامت القيادة العسكرية المشتركة؛ يمكن لكل تاج الآن أن يضع جيوشه تحتها.');
    case 'jointProject': {
      const kind = prop.project ?? 'tradeRoad';
      const info = PROJECT_INFO[kind];
      const pl = (A.priceLevel + C.priceLevel) / 2;
      const pr: JointProject = { id: nextId(state), kind, provinces: [A.capital, C.capital], cost: Math.round(info.cost * pl), paid: { saud: 0, lina: 0 }, progress: 0, done: false, started: state.day };
      B.projects.push(pr);
      addEvent(state, 'bilateral.project', [A.id, C.id], [A.id, C.id], { kind, cost: pr.cost });
      return ok(`اتُّفق على ${info.ar}؛ كلفته ${gold(pr.cost)} يتقاسمها التاجان.`);
    }
    case 'marriage': {
      const ra = charById(state, A.ruler);
      const rc = charById(state, C.ruler);
      if (ra && rc && ra.alive && rc.alive && ra.spouse < 0 && rc.spouse < 0 && ra.gender !== rc.gender && B.bond >= 60) {
        ra.spouse = rc.id;
        rc.spouse = ra.id;
        addTreaty(state, 'marriage', A.id, C.id, { terms: { note: 'زواج العرشين' } });
        B.bond = clamp(B.bond + 15, 0, 100);
        B.trust = clamp(B.trust + 10, 0, 100);
        for (const f of [A, C]) {
          f.legitimacy = clamp(f.legitimacy + 8, 0, 100);
          f.prestige = clamp(f.prestige + 12, 0, 100);
        }
        moment(state, 'wedding', `عُقد قران ${ra.name} و${rc.name} في حفل اجتمعت له الممالك. لم يكن الطريق إلى هذا اليوم قصيرًا، ولم يكن مفروشًا بالورد؛ لكنهما وصلا معًا.`, 'union');
        addEvent(state, 'bilateral.wedding', [A.id, C.id], 'public', { a: ra.id, b: rc.id }, { important: true, cinematic: 'celebration' });
        return ok('عُقد قران العرشين.');
      }
      const r = arrangeMarriage(state, A, C);
      return ok(r === 'married' ? 'تمت مصاهرة بين البيتين المالكين.' : 'قُطع عهد مصاهرة بين البيتين يتم حين يبلغ الأبناء.');
    }
    case 'breakUnion':
      for (const t of state.treaties) if (t.until > state.day && ((t.a === A.id && t.b === C.id) || (t.a === C.id && t.b === A.id)) && (t.type === 'union' || t.type === 'federation' || t.type === 'jointCommand')) t.until = state.day;
      for (const army of state.armies) if (army.faction === A.id || army.faction === C.id) army.joint = false;
      moment(state, 'separation', 'افترق التاجان بالتراضي. طُويت الراية المشتركة، وبقي في الصدور ما بقي.', 'difficult');
      addEvent(state, 'bilateral.separation', [A.id, C.id], 'public', {}, { important: true });
      return ok('انفضّ الاتحاد بالتراضي.');
    default: {
      const r = executeProposal(state, rng, prop);
      if (prop.type === 'alliance' || prop.type === 'defensive') B.trust = clamp(B.trust + 5, 0, 100);
      if (prop.type === 'trade') B.interdependence = clamp(B.interdependence + 8, 0, 100);
      if (prop.type === 'loan') B.interdependence = clamp(B.interdependence + 5, 0, 100);
      return ok(r === 'none' || r === 'noWar' ? 'تعذّر تنفيذ الاتفاق.' : 'نُفّذ الاتفاق بين التاجين.');
    }
  }
}

export function moment(state: GameState, kind: string, text: string, cinematic?: string) {
  const B = state.bilateral;
  B.moments.push({ day: state.day, kind, text });
  if (B.moments.length > 200) B.moments.shift();
  B.lastMomentDay = state.day;
  const ids = [state.players.saud.faction, state.players.lina.faction];
  addEvent(state, 'bilateral.moment', ids, ids, { kind, text }, { important: true, cinematic });
}

/** Monthly evolution of the relationship and its moments. */
export function bilateralStep(state: GameState, rng: Rng, dt: number) {
  const B = state.bilateral;
  const S = state.factions[state.players.saud.faction];
  const L = state.factions[state.players.lina.faction];
  if (!S || !L) return;
  // letters this month
  const recent = B.letters.filter((l) => l.kind === 'letter' && state.day - l.day < 30 * dt + 1);
  const fromS = recent.filter((l) => l.from === 'saud').length;
  const fromL = recent.filter((l) => l.from === 'lina').length;
  const exchange = Math.min(fromS, fromL);
  B.bond = clamp(B.bond + Math.min(3, exchange * 0.8 + (fromS + fromL) * 0.15), 0, 100);
  if (B.letters.filter((l) => l.kind === 'letter').length > 0 && !B.moments.some((m) => m.kind === 'firstLetter')) {
    const first = B.letters.find((l) => l.kind === 'letter')!;
    moment(state, 'firstLetter', `حمل رسول بختم ${first.from === 'saud' ? 'الملك سعود' : 'الملكة لينا'} أول رسالة خاصة بين العرشين. لم يكن في المجلس أحد يعرف ما فيها.`);
  }
  // structural trust and standing
  const atWarWithEachOther = isAtWar(state, S.id, L.id);
  const allied = hasTreaty(state, S.id, L.id, 'alliance') || hasTreaty(state, S.id, L.id, 'federation') || hasTreaty(state, S.id, L.id, 'union');
  const disputes = S.relations[L.id].claimProvinces.filter((p) => state.provinces[p].owner === L.id).length + L.relations[S.id].claimProvinces.filter((p) => state.provinces[p].owner === S.id).length;
  let trustT = 45 + (allied ? 15 : 0) - disputes * 6 - (atWarWithEachOther ? 40 : 0) - (B.refusals.saud + B.refusals.lina) * 2;
  B.trust = clamp(approach(B.trust, trustT, 0.02 * dt), 0, 100);
  if (atWarWithEachOther) B.bond = clamp(B.bond - 2 * dt, 0, 100);
  B.standing = Math.round((S.relations[L.id].opinion + L.relations[S.id].opinion) / 2);
  let inter = 10;
  if (hasTreaty(state, S.id, L.id, 'trade')) inter += 20;
  if (state.tradeRoutes.some((r) => !r.disrupted && r.path.some((p) => state.provinces[p].owner === S.id) && r.path.some((p) => state.provinces[p].owner === L.id))) inter += 15;
  inter += B.projects.filter((p) => p.done).length * 8;
  B.interdependence = clamp(approach(B.interdependence, inter, 0.05 * dt), 0, 100);
  // the bond slowly fades without contact
  if (exchange === 0) B.bond = clamp(B.bond - 0.15 * dt, 0, 100);

  // joint projects
  for (const pr of B.projects) {
    if (pr.done) continue;
    if (pr.paid.saud + pr.paid.lina >= pr.cost) {
      pr.done = true;
      completeProject(state, pr);
    }
  }
  // federation and union: a war on one is a war on both
  if (hasTreaty(state, S.id, L.id, 'union') || hasTreaty(state, S.id, L.id, 'federation')) {
    for (const w of state.wars) {
      if (w.ended) continue;
      for (const [x, y] of [
        [S.id, L.id],
        [L.id, S.id],
      ]) {
        if (w.defenders.includes(x) && !w.defenders.includes(y) && !w.attackers.includes(y) && state.factions[y].alive && state.factions[y].status !== 'exile') {
          w.defenders.push(y);
          addEvent(state, 'war.joined', [y, ...w.attackers], 'public', { war: w.id, ally: y, side: 'defenders', union: true });
        }
      }
    }
  }
  // shared victories (both crowns' troops in the same winning battle)
  for (const evId of state.transient?.battles ?? []) {
    const ev = state.events.find((e) => e.id === evId);
    if (!ev) continue;
    const winnerSide = ev.data.winner;
    if ((winnerSide === S.id || winnerSide === L.id) && warsOf(state, S.id).some((w) => (w.attackers.includes(S.id) && w.attackers.includes(L.id)) || (w.defenders.includes(S.id) && w.defenders.includes(L.id)))) {
      const both = state.armies.filter((a) => a.location === ev.data.prov && (a.faction === S.id || a.faction === L.id));
      if (new Set(both.map((a) => a.faction)).size === 2) {
        B.sharedVictories++;
        B.bond = clamp(B.bond + 4, 0, 100);
        B.trust = clamp(B.trust + 4, 0, 100);
        moment(state, 'sharedVictory', `قاتل جند السُّهى والزُّهرة كتفًا إلى كتف في ${state.provinces[ev.data.prov].settlement.name}، وانتصروا معًا.`, 'victory');
      }
    }
  }
  // a difficult conversation after a refusal in a moment of need
  for (const s of ['saud', 'lina'] as Seat[]) {
    if (B.refusals[s] > 0 && rng.chance(0.5)) {
      const other = otherSeat(s);
      moment(state, 'difficult', `وصلت رسالة جافة من ${state.players[other].title}: «طلبنا فلم نجد». بين العرشين الآن كلام لم يُقل بعد.`, undefined);
      B.bond = clamp(B.bond - 5, 0, 100);
      B.refusals[s] = 0;
    }
  }
  // a quiet moment, rare and earned
  const ra = charById(state, S.ruler);
  const rl = charById(state, L.ruler);
  if (
    ra && rl && ra.alive && rl.alive && B.bond >= 75 && B.trust >= 65 && (allied || hasTreaty(state, S.id, L.id, 'marriage')) &&
    state.day - B.lastMomentDay > DAYS_PER_YEAR && !atWarWithEachOther && rng.chance(0.12 * dt)
  ) {
    const lines = [
      'في ليلة صافية على أسوار الحدود، وقف العرشان بلا حاشية. تحدثا عن الممالك قليلًا، وعن أنفسهما أكثر. قبل الفجر عاد كل منهما إلى مملكته، وفي الطريق كان الحرس يلاحظون أن الملك لم يكفّ عن الابتسام.',
      'في موسم المطر التقى الموكبان صدفة عند البئر القديمة. أمرا الحاشية بالابتعاد، وجلسا على حجر واحد حتى غابت الشمس. لم يُكتب في الحوليات ما قيل، وكُتب أن الطريق إلى العاصمتين بدا أقصر بعدها.',
      'بعث أحدهما للآخر غصن ياسمين من حدائق القصر مع رسالة من سطر واحد. حين وصل الرد، أغلق العرش باب المجلس ساعة كاملة.',
    ];
    moment(state, 'tender', rng.pick(lines), 'celebration');
    B.bond = clamp(B.bond + 3, 0, 100);
  }
  // summit expires after two months
  if (B.summit && state.day - B.summit.day > 60) B.summit = undefined;
}

function completeProject(state: GameState, pr: JointProject) {
  const S = state.factions[state.players.saud.faction];
  const L = state.factions[state.players.lina.faction];
  const info = PROJECT_INFO[pr.kind];
  for (const f of [S, L]) {
    if (!f.alive) continue;
    const cap = state.provinces[f.capital];
    const own = state.provinces.filter((p) => p.owner === f.id);
    switch (pr.kind) {
      case 'tradeRoad':
        for (const p of own) p.buildings.road = Math.min(3, p.buildings.road + 1);
        f.merchantConfidence = clamp(f.merchantConfidence + 8, 0, 100);
        break;
      case 'borderFortress': {
        const other = f.id === S.id ? L.id : S.id;
        const border = own.filter((p) => p.neighbors.some((n) => state.provinces[n].owner !== f.id && state.provinces[n].owner !== other && state.provinces[n].owner >= 0));
        for (const p of border.slice(0, 2)) p.buildings.walls = Math.min(4, p.buildings.walls + 1);
        break;
      }
      case 'granaryNetwork':
        cap.buildings.granary = Math.min(3, cap.buildings.granary + 1);
        f.granary += popTotal(cap) * 0.5;
        break;
      case 'academy':
        cap.buildings.madrasa = Math.min(3, cap.buildings.madrasa + 1);
        f.groups.scholars.loyalty = clamp(f.groups.scholars.loyalty + 10, 0, 100);
        break;
      case 'canal': {
        const best = own.filter((p) => p.terrain !== 'mountains' && p.terrain !== 'desert').sort((a, b) => popTotal(b) - popTotal(a)).slice(0, 2);
        for (const p of best) p.buildings.irrigation = Math.min(3, p.buildings.irrigation + 1);
        break;
      }
      case 'navalYard':
        f.fleet.ships += 6;
        break;
    }
  }
  state.bilateral.bond = clamp(state.bilateral.bond + 4, 0, 100);
  moment(state, 'project', `اكتمل ${info.ar}. ${info.desc}. حضر العرشان التدشين معًا.`, 'celebration');
}

export { credit, ageOf, rngNoop };
function rngNoop() {}
