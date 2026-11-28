// 26 — لو أهديتك العالم: a small hand-made planet with eight lit places on it.
import * as THREE from 'three';
import * as R from './core.js';

const C = R.SITE.content;
const stage = R.el('canvas', { class: 'stage' });
document.body.prepend(stage);
const renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setClearColor(0x0b1026);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x0b1026, 18, 40);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
const rand = R.rng(2626);
const noise = R.makeNoise(26);

// ---- the planet: a displaced icosphere, flat-shaded, coloured by height
const world = new THREE.Group(); scene.add(world);
const geo = new THREE.IcosahedronGeometry(4, 5).toNonIndexed();
const p = geo.attributes.position, colors = new Float32Array(p.count * 3);
const sea = new THREE.Color('#3f7fbf'), shore = new THREE.Color('#f1d9a4'), grass = new THREE.Color('#7fbf6a'), hill = new THREE.Color('#4f8f5a'), rock = new THREE.Color('#9a8a7a'), snow = new THREE.Color('#ffffff');
const height = (v) => { const n = noise(v.x * 0.35 + 3, v.y * 0.35, v.z * 0.35) * 0.65 + noise(v.x * 0.9, v.y * 0.9 + 7, v.z * 0.9) * 0.3; return n; };
const v = new THREE.Vector3();
for (let i = 0; i < p.count; i += 3) {
  // one height per face keeps the facets crisp
  const c = new THREE.Vector3();
  for (let k = 0; k < 3; k++) { v.fromBufferAttribute(p, i + k); c.add(v); }
  c.divideScalar(3);
  const h = height(c.clone().normalize().multiplyScalar(4));
  for (let k = 0; k < 3; k++) {
    v.fromBufferAttribute(p, i + k);
    const hv = height(v.clone().normalize().multiplyScalar(4));
    const r = 4 + Math.max(0, hv) * 1.1;
    v.normalize().multiplyScalar(r); p.setXYZ(i + k, v.x, v.y, v.z);
  }
  const col = h < 0 ? sea.clone().lerp(new THREE.Color('#2a5d9a'), Math.min(1, -h * 2)) : h < 0.05 ? shore : h < 0.22 ? grass : h < 0.38 ? hill : h < 0.5 ? rock : snow;
  for (let k = 0; k < 3; k++) colors.set([col.r, col.g, col.b], (i + k) * 3);
}
geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
geo.computeVertexNormals();
const planet = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 }));
world.add(planet);
// soft atmosphere
const atm = new THREE.Mesh(new THREE.SphereGeometry(4.9, 48, 48), new THREE.ShaderMaterial({
  transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: 'varying vec3 vN; void main(){ float a = pow(0.75 - dot(vN, vec3(0.,0.,1.)), 3.); gl_FragColor = vec4(1.,.82,.55, a * .55); }',
}));
scene.add(atm);
scene.add(new THREE.HemisphereLight(0xfff1dc, 0x1d2650, 0.9));
const sun = new THREE.DirectionalLight(0xffe2b0, 1.6); sun.position.set(6, 5, 8); scene.add(sun);
// stars
{ const n = 1600, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const u = rand() * 2 - 1, th = rand() * 6.283, r = 60 + rand() * 40, s = Math.sqrt(1 - u * u); a.set([Math.cos(th) * s * r, u * r, Math.sin(th) * s * r], i * 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(a, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xfff6e8, size: 0.35, sizeAttenuation: true, fog: false, transparent: true, opacity: 0.8 }))); }

