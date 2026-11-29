import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const T = await open('phone');
await sleep(2600);
await shot(T, '01-blank');
// a plain rectangle, drawn by hand
await stroke(T, [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]], { tremor: 1.2 });
await sleep(300);
console.log(JSON.stringify(await state(T)));
await shot(T, '02-closed');
await sleep(2500);
await shot(T, '03-walking');
try { await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable, null, 25000); } catch (e) { console.log('no knock', JSON.stringify(await state(T))); }
await sleep(900);
await shot(T, '04-knocked');
console.log(JSON.stringify(await state(T)));
console.log(T.errors.join('\n'));
await T.browser.close();
