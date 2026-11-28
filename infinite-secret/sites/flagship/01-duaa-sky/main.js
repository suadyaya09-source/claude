// 01 — The Universe That Knows Your Name
import * as THREE from 'three';
import * as R from './core.js';

const C = R.SITE.content;
const stage = R.el('canvas', { class: 'stage' });
document.body.prepend(stage);
const renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
camera.position.set(0, 0, 0.01);
const sky = new THREE.Group();
scene.add(sky);
const rand = R.rng(20250);

// ---- the field: thousands of stars on a deep shell, twinkling in a shader
const N = 9000;
const pos = new Float32Array(N * 3), size = new Float32Array(N), seed = new Float32Array(N), tint = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const u = rand() * 2 - 1, th = rand() * Math.PI * 2, r = 300 + rand() * 500, s = Math.sqrt(1 - u * u);
  // a faint galactic band: denser near one great circle
  const band = rand() < 0.45 ? (rand() - 0.5) * 0.35 : u;
  const ss = Math.sqrt(1 - band * band);
  pos.set([Math.cos(th) * (rand() < 0.45 ? ss : s) * r, (rand() < 0.45 ? band : u) * r, Math.sin(th) * (rand() < 0.45 ? ss : s) * r], i * 3);
  size[i] = Math.pow(rand(), 6) * 7 + 1.2; seed[i] = rand() * 100; tint[i] = rand();
}
const g = new THREE.BufferGeometry();
g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
g.setAttribute('size', new THREE.BufferAttribute(size, 1));
g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
g.setAttribute('tint', new THREE.BufferAttribute(tint, 1));
const starMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uDim: { value: 1 } },
  vertexShader: `attribute float size; attribute float seed; attribute float tint; uniform float uTime; uniform float uPx; uniform float uDim;
    varying float vA; varying vec3 vC;
    void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv;
      float tw = 0.65 + 0.35 * sin(uTime * (0.6 + fract(seed) * 2.4) + seed);
      vA = tw * uDim; vC = mix(vec3(1.,.86,.72), vec3(.72,.82,1.), tint);
      gl_PointSize = size * uPx * (0.8 + 0.4 * tw); }`,
  fragmentShader: `varying float vA; varying vec3 vC;
    void main(){ vec2 p = gl_PointCoord - .5; float d = length(p); float a = smoothstep(.5,.0,d); a *= a; gl_FragColor = vec4(vC, a * vA); }`,
});
sky.add(new THREE.Points(g, starMat));

// ---- the message stars
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(200,220,255,.9)'); gr.addColorStop(0.35, 'rgba(150,180,255,.25)'); gr.addColorStop(1, 'rgba(150,180,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(220,230,255,.5)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(64, 8); x.lineTo(64, 120); x.moveTo(8, 64); x.lineTo(120, 64); x.stroke();
  return new THREE.CanvasTexture(c);
})();
const special = C.stars.map((msg, i) => {
  const yaw = (i / C.stars.length) * Math.PI * 2 + rand() * 0.3, pitch = (rand() - 0.5) * 0.9, r = 140;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sp.position.set(Math.cos(yaw) * Math.cos(pitch) * r, Math.sin(pitch) * r, Math.sin(yaw) * Math.cos(pitch) * r);
  sp.scale.setScalar(9);
  sky.add(sp);
  return { sp, msg, found: false, phase: rand() * 6 };
});

// ---- interaction: drag to rotate with inertia, tap a glowing star to read it
const P = R.pointer(stage);
let yaw = 0, pitch = 0, vyaw = 0.0008, vpitch = 0, downAt = null, moved = 0;
stage.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; moved = 0; stage.setPointerCapture(e.pointerId); });
stage.addEventListener('pointermove', (e) => {
  if (!downAt) return;
  moved += Math.abs(e.movementX) + Math.abs(e.movementY);
  vyaw = -e.movementX * 0.0022; vpitch = -e.movementY * 0.0018;
});
stage.addEventListener('pointerup', (e) => { if (downAt && moved < 8) tap(e.clientX, e.clientY); downAt = null; });

const card = R.$('#card'), cardP = card.querySelector('p'), count = R.$('#count');
let found = 0, cardTimer = 0, gathering = false;
const v = new THREE.Vector3();
function screenOf(obj) { obj.getWorldPosition(v); v.project(camera); return v.z < 1 ? [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight] : null; }
const notes = R.scale(196, [0, 2, 4, 7, 9], 3);
function tap(x, y) {
  let best = null, bd = 60;
  for (const s of special) { const p = screenOf(s.sp); if (!p) continue; const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = s; } }
  if (!best) return;
  const [sx, sy] = screenOf(best.sp);
  cardP.textContent = R.t(best.msg);
  card.style.left = `${R.clamp(sx - 30, 12, innerWidth - card.offsetWidth - 12)}px`;
  card.style.top = `${R.clamp(sy + 26, 12, innerHeight - card.offsetHeight - 12)}px`;
  card.classList.add('on'); cardTimer = 7;
  R.sound.bell(notes[(found * 2) % notes.length], { gain: 0.08 });
  if (!best.found) { best.found = true; found++; paintCount(); if (found >= 8 && !gathering) setTimeout(gather, 6500); }
}
const paintCount = () => { count.textContent = `${R.arNum(found)} / ${R.arNum(special.length)} ${C.found}`; };
paintCount();

