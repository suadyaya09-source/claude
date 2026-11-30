// Arabic free-text orders. A rule-based interpreter turns what the ruler writes
// into validated simulation actions; anything it cannot map, or that exceeds
// the realm's real capacity, is explained rather than granted.

import type { Action, Building, Decision, GameState, PeaceTerms, Portfolio, Seat, UnitType } from './types';
import { BUILDINGS } from './types';
import { BUILDING_INFO } from './constants';
import { num } from './util';

export interface Interpretation {
  actions: Action[];
  understood: string[];
  rejected: string[];
}

export function normalizeAr(s: string): string {
  return s
    .replace(/[ً-ْـ]/g, '') // tashkeel & tatweel
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/٬|،/g, ',')
    .replace(/٪/g, '%')
    .replace(/\s+/g, ' ')
    .trim();
}

const UNIT_WORDS_NUM: Record<string, number> = {
  واحد: 1, واحده: 1, اثنين: 2, اثنان: 2, ثلاث: 3, ثلاثه: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7,
  ثمان: 8, ثماني: 8, ثمانيه: 8, تسع: 9, تسعه: 9, عشر: 10, عشره: 10, عشرين: 20, عشرون: 20, ثلاثين: 30, اربعين: 40, خمسين: 50,
};
const SCALE_WORDS: Record<string, number> = {
  مايه: 100, ميه: 100, مايتين: 200, ميتين: 200, ميتي: 200, ميتان: 200, مايتي: 200,
  الف: 1000, الفا: 1000, الفي: 2000, الفين: 2000, الفان: 2000, الاف: 1000, الوف: 1000,
};

function numbers(s: string): number[] {
  const out: number[] = [];
  const re = /(\d[\d,.]*)\s*(الف|الاف|آلاف)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    let v = parseFloat(m[1].replace(/,/g, ''));
    if (m[2]) v *= 1000;
    if (Number.isFinite(v)) out.push(v);
  }
  if (out.length) return out;
  // number words: "ثلاثه الاف", "الفي", "خمسمايه", "مئتي"
  const words = s.split(' ');
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/^و/, '');
    const compound = w.match(/^(ثلاث|اربع|خمس|ست|سبع|ثمان|تسع)(مايه|ميه)$/);
    if (compound) {
      out.push((UNIT_WORDS_NUM[compound[1]] ?? 1) * 100);
      continue;
    }
    if (UNIT_WORDS_NUM[w] !== undefined) {
      const nxt = words[i + 1]?.replace(/^و/, '');
      if (nxt && (nxt === 'الاف' || nxt === 'الف' || nxt === 'الوف')) {
        out.push(UNIT_WORDS_NUM[w] * 1000);
        i++;
      } else if (nxt && (nxt === 'مايه' || nxt === 'ميه')) {
        out.push(UNIT_WORDS_NUM[w] * 100);
        i++;
      } else out.push(UNIT_WORDS_NUM[w]);
      continue;
    }
    if (SCALE_WORDS[w] !== undefined) out.push(SCALE_WORDS[w]);
  }
  return out;
}

function percent(s: string): number | undefined {
  const m = s.match(/(\d+(?:\.\d+)?)\s*%/) ?? s.match(/(\d+(?:\.\d+)?)\s*(بالمئه|بالمايه|في المايه|في المئه)/);
  return m ? parseFloat(m[1]) / 100 : undefined;
}

const UNIT_WORDS: [RegExp, UnitType][] = [
  [/فارس|فرسان|خياله|خيل/, 'cavalry'],
  [/رام|رماه|نبال|قواس/, 'archers'],
  [/حرس|صفوه/, 'guards'],
  [/منجنيق|حصار|مجانيق/, 'siege'],
  [/طلايع|كشاف|استطلاع|عيون/, 'scouts'],
  [/مشاه|راجل|جندي|جنود|مقاتل/, 'infantry'],
];

const BUILD_WORDS: [RegExp, Building][] = [
  [/ري|قنوات/, 'irrigation'],
  [/اهراء|مخازن|صوامع/, 'granary'],
  [/سوق/, 'market'],
  [/خان|قافله/, 'caravanserai'],
  [/طريق|طرق/, 'road'],
  [/سور|اسوار|حصن|قلعه/, 'walls'],
  [/ميناء|مرفا/, 'port'],
  [/مدرسه|مدارس/, 'madrasa'],
  [/بيمارستان|مستشفي|دار شفاء/, 'hospital'],
  [/قناه مياه|سقايه/, 'aqueduct'],
  [/ثكنه|ثكنات|معسكر/, 'barracks'],
  [/ورش|دار صناعه|مصانع/, 'workshop'],
];

