// Validation of everything a client may send. Nothing reaches the simulation
// without passing these schemas (and then the simulation's own feasibility checks).

import { z } from 'zod';
import { ACTIVITY_KINDS, AMBITION_KINDS, BUILDINGS, CUSTOM_CATEGORIES, CUSTOM_KINDS, CUSTOM_OPS, CUSTOM_SCALES, EFFECT_TARGETS, GROUPS, MYSTERY_METHODS, PORTFOLIOS, UNIT_TYPES } from '../sim/types';

const id = z.number().int().min(0).max(10_000_000);
const money = z.number().finite().min(0).max(10_000_000);
const rate = z.number().finite().min(0).max(1);
const seat = z.enum(['saud', 'lina']);

const peaceTerms = z.object({
  cede: z.array(id).max(12),
  reparations: money,
  tribute: money,
  tributeMonths: z.number().int().min(0).max(600),
  white: z.boolean(),
  tributary: z.boolean(),
});

const shortText = (n: number) => z.string().max(n);
export const customSpecSchema = z.object({
  name: shortText(60),
  kind: z.enum(CUSTOM_KINDS),
  category: z.enum(CUSTOM_CATEGORIES),
  scale: z.enum(CUSTOM_SCALES),
  location: id,
  purpose: shortText(300).default(''),
  effects: z.array(z.object({ target: z.enum(EFFECT_TARGETS), group: z.enum(GROUPS).optional(), building: z.enum(BUILDINGS).optional() })).max(3),
  reactions: z.array(z.object({ group: z.enum(GROUPS), sign: z.union([z.literal(1), z.literal(-1)]) })).max(3).default([]),
  phased: z.boolean().default(false),
  partner: z.enum(['saud', 'lina']).nullable().optional(),
  share: z.number().min(0.3).max(0.7).optional(),
  director: id.optional(),
  notes: z.object({ benefits: z.array(shortText(160)).max(5).optional(), drawbacks: z.array(shortText(160)).max(5).optional(), risks: z.array(shortText(160)).max(5).optional(), milestones: z.array(shortText(160)).max(5).optional() }).optional(),
});

