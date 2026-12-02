// Authoritative game-state types. Everything the simulation knows lives here.
// Player-facing views are derived from this by view.ts and never expose
// hidden fields (AI plans, secrets, plots, RNG state, other kingdoms' exact data).

import type { RngState } from './rng';

export const STATE_VERSION = 5;

export type Seat = 'saud' | 'lina';
export const SEATS: Seat[] = ['saud', 'lina'];

export type Difficulty = 'story' | 'sovereign' | 'merciless' | 'iron';

export type Terrain =
  | 'sea'
  | 'plains'
  | 'valley'
  | 'desert'
  | 'steppe'
  | 'hills'
  | 'mountains'
  | 'oasis'
  | 'marsh';

export const KLASSES = ['farmers', 'artisans', 'merchants', 'nobles', 'clergy', 'scholars', 'officials'] as const;
export type Klass = (typeof KLASSES)[number];
export type PopByKlass = Record<Klass, number>;

/** Political estates whose loyalty the crown must manage. */
export const GROUPS = ['farmers', 'merchants', 'artisans', 'nobles', 'scholars', 'officials', 'clergy', 'soldiers'] as const;
export type Group = (typeof GROUPS)[number];

export const BUILDINGS = [
  'irrigation',
  'granary',
  'market',
  'caravanserai',
  'road',
  'walls',
  'port',
  'madrasa',
  'hospital',
  'aqueduct',
  'barracks',
  'workshop',
] as const;
export type Building = (typeof BUILDINGS)[number];

export const UNIT_TYPES = ['infantry', 'archers', 'cavalry', 'guards', 'siege', 'scouts'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];
export type Units = Record<UnitType, number>;

export const PORTFOLIOS = [
  'finance',
  'military',
  'foreign',
  'intelligence',
  'justice',
  'agriculture',
  'infrastructure',
  'welfare',
] as const;
export type Portfolio = (typeof PORTFOLIOS)[number];

export type FactionKind = 'empire' | 'sultanate' | 'kingdom' | 'emirate' | 'tribal' | 'citystate' | 'republic' | 'imamate';

export type Government = 'central' | 'shura' | 'mercantile' | 'tribal' | 'justice' | 'pious';

export type SuccessionLaw = 'primogeniture' | 'seniority' | 'elective' | 'designation';

export interface Emblem {
  shape: 'crescent' | 'star' | 'falcon' | 'palm' | 'sword' | 'lion' | 'tower' | 'rose' | 'sun' | 'horse' | 'ship' | 'key' | 'crown' | 'scales' | 'book' | 'mountain' | 'wheat' | 'crossedSwords';
  field: string;
  accent: string;
  division: 'plain' | 'bend' | 'chief' | 'pale' | 'border' | 'chevron' | 'quartered' | 'saltire' | 'fess';
}

export interface Settlement {
  name: string;
  kind: 'capital' | 'city' | 'town' | 'village' | 'none';
}

export interface Siege {
  by: number; // faction
  armyId: number;
  progress: number; // 0..100
  garrisonSupply: number; // months of food left for the defenders
  startDay: number;
}

export interface Rebels {
  strength: number; // men
  cause: 'peasant' | 'noble' | 'separatist' | 'religious' | 'pretender';
  leader: number; // char id or -1
  progress: number; // 0..100 (100 = province seized)
  since: number;
}

export interface Province {
  id: number;
  name: string;
  terrain: Terrain;
  x: number;
  y: number;
  neighbors: number[];
  seaNeighbors: number[];
  elevation: number;
  moisture: number;
  river: boolean;
  coastal: boolean;
  climate: number;
  settlement: Settlement;
  owner: number; // -1 unowned
  controller: number; // -1 unowned
  cores: number[];
  culture: number;
  faith: number;
  pop: PopByKlass;
  farmland: number; // 0..1 of potential land cultivated
  buildings: Record<Building, number>;
  devastation: number; // 0..1
  food: number; // local stock (rations)
  unrest: number; // 0..100
  loyalty: number; // regional loyalty to owner, 0..100
  disease: number; // infected share 0..1
  immunity: number; // 0..1
  literacy: number; // 0..1
  health: number; // 0..1
  trade: number; // monthly trade turnover (dinars) - recomputed
  prosperity: number; // 0..1 slow-moving
  siege?: Siege;
  rebels?: Rebels;
  occupiedSince?: number;
  famine: number; // months of current hunger
  hungerShare: number; // last month's unmet food share 0..1
  refugees: number;
  construction?: { building: Building; daysLeft: number; cost: number; by: number };
  lastOwnerChange: number;
  ownerHistory: { day: number; owner: number }[];
}