// ---- the name constellation
let nameGroup = null, nameT = -1;
function gather() {
  gathering = true;
  card.classList.remove('on');
  R.sound.pad([196, 246.94, 293.66, 392], 7, 0.035);
  const isAr = R.lang === 'ar';
  const fam = getComputedStyle(document.body).getPropertyValue(isAr ? '--font-ar' : '--font-display');
  const pts = R.textPoints(R.nameOf(), { font: `${isAr ? 400 : 600} 300px ${fam}`, step: isAr ? 22 : 26, width: 1400, height: 440, dir: isAr ? 'rtl' : 'ltr' });
  // forward direction of the camera at this moment, in sky space
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).applyQuaternion(sky.quaternion.clone().invert());
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  const center = fwd.clone().multiplyScalar(120);
  const anchors = pts.map(([px, py]) => center.clone().addScaledVector(right, px * 150 + (rand() - 0.5) * 2.4).addScaledVector(up, -py * 150 + 12 + (rand() - 0.5) * 2.4));
  const starts = anchors.map(() => new THREE.Vector3((rand() - 0.5) * 600, (rand() - 0.5) * 400, (rand() - 0.5) * 600));
  const geo = new THREE.BufferGeometry();
  const arr = new Float32Array(anchors.length * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const mat = new THREE.PointsMaterial({ size: 3.2, map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xdfe8ff });
  // constellation lines: nearest-neighbour chain
  const segs = [];
  const used = new Set([0]); let cur = 0;
  for (let k = 1; k < anchors.length; k++) {
    let bi = -1, bd = Infinity;
    for (let j = 0; j < anchors.length; j++) if (!used.has(j)) { const d = anchors[cur].distanceToSquared(anchors[j]); if (d < bd) { bd = d; bi = j; } }
    if (bi < 0) break;
    if (bd < 1400) segs.push(cur, bi);
    used.add(bi); cur = bi;
  }
  const lineGeo = new THREE.BufferGeometry();
  const lineArr = new Float32Array(segs.length * 3);
  lineGeo.setAttribute('position', new THREE.BufferAttribute(lineArr, 3));
  const lineMat = new THREE.LineBasicMaterial({ color: 0xa8c8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending });
  nameGroup = { pts: new THREE.Points(geo, mat), lines: new THREE.LineSegments(lineGeo, lineMat), anchors, starts, segs, arr, lineArr };
  sky.add(nameGroup.pts, nameGroup.lines);
  nameT = 0;
}

let finalShown = false;
async function showFinal() {
  finalShown = true;
  const nameEl = R.$('#name'), p = R.$('#final p');
  nameEl.textContent = R.nameOf(); nameEl.animate([{ opacity: 0 }, { opacity: 0.75 }], { duration: 2000, fill: 'forwards' });
  await R.reveal(p, C.final, 'rise', { duration: 1400, stagger: 110 });
  const sg = R.$('#final .sig'); sg.textContent = C.signature; sg.animate([{ opacity: 0 }, { opacity: 0.85 }], { duration: 1800, fill: 'forwards' });
}

function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
R.sound.toggle();
R.onLang(() => { paintCount(); if (finalShown) { R.$('#final p').textContent = R.t(C.final); R.$('#name').textContent = R.nameOf(); } card.classList.remove('on'); });

let ghostT = 0;
R.loop((dt, t) => {
  if (!downAt) { vyaw *= 0.96; vpitch *= 0.94; if (Math.abs(vyaw) < 0.0006 && !gathering) vyaw = 0.0006; }
  yaw += vyaw; pitch = R.clamp(pitch + vpitch, -0.9, 0.9);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  starMat.uniforms.uTime.value = t;
  // every prayer that is discovered lights the sky a little more
  const glow = found / special.length;
  renderer.setClearColor(new THREE.Color().setHSL(0.62, 0.45, 0.02 + glow * 0.09));
  for (const s of special) {
    const k = s.found ? 0.6 : 1;
    s.sp.scale.setScalar((7 + Math.sin(t * 1.6 + s.phase) * 2.2) * k);
    s.sp.material.opacity = s.found ? 0.55 : 0.95;
  }
  if (cardTimer > 0) { cardTimer -= dt; if (cardTimer <= 0) card.classList.remove('on'); }
  // a passive visitor is guided: the camera drifts to unread stars and opens them
  if (!gathering && P.idle() > 10 && t - ghostT > 5) {
    ghostT = t;
    const next = special.find((s) => !s.found);
    if (next) { const p = screenOf(next.sp); if (p && p[0] > 0 && p[0] < innerWidth && p[1] > 0 && p[1] < innerHeight) tap(p[0], p[1]); else vyaw = 0.01; }
  }
  if (nameGroup && nameT >= 0) {
    nameT = Math.min(1, nameT + dt / 5);
    const e = R.ease.inOut(nameT);
    nameGroup.anchors.forEach((a, i) => { const s = nameGroup.starts[i]; nameGroup.arr[i * 3] = s.x + (a.x - s.x) * e; nameGroup.arr[i * 3 + 1] = s.y + (a.y - s.y) * e; nameGroup.arr[i * 3 + 2] = s.z + (a.z - s.z) * e; });
    nameGroup.pts.geometry.attributes.position.needsUpdate = true;
    nameGroup.segs.forEach((idx, k) => { nameGroup.lineArr.set([nameGroup.arr[idx * 3], nameGroup.arr[idx * 3 + 1], nameGroup.arr[idx * 3 + 2]], k * 3); });
    nameGroup.lines.geometry.attributes.position.needsUpdate = true;
    nameGroup.lines.material.opacity = R.smooth(0.7, 1, nameT) * 0.55;
    starMat.uniforms.uDim.value = 1 - 0.55 * e;
    vyaw *= 0.9;
    if (nameT >= 1 && !finalShown) showFinal();
  }
  renderer.render(scene, camera);
});

const QA = new URLSearchParams(location.search).get('qa');
R.intro('iris', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  const h = R.hint(R.t(C.hint));
  stage.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { special.slice(0, 7).forEach((s) => { s.found = true; }); found = 7; paintCount(); setTimeout(gather, 600); }
});