// ---- the eight places: small built things, each with a lamp
const placeAt = (i) => { // spread on a golden spiral, pushed onto land height
  const y = 1 - (i + 0.5) / C.places.length * 2, r = Math.sqrt(1 - y * y), th = i * 2.39996 + 0.6;
  const dir = new THREE.Vector3(Math.cos(th) * r, y * 0.86, Math.sin(th) * r).normalize();
  const h = 4 + Math.max(0, height(dir.clone().multiplyScalar(4))) * 1.1;
  return { dir, h };
};
const M = (c) => new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.8 });
function model(kind) {
  const g = new THREE.Group();
  const add = (geom, mat, y = 0, x = 0, z = 0) => { const m = new THREE.Mesh(geom, mat); m.position.set(x, y, z); g.add(m); return m; };
  switch (kind) {
    case 0: add(new THREE.CylinderGeometry(0.12, 0.2, 0.9, 8), M('#f5f0e6'), 0.45); add(new THREE.CylinderGeometry(0.21, 0.21, 0.12, 8), M('#c0392b'), 0.55); add(new THREE.ConeGeometry(0.18, 0.22, 8), M('#c0392b'), 1.0); break; // lighthouse
    case 1: add(new THREE.ConeGeometry(0.55, 1.1, 5), M('#8d7b6a'), 0.5); add(new THREE.ConeGeometry(0.22, 0.4, 5), M('#ffffff'), 0.9); break; // mountain
    case 2: add(new THREE.BoxGeometry(0.5, 0.36, 0.42), M('#f3e3c3'), 0.18); add(new THREE.ConeGeometry(0.42, 0.3, 4), M('#b5651d'), 0.5).rotation.y = Math.PI / 4; break; // house
    case 3: add(new THREE.CylinderGeometry(0.05, 0.07, 0.4, 6), M('#6b4a2b'), 0.2); add(new THREE.IcosahedronGeometry(0.34, 0), M('#3f8f4a'), 0.58); break; // tree
    case 4: { const a = add(new THREE.TorusGeometry(0.42, 0.06, 6, 16, Math.PI), M('#d9c3a0'), 0.05); a.rotation.y = Math.PI / 2; break; } // bridge
    case 5: add(new THREE.CylinderGeometry(0.3, 0.34, 0.12, 12), M('#9aa6b2'), 0.06); add(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 12), new THREE.MeshStandardMaterial({ color: '#6fc3ff', emissive: '#2a7fbf', emissiveIntensity: 0.6 }), 0.12); break; // spring
    case 6: add(new THREE.CylinderGeometry(0.26, 0.3, 0.36, 10), M('#e9e4da'), 0.18); add(new THREE.SphereGeometry(0.26, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M('#c9d2dc'), 0.36); break; // observatory
    default: for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; add(new THREE.IcosahedronGeometry(0.1, 0), M(['#ff9fb8', '#ffd27a', '#ffffff'][k % 3]), 0.12, Math.cos(a) * 0.28, Math.sin(a) * 0.28); } add(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 12), M('#6fae5a'), 0.02); // orchard
  }
  return g;
}
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,220,150,1)'); gr.addColorStop(1, 'rgba(255,220,150,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const places = C.places.map((pl, i) => {
  const { dir, h } = placeAt(i);
  const m = model(i); m.position.copy(dir).multiplyScalar(h - 0.02);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); world.add(m);
  const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  lamp.position.copy(dir).multiplyScalar(h + 1.25); lamp.scale.set(1.1, 1.1, 1); world.add(lamp);
  return { ...pl, dir, m, lamp, seen: false };
});
let seen = 0, finished = false, spinTo = null;
const card = R.$('#card'), count = R.$('#count');
const updateCount = () => { count.textContent = `${R.arNum(seen)} من ${R.arNum(places.length)}`; };
updateCount();
async function open(pl) {
  card.classList.remove('on'); await R.wait(200);
  card.querySelector('.name').textContent = pl.name; card.querySelector('p').textContent = pl.text; card.classList.add('on');
  R.sound.bell([392, 440, 493.88, 523.25, 587.33, 659.25, 739.99, 783.99][places.indexOf(pl)], { gain: 0.06 });
  if (!pl.seen) { pl.seen = true; seen++; updateCount(); if (seen === places.length) setTimeout(finale, 5000); }
}
async function finale() {
  finished = true; card.classList.remove('on'); count.style.opacity = 0;
  R.sound.pad([196, 261.63, 329.63, 392], 10, 0.045);
  await R.reveal(R.$('#final p'), C.final, 'rise', { stagger: 70 });
  R.signoff(R.$('#final p'), C.signature);
}
// ---- input: drag to turn the world, tap a place
const q = new THREE.Quaternion(), vel = new THREE.Vector2(0.0, 0.0);
let dragging = false, lx = 0, ly = 0, moved = 0;
stage.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; moved = 0; spinTo = null; stage.setPointerCapture(e.pointerId); });
stage.addEventListener('pointermove', (e) => { if (!dragging) return; const dx = e.clientX - lx, dy = e.clientY - ly; moved += Math.abs(dx) + Math.abs(dy); vel.set(dx * 0.006, dy * 0.006); turn(vel.x, vel.y); lx = e.clientX; ly = e.clientY; });
function turn(dx, dy) { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx); world.quaternion.premultiply(q); q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy); world.quaternion.premultiply(q); }
const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
stage.addEventListener('pointerup', (e) => {
  dragging = false; if (moved > 10 || finished) return;
  v2.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(v2, camera);
  const hit = ray.intersectObjects(places.flatMap((pl) => [pl.m, pl.lamp]), true)[0];
  let pl = hit && places.find((x) => x.lamp === hit.object || x.m === hit.object || x.m.children.includes(hit.object));
  if (!pl) { // generous touch: nearest visible lamp on screen
    let bd = 0.14; const t = new THREE.Vector3();
    for (const x of places) { x.lamp.getWorldPosition(t); const facing = t.clone().normalize().z > -0.1; t.project(camera); const d = Math.hypot(t.x - v2.x, (t.y - v2.y) * innerHeight / innerWidth); if (facing && d < bd) { bd = d; pl = x; } }
  }
  if (pl) { open(pl); spinTo = pl; }
});
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); const hf = Math.tan(Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect));
  const fit = Math.max(16, 5.6 / (0.8 * Math.min(hf, Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))));
  camera.position.set(0, 0.6, fit); scene.fog.near = fit - 4; scene.fog.far = fit + 22; camera.lookAt(0, 0.3, 0); }