export interface Loan {
  id: number;
  lender: { kind: 'merchants' | 'faction'; id: number; name: string };
  principal: number;
  rate: number; // annual
  startDay: number;
  dueDay: number;
  missed: number;
}

export interface GroupState {
  loyalty: number; // 0..100
  influence: number; // 0..100
}

export interface Ledger {
  income: Record<string, number>;
  expense: Record<string, number>;
  start: number;
  end: number;
}

export interface Modifier {
  id: string;
  until: number; // day; Infinity encoded as 1e9
  data?: Record<string, number>;
}

export interface Memory {
  day: number;
  kind: string;
  weight: number; // signed opinion impact at creation
  decay: number; // per-year fractional decay
  note?: string;
}

export interface Relation {
  opinion: number; // -100..100 (directional: how *this* faction feels about the other)
  trust: number; // 0..100
  memories: Memory[];
  truceUntil: number;
  embargo: boolean;
  claimProvinces: number[];
  lastGiftDay: number;
  envoyUntil: number;
}

export type TreatyType =
  | 'alliance'
  | 'defensive'
  | 'trade'
  | 'nonaggression'
  | 'tributary'
  | 'federation'
  | 'union'
  | 'jointCommand'
  | 'secretPact'
  | 'marriage';

export interface Treaty {
  id: number;
  type: TreatyType;
  a: number;
  b: number; // for tributary: a = overlord, b = tributary
  secret: boolean;
  since: number;
  until: number; // 1e9 = indefinite
  terms?: { tribute?: number; note?: string };
}

export interface WarGoal {
  kind: 'conquest' | 'tribute' | 'subjugate' | 'restore' | 'independence' | 'humiliate';
  provinces: number[];
}

export interface War {
  id: number;
  name: string;
  attackers: number[];
  defenders: number[];
  goal: WarGoal;
  start: number;
  score: number; // -100..100 from attacker perspective
  battles: { day: number; prov: number; winner: number; loser: number; killed: number }[];
  casualties: Record<number, number>;
  ended?: number;
  outcome?: string;
}

export interface Army {
  id: number;
  faction: number;
  name: string;
  location: number;
  units: Units;
  wounded: number;
  training: number; // 0..1
  experience: number; // 0..1
  morale: number; // 0..1
  equipment: number; // 0..1
  supply: number; // months of food carried
  fatigue: number; // 0..1
  loyalty: number; // 0..1
  readiness: number; // 0..1
  mobilized: boolean;
  commander: number; // char id or -1
  path: number[]; // queued provinces
  stance: 'defend' | 'siege' | 'raid' | 'hold' | 'assault';
  joint: boolean; // under the Saud–Lina joint command
  delegated?: boolean; // the commander leads it on his own judgement (3.0)
  arrears: number; // months unpaid
  moveDays: number; // progress toward the next province on the path
  rebel?: boolean;
  homeProvince: number;
}

export interface Fleet {
  faction: number;
  ships: number;
  location: number; // port province
  morale: number;
}

export interface CharStats {
  int: number; // intelligence/learning 0..20
  mar: number; // martial
  dip: number; // diplomacy
  ste: number; // stewardship
  itg: number; // intrigue
}

export interface Personality {
  ambition: number;
  loyalty: number; // innate loyalty disposition
  courage: number;
  honesty: number;
  greed: number;
  piety: number;
  cruelty: number;
  prudence: number;
}

export interface Beliefs {
  hawk: number; // -1 dove .. 1 hawk
  reform: number; // -1 traditional .. 1 reformist
  central: number; // -1 local autonomy .. 1 centralist
  faithful: number; // -1 worldly .. 1 devout
}

export type CharRole =
  | 'ruler'
  | 'heir'
  | 'consort'
  | 'family'
  | 'minister'
  | 'commander'
  | 'noble'
  | 'merchant'
  | 'cleric'
  | 'scholar'
  | 'courtier';