const OFFICE_WORDS: [RegExp, Portfolio][] = [
  [/المال|الماليه|الخزينه/, 'finance'],
  [/الحرب|الجيش|الدفاع/, 'military'],
  [/الخارجيه|السفراء/, 'foreign'],
  [/الخبر|الاستخبارات|العيون/, 'intelligence'],
  [/القضاء|العدل/, 'justice'],
  [/الزراعه/, 'agriculture'],
  [/العمران|الاشغال/, 'infrastructure'],
  [/الرعايه|الحسبه|المحتسب/, 'welfare'],
];

function findProvince(state: GameState, s: string): number | undefined {
  let best: { id: number; len: number } | undefined;
  for (const p of state.provinces) {
    if (p.terrain === 'sea') continue;
    for (const nm of [p.settlement.name, p.name]) {
      const n = normalizeAr(nm).replace(/^ال/, '');
      if (n.length >= 3 && s.includes(n) && (!best || n.length > best.len)) best = { id: p.id, len: n.length };
    }
  }
  return best?.id;
}

function findFaction(state: GameState, s: string, me: number): number | undefined {
  let best: { id: number; len: number } | undefined;
  for (const f of state.factions) {
    if (f.id === me || !f.alive) continue;
    for (const nm of [f.name, f.short]) {
      const n = normalizeAr(nm).replace(/^ال/, '');
      if (n.length >= 3 && s.includes(n) && (!best || n.length > best.len)) best = { id: f.id, len: n.length };
    }
  }
  if (best) return best.id;
  if (/سعود/.test(s)) return state.players.saud.faction !== me ? state.players.saud.faction : undefined;
  if (/لينا/.test(s)) return state.players.lina.faction !== me ? state.players.lina.faction : undefined;
  return undefined;
}

function findChar(state: GameState, s: string, fid: number): number | undefined {
  for (const c of state.characters) {
    if (!c.alive || c.faction !== fid) continue;
    const n = normalizeAr(c.name);
    if (n.length >= 3 && s.includes(n)) return c.id;
  }
  return undefined;
}

/** Split a paragraph into clauses joined by "و" / "ثم" / punctuation. */
function clauses(s: string): string[] {
  return s
    .split(/[.!؟?\n;]|\sثم\s|\sكما\s|\sوايضا\s/)
    .flatMap((x) => x.split(/\s(?=و(?:ارفع|اخفض|خفض|زد|جند|حرك|ارسل|اعلن|ابن|شيد|اقترض|استورد|افتح|عين|اعزل|حقق|اسجن|اعرض|اعقد|اقم|قلل|اطلب|اشتر)\S*)/))
    .map((x) => x.replace(/^و/, '').trim())
    .filter((x) => x.length > 1);
}

