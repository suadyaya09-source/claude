// After deployment: request every destination URL and report its HTTP status.
//   node tools/check_live.mjs [--concurrency 8]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Node's fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY is set at start-up
// (Node >= 22.21): behind a proxy, run again with it.
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, ['--no-warnings', ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
  process.exit(r.status ?? 1);
}
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest/destinations.json'), 'utf8'));
const conc = Number(process.argv[process.argv.indexOf('--concurrency') + 1]) || 8;
const queue = [...man.destinations];
const results = [];
async function worker() {
  while (queue.length) {
    const d = queue.shift();
    let status = 0, ok = false, title = '';
    try {
      const r = await fetch(d.url, { redirect: 'follow' });
      status = r.status; ok = r.ok;
      const html = await r.text();
      title = (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || '';
      ok = ok && (title === d.title || title === d.titleAr);
    } catch (e) { status = String(e.cause?.code || e.message); }
    results.push({ index: d.index, url: d.url, status, ok, title });
  }
}
await Promise.all(Array.from({ length: conc }, worker));
results.sort((a, b) => a.index - b.index);
const bad = results.filter((r) => !r.ok);
fs.mkdirSync(path.join(ROOT, 'out/validation'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'out/validation/live.json'), JSON.stringify({ checked: results.length, ok: results.length - bad.length, results }, null, 1));
console.log(`${results.length - bad.length}/${results.length} destinations live with the expected title`);
for (const r of bad.slice(0, 15)) console.log(`  ${r.status}  ${r.url}`);
process.exit(bad.length ? 1 : 0);
