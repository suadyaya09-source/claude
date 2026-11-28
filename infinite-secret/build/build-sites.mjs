// Builds every destination into dist/<slug>/ as a fully self-contained site:
// its own index.html, runtime copy, fonts, styles, scripts and content.
// Any folder can be deployed alone (its own origin, subdomain or host).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(rd(p));
const cfg = json('project.config.json');
const manifest = json('manifest/destinations.json');
const recipe = json('sites/worlds/recipe.json');
const identity = json('content/identity.json');
const flagships = json('sites/flagship/flagships.json');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;

const lines = (file) => rd(file).split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
const pools = { en: lines('content/lines.en.txt'), ar: lines('content/lines.ar.txt') };

// ------------------------------------------------------------------ fonts
const fontCache = new Map();
function fontBlocks(pkg) {
  if (fontCache.has(pkg)) return fontCache.get(pkg);
  const dir = path.join(ROOT, 'node_modules/@fontsource', pkg);
  const blocks = [];
  for (const f of ['index.css', '400-italic.css', '700.css', '300.css', '500.css', '600.css']) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) continue;
    const css = fs.readFileSync(p, 'utf8');
    for (const m of css.matchAll(/\/\* ([\w-]+) \*\/\s*@font-face\s*\{([^}]*)\}/g)) {
      const body = m[2];
      const family = /font-family:\s*'([^']+)'/.exec(body)[1];
      const file = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(body)[1];
      const range = (/unicode-range:\s*([^;]+);/.exec(body) || [])[1];
      const weight = /font-weight:\s*(\d+)/.exec(body)[1];
      const style = /font-style:\s*(\w+)/.exec(body)[1];
      const subset = m[1].replace(`${pkg}-`, '').replace(/-\d+-(normal|italic)$/, '');
      blocks.push({ id: m[1], family, file, range, weight, style, subset, src: path.join(dir, 'files', file) });
    }
  }
  fontCache.set(pkg, blocks);
  return blocks;
}
const familyOf = (pkg) => (fontBlocks(pkg)[0] || {}).family || pkg;

function writeFonts(siteDir, wants) {
  // wants: [{pkg, subsets:[...], weights:['400'], italic:bool}]
  fs.mkdirSync(path.join(siteDir, 'fonts'), { recursive: true });
  const css = [];
  const seen = new Set();
  for (const w of wants) {
    if (!w || !w.pkg) continue;
    for (const b of fontBlocks(w.pkg)) {
      if (!w.subsets.includes(b.subset)) continue;
      if (!(w.weights || ['400']).includes(b.weight)) continue;
      if (b.style === 'italic' && !w.italic) continue;
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      fs.copyFileSync(b.src, path.join(siteDir, 'fonts', b.file));
      css.push(`@font-face{font-family:'${b.family}';font-style:${b.style};font-weight:${b.weight};font-display:swap;src:url(fonts/${b.file}) format('woff2');${b.range ? `unicode-range:${b.range};` : ''}}`);
    }
  }
  fs.writeFileSync(path.join(siteDir, 'fonts.css'), css.join('\n') + '\n');
}

// ------------------------------------------------------------------ page template
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtName = (s, lang) => String(s).replaceAll('{name}', identity.name[lang] || identity.name.en);

function page({ title, lang, palette, fonts, site, body = '', three = false, bodyClass = '' }) {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const htmlLang = lang === 'bi' ? 'en' : lang;
  const v = (name, pkg, fallback) => (pkg ? `--${name}:'${familyOf(pkg)}',${fallback};` : '');
  const vars = `--bg:${palette.bg};--fg:${palette.fg};--accent:${palette.accent};--soft:${palette.soft};` +
    v('font-display', fonts.display, 'Georgia,serif') + v('font-text', fonts.text, 'Georgia,serif') +
    v('font-ar', fonts.ar, "'Noto Naskh Arabic',serif") + v('font-ar-text', fonts.arText || fonts.ar, 'serif');
  const icon = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="${palette.bg}"/><circle cx="8" cy="8" r="3" fill="${palette.accent}"/></svg>`)}`;
  const importmap = three ? `<script type="importmap">{"imports":{"three":"./three.module.min.js"}}</script>\n` : '';
  return `<!doctype html>
<html lang="${htmlLang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="${palette.bg}">
<title>${esc(title)}</title>
<link rel="icon" href="${icon}">
<link rel="stylesheet" href="fonts.css">
<link rel="stylesheet" href="base.css">
<style>:root{${vars}}</style>
<link rel="stylesheet" href="style.css">
${importmap}<script>window.__SITE__=${JSON.stringify(site).replace(/</g, '\\u003c')};</script>
</head>
<body class="${bodyClass}${lang === 'ar' ? ' is-ar' : ''}">
${body}
<noscript><p style="padding:2em;max-width:36em">${lang === 'ar' ? 'هذه التجربة تحتاج إلى JavaScript.' : 'This experience needs JavaScript to come alive.'}</p></noscript>
<script type="module" src="main.js"></script>
</body>
</html>
`;
}

