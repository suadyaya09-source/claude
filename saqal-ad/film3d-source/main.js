import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const Q = new URLSearchParams(location.search);
const W = +Q.get('w') || 1080, H = +Q.get('h') || 1920, PORTRAIT = H > W;
const U = Math.min(W, H) / 1080;
const MSAA = +(Q.get('msaa') ?? 4);

/* ============ utils ============ */
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const win = (t, a, b) => clamp((t - a) / (b - a));
const eo = p => 1 - Math.pow(1 - p, 3);
const eio = p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
const ss = p => p * p * (3 - 2 * p);
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const AR = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
// piecewise-linear keyframes: [[t, v], ...]
function kf(keys, t) { if (t <= keys[0][0]) return keys[0][1]; for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [a, va] = keys[i - 1], [b, vb] = keys[i]; return lerp(va, vb, ss((t - a) / (b - a))); } return keys[keys.length - 1][1]; }

// value noise + fbm for textures
function makeNoise(seed) {
  const r = rng(seed), P = new Uint8Array(512), G = new Float32Array(256);
  for (let i = 0; i < 256; i++) { P[i] = i; G[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [P[i], P[j]] = [P[j], P[i]]; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const h = (x, y) => G[P[(P[x & 255] + y) & 511]];
  return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v); };
}
function fbm(n, x, y, oct = 5) { let s = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < oct; i++) { s += a * n(x * f, y * f); t += a; a *= 0.5; f *= 2.03; } return s / t; }

/* ============ timeline ============ */
const FILM = 40;
const SPEED = [[0, 1], [9.0, 0.35], [12.2, 0.7], [13.8, 1.0]];
function wt(t) { let w = 0; for (let i = 0; i < SPEED.length; i++) { const [a, s] = SPEED[i], b = i + 1 < SPEED.length ? SPEED[i + 1][0] : 1e9; if (t <= a) break; w += (Math.min(t, b) - a) * s; } return w; }

// sword geometry constants (local, guard at x=0, tip at x=-L)
const L = 2.0, HW = 0.085, HT = 0.014;
const TIP = -L, POM_END = 0.549, CENTER = (TIP + POM_END) / 2; // -0.7255
const OFF = -CENTER; // inner group offset so the sword is centred on its rig
const WX = u => OFF - u * L;               // world x of blade station u (lying pose)
function widthF(u) { return u < 0.8 ? 1 - 0.14 * u : (1 - 0.14 * 0.8) * Math.pow(Math.max(0, 1 - (u - 0.8) / 0.2), 0.85); }
const edgeZ = x => HW * widthF(clamp((OFF - x) / L));
const X0 = 0.52, X1 = -1.02, STONE_HL = 0.21;

const STROKES = [];
{
  let pos = X0;
  const add = (ts, te, a, n, kind, extra = {}) => { const dir = pos === X0 ? -1 : 1; STROKES.push({ ts, te, dir, a, n, kind, from: pos, to: dir < 0 ? X1 : X0, ...extra }); pos = dir < 0 ? X1 : X0; };
  add(9.1, 10.45, 0.10, 280, 'slow');
  add(10.7, 12.05, 0.10, 280, 'slow');
  add(12.3, 13.6, 0.08, 180, 'mid');
  var CUTS = [13.8, 14.5, 15.1, 15.65, 16.15, 16.6, 17.0, 17.35, 17.7, 18.0, 18.3, 18.6, 18.85, 19.1, 19.35, 19.6];
  var DAYS = [1, 2, 3, 5, 7, 9, 12, 14, 17, 19, 22, 24, 27, 29, 30];
  for (let i = 0; i < 15; i++) add(CUTS[i] + 0.04, CUTS[i + 1] - 0.04, 0.035, 80, 'fast', { day: DAYS[i], shot: i });
  add(22.1, 23.5, 0.1, 170, 'heavy');
}
function strokeX(s, t) { return lerp(s.from, s.to, eio(win(t, s.ts, s.te))); }
function stoneX(t) { let last = null; for (const s of STROKES) if (s.ts <= t) last = s; return last ? strokeX(last, t) : X0; }
function activeStroke(t) { for (const s of STROKES) if (t >= s.ts && t <= s.te) return s; return null; }

/* ============ renderer ============ */
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070504);
scene.fog = new THREE.FogExp2(0x070504, 0.07);
const camera = new THREE.PerspectiveCamera(35, W / H, 0.01, 60);

// environment for reflections: a dark room with warm softboxes and thin strips
{
  const es = new THREE.Scene();
  es.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: 0x050403, side: THREE.BackSide })));
  const panel = (w, h, color, k, pos) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); es.add(m); };
  panel(7, 2.4, 0xffe0b0, 7, [0, 8, 1.5]);
  panel(12, 0.7, 0xff7424, 5, [0, 1.0, -8]);
  panel(0.35, 7, 0xfff3dc, 12, [6.5, 3, 3]);
  panel(0.35, 7, 0xfff3dc, 9, [-6.5, 3, 2]);
  panel(5, 1.6, 0xffd08a, 3.5, [0, 3, 9]);
  panel(3, 0.35, 0xffffff, 14, [2, 5, -5]);
  panel(18, 9, 0x8a5a2c, 0.75, [0, 1.5, 11]);
  panel(12, 12, 0x2e1e12, 0.6, [0, -7, 0]);
  panel(6, 6, 0x6a4424, 0.7, [-9, 1, 4]);
  panel(6, 6, 0x6a4424, 0.7, [9, 1, 4]);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(es, 0.02).texture;
}

/* ============ textures ============ */
function canvasTex(w, h, fn, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), id = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const [r, gg, b, a] = fn(x, y); id.data[i] = r; id.data[i + 1] = gg; id.data[i + 2] = b; id.data[i + 3] = a == null ? 255 : a; }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const nA = makeNoise(11), nB = makeNoise(23), nC = makeNoise(37);
const rustTex = canvasTex(4096, 384, (x, y) => {
  const u = x / 4096, v = y / 384;
  const cov = fbm(nA, u * 42, v * 7, 5), det = fbm(nB, u * 190, v * 30, 4), pit = fbm(nC, u * 520, v * 80, 2);
  const a = clamp((cov - 0.3) * 2.6) * 0.88 + 0.12 * det;
  const pk = 1 - 0.55 * ss(clamp((pit - 0.62) / 0.12));
  const k = clamp(det * 1.25 - 0.1);
  return [lerp(62, 128, k) * pk, lerp(40, 70, k) * pk, lerp(26, 34, k) * pk, Math.round(clamp(a) * 255)];
});
rustTex.wrapS = rustTex.wrapT = THREE.ClampToEdgeWrapping;
const polishData = new Uint8Array(256 * 4);
const polishTex = new THREE.DataTexture(polishData, 256, 1, THREE.RGBAFormat); polishTex.magFilter = polishTex.minFilter = THREE.LinearFilter; polishTex.needsUpdate = true;