export type SecretKind = 'embezzler' | 'foreignAgent' | 'pretender' | 'zealot' | 'coward' | 'debtor' | 'none';

export interface Character {
  id: number;
  name: string;
  father: string;
  nisba: string;
  gender: 'm' | 'f';
  born: number; // day
  faction: number; // -1 = stateless
  family: number; // family/house id
  role: CharRole;
  office?: Portfolio;
  armyId?: number;
  stats: CharStats;
  pers: Personality;
  beliefs: Beliefs;
  traits: string[]; // public traits
  reputation: number; // 0..100
  wealth: number; // dinars
  health: number; // 0..1
  alive: boolean;
  died?: number;
  deathCause?: string;
  loyalty: number; // 0..100, to their liege
  opinionOfRuler: number; // -100..100
  memories: Memory[];
  spouse: number;
  parents: number[];
  children: number[];
  secret: SecretKind;
  secretTarget: number; // e.g. foreign faction for foreignAgent
  exposedTo: number[]; // factions that know the secret
  location: number;
  imprisonedBy: number; // faction or -1
  exiled: boolean;
  portrait: number; // seed
  lastPromiseDay: number;
  /** where this person came from, when the world produced them (e.g. a royal academy) */
  origin?: { custom: number; event: number };
  /** milestones of this life, in order (career, achievements, disgrace) */
  bio?: { day: number; text: string; event?: number }[];
}

export interface Family {
  id: number;
  name: string; // آل X / بنو X
  faction: number;
  kind: 'dynasty' | 'noble' | 'merchant' | 'scholarly' | 'tribal';
  prestige: number;
  wealth: number;
  seat: number; // province
}

export type PlotKind = 'coup' | 'assassination' | 'defection' | 'separatism' | 'embezzlement' | 'mutiny';

export interface Plot {
  id: number;
  kind: PlotKind;
  faction: number; // target realm
  leader: number;
  members: number[];
  target: number; // char or province or army
  backer: number; // foreign faction or -1
  progress: number; // 0..100
  start: number;
  discovered: number[]; // factions that discovered it
  warnings: number;
}

export interface AIPersonality {
  aggression: number;
  greed: number;
  honor: number;
  caution: number;
  diplomacy: number;
  zeal: number;
}

export interface AIPlan {
  kind: 'prepareWar' | 'consolidate' | 'build' | 'recover';
  target: number;
  since: number;
  until: number;
}

export type RulerStatus = 'ruling' | 'regency' | 'captive' | 'exile' | 'fallen';

export interface Faction {
  id: number;
  name: string;
  short: string;
  kind: FactionKind;
  title: { m: string; f: string };
  color: string;
  emblem: Emblem;
  seat?: Seat;
  alive: boolean;
  status: RulerStatus;
  statusSince: number;
  ruler: number;
  heir: number;
  dynasty: number; // family id
  succession: SuccessionLaw;
  femaleRulers: boolean;
  government: Government;
  capital: number;
  originalCapital: number;
  culture: number;
  faith: number;
  treasury: number;
  loans: Loan[];
  creditDefaults: number;
  lastDefaultDay: number;
  arrears: { army: number; officials: number; maintenance: number };
  taxes: { land: number; trade: number; poll: number; nobles: number };
  spending: { court: number; welfare: number; education: number; maintenance: number; officialPay: number; militaryPay: number; intel: number };
  policies: {
    granaryRelief: boolean;
    priceControls: boolean;
    conscription: 'volunteer' | 'levy' | 'heavy';
    merchantCharter: boolean;
    landReform: boolean;
    religiousPatronage: boolean;
    openBorders: boolean;
    rationing: boolean;
  };
  priceLevel: number;
  inflation: number; // monthly rate
  coinPurity: number; // 0.5..1
  merchantConfidence: number; // 0..100
  corruption: number; // 0..1
  legitimacy: number; // 0..100
  prestige: number; // 0..100
  stability: number; // 0..100 (derived but persisted)
  warExhaustion: number; // 0..100
  aggressiveExpansion: number; // 0..100
  granary: number; // state food reserve
  merchantCapital: number; // domestic lendable capital
  groups: Record<Group, GroupState>;
  council: Record<Portfolio, number>;
  manpower: number;
  fleet: Fleet;
  relations: Relation[]; // indexed by faction id
  intel: number[]; // network strength 0..1 toward each faction
  spyMissions: SpyMission[];
  ai: AIPersonality;
  plan?: AIPlan;
  modifiers: Modifier[];
  ledger: Ledger;
  ledgerPrev: Ledger; // the last completed month (what advisers and AI read)
  ledgerYear: Ledger;
  history: YearRecord[];
  overlord: number; // -1 or faction
  exileHost: number; // when in exile, which faction hosts them
  restorationSupport: number; // 0..100 (loyalist strength while in exile)
  gdpPrev: number;
  gdp: number;
  unemployment: number;
  poverty: number;
  inequality: number;
  lastAction: Record<string, number>;
  rewinds: number;
  prisoners: Record<number, number>; // soldiers held captive, keyed by their realm
}

