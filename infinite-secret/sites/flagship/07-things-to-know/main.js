// 07 — The Infinite Corridor
import * as THREE from 'three';
import * as R from './core.js';

const C = R.SITE.content;
const stage = R.el('canvas', { class: 'stage' });
document.body.prepend(stage);
const renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const fogCol = new THREE.Color('#ece6db');
scene.background = fogCol; scene.fog = new THREE.Fog(fogCol, 8, 58);
const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 200);
scene.add(new THREE.HemisphereLight('#fffaf0', '#b9ad9a', 1.1));
const sun = new THREE.DirectionalLight('#fff3e0', 1.4); sun.position.set(4, 10, 6); scene.add(sun);
const rand = R.rng(707);

// floor and a long colonnade, recycled as the visitor walks
const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 400), new THREE.MeshStandardMaterial({ color: '#d6cdbf', roughness: 0.55, metalness: 0.05 }));
floor.rotation.x = -Math.PI / 2; floor.position.z = -150; scene.add(floor);
const colMat = new THREE.MeshStandardMaterial({ color: '#e9e2d6', roughness: 0.8 });
const cols = [];
for (let i = 0; i < 24; i++) for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.5, 9, 0.5), colMat); c.position.set(s * 6, 4.5, -i * 6); scene.add(c); cols.push(c); }
const beam = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.4, 400), new THREE.MeshBasicMaterial({ color: '#e6dfd2' })); beam.position.set(0, 9, -150); scene.add(beam);

