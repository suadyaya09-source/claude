// 02 — The Museum of You
import * as THREE from 'three';
import * as R from './core.js';

const C = R.SITE.content;
const stage = R.el('canvas', { class: 'stage' });
document.body.prepend(stage);
const renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0d0c0b');
scene.fog = new THREE.Fog('#0d0c0b', 14, 46);
const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 200);
const rand = R.rng(2002);

const ROOM = 12, rooms = C.rooms.length, total = rooms + 1, W = 11, H = 6.4;
const wallMat = new THREE.MeshStandardMaterial({ color: '#d9d2c6', roughness: 0.92 });
const floorMat = new THREE.MeshStandardMaterial({ color: '#3a3029', roughness: 0.38, metalness: 0.15 });
const ceilMat = new THREE.MeshStandardMaterial({ color: '#1b1815', roughness: 1 });
scene.add(new THREE.HemisphereLight('#fff4e6', '#1a1410', 0.55));

function box(w, h, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); scene.add(m); return m; }
const len = total * ROOM + 6;
box(W, 0.2, len, floorMat, 0, -0.1, -len / 2 + 4);
box(W, 0.2, len, ceilMat, 0, H + 0.1, -len / 2 + 4);
box(0.2, H, len, wallMat, -W / 2, H / 2, -len / 2 + 4);
box(0.2, H, len, wallMat, W / 2, H / 2, -len / 2 + 4);
box(W, H, 0.2, wallMat, 0, H / 2, -total * ROOM - 1);
const stripMat = new THREE.MeshBasicMaterial({ color: '#fff1da' });
box(0.08, 0.04, len, stripMat, -W / 2 + 0.6, H - 0.02, -len / 2 + 4); box(0.08, 0.04, len, stripMat, W / 2 - 0.6, H - 0.02, -len / 2 + 4);
const baseMat = new THREE.MeshStandardMaterial({ color: '#2a241f', roughness: 0.6 });
box(0.06, 0.16, len, baseMat, -W / 2 + 0.12, 0.08, -len / 2 + 4); box(0.06, 0.16, len, baseMat, W / 2 - 0.12, 0.08, -len / 2 + 4);
const wash = new THREE.PointLight('#ffe2bb', 6, 18, 1.6);
scene.add(wash);

// procedural paintings, one per quality
function painting(i, w = 1024, h = 768) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); const r = R.rng(300 + i);
  const paper = ['#efe6d6', '#e8e3da', '#f1e9dc', '#ebe2d0', '#f3e7d7', '#ece6dc'][i % 6];
  x.fillStyle = paper; x.fillRect(0, 0, w, h);
  if (i === 0) { // kindness: soft overlapping circles that never crowd
    for (let k = 0; k < 26; k++) { const cx = r() * w, cy = r() * h, rr = 40 + r() * 160; const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr); const col = r.pick(['224,138,110', '232,184,120', '190,150,170', '150,175,180']); g.addColorStop(0, `rgba(${col},.55)`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, rr, 0, 7); x.fill(); }
  } else if (i === 1) { // curiosity: branching lines
    x.strokeStyle = '#2a2420'; x.lineCap = 'round';
    const branch = (px, py, a, l, d) => { if (d > 10 || l < 4) return; const nx = px + Math.cos(a) * l, ny = py + Math.sin(a) * l; x.lineWidth = Math.max(0.6, 7 - d * 0.7); x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke(); branch(nx, ny, a - 0.35 - r() * 0.3, l * (0.72 + r() * 0.1), d + 1); branch(nx, ny, a + 0.3 + r() * 0.35, l * (0.7 + r() * 0.12), d + 1); if (r() < 0.3) { x.fillStyle = '#c0583c'; x.beginPath(); x.arc(nx, ny, 4, 0, 7); x.fill(); } };
    branch(w / 2, h - 30, -Math.PI / 2, 150, 0);
  } else if (i === 2) { // courage: diagonals
    x.fillStyle = '#1e1b19'; x.beginPath(); x.moveTo(0, h); x.lineTo(w * 0.62, 0); x.lineTo(w * 0.78, 0); x.lineTo(w * 0.16, h); x.fill();
    x.fillStyle = '#b8432c'; x.beginPath(); x.moveTo(w * 0.55, h); x.lineTo(w, h * 0.2); x.lineTo(w, h * 0.34); x.lineTo(w * 0.66, h); x.fill();
    x.fillStyle = '#d8b25c'; x.beginPath(); x.arc(w * 0.8, h * 0.72, 46, 0, 7); x.fill();
  } else if (i === 3) { // patience: layered fields
    const bands = ['#5a3d3a', '#8a5a44', '#c4895a', '#e0b57d', '#2f3f4a'];
    bands.forEach((col, k) => { x.globalAlpha = 0.85; x.fillStyle = col; const y0 = 40 + k * (h - 80) / bands.length; for (let j = 0; j < 30; j++) x.fillRect(40 + r() * 6, y0 + r() * 8, w - 80 - r() * 12, (h - 80) / bands.length - 14 - r() * 6); });
    x.globalAlpha = 1;
  } else if (i === 4) { // warmth: suns
    for (let k = 0; k < 4; k++) { const cy = h * 0.5, cx = w * (0.2 + k * 0.2), rr = 70 + k * 24; const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr * 2.2); g.addColorStop(0, '#f2b45a'); g.addColorStop(0.4, 'rgba(230,120,70,.75)'); g.addColorStop(1, 'rgba(230,120,70,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }
  } else { // grace: one unbroken line
    x.strokeStyle = '#211d1a'; x.lineWidth = 3; x.beginPath();
    let px = w * 0.1, py = h * 0.6, a = 0; x.moveTo(px, py);
    for (let k = 0; k < 900; k++) { a += Math.sin(k * 0.021) * 0.06 + Math.sin(k * 0.0071) * 0.04; px += Math.cos(a) * 1.6; py += Math.sin(a) * 1.6; x.lineTo(px, py); }
    x.stroke();
  }
  // canvas grain
  const img = x.getImageData(0, 0, w, h); for (let k = 0; k < img.data.length; k += 4) { const n = (r() - 0.5) * 10; img.data[k] += n; img.data[k + 1] += n; img.data[k + 2] += n; } x.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return tex;
}