export const actionSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('setTax'), kind: z.enum(['land', 'trade', 'poll', 'nobles']), rate }),
  z.object({ t: z.literal('setSpending'), kind: z.enum(['court', 'welfare', 'education', 'maintenance', 'officialPay', 'militaryPay', 'intel']), level: z.number().finite().min(0).max(2) }),
  z.object({ t: z.literal('setPolicy'), key: z.enum(['granaryRelief', 'priceControls', 'conscription', 'merchantCharter', 'landReform', 'religiousPatronage', 'openBorders', 'rationing']), value: z.union([z.boolean(), z.enum(['volunteer', 'levy', 'heavy'])]) }),
  z.object({ t: z.literal('loan'), lender: z.union([z.literal('merchants'), id]), amount: money, months: z.number().int().min(1).max(120) }),
  z.object({ t: z.literal('repay'), loanId: id, amount: money }),
  z.object({ t: z.literal('debase'), amount: money }),
  z.object({ t: z.literal('importFood'), amount: money }),
  z.object({ t: z.literal('buyGrain'), amount: money }),
  z.object({ t: z.literal('releaseGrain'), amount: money, province: id.optional() }),
  z.object({ t: z.literal('build'), province: id, building: z.enum(BUILDINGS) }),
  z.object({ t: z.literal('recruit'), province: id, unit: z.enum(UNIT_TYPES), count: z.number().int().min(1).max(100_000), armyId: id.optional() }),
  z.object({ t: z.literal('disband'), armyId: id, unit: z.enum(UNIT_TYPES), count: z.number().int().min(1).max(200_000) }),
  z.object({ t: z.literal('move'), armyId: id, target: id }),
  z.object({ t: z.literal('stance'), armyId: id, stance: z.enum(['defend', 'siege', 'raid', 'hold', 'assault']) }),
  z.object({ t: z.literal('mobilize'), armyId: id, on: z.boolean() }),
  z.object({ t: z.literal('drill'), armyId: id }),
  z.object({ t: z.literal('payArrears'), amount: money }),
  z.object({ t: z.literal('splitArmy'), armyId: id, share: z.number().min(0.1).max(0.9) }),
  z.object({ t: z.literal('mergeArmies'), a: id, b: id }),
  z.object({ t: z.literal('setCommander'), armyId: id, char: id }),
  z.object({ t: z.literal('buildShips'), count: z.number().int().min(1).max(200) }),
  z.object({ t: z.literal('appoint'), office: z.enum(PORTFOLIOS), char: id }),
  z.object({ t: z.literal('dismiss'), office: z.enum(PORTFOLIOS) }),
  z.object({ t: z.literal('reward'), char: id, amount: money }),
  z.object({ t: z.literal('investigate'), char: id }),
  z.object({ t: z.literal('imprison'), char: id }),
  z.object({ t: z.literal('release'), char: id }),
  z.object({ t: z.literal('exile'), char: id }),
  z.object({ t: z.literal('execute'), char: id }),
  z.object({ t: z.literal('concede'), char: id, promise: z.enum(['councilSeat', 'lowerTax', 'land', 'office']) }),
  z.object({ t: z.literal('celebrate'), kind: z.enum(['festival', 'feast', 'tournament']) }),
  z.object({
    t: z.literal('propose'),
    to: id,
    ptype: z.enum(['alliance', 'defensive', 'trade', 'nonaggression', 'peace', 'tributary', 'cedeProvince', 'mediation', 'loan', 'marriage', 'federation', 'union', 'jointCommand', 'jointProject', 'secretPact', 'breakUnion']),
    terms: peaceTerms.optional(),
    amount: money.optional(),
    months: z.number().int().min(1).max(120).optional(),
    rate: rate.optional(),
    province: id.optional(),
    project: z.enum(['tradeRoad', 'borderFortress', 'granaryNetwork', 'academy', 'canal', 'navalYard']).optional(),
    secret: z.boolean().optional(),
    warId: id.optional(),
    note: z.string().max(600).optional(),
    concedes: z.enum(['from', 'to']).optional(),
  }),
  z.object({ t: z.literal('respond'), proposalId: id, accept: z.boolean() }),
  z.object({ t: z.literal('declareWar'), target: id, goal: z.enum(['conquest', 'tribute', 'subjugate', 'restore', 'independence', 'humiliate']), provinces: z.array(id).max(6).optional() }),
  z.object({ t: z.literal('breakTreaty'), treatyId: id }),
  z.object({ t: z.literal('gift'), to: id, amount: money }),
  z.object({ t: z.literal('embargo'), target: id, on: z.boolean() }),
  z.object({ t: z.literal('denounce'), target: id }),
  z.object({ t: z.literal('envoy'), target: id }),
  z.object({ t: z.literal('demand'), target: id, province: id.optional(), tribute: money.optional() }),
  z.object({ t: z.literal('spy'), target: id, kind: z.enum(['network', 'sabotage', 'incite', 'counter', 'steal']), agents: z.number().int().min(1).max(10) }),
  z.object({ t: z.literal('recallSpies'), missionId: id }),
  z.object({ t: z.literal('transfer'), to: seat, gold: money.optional(), food: money.optional(), armyId: id.optional() }),
  z.object({ t: z.literal('aid'), to: seat, gold: money, food: money }),
  z.object({ t: z.literal('decide'), decisionId: id, option: z.string().max(40), custom: z.string().max(2000).optional() }),
  z.object({ t: z.literal('restore'), amount: money }),
  z.object({ t: z.literal('jointArmy'), armyId: id, on: z.boolean() }),
  z.object({ t: z.literal('fundProject'), projectId: id, amount: money }),
  z.object({ t: z.literal('abdicate') }),
  z.object({ t: z.literal('seekRefuge'), host: id }),
  z.object({ t: z.literal('shareIntel'), reportId: id }),
  z.object({ t: z.literal('summit'), agenda: z.string().max(300) }),
  z.object({ t: z.literal('setPace'), pace: z.enum(['month', 'fortnight']) }),
  // royal creations: the design only; the simulation computes every number again when it runs
  z.object({ t: z.literal('customFound'), spec: customSpecSchema }),
  z.object({ t: z.literal('customManage'), id, op: z.enum(CUSTOM_OPS), level: z.number().finite().min(0).max(2).optional(), name: z.string().max(60).optional(), province: id.optional(), char: id.optional() }),
  z.object({ t: z.literal('customApprove'), id, accept: z.boolean() }),
  // 3.0: shared adventures, mysteries, ambitions, generals, standing policies
  z.object({ t: z.literal('activityPropose'), kind: z.enum(ACTIVITY_KINDS), place: id.optional(), scale: z.enum(['modest', 'grand']).optional(), note: z.string().max(300).optional() }),
  z.object({ t: z.literal('activityRespond'), id, accept: z.boolean() }),
  z.object({ t: z.literal('activityChoice'), id, choice: z.string().regex(/^[a-z]{2,20}$/) }),
  z.object({ t: z.literal('mysteryInvestigate'), id, method: z.enum(MYSTERY_METHODS), suspect: id.optional() }),
  z.object({ t: z.literal('mysteryAccuse'), id, suspect: id }),
  z.object({ t: z.literal('mysteryClose'), id }),
  z.object({ t: z.literal('ambitionSet'), text: z.string().trim().min(2).max(200), kind: z.enum(AMBITION_KINDS), shared: z.boolean().optional() }),
  z.object({ t: z.literal('ambitionDrop'), id }),
  z.object({ t: z.literal('delegate'), armyId: id, on: z.boolean() }),
  z.object({ t: z.literal('mentor'), char: id }),
  z.object({
    t: z.literal('setStanding'),
    policy: z.object({
      reserve: money.optional(), payArmy: money.optional(), foodBelow: z.number().finite().min(0).max(24).optional(), foodBudget: money.optional(),
      continueWorks: z.boolean().optional(), keepTreaties: z.boolean().optional(), reportSuspicious: z.boolean().optional(),
    }).strict(),
  }),
]);