const stoneTex = canvasTex(512, 128, (x, y) => { const n = fbm(nB, x / 40, y / 40, 4), s = nC(x * 0.9, y * 0.9); const k = 0.75 + 0.35 * n + (s > 0.9 ? -0.3 : s < 0.08 ? 0.25 : 0); return [120 * k, 104 * k, 84 * k]; });
const slabTex = canvasTex(1024, 1024, (x, y) => { const n = fbm(nA, x / 90, y / 90, 6), m = fbm(nC, x / 14, y / 14, 3); let k = 0.55 + 0.5 * n + 0.18 * (m - 0.5); const crack = Math.abs(fbm(nB, x / 160, y / 160, 4) - 0.5) < 0.006 ? 0.55 : 1; k *= crack; return [70 * k, 62 * k, 54 * k]; });
slabTex.wrapS = slabTex.wrapT = THREE.RepeatWrapping; slabTex.repeat.set(13, 13);
function radialTex(inner, outer) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); const t = new THREE.CanvasTexture(c); return t; }
const dotTex = radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)');

/* ============ materials ============ */
const steel = new THREE.MeshPhysicalMaterial({ color: 0xdedad2, metalness: 1, roughness: 0.12 });
steel.onBeforeCompile = (sh) => {
  sh.uniforms.rustTex = { value: rustTex }; sh.uniforms.polishTex = { value: polishTex };
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vUv2;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvUv2 = uv;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vUv2;\nuniform sampler2D rustTex;\nuniform sampler2D polishTex;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec4 rs = texture2D(rustTex, vUv2);
      float pol = texture2D(polishTex, vec2(vUv2.x, 0.5)).r;
      float rust = clamp(rs.a * (1.0 - pol) * 1.1, 0.0, 1.0);
      float dull = (1.0 - pol);
      diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.5, dull), rs.rgb, rust);`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.42, dull);
      roughnessFactor = mix(roughnessFactor, 0.92, rust);`)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor = mix(metalnessFactor, 0.2, rust);`);
};
const gold = new THREE.MeshPhysicalMaterial({ color: 0xd6a834, metalness: 1, roughness: 0.24 });
const goldGrip = new THREE.MeshPhysicalMaterial({ color: 0xb08526, metalness: 1, roughness: 0.4 });

/* ============ sword ============ */
function bladeGeometry() {
  const groove = [[1, 0], [0.62, 0.7], [0.24, 1], [0.13, 0.72], [0, 0.62], [-0.13, 0.72], [-0.24, 1], [-0.62, 0.7], [-1, 0], [-0.62, -0.7], [-0.24, -1], [-0.13, -0.72], [0, -0.62], [0.13, -0.72], [0.24, -1], [0.62, -0.7]];
  const flat = [[1, 0], [0.62, 0.7], [0.24, 0.93], [0.13, 0.97], [0, 1], [-0.13, 0.97], [-0.24, 0.93], [-0.62, 0.7], [-1, 0], [-0.62, -0.7], [-0.24, -0.93], [-0.13, -0.97], [0, -1], [0.13, -0.97], [0.24, -0.93], [0.62, -0.7]];
  const NP = groove.length, SEG = 160, rings = [];
  for (let i = 0; i <= SEG; i++) {
    const u = i / SEG, wf = widthF(u);
    const tf = (1 - 0.3 * u) * (u < 0.8 ? 1 : Math.max(0.25, 1 - (u - 0.8) / 0.2 * 0.75));
    const fd = u < 0.7 ? 1 : Math.max(0, 1 - (u - 0.7) / 0.12);
    const ring = [];
    for (let j = 0; j < NP; j++) ring.push([-u * L, lerp(flat[j][1], groove[j][1], fd) * HT * tf, lerp(flat[j][0], groove[j][0], fd) * HW * wf]);
    rings.push(ring);
  }
  const pos = [], uv = [];
  for (let i = 0; i < SEG; i++) for (let j = 0; j < NP; j++) {
    const j2 = (j + 1) % NP, a = rings[i][j], b = rings[i][j2], c = rings[i + 1][j2], d = rings[i + 1][j];
    const ua = i / SEG, ub = (i + 1) / SEG, va = j / NP, vb = (j + 1) / NP;
    pos.push(...a, ...d, ...c, ...a, ...c, ...b); uv.push(ua, va, ub, va, ub, vb, ua, va, ub, vb, ua, vb);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
const rig = new THREE.Group(); scene.add(rig);
const pose = new THREE.Group(); pose.rotation.order = 'ZYX'; rig.add(pose);
const inner = new THREE.Group(); inner.position.x = OFF; pose.add(inner);
{
  const blade = new THREE.Mesh(bladeGeometry(), steel); inner.add(blade);
  const curve = new THREE.CatmullRomCurve3([V([-0.05, 0, -0.27]), V([0.0, 0, -0.17]), V([0.014, 0, 0]), V([0.0, 0, 0.17]), V([-0.05, 0, 0.27])]);
  inner.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.022, 18), gold));
  for (const z of [-0.27, 0.27]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.031, 24, 16), gold); e.position.set(-0.05, 0, z); inner.add(e); }
  const block = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.05, 0.12, 3, 0.012), gold); block.position.x = 0.006; inner.add(block);
  const cg = new THREE.CylinderGeometry(0.026, 0.028, 0.34, 48, 110, false);
  const p = cg.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ang = Math.atan2(z, x), rr = Math.hypot(x, z); if (rr < 1e-5) continue;
    const gr = Math.pow(0.5 + 0.5 * Math.sin(ang * 2 + y * 110), 4); const k = 1 - 0.14 * gr; p.setX(i, x * k); p.setZ(i, z * k); }
  cg.computeVertexNormals();
  const grip = new THREE.Mesh(cg, goldGrip); grip.rotation.z = -Math.PI / 2; grip.position.x = 0.03 + 0.17; inner.add(grip);
  const neck = new THREE.Mesh(new THREE.SphereGeometry(0.033, 24, 16), gold); neck.position.x = 0.39; inner.add(neck);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.017, 24, 64), gold); ring.rotation.x = Math.PI / 2; ring.position.x = 0.477; inner.add(ring);
  inner.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
}

/* ============ set ============ */
const slab = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ map: slabTex, bumpMap: slabTex, bumpScale: 1.4, roughness: 0.86, color: 0x8a8070 }));
slab.rotation.x = -Math.PI / 2; slab.receiveShadow = true; scene.add(slab);
const stone = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.065, 0.11, 4, 0.014), new THREE.MeshStandardMaterial({ map: stoneTex, bumpMap: stoneTex, bumpScale: 0.8, roughness: 0.95, color: 0xcfc2ad }));
stone.castShadow = true; scene.add(stone);

const key = new THREE.SpotLight(0xffd9a8, 80, 0, 0.42, 0.75, 2);
key.position.set(0.3, 5.2, 1.4); key.target.position.set(0, 0, 0); scene.add(key, key.target);
key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.01; key.shadow.camera.near = 1; key.shadow.camera.far = 12;
const rim = new THREE.DirectionalLight(0xffbf72, 1.2); rim.position.set(-2.5, 2, -3); scene.add(rim);
const forge = new THREE.PointLight(0xff6418, 12, 0, 2); forge.position.set(-1.6, 0.7, -3.4); scene.add(forge);
const sparkL = new THREE.PointLight(0xffa24a, 0, 0, 2); scene.add(sparkL);
const glintL = new THREE.PointLight(0xfff0d8, 0, 0, 2); scene.add(glintL);
scene.add(new THREE.HemisphereLight(0x302418, 0x080604, 0.12));

// volumetric beam
const beamMat = new THREE.ShaderMaterial({
  uniforms: { uI: { value: 0.6 }, uC: { value: new THREE.Color(0xffd6a0) } },
  vertexShader: `varying vec3 vN; varying vec3 vV; varying float vH; void main(){ vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.0); vV = normalize(-mv.xyz); vH = (position.y + 2.6)/5.2; gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform float uI; uniform vec3 uC; varying vec3 vN; varying vec3 vV; varying float vH; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 3.0); float fade = smoothstep(0.0, 0.35, vH) * mix(0.35, 1.0, vH); gl_FragColor = vec4(uC * f * fade * uI * 0.22, 1.0); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
});
const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 1.7, 5.2, 64, 1, true), beamMat);
beam.position.set(0.15, 2.6, 0.7); beam.lookAt(0, -10, 0); beam.rotation.set(0, 0, 0);
{ const dir = new THREE.Vector3(0 - 0.3, 0 - 5.2, 0 - 1.4).normalize(); beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir); beam.position.set(0.3, 5.2, 1.4).addScaledVector(dir, 2.6); }
scene.add(beam);