export function interpretCommand(state: GameState, seat: Seat, text: string): Interpretation {
  const fid = state.players[seat].faction;
  const f = state.factions[fid];
  const res: Interpretation = { actions: [], understood: [], rejected: [] };
  const all = normalizeAr(text);
  if (/(اهزم|اسحق|اقضي|ادمر|احتل).*(كل|جميع)\s*(الممالك|الدول|العالم)|اربح الحرب فورا|اجعلني اغني|اضف (ذهب|مال) الي الخزينه/.test(all)) {
    res.rejected.push('لا يملك أي مرسوم أن يصنع النصر أو الذهب من العدم. يمكنك أن تأمر بالتجنيد أو الحرب أو الاقتراض أو الضرائب، والعالم يقرر النتيجة.');
    return res;
  }
  for (const c of clauses(all)) {
    const n = numbers(c);
    const pc = percent(c);
    // taxes
    if (/ضريب|خراج|مكوس|مكس|جبايه|رسوم/.test(c) && /(ارفع|زد|زياده|اخفض|خفض|قلل|ضع|اجعل|حدد|الغ)/.test(c)) {
      const kind = /مكوس|مكس|تجار|رسوم/.test(c) ? 'trade' : /روس|راس/.test(c) ? 'poll' : /اعيان|نبلاء/.test(c) ? 'nobles' : 'land';
      const cur = f.taxes[kind];
      let rate = pc ?? (n.length && n[0] <= 60 ? n[0] / 100 : undefined);
      if (rate === undefined) rate = /(ارفع|زد|زياده)/.test(c) ? cur + 0.02 : /الغ/.test(c) ? 0 : Math.max(0, cur - 0.02);
      res.actions.push({ t: 'setTax', kind, rate });
      res.understood.push(`ضبط ${kind === 'land' ? 'الخراج' : kind === 'trade' ? 'المكوس' : kind === 'poll' ? 'ضريبة الرؤوس' : 'إسهام الأعيان'} على ${num(rate * 100)}٪`);
      continue;
    }
    if (/(اقترض|استدن|قرض|استلف)/.test(c)) {
      const amount = n[0];
      if (!amount) {
        res.rejected.push('كم نقترض؟ اذكر المبلغ بالدنانير.');
        continue;
      }
      const months = c.match(/(\d+)\s*(شهر|اشهر)/) ? Number(c.match(/(\d+)\s*(شهر|اشهر)/)![1]) : c.match(/(\d+)\s*(سنه|سنوات|عام|اعوام)/) ? Number(c.match(/(\d+)\s*(سنه|سنوات|عام|اعوام)/)![1]) * 12 : 24;
      res.actions.push({ t: 'loan', lender: 'merchants', amount, months });
      res.understood.push(`اقتراض ${num(amount)} دينار من بيوت المال لمدة ${num(months)} شهرًا`);
      continue;
    }
    if (/(جند|اجمع|حشد|جيش لي|اجند|تجنيد)/.test(c) && n.length) {
      const unit = UNIT_WORDS.find(([re]) => re.test(c))?.[1] ?? 'infantry';
      const prov = findProvince(state, c) ?? f.capital;
      res.actions.push({ t: 'recruit', province: prov, unit, count: n[0] });
      res.understood.push(`تجنيد ${num(n[0])} في ${state.provinces[prov].settlement.name}`);
      continue;
    }
    if (/(سرح|حل الجيش|تسريح)/.test(c)) {
      const army = state.armies.find((a) => a.faction === fid);
      if (!army) {
        res.rejected.push('لا جيش لدينا لنسرّحه.');
        continue;
      }
      const unit = UNIT_WORDS.find(([re]) => re.test(c))?.[1] ?? 'infantry';
      res.actions.push({ t: 'disband', armyId: army.id, unit, count: n[0] ?? Math.round(army.units[unit] * 0.25) });
      res.understood.push(`تسريح من ${army.name}`);
      continue;
    }
    if (/(حرك|سير|ارسل|ادفع|زحف|توجه).*(جيش|الجيوش|القوات|العسكر)/.test(c) || /(جيش|القوات).*(الي|نحو|باتجاه)/.test(c)) {
      const target = findProvince(state, c);
      const armies = state.armies.filter((a) => a.faction === fid);
      const named = armies.find((a) => c.includes(normalizeAr(a.name).replace(/^جيش\s*/, '')));
      const army = named ?? armies.sort((a, b) => Object.values(b.units).reduce((x, y) => x + y, 0) - Object.values(a.units).reduce((x, y) => x + y, 0))[0];
      if (target === undefined) {
        res.rejected.push('لم أتعرف على الوجهة. اذكر اسم المدينة أو الإقليم كما يظهر على الخريطة.');
        continue;
      }
      if (!army) {
        res.rejected.push('لا جيش لدينا.');
        continue;
      }
      res.actions.push({ t: 'move', armyId: army.id, target });
      if (/اقتحم|اقتحام/.test(c)) res.actions.push({ t: 'stance', armyId: army.id, stance: 'assault' });
      res.understood.push(`تحريك ${army.name} نحو ${state.provinces[target].settlement.name}`);
      continue;
    }
    if (/اعلن الحرب|حاربوا|الحرب علي|اغزو|اغز /.test(c)) {
      const t = findFaction(state, c, fid);
      if (t === undefined) {
        res.rejected.push('على من نعلن الحرب؟ لم أتعرف على اسم المملكة.');
        continue;
      }
      res.actions.push({ t: 'declareWar', target: t, goal: 'conquest' });
      res.understood.push(`إعلان الحرب على ${state.factions[t].name}`);
      continue;
    }
    if (/(صلح|هدنه|سلام)/.test(c)) {
      const t = findFaction(state, c, fid);
      const war = state.wars.find((w) => !w.ended && (w.attackers.includes(fid) || w.defenders.includes(fid)) && (t === undefined || w.attackers.includes(t) || w.defenders.includes(t)));
      if (!war) {
        res.rejected.push('لا حرب قائمة نطلب فيها الصلح.');
        continue;
      }
      const enemy = t ?? (war.attackers.includes(fid) ? war.defenders[0] : war.attackers[0]);
      const terms: PeaceTerms = { cede: [], reparations: 0, tribute: 0, tributeMonths: 0, white: true, tributary: false };
      res.actions.push({ t: 'propose', to: enemy, ptype: 'peace', warId: war.id, terms, concedes: 'from' });
      res.understood.push(`عرض صلح أبيض على ${state.factions[enemy].name}`);
      continue;
    }
    if (/(حلف|تحالف|معاهده|اتفاق)/.test(c) && /(اعرض|اقترح|اطلب|وقع|ابرم|اعقد|عقد|انشي)/.test(c)) {
      const t = findFaction(state, c, fid);
      if (t === undefined) {
        res.rejected.push('مع من نعقد المعاهدة؟');
        continue;
      }
      const ptype = /تجار/.test(c) ? 'trade' : /دفاع/.test(c) ? 'defensive' : /عدم اعتداء/.test(c) ? 'nonaggression' : /اتحاد/.test(c) ? 'union' : /التاجين|فدرال/.test(c) ? 'federation' : 'alliance';
      res.actions.push({ t: 'propose', to: t, ptype, secret: /سري/.test(c) });
      res.understood.push(`عرض ${ptype === 'trade' ? 'اتفاق تجاري' : ptype === 'defensive' ? 'حلف دفاعي' : 'حلف'} على ${state.factions[t].name}`);
      continue;
    }
    if (/(ارسل|اعط|حول|اهد|هديه|معونه|اغث)/.test(c) && (n.length || /معونه|اغث/.test(c))) {
      const t = findFaction(state, c, fid);
      const other = seat === 'saud' ? 'lina' : 'saud';
      const toPartner = t === state.players[other].faction || /سعود|لينا|الملكه|الملك/.test(c);
      const food = /(قمح|حبوب|غذاء|طعام|ميره)/.test(c);
      if (toPartner) {
        if (/معونه|اغث/.test(c)) res.actions.push({ t: 'aid', to: other, gold: food ? 0 : n[0] ?? Math.round(f.treasury * 0.1), food: food ? n[0] ?? Math.round(f.granary * 0.2) : 0 });
        else res.actions.push({ t: 'transfer', to: other, gold: food ? 0 : n[0], food: food ? n[0] : 0 });
        res.understood.push(`إرسال ${n[0] !== undefined ? num(n[0]) : ''} ${food ? 'حصة غذاء' : 'دينار'} إلى ${state.players[other].title}`);
      } else if (t !== undefined) {
        res.actions.push({ t: 'gift', to: t, amount: n[0] });
        res.understood.push(`هدية ${num(n[0] ?? 0)} دينار إلى ${state.factions[t].name}`);
      } else res.rejected.push('إلى من نرسل؟');
      continue;
    }
    if (/(ابن|شيد|انشي|اقم|عمر)/.test(c) && !/(احتفال|عيد|وليمه)/.test(c)) {
      const b = BUILD_WORDS.find(([re]) => re.test(c))?.[1];
      const prov = findProvince(state, c) ?? f.capital;
      if (!b) {
        res.rejected.push('ماذا نبني؟ (سوق، أسوار، مدرسة، قنوات ري، أهراء، طرق، ميناء، بيمارستان…)');
        continue;
      }
      res.actions.push({ t: 'build', province: prov, building: b });
      res.understood.push(`بناء ${BUILDING_INFO[b].ar} في ${state.provinces[prov].settlement.name}`);
      continue;
    }
    if (/(استورد|اشتر).*(قمح|حبوب|غذاء|طعام)/.test(c)) {
      const amount = n[0] ?? Math.round(f.treasury * 0.15);
      res.actions.push(/استورد/.test(c) ? { t: 'importFood', amount } : { t: 'buyGrain', amount });
      res.understood.push(`${/استورد/.test(c) ? 'استيراد' : 'شراء'} حبوب بقيمة ${num(amount)} دينار`);
      continue;
    }
    if (/(افتح|وزع).*(اهراء|المخزون|الحبوب)/.test(c)) {
      res.actions.push({ t: 'releaseGrain', amount: n[0] ?? Math.round(f.granary * 0.5) });
      res.understood.push('توزيع مخزون الأهراء');
      continue;
    }
    if (/(احتفال|عيد|وليمه|سباق)/.test(c)) {
      const kind = /وليمه/.test(c) ? 'feast' : /سباق|فروسيه/.test(c) ? 'tournament' : 'festival';
      res.actions.push({ t: 'celebrate', kind });
      res.understood.push('إقامة احتفال');
      continue;
    }
    if (/(عين|ولي)\s/.test(c)) {
      const ch = findChar(state, c, fid);
      const off = OFFICE_WORDS.find(([re]) => re.test(c))?.[1];
      if (ch === undefined || !off) {
        res.rejected.push('اذكر اسم الشخص والمنصب (مثلًا: عيّن فلانًا وزيرًا للمال).');
        continue;
      }
      res.actions.push({ t: 'appoint', office: off, char: ch });
      res.understood.push(`تعيين ${state.characters[ch].name}`);
      continue;
    }
    if (/(اعزل|اقل)\s/.test(c)) {
      const off = OFFICE_WORDS.find(([re]) => re.test(c))?.[1];
      if (!off) {
        res.rejected.push('أي منصب نُخلي؟');
        continue;
      }
      res.actions.push({ t: 'dismiss', office: off });
      res.understood.push('عزل وزير');
      continue;
    }
    if (/(حقق|تحقيق|راقب)/.test(c)) {
      const ch = findChar(state, c, fid);
      if (ch === undefined) {
        res.rejected.push('مع من نحقق؟ اذكر الاسم.');
        continue;
      }
      res.actions.push({ t: 'investigate', char: ch });
      res.understood.push(`التحقيق مع ${state.characters[ch].name}`);
      continue;
    }
    if (/(اسجن|اعتقل|اقبض)/.test(c)) {
      const ch = findChar(state, c, fid);
      if (ch === undefined) {
        res.rejected.push('من نعتقل؟');
        continue;
      }
      res.actions.push({ t: 'imprison', char: ch });
      res.understood.push(`اعتقال ${state.characters[ch].name}`);
      continue;
    }
    if (/(تسعير|سعر الحبوب)/.test(c)) {
      res.actions.push({ t: 'setPolicy', key: 'priceControls', value: !/(الغ|ارفع التسعير|اوقف)/.test(c) });
      res.understood.push('سياسة تسعير الحبوب');
      continue;
    }
    if (/تقنين/.test(c)) {
      res.actions.push({ t: 'setPolicy', key: 'rationing', value: !/(الغ|اوقف)/.test(c) });
      res.understood.push('التقنين');
      continue;
    }
    if (/(رواتب|اجور).*(جند|جيش)/.test(c)) {
      const up = /(ارفع|زد)/.test(c);
      res.actions.push({ t: 'setSpending', kind: 'militaryPay', level: up ? Math.min(1.5, f.spending.militaryPay + 0.2) : Math.max(0.5, f.spending.militaryPay - 0.2) });
      res.understood.push(up ? 'رفع رواتب الجند' : 'خفض رواتب الجند');
      continue;
    }
    if (/(عبي|تعبئه|استنفر)/.test(c)) {
      for (const a of state.armies.filter((x) => x.faction === fid)) res.actions.push({ t: 'mobilize', armyId: a.id, on: true });
      res.understood.push('تعبئة الجيوش');
      continue;
    }
    if (/(درب|تدريب)/.test(c)) {
      for (const a of state.armies.filter((x) => x.faction === fid)) res.actions.push({ t: 'drill', armyId: a.id });
      res.understood.push('تدريب الجيوش');
      continue;
    }
    if (/(حظر|قاطع)/.test(c)) {
      const t = findFaction(state, c, fid);
      if (t === undefined) {
        res.rejected.push('على من نفرض الحظر؟');
        continue;
      }
      res.actions.push({ t: 'embargo', target: t, on: !/(ارفع|الغ)/.test(c) });
      res.understood.push(`حظر تجاري على ${state.factions[t].name}`);
      continue;
    }
    if (/(سفير|سفاره)/.test(c)) {
      const t = findFaction(state, c, fid);
      if (t === undefined) {
        res.rejected.push('إلى أي بلاط نرسل السفير؟');
        continue;
      }
      res.actions.push({ t: 'envoy', target: t });
      res.understood.push(`سفارة إلى ${state.factions[t].name}`);
      continue;
    }
    if (/(جاسوس|جواسيس|عيون|عملاء)/.test(c)) {
      const t = findFaction(state, c, fid);
      if (t === undefined) {
        res.rejected.push('أين نزرع العيون؟');
        continue;
      }
      res.actions.push({ t: 'spy', target: t, kind: /تخريب/.test(c) ? 'sabotage' : /فتنه|اضطراب|تحريض/.test(c) ? 'incite' : /وثايق|سرقه/.test(c) ? 'steal' : 'network', agents: Math.min(10, n[0] ?? 2) });
      res.understood.push(`إرسال عملاء إلى ${state.factions[t].name}`);
      continue;
    }
    res.rejected.push(`لم يفهم الديوان: «${c}»`);
  }
  return res;
}