export interface SpyMission {
  id: number;
  target: number;
  kind: 'network' | 'sabotage' | 'incite' | 'counter' | 'steal';
  progress: number;
  agents: number;
}

export interface YearRecord {
  year: number;
  pop: number;
  treasury: number;
  debt: number;
  revenue: number;
  expenses: number;
  army: number;
  provinces: number;
  stability: number;
  legitimacy: number;
  gdp: number;
  food: number;
}

export interface GameEvent {
  id: number;
  day: number;
  type: string;
  factions: number[]; // involved
  vis: 'public' | number[]; // visible to all, or to these faction ids
  data: Record<string, any>;
  important?: boolean;
  cinematic?: string;
  /** the earlier event this one follows from (causal chain), and the story arc it belongs to */
  cause?: number;
  arc?: number;
}

export interface DecisionOption {
  id: string;
  label: string;
  desc: string;
  cost?: number;
  aiWeight?: number;
}

export interface Decision {
  id: number;
  faction: number;
  template: string;
  title: string;
  body: string;
  options: DecisionOption[];
  created: number; // day
  expires: number; // day
  data: Record<string, any>;
  resolved?: { option: string; day: number; custom?: string };
  urgent?: boolean;
}

export interface ScheduledEffect {
  id: number;
  day: number;
  faction: number;
  kind: string;
  data: Record<string, any>;
}

export interface IntelReport {
  id: number;
  day: number;
  faction: number; // owner
  about: number; // faction id or -1
  kind: 'military' | 'economy' | 'intent' | 'plot' | 'character' | 'rumor' | 'shared';
  text: string;
  reliability: number; // 0..1 as assessed
  truth?: boolean; // hidden: whether the report is accurate (never sent)
  sharedBy?: Seat;
  data?: Record<string, any>;
}

export interface InboxItem {
  id: number;
  day: number;
  faction: number; // recipient
  from: number; // sender faction
  kind: 'proposal' | 'response' | 'demand' | 'letter' | 'notice' | 'ultimatum';
  subject: string;
  body: string;
  proposal?: Proposal;
  status?: 'pending' | 'accepted' | 'rejected' | 'expired';
  expires?: number;
  read?: boolean;
}

export type ProposalType =
  | 'alliance'
  | 'defensive'
  | 'trade'
  | 'nonaggression'
  | 'peace'
  | 'tributary'
  | 'cedeProvince'
  | 'mediation'
  | 'loan'
  | 'marriage'
  | 'federation'
  | 'union'
  | 'jointCommand'
  | 'jointProject'
  | 'secretPact'
  | 'breakUnion';

export interface PeaceTerms {
  cede: number[]; // provinces from loser to winner
  reparations: number;
  tribute: number; // monthly
  tributeMonths: number;
  white: boolean;
  tributary: boolean;
}

export interface Proposal {
  id: number;
  type: ProposalType;
  from: number;
  to: number;
  warId?: number;
  terms?: PeaceTerms;
  amount?: number;
  months?: number;
  rate?: number;
  province?: number;
  project?: JointProjectKind;
  secret?: boolean;
  note?: string;
  concedes?: 'from' | 'to'; // for peace: who gives the concessions
  day: number;
  expires: number;
  status: 'pending' | 'accepted' | 'rejected' | 'expired' | 'withdrawn';
}

export type JointProjectKind = 'tradeRoad' | 'borderFortress' | 'granaryNetwork' | 'academy' | 'canal' | 'navalYard';

