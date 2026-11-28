// Builds every destination into dist/<slug>/ as a fully self-contained site:
// its own index.html, runtime copy, fonts, styles, scripts and content.
// Any folder can be deployed alone (its own origin, subdomain or host).
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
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

const pieces = new Map();
for (const c of recipe.categories) for (const e of json(`content/ar/${c.id}.json`)) pieces.set(e.id, { ...e, category: c.id });
const arNum = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]).replace('.', '٫');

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
const fmtName = (s) => String(s).replaceAll('{name}', identity.name.ar).replaceAll('{sender}', identity.sender.ar);
const fillFrame = (s, frame) => String(s).replaceAll('{frame}', arNum(frame)).replaceAll('{sec}', arNum((frame / 60).toFixed(2)));

function page({ title, lang, palette, fonts, site, body = '', three = false, bodyClass = '' }) {
  const dir = 'rtl';
  const htmlLang = 'ar';
  const v = (name, pkg, fallback) => (pkg ? `--${name}:'${familyOf(pkg)}',${fallback};` : '');
  const vars = `--bg:${palette.bg};--fg:${palette.fg};--accent:${palette.accent};--soft:${palette.soft};` +
    v('font-display', fonts.display || fonts.ar, 'serif') + v('font-text', fonts.text || fonts.arText || fonts.ar, 'serif') +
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
<body class="${bodyClass} is-ar">
${body}
<noscript><p style="padding:2em;max-width:36em">هذه الهدية الصغيرة تحتاج إلى تفعيل JavaScript في المتصفح.</p></noscript>
<script type="module" src="main.js"></script>
</body>
</html>
`;
}

function copyRuntime(siteDir, three) {
  for (const f of ['core.js', 'base.css']) fs.copyFileSync(path.join(ROOT, 'sites/_runtime', f), path.join(siteDir, f));
  if (three) fs.copyFileSync(path.join(ROOT, 'node_modules/three/build/three.module.min.js'), path.join(siteDir, 'three.module.min.js'));
}

function fontWants(fonts) {
  // every public page is Arabic: Arabic subsets plus Latin for digits and punctuation
  const out = [];
  const ar = fonts.ar || fonts.display, arText = fonts.arText || fonts.text || ar;
  if (ar) out.push({ pkg: ar, subsets: ['arabic', 'latin'], weights: fonts.arWeights || ['400'] });
  if (arText && arText !== ar) out.push({ pkg: arText, subsets: ['arabic', 'latin'], weights: fonts.arTextWeights || ['400'] });
  if (fonts.latin) out.push({ pkg: fonts.latin, subsets: ['latin'], weights: ['400'] });
  return out;
}

// ------------------------------------------------------------------ build
fs.mkdirSync(DIST, { recursive: true });
const report = { flagship: 0, world: 0, bytes: 0 };
const worldHints = Object.fromEntries(recipe.worlds.map((w) => [w.id, w.verb]));

for (const d of manifest.destinations) {
  const siteDir = path.join(DIST, d.slug);
  if (d.kind === 'world') {
    if (only && !only.includes(d.slug) && !only.includes('worlds')) continue;
    fs.rmSync(siteDir, { recursive: true, force: true });
    fs.mkdirSync(siteDir, { recursive: true });
    const palette = recipe.palettes.find((p) => p.id === d.palette);
    const type = recipe.type.find((x) => x.id === d.type);
    const fonts = { ar: type.display, arText: type.text };
    const piece = pieces.get(d.piece);
    if (!piece) throw new Error(`missing message ${d.piece} for ${d.slug}`);
    const cat = recipe.categories.find((c) => c.id === d.category);
    copyRuntime(siteDir, false);
    writeFonts(siteDir, fontWants(fonts));
    fs.copyFileSync(path.join(ROOT, 'sites/worlds/shell.js'), path.join(siteDir, 'main.js'));
    fs.copyFileSync(path.join(ROOT, 'sites/worlds/shell.css'), path.join(siteDir, 'style.css'));
    fs.copyFileSync(path.join(ROOT, `sites/worlds/${d.world}.js`), path.join(siteDir, 'world.js'));
    const site = { kind: 'world', index: d.index, slug: d.slug, lang: 'ar', world: d.world, seed: d.seed, category: d.category,
      palette, layout: d.layout, reveal: d.reveal, intro: d.intro, typeId: d.type, title: d.title,
      message: fillFrame(fmtName(piece.text), d.frame), kicker: cat.kickers[d.seed % cat.kickers.length],
      signature: fmtName(d.signature), hint: worldHints[d.world], identity };
    fs.writeFileSync(path.join(siteDir, 'index.html'), page({ title: d.title, lang: 'ar', palette, fonts, site,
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
    writeFonts(siteDir, fontWants(meta.fonts));
    for (const file of fs.readdirSync(src)) {
      if (['site.json', 'body.html'].includes(file)) continue;
      fs.cpSync(path.join(src, file), path.join(siteDir, file), { recursive: true });
      // a relative import instead of the import map, so iOS before 16.4 (no import maps) still runs
      if (file.endsWith('.js') && meta.three) {
        const f2 = path.join(siteDir, file);
        fs.writeFileSync(f2, fs.readFileSync(f2, 'utf8').replace(/from 'three';/g, "from './three.module.min.js';"));
      }
    }
    if (meta.frameImage) {
      // the very frame of the film that carries this site's code. A still is
      // cut from the 4K render into media/stills/ (committed, so CI builds have
      // it too) and copied next to the page.
      const tag = `f${String(d.frame).padStart(4, '0')}`;
      const full = path.join(ROOT, 'out/frames', `${tag}.png`), still = path.join(ROOT, 'media/stills', `${tag}.jpg`);
      if (fs.existsSync(full) && (!fs.existsSync(still) || fs.statSync(full).mtimeMs > fs.statSync(still).mtimeMs)) {
        fs.mkdirSync(path.dirname(still), { recursive: true });
        execFileSync('python3', ['-c', 'import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert("RGB");im.thumbnail((1280,720),Image.LANCZOS);im.save(sys.argv[2],quality=84,optimize=True,progressive=True)', full, still]);
      }
      if (fs.existsSync(still)) fs.copyFileSync(still, path.join(siteDir, 'frame.jpg'));
      else { console.warn(`! ${f.slug}: no still of film frame ${tag}`); if (process.argv.includes('--strict')) process.exit(1); }
    }
    const body = fs.existsSync(path.join(src, 'body.html')) ? fs.readFileSync(path.join(src, 'body.html'), 'utf8') : '';
    const fill = (v) => (typeof v === 'string' ? fillFrame(fmtName(v), d.frame) : Array.isArray(v) ? v.map(fill) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v);
    const site = { kind: 'flagship', id: f.id, index: d.index, slug: f.slug, lang: 'ar', seed: 1000 + Number(f.id),
      title: { ar: f.title }, content: fill(content), identity, palette: meta.palette };
    const title = f.title;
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
console.log(`built ${report.flagship} flagship + ${report.world} generated sites; dist ${(report.bytes / 1e6).toFixed(1)} MB`);
if (missing.length) {
  console.log(`missing ${missing.length} destinations: ${missing.slice(0, 8).map((d) => d.slug).join(', ')}${missing.length > 8 ? ' ...' : ''}`);
  if (process.argv.includes('--strict')) process.exit(1);
}
