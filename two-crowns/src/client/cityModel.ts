// What to draw for one city, derived only from the real view of that province
// and the royal creations that stand there. Pure and deterministic: the same
// city in the same state always looks the same. Nothing is drawn that the
// simulation does not contain.

export type BuildingKey = 'irrigation' | 'granary' | 'market' | 'caravanserai' | 'road' | 'walls' | 'port' | 'madrasa' | 'hospital' | 'aqueduct' | 'barracks' | 'workshop';
const BUILDING_KEYS: BuildingKey[] = ['irrigation', 'granary', 'market', 'caravanserai', 'road', 'walls', 'port', 'madrasa', 'hospital', 'aqueduct', 'barracks', 'workshop'];

export interface CityCustomIn {
  id: number;
  name: string;
  kind?: string;
  category: string;
  scale: string;
  status: string;
  progress: number; // 0..100
  efficiency: number; // 0..100
  damaged: number; // 0..100
}

export interface CityInput {
  id: number;
  town: string;
  kind: string; // settlement kind
  terrain: string;
  coastal: boolean;
  river: boolean;
  walls: number;
  port: number;
  prosperity: number | null; // 0..100
  devastation: number; // 0..100
  famine: boolean;
  disease: boolean;
  siege?: { by: number; progress: number };
  rebels?: { cause: string; strength: number };
  pop?: Record<string, number>;
  popEst: number;
  buildings?: Record<string, number>;
  construction?: { building: string; daysLeft: number };
  season?: string; // Arabic season name from the view
  customs: CityCustomIn[];
}

export type Visual = 'scaffold' | 'lit' | 'grey' | 'muted' | 'abandoned' | 'ruins';
export type Shape =
  | 'fort' | 'library' | 'hospital' | 'bazaar' | 'mill' | 'arches' | 'dome' | 'theatre' | 'palace' | 'vault' | 'tower' | 'embassy' | 'almshouse' | 'workshops' | 'citadel' | 'observatory';

export interface Landmark { key: BuildingKey; level: number; max: number; x: number; y: number; s: number; building?: boolean }
export interface CreationMark {
  id: number; name: string; category: string; shape: Shape; scale: string; size: number; x: number; y: number; s: number;
  visual: Visual; glow: number; progress: number; damaged: number; smoke: boolean;
}
export interface House { x: number; y: number; s: number; w: number; h: number; dome: boolean; lit: number; ruined: boolean }
export interface CityModel {
  seed: number;
  season: 'winter' | 'spring' | 'summer' | 'autumn';
  terrain: string;
  river: boolean;
  coastal: boolean;
  houses: House[];
  landmarks: Landmark[];
  creations: CreationMark[];
  decrees: number; // laws, reforms and programmes in force here (no building of their own)
  walls: { level: number; breached: boolean } | null;
  harbour: { ships: number } | null;
  fields: { irrigated: number } | null;
  stalls: { empty: boolean } | null;
  tents: { x: number; y: number }[];
  palms: { x: number; y: number; s: number }[];
  lanterns: { x: number; y: number }[];
  people: { x: number; y: number }[];
  ruins: { x: number; y: number; s: number }[];
  smoke: { x: number; y: number }[];
  sick: boolean;
  rebels: boolean;
  population: number;
  summary: string[];
}

/** mulberry32 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SHAPE_OF: Record<string, Shape> = {
  military: 'fort', education: 'library', health: 'hospital', trade: 'bazaar', agriculture: 'mill', infrastructure: 'arches',
  religion: 'dome', culture: 'theatre', governance: 'palace', justice: 'palace', finance: 'vault', intelligence: 'tower',
  diplomacy: 'embassy', welfare: 'almshouse', economy: 'workshops',
};
const SIZE: Record<string, number> = { small: 1, medium: 1.3, large: 1.65, grand: 2.1 };
/** kinds that are decrees, not buildings: they are counted, never drawn as a structure */
const ABSTRACT = new Set(['law', 'reform', 'program', 'initiative']);
/** creations that do not (yet, or any more) stand anywhere */
const NOT_STANDING = new Set(['awaiting', 'rejected']);