export interface JointProject {
  id: number;
  kind: JointProjectKind;
  provinces: number[];
  cost: number;
  paid: Record<Seat, number>;
  progress: number; // 0..1
  done: boolean;
  started: number;
}

export interface Letter {
  id: number;
  day: number;
  from: Seat;
  to: Seat;
  text: string;
  read: boolean;
  seal: string;
  kind: 'letter' | 'meeting' | 'system';
}

export interface Bilateral {
  bond: number; // emotional bond 0..100
  trust: number; // political trust 0..100
  interdependence: number; // economic 0..100
  standing: number; // diplomatic standing -100..100
  letters: Letter[];
  projects: JointProject[];
  moments: { day: number; kind: string; text: string }[];
  summit?: { calledBy: Seat; day: number; agenda: string; attending: Seat[]; notes: string[] };
  aidGiven: Record<Seat, number>;
  refusals: Record<Seat, number>;
  lastMomentDay: number;
  sharedVictories: number;
}

export interface PlayerSlot {
  seat: Seat;
  faction: number;
  title: string; // الملك سعود / الملكة لينا
  ready: boolean;
  orders: Order[];
  autoAdvance: boolean;
  defeated: boolean;
  defeatReason?: string;
  ai: boolean; // controlled by AI (solo mode)
  lastSeen: number; // epoch ms (server only)
  pace: 'month' | 'fortnight';
  /** standing royal policies: routine the court carries out every month, within limits (3.0) */
  standing?: StandingPolicies;
}

export interface Order {
  oid: string; // client-generated idempotency key
  action: Action;
  submittedDay: number;
}

export type Action =
  | { t: 'setTax'; kind: 'land' | 'trade' | 'poll' | 'nobles'; rate: number }
  | { t: 'setSpending'; kind: keyof Faction['spending']; level: number }
  | { t: 'setPolicy'; key: keyof Faction['policies']; value: any }
  | { t: 'loan'; lender: 'merchants' | number; amount: number; months: number }
  | { t: 'repay'; loanId: number; amount: number }
  | { t: 'debase'; amount: number }
  | { t: 'importFood'; amount: number }
  | { t: 'buyGrain'; amount: number }
  | { t: 'releaseGrain'; amount: number; province?: number }
  | { t: 'build'; province: number; building: Building }
  | { t: 'recruit'; province: number; unit: UnitType; count: number; armyId?: number }
  | { t: 'disband'; armyId: number; unit: UnitType; count: number }
  | { t: 'move'; armyId: number; target: number }
  | { t: 'stance'; armyId: number; stance: Army['stance'] }
  | { t: 'mobilize'; armyId: number; on: boolean }
  | { t: 'drill'; armyId: number }
  | { t: 'payArrears'; amount: number }
  | { t: 'splitArmy'; armyId: number; share: number }
  | { t: 'mergeArmies'; a: number; b: number }
  | { t: 'setCommander'; armyId: number; char: number }
  | { t: 'buildShips'; count: number }
  | { t: 'appoint'; office: Portfolio; char: number }
  | { t: 'dismiss'; office: Portfolio }
  | { t: 'reward'; char: number; amount: number }
  | { t: 'investigate'; char: number }
  | { t: 'imprison'; char: number }
  | { t: 'release'; char: number }
  | { t: 'exile'; char: number }
  | { t: 'execute'; char: number }
  | { t: 'concede'; char: number; promise: 'councilSeat' | 'lowerTax' | 'land' | 'office' }
  | { t: 'celebrate'; kind: 'festival' | 'feast' | 'tournament' }
  | { t: 'propose'; to: number; ptype: ProposalType; terms?: PeaceTerms; amount?: number; months?: number; rate?: number; province?: number; project?: JointProjectKind; secret?: boolean; warId?: number; note?: string; concedes?: 'from' | 'to' }
  | { t: 'respond'; proposalId: number; accept: boolean }
  | { t: 'declareWar'; target: number; goal: WarGoal['kind']; provinces?: number[] }
  | { t: 'breakTreaty'; treatyId: number }
  | { t: 'gift'; to: number; amount: number }
  | { t: 'embargo'; target: number; on: boolean }
  | { t: 'denounce'; target: number }
  | { t: 'envoy'; target: number }
  | { t: 'demand'; target: number; province?: number; tribute?: number }
  | { t: 'spy'; target: number; kind: SpyMission['kind']; agents: number }
  | { t: 'recallSpies'; missionId: number }
  | { t: 'transfer'; to: Seat; gold?: number; food?: number; armyId?: number }
  | { t: 'aid'; to: Seat; gold: number; food: number }
  | { t: 'decide'; decisionId: number; option: string; custom?: string }
  | { t: 'restore'; amount: number }
  | { t: 'jointArmy'; armyId: number; on: boolean }
  | { t: 'fundProject'; projectId: number; amount: number }
  | { t: 'abdicate' }
  | { t: 'seekRefuge'; host: number }
  | { t: 'shareIntel'; reportId: number }
  | { t: 'summit'; agenda: string }
  | { t: 'setPace'; pace: 'month' | 'fortnight' }
  | { t: 'customFound'; spec: CustomSpec }
  | { t: 'customManage'; id: number; op: CustomOp; level?: number; name?: string; province?: number; char?: number }
  | { t: 'customApprove'; id: number; accept: boolean }
  // 3.0 — shared adventures, mysteries, ambitions, generals, routine
  | { t: 'activityPropose'; kind: ActivityKind; place?: number; scale?: 'modest' | 'grand'; note?: string }
  | { t: 'activityRespond'; id: number; accept: boolean }
  | { t: 'activityChoice'; id: number; choice: string }
  | { t: 'mysteryInvestigate'; id: number; method: MysteryMethod; suspect?: number }
  | { t: 'mysteryAccuse'; id: number; suspect: number }
  | { t: 'mysteryClose'; id: number }
  | { t: 'ambitionSet'; text: string; kind: AmbitionKind; shared?: boolean }
  | { t: 'ambitionDrop'; id: number }
  | { t: 'delegate'; armyId: number; on: boolean }
  | { t: 'mentor'; char: number }
  | { t: 'setStanding'; policy: Partial<StandingPolicies> };

