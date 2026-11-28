// 14 — The Architecture of Love (هندسة المحبّة): an impossible pavilion.
import * as THREE from 'three';
import * as R from './core.js';

const C = R.SITE.content;
const stage = R.el('canvas', { class: 'stage' });
document.body.prepend(stage);
const renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#ece4d8'); scene.fog = new THREE.Fog('#ece4d8', 30, 90);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 300);
scene.add(new THREE.HemisphereLight('#fff8ef', '#b7a78f', 0.9));
const sun = new THREE.DirectionalLight('#fff0dc', 2.2); sun.position.set(-18, 30, 12); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40 }); scene.add(sun);
const plaster = new THREE.MeshStandardMaterial({ color: '#eee6da', roughness: 0.9 });
const terracotta = new THREE.MeshStandardMaterial({ color: '#c1613a', roughness: 0.7 });
const stone = new THREE.MeshStandardMaterial({ color: '#d4c7b3', roughness: 0.8 });
const water = new THREE.MeshStandardMaterial({ color: '#8fa7a6', roughness: 0.08, metalness: 0.6 });
const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); return m; };

// ground plane and reflecting pool
add(new THREE.BoxGeometry(120, 0.4, 120), stone, 0, -0.2, 0);
add(new THREE.BoxGeometry(14, 0.1, 6), water, 0, 0.02, 9);
// 1. a floating foundation slab
add(new THREE.BoxGeometry(10, 0.6, 10), plaster, -16, 2.2, -6);
// 2. a staircase that climbs into the air and stops
for (let i = 0; i < 16; i++) add(new THREE.BoxGeometry(2.4, 0.3, 0.9), i % 4 === 3 ? terracotta : plaster, 14 + Math.cos(i * 0.35) * 4, 0.3 + i * 0.45, -10 + Math.sin(i * 0.35) * 4, -i * 0.35);
// 3. a colonnade of arches
for (let i = 0; i < 5; i++) {
  const x = -8 + i * 4;
  add(new THREE.BoxGeometry(0.6, 5, 0.6), plaster, x, 2.5, -18);
  if (i < 4) { const arch = add(new THREE.TorusGeometry(2, 0.3, 12, 32, Math.PI), plaster, x + 2, 5, -18); arch.castShadow = true; }
}
// 4. a room with a single tall window, its roof lifted and floating
add(new THREE.BoxGeometry(0.4, 6, 8), plaster, 22, 3, 8); add(new THREE.BoxGeometry(8, 6, 0.4), plaster, 18, 3, 4);
add(new THREE.BoxGeometry(8.6, 0.4, 8.6), terracotta, 18, 8.4, 8);
add(new THREE.BoxGeometry(0.42, 3.4, 1.6), new THREE.MeshBasicMaterial({ color: '#fff7e4' }), 21.8, 3.4, 8);
// 5. columns that hold nothing
for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; add(new THREE.CylinderGeometry(0.35, 0.35, 3 + (i % 3) * 2.5, 24), plaster, -22 + Math.cos(a) * 5, 1.5 + (i % 3) * 1.25, 12 + Math.sin(a) * 5); }
// 6. the heart: an open courtyard with a ring suspended above it
add(new THREE.BoxGeometry(12, 3, 0.5), plaster, 0, 1.5, -2 - 6); add(new THREE.BoxGeometry(0.5, 3, 12), plaster, -6, 1.5, -2); add(new THREE.BoxGeometry(0.5, 3, 12), plaster, 6, 1.5, -2);
const ring = add(new THREE.TorusGeometry(4, 0.18, 16, 96), terracotta, 0, 9, -2); ring.rotation.x = Math.PI / 2;
const cube = add(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial({ color: '#f5efe5', roughness: 0.4 }), 0, 6, -2);

const stations = [
  { pos: [-6, 8, 6], look: [-16, 2.5, -6] },
  { pos: [4, 6, 4], look: [14, 4, -10] },
  { pos: [-2, 4, 2], look: [-2, 4, -18] },
  { pos: [8, 5, 18], look: [19, 3, 7] },
  { pos: [-8, 6, 26], look: [-22, 3, 12] },
  { pos: [0, 16, 16], look: [0, 3, -2] },
];
let idx = -1, from = null, to = null, k = 1, finished = false, visited = new Set();
const room = R.$('#room');
function go(i) {
  i = R.clamp(i, 0, stations.length - 1);
  if (i === idx) return;
  from = { p: camera.position.clone(), l: curLook.clone() }; to = { p: new THREE.Vector3(...stations[i].pos), l: new THREE.Vector3(...stations[i].look) }; k = 0; idx = i;
  room.classList.add('off');
  setTimeout(() => { room.querySelector('.no').textContent = ['الأساس', 'الدرج', 'القناطر', 'النافذة', 'الأعمدة', 'الفناء'][i]; room.querySelector('p').textContent = C.rooms[i]; room.classList.remove('off'); }, 1300);
  R.sound.bell([196, 220, 246.94, 293.66, 329.63, 392][i], { gain: 0.05 });
  visited.add(i);
  R.$('#nameplate').classList.toggle('on', i === stations.length - 1);
  if (i === stations.length - 1) R.$('#nameplate').textContent = R.nameOf('ar');
  if (visited.size === stations.length && !finished) setTimeout(finale, 4500);
}
async function finale() {
  finished = true; room.classList.add('off');
  R.sound.pad([146.83, 196, 246.94, 293.66], 10, 0.04);
  await R.reveal(R.$('#final p'), C.final, 'rise', { stagger: 90, duration: 1200 });
}
const curLook = new THREE.Vector3(0, 3, -2);
camera.position.set(30, 20, 40);
R.$('#next').addEventListener('click', () => go(idx + 1));
R.$('#prev').addEventListener('click', () => go(idx - 1));
let sx = null;
stage.addEventListener('pointerdown', (e) => { sx = e.clientX; });
stage.addEventListener('pointerup', (e) => { if (sx == null) return; const d = e.clientX - sx; if (Math.abs(d) > 50) go(idx + (d > 0 ? 1 : -1)); else go(idx + 1); sx = null; });
addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') go(idx + 1); if (e.key === 'ArrowRight') go(idx - 1); });
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = innerWidth < innerHeight ? 62 : 45; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
R.sound.toggle();
const P = R.pointer(window);
let autoT = 0;
R.loop((dt, t) => {
  if (to) { k = Math.min(1, k + dt / 2.6); const e = R.ease.inOut(k); camera.position.lerpVectors(from.p, to.p, e); curLook.lerpVectors(from.l, to.l, e); }
  const sway = new THREE.Vector3(Math.sin(t * 0.2) * 0.4, Math.sin(t * 0.27) * 0.2, 0);
  camera.lookAt(curLook.clone().add(sway));
  ring.rotation.z = t * 0.1; cube.rotation.set(t * 0.2, t * 0.3, 0); cube.position.y = 6 + Math.sin(t * 0.8) * 0.3;
  if (P.idle() > 9 && !finished && t - autoT > 9) { autoT = t; go((idx + 1) % stations.length); }
  renderer.render(scene, camera);
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('veil', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  go(0);
  const h = R.hint(C.hint);
  stage.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { [0, 1, 2, 3, 4].forEach((i) => visited.add(i)); setTimeout(() => go(5), 400); }
});