const frameMat = new THREE.MeshStandardMaterial({ color: '#1c1714', roughness: 0.4, metalness: 0.3 });
const goldMat = new THREE.MeshStandardMaterial({ color: '#b98d4e', roughness: 0.3, metalness: 0.9 });
const stops = [];
C.rooms.forEach((room, i) => {
  const z = -(i + 1) * ROOM, side = i % 2 ? 1 : -1;
  const art = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.4), new THREE.MeshStandardMaterial({ map: painting(i), roughness: 0.85 }));
  const frame = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.8, 0.12), frameMat);
  art.position.set(side * (W / 2 - 0.2), 2.6, z); art.rotation.y = -side * Math.PI / 2;
  frame.position.set(side * (W / 2 - 0.16), 2.6, z); frame.rotation.y = -side * Math.PI / 2;
  art.position.x -= side * 0.08;
  scene.add(frame, art);
  const spot = new THREE.SpotLight('#ffe7c4', 0, 12, 0.42, 0.55, 1.4);
  spot.position.set(side * 1.2, H - 0.3, z + 0.4); spot.target = art; scene.add(spot, spot.target);
  // doorway partition between rooms
  if (i > 0) { box(3.6, H, 0.3, wallMat, -W / 2 + 1.8, H / 2, z + ROOM / 2); box(3.6, H, 0.3, wallMat, W / 2 - 1.8, H / 2, z + ROOM / 2); box(W, 1.2, 0.3, wallMat, 0, H - 0.6, z + ROOM / 2); }
  stops.push({ z, side, spot, room, art });
});
// the final room: an empty gilded frame that fills with light
const fz = -total * ROOM;
box(3.6, H, 0.3, wallMat, -W / 2 + 1.8, H / 2, fz + ROOM / 2); box(3.6, H, 0.3, wallMat, W / 2 - 1.8, H / 2, fz + ROOM / 2); box(W, 1.2, 0.3, wallMat, 0, H - 0.6, fz + ROOM / 2);
const gilt = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.5, 0.16), goldMat); gilt.position.set(0, 3.1, fz - 0.8); scene.add(gilt);
const inner = new THREE.Mesh(new THREE.PlaneGeometry(2.95, 2.05), new THREE.MeshBasicMaterial({ color: '#120f0c' })); inner.position.set(0, 3.1, fz - 0.7); scene.add(inner);
const finalSpot = new THREE.SpotLight('#ffe1b0', 0, 14, 0.5, 0.6, 1.2); finalSpot.position.set(0, H - 0.2, fz + 3); finalSpot.target = gilt; scene.add(finalSpot, finalSpot.target);