export function visualOf(status: string): Visual {
  switch (status) {
    case 'building': return 'scaffold';
    case 'active': return 'lit';
    case 'suspended': return 'grey';
    case 'closed':
    case 'sold': return 'muted';
    case 'failed': return 'abandoned';
    case 'destroyed': return 'ruins';
    default: return 'muted';
  }
}

export const SEASON_OF: Record<string, CityModel['season']> = { 'الشتاء': 'winter', 'الربيع': 'spring', 'الصيف': 'summer', 'الخريف': 'autumn' };

export function populationOf(c: Pick<CityInput, 'pop' | 'popEst'>): number {
  if (c.pop) return Object.values(c.pop).reduce((a, b) => a + (Number(b) || 0), 0);
  return c.popEst || 0;
}

/** Houses grow with the logarithm of the population: a village shows a handful, a great capital a crowd. */
export function houseCount(pop: number): number {
  if (!(pop > 0)) return 3;
  return Math.max(3, Math.min(44, Math.round((Math.log10(pop) - 2.6) * 10)));
}

const MAX_LEVEL: Record<BuildingKey, number> = { irrigation: 3, granary: 3, market: 3, caravanserai: 2, road: 3, walls: 3, port: 3, madrasa: 3, hospital: 2, aqueduct: 2, barracks: 3, workshop: 3 };

// the drawing area (viewBox 360×320): sky, the plain beyond the walls (fields,
// river), the city on five rows from back to front, the front wall, and the
// ground outside it (where a besieging camp stands)
export const VIEW = { w: 360, h: 320, horizon: 104, backWall: 140, frontWall: 296 };
const ROWS = [
  { y: 160, s: 0.86 },
  { y: 186, s: 0.96 },
  { y: 214, s: 1.06 },
  { y: 244, s: 1.17 },
  { y: 276, s: 1.28 },
];