addEventListener('resize', resize); resize();
R.sound.toggle();
const P = R.pointer(stage);
let ghostT = 0;
const tw = new THREE.Vector3(), target = new THREE.Quaternion();
R.loop((dt, t) => {
  if (!dragging) {
    if (spinTo) { // bring the chosen place gently to the front
      spinTo.dir.clone(); tw.copy(spinTo.dir).applyQuaternion(world.quaternion);
      target.setFromUnitVectors(tw, new THREE.Vector3(0, 0.25, 1).normalize());
      world.quaternion.premultiply(new THREE.Quaternion().slerp(target, Math.min(1, dt * 2)));
    } else { turn(vel.x + dt * 0.08, vel.y); vel.multiplyScalar(0.94); }
  }
  places.forEach((pl, i) => { const s = (pl.seen ? 0.8 : 1.15) * (1 + 0.15 * Math.sin(t * 3 + i)); pl.lamp.scale.set(s, s, 1); pl.lamp.material.opacity = pl.seen ? 0.55 : 1; });
  if (finished) { world.scale.setScalar(R.lerp(world.scale.x, 0.86, dt)); world.position.y = R.lerp(world.position.y, -1.4, dt); atm.position.y = world.position.y; atm.scale.setScalar(world.scale.x); }
  renderer.render(scene, camera);
  if (P.idle() > 8 && !finished && t - ghostT > 6) { ghostT = t; const pl = places.find((x) => !x.seen); if (pl) { open(pl); spinTo = pl; } }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('iris', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  const h = R.hint(C.hint);
  stage.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { places.slice(0, 7).forEach((pl) => { pl.seen = true; }); seen = 7; open(places[7]); spinTo = places[7]; }
});
