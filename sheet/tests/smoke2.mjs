import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const T = await open('phone');
await sleep(1500);
await stroke(T, [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]], { tremor: 0.6 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable, null, 25000);
await sleep(2500);
const s = await state(T);
await tap(T, s.door.q.x, s.door.q.y);
await sleep(700);
await shot(T, '05-opening');
await sleep(1400);
await shot(T, '06-opened');
const t0 = Date.now();
for (let i = 0; i < 6; i++) { await sleep(700); await shot(T, '07-descent-' + i); }
try { await waitFor(T, () => window.__app.world.mode === 'inside', null, 60000); } catch (e) { console.log('not inside'); }
console.log('descent ms', Date.now() - t0);
await sleep(4000);
await shot(T, '08-inside');
console.log(JSON.stringify(await state(T)));
console.log(T.errors.join('\n'));
await T.browser.close();
