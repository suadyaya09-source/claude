// Headless smoke test: open destinations, interact like a visitor, collect
// console errors and screenshots (before and after the reveal).
//   node tests/sites.smoke.mjs                 one site per world + all flagships
//   node tests/sites.smoke.mjs --all           every destination (slow)
//   node tests/sites.smoke.mjs slug1 slug2
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/usr/lib/node_modules/playwright')); }
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest/destinations.json'), 'utf8'));
const args = process.argv.slice(2);
let picks;
if (args.includes('--all')) picks = manifest.destinations;
else if (args.filter((a) => !a.startsWith('--')).length) picks = manifest.destinations.filter((d) => args.includes(d.slug));
else {
  const byWorld = new Map();
  for (const d of manifest.destinations) if (d.kind === 'world' && !byWorld.has(d.world)) byWorld.set(d.world, d);
  picks = [...manifest.destinations.filter((d) => d.kind === 'flagship'), ...byWorld.values()];
}
picks = picks.filter((d) => fs.existsSync(path.join(ROOT, 'dist', d.slug, 'index.html')));
const shots = path.join(ROOT, 'out/qa');
fs.mkdirSync(shots, { recursive: true });
const port = 8000 + Math.floor(Math.random() * 900);
const server = spawn('node', [path.join(ROOT, 'tools/serve.mjs'), `--port=${port}`], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const results = [];
const vp = args.includes('--mobile') ? { width: 390, height: 844 } : { width: 1280, height: 800 };
for (const d of picks) {
  const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const t0 = Date.now();
  await page.goto(`http://localhost:${port}/${d.slug}/?qa=reveal`, { waitUntil: 'load' });
  await page.waitForTimeout(1800);
  for (let i = 0; i < 14; i++) {
    const x = vp.width * (0.3 + 0.4 * Math.sin(i * 0.7)), y = vp.height * (0.35 + 0.3 * Math.cos(i * 0.5));
    await page.mouse.move(x, y, { steps: 4 });
    if (i % 3 === 0) { await page.mouse.down(); await page.waitForTimeout(120); await page.mouse.up(); }
  }
  await page.screenshot({ path: path.join(shots, `${d.slug}-a.png`) });
  await page.waitForTimeout(4200);
  await page.screenshot({ path: path.join(shots, `${d.slug}-b.png`) });
  const text = await page.evaluate(() => (document.querySelector('.message, [data-final]') || {}).textContent || '');
  results.push({ slug: d.slug, kind: d.kind, world: d.world || d.id, errors, ms: Date.now() - t0, text: text.slice(0, 80) });
  console.log(`${errors.length ? 'FAIL' : 'ok  '} ${d.slug.padEnd(22)} ${String(d.world || d.id).padEnd(13)} ${errors.slice(0, 2).join(' | ').slice(0, 160)}`);
  await page.close();
}
await browser.close();
server.kill();
fs.writeFileSync(path.join(shots, 'results.json'), JSON.stringify(results, null, 1));
const bad = results.filter((r) => r.errors.length);
console.log(`${results.length - bad.length}/${results.length} without errors`);
process.exit(bad.length ? 1 : 0);