// ------------------------------------------------------------ royal creations
// Institutions, buildings, laws, reforms, programmes, research and cities that
// the rulers invent in their own words. The design (what it is for, where, how
// big) comes from the player (or the AI reading the player's words); every
// number — cost, time, staff, capacity, effect sizes — is computed and bounded
// by the simulation (src/sim/custom.ts).
export const CUSTOM_KINDS = ['institution', 'building', 'law', 'reform', 'program', 'research', 'initiative', 'city'] as const;
export type CustomKind = (typeof CUSTOM_KINDS)[number];
export const CUSTOM_CATEGORIES = ['military', 'economy', 'trade', 'finance', 'education', 'health', 'agriculture', 'infrastructure', 'intelligence', 'governance', 'justice', 'diplomacy', 'culture', 'religion', 'welfare'] as const;
export type CustomCategory = (typeof CUSTOM_CATEGORIES)[number];
export const CUSTOM_SCALES = ['small', 'medium', 'large', 'grand'] as const;
export type CustomScale = (typeof CUSTOM_SCALES)[number];
export const EFFECT_TARGETS = [
  'armyTraining', 'armyMorale', 'armyEquipment', 'manpower', 'officers', 'literacy', 'scholars', 'officials', 'health', 'prosperity', 'trade',
  'harvest', 'unrest', 'provinceLoyalty', 'legitimacy', 'prestige', 'corruption', 'merchantConfidence', 'credit', 'inflation', 'intel',
  'diplomacy', 'revenue', 'groupLoyalty', 'grantBuilding', 'capital', 'research',
] as const;
export type EffectTarget = (typeof EFFECT_TARGETS)[number];
export const CUSTOM_OPS = ['fund', 'expand', 'suspend', 'resume', 'close', 'rename', 'relocate', 'sell', 'demolish', 'director', 'reform'] as const;
export type CustomOp = (typeof CUSTOM_OPS)[number];

export interface CustomEffect {
  target: EffectTarget;
  group?: Group; // for groupLoyalty
  building?: Building; // for grantBuilding
}