function copyRuntime(siteDir, three) {
  for (const f of ['core.js', 'base.css']) fs.copyFileSync(path.join(ROOT, 'sites/_runtime', f), path.join(siteDir, f));
  if (three) fs.copyFileSync(path.join(ROOT, 'node_modules/three/build/three.module.min.js'), path.join(siteDir, 'three.module.min.js'));
}

const SUB = { en: ['latin', 'latin-ext'], ar: ['arabic'], bi: ['latin', 'latin-ext', 'arabic'] };
function fontWants(fonts, lang) {
  const latin = lang !== 'ar', arabic = lang !== 'en';
  const out = [];
  if (latin) {
    if (fonts.display) out.push({ pkg: fonts.display, subsets: SUB.en, italic: !!fonts.italic, weights: fonts.displayWeights || ['400'] });
    if (fonts.text) out.push({ pkg: fonts.text, subsets: SUB.en, italic: !!fonts.textItalic, weights: fonts.textWeights || ['400'] });
  }
  if (arabic) {
    if (fonts.ar) out.push({ pkg: fonts.ar, subsets: ['arabic', 'latin'], weights: fonts.arWeights || ['400'] });
    if (fonts.arText && fonts.arText !== fonts.ar) out.push({ pkg: fonts.arText, subsets: ['arabic', 'latin'], weights: ['400'] });
  }
  return out;
}

// ------------------------------------------------------------------ build
fs.mkdirSync(DIST, { recursive: true });
const counters = { en: 0, ar: 0 };
const take = (l) => {
  const v = pools[l][counters[l]++];
  if (!v) throw new Error(`content pool lines.${l}.txt exhausted at ${counters[l]}; add more lines`);
  return v;
};
const report = { flagship: 0, world: 0, bytes: 0 };
const worldHints = Object.fromEntries(recipe.worlds.map((w) => [w.id, { en: w.verb, ar: w.verbAr }]));