// forge glow behind
const glowMat = new THREE.SpriteMaterial({ map: radialTex('rgba(255,140,50,1)', 'rgba(255,90,20,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: new THREE.Color(1, 1, 1) });
const glow = new THREE.Sprite(glowMat); glow.position.set(-1.8, 0.7, -5.2); glow.scale.set(7, 4.2, 1); scene.add(glow);

// particle pools
function pointsPool(n, size, color) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const m = new THREE.PointsMaterial({ size, map: dotTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
  const o = new THREE.Points(g, m); o.frustumCulled = false; scene.add(o); return o;
}
function linesPool(n) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
  const m = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const o = new THREE.LineSegments(g, m); o.frustumCulled = false; scene.add(o); return o;
}
const MAXS = 6000;
const sparkPts = pointsPool(MAXS, 0.011, 1), sparkLines = linesPool(MAXS);
const emberPts = pointsPool(400, 0.016, 1), dustPts = pointsPool(700, 0.0055, 1);
const infPts = pointsPool(2400, 0.05, 1), infLines = linesPool(2400);

/* ============ particle definitions ============ */
const SPARKS = [];
{
  const r = rng(42), G = 9.8;
  for (const s of STROKES) for (let i = 0; i < s.n; i++) {
    const tsp = s.ts + r() * (s.te - s.ts), x = strokeX(s, tsp) + (r() - 0.5) * 0.14, z = -edgeZ(x) - 0.008;
    const vx = s.dir * (0.5 + r() * 2.6) + (r() - 0.5) * 0.8, vy = 0.9 + r() * 2.8, vz = 0.4 + r() * 2.4, y0 = 0.035;
    const th = (vy + Math.sqrt(vy * vy + 2 * G * y0)) / G;
    SPARKS.push({ t0: tsp, x0: x, y0, z0: z, vx, vy, vz, th, hx: x + vx * th, hz: z + vz * th, vyh: -(vy - G * th) * 0.3, life: 0.35 + r() * 0.85, w: 0.7 + r() * 0.6 });
  }
}
function sparkAt(s, age, o) {
  const G = 9.8;
  if (age < s.th) { o[0] = s.x0 + s.vx * age; o[1] = s.y0 + s.vy * age - 0.5 * G * age * age; o[2] = s.z0 + s.vz * age; return; }
  const a = age - s.th; o[0] = s.hx + s.vx * 0.5 * a; o[1] = Math.max(0.002, s.vyh * a - 0.5 * G * a * a); o[2] = s.hz + s.vz * 0.5 * a;
}
const EMBERS = []; { const r = rng(5); for (let i = 0; i < 400; i++) EMBERS.push({ t0: -12 + r() * 54, life: 7 + r() * 6, x: (r() - 0.5) * 7, z: -4 + r() * 5.5, sp: 0.08 + r() * 0.22, amp: 0.05 + r() * 0.2, f: 0.3 + r(), ph: r() * 6.28, k: 0.4 + r() * 0.8 }); }
const DUST = []; { const r = rng(8); for (let i = 0; i < 700; i++) { const hgt = r(), rad = Math.sqrt(r()) * lerp(0.18, 1.6, 1 - hgt) * 0.95, a = r() * 6.28; DUST.push({ hgt, rad, a, f: 0.05 + r() * 0.2, ph: r() * 6.28, k: 0.3 + r() * 0.7 }); } }

/* ============ polish ============ */
function polishAt(u, t) {
  const x = WX(u); let p = 0;
  for (const s of STROKES) { if (t < s.ts) break; const xs = strokeX(s, t);
    const pass = s.dir < 0 ? clamp((x + STONE_HL - xs) / (2 * STONE_HL)) : clamp((xs - (x - STONE_HL)) / (2 * STONE_HL));
    p += s.a * pass; }
  return clamp(p * 1.1 + win(t, 24.3, 26.2));
}

/* ============ logo badge ============ */
const logoImg = new Image(); logoImg.src = 'logo.png';
let badge = null;
function buildBadge() {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  g.drawImage(logoImg, 0, 0, S, S);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); g.globalCompositeOperation = 'source-over';
  // alpha map: white logo on black
  const am = document.createElement('canvas'); am.width = am.height = S; const ag = am.getContext('2d'); ag.fillStyle = '#000'; ag.fillRect(0, 0, S, S); ag.drawImage(c, 0, 0);
  // height map by blurring, then normals
  const hm = document.createElement('canvas'); hm.width = hm.height = S; const hg = hm.getContext('2d'); hg.fillStyle = '#000'; hg.fillRect(0, 0, S, S); hg.filter = 'blur(7px)'; hg.drawImage(am, 0, 0); hg.filter = 'none';
  const hd = hg.getImageData(0, 0, S, S).data, nm = document.createElement('canvas'); nm.width = nm.height = S; const ng = nm.getContext('2d'), nd = ng.createImageData(S, S);
  const hAt = (x, y) => hd[((Math.min(S - 1, Math.max(0, y))) * S + Math.min(S - 1, Math.max(0, x))) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * 9, dy = (hAt(x, y + 1) - hAt(x, y - 1)) * 9; const l = Math.hypot(dx, dy, 1); const i = (y * S + x) * 4; nd.data[i] = (-dx / l * 0.5 + 0.5) * 255; nd.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; nd.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; nd.data[i + 3] = 255; }
  ng.putImageData(nd, 0, 0);
  const at = new THREE.CanvasTexture(am), nt = new THREE.CanvasTexture(nm); nt.colorSpace = THREE.NoColorSpace;
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xd8aa36, metalness: 1, roughness: 0.22, alphaMap: at, normalMap: nt, normalScale: new THREE.Vector2(1.4, 1.4), transparent: true, opacity: 0, depthWrite: false, clearcoat: 0.4, clearcoatRoughness: 0.2 });
  badge = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); badge.visible = false; scene.add(badge);
}