const emblem = z
  .object({
    shape: z.enum(['crescent', 'star', 'falcon', 'palm', 'sword', 'lion', 'tower', 'rose', 'sun', 'horse', 'ship', 'key', 'crown', 'scales', 'book', 'mountain', 'wheat', 'crossedSwords']).optional(),
    field: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    division: z.enum(['plain', 'bend', 'chief', 'pale', 'border', 'chevron', 'quartered', 'saltire', 'fess']).optional(),
  })
  .strict();

export const setupSchema = z
  .object({
    kingdomName: z.string().trim().max(40).optional(),
    capitalName: z.string().trim().max(30).optional(),
    dynastyName: z.string().trim().max(30).optional(),
    government: z.enum(['central', 'shura', 'mercantile', 'tribal', 'justice', 'pious']).optional(),
    emblem: emblem.optional(),
  })
  .strict();

export const settingsSchema = z
  .object({
    difficulty: z.enum(['story', 'sovereign', 'merciless', 'iron']),
    solo: z.boolean(),
    autoAdvanceMinutes: z.number().int().min(0).max(24 * 60),
    maxYears: z.number().int().min(1).max(80),
    turnLength: z.enum(['month', 'fortnight']).default('month'),
  })
  .strict();

const oid = z.string().regex(/^[A-Za-z0-9_-]{6,64}$/);

export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('setup'), setup: setupSchema }),
  z.object({ type: z.literal('setEmblem'), emblem: emblem.required() }).strict(),
  z.object({ type: z.literal('settings'), settings: settingsSchema }),
  z.object({ type: z.literal('lobbyReady'), ready: z.boolean() }),
  z.object({ type: z.literal('order'), oid, action: actionSchema }),
  z.object({ type: z.literal('cancel'), oid }),
  z.object({ type: z.literal('command'), rid: oid, text: z.string().min(1).max(2000), activityId: id.optional() }),
  z.object({ type: z.literal('decideCustom'), rid: oid, decisionId: id, text: z.string().min(1).max(2000) }),
  z.object({ type: z.literal('ready'), ready: z.boolean(), turn: z.number().int() }),
  z.object({ type: z.literal('letter'), cid: oid, text: z.string().min(1).max(4000), kind: z.enum(['letter', 'meeting']).default('letter') }),
  z.object({ type: z.literal('read'), letters: z.array(id).max(200).default([]), inbox: z.array(id).max(200).default([]) }),
  z.object({ type: z.literal('autoAdvance'), on: z.boolean() }),
  z.object({ type: z.literal('rewind'), op: z.enum(['request', 'consent', 'cancel']) }),
  z.object({ type: z.literal('ping'), t: z.number().optional() }),
  // AI court (never changes the game; proposals still need the ruler's confirmation)
  z.object({ type: z.literal('ai'), rid: oid, persona: z.string().regex(/^(scribe|char:\d{1,7}|monarch:\d{1,4})$/), text: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal('aiThread'), persona: z.string().regex(/^(scribe|council|historian|summit|char:\d{1,7}|monarch:\d{1,4})$/) }),
  z.object({ type: z.literal('aiCouncil'), rid: oid, topic: z.string().trim().max(1000).default('') }),
  z.object({ type: z.literal('aiNarrate'), rid: oid }),
  z.object({ type: z.literal('aiSummit'), rid: oid, text: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal('customPlan'), rid: oid, spec: customSpecSchema }),
  z.object({ type: z.literal('chapters'), before: z.number().int().min(0).max(100_000).optional() }),
  z.object({ type: z.literal('chapterProse'), rid: oid, turn: z.number().int().min(0).max(100_000) }),
  // 3.0: peaceful fast-forward, only with both crowns' consent
  z.object({ type: z.literal('ff'), op: z.enum(['request', 'consent', 'cancel']), months: z.number().int().min(2).max(6).optional() }),
]);

export type ClientMessage = z.infer<typeof clientMessage>;
