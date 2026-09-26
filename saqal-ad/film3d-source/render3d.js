// node render3d.js <w> <h> still <t@file.png;...>
// node render3d.js <w> <h> frames <outdir> <from> <to>
const path = require('path'), fs = require('fs');
const { execSync } = require('child_process');
const { chromium } = require(execSync('npm root -g').toString().trim() + '/playwright');
(async () => {
  const [w, h, mode, a, from, to] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 300, height: 300 } });
  page.on('pageerror', e => console.error('pageerror', e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.error('console', m.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:8765/index.html?w=${w}&h=${h}`);
  await page.waitForFunction(() => window.ready, null, { timeout: 120000 });
  await page.evaluate(() => window.ready);
  console.log('ready', await page.evaluate(() => JSON.stringify({ fonts: window.FONTS_OK, info: window.INFO })));
  const grab = (t, type, q) => page.evaluate(([t, type, q]) => window.renderFrame(t, type, q), [t, type, q]);
  if (mode === 'still') {
    for (const job of a.split(';')) { const [t, file] = job.split('@'); const t0 = Date.now(); const d = await grab(+t, 'image/png', 1); fs.writeFileSync(file, Buffer.from(d.split(',')[1], 'base64')); console.log('still', file, Date.now() - t0, 'ms'); }
  } else {
    fs.mkdirSync(a, { recursive: true });
    const t0 = Date.now();
    for (let f = +from; f < +to; f++) {
      const file = path.join(a, String(f).padStart(5, '0') + '.jpg');
      if (fs.existsSync(file)) continue;
      const d = await grab(f / 24, 'image/jpeg', 0.94);
      fs.writeFileSync(file + '.tmp', Buffer.from(d.split(',')[1], 'base64')); fs.renameSync(file + '.tmp', file);
      if (f % 24 === 0) console.log('frame', f, ((Date.now() - t0) / 1000).toFixed(0) + 's');
    }
    console.log('done', from, to, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  await browser.close();
})();
