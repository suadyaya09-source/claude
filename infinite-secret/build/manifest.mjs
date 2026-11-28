// Generates manifest/destinations.json: the single source of truth that maps
// every film frame to its destination (slug, URL, experience recipe, content).
// Deterministic: the same config always yields the same manifest.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'project.config.json'), 'utf8'));
const flagships = JSON.parse(fs.readFileSync(path.join(ROOT, 'sites/flagship/flagships.json'), 'utf8'));
const vocab = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/vocabulary.json'), 'utf8'));
const recipe = JSON.parse(fs.readFileSync(path.join(ROOT, 'sites/worlds/recipe.json'), 'utf8'));

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(0x11A);
const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function urlFor(slug) {
  return cfg.urlTemplate.replace('{base}', cfg.baseUrl.replace(/\/$/, '')).replace('{slug}', slug);
}

// ---- unique poetic slugs (adjective-noun), never colliding with flagships
const reserved = new Set(flagships.map((f) => f.slug));
const pairs = [];
for (const a of vocab.adjectives) for (const n of vocab.nouns) {
  const slug = `${a.en}-${n.en}`;
  if (!reserved.has(slug)) pairs.push({ a, n, slug });
}
const pool = shuffle(pairs);
const usedA = new Map(), usedN = new Map();
function takePair(prev) {
  for (let k = 0; k < pool.length; k++) {
    const p = pool[k];
    if (prev && (p.a.en === prev.a.en || p.n.en === prev.n.en)) continue;
    if ((usedA.get(p.a.en) || 0) >= 16 || (usedN.get(p.n.en) || 0) >= 13) continue;
    pool.splice(k, 1);
    usedA.set(p.a.en, (usedA.get(p.a.en) || 0) + 1);
    usedN.set(p.n.en, (usedN.get(p.n.en) || 0) + 1);
    return p;
  }
  throw new Error('slug pool exhausted');
}

function arTitle(a, n) {
  // Arabic: noun then adjective, adjective agrees with the noun's gender
  return `${n.ar} ${n.g === 'f' ? a.arF : a.arM}`;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- recipe axes with "never the same as the neighbour" constraints
function pickNot(list, avoid, r) {
  const options = list.filter((x) => !avoid.includes(x));
  return options[Math.floor(r() * options.length)];
}

const N = cfg.destinations;
const every = cfg.flagshipEvery;
const out = [];
let prevPair = null, prev = {};
const langCycle = shuffle(Array.from({ length: N }, (_, i) => (i % 25 < 9 ? 'ar' : i % 25 < 17 ? 'en' : 'bi')));
const worldBag = [];
for (let i = 0; i < N; i++) {
  const frame = i;
  if (i % every === 0 && i / every < flagships.length) {
    const f = flagships[i / every];
    out.push({ index: i, frame, kind: 'flagship', id: f.id, slug: f.slug, url: urlFor(f.slug),
      title: f.title, titleAr: f.titleAr, lang: f.lang });
    continue;
  }
  const p = takePair(prevPair); prevPair = p;
  if (!worldBag.length) worldBag.push(...shuffle(recipe.worlds.map((w) => w.id)));
  let world = worldBag.shift();
  if (world === prev.world) { worldBag.push(world); world = worldBag.shift(); }
  const palette = pickNot(recipe.palettes.map((x) => x.id), [prev.palette], rnd);
  const type = pickNot(recipe.type.map((x) => x.id), [prev.type], rnd);
  const layout = pickNot(recipe.layouts, [prev.layout], rnd);
  const reveal = pickNot(recipe.reveals, [prev.reveal], rnd);
  const intro = pickNot(recipe.intros, [prev.intro], rnd);
  const entry = { index: i, frame, kind: 'world', world, slug: p.slug, url: urlFor(p.slug),
    title: `${cap(p.a.en)} ${cap(p.n.en)}`, titleAr: arTitle(p.a, p.n), lang: langCycle[i],
    palette, type, layout, reveal, intro, seed: Math.floor(rnd() * 2 ** 31) };
  prev = entry;
  out.push(entry);
}

// sanity: uniqueness of slugs and URLs
const urls = new Set(out.map((d) => d.url));
if (urls.size !== N) throw new Error('duplicate URL in manifest');

const manifest = { generated: 'build/manifest.mjs', baseUrl: cfg.baseUrl, urlTemplate: cfg.urlTemplate,
  count: N, fps: cfg.film.fps, destinations: out };
fs.mkdirSync(path.join(ROOT, 'manifest'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'manifest/destinations.json'), JSON.stringify(manifest, null, 1));
console.log(`manifest: ${N} destinations (${out.filter((d) => d.kind === 'flagship').length} flagship, ${out.filter((d) => d.kind === 'world').length} generative)`);