// door scenes, painted procedurally
function paint(kind, text) {
  const w = 512, h = 1024, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); const r = R.rng(kind.length * 97);
  const grad = (stops) => { const g = x.createLinearGradient(0, 0, 0, h); stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, w, h); };
  const disc = (cx, cy, rr, col, blur = 0) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr * (1 + blur)); g.addColorStop(0, col); g.addColorStop(1 / (1 + blur), col); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, rr * (1 + blur), 0, 7); x.fill(); };
  if (kind === 'sky') { grad([[0, '#7fb2e5'], [1, '#e8f1fb']]); for (let i = 0; i < 14; i++) disc(r() * w, r() * h * 0.8, 40 + r() * 70, 'rgba(255,255,255,.75)', 0.8); }
  if (kind === 'sea') { grad([[0, '#f6c9a0'], [0.55, '#f0a98a'], [0.56, '#3e5f80'], [1, '#1b3149']]); disc(w / 2, h * 0.5, 60, 'rgba(255,240,210,1)', 1.5); for (let i = 0; i < 60; i++) { x.fillStyle = 'rgba(255,220,190,.5)'; x.fillRect(w / 2 - 80 + r() * 160, h * 0.57 + r() * h * 0.4, 20 + r() * 50, 2); } }
  if (kind === 'lights') { grad([[0, '#0b1024'], [1, '#2a2340']]); for (let i = 0; i < 260; i++) disc(r() * w, h * 0.3 + r() * h * 0.7, 1.5 + r() * 3, 'rgba(255,214,140,.9)', 3); }
  if (kind === 'rain') { grad([[0, '#9aa7b3'], [1, '#55616d']]); x.strokeStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < 500; i++) { const px = r() * w, py = r() * h; x.beginPath(); x.moveTo(px, py); x.lineTo(px - 4, py + 26); x.stroke(); } }
  if (kind === 'dune') { grad([[0, '#f3d9a8'], [1, '#e8b779']]); disc(w * 0.7, h * 0.22, 50, 'rgba(255,250,235,1)', 1.2); for (let k = 0; k < 4; k++) { x.fillStyle = ['#d99b5c', '#c9854a', '#b8743d', '#a56433'][k]; x.beginPath(); x.moveTo(0, h); for (let i = 0; i <= 20; i++) x.lineTo(i / 20 * w, h * (0.55 + k * 0.1) + Math.sin(i * 0.6 + k) * 40); x.lineTo(w, h); x.fill(); } }
  if (kind === 'moon') { grad([[0, '#0c1630'], [1, '#2b3a63']]); for (let i = 0; i < 200; i++) { x.fillStyle = `rgba(255,255,255,${r()})`; x.fillRect(r() * w, r() * h * 0.7, 1.5, 1.5); } disc(w * 0.5, h * 0.3, 70, 'rgba(250,246,230,1)', 1.4); }
  if (kind === 'aurora') { grad([[0, '#06121c'], [1, '#0c2430']]); x.globalCompositeOperation = 'lighter'; for (let i = 0; i < 160; i++) { const px = r() * w, g = x.createLinearGradient(0, h * 0.15, 0, h * 0.7); g.addColorStop(0, 'rgba(120,255,190,0)'); g.addColorStop(0.3, `rgba(${r() < 0.5 ? '120,255,190' : '160,140,255'},.25)`); g.addColorStop(1, 'rgba(120,255,190,0)'); x.strokeStyle = g; x.lineWidth = 3; x.beginPath(); x.moveTo(px, h * 0.15 + Math.sin(px * 0.02) * 60); x.lineTo(px + 10, h * 0.7); x.stroke(); } x.globalCompositeOperation = 'source-over'; }
  if (kind === 'blossom') { grad([[0, '#fbe7ec'], [1, '#f6cbd6']]); for (let i = 0; i < 180; i++) { x.fillStyle = `rgba(${230 + r() * 25},${150 + r() * 50},${170 + r() * 40},.85)`; x.beginPath(); x.ellipse(r() * w, r() * h, 6 + r() * 6, 3 + r() * 3, r() * 3, 0, 7); x.fill(); } }
  if (kind === 'snow') { grad([[0, '#cfd9e6'], [1, '#f7f9fc']]); for (let i = 0; i < 400; i++) disc(r() * w, r() * h, 1 + r() * 3, 'rgba(255,255,255,.95)', 1); }
  if (kind === 'lamp') { grad([[0, '#2a1d14'], [1, '#120c08']]); disc(w * 0.5, h * 0.45, 180, 'rgba(255,190,110,.35)', 1.5); x.fillStyle = '#f5c98a'; x.beginPath(); x.moveTo(w * 0.42, h * 0.4); x.lineTo(w * 0.58, h * 0.4); x.lineTo(w * 0.62, h * 0.46); x.lineTo(w * 0.38, h * 0.46); x.fill(); x.fillStyle = '#3b2a1e'; x.fillRect(w * 0.49, h * 0.46, w * 0.02, h * 0.2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; void text; return t;
}
const doorMat = new THREE.MeshStandardMaterial({ color: '#efe9de', roughness: 0.6 });
const frameMat = new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 0.5, metalness: 0.2 });
const knobMat = new THREE.MeshStandardMaterial({ color: '#b4532a', metalness: 0.6, roughness: 0.3 });
const doors = [];
let nextContent = 0;
function makeDoor(i) {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.3, 4.3, 0.18), frameMat);
  const kind = C.doors[nextContent % C.doors.length];
  const view = new THREE.Mesh(new THREE.PlaneGeometry(2, 4), new THREE.MeshBasicMaterial({ map: paint(kind.scene), fog: false }));
  view.position.z = 0.1;
  const hinge = new THREE.Group(); hinge.position.set(-1, 0, 0.14);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 0.1), doorMat); panel.position.x = 1;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 16), knobMat); knob.position.set(1.78, 0, 0.08);
  hinge.add(panel, knob);
  frame.position.z = 0.02;
  g.add(view, hinge);
  const back = new THREE.Mesh(new THREE.BoxGeometry(2.3, 4.3, 0.1), frameMat); back.position.z = -0.02; g.add(back);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.4, 32), new THREE.MeshBasicMaterial({ color: '#8f8577', transparent: true, opacity: 0.25 }));
  shadow.rotation.x = -Math.PI / 2; shadow.scale.set(1, 0.4, 1); shadow.position.set(0, -2.95, 0); g.add(shadow);
  scene.add(g);
  const d = { g, hinge, content: kind, idx: nextContent, open: 0, opening: false, phase: rand() * 6, side: i % 2 ? 1 : -1 };
  nextContent++;
  place(d, i);
  doors.push(d);
  return d;
}
function place(d, i) {
  d.slot = i;
  d.g.position.set(d.side * 3.1, 3.1, -i * 9 - 6);
  d.g.rotation.y = d.side * -0.55;
}
for (let i = 0; i < 7; i++) makeDoor(i);
// the final door, centred, only appears after six doors have been opened
const last = makeDoor(99); last.side = 0; last.g.visible = false; last.final = true; last.g.rotation.y = 0;