for (const d of manifest.destinations) {
  const siteDir = path.join(DIST, d.slug);
  if (d.kind === 'world') {
    // consume content in manifest order even when building a subset, so assignment is stable
    const msg = { en: d.lang !== 'ar' ? take('en') : null, ar: d.lang !== 'en' ? take('ar') : null };
    if (only && !only.includes(d.slug) && !only.includes('worlds')) continue;
    fs.rmSync(siteDir, { recursive: true, force: true });
    fs.mkdirSync(siteDir, { recursive: true });
    const palette = recipe.palettes.find((p) => p.id === d.palette);
    const type = recipe.type.find((x) => x.id === d.type);
    const fonts = { display: type.display, text: type.text, ar: type.ar, arText: type.arText, italic: type.italic };
    copyRuntime(siteDir, false);
    writeFonts(siteDir, fontWants(fonts, d.lang));
    fs.copyFileSync(path.join(ROOT, 'sites/worlds/shell.js'), path.join(siteDir, 'main.js'));
    fs.copyFileSync(path.join(ROOT, 'sites/worlds/shell.css'), path.join(siteDir, 'style.css'));
    fs.copyFileSync(path.join(ROOT, `sites/worlds/${d.world}.js`), path.join(siteDir, 'world.js'));
    const site = { kind: 'world', index: d.index, slug: d.slug, lang: d.lang, world: d.world, seed: d.seed,
      palette, layout: d.layout, reveal: d.reveal, intro: d.intro, typeId: d.type,
      title: { en: d.title, ar: d.titleAr }, message: { en: msg.en && fmtName(msg.en, 'en'), ar: msg.ar && fmtName(msg.ar, 'ar') },
      hint: worldHints[d.world], identity };
    const title = d.lang === 'ar' ? d.titleAr : d.title;
    fs.writeFileSync(path.join(siteDir, 'index.html'), page({ title, lang: d.lang, palette, fonts, site,
      bodyClass: `world world-${d.world} layout-${d.layout} ${palette.dark ? 'dark' : 'light'}` }));
    report.world++;
  } else {
    if (only && !only.includes(d.slug) && !only.includes('flagships')) continue;
    const f = flagships.find((x) => x.id === d.id);
    const src = path.join(ROOT, 'sites/flagship', `${f.id}-${f.slug}`);
    if (!fs.existsSync(src)) { console.warn(`! flagship ${f.id} (${f.slug}) has no source yet`); continue; }
    fs.rmSync(siteDir, { recursive: true, force: true });
    fs.mkdirSync(siteDir, { recursive: true });
    const meta = JSON.parse(fs.readFileSync(path.join(src, 'site.json'), 'utf8'));
    const contentFile = path.join(ROOT, 'content/flagship', `${f.id}.json`);
    const content = fs.existsSync(contentFile) ? JSON.parse(fs.readFileSync(contentFile, 'utf8')) : {};
    copyRuntime(siteDir, !!meta.three);
    writeFonts(siteDir, fontWants(meta.fonts, f.lang));
    for (const file of fs.readdirSync(src)) {
      if (['site.json', 'body.html'].includes(file)) continue;
      fs.cpSync(path.join(src, file), path.join(siteDir, file), { recursive: true });
    }
    const body = fs.existsSync(path.join(src, 'body.html')) ? fs.readFileSync(path.join(src, 'body.html'), 'utf8') : '';
    const site = { kind: 'flagship', id: f.id, index: d.index, slug: f.slug, lang: f.lang, seed: 1000 + Number(f.id),
      title: { en: f.title, ar: f.titleAr }, content, identity, palette: meta.palette };
    const title = f.lang === 'ar' ? f.titleAr : f.title;
    fs.writeFileSync(path.join(siteDir, 'index.html'), page({ title, lang: f.lang, palette: meta.palette, fonts: meta.fonts,
      site, body, three: !!meta.three, bodyClass: `flagship f${f.id} ${meta.bodyClass || ''}`.trim() }));
    report.flagship++;
  }
}

// ------------------------------------------------------------------ the root is deliberately quiet
if (!only) {
  const quiet = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>.</title><style>html,body{margin:0;height:100%;background:#000}body{display:grid;place-items:center}i{width:6px;height:6px;border-radius:50%;background:#fff;animation:b 4s ease-in-out infinite}@keyframes b{0%,100%{opacity:.15}50%{opacity:.9}}</style></head><body><i></i></body></html>\n`;
  fs.writeFileSync(path.join(DIST, 'index.html'), quiet);
  fs.writeFileSync(path.join(DIST, '404.html'), quiet);
  fs.writeFileSync(path.join(DIST, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  fs.writeFileSync(path.join(DIST, '.nojekyll'), '');
}

// ------------------------------------------------------------------ verification
const missing = manifest.destinations.filter((d) => !fs.existsSync(path.join(DIST, d.slug, 'index.html')));
const du = (p) => fs.statSync(p).isDirectory() ? fs.readdirSync(p).reduce((s, f) => s + du(path.join(p, f)), 0) : fs.statSync(p).size;
report.bytes = du(DIST);
console.log(`built ${report.flagship} flagship + ${report.world} generative sites; dist ${(report.bytes / 1e6).toFixed(1)} MB; content used en=${counters.en}/${pools.en.length} ar=${counters.ar}/${pools.ar.length}`);
if (missing.length) {
  console.log(`missing ${missing.length} destinations: ${missing.slice(0, 8).map((d) => d.slug).join(', ')}${missing.length > 8 ? ' ...' : ''}`);
  if (process.argv.includes('--strict')) process.exit(1);
}