/* ============ D framing ============ */
const SWORD_TOP = 1.45 + OFF + POM_END, SWORD_TIP = 1.45 + OFF + TIP; // upright rig y = 1.45
const BADGE_S = (SWORD_TOP - SWORD_TIP) / 0.9, BADGE_Y = (SWORD_TOP + SWORD_TIP) / 2, BADGE_X = -0.043 * BADGE_S;
const D_FOV = 42, TANH = Math.tan(THREE.MathUtils.degToRad(D_FOV / 2));
const LOGO_PX = 0.52 * Math.min(W, H);
const D_DIST = BADGE_S * H / (2 * LOGO_PX * TANH);
const D_LOOKY = BADGE_Y - 0.28 * D_DIST * TANH;
const INF = { x: BADGE_X + (305 / 512 - 0.5) * BADGE_S, y: BADGE_Y - (300 / 512 - 0.5) * BADGE_S, a: 0.33 * BADGE_S };

/* ============ shots ============ */
let xsNow = 0;
const SH = [
  [0, 3.2, (t, k) => ({ p: [lerp(0.22, -0.3, k), 0.17, 0.27], l: [lerp(0.04, -0.46, k), 0.028, -0.02], fov: 30, dof: 0.32 })],
  [3.2, 6.0, (t, k) => ({ p: [lerp(-1.42, -0.3, k), 0.062, 0.31], l: [lerp(-1.05, 0.05, k), 0.03, 0.07], fov: 30, dof: 0.42 })],
  [6.0, 9.0, (t, k) => ({ p: [lerp(-2.95, -2.55, k), lerp(1.12, 0.96, k), lerp(1.25, 1.08, k)], l: [0.05, 0.0, 0], fov: 36 })],
  [9.0, 10.6, (t, k) => ({ p: [xsNow + 0.32, 0.27, 0.56], l: [xsNow, 0.03, -0.05], fov: 30, dof: 0.68 })],
  [10.6, 12.2, (t, k) => ({ p: [xsNow - 0.46, 0.075, 0.64], l: [xsNow, 0.06, -0.05], fov: 34, dof: 0.8 })],
  [12.2, 13.8, (t, k) => ({ p: [0.05, 3.05, 0.32], l: [0, 0, 0.05], fov: 46, up: [Math.cos(0.25 + k * 0.12), 0, -Math.sin(0.25 + k * 0.12)] })],
];
{
  const types = [
    () => ({ p: [xsNow + 0.36, 0.27, 0.62], l: [xsNow, 0.03, -0.05], fov: 32 }),
    () => ({ p: [xsNow - 0.5, 0.07, 0.68], l: [xsNow + 0.05, 0.07, -0.05], fov: 34 }),
    (t, k) => ({ p: [0.05, 3.0, 0.3], l: [0, 0, 0.05], fov: 46, up: [Math.cos(0.3 - k * 0.1), 0, -Math.sin(0.3 - k * 0.1)] }),
    (t, k) => ({ p: [-2.35, lerp(0.55, 0.5, k), 0.78], l: [0.2, 0.02, 0.0], fov: 34 }),
    () => ({ p: [xsNow + 0.14, 0.46, 0.3], l: [xsNow - 0.05, 0.02, -0.04], fov: 34 }),
  ];
  for (let i = 0; i < 15; i++) SH.push([CUTS[i], CUTS[i + 1], types[i % types.length]]);
}
SH.push(
  [19.6, 22.0, (t, k) => ({ p: [lerp(-2.65, -2.3, k), 0.82, 1.02], l: [0.1, 0, 0], fov: 34 })],
  [22.0, 24.0, (t, k) => ({ p: [xsNow - 0.5, 0.075, 0.68], l: [xsNow + 0.05, 0.065, -0.05], fov: 34, dof: 1 })],
  [24.0, 27.8, (t, k) => ({ p: [0.0, 0.42, lerp(3.45, 3.1, k)], l: [0, lerp(0.35, 1.4, eio(win(t, 24.2, 26.4))), 0], fov: 48 })],
  [27.8, 30.4, (t, k) => ({ p: [lerp(0.95, 1.35, k), lerp(1.5, 1.85, k), lerp(4.0, 4.6, k)], l: [0, 1.15, 0], fov: 44 })],
  [30.4, 33.0, (t, k) => ({ p: [lerp(0.35, 0.2, k), 1.35, lerp(3.4, 3.1, k)], l: [0, 1.4, 0], fov: 40 })],
  [33.0, 35.65, (t, k) => { const q = eio(win(t, 33.0, 35.55)); return { p: [0, lerp(1.4, D_LOOKY, q), lerp(4.6, D_DIST, q)], l: [0, lerp(1.4, D_LOOKY, q), 0], fov: D_FOV }; }],
  [35.65, 40.01, (t, k) => ({ p: [0, D_LOOKY, lerp(D_DIST, D_DIST * 0.95, eo(k))], l: [0, D_LOOKY, 0], fov: D_FOV })],
);
function shotAt(t) { for (const s of SH) if (t >= s[0] && t < s[1]) return s; return SH[SH.length - 1]; }

