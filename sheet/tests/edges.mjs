// the awkward hands: a crossing, an almost-closed loop, two strokes, a fix
import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const T = await open('phone');
await sleep(900);
// 1. a figure of eight: the visitor points at the crossing
await stroke(T, [[100, 300], [300, 600], [300, 300], [100, 600], [102, 304]], { tremor: 0.3 });
await sleep(400);
let s = await state(T);
console.log('eight: cross', JSON.stringify(s.cross), 'poly', s.poly);
await waitFor(T, () => window.__app.sheet.fig.mode === 'point', null, 20000).catch(() => console.log('figure never pointed'));
await sleep(1500);
await shot(T, 'e-1-crossing');
s = await state(T);
console.log('fig', JSON.stringify(s.fig));
// 2. start over, elsewhere: an almost-closed loop, released 30 px short
await stroke(T, [[80, 330], [330, 330], [330, 640], [80, 640], [80, 362]], { tremor: 0.4 });
await sleep(900);
s = await state(T);
console.log('almost closed -> loop', s.hasLoop, 'poly', JSON.stringify(s.poly), 'cross', s.cross);
await shot(T, 'e-2-almost');
// 3. fix-style edit before entering: redraw the bottom wall outward (patch)
await stroke(T, [[140, 640], [160, 700], [270, 700], [290, 640]], { tremor: 0.3 });
await sleep(900);
s = await state(T);
console.log('patched poly', JSON.stringify(s.poly));
await shot(T, 'e-3-patched');
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable, null, 25000).catch(() => console.log('no knock after patch'));
await shot(T, 'e-4-knock');
// 4. two strokes: lift the pen halfway and carry on from the end
await T.page.reload();
await T.page.waitForFunction(() => window.__app && window.__app.world, null, { timeout: 30000 });
await sleep(900);
s = await state(T);
console.log('fresh launch: loop', s.hasLoop, 'entered', s.entered, 'model', s.model);
await stroke(T, [[90, 280], [320, 280], [320, 600]], { tremor: 0.3 });
await sleep(300);
await stroke(T, [[321, 603], [90, 600], [91, 283]], { tremor: 0.3 });
await sleep(900);
s = await state(T);
console.log('two strokes -> loop', s.hasLoop, 'poly', JSON.stringify(s.poly));
await shot(T, 'e-5-twostrokes');
console.log(T.errors.filter((e) => !/GPU stall/.test(e)).join('\n'));
await T.browser.close();
