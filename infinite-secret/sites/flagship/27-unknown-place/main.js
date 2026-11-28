// 27 — رسالة من مكان مجهول: a field of interference that only calms while you
// hold it; when the signal resolves, a message is left standing in the light.
import * as R from './core.js';

const C = R.SITE.content;
const cv = R.el('canvas', { class: 'stage' }); document.body.prepend(cv);
const gl = cv.getContext('webgl', { antialias: false, premultipliedAlpha: false });
const VS = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';
const FS = `precision mediump float;
uniform vec2 uR; uniform float uT; uniform float uK; uniform vec2 uM; uniform float uHold; uniform float uEnd;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * n(p); p = p * 2.03 + 11.7; a *= .5; } return s; }
void main(){
  vec2 uv = (gl_FragCoord.xy - .5 * uR) / min(uR.x, uR.y);
  float k = uK;
  // domain warping: violent at first, slower and smoother as the signal resolves
  float sp = mix(1.2, .12, k);
  vec2 q = vec2(fbm(uv * 3. + uT * sp), fbm(uv * 3. + 5.2 - uT * sp));
  vec2 r = vec2(fbm(uv * 3. + 4. * q + 1.7 + uT * .15 * sp), fbm(uv * 3. + 4. * q + 9.2));
  float f = fbm(uv * 3. + 4. * r);
  // static that fades with understanding
  float st = h(gl_FragCoord.xy + floor(uT * 30.)) * (1. - k) * .55;
  // the light that was always behind the noise
  float d = length(uv - (uM - .5 * uR) / min(uR.x, uR.y) * uHold * .25);
  float core = exp(-d * d * mix(30., 3., k)) * k;
  vec3 a = vec3(.02, .05, .06), b = vec3(.25, .62, .58), c = vec3(1., .95, .86);
  vec3 col = mix(a, b, f * f * (1.1 - k * .4));
  col = mix(col, c, clamp(core, 0., 1.) * .85);
  col += st;
  // scanlines that ease out
  col *= 1. - (1. - k) * .18 * step(.5, fract(gl_FragCoord.y * .5));
  // calm vignette at the end
  col *= mix(1., 1.15 - length(uv) * .6, k);
  // once the words arrive the light steps back behind them
  col = mix(col, col * vec3(.32, .42, .44), uEnd);
  gl_FragColor = vec4(col, 1.);
}`;
const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); gl.useProgram(prog);
const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
const U = Object.fromEntries(['uR', 'uT', 'uK', 'uM', 'uHold', 'uEnd'].map((n) => [n, gl.getUniformLocation(prog, n)]));
// the field renders at a gentle resolution: it is noise, it does not need retina pixels
const dpr = Math.min(1.25, devicePixelRatio || 1);
function resize() { cv.width = Math.floor(innerWidth * dpr); cv.height = Math.floor(innerHeight * dpr); gl.viewport(0, 0, cv.width, cv.height); }
addEventListener('resize', resize); resize();

let endK = 0, k = 0, holding = false, mx = innerWidth / 2, my = innerHeight / 2, stageI = -1, finished = false, hum = 0;
const ring = R.$('#ring'), circ = ring.querySelector('circle');
const down = (e) => { if (finished) return; holding = true; mx = e.clientX; my = e.clientY; ring.classList.add('on'); };
const up = () => { holding = false; ring.classList.remove('on'); };
cv.addEventListener('pointerdown', down);
addEventListener('pointermove', (e) => { if (holding) { mx = e.clientX; my = e.clientY; } });
addEventListener('pointerup', up); addEventListener('pointercancel', up);
cv.addEventListener('contextmenu', (e) => e.preventDefault());
const cryptic = R.$('#cryptic');
function setStage(i) {
  stageI = i; cryptic.classList.remove('on');
  setTimeout(() => { cryptic.textContent = C.cryptic[i]; cryptic.classList.add('on'); }, 500);
  R.sound.tone([220, 277.18, 329.63][i], 2.4, { type: 'sine', gain: 0.05 });
}
async function finale() {
  finished = true; holding = false; ring.classList.remove('on'); cryptic.classList.remove('on');
  R.sound.pad([220, 277.18, 329.63, 440], 10, 0.045);
  await R.wait(1200);
  await R.reveal(R.$('#final p'), C.message, 'ink', { duration: 3200 });
  R.signoff(R.$('#final p'), C.signature, { delay: 1100 });
}
R.sound.toggle();
const P = R.pointer(cv);
let ghostHold = 0;
R.loop((dt, t) => {
  // a visitor who only watches: the page holds itself, patiently
  if (!finished && P.idle() > 7) { ghostHold += dt; holding = ghostHold % 9 < 6.5; mx = innerWidth / 2; my = innerHeight * 0.55; }
  else ghostHold = 0;
  if (!finished) k = R.clamp(k + (holding ? dt * 0.11 : -dt * 0.025), 0, 1);
  else k = R.lerp(k, 1, dt);
  const thresholds = [0.12, 0.42, 0.72];
  for (let i = thresholds.length - 1; i >= 0; i--) if (k > thresholds[i] && stageI < i) { setStage(i); break; }
  if (k >= 0.999 && !finished) finale();
  if (holding && t - hum > 0.9 && !finished) { hum = t; R.sound.noise(0.6, 0.02 * (1 - k), 600 + k * 2400); }
  circ.style.strokeDashoffset = 276.5 * (1 - k);
  ring.style.left = mx + 'px'; ring.style.top = my + 'px';
  gl.uniform2f(U.uR, cv.width, cv.height); gl.uniform1f(U.uT, t); gl.uniform1f(U.uK, R.ease.inOut(k));
  gl.uniform2f(U.uM, mx * dpr, (innerHeight - my) * dpr); gl.uniform1f(U.uHold, finished ? 0 : 1);
  endK = R.lerp(endK, finished ? 1 : 0, dt * 0.7); gl.uniform1f(U.uEnd, endK);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('dot', { title: R.SITE.title.ar, min: QA ? 300 : 2400 }).then(() => {
  const h = R.hint(C.hint);
  cv.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) k = 0.995;
});
