// usage: node render.js <w> <h> <out.mp4|still:t1,t2,..> [wav]
const path = require('path');
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const { chromium } = require(execSync('npm root -g').toString().trim() + '/playwright');
const FFMPEG = execSync('python3 -c "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"').toString().trim();

(async () => {
  const [w, h, out, wav, optJson] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  page.on('pageerror', e => console.error('pageerror', e.message));
  await page.goto('file://' + path.resolve(__dirname, 'film.html') + `?w=${w}&h=${h}`);
  await page.evaluate(() => window.ready);
  console.log('fonts ok:', await page.evaluate(() => window.FONTS_OK));
  const grab = (t, opt, type = 'image/jpeg', q = 0.95) => page.evaluate(([t, opt, type, q]) => {
    window.renderAt(t, opt || {}); return document.getElementById('c').toDataURL(type, q);
  }, [t, opt, type, q]);

  if (out.startsWith('still:')) {
    // still:<t>:<file.png>[;<t>:<file.png>...]  optJson applies per index as array
    const opts = optJson ? JSON.parse(optJson) : [];
    const jobs = out.slice(6).split(';');
    for (let i = 0; i < jobs.length; i++) {
      const [t, file] = jobs[i].split('@');
      const d = await grab(+t, opts[i] || {}, 'image/png');
      fs.writeFileSync(file, Buffer.from(d.split(',')[1], 'base64'));
      console.log('still', file);
    }
    await browser.close();
    return;
  }

  const FPS = 30, FRAMES = 30 * FPS;
  const ff = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-i', wav, '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = 0; f < FRAMES; f++) {
    const d = await grab(f / FPS);
    if (!ff.stdin.write(Buffer.from(d.split(',')[1], 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
    if (f % 150 === 0) console.log('frame', f, ((Date.now() - t0) / 1000).toFixed(1) + 's');
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  await browser.close();
  console.log('done', out, ((Date.now() - t0) / 1000).toFixed(1) + 's');
})();