export interface CustomSpec {
  name: string;
  kind: CustomKind;
  category: CustomCategory;
  scale: CustomScale;
  location: number; // province id
  purpose: string;
  effects: CustomEffect[]; // up to 3
  reactions: { group: Group; sign: 1 | -1 }[]; // who will welcome or resent it (up to 3)
  phased: boolean; // slower, smaller monthly instalments
  partner?: Seat | null; // a joint project with the other crown
  share?: number; // our share of the costs in a joint project (0.3..0.7)
  director?: number; // character in charge
  notes?: { benefits?: string[]; drawbacks?: string[]; risks?: string[]; milestones?: string[] }; // descriptive only
}

export type CustomStatus = 'awaiting' | 'building' | 'active' | 'suspended' | 'closed' | 'failed' | 'destroyed' | 'sold' | 'rejected';

export interface CustomEntity {
  id: number;
  faction: number;
  partnerFaction: number; // -1 when not joint
  spec: CustomSpec;
  status: CustomStatus;
  founded: number; // day ordered
  originEvent: number;
  cost: number; // planned construction / enactment cost
  costNow: number; // after overruns
  monthly: number; // operating cost at full funding
  months: number; // planned duration
  staff: number;
  capacity: number; // trainees/graduates/beneficiaries per year
  progress: number; // 0..1 while building
  spent: number;
  efficiency: number; // 0..1 actual performance
  funding: number; // 0.25..1.5 of the operating budget (or of the building pace)
  stall: number; // months of starved construction
  lowMonths: number; // months of very poor performance
  activeSince?: number;
  graduates: number; // people trained / served so far
  gradPts: number; // accumulator toward the next notable graduate
  produced: number[]; // notable people it produced (character ids)
  breakthroughs: number;
  localCorruption: number; // 0..1 (reforms lower it)
  damaged: number; // 0..1
  history: { day: number; text: string; event?: number }[];
}

export interface Arc {
  id: number;
  key: string; // e.g. custom:12, war:3, char:88, plot:5
  kind: 'institution' | 'war' | 'character' | 'plot' | 'promise' | 'crisis' | 'bond';
  title: string;
  factions: number[];
  events: number[]; // most recent ids (capped)
  opened: number;
  updated: number;
  open: boolean;
}

export interface Settings {
  difficulty: Difficulty;
  solo: boolean; // second crown controlled by AI
  autoAdvanceMinutes: number; // 0 = off; only active if both players enable it
  maxYears: number;
  turnLength: 'month' | 'fortnight';
}

export interface Climate {
  rain: number; // anomaly; < -1 drought, > 1.3 flood risk
  droughtYears: number;
  locusts: number; // 0..1
}

export interface Statistic {
  battles: number;
  wars: number;
  rulersDied: number;
  coups: number;
  revolts: number;
  famines: number;
  epidemics: number;
  defaults: number;
  factionsDestroyed: number;
}

export interface GameState {
  version: number;
  id: string;
  seed: string;
  createdAt: number; // epoch ms (metadata only)
  settings: Settings;
  day: number; // absolute day since campaign start (30-day months)
  startYear: number;
  turn: number;
  rng: RngState;
  nextId: number;
  provinces: Province[];
  factions: Faction[];
  characters: Character[];
  families: Family[];
  armies: Army[];
  wars: War[];
  treaties: Treaty[];
  plots: Plot[];
  decisions: Decision[];
  scheduled: ScheduledEffect[];
  intel: IntelReport[];
  inbox: InboxItem[];
  proposals: Proposal[];
  events: GameEvent[];
  climate: Climate[];
  tradeRoutes: { id: number; name: string; path: number[]; value: number; disrupted: boolean }[];
  players: Record<Seat, PlayerSlot>;
  bilateral: Bilateral;
  stats: Statistic;
  over: boolean;
  endReason?: string;
  geoVersion: string;
  processed: string[]; // recent order ids (dedupe)
  customs: CustomEntity[];
  arcs: Arc[];
  // 3.0
  activities: SharedActivity[];
  mysteries: Mystery[];
  ambitions: Ambition[];
  legacy: LegacyTitle[];
  invariantErrors: string[];
  demo: DemoLedger; // demographic accounting for the current turn
  transient?: Transient; // per-turn scratch, cleared before saving
}

// ------------------------------------------------------------------ 3.0: the adventure