// ---- walking
let pos = 0, vel = 0;
const maxPos = total;
const go = (d) => { vel += d; };
addEventListener('wheel', (e) => { go(e.deltaY * 0.0006); }, { passive: true });
let ty = null;
addEventListener('pointerdown', (e) => { ty = e.clientY; });
addEventListener('pointermove', (e) => { if (ty == null) return; go((ty - e.clientY) * 0.0016); ty = e.clientY; });
addEventListener('pointerup', () => { ty = null; });
addEventListener('keydown', (e) => { if (['ArrowDown', 'ArrowRight', ' ', 'PageDown'].includes(e.key)) go(0.06); if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key)) go(-0.06); });

const plaque = R.$('#plaque'), rail = R.$('#rail');
for (let i = 0; i < total; i++) rail.append(R.el('i'));
let shown = -1, dedicated = false;
function showPlaque(i) {
  if (i === shown) return; shown = i;
  if (i < 0 || i >= rooms) { plaque.classList.remove('on'); return; }
  const r = C.rooms[i];
  plaque.querySelector('.no').textContent = `القاعة ${R.arNum(String(i + 1).padStart(2, '0'))}`;
  plaque.querySelector('h2').textContent = r.title; plaque.querySelector('.medium').textContent = r.medium; plaque.querySelector('p').textContent = R.fmt(r.text);
  plaque.classList.remove('on'); void plaque.offsetWidth; plaque.classList.add('on');
  R.sound.bell([261.63, 293.66, 329.63, 392, 440, 523.25][i], { gain: 0.05 });
}
async function dedicate() {
  dedicated = true; plaque.classList.remove('on');
  R.sound.pad([196, 246.94, 293.66, 369.99], 8, 0.04);
  const h = R.$('#dedication h1'), p = R.$('#dedication p');
  h.textContent = R.nameOf(); h.animate([{ opacity: 0, filter: 'blur(12px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 3200, fill: 'forwards', delay: 900 });
  await R.wait(2600);
  await R.reveal(p, C.final, 'rise', { stagger: 70 });
  const sg = R.$('#dedication .sig'); sg.textContent = C.signature; sg.animate([{ opacity: 0 }, { opacity: 0.9 }], { duration: 1800, fill: 'forwards' });
}

function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = innerWidth < innerHeight ? 70 : 52; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
R.sound.toggle();
let lastMove = performance.now(), dwell = 0, guide = null;
R.loop((dt, t) => {
  if (Math.abs(vel) > 0.0004) { lastMove = performance.now(); guide = null; }
  // a quiet guide for passive visitors: walk to the next painting, linger, continue
  if ((performance.now() - lastMove) / 1000 > 6 && pos < maxPos) {
    if (guide == null) { dwell += dt; if (dwell > 5.5 || pos < 0.5) { guide = Math.min(maxPos, Math.floor(pos + 0.5) + 1); dwell = 0; } }
    else { pos += (guide - pos) * Math.min(1, dt * 0.9); if (Math.abs(guide - pos) < 0.01) { pos = guide; guide = null; } }
  }
  pos = R.clamp(pos + vel, 0, maxPos); vel *= 0.9;
  const z = -pos * ROOM + 5 + R.smooth(maxPos - 1, maxPos, pos) * 3.5;
  const idx = Math.round(pos) - 1;
  const near = 1 - Math.min(1, Math.abs(pos - Math.round(pos)) * 2.2);
  let look = 0;
  if (idx >= 0 && idx < rooms) look = stops[idx].side * near * 0.95;
  camera.position.set(Math.sin(t * 0.4) * 0.05 - look * 0.6, 1.72 + Math.sin(t * 1.1) * 0.015, z);
  camera.rotation.set(-0.02 + R.smooth(maxPos - 1, maxPos, pos) * 0.06, -look * 0.85, 0, 'YXZ');
  wash.position.set(0, H - 0.6, z - 4);
  stops.forEach((s, i) => { s.spot.intensity += ((Math.abs(i + 1 - pos) < 1.2 ? 60 : 6) - s.spot.intensity) * Math.min(1, dt * 2); });
  showPlaque(near > 0.55 && idx < rooms ? idx : -1);
  rail.querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i === Math.round(pos) - 1));
  const fin = R.smooth(maxPos - 0.6, maxPos, pos);
  finalSpot.intensity = fin * 38; inner.material.color.setRGB(0.07 + fin * 0.3, 0.06 + fin * 0.24, 0.05 + fin * 0.17);
  if (fin > 0.95 && !dedicated) dedicate();
  renderer.render(scene, camera);
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('line', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  addEventListener('wheel', () => h.hide(), { once: true }); addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) pos = maxPos - 0.02;
});