export function cityModel(input: CityInput): CityModel {
  const seed = (input.id + 1) * 2654435761;
  const r = rng(seed);
  const pop = populationOf(input);
  const prosperity = input.prosperity ?? 40;
  const devastation = Math.max(0, Math.min(100, input.devastation || 0));
  const season = SEASON_OF[input.season ?? ''] ?? 'spring';

  // the slots of the city, back to front; the harbour side (left in the drawing) is kept clear when there is a port
  const harbour = input.coastal && input.port > 0 ? { ships: Math.min(4, input.port + (prosperity > 60 ? 1 : 0)) } : null;
  const xMin = harbour ? 96 : 20;
  const xMax = VIEW.w - 18;
  const mid = (xMin + xMax) / 2;
  const slots: { x: number; y: number; s: number; centre: number }[] = [];
  ROWS.forEach((row, ri) => {
    const step = 30 * row.s;
    for (let x = xMin + (ri % 2 ? step / 2 : 0); x < xMax; x += step) {
      const jx = (r() - 0.5) * 5;
      slots.push({ x: x + jx, y: row.y + (r() - 0.5) * 3, s: row.s, centre: Math.abs(x - mid) + Math.abs(ri - 2) * 26 });
    }
  });
  // special buildings go to the heart of the city, houses fill the rest; a
  // landmark clears the slots it covers so nothing is drawn on top of another
  const order = slots.map((s, i) => ({ ...s, i })).sort((a, b) => a.centre - b.centre);
  const taken = new Set<number>();
  const take = (halfWidth = 16) => {
    const s = order.find((o) => !taken.has(o.i)) ?? order[order.length - 1];
    const hw = halfWidth * s.s;
    slots.forEach((o, j) => {
      const dy = s.y - o.y; // the rows just behind are hidden by a tall landmark too
      if (Math.abs(o.x - s.x) < hw + 12 * o.s && dy >= -58 && dy < 34 * (halfWidth / 16)) taken.add(j);
    });
    return s;
  };

  // royal creations that stand in this city
  const creations: CreationMark[] = [];
  let decrees = 0;
  for (const c of [...input.customs].sort((a, b) => (SIZE[b.scale] ?? 1) - (SIZE[a.scale] ?? 1) || a.id - b.id)) {
    if (NOT_STANDING.has(c.status)) continue;
    if (ABSTRACT.has(c.kind ?? '')) {
      if (c.status === 'active' || c.status === 'building') decrees++;
      continue;
    }
    const size = SIZE[c.scale] ?? 1;
    const at = take(24 * size);
    const shape: Shape = c.kind === 'city' ? 'citadel' : c.kind === 'research' ? 'observatory' : SHAPE_OF[c.category] ?? 'workshops';
    const visual = visualOf(c.status);
    creations.push({
      id: c.id, name: c.name, category: c.category, shape, scale: c.scale, size, x: at.x, y: at.y, s: at.s, visual,
      glow: visual === 'lit' ? Math.max(0.15, Math.min(1, (c.efficiency || 0) / 100)) : 0,
      progress: Math.max(0, Math.min(100, Math.round(c.progress || 0))),
      damaged: Math.max(0, Math.min(100, Math.round(c.damaged || 0))),
      smoke: (c.damaged || 0) > 0 || visual === 'ruins',
    });
  }

  // the province's own buildings (only those that exist, at their real level)
  const landmarks: Landmark[] = [];
  const b = input.buildings ?? {};
  const levelOf = (k: BuildingKey) => (k === 'walls' ? input.walls : k === 'port' ? input.port : Number(b[k] ?? 0));
  for (const k of BUILDING_KEYS) {
    const level = levelOf(k);
    if (k === 'walls' || k === 'port' || k === 'irrigation' || k === 'road') continue; // drawn as part of the scene
    if (level > 0) {
      const at = take(k === 'market' || k === 'caravanserai' || k === 'aqueduct' ? 26 : 18);
      landmarks.push({ key: k, level, max: MAX_LEVEL[k], x: at.x, y: at.y, s: at.s });
    }
  }
  if (input.construction && BUILDING_KEYS.includes(input.construction.building as BuildingKey)) {
    const k = input.construction.building as BuildingKey;
    if (k !== 'walls' && k !== 'port' && k !== 'irrigation' && k !== 'road' && !landmarks.some((l) => l.key === k)) {
      const at = take(18);
      landmarks.push({ key: k, level: 0, max: MAX_LEVEL[k], x: at.x, y: at.y, s: at.s, building: true });
    } else {
      const l = landmarks.find((x) => x.key === k);
      if (l) l.building = true;
    }
  }
  // scene-wide buildings also count as landmarks (tappable)
  for (const k of ['walls', 'port', 'irrigation', 'road'] as BuildingKey[]) {
    const level = levelOf(k);
    if (level > 0 || input.construction?.building === k) landmarks.push({ key: k, level, max: MAX_LEVEL[k], x: -1, y: -1, s: 1, building: input.construction?.building === k });
  }

  // houses: as many as the population warrants, ruined in proportion to devastation
  const free = order.filter((s) => !taken.has(s.i));
  const nHouses = Math.min(free.length, houseCount(pop));
  const pickFree = free.map((s) => ({ s, k: r() })).sort((a, c) => a.s.centre + a.k * 80 - (c.s.centre + c.k * 80)).slice(0, nHouses).map((x) => x.s);
  const ruinShare = devastation / 100;
  const litShare = Math.max(0.05, Math.min(0.9, prosperity / 110)) * (input.famine ? 0.5 : 1);
  const houses: House[] = pickFree
    .sort((a, c) => a.y - c.y)
    .map((s) => ({ x: s.x, y: s.y, s: s.s, w: 14 + r() * 10, h: 10 + r() * 9, dome: r() < 0.18, lit: r() < litShare ? 1 + Math.floor(r() * 2) : 0, ruined: r() < ruinShare }));

  // life in the streets
  const palms: CityModel['palms'] = [];
  const nPalms = Math.round((input.terrain === 'oasis' || input.terrain === 'valley' ? 5 : input.terrain === 'desert' ? 2 : 3) * (0.4 + prosperity / 100) * (1 - ruinShare * 0.6));
  for (let i = 0; i < nPalms; i++) palms.push({ x: xMin + r() * (xMax - xMin), y: VIEW.backWall + 6 + r() * (VIEW.frontWall - VIEW.backWall - 16), s: 0.7 + r() * 0.6 });
  const lanterns = houses.filter((h) => h.lit && !h.ruined && prosperity >= 45).slice(0, 14).map((h) => ({ x: h.x, y: h.y - h.h * h.s - 4 }));
  const nPeople = input.siege ? 0 : Math.round(Math.min(18, (prosperity / 100) * houseCount(pop) * 0.5) * (input.disease ? 0.4 : 1) * (1 - ruinShare));
  const people = Array.from({ length: nPeople }, () => ({ x: xMin + r() * (xMax - xMin), y: VIEW.frontWall - 12 + r() * 8 }));
  const ruins: CityModel['ruins'] = [];
  const nRuins = Math.round(ruinShare * 8);
  for (let i = 0; i < nRuins; i++) ruins.push({ x: xMin + r() * (xMax - xMin), y: VIEW.backWall + 14 + r() * (VIEW.frontWall - VIEW.backWall - 30), s: 0.7 + r() * 0.6 });
  const smoke: CityModel['smoke'] = [];
  for (const h of houses) if (h.ruined && r() < 0.35) smoke.push({ x: h.x, y: h.y - h.h * h.s });
  for (const c of creations) if (c.smoke) smoke.push({ x: c.x, y: c.y - 24 * c.s * c.size });
  if (devastation > 30) for (let i = 0; i < 2; i++) smoke.push({ x: xMin + 30 + r() * (xMax - xMin - 60), y: VIEW.backWall + 20 + r() * 40 });

  const tents: CityModel['tents'] = [];
  if (input.siege) {
    const n = 4 + Math.round((input.siege.progress / 100) * 6);
    for (let i = 0; i < n; i++) tents.push({ x: 18 + (i / Math.max(1, n - 1)) * (VIEW.w - 36) + (r() - 0.5) * 10, y: VIEW.frontWall + 14 + r() * 6 });
  }

  const fields = input.terrain === 'desert' && !levelOf('irrigation') ? null : { irrigated: levelOf('irrigation') };
  const stalls = levelOf('market') > 0 ? { empty: input.famine } : null;
  const walls = input.walls > 0 ? { level: input.walls, breached: (input.siege?.progress ?? 0) > 60 || devastation > 60 } : null;

  const summary: string[] = [];
  summary.push(`نحو ${Math.round(pop / 1000)} ألف نسمة`);
  if (input.prosperity !== null) summary.push(prosperity >= 65 ? 'أسواق عامرة' : prosperity >= 40 ? 'حال متوسط' : 'ضيق في العيش');
  if (devastation >= 20) summary.push('آثار خراب');
  if (input.famine) summary.push('جوع');
  if (input.disease) summary.push('وباء');
  if (input.siege) summary.push('محاصرة');
  if (input.rebels) summary.push('ثوار');

  return {
    seed, season, terrain: input.terrain, river: input.river, coastal: input.coastal, houses, landmarks, creations, decrees, walls, harbour, fields, stalls,
    tents, palms, lanterns, people, ruins, smoke, sick: input.disease, rebels: !!input.rebels, population: pop, summary,
  };
}