/** Routine the court carries out every month on the crown's standing instructions. 0 / false = off. */
export interface StandingPolicies {
  reserve: number; // keep at least this much in the treasury: discretionary routine stops below it
  payArmy: number; // pay soldiers' arrears automatically, up to this much per month
  foodBelow: number; // import grain when food falls below this many months…
  foodBudget: number; // …spending up to this much per month
  continueWorks: boolean; // keep construction at full pace even below the reserve
  keepTreaties: boolean; // propose renewal of agreements about to lapse
  reportSuspicious: boolean; // bring suspicious developments to the crown's attention
}
export const DEFAULT_STANDING: StandingPolicies = { reserve: 0, payArmy: 0, foodBelow: 0, foodBudget: 0, continueWorks: true, keepTreaties: false, reportSuspicious: true };

/** Adventures Saud and Lina share: visits, journeys, festivals, inaugurations, missions… */
export const ACTIVITY_KINDS = ['visit', 'expedition', 'hunt', 'festival', 'summit', 'inauguration', 'humanitarian', 'trade', 'gift', 'ruins'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export interface SharedActivity {
  id: number;
  kind: ActivityKind;
  by: Seat; // who proposed it
  host: Seat | null; // whose land it takes place in (null: elsewhere)
  place: number; // province id
  scale: 'modest' | 'grand';
  note: string; // the proposer's own words (plain text)
  status: 'invited' | 'declined' | 'scheduled' | 'scene' | 'done' | 'cancelled' | 'expired';
  created: number; // day
  sceneDay?: number; // the day the scene opened
  choices: Partial<Record<Seat, string>>; // each crown's own part in the scene
  cost: Partial<Record<Seat, number>>;
  outcome?: { text: string; effects: string[]; tone: 'good' | 'neutral' | 'bad' };
  event?: number; // the founding event (for the story's causal links)
}

/** A real, persistent investigation: the truth is fixed when it opens and never changes. */
export const MYSTERY_METHODS = ['audit', 'witness', 'spy', 'interrogate'] as const;
export type MysteryMethod = (typeof MYSTERY_METHODS)[number];
export interface Mystery {
  id: number;
  faction: number;
  kind: 'missingFunds' | 'conspiracy' | 'leak' | 'disappearance';
  title: string;
  opened: number;
  status: 'open' | 'solved' | 'wrong' | 'cold' | 'closed';
  truth: { culprit: number; amount?: number; plot?: number; backer?: number }; // never sent to clients while open
  suspects: { char: number; motive: string }[];
  evidence: { id: number; text: string; points: number; reliable: boolean; method: MysteryMethod; found?: number; about?: number }[];
  investigations: number;
  pending?: { method: MysteryMethod; suspect?: number }[]; // investigations ordered this month
  accused?: number;
  closedDay?: number;
  event?: number;
}

/** A ruler's own ambition, measured by the simulation (never by a task list). */
export const AMBITION_KINDS = ['learning', 'trade', 'poverty', 'navy', 'capital', 'federation', 'diplomacy', 'army', 'peace', 'wealth', 'expansion', 'faith', 'restore', 'empire'] as const;
export type AmbitionKind = (typeof AMBITION_KINDS)[number];
export interface Ambition {
  id: number;
  seat: Seat;
  shared: boolean;
  text: string; // the ruler's own words
  kind: AmbitionKind;
  milestones: { label: string; metric: string; target: number; start: number; done?: number }[];
  created: number;
  achieved?: number;
  dropped?: number;
}

/** Earned historical titles (and justified shames), from real accomplishments only. */
export interface LegacyTitle {
  key: string;
  seat: Seat | 'both';
  title: string;
  tone: 'glory' | 'shame';
  day: number;
  reason: string;
  event?: number;
}

export interface Transient {
  capitalLost: number[];
  capitalRevolution: number[];
  battles: number[]; // event ids of this turn's battles
}

export interface DemoLedger {
  births: number;
  deaths: number; // natural, famine and disease
  killed: number; // battle and siege deaths
  starved: number; // soldiers lost to hunger and desertion
  executed: number;
  emigrated: number; // left the map (refugees beyond the known world)
  immigrated: number;
}

/** Static, public geometry of the map. Never changes after creation. */
export interface Geo {
  version: string;
  width: number;
  height: number;
  cells: { id: number; poly: number[]; x: number; y: number; terrain: Terrain; river: boolean; coastal: boolean }[];
  rivers: number[][]; // polylines (flat coordinates)
}