/* ============ post ============ */
const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: MSAA });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bokeh = new BokehPass(scene, camera, { focus: 0.4, aperture: 0.004, maxblur: 0.008 }); composer.addPass(bokeh);
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.7, 0.55, 0.82); composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ============ update ============ */
const tmp = [0, 0, 0];
function update(t) {
  const w = wt(t);
  xsNow = stoneX(t);

  // polish texture
  for (let i = 0; i < 256; i++) { const v = Math.round(polishAt(i / 255, t) * 255); polishData[i * 4] = polishData[i * 4 + 1] = polishData[i * 4 + 2] = v; polishData[i * 4 + 3] = 255; }
  polishTex.needsUpdate = true;

  // sword pose
  const rise = eio(win(t, 24.2, 26.4));
  rig.position.set(0, lerp(0.03, 1.45, rise) + (t > 26.4 ? 0.012 * Math.sin((t - 26.4) * 1.3) : 0), 0);
  pose.rotation.x = lerp(0, Math.PI / 2, rise); pose.rotation.z = lerp(0, Math.PI / 2, rise);
  let spin = 0;
  if (t >= 24.2 && t < 27.8) spin = lerp(-0.9, 0.12, eio(win(t, 24.6, 27.4)));
  else if (t >= 27.8 && t < 30.4) spin = 0.12 + 0.28 * Math.sin((t - 27.8) * 0.9);
  else if (t >= 30.4 && t < 33.0) spin = lerp(0.18, -0.05, win(t, 30.4, 33));
  rig.rotation.y = spin;
  rig.visible = t < 35.72;

  // stone
  stone.visible = t >= 8.3 && t < 33.0;
  if (t < 24.0) {
    const drop = 1 - eo(win(t, 8.3, 8.85));
    stone.position.set(xsNow, 0.056 + drop * 0.35, -edgeZ(xsNow) - 0.046);
    stone.rotation.set(-0.38, 0, 0);
  } else { stone.position.set(0.55, 0.0325, 0.55); stone.rotation.set(0, 0.35, 0); }

  // lights and atmosphere
  const kI = kf([[0, 26], [8.8, 34], [9.0, 60], [13.8, 70], [19.5, 110], [19.6, 26], [24.0, 30], [24.4, 60], [26.4, 230], [30.3, 170], [30.5, 70], [32.9, 70], [33.0, 150], [35.6, 120], [40, 110]], t);
  key.intensity = kI;
  scene.environmentIntensity = kf([[0, 0.28], [8.8, 0.32], [9.0, 0.5], [13.8, 0.55], [19.5, 0.9], [19.6, 0.22], [24.0, 0.25], [26.4, 1.3], [30.3, 1.35], [30.5, 0.3], [32.9, 0.3], [33, 1.1], [35.6, 1.0], [40, 1.0]], t);
  const flick = 0.85 + 0.15 * Math.sin(t * 7.3) * Math.sin(t * 3.1 + 1.2) + 0.08 * Math.sin(t * 17.1);
  forge.intensity = kf([[0, 10], [13.8, 14], [19.5, 30], [19.6, 6], [24, 8], [33, 8], [35.6, 3], [40, 3]], t) * flick;
  glowMat.color.setScalar(kf([[0, 0.5], [13.8, 0.7], [19.5, 1.3], [19.6, 0.3], [24, 0.4], [33, 0.4], [35.6, 0.15], [40, 0.15]], t) * flick);
  beamMat.uniforms.uI.value = kf([[0, 0.55], [9, 0.75], [19.5, 0.9], [19.6, 0.35], [24, 0.4], [26.4, 1.1], [33.0, 0.8], [34.6, 0.0], [40, 0]], t);
  rim.intensity = kf([[0, 0.8], [24, 0.8], [26.4, 2.2], [35.6, 1.6], [40, 1.6]], t);
  scene.fog.density = kf([[0, 0.08], [24, 0.08], [26.4, 0.05], [33.0, 0.035], [35.0, 0.01], [40, 0.01]], t);
  slab.visible = t < 33.0;
  glow.visible = t < 35.7;

  const st = activeStroke(t);
  if (st && t < 24) { sparkL.position.set(xsNow, 0.3, -edgeZ(xsNow) - 0.05); sparkL.intensity = (st.kind === 'fast' ? 0.12 : 0.18) * (0.7 + 0.3 * Math.sin(t * 61)) * Math.sin(Math.PI * win(t, st.ts, st.te)); }
  else sparkL.intensity = 0;

  // glint light: sweeps in C and D
  glintL.intensity = 0;
  if (t >= 26.0 && t < 27.6) { const q = win(t, 26.0, 27.6); glintL.position.set(lerp(-1.4, 1.4, q), lerp(2.6, 0.6, q), 1.2); glintL.intensity = 6 * Math.sin(Math.PI * q); }
  if (t >= 30.8 && t < 32.8) { const q = win(t, 30.8, 32.8); glintL.position.set(0.9, lerp(2.8, 0.1, q), 1.8); glintL.intensity = 0.9 * Math.sin(Math.PI * q); }
  if (t >= 36.1 && t < 37.6) { const q = win(t, 36.1, 37.6); glintL.position.set(BADGE_X + lerp(-2.2, 2.2, q), BADGE_Y + lerp(1.2, -1.2, q), 2.2); glintL.intensity = 40 * Math.sin(Math.PI * q); }

  // badge
  if (badge) {
    const on = t >= 35.6;
    badge.visible = on;
    if (on) {
      badge.position.set(BADGE_X, BADGE_Y, 0.02); badge.scale.setScalar(BADGE_S);
      badge.rotation.y = 0.16 * Math.sin((t - 35.6) * 0.8) * Math.exp(-(t - 35.6) * 0.35);
      badge.material.opacity = eo(win(t, 35.6, 35.95));
    }
  }

  // camera
  const s = shotAt(t), k = win(t, s[0], s[1]), c = s[2](t, k);
  camera.position.set(...c.p); camera.up.set(...(c.up || [0, 1, 0])); camera.lookAt(...c.l);
  camera.fov = PORTRAIT ? c.fov : c.fov * 0.72; camera.updateProjectionMatrix();
  if (c.dof) { bokeh.enabled = true; bokeh.uniforms.focus.value = Math.hypot(c.p[0] - c.l[0], c.p[1] - c.l[1], c.p[2] - c.l[2]); bokeh.uniforms.aperture.value = 0.0035; bokeh.uniforms.maxblur.value = 0.007; }
  else bokeh.enabled = false;
  bloom.strength = kf([[0, 0.5], [9, 0.62], [19.5, 0.75], [19.6, 0.45], [24, 0.45], [26.4, 0.55], [33, 0.6], [35.0, 0.9], [35.55, 1.5], [36.2, 0.6], [40, 0.55]], t);
  bloom.threshold = t >= 24 && t < 33 ? 0.92 : 0.82;

  // sparks
  {
    const pp = sparkPts.geometry.attributes.position.array, pc = sparkPts.geometry.attributes.color.array;
    const lp = sparkLines.geometry.attributes.position.array, lc = sparkLines.geometry.attributes.color.array;
    let n = 0;
    for (const s of SPARKS) {
      if (t < s.t0 || n >= MAXS) continue;
      const age = w - wt(s.t0); if (age > s.life) continue;
      const kk = 1 - age / s.life;
      sparkAt(s, age, tmp); const x1 = tmp[0], y1 = tmp[1], z1 = tmp[2];
      sparkAt(s, Math.max(0, age - 0.018), tmp);
      const hot = kk * kk, r = 3.2 * kk + 0.6, g = 2.1 * hot + 0.25, b = 1.0 * hot * hot + 0.05;
      pp.set([x1, y1, z1], n * 3); pc.set([r * s.w, g * s.w, b * s.w], n * 3);
      lp.set([tmp[0], tmp[1], tmp[2], x1, y1, z1], n * 6); lc.set([r * 0.3, g * 0.3, b * 0.3, r, g, b], n * 6);
      n++;
    }
    sparkPts.geometry.setDrawRange(0, n); sparkLines.geometry.setDrawRange(0, n * 2);
    sparkPts.geometry.attributes.position.needsUpdate = sparkPts.geometry.attributes.color.needsUpdate = true;
    sparkLines.geometry.attributes.position.needsUpdate = sparkLines.geometry.attributes.color.needsUpdate = true;
  }
  // embers
  {
    const pp = emberPts.geometry.attributes.position.array, pc = emberPts.geometry.attributes.color.array; let n = 0;
    const ef = kf([[0, 0.8], [19.5, 1.4], [19.6, 0.5], [24, 0.6], [33, 0.8], [40, 1.0]], t);
    for (const e of EMBERS) { const a = t - e.t0; if (a < 0 || a > e.life) continue; const q = a / e.life;
      pp.set([e.x + Math.sin(a * e.f + e.ph) * e.amp, 0.02 + a * e.sp, e.z + Math.cos(a * e.f * 0.7 + e.ph) * e.amp * 0.5], n * 3);
      const br = Math.sin(q * Math.PI) * e.k * ef; pc.set([2.2 * br, 1.1 * br, 0.35 * br], n * 3); n++; }
    emberPts.geometry.setDrawRange(0, n); emberPts.geometry.attributes.position.needsUpdate = emberPts.geometry.attributes.color.needsUpdate = true;
  }
  // dust in the beam
  {
    const pp = dustPts.geometry.attributes.position.array, pc = dustPts.geometry.attributes.color.array, bi = beamMat.uniforms.uI.value;
    const top = new THREE.Vector3(0.3, 5.2, 1.4), dir = new THREE.Vector3(-0.3, -5.2, -1.4).normalize();
    let n = 0;
    for (const d of DUST) { const hgt = (d.hgt + t * 0.004) % 1, along = (1 - hgt) * 5.2, a = d.a + t * d.f;
      const cx = top.x + dir.x * along, cy = top.y + dir.y * along, cz = top.z + dir.z * along;
      pp.set([cx + Math.cos(a) * d.rad, cy + Math.sin(t * d.f + d.ph) * 0.05, cz + Math.sin(a) * d.rad], n * 3);
      const br = d.k * bi * 0.5; pc.set([br, br * 0.85, br * 0.6], n * 3); n++; }
    dustPts.geometry.setDrawRange(0, n); dustPts.geometry.attributes.position.needsUpdate = dustPts.geometry.attributes.color.needsUpdate = true;
  }
  // infinity trail
  {
    const pp = infPts.geometry.attributes.position.array, pc = infPts.geometry.attributes.color.array;
    const lp = infLines.geometry.attributes.position.array, lc = infLines.geometry.attributes.color.array;
    let n = 0;
    if (t >= 33.1 && t < 35.75) {
      const head = 2 * Math.PI * 1.08 * eio(win(t, 33.2, 35.3)), fade = 1 - win(t, 35.6, 35.75);
      const M = 1400, lem = (th, o) => { const s = Math.sin(th), cc = Math.cos(th), dd = 1 + s * s; o[0] = INF.x + INF.a * cc / dd; o[1] = INF.y + INF.a * s * cc / dd * 0.9; o[2] = 0.24 * BADGE_S * 0.12 * s / 0.12 * 0.35; };
      let prev = null;
      for (let i = 0; i < M; i++) {
        const th = head * (i / (M - 1)) - Math.PI / 2 + 0.0001; lem(th, tmp);
        const rel = i / (M - 1), br = (0.5 + 1.2 * Math.pow(rel, 8) + (rel > 0.99 ? 4 : 0)) * fade * 0.55;
        pp.set(tmp, n * 3); pc.set([2.4 * br, 1.7 * br, 0.7 * br], n * 3);
        if (prev) { lp.set([prev[0], prev[1], prev[2], tmp[0], tmp[1], tmp[2]], n * 6); lc.set([1.6 * br, 1.1 * br, 0.45 * br, 1.6 * br, 1.1 * br, 0.45 * br], n * 6); }
        prev = [tmp[0], tmp[1], tmp[2]]; n++;
      }
    }
    infPts.geometry.setDrawRange(0, n); infLines.geometry.setDrawRange(0, Math.max(0, n - 1) * 2);
    infPts.geometry.attributes.position.needsUpdate = infPts.geometry.attributes.color.needsUpdate = true;
    infLines.geometry.attributes.position.needsUpdate = infLines.geometry.attributes.color.needsUpdate = true;
  }
}

