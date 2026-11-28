// 22 — لو كانت الأمنيات نجومًا: a spiral galaxy where seven bright stars each
// hold one wish; once they are all read, they leave their arms and circle her name.
import * as THREE from 'three';
import * as R from './core.js';

const C = R.SITE.content;
const stage = R.el('canvas', { class: 'stage' });
document.body.prepend(stage);
const renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setClearColor(0x03030a);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
const galaxy = new THREE.Group(); scene.add(galaxy);
const rand = R.rng(2222);

// ---- the galaxy: four logarithmic arms of dust and stars
const N = innerWidth < 700 ? 26000 : 46000;
const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), seed = new Float32Array(N);
const inner = new THREE.Color('#ffd9a8'), outer = new THREE.Color('#8f7dff'), dust = new THREE.Color('#ff8fb8');
for (let i = 0; i < N; i++) {
  const r = Math.pow(rand(), 1.6) * 30 + 0.4, arm = Math.floor(rand() * 4), spin = r * 0.32;
  const a = arm * Math.PI / 2 + spin + (rand() - 0.5) * (0.9 / (0.5 + r * 0.08));
  const sp = Math.pow(rand(), 3) * (rand() < 0.5 ? 1 : -1) * (1.6 + r * 0.06);
  pos.set([Math.cos(a) * r + sp, (rand() - 0.5) * (2.2 / (1 + r * 0.15)) * (rand() < 0.1 ? 3 : 1), Math.sin(a) * r + sp * 0.7], i * 3);
  const c = inner.clone().lerp(outer, Math.min(1, r / 24)); if (rand() < 0.07) c.lerp(dust, 0.7);
  col.set([c.r, c.g, c.b], i * 3); size[i] = Math.pow(rand(), 8) * 5 + 0.8; seed[i] = rand() * 100;
}
const g = new THREE.BufferGeometry();
g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
g.setAttribute('color', new THREE.BufferAttribute(col, 3));
g.setAttribute('size', new THREE.BufferAttribute(size, 1));
g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
const mat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
  uniforms: { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uGlow: { value: 0 } },
  vertexShader: `attribute float size; attribute float seed; uniform float uTime; uniform float uPx; uniform float uGlow; varying vec3 vC; varying float vA;
    void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv;
      vA = (0.55 + 0.45 * sin(uTime * (0.5 + fract(seed) * 2.) + seed)) * (0.75 + uGlow * 0.5); vC = color;
      gl_PointSize = size * uPx * (60. / -mv.z); }`,
  fragmentShader: `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, 0., d); gl_FragColor = vec4(vC, a * a * vA); }`,
});
galaxy.add(new THREE.Points(g, mat));
// the core glow
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,230,190,1)'); gr.addColorStop(0.3, 'rgba(255,200,150,.35)'); gr.addColorStop(1, 'rgba(255,200,150,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
core.scale.set(14, 14, 1); galaxy.add(core);

// ---- seven wish stars, placed along the arms
const labels = R.el('div', { class: 'labels' }); document.body.append(labels);
const wishes = C.wishes.map((w, i) => {
  const r = 7 + i * 2.8, a = (i % 4) * Math.PI / 2 + r * 0.32;
  const home = new THREE.Vector3(Math.cos(a) * r, 0.4, Math.sin(a) * r);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color('#ffd49a'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  sp.scale.set(4.2, 4.2, 1); sp.position.copy(home); galaxy.add(sp);
  const lab = R.el('span'); lab.textContent = w.name; labels.append(lab);
  return { ...w, sp, home, lab, seen: false };
});
let seen = 0, gathering = 0, finished = false;
const card = R.$('#card');
async function open(w) {
  card.classList.remove('on'); await R.wait(220);
  card.querySelector('.name').textContent = w.name; card.querySelector('p').textContent = w.text; card.classList.add('on');
  R.sound.bell([392, 440, 493.88, 587.33, 659.25, 739.99, 783.99][wishes.indexOf(w)], { gain: 0.06 });
  if (!w.seen) { w.seen = true; w.lab.classList.add('seen'); seen++; if (seen === wishes.length) setTimeout(gather, 5200); }
}
// name ring: the wishes leave the galaxy and circle her name in the core
const nameSprite = (() => {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 400; const x = c.getContext('2d');
  x.font = `400 210px ${getComputedStyle(document.body).getPropertyValue('--font-ar')}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
  x.shadowColor = 'rgba(255,200,140,.9)'; x.shadowBlur = 40; x.fillStyle = '#fff3e0'; x.fillText(R.nameOf(), 512, 210);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0 }));
  sp.scale.set(15, 5.85, 1); scene.add(sp); return sp;
})();
async function gather() {
  if (gathering) return;
  gathering = 0.0001; card.classList.remove('on'); labels.classList.add('hide');
  const gl = R.$('#gather'); gl.textContent = C.gather; gl.classList.add('on');
  R.sound.pad([196, 246.94, 293.66, 392, 493.88], 10, 0.045);
  await R.wait(6000); gl.classList.remove('on');
  finished = true;
  await R.reveal(R.$('#final p'), C.final, 'rise', { stagger: 70 });
  R.signoff(R.$('#final p'), C.signature);
}
// ---- input: drag to orbit, tap a star to read it
let yaw = 0.3, pitch = 0.95, dist = 58, vy = 0.0, dragging = false, lx = 0, ly = 0, moved = 0;
stage.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; moved = 0; stage.setPointerCapture(e.pointerId); });
stage.addEventListener('pointermove', (e) => { if (!dragging) return; const dx = e.clientX - lx, dy = e.clientY - ly; moved += Math.abs(dx) + Math.abs(dy); vy = dx * 0.004; yaw += dx * 0.004; pitch = R.clamp(pitch - dy * 0.003, 0.25, 1.35); lx = e.clientX; ly = e.clientY; });
const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
stage.addEventListener('pointerup', (e) => {
  dragging = false; if (moved > 12 || gathering) return;
  v2.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  let best = null, bd = 0.13;
  const p = new THREE.Vector3();
  for (const w of wishes) { w.sp.getWorldPosition(p); p.project(camera); const d = Math.hypot(p.x - v2.x, (p.y - v2.y) * innerHeight / innerWidth); if (d < bd) { bd = d; best = w; } }
  if (best) open(best);
});
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); dist = innerWidth < innerHeight ? 74 : 54; }
addEventListener('resize', resize); resize();
R.sound.toggle();
const P = R.pointer(stage);
let ghostT = 0;
const tmp = new THREE.Vector3();
R.loop((dt, t) => {
  if (!dragging) { yaw += vy; vy *= 0.95; yaw += dt * 0.035; }
  if (gathering) { gathering = Math.min(1, gathering + dt / 5); pitch = R.lerp(pitch, 1.35, dt * 0.6); }
  const e = R.ease.inOut(gathering);
  const d = R.lerp(dist, dist * 0.62, e);
  camera.position.set(Math.cos(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.sin(yaw) * Math.cos(pitch) * d);
  camera.lookAt(0, 0, 0);
  galaxy.rotation.y = -t * 0.02;
  mat.uniforms.uTime.value = t; mat.uniforms.uGlow.value = e;
  // wish stars pulse, and in the end leave for the ring
  wishes.forEach((w, i) => {
    const ang = (i / wishes.length) * Math.PI * 2 + t * 0.25;
    const ring = tmp.set(Math.cos(ang) * 9, 0.2, Math.sin(ang) * 9).applyAxisAngle(new THREE.Vector3(0, 1, 0), t * 0.02);
    w.sp.position.copy(w.home).lerp(ring, e);
    const s = (w.seen ? 3.2 : 4.2) * (1 + 0.18 * Math.sin(t * 2.6 + i)); w.sp.scale.set(s, s, 1);
    // label follows the star on screen
    w.sp.getWorldPosition(tmp); tmp.project(camera);
    const behind = tmp.z > 1;
    w.lab.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * innerWidth}px, ${(-tmp.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, 16px)`;
    w.lab.style.visibility = behind ? 'hidden' : 'visible';
  });
  nameSprite.material.opacity = e;
  nameSprite.position.set(0, 1.5, 0);
  core.material.opacity = 1 - e * 0.6;
  renderer.render(scene, camera);
  if (P.idle() > 8 && !gathering && t - ghostT > 6) { ghostT = t; const w = wishes.find((x) => !x.seen); if (w) open(w); }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('iris', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  const h = R.hint(C.hint);
  stage.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { wishes.forEach((w) => { w.seen = true; }); seen = wishes.length; gather(); }
});