let pos = 0, vel = 0, opened = 0, finished = false;
addEventListener('wheel', (e) => { vel += e.deltaY * 0.0025; }, { passive: true });
let ty = null, moved = 0;
addEventListener('pointerdown', (e) => { ty = e.clientY; moved = 0; });
addEventListener('pointermove', (e) => { if (ty == null) return; vel += (ty - e.clientY) * 0.004; moved += Math.abs(ty - e.clientY); ty = e.clientY; });
addEventListener('pointerup', (e) => { if (moved < 8) click(e.clientX, e.clientY); ty = null; });
addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') vel += e.key === 'ArrowUp' ? 0.3 : -0.3; });
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const note = R.$('#note');
const tones = R.scale(196, [0, 4, 7, 9, 11], 3);
function click(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(doors.filter((d) => d.g.visible).map((d) => d.g), true)[0];
  if (!hit) return;
  const d = doors.find((dd) => hit.object.parent === dd.g || hit.object.parent === dd.hinge || hit.object.parent?.parent === dd.g);
  if (d) openDoor(d);
}
function openDoor(d) {
  if (d.opening) return;
  d.opening = true;
  R.sound.noise(0.9, 0.02, 500); R.sound.bell(tones[(opened * 2) % tones.length], { gain: 0.06 });
  if (d.final) { finale(); return; }
  opened++;
  R.$('#tally').textContent = `${R.arNum(opened)} / ${R.arNum(C.doors.length)}`;
  note.querySelector('p').textContent = d.content.text; note.classList.remove('on'); void note.offsetWidth; note.classList.add('on');
  clearTimeout(note.t); note.t = setTimeout(() => note.classList.remove('on'), 7000);
  if (opened >= 6 && !last.g.visible) { last.g.visible = true; last.slot = Math.ceil(pos / 9) + 3; last.g.position.set(0, 3.1, -last.slot * 9 - 6); }
}
async function finale() {
  finished = true; note.classList.remove('on');
  R.sound.pad([196, 246.94, 293.66, 392], 9, 0.045);
  await R.wait(1400);
  await R.reveal(R.$('#final p'), C.final, 'blur', { stagger: 80, duration: 1300 });
  R.signoff(R.$('#final p'), C.signature);
}
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = innerWidth < innerHeight ? 75 : 58; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
R.sound.toggle();
const P = R.pointer(window);
let ghostT = 0;
R.loop((dt, t) => {
  if (!finished) vel += dt * 0.25; // the corridor drifts forward on its own
  if (last.g.visible && last.g.position.z > camera.position.z - 7) vel *= 0.8;
  pos = Math.max(0, pos + vel * dt * 4); vel *= 0.92;
  camera.position.set(Math.sin(t * 0.3) * 0.15, 2.6 + Math.sin(t * 1.3) * 0.03, -pos);
  camera.rotation.set(0.02, Math.sin(t * 0.21) * 0.03, 0);
  // recycle doors and columns behind the camera
  for (const d of doors) {
    if (d.final) continue;
    if (d.g.position.z > camera.position.z + 6) {
      const maxSlot = Math.max(...doors.filter((x) => !x.final).map((x) => x.slot));
      d.content = C.doors[nextContent % C.doors.length]; d.idx = nextContent++;
      d.g.children[0].material.map = paint(d.content.scene); d.g.children[0].material.needsUpdate = true;
      d.open = 0; d.opening = false; d.side = -d.side; place(d, maxSlot + 1);
    }
    d.open += ((d.opening ? 1 : 0) - d.open) * Math.min(1, dt * 1.8);
    d.hinge.rotation.y = -d.open * 1.75;
    d.g.position.y = 3.1 + Math.sin(t * 0.8 + d.phase) * 0.12;
  }
  if (last.g.visible) { last.open += ((last.opening ? 1 : 0) - last.open) * Math.min(1, dt * 1.2); last.hinge.rotation.y = -last.open * 1.9; }
  for (const c of cols) if (c.position.z > camera.position.z + 8) c.position.z -= 24 * 6;
  floor.position.z = camera.position.z - 150; beam.position.z = camera.position.z - 150;
  // passive visitors: the nearest closed door opens itself every few seconds
  if (P.idle() > 8 && t - ghostT > 4.5 && !finished) {
    ghostT = t;
    const ahead = doors.filter((d) => d.g.visible && !d.opening && d.g.position.z < camera.position.z - 6 && d.g.position.z > camera.position.z - 22).sort((a, b) => b.g.position.z - a.g.position.z)[0];
    if (ahead) openDoor(ahead);
  }
  renderer.render(scene, camera);
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('line', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { opened = 5; openDoor(doors[0]); setTimeout(() => { last.g.position.z = camera.position.z - 9; openDoor(last); }, 1500); }
});