/* ============ 2D overlay: typography, grade, grain ============ */
const out = document.getElementById('out'); out.width = W; out.height = H;
const x = out.getContext('2d');
const COL = { bone: '#F1E8D5', dull: '#C4BAA6', ash: '#B3A994', gold: '#D6A834', hi: '#FBE3A0', ink: '#1B1306' };
const K = '"Reem Kufi", "Noto Kufi Arabic", sans-serif', RQ = '"Aref Ruqaa", serif', PX = '"IBM Plex Sans Arabic", sans-serif';
const MAXW = PORTRAIT ? W * 0.86 : W * 0.7;
function goldPaint(left, right, glint) {
  if (glint == null || glint <= 0 || glint >= 1) return COL.gold;
  const g = x.createLinearGradient(left, 0, right, 0), f = 1 - glint, st = (o, c) => g.addColorStop(clamp(o), c);
  st(0, COL.gold); st(f - 0.16, COL.gold); st(f - 0.06, COL.hi); st(f, '#FFF8E6'); st(f + 0.06, COL.hi); st(f + 0.16, COL.gold); st(1, COL.gold); return g;
}
function segText(segs, cx, cy, size, fam, weight, o = {}) {
  const alpha = o.alpha == null ? 1 : o.alpha; if (alpha <= 0.002) return;
  x.save(); x.direction = 'rtl'; x.textAlign = 'right'; x.textBaseline = 'middle';
  let fs = size; const setF = () => x.font = `${weight} ${fs}px ${fam}`; setF();
  let ws = segs.map(s => x.measureText(s.t).width), tot = ws.reduce((a, b) => a + b, 0);
  if (tot > MAXW) { fs *= MAXW / tot; setF(); ws = segs.map(s => x.measureText(s.t).width); tot = ws.reduce((a, b) => a + b, 0); }
  cy += o.dy || 0; const sc = o.scale || 1;
  if (sc !== 1) { x.translate(cx, cy); x.scale(sc, sc); x.translate(-cx, -cy); }
  x.globalAlpha = alpha;
  const right = cx + tot / 2, left = cx - tot / 2, rv = o.reveal == null ? 1 : o.reveal, pad = fs * 0.25, edge = right + pad - rv * (tot + pad * 2);
  if (rv < 1) { x.beginPath(); x.rect(edge, cy - fs * 1.3, right + pad - edge, fs * 2.6); x.clip(); }
  x.shadowColor = 'rgba(0,0,0,.65)'; x.shadowBlur = 28 * U;
  let xr = right; segs.forEach((s, i) => { x.fillStyle = s.c === 'gold' ? goldPaint(left, right, o.glint) : (COL[s.c] || s.c); x.fillText(s.t, xr, cy); xr -= ws[i]; });
  x.restore();
  if (rv > 0 && rv < 1) {
    x.save(); x.globalCompositeOperation = 'lighter'; x.globalAlpha = alpha * Math.sin(rv * Math.PI);
    const g = x.createLinearGradient(0, cy - fs * 0.85, 0, cy + fs * 0.6); g.addColorStop(0, 'rgba(251,227,160,0)'); g.addColorStop(.5, 'rgba(255,246,222,1)'); g.addColorStop(1, 'rgba(251,227,160,0)');
    x.fillStyle = g; x.shadowColor = 'rgba(246,200,90,1)'; x.shadowBlur = 26 * U; x.fillRect(edge - 1.6 * U, cy - fs * 0.85, 3.2 * U, fs * 1.45); x.restore();
  }
}
function drawButton(label, cy, alpha) {
  if (alpha <= 0) return; x.save(); x.globalAlpha = alpha;
  x.font = `600 ${44 * U}px ${K}`; x.direction = 'rtl'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const w = x.measureText(label).width + 110 * U, h = 96 * U, X = W / 2 - w / 2, Y = cy - h / 2, ch = 18 * U;
  x.fillStyle = COL.gold; x.beginPath(); x.moveTo(X + ch, Y); x.lineTo(X + w, Y); x.lineTo(X + w, Y + h - ch); x.lineTo(X + w - ch, Y + h); x.lineTo(X, Y + h); x.lineTo(X, Y + ch); x.closePath(); x.fill();
  x.fillStyle = COL.ink; x.fillText(label, W / 2, cy + 2 * U); x.restore();
}
let vign, grains = [];
function prepOverlay() {
  vign = document.createElement('canvas'); vign.width = W; vign.height = H; const v = vign.getContext('2d');
  const g = v.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.62); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.7)'); v.fillStyle = g; v.fillRect(0, 0, W, H);
  const r = rng(3);
  for (let k = 0; k < 4; k++) { const gc = document.createElement('canvas'); gc.width = gc.height = 256; const gx = gc.getContext('2d'), id = gx.createImageData(256, 256);
    for (let i = 0; i < id.data.length; i += 4) { const n = 128 + (r() - .5) * 150; id.data[i] = id.data[i + 1] = id.data[i + 2] = n; id.data[i + 3] = 255; } gx.putImageData(id, 0, 0); grains.push(gc); }
}
const TY = PORTRAIT ? H * 0.2 : H * 0.17, GAP = 132 * U;
function overlay(t) {
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  x.drawImage(renderer.domElement, 0, 0);
  x.drawImage(vign, 0, 0);
  const cx = W / 2, fin = (a, b, c, d) => Math.min(win(t, a, b), 1 - win(t, c, d));

  segText([{ t: 'كل سيف…', c: 'bone' }], cx, TY, 104 * U, K, 700, { reveal: eo(win(t, 0.8, 1.35)), alpha: 1 - win(t, 2.75, 3.1) });
  segText([{ t: '…كان حديد خام.', c: 'bone' }], cx, TY, 104 * U, K, 700, { reveal: eo(win(t, 3.4, 4.0)), alpha: 1 - win(t, 5.6, 5.95) });
  segText([{ t: 'ثقيل. باهت. ما يقطع شي.', c: 'ash' }], cx, TY, 76 * U, K, 600, { alpha: fin(6.3, 6.8, 8.55, 8.9), dy: (1 - eo(win(t, 6.3, 6.9))) * 22 * U });

  const LN = [[9.1, 10.4, [{ t: 'سحبة ', c: 'gold' }, { t: 'تشيل الكسل.', c: 'bone' }]], [10.7, 12.0, [{ t: 'سحبة ', c: 'gold' }, { t: 'تشيل العذر.', c: 'bone' }]], [12.3, 13.62, [{ t: 'و', c: 'bone' }, { t: 'سحبة ', c: 'gold' }, { t: 'تشيل «بكرة أبدأ».', c: 'bone' }]]];
  for (const [a, b, segs] of LN) if (t >= a && t < b + 0.2) segText(segs, cx, TY, 110 * U, K, 700, { reveal: eo(win(t, a + 0.02, a + 0.42)), alpha: 1 - win(t, b, b + 0.18), glint: win(t, a + 0.3, a + 0.9) });

  if (t >= 13.8 && t < 19.8) {
    let cur = null; for (const s of STROKES) if (s.kind === 'fast' && s.ts - 0.04 <= t) cur = s;
    if (cur) { const al = 1 - win(t, 19.52, 19.62), pop = 1 + 0.14 * (1 - eo(win(t, cur.ts - 0.04, cur.ts + 0.12)));
      segText([{ t: 'اليوم', c: 'ash' }], cx, TY - 96 * U, 50 * U, PX, 600, { alpha: al });
      segText([{ t: AR(cur.day), c: 'gold' }], cx, TY + 56 * U, 230 * U, K, 700, { alpha: al, scale: pop, glint: cur.day === 30 ? win(t, 19.3, 19.6) : null }); }
  }
  segText([{ t: 'فيه أيام ما لك خلق…', c: 'bone' }], cx, TY, 96 * U, K, 600, { reveal: eo(win(t, 19.95, 20.7)), alpha: 1 - win(t, 23.7, 24.0) });
  segText([{ t: '…وتسحب.', c: 'gold' }], cx, TY + GAP * 1.05, 112 * U, K, 700, { reveal: eo(win(t, 22.45, 22.85)), alpha: 1 - win(t, 23.7, 24.0), glint: win(t, 22.8, 23.5) });
  segText([{ t: 'الناس تشوف اللمعة.', c: 'bone' }], cx, TY, 106 * U, K, 700, { reveal: eo(win(t, 25.0, 25.6)), alpha: 1 - win(t, 27.45, 27.75) });
  segText([{ t: 'ما تشوف المسن.', c: 'ash' }], cx, TY, 96 * U, K, 600, { reveal: eo(win(t, 28.1, 28.6)), alpha: 1 - win(t, 30.05, 30.35) });
  segText([{ t: 'بس أنت تعرف.', c: 'gold' }], cx, H * (PORTRAIT ? 0.5 : 0.5), 196 * U, RQ, 700, { alpha: fin(30.9, 31.6, 32.6, 32.95), scale: 0.965 + 0.035 * eo(win(t, 30.9, 32.6)), glint: win(t, 31.3, 32.3) });
  segText([{ t: 'والصقل… ما له نهاية.', c: 'bone' }], cx, TY * (PORTRAIT ? 0.85 : 0.9), 84 * U, K, 600, { reveal: eo(win(t, 33.5, 34.2)), alpha: 1 - win(t, 35.2, 35.5) });

  // flash into the mark
  if (t >= 35.45 && t < 36.6) { const f = t < 35.62 ? win(t, 35.45, 35.62) : Math.pow(1 - win(t, 35.62, 36.6), 2);
    x.save(); x.globalCompositeOperation = 'lighter'; const cyL = H * 0.36; const g = x.createRadialGradient(cx, cyL, 0, cx, cyL, Math.max(W, H) * 0.7);
    g.addColorStop(0, `rgba(255,246,224,${0.95 * f})`); g.addColorStop(0.4, `rgba(255,214,140,${0.45 * f})`); g.addColorStop(1, 'rgba(255,200,120,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H); x.restore(); }

  if (t >= 36.3) {
    const base = H * 0.36 + LOGO_PX / 2;
    const yW = base + (PORTRAIT ? 78 : 56) * U, yT = yW + (PORTRAIT ? 138 : 110) * U, yB = yT + (PORTRAIT ? 150 : 118) * U, yU = yB + (PORTRAIT ? 96 : 80) * U;
    segText([{ t: 'صقل', c: 'gold' }], cx, yW, (PORTRAIT ? 128 : 104) * U, K, 700, { alpha: win(t, 36.5, 36.95), dy: (1 - eo(win(t, 36.5, 37.0))) * 24 * U, glint: win(t, 37.0, 37.8) });
    segText([{ t: 'كل يوم.. ', c: 'bone' }, { t: 'أحدّ من أمس.', c: 'gold' }], cx, yT, (PORTRAIT ? 80 : 68) * U, K, 700, { reveal: eo(win(t, 37.1, 37.7)), glint: win(t, 37.7, 38.5) });
    drawButton('ابدأ مع صقل', yB, eo(win(t, 37.9, 38.3)));
    segText([{ t: 'saqal.app', c: 'ash' }], cx, yU, 40 * U, PX, 500, { alpha: win(t, 38.1, 38.5) });
  }

  // fade in from black, fade out at the very end
  const blk = Math.max(1 - win(t, 0, 0.7), win(t, 39.75, 40.0) * 0.0);
  if (blk > 0) { x.fillStyle = `rgba(0,0,0,${blk})`; x.fillRect(0, 0, W, H); }

  const fr = Math.round(t * 24), r = rng(fr + 1), gc = grains[fr % grains.length];
  x.save(); x.globalCompositeOperation = 'overlay'; x.globalAlpha = 0.075;
  const ox = -Math.floor(r() * 256), oy = -Math.floor(r() * 256);
  for (let yy = oy; yy < H; yy += 256) for (let xx = ox; xx < W; xx += 256) x.drawImage(gc, xx, yy);
  x.restore();
}

/* ============ boot ============ */
window.renderFrame = (t, type = 'image/jpeg', q = 0.93) => { update(t); composer.render(); overlay(t); return out.toDataURL(type, q); };
window.ready = (async () => {
  await logoImg.decode();
  await Promise.all([document.fonts.load(`700 100px "Reem Kufi"`, 'السيف'), document.fonts.load(`600 100px "Reem Kufi"`, 'السيف'), document.fonts.load(`700 100px "Aref Ruqaa"`, 'بس أنت'), document.fonts.load(`600 40px "IBM Plex Sans Arabic"`, 'اليوم'), document.fonts.load(`500 40px "IBM Plex Sans Arabic"`, 'saqal')]);
  buildBadge(); prepOverlay();
  update(0); composer.render();
  window.FONTS_OK = document.fonts.check(`700 100px "Reem Kufi"`, 'السيف');
  window.INFO = { D_DIST, D_LOOKY, BADGE_S, BADGE_Y, strokes: STROKES.length, sparks: SPARKS.length };
  return true;
})();