/** Map a custom written answer to a crisis onto the closest real option. */
export function interpretDecision(state: GameState, seat: Seat, d: Decision, text: string): { option: string | null; extra: Interpretation; note: string } {
  const s = normalizeAr(text);
  const SYN: Record<string, RegExp> = {
    reject: /(نرفض|ارفض|رفض|لا نتنازل|قاوم|عبي|حرب|السيف|لن نسلم)/,
    surrender: /(سلم|تنازل|اعطهم|نعطيهم|نتخلي)/,
    mediation: /(وسيط|وساطه|تحكيم|حكم)/,
    economic: /(جزيه|مال|اتفاق|تعويض|بديل|نعرض)/,
    import: /(استورد|اشتر|قوافل)/,
    granary: /(اهراء|مخزون|تقنين)/,
    requisition: /(صادر|مخازن الاعيان)/,
    market: /(السوق|التجار يتولون|لا نتدخل)/,
    quarantine: /(حجر|اغلق|عزل)/,
    physicians: /(اطباء|طبيب|بيمارستان|دواء)/,
    pray: /(دعاء|صلاه|استسقاء)/,
    investigate: /(تحقيق|حقق)/,
    dismiss: /(اعزل|عزل)/,
    ignore: /(تجاهل|اترك|لا شيء)/,
    pay: /(ادفع|سدد)/,
    renegotiate: /(فاوض|تفاوض|مهله|اجل)/,
    repudiate: /(لن ندفع|تنصل|باطل)/,
    honor: /(نفي|الوفاء|ندخل الحرب|نلبي)/,
    refuse: /(نعتذر|لن ندخل|لا ندخل)/,
    bailout: /(انقذ|انقاذ)/,
    fail: /(دعه يسقط|يسقط)/,
    seize: /(صادر|استولي)/,
    seat: /(مقعد|مجلس)/,
    gold: /(مال|عطايا|رشوه)/,
    arrest: /(اعتقل|اسجن)/,
    troops: /(سريه|جند|جيش)/,
  };
  let best: { id: string; score: number } | null = null;
  for (const o of d.options) {
    let score = 0;
    const syn = SYN[o.id];
    if (syn && syn.test(s)) score += 3;
    const words = normalizeAr(o.label + ' ' + o.desc).split(' ').filter((w) => w.length > 3);
    for (const w of words) if (s.includes(w)) score += 1;
    if (!best || score > best.score) best = { id: o.id, score };
  }
  const extra = interpretCommand(state, seat, text);
  extra.rejected = extra.rejected.filter((r) => !r.startsWith('لم يفهم'));
  if (!best || best.score < 2) return { option: null, extra, note: 'لم يستطع الديوان ربط ما كتبت بأي سبيل ممكن في هذه المسألة. اختر أحد السبل أو صِغ ردك بوضوح (نقبل، نرفض، نطلب وساطة، نعرض مالًا…).' };
  const opt = d.options.find((o) => o.id === best!.id)!;
  return { option: opt.id, extra, note: `فهم الديوان من ردك: «${opt.label}»${extra.actions.length ? `، مع أوامر إضافية: ${extra.understood.join('، ')}` : ''}.` };
}

export { BUILDINGS };
