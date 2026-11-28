// Generates manifest/destinations.json: frame i -> destination i.
// 30 hand-built flagships sit at every 20th frame; the other 570 frames get a
// generated experience whose world, typography, palette, layout, reveal and
// signature are chosen to suit the emotional category of its message, and
// never repeat what the neighbouring frame uses. Deterministic.
// Saud's manual choices in content/overrides.json win over everything.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const cfg = rd('project.config.json');
const flagships = rd('sites/flagship/flagships.json');
const vocab = rd('content/vocabulary.json');
const recipe = rd('sites/worlds/recipe.json');
const overrides = fs.existsSync(path.join(ROOT, 'content/overrides.json')) ? rd('content/overrides.json') : {};
const pools = Object.fromEntries(recipe.categories.map((c) => [c.id, rd(`content/ar/${c.id}.json`)]));

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(0x5A0D);
const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const urlFor = (slug) => cfg.urlTemplate.replace('{base}', cfg.baseUrl.replace(/\/$/, '')).replace('{slug}', slug);

// ---- unique poetic slugs (adjective-noun), never colliding with flagships
const reserved = new Set(flagships.map((f) => f.slug));
const pool = shuffle(vocab.adjectives.flatMap((a) => vocab.nouns.map((n) => ({ a, n, slug: `${a.en}-${n.en}` }))).filter((p) => !reserved.has(p.slug)));
const usedA = new Map(), usedN = new Map();
function takePair(prev) {
  for (let k = 0; k < pool.length; k++) {
    const p = pool[k];
    if (prev && (p.a.en === prev.a.en || p.n.en === prev.n.en)) continue;
    if ((usedA.get(p.a.en) || 0) >= 16 || (usedN.get(p.n.en) || 0) >= 13) continue;
    pool.splice(k, 1);
    usedA.set(p.a.en, (usedA.get(p.a.en) || 0) + 1); usedN.set(p.n.en, (usedN.get(p.n.en) || 0) + 1);
    return p;
  }
  throw new Error('slug pool exhausted');
}
const arTitle = (a, n) => `${n.ar} ${n.g === 'f' ? a.arF : a.arM}`;

// ---- category sequence: counts from the recipe, shuffled, no two neighbours alike
const N = cfg.destinations, every = cfg.flagshipEvery;
const genCount = N - flagships.length;
let cats = shuffle(recipe.categories.flatMap((c) => Array(c.count).fill(c.id)));
if (cats.length !== genCount) throw new Error(`category counts sum to ${cats.length}, need ${genCount}`);
for (let pass = 0; pass < 6; pass++) for (let i = 1; i < cats.length; i++) if (cats[i] === cats[i - 1]) {
  const j = cats.findIndex((c, k) => k > i + 1 && c !== cats[i] && cats[k - 1] !== cats[i] && (cats[k + 1] ?? '') !== cats[i]);
  if (j > 0) [cats[i], cats[j]] = [cats[j], cats[i]];
}

const use = { world: new Map(), type: new Map(), sig: new Map() };
function choose(kind, options, avoid) {
  const opts = options.filter((o) => !avoid.includes(o));
  const list = opts.length ? opts : options;
  const min = Math.min(...list.map((o) => use[kind]?.get(o) || 0));
  const least = list.filter((o) => (use[kind]?.get(o) || 0) <= min + 1);
  const pick = least[Math.floor(rnd() * least.length)];
  if (use[kind]) use[kind].set(pick, (use[kind].get(pick) || 0) + 1);
  return pick;
}
const pick = (arr, avoid) => { const o = arr.filter((x) => !avoid.includes(x)); return (o.length ? o : arr)[Math.floor(rnd() * (o.length ? o.length : arr.length))]; };

const cursor = Object.fromEntries(recipe.categories.map((c) => [c.id, 0]));
const out = [];
let prevPair = null, prev = {}, gi = 0;
const combos = new Set();
for (let i = 0; i < N; i++) {
  if (i % every === 0 && i / every < flagships.length) {
    const f = flagships[i / every];
    out.push({ index: i, frame: i, kind: 'flagship', id: f.id, slug: f.slug, url: urlFor(f.slug), title: f.title, titleAr: f.titleAr, lang: 'ar' });
    continue;
  }
  const cat = cats[gi++];
  const C = recipe.categories.find((c) => c.id === cat);
  const p = takePair(prevPair); prevPair = p;
  const piece = pools[cat][cursor[cat]++];
  if (!piece) throw new Error(`content pool ${cat} exhausted`);
  const sigs = [...(recipe.signatures[cat] || []), ...recipe.signatures.any];
  const entry = {
    index: i, frame: i, kind: 'world', category: cat, piece: piece.id,
    world: choose('world', C.worlds, [prev.world]), slug: p.slug, url: urlFor(p.slug),
    title: arTitle(p.a, p.n), titleAr: arTitle(p.a, p.n), titleEn: `${p.a.en} ${p.n.en}`, lang: 'ar',
    palette: null,
    type: choose('type', C.types, [prev.type]),
    layout: cat === 'poem' ? pick(['center', 'column'], [prev.layout]) : pick(recipe.layouts, [prev.layout]),
    reveal: pick(C.reveals, [prev.reveal]), intro: pick(recipe.intros, [prev.intro]),
    signature: choose('sig', sigs, [prev.signature]),
    seed: Math.floor(rnd() * 2 ** 31),
  };
  // the palette is chosen last so that no two sites share world + palette + type
  const free = recipe.palettes.map((x) => x.id).filter((id) => id !== prev.palette && !combos.has(`${entry.world}|${id}|${entry.type}`));
  entry.palette = pick(free.length ? free : recipe.palettes.map((x) => x.id), [prev.palette]);
  combos.add(`${entry.world}|${entry.palette}|${entry.type}`);
  Object.assign(entry, overrides[entry.slug] || {});
  prev = entry;
  out.push(entry);
}
if (new Set(out.map((d) => d.url)).size !== N) throw new Error('duplicate URL in manifest');
if (new Set(out.filter((d) => d.piece).map((d) => d.piece)).size !== genCount) throw new Error('a message is used twice');
const manifest = { generated: 'build/manifest.mjs', baseUrl: cfg.baseUrl, urlTemplate: cfg.urlTemplate, count: N, fps: cfg.film.fps, destinations: out };
fs.mkdirSync(path.join(ROOT, 'manifest'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'manifest/destinations.json'), JSON.stringify(manifest, null, 1));
console.log(`manifest: ${N} destinations (${out.filter((d) => d.kind === 'flagship').length} flagship, ${out.filter((d) => d.kind === 'world').length} generated)`);
