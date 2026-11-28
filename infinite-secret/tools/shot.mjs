// Ad-hoc screenshots: node tools/shot.mjs <slug> <out.png> [wait ms] [wheel steps] [query]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [slug, out, wait = '3500', wheel = '0', query = ''] = process.argv.slice(2);
const port = 9100 + Math.floor(Math.random() * 500);
const srv = spawn('node', [new URL('./serve.mjs', import.meta.url).pathname, `--port=${port}`], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(`http://localhost:${port}/${slug}/${query}`);
await p.waitForTimeout(2600);
for (let i = 0; i < Number(wheel); i++) { await p.mouse.wheel(0, 120); await p.waitForTimeout(40); }
await p.waitForTimeout(Number(wait));
await p.screenshot({ path: out });
console.log(errs.length ? errs.join('\n') : 'no errors');
await b.close(); srv.kill();
