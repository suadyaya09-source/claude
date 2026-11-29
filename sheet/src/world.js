import { clock } from './clock.js';
// Below the paper.
import * as THREE from 'three';
import { V, add, sub, mul, dot, dist, norm, leftN, clamp, smooth, ease, closestOnSeg, findPath, pushOut, pointInPoly, offsetPoly } from './geom.js';
import { makeMaterials } from './textures.js';
import { buildHouse, buildChair, buildDesk, buildBook } from './build3d.js';
import { Reader } from './reader.js';
import { T, TP, HH, EYE } from './model.js';
import { clockLabel } from './solar.js';
import { FONT, INK } from './paper.js';

const PLAN_FOV = 40;
const PAPER_Y = HH + 0.006;

export class World {
  constructor(app, canvas, ui) {
    this.app = app;
    this.canvas = canvas;
    this.ui = ui;
    this.uctx = ui.getContext('2d');
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
    this.renderer = r;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    r.setPixelRatio(this.dpr);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.1;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd9c7a4);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.03, 900);
    this.camera.rotation.order = 'YXZ';
    this.mats = makeMaterials(r);
    this._lights();
    this._sky();
    this._outside();
    this.raycaster = new THREE.Raycaster();
    this.player = { pos: V(0, 0), yaw: 0, pitch: 0, path: null, speed: 0, bob: 0, travel: 0, stepAcc: 0, side: 1 };
    this.keys = {};
    this.mode = 'off';
    this.decals = new Map();
    this.particles = [];
    this.lit = 0;
    this.sunShown = false;
    this.ceilA = 1;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this._bind();
  }

  resize() {
    this.app.measure();
    const w = this.app.view.w, h = this.app.view.h;
    this.W = w; this.H = h;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.ui.width = Math.round(w * this.dpr); this.ui.height = Math.round(h * this.dpr);
    this.ui.style.width = w + 'px'; this.ui.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  interiorFov() {
    const a = this.W / this.H;
    // keep about 70 degrees across, within limits that do not bend a narrow screen
    const v = 2 * Math.atan(Math.tan((70 * Math.PI) / 360) / a) * 180 / Math.PI;
    return clamp(v, 52, 78);
  }

  _lights() {
    const s = new THREE.DirectionalLight(0xffe2b8, 3);
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.018;
    s.shadow.radius = 2.5;
    this.sun = s;
    this.scene.add(s); this.scene.add(s.target);
    this.hemi = new THREE.HemisphereLight(0xf2dfc4, 0xb48f68, 0.5);
    this.scene.add(this.hemi);
    this.bounce = [];
    for (let i = 0; i < 4; i++) { const p = new THREE.PointLight(0xffb873, 0, 7, 1.6); this.scene.add(p); this.bounce.push(p); }
    this.fill = new THREE.AmbientLight(0xffe6c4, 0.07);
    this.scene.add(this.fill);
  }

  _sky() {
    const geo = new THREE.SphereGeometry(600, 32, 16);
    this.skyU = { sunDir: { value: new THREE.Vector3(0, 1, 0) }, horizon: { value: new THREE.Color(0xf2c690) }, zenith: { value: new THREE.Color(0x7fa6cf) }, sunCol: { value: new THREE.Color(0xfff0d0) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 sunDir, horizon, zenith, sunCol; varying vec3 vD;
        void main(){ float h = clamp(vD.y, -0.2, 1.0); vec3 c = mix(horizon, zenith, pow(max(h,0.0), 0.55));
        c = mix(c, horizon * 0.85, smoothstep(0.0, -0.2, h));
        float d = max(dot(normalize(vD), normalize(sunDir)), 0.0);
        c += sunCol * (pow(d, 900.0) * 6.0 + pow(d, 24.0) * 0.35 + pow(d, 4.0) * 0.12);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }

  _outside() {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), this.mats.ground);
    g.rotation.x = -Math.PI / 2; g.position.y = -0.012; g.receiveShadow = true;
    this.ground = g;
    this.scene.add(g);
    this.neigh = new THREE.Group();
    this.scene.add(this.neigh);
  }

  _neighbours(M) {
    this.neigh.clear();
    const b = M.outer.reduce((a, p) => ({ x0: Math.min(a.x0, p.x), x1: Math.max(a.x1, p.x), z0: Math.min(a.z0, p.y), z1: Math.max(a.z1, p.y) }), { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 });
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const R = Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 + 9;
    let seed = 5;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const sunAz = M.sun(M.t0).az * Math.PI / 180;
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + rnd() * 0.2;
      // keep the western sky open for the late sun
      let dAz = Math.abs(((a - sunAz + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (dAz < 1.0) continue;
      const dir = { x: Math.sin(a), z: -Math.cos(a) };
      const rr = R + rnd() * 14;
      const w = 5 + rnd() * 7, d = 5 + rnd() * 6, h = 4 + rnd() * 5;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mats.plasterOut);
      m.position.set(cx + dir.x * rr, h / 2 - 0.01, cz + dir.z * rr);
      m.rotation.y = rnd() * 0.3;
      this.neigh.add(m);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.2), new THREE.MeshBasicMaterial({ color: 0x3a2e24 }));
      win.position.set(0, h * 0.15, d / 2 + 0.01); m.add(win);
    }
    // date palms toward the evening sun, too far to shade the house
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x4f6a3a, roughness: 0.85, side: THREE.DoubleSide });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b5236, roughness: 1 });
    for (let i = 0; i < 9; i++) {
      const a = sunAz + (rnd() - 0.5) * 1.9;
      const rr = R + 16 + rnd() * 38;
      const hgt = 7 + rnd() * 6;
      const palm = new THREE.Group();
      const lean = (rnd() - 0.5) * 0.12;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.28, hgt, 9, 6), trunkMat);
      trunk.position.y = hgt / 2;
      palm.add(trunk);
      const crown = new THREE.Group(); crown.position.y = hgt; palm.add(crown);
      for (let f = 0; f < 15; f++) {
        const L = 2.6 + rnd() * 1.4;
        const geo = new THREE.PlaneGeometry(0.5, L, 1, 8);
        const pos = geo.attributes.position;
        for (let k = 0; k < pos.count; k++) {
          const y = pos.getY(k) + L / 2, t = y / L;
          pos.setXYZ(k, pos.getX(k) * (1 - t * 0.85) * (0.6 + Math.sin(t * Math.PI) * 0.7), y, -t * t * L * 0.55);
        }
        geo.computeVertexNormals();
        const fr = new THREE.Mesh(geo, frondMat);
        fr.rotation.order = 'YXZ';
        fr.rotation.y = (f / 15) * Math.PI * 2 + rnd() * 0.3;
        fr.rotation.x = -0.35 - rnd() * 0.9;
        crown.add(fr);
      }
      palm.rotation.z = lean;
      palm.position.set(cx + Math.sin(a) * rr, 0, cz - Math.cos(a) * rr);
      this.neigh.add(palm);
    }
  }

  // ---------------- house ----------------
  setModel(M) {
    this.M = M;
    this._neighbours(M);
    this.rebuild();
    // furniture and the reader live apart from the walls
    if (this.furn) this.scene.remove(this.furn);
    this.furn = new THREE.Group();
    this.scene.add(this.furn);
    this.chair = buildChair(this.mats);
    this.furn.add(this.chair);
    this.desk = buildDesk(M, this.mats);
    this.furn.add(this.desk);
    this.book = buildBook(this.mats);
    this.closedBook = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.034, 0.225), [this.mats.pages, this.mats.pages, this.mats.leather, this.mats.leather, this.mats.pages, this.mats.pages]);
    this.closedBook.castShadow = true;
    this.reader = new Reader(this.mats, this.chair, this.book, this.closedBook);
    this.reader.scene = this.furn;
    this.furn.add(this.reader.root);
    this.reader.holdBook();
    this._placeFurniture();
    this.deskSheet = null;
    this._deskSheet();
    this.sunShown = M.windows.length > 0;
  }

  _placeFurniture() {
    const M = this.M;
    const ch = M.chair;
    this.chair.position.set(ch.x, 0, ch.y); this.chair.rotation.y = ch.rot;
    const d = M.desk;
    this.desk.position.set(d.x, 0, d.y);
    this.desk.rotation.y = Math.atan2(d.n.x, d.n.y);
    if (M.readerHome) {
      this.reader.sitHome(M);
      this.furn.add(this.closedBook);
      const bp = add(add(V(d.x, d.y), mul(d.d, -0.32)), mul(d.n, -0.05));
      this.closedBook.position.set(bp.x, 0.783, bp.y);
      this.closedBook.rotation.set(0, Math.atan2(d.d.x, d.d.y) + 0.2, 0);
    } else {
      const f = V(Math.sin(ch.rot), Math.cos(ch.rot));
      this.reader.seatAt({ x: ch.x - f.x * 0.06, y: ch.y - f.y * 0.06, rot: ch.rot });
    }
  }

  rebuild() {
    const M = this.M;
    const keep = this.house ? { doorRot: this.house.door.pivot.rotation.y, roomRot: this.house.roomDoor ? this.house.roomDoor.pivot.rotation.y : null } : null;
    if (this.house) {
      this.scene.remove(this.house.group);
      this.house.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    this.house = buildHouse(M, this.mats);
    this.scene.add(this.house.group);
    const D = this.house.door;
    D.closedRot = D.pivot.rotation.y;
    D.openRot = D.closedRot - Math.PI / 2;
    D.pivot.rotation.y = keep ? keep.doorRot : D.openRot;
    if (this.doorState === 'closed') D.pivot.rotation.y = D.closedRot;
    if (this.house.roomDoor) {
      const R = this.house.roomDoor;
      R.closedRot = R.pivot.rotation.y; R.openRot = R.closedRot + Math.PI / 2 * 0.95;
      R.pivot.rotation.y = M.part && M.part.open ? R.openRot : R.closedRot;
    }
    this.house.ceiling.material.opacity = this.ceilA;
    this.colliders = this.house.colliders;
    this._decalsFor();
    this._fitShadow();
    this.updateSun(true);
    this.openingsAudio();
  }

  _fitShadow() {
    const M = this.M;
    const pts = M.outer;
    const c = pts.reduce((a, p) => ({ x: a.x + p.x / pts.length, y: a.y + p.y / pts.length }), { x: 0, y: 0 });
    this.center = new THREE.Vector3(c.x, 0, c.y);
    this.radius = Math.max(...pts.map((p) => Math.hypot(p.x - c.x, p.y - c.y))) + 1;
  }

  updateSun(force) {
    const M = this.M;
    if (!M) return;
    const s = M.sun();
    if (!force && this.lastT === M.time) return;
    this.lastT = M.time;
    const d = new THREE.Vector3(s.dir.x, s.dir.y, s.dir.z).normalize();
    this.sunDir = d;
    const L = this.sun;
    L.target.position.copy(this.center);
    L.position.copy(this.center).addScaledVector(d, 60);
    // fit the shadow camera to the house as the sun sees it
    const cam = L.shadow.camera;
    L.updateMatrixWorld(); L.target.updateMatrixWorld();
    cam.position.copy(L.position); cam.lookAt(L.target.position); cam.updateMatrixWorld();
    const inv = cam.matrixWorldInverse;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const v = new THREE.Vector3();
    for (const p of M.outer) for (const h of [0, HH + 0.4]) {
      v.set(p.x, h, p.y).applyMatrix4(inv);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
    }
    const pad = 0.6;
    cam.left = x0 - pad; cam.right = x1 + pad; cam.bottom = y0 - pad; cam.top = y1 + pad;
    cam.near = Math.max(0.1, -z1 - 2); cam.far = -z0 + 2;
    cam.updateProjectionMatrix();
    const alt = s.alt;
    const warm = clamp(alt / 35, 0, 1);
    const col = new THREE.Color().setRGB(1, 0.62 + 0.28 * warm, 0.36 + 0.42 * warm);
    L.color.copy(col);
    L.intensity = 5.6 * smooth(alt / 4) * (0.7 + 0.3 * warm);
    this.skyU.sunDir.value.copy(d);
    this.skyU.horizon.value.setRGB(0.95, 0.7 + 0.1 * warm, 0.48 + 0.2 * warm);
    this.skyU.zenith.value.setRGB(0.45 + 0.05 * (1 - warm), 0.6 + 0.04 * warm, 0.78 + 0.03 * warm);
    this.hemi.intensity = 0.32 + 0.18 * smooth(alt / 10);
    this._bounce();
    this.deskDirty = true;
  }

  // a warm glow where sunlight lands, as plaster and stone throw it back
  _bounce() {
    const M = this.M;
    const s = this.sunDir;
    const list = [];
    if (s.y > 0.01) {
      const ops = [];
      for (const e of M.edges) for (const o of (e.ops || [])) {
        const facing = -(s.x * e.nIn.x + s.z * e.nIn.y);
        if (facing <= 0.05) continue;
        if (o.kind === 'door' && this.doorState === 'closed') continue;
        const cu = (o.u0 + o.u1) / 2, cv = (o.v0 + o.v1) / 2;
        const p = add(add(e.a, mul(e.d, cu)), mul(e.nIn, T / 2 + 0.05));
        ops.push({ o, p: new THREE.Vector3(p.x, cv, p.y), area: (o.u1 - o.u0) * (o.v1 - o.v0) * (o.kind === 'lattice' || o.kind === 'vent' ? 0.45 : 1), facing });
      }
      ops.sort((a, b) => b.area - a.area);
      for (const op of ops.slice(0, 4)) {
        this.raycaster.set(op.p, s.clone().negate());
        this.raycaster.far = 40;
        const hit = this.raycaster.intersectObjects([this.house.walls, this.house.floor], false)[0];
        if (!hit) continue;
        const q = hit.point.clone().addScaledVector(s, 0.95);
        q.y = Math.min(Math.max(q.y, 0.5), HH - 0.4);
        list.push({ q, i: op.area * op.facing });
      }
    }
    this.bounce.forEach((b, i) => {
      const it = list[i];
      if (!it) { b.intensity = 0; return; }
      b.position.copy(it.q);
      b.intensity = Math.min(1.8, it.i * 2.4) * this.sun.intensity / 5.6;
      b.color.copy(this.sun.color).lerp(new THREE.Color(0xffd7a0), 0.4);
    });
  }

  openingsAudio() {
    const M = this.M, list = [];
    for (const e of M.edges) for (const o of (e.ops || [])) {
      if (o.kind === 'door' && this.doorState === 'closed') continue;
      const cu = (o.u0 + o.u1) / 2, cv = (o.v0 + o.v1) / 2;
      const p = add(add(e.a, mul(e.d, cu)), mul(e.nIn, 0));
      list.push({ pos: { x: p.x, y: cv, z: p.y }, n: { x: -e.nIn.x, z: -e.nIn.y }, area: (o.u1 - o.u0) * (o.v1 - o.v0) * (o.kind === 'vent' || o.kind === 'lattice' ? 0.5 : 1) });
    }
    this.app.audio.setOpenings(list);
  }

  // pencil on plaster: one canvas per wall, drawn on demand
  _decalsFor() {
    const M = this.M;
    for (const [, d] of this.decals) { this.scene.remove(d.mesh); d.mesh.geometry.dispose(); }
    const old = this.decals;
    this.decals = new Map();
    for (const e of M.edges) {
      const key = keyOf(e);
      const prev = old.get(key);
      if (prev || (M.mark && M.edgeAt(M.mark.c, 0.1, 0.1) && M.edgeAt(M.mark.c, 0.1, 0.1).e === e)) this._decal(e, prev);
    }
  }
  _decal(e, prev) {
    const key = keyOf(e);
    if (this.decals.has(key)) return this.decals.get(key);
    const u0 = e.uIn0, u1 = e.uIn1, L = u1 - u0;
    const res = 160; // px per metre
    const cvs = prev ? prev.cvs : document.createElement('canvas');
    if (!prev) { cvs.width = Math.min(2048, Math.round(L * res)); cvs.height = Math.round(HH * res * cvs.width / (L * res)); }
    const tex = prev ? prev.tex : new THREE.CanvasTexture(cvs);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = prev ? prev.mesh.material : new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const geo = new THREE.PlaneGeometry(L, HH);
    const mesh = new THREE.Mesh(geo, mat);
    const mid = add(add(e.a, mul(e.d, (u0 + u1) / 2)), mul(e.nIn, T / 2 + 0.002));
    mesh.position.set(mid.x, HH / 2, mid.y);
    mesh.rotation.y = Math.atan2(e.nIn.x, e.nIn.y);
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    const d = { e, cvs, ctx: cvs.getContext('2d'), tex, mesh, u0, u1, L, sx: cvs.width / L, sy: cvs.height / HH };
    // the plane's +x runs along -d when it faces nIn; work out the mapping once
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(mesh.quaternion);
    d.flip = right.x * e.d.x + right.z * e.d.y < 0;
    this.decals.set(key, d);
    if (!prev && this.M.mark && this.M.edgeAt(this.M.mark.c, 0.1, 0.1) && this.M.edgeAt(this.M.mark.c, 0.1, 0.1).e === e) this._drawMark(d);
    return d;
  }
  dpx(d, u, v) { const x = (u - d.u0) * d.sx; return { x: d.flip ? d.cvs.width - x : x, y: (HH - v) * d.sy }; }
  _drawMark(d) {
    const M = this.M, mk = M.mark;
    const h = M.edgeAt(mk.c, 0.1, 0.1);
    const u = h.u;
    const c = d.ctx;
    c.save();
    c.strokeStyle = 'rgba(58,54,48,0.55)';
    c.lineWidth = 2.2; c.lineCap = 'round';
    c.setLineDash([9, 7]);
    const a = this.dpx(d, u - mk.w / 2, mk.v1), b = this.dpx(d, u + mk.w / 2, mk.v0);
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
    c.beginPath(); c.rect(x0, a.y, x1 - x0, b.y - a.y); c.stroke();
    c.setLineDash([]);
    // corner ticks and a dimension, the way a builder marks a wall
    c.lineWidth = 1.6;
    for (const [px, py] of [[x0, a.y], [x1, a.y], [x0, b.y], [x1, b.y]]) { c.beginPath(); c.moveTo(px - 8, py); c.lineTo(px + 8, py); c.moveTo(px, py - 8); c.lineTo(px, py + 8); c.stroke(); }
    c.beginPath(); c.moveTo(x0, a.y - 18); c.lineTo(x1, a.y - 18); c.stroke();
    for (const px of [x0, x1]) { c.beginPath(); c.moveTo(px - 5, a.y - 13); c.lineTo(px + 5, a.y - 23); c.stroke(); }
    c.fillStyle = 'rgba(58,54,48,0.6)';
    c.font = `26px ${FONT}`; c.textAlign = 'center'; c.direction = 'rtl';
    c.fillText(String(Math.round(mk.w * 100)).replace(/[0-9]/g, (q) => '٠١٢٣٤٥٦٧٨٩'[+q]), (x0 + x1) / 2, a.y - 28);
    c.restore();
    d.tex.needsUpdate = true;
  }

  // ---------------- the desk sheet ----------------
  _deskSheet() {
    const M = this.M, S = this.app.sheet;
    const land = S.SW >= S.SH;
    const w = land ? 0.42 : 0.42 * S.SW / S.SH, h = land ? 0.42 * S.SH / S.SW : 0.42;
    this.sheetSize = { w, h };
    this.deskCanvas = document.createElement('canvas');
    const k = 1100 / Math.max(S.SW, S.SH);
    this.deskK = k;
    S.renderTo(this.deskCanvas, k, { fullNote: true, figure: true, interior: true });
    const tex = new THREE.CanvasTexture(this.deskCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.deskTex = tex;
    const geo = new THREE.PlaneGeometry(w, h);
    const lit = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 }));
    lit.rotation.x = -Math.PI / 2;
    lit.receiveShadow = true;
    const flat = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, toneMapped: false, depthWrite: false }));
    flat.rotation.x = -Math.PI / 2;
    flat.position.y = 0.0004;
    flat.renderOrder = 3;
    const g = new THREE.Group();
    g.add(lit, flat);
    g.position.set(M.sheetSpot.x, 0.767, M.sheetSpot.y);
    this.furn.add(g);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0x1a1f34, toneMapped: false }));
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.0009;
    dot.renderOrder = 4;
    g.add(dot);
    this.deskSheet = { g, lit, flat, dot, w, h };
    lit.userData.kind = 'sheet';
  }
  refreshDesk(force) {
    if (!this.deskSheet) return;
    const now = clock.now();
    if (!force && (!this.deskDirty || now - (this.deskAt || 0) < 900)) return;
    this.deskAt = now; this.deskDirty = false;
    this.app.sheet.renderTo(this.deskCanvas, this.deskK, { fullNote: true, figure: true, interior: true });
    this.deskTex.needsUpdate = true;
  }
  placeDot() {
    if (!this.deskSheet) return;
    const M = this.M, S = this.app.sheet;
    const sc = this.deskSheet.w / (S.SW * M.m);
    const p = this.player.pos;
    this.deskSheet.dot.position.set(p.x * sc, 0.0009, p.y * sc);
    const r = Math.max(4.2, 0.36 / M.m) * this.deskSheet.w / S.SW;
    this.deskSheet.dot.scale.setScalar(r);
  }

  // ---------------- the paper above the house ----------------
  makePaper(planCanvas) {
    const M = this.M, S = this.app.sheet;
    if (this.paper) { this.scene.remove(this.paper.g); this.paper.g.traverse((o) => o.geometry && o.geometry.dispose()); this.paper.tex.dispose(); }
    const tex = new THREE.CanvasTexture(planCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.generateMipmaps = true;
    const W = S.SW * M.m, H = S.SH * M.m;
    const uvOf = (x, z) => [(x / M.m + S.SW / 2) / S.SW, 1 - (z / M.m + S.SH / 2) / S.SH];
    const mk = (shape) => {
      const geo = new THREE.ShapeGeometry(shape, 1);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) { const [u, v] = uvOf(pos.getX(i), pos.getZ(i)); uv.setXY(i, u, v); }
      return geo;
    };
    const outerShape = new THREE.Shape();
    outerShape.moveTo(-W / 2, H / 2); outerShape.lineTo(W / 2, H / 2); outerShape.lineTo(W / 2, -H / 2); outerShape.lineTo(-W / 2, -H / 2); outerShape.closePath();
    const hole = new THREE.Path();
    M.outer.forEach((p, i) => (i ? hole.lineTo(p.x, -p.y) : hole.moveTo(p.x, -p.y)));
    hole.closePath();
    outerShape.holes.push(hole);
    const innerShape = new THREE.Shape();
    M.outer.forEach((p, i) => (i ? innerShape.lineTo(p.x, -p.y) : innerShape.moveTo(p.x, -p.y)));
    innerShape.closePath();
    const matO = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false });
    const matI = matO.clone();
    const outer = new THREE.Mesh(mk(outerShape), matO);
    const inner = new THREE.Mesh(mk(innerShape), matI);
    outer.renderOrder = 5; inner.renderOrder = 5;
    // a table around the sheet, for wide windows
    const ring = new THREE.Shape();
    ring.moveTo(-W * 4, H * 4); ring.lineTo(W * 4, H * 4); ring.lineTo(W * 4, -H * 4); ring.lineTo(-W * 4, -H * 4); ring.closePath();
    const sheetHole = new THREE.Path();
    sheetHole.moveTo(-W / 2, H / 2); sheetHole.lineTo(-W / 2, -H / 2); sheetHole.lineTo(W / 2, -H / 2); sheetHole.lineTo(W / 2, H / 2); sheetHole.closePath();
    ring.holes.push(sheetHole);
    const tg = new THREE.ShapeGeometry(ring); tg.rotateX(-Math.PI / 2);
    const table = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0x3b3128, transparent: true, toneMapped: false, depthWrite: false }));
    table.position.y = -0.001; table.renderOrder = 4;
    const g = new THREE.Group();
    g.add(table, outer, inner);
    g.position.y = PAPER_Y;
    this.scene.add(g);
    this.paper = { g, outer, inner, table, tex };
  }
  paperAlpha(inner, outer) {
    if (!this.paper) return;
    this.paper.inner.material.opacity = inner;
    this.paper.outer.material.opacity = outer;
    this.paper.table.material.opacity = outer;
    this.paper.g.visible = inner > 0.001 || outer > 0.001;
  }

  planPose() {
    const S = this.app.sheet, M = this.M;
    const wpp = M.m / S.fs;
    const vh = this.H;
    const D = (vh * wpp) / (2 * Math.tan((PLAN_FOV * Math.PI) / 360));
    const cx = ((this.W / 2 - S.ox) / S.fs - S.SW / 2) * M.m, cz = ((this.H / 2 - S.oy) / S.fs - S.SH / 2) * M.m;
    return { p: new THREE.Vector3(cx, PAPER_Y + D, cz), yaw: 0, pitch: -Math.PI / 2, fov: PLAN_FOV };
  }
  setCam(p, yaw, pitch, fov) {
    const c = this.camera;
    c.position.copy(p);
    c.rotation.set(pitch, yaw, 0);
    if (Math.abs(c.fov - fov) > 1e-4) { c.fov = fov; c.updateProjectionMatrix(); }
  }

  ceiling(a) {
    this.ceilA = a;
    const m = this.house.ceiling.material;
    m.opacity = a;
    m.transparent = a < 0.999;
    m.depthWrite = a > 0.5;
    this.house.ceiling.visible = a > 0.002;
    for (const [, d] of this.decals) d.mesh.visible = true;
  }

  // ---------------- descent ----------------
  descend(planCanvas, done) {
    const M = this.M;
    this.makePaper(planCanvas);
    this.doorState = 'open';
    const D = this.house.door; D.pivot.rotation.y = D.openRot;
    this.openingsAudio();
    this.updateSun(true);
    const start = this.planPose();
    const { p: entry, e } = M.entryPose();
    const look = M.readerHome ? V(M.chair.x, M.chair.y) : V(M.chair.x, M.chair.y);
    let dir = norm(sub(look, entry));
    if (!isFinite(dir.x)) dir = e.nIn;
    const yaw1 = Math.atan2(-dir.x, -dir.y);
    const pitch1 = -0.07;
    const fov1 = this.interiorFov();
    const above = new THREE.Vector3(entry.x, PAPER_Y + Math.max(5, this.radius * 0.7), entry.y);
    const land = new THREE.Vector3(entry.x, EYE, entry.y);
    this.player.pos = V(entry.x, entry.y); this.player.yaw = yaw1; this.player.pitch = pitch1; this.player.path = null;
    this.mode = 'descend';
    this.ceiling(0);
    this.paperAlpha(1, 1);
    this.setCam(start.p, 0, -Math.PI / 2, PLAN_FOV);
    this.renderer.render(this.scene, this.camera);
    const t0 = clock.now(), dur = 4700;
    let yawEnd = yaw1; while (yawEnd > Math.PI) yawEnd -= 2 * Math.PI; while (yawEnd < -Math.PI) yawEnd += 2 * Math.PI;
    this.app.audio.whoosh(dur / 1000 * 0.95, false);
    this.anim = (now) => {
      const t = clamp((now - t0) / dur, 0, 1);
      const a = ease(clamp(t / 0.5, 0, 1));
      const b = clamp((t - 0.42) / 0.58, 0, 1);
      const bp = smooth(b), bq = 1 - Math.pow(1 - b, 2.2);
      const p = new THREE.Vector3().lerpVectors(start.p, above, a);
      if (b > 0) p.lerpVectors(above, land, bq);
      // yaw turns while still looking down, then the head comes up
      const yaw = yawEnd * ease(clamp(t / 0.62, 0, 1));
      const pitch = -Math.PI / 2 + (pitch1 + Math.PI / 2) * smooth(clamp((t - 0.55) / 0.45, 0, 1));
      const fov = PLAN_FOV + (fov1 - PLAN_FOV) * smooth(clamp((t - 0.45) / 0.5, 0, 1));
      this.setCam(p, yaw, pitch, fov);
      const inner = 1 - smooth(clamp((t - 0.16) / 0.26, 0, 1));
      const hy = p.y - PAPER_Y;
      const outer = clamp(hy / 1.2, 0, 1) * (1 - smooth(clamp((t - 0.5) / 0.14, 0, 1)));
      this.paperAlpha(inner, outer);
      this.ceiling(clamp((HH - 0.05 - p.y) / 0.9, 0, 1) * (b > 0 ? 1 : 0));
      if (t >= 1) {
        this.anim = null;
        this.paperAlpha(0, 0);
        this.ceiling(1);
        this.mode = 'inside';
        this.app.audio.setScene('inside');
        this.closeDoorSoon();
        done && done();
      }
    };
  }

  closeDoorSoon() {
    const D = this.house.door;
    clock.after(1500, () => {
      if (this.mode !== 'inside') return;
      const from = D.pivot.rotation.y, t0 = clock.now();
      const ep = this.house.door.leaf.getWorldPosition(new THREE.Vector3());
      this.app.audio.creak({ pos: { x: ep.x, y: 1.2, z: ep.z }, vol: 0.35 }, 1.6);
      this.doorAnim = (now) => {
        const u = ease(clamp((now - t0) / 2300, 0, 1));
        D.pivot.rotation.y = from + (D.closedRot - from) * u;
        if (u >= 1) {
          this.doorAnim = null;
          this.doorState = 'closed';
          this.app.audio.latch({ pos: { x: ep.x, y: 1.1, z: ep.z } });
          this.openingsAudio();
          this._bounce();
        }
      };
    });
  }

  // ---------------- lift ----------------
  lift(done) {
    const S = this.app.sheet;
    const ds = this.deskSheet;
    this.refreshDesk(true);
    const sp = new THREE.Vector3(); ds.g.getWorldPosition(sp);
    const fovP = PLAN_FOV;
    // frame the little sheet exactly as the big one sits on the screen
    const sheetWorldPerPx = ds.w / S.SW;
    const wpp = sheetWorldPerPx / S.fs;
    const hgt = (this.H * wpp) / (2 * Math.tan((fovP * Math.PI) / 360));
    const cx = (this.W / 2 - S.ox) / S.fs - S.SW / 2, cz = (this.H / 2 - S.oy) / S.fs - S.SH / 2;
    const end = new THREE.Vector3(sp.x + cx * sheetWorldPerPx, sp.y + hgt, sp.z + cz * sheetWorldPerPx);
    const start = this.camera.position.clone();
    const yaw0 = this.player.yaw, pitch0 = this.player.pitch, fov0 = this.camera.fov;
    let dy = -yaw0; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    const mid = new THREE.Vector3().lerpVectors(start, end, 0.5); mid.y = Math.max(start.y, end.y) + 0.25;
    const t0 = clock.now(), dur = 3000;
    this.mode = 'lift';
    this.app.audio.rustle(0.2);
    this.anim = (now) => {
      const t = clamp((now - t0) / dur, 0, 1);
      const u = ease(t);
      const a = new THREE.Vector3().lerpVectors(start, mid, u), b = new THREE.Vector3().lerpVectors(mid, end, u);
      const p = a.lerp(b, u);
      const yaw = yaw0 + dy * ease(clamp(t / 0.8, 0, 1));
      const pitch = pitch0 + (-Math.PI / 2 - pitch0) * ease(clamp(t / 0.75, 0, 1));
      const fov = fov0 + (fovP - fov0) * ease(t);
      this.setCam(p, yaw, pitch, fov);
      ds.flat.material.opacity = smooth(clamp((t - 0.62) / 0.33, 0, 1));
      if (t >= 1) { this.anim = null; this.mode = 'off'; done && done(); }
    };
  }

  // ---------------- input ----------------
  _bind() {
    const el = this.canvas;
    el.addEventListener('pointerdown', (e) => this.onDown(e));
    el.addEventListener('pointermove', (e) => this.onMove(e));
    el.addEventListener('pointerup', (e) => this.onUp(e));
    el.addEventListener('pointercancel', (e) => this.onUp(e, true));
    window.addEventListener('keydown', (e) => { this.keys[e.key.toLowerCase()] = true; });
    window.addEventListener('keyup', (e) => { this.keys[e.key.toLowerCase()] = false; });
    window.addEventListener('blur', () => { this.keys = {}; });
  }
  ray(x, y) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    this.raycaster.far = 60;
    return this.raycaster.ray;
  }
  pick(x, y, objs) {
    this.ray(x, y);
    return this.raycaster.intersectObjects(objs, true)[0] || null;
  }
  // intersection of the pointer ray with the inner face plane of a wall
  wallUV(e, x, y) {
    const ray = this.ray(x, y);
    const n = new THREE.Vector3(e.nIn.x, 0, e.nIn.y);
    const p0 = new THREE.Vector3(e.a.x + e.nIn.x * T / 2, 0, e.a.y + e.nIn.y * T / 2);
    const den = ray.direction.dot(n);
    if (Math.abs(den) < 1e-5) return null;
    const t = p0.clone().sub(ray.origin).dot(n) / den;
    if (t < 0) return null;
    const P = ray.origin.clone().addScaledVector(ray.direction, t);
    return { u: (P.x - e.a.x) * e.d.x + (P.z - e.a.y) * e.d.y, v: P.y, t };
  }
  wallAt(point) {
    const M = this.M;
    let best = null;
    for (const e of M.edges) {
      const a = add(e.a, mul(e.nIn, T / 2)), b = add(e.b, mul(e.nIn, T / 2));
      const c = closestOnSeg(V(point.x, point.z), a, b);
      if (c.d < 0.03 && (!best || c.d < best.d)) best = { e, d: c.d, u: c.t * e.L };
    }
    return best;
  }

  onDown(e) {
    this.app.audio.unlock();
    if (this.mode !== 'inside' || this.app.busy) return;
    if (this.pid != null) return;
    this.pid = e.pointerId;
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) {}
    const x = e.clientX, y = e.clientY;
    this.g = { x0: x, y0: y, x, y, t0: clock.now(), mode: 'look', moved: 0 };
    if (this.sunShown && this.sunHit(x, y)) { this.g.mode = 'sun'; this.sunDrag(x); return; }
    const M = this.M;
    const eye = new THREE.Vector3(this.player.pos.x, EYE, this.player.pos.y);
    // a window: slide it
    for (const w of M.windows) {
      const h = M.edgeAt(w.c, 0.1, 0.05);
      if (!h) continue;
      const q = this.wallUV(h.e, x, y);
      if (!q || q.t > 4.2) continue;
      if (q.u > h.u - w.w / 2 - 0.1 && q.u < h.u + w.w / 2 + 0.1 && q.v > w.v0 - 0.1 && q.v < w.v1 + 0.1) {
        this.g.mode = 'slide'; this.g.win = w; this.g.e = h.e; this.g.v = q.v; this.g.v0 = w.v0;
        this.slideSnd = this.app.audio.sliding({ x: w.c.x, y: (w.v0 + w.v1) / 2, z: w.c.y });
        return;
      }
    }
    const hit = this.pick(x, y, [this.house.walls, this.house.floor, this.desk, this.chair, this.reader.root, this.deskSheet.lit, this.house.door.leaf].concat(this.house.roomDoor ? [this.house.roomDoor.leaf] : []).concat(this.house.rug ? [this.house.rug] : []));
    this.g.hit = hit;
    if (hit && hit.object === this.deskSheet.lit && hit.distance < 2.7) { this.g.mode = 'sheet'; return; }
    if (hit && hit.object === this.house.walls && hit.distance < 3.6) {
      const w = this.wallAt(hit.point);
      if (w && hit.face && Math.abs(hit.face.normal.x * w.e.nIn.x + hit.face.normal.z * w.e.nIn.y) > 0.9) {
        this.g.wall = w;
        const mk = M.mark;
        const onMark = mk && M.edgeAt(mk.c, 0.1, 0.1) && M.edgeAt(mk.c, 0.1, 0.1).e === w.e && Math.abs(w.u - M.edgeAt(mk.c, 0.1, 0.1).u) < mk.w / 2 + 0.3 && hit.point.y > mk.v0 - 0.3 && hit.point.y < mk.v1 + 0.3;
        if (onMark) this.beginCut(w.e, x, y);
        else this.g.holdTimer = setTimeout(() => { if (this.g && this.g.mode === 'look' && this.g.moved < 7) this.beginCut(w.e, x, y); }, 330);
      }
    }
  }
  onMove(e) {
    if (e.pointerId !== this.pid || !this.g) return;
    const G = this.g;
    const x = e.clientX, y = e.clientY;
    const dx = x - G.x, dy = y - G.y;
    G.x = x; G.y = y;
    G.moved = Math.max(G.moved, Math.hypot(x - G.x0, y - G.y0));
    if (G.mode === 'look') {
      if (G.moved < 4) return;
      const s = 0.0062 * (70 / this.camera.fov) ** 0.3;
      this.player.yaw += dx * s;
      this.player.pitch = clamp(this.player.pitch + dy * s, -1.15, 1.05);
    } else if (G.mode === 'cut') this.cutMove(x, y);
    else if (G.mode === 'slide') {
      const q = this.wallUV(G.e, x, y);
      if (!q) return;
      const w = G.win, h = w.v1 - w.v0;
      let v0 = clamp(G.v0 + (q.v - G.v), 0.18, HH - 0.28 - h);
      const dv = v0 - w.v0;
      if (Math.abs(dv) > 1e-4) {
        w.v0 = v0; w.v1 = v0 + h;
        this.slideSnd && this.slideSnd.set(Math.min(1, Math.abs(dv) * 30));
        this.slidePending = true;
      }
    } else if (G.mode === 'sun') this.sunDrag(x);
  }
  onUp(e, cancel) {
    if (e.pointerId !== this.pid) return;
    this.pid = null;
    const G = this.g; this.g = null;
    if (!G) return;
    if (G.holdTimer) clearTimeout(G.holdTimer);
    const tap = G.moved < 9 && clock.now() - G.t0 < 600 && !cancel;
    if (G.mode === 'cut') { this.endCut(G); return; }
    if (G.mode === 'slide') { if (this.slideSnd) this.slideSnd.stop(); this.slideSnd = null; this.deskDirty = true; this.rebuild(); return; }
    if (G.mode === 'sun') { this.deskDirty = true; return; }
    if (G.mode === 'sheet') { if (tap) this.app.lift(); return; }
    if (tap) this.tapWalk(G);
  }

  tapWalk(G) {
    const hit = G.hit;
    if (!hit) return;
    const M = this.M;
    let target = V(hit.point.x, hit.point.z);
    const nrm = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    if (Math.abs(nrm.y) < 0.6) target = add(target, mul(norm(V(nrm.x, nrm.z)), 0.55));
    if (hit.object === this.deskSheet.lit || isChild(hit.object, this.desk)) {
      const d = M.desk;
      target = add(add(V(M.sheetSpot.x, M.sheetSpot.y), mul(d.n, d.D / 2 + 0.45)), mul(d.d, 0.1));
    }
    if (isChild(hit.object, this.reader.root)) target = add(this.reader.pos, mul(norm(sub(this.player.pos, this.reader.pos)), 0.85));
    const obs = this.obstacles();
    target = pushOut(target, obs, 0.24);
    if (!pointInPoly(target, offsetPoly(M.poly, T / 2 + 0.2, 2.5))) return;
    const path = findPath(this.player.pos, target, M.navNodes(0.24), obs, 0.22);
    if (path) this.player.path = path;
  }

  obstacles() {
    const M = this.M;
    const segs = M.wallSegs(false, false);
    const ch = this.chair.parent === this.furn ? V(this.chair.position.x, this.chair.position.z) : null;
    const out = segs.slice();
    if (M.desk) {
      const c = V(M.desk.x, M.desk.y), d = M.desk.d, n = M.desk.n, W = M.desk.W, D = M.desk.D;
      const q = [add(add(c, mul(d, -W / 2)), mul(n, -D / 2)), add(add(c, mul(d, W / 2)), mul(n, -D / 2)), add(add(c, mul(d, W / 2)), mul(n, D / 2)), add(add(c, mul(d, -W / 2)), mul(n, D / 2))];
      for (let i = 0; i < 4; i++) out.push({ a: q[i], b: q[(i + 1) % 4], r: 0.02 });
    }
    if (ch) out.push({ a: ch, b: ch, r: 0.3 });
    out.push({ a: this.reader.pos, b: this.reader.pos, r: 0.27 });
    return out;
  }

  // ---------------- cutting a window ----------------
  beginCut(e, x, y) {
    const G = this.g;
    if (!G) return;
    G.mode = 'cut';
    G.e = e;
    G.stroke = [];
    G.dec = this._decal(e);
    this.cutMove(x, y);
  }
  cutMove(x, y) {
    const G = this.g;
    const q = this.wallUV(G.e, x, y);
    if (!q) return;
    q.v = clamp(q.v, 0.02, HH - 0.02);
    const d = G.dec;
    const p = this.dpx(d, q.u, q.v);
    const c = d.ctx;
    const last = G.stroke[G.stroke.length - 1];
    G.stroke.push(q);
    if (last) {
      const lp = this.dpx(d, last.u, last.v);
      c.strokeStyle = 'rgba(52,48,42,0.72)'; c.lineWidth = 3.2; c.lineCap = 'round';
      c.beginPath(); c.moveTo(lp.x, lp.y); c.lineTo(p.x, p.y); c.stroke();
      this.app.audio.pen(Math.hypot(p.x - lp.x, p.y - lp.y) * 0.06);
    } else {
      c.fillStyle = 'rgba(52,48,42,0.72)'; c.beginPath(); c.arc(p.x, p.y, 2.4, 0, 7); c.fill();
    }
    d.tex.needsUpdate = true;
  }
  endCut(G) {
    this.app.audio.pen(0);
    if (!G || !G.stroke || G.stroke.length < 2) return;
    const M = this.M, e = G.e;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of G.stroke) { u0 = Math.min(u0, q.u); u1 = Math.max(u1, q.u); v0 = Math.min(v0, q.v); v1 = Math.max(v1, q.v); }
    if (u1 - u0 < 0.22 || v1 - v0 < 0.22) return; // just a pencil mark
    // what the wall allows
    const lo = e.u0 + 0.28, hi = e.u1 - 0.28;
    u0 = Math.max(u0, lo); u1 = Math.min(u1, hi);
    if (u1 - u0 > 1.7) { const c = (u0 + u1) / 2; u0 = c - 0.85; u1 = c + 0.85; }
    v0 = clamp(v0, 0.18, HH - 0.6); v1 = clamp(v1, v0 + 0.3, HH - 0.26);
    if (v1 - v0 > 1.9) v0 = v1 - 1.9;
    if (u1 - u0 < 0.3) return;
    // keep clear of the other openings on this wall
    for (const o of M.openingsOn(e)) {
      if (o.kind === 'window') continue;
      if (u1 <= o.u0 - 0.12 || u0 >= o.u1 + 0.12 || v1 <= o.v0 - 0.1 || v0 >= o.v1 + 0.1) continue;
      const cu = (u0 + u1) / 2;
      if (cu < (o.u0 + o.u1) / 2) u1 = Math.min(u1, o.u0 - 0.15); else u0 = Math.max(u0, o.u1 + 0.15);
    }
    if (u1 - u0 < 0.3) return;
    let win = { c: add(e.a, mul(e.d, (u0 + u1) / 2)), w: u1 - u0, v0, v1 };
    // two windows that touch become one
    for (const w of M.windows.slice()) {
      const h = M.edgeAt(w.c, 0.1, 0.05);
      if (!h || h.e !== e) continue;
      const a0 = h.u - w.w / 2, a1 = h.u + w.w / 2;
      if (u1 < a0 - 0.1 || u0 > a1 + 0.1 || v1 < w.v0 - 0.1 || v0 > w.v1 + 0.1) continue;
      const nu0 = Math.min(u0, a0), nu1 = Math.max(u1, a1);
      win = { c: add(e.a, mul(e.d, (nu0 + nu1) / 2)), w: Math.min(1.9, nu1 - nu0), v0: Math.min(v0, w.v0), v1: Math.max(v1, w.v1) };
      M.windows.splice(M.windows.indexOf(w), 1);
    }
    if (M.windows.length >= 4) return;
    M.windows.push(win);
    // the plaster inside the cut falls away
    const d = G.dec;
    const hU = (win.c.x - e.a.x) * e.d.x + (win.c.y - e.a.y) * e.d.y;
    const pa = this.dpx(d, hU - win.w / 2, win.v1), pb = this.dpx(d, hU + win.w / 2, win.v0);
    d.ctx.clearRect(Math.min(pa.x, pb.x) + 2, pa.y + 2, Math.abs(pb.x - pa.x) - 4, pb.y - pa.y - 4);
    d.tex.needsUpdate = true;
    this.crumble(e, hU, win);
    this.rebuild();
    M.version++;
    this.deskDirty = true;
    if (!this.sunShown) { this.sunShown = true; this.sunT0 = clock.now(); }
  }

  crumble(e, u, win) {
    const pos = add(add(e.a, mul(e.d, u)), mul(e.nIn, T / 2));
    this.app.audio.crumble({ x: pos.x, y: (win.v0 + win.v1) / 2, z: pos.y });
    const geo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 46; i++) {
      const side = Math.floor(Math.random() * 4);
      let du = 0, v = 0;
      if (side < 2) { du = (Math.random() - 0.5) * win.w; v = side ? win.v1 : win.v0; }
      else { du = (side === 2 ? -1 : 1) * win.w / 2; v = win.v0 + Math.random() * (win.v1 - win.v0); }
      if (Math.random() < 0.45) { du = (Math.random() - 0.5) * win.w; v = win.v0 + Math.random() * (win.v1 - win.v0); }
      const p = add(add(e.a, mul(e.d, u + du)), mul(e.nIn, T / 2 + 0.02));
      const s = 0.008 + Math.random() * 0.03;
      const m = new THREE.Mesh(geo, this.mats.plaster);
      m.scale.set(s, s * (0.5 + Math.random()), s);
      m.position.set(p.x, v, p.y);
      m.castShadow = s > 0.02;
      this.scene.add(m);
      const out = 0.2 + Math.random() * 0.9;
      this.particles.push({ m, v: new THREE.Vector3(e.nIn.x * out + (Math.random() - 0.5) * 0.4, Math.random() * 0.6, e.nIn.y * out + (Math.random() - 0.5) * 0.4), r: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6), life: 4 + Math.random() * 3, dust: false });
    }
    // a little cloud
    const dustTex = this.dustTex || (this.dustTex = makeDustTex());
    for (let i = 0; i < 10; i++) {
      const p = add(add(e.a, mul(e.d, u + (Math.random() - 0.5) * win.w)), mul(e.nIn, T / 2 + 0.1));
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: 0xe8dcc6, transparent: true, opacity: 0.35, depthWrite: false }));
      sp.position.set(p.x, win.v0 + Math.random() * (win.v1 - win.v0), p.y);
      sp.scale.setScalar(0.2);
      this.scene.add(sp);
      this.particles.push({ m: sp, v: new THREE.Vector3(e.nIn.x * 0.3, -0.05, e.nIn.y * 0.3), life: 2.4, life0: 2.4, dust: true });
    }
  }

  // ---------------- the sun, drawn as a pencil arc ----------------
  sunGeom() {
    const M = this.M, W = this.W;
    const ins = this.app.sheet.insets;
    const xL = Math.max(26, ins.l + 22), xR = W - Math.max(26, ins.r + 22);
    const yTop = Math.max(ins.t, 6) + 30, hh = clamp(this.H * 0.08, 52, 84);
    let altMax = 1;
    for (let t = M.tMin; t <= M.tMax; t += 10) altMax = Math.max(altMax, M.sun(t).alt);
    const X = (t) => xR - ((t - M.tMin) / (M.tMax - M.tMin)) * (xR - xL);
    const Y = (t) => yTop + (1 - Math.max(0, M.sun(t).alt) / altMax) * hh;
    return { xL, xR, yTop, hh, X, Y };
  }
  sunHit(x, y) {
    const g = this.sunGeom(), M = this.M;
    const sx = g.X(M.time), sy = g.Y(M.time);
    if (Math.hypot(x - sx, y - sy) < 30) return true;
    return y > g.yTop - 18 && y < g.yTop + g.hh + 14 && x > g.xL - 10 && x < g.xR + 10;
  }
  sunDrag(x) {
    const g = this.sunGeom(), M = this.M;
    const t = M.tMin + ((g.xR - x) / (g.xR - g.xL)) * (M.tMax - M.tMin);
    M.time = clamp(t, M.tMin, M.tMax);
  }
  drawUI(now) {
    const c = this.uctx, k = this.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.ui.width, this.ui.height);
    if (this.mode !== 'inside' || !this.sunShown) return;
    const a = this.sunT0 ? smooth((now - this.sunT0) / 1400) : 1;
    const g = this.sunGeom(), M = this.M;
    c.save();
    c.scale(k, k);
    c.globalAlpha = a;
    // paper-coloured halo under the pencil so it reads on any wall
    c.lineCap = 'round'; c.lineJoin = 'round';
    const path = () => { c.beginPath(); for (let t = M.tMin, i = 0; t <= M.tMax + 0.1; t += 4, i++) { const x = g.X(t), y = g.Y(t); i ? c.lineTo(x, y) : c.moveTo(x, y); } };
    c.strokeStyle = 'rgba(244,234,212,0.55)'; c.lineWidth = 5; path(); c.stroke();
    c.strokeStyle = 'rgba(40,38,34,0.7)'; c.lineWidth = 1.2; path(); c.stroke();
    // the horizon
    c.setLineDash([3, 4]);
    c.strokeStyle = 'rgba(244,234,212,0.5)'; c.lineWidth = 3.5;
    c.beginPath(); c.moveTo(g.xL - 8, g.yTop + g.hh); c.lineTo(g.xR + 8, g.yTop + g.hh); c.stroke();
    c.strokeStyle = 'rgba(40,38,34,0.55)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(g.xL - 8, g.yTop + g.hh); c.lineTo(g.xR + 8, g.yTop + g.hh); c.stroke();
    c.setLineDash([]);
    // hours
    c.font = `13px ${FONT}`; c.textAlign = 'center';
    for (let hr = Math.ceil(M.tMin / 60); hr * 60 <= M.tMax; hr++) {
      const t = hr * 60, x = g.X(t), y = g.Y(t);
      c.strokeStyle = 'rgba(40,38,34,0.6)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x, y - 4); c.lineTo(x, y + 4); c.stroke();
      const lab = clockLabel(t).split(':')[0];
      c.fillStyle = 'rgba(244,234,212,0.8)'; c.fillText(lab, x + 0.6, y + 18.6);
      c.fillStyle = 'rgba(40,38,34,0.75)'; c.fillText(lab, x, y + 18);
    }
    // the sun itself
    const sx = g.X(M.time), sy = g.Y(M.time);
    const glow = c.createRadialGradient(sx, sy, 0, sx, sy, 26);
    glow.addColorStop(0, 'rgba(255,214,140,0.85)'); glow.addColorStop(1, 'rgba(255,214,140,0)');
    c.fillStyle = glow; c.beginPath(); c.arc(sx, sy, 26, 0, 7); c.fill();
    c.fillStyle = 'rgba(232,150,52,0.95)'; c.beginPath(); c.arc(sx, sy, 8.5, 0, 7); c.fill();
    c.strokeStyle = 'rgba(60,40,20,0.8)'; c.lineWidth = 1.1; c.stroke();
    c.strokeStyle = 'rgba(120,70,20,0.75)';
    for (let i = 0; i < 10; i++) { const an = (i / 10) * Math.PI * 2 + 0.2; c.beginPath(); c.moveTo(sx + Math.cos(an) * 12, sy + Math.sin(an) * 12); c.lineTo(sx + Math.cos(an) * 16.5, sy + Math.sin(an) * 16.5); c.stroke(); }
    c.font = `15px ${FONT}`; c.direction = 'ltr';
    const label = clockLabel(M.time);
    const lx = clamp(sx, g.xL + 20, g.xR - 20), ly = sy - 22;
    c.fillStyle = 'rgba(244,234,212,0.85)'; c.fillText(label, lx + 0.7, ly + 0.7);
    c.fillStyle = 'rgba(40,38,34,0.9)'; c.fillText(label, lx, ly);
    c.restore();
  }

  // ---------------- every frame ----------------
  update(dt, now) {
    if (this.anim) this.anim(now);
    if (this.doorAnim) this.doorAnim(now);
    if (this.roomAnim) this.roomAnim(now);
    if (this.slidePending) { this.slidePending = false; this.rebuild(); }
    if (this.M && this.mode !== 'off') {
      this.updateSun(false);
      if (this.mode === 'inside') this._walk(dt);
      this.reader.update(dt, this.ctxFor());
      this.M.readerPos = V(this.reader.pos.x, this.reader.pos.y);
      if (this.mode === 'inside') this._checkLight(dt);
      this._particles(dt);
      if (this.mode === 'inside') this.placeDot();
      this.refreshDesk(false);
    }
    const cam = this.camera;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    this.app.audio.setListener(cam.position, f, u);
    if (this.mode !== 'off') {
      this._adapt();
      this.neigh.visible = cam.position.y < PAPER_Y - 0.05;
      const near = clamp((cam.position.y - PAPER_Y) / 7, 0, 1);
      this.mats.poche.color.lerpColors(this.pocheNear || (this.pocheNear = new THREE.Color(0xa8977e)), this.pocheFar || (this.pocheFar = new THREE.Color(0x1c2134)), near);
      this.renderer.render(this.scene, cam);
      this.drawUI(now);
    }
  }

  ctxFor() {
    return {
      audio: this.app.audio,
      player: this.player.pos,
      openRoomDoor: () => this.openRoomDoor(),
      readerHome: () => { this.M.readerHome = true; this.deskDirty = true; this.M.version++; this.app.onReaderHome(); },
    };
  }

  openRoomDoor() {
    const R = this.house.roomDoor;
    const M = this.M;
    if (!R || (M.part && M.part.open)) return;
    M.part.open = true;
    const from = R.pivot.rotation.y, t0 = clock.now();
    const wp = R.leaf.getWorldPosition(new THREE.Vector3());
    this.app.audio.creak({ pos: { x: wp.x, y: 1.2, z: wp.z }, vol: 0.4 }, 1.2);
    this.roomAnim = (now) => {
      const u = ease(clamp((now - t0) / 1200, 0, 1));
      R.pivot.rotation.y = from + (R.openRot - from) * u;
      M.part.openAmt = u;
      if (u >= 1) { this.roomAnim = null; this.deskDirty = true; }
    };
  }

  _walk(dt) {
    const P = this.player, M = this.M;
    let mv = V(0, 0);
    const k = this.keys;
    const fwd = V(-Math.sin(P.yaw), -Math.cos(P.yaw)), right = V(Math.cos(P.yaw), -Math.sin(P.yaw));
    if (k['w'] || k['arrowup']) mv = add(mv, fwd);
    if (k['s'] || k['arrowdown']) mv = sub(mv, fwd);
    if (k['d']) mv = add(mv, right);
    if (k['a']) mv = sub(mv, right);
    if (k['arrowleft']) P.yaw += dt * 1.8;
    if (k['arrowright']) P.yaw -= dt * 1.8;
    let speed = 0;
    let step = V(0, 0);
    if (mv.x || mv.y) { P.path = null; step = mul(norm(mv), 1.35 * dt); speed = 1.35; }
    else if (P.path && P.path.length) {
      const tgt = P.path[0];
      const d = sub(tgt, P.pos), L = Math.hypot(d.x, d.y);
      const sp = Math.min(1.3, 0.6 + L);
      if (L < 0.05) P.path.shift();
      else { step = mul(d, Math.min(1, (sp * dt) / L)); speed = sp; }
    }
    if (step.x || step.y) {
      const obs = this.obstacles();
      const np = pushOut(add(P.pos, step), obs, 0.22);
      const moved = dist(np, P.pos);
      if (moved < 1e-4 && P.path) P.path = null;
      P.travel += moved;
      P.stepAcc += moved;
      P.pos = np;
      P.bob += moved * 7.6;
      if (P.stepAcc > 0.68) {
        P.stepAcc = 0;
        P.side = -P.side;
        this.app.audio.step(0.2);
        const h = Math.atan2(step.x, step.y);
        M.footsteps.push({ x: P.pos.x, y: P.pos.y, h, side: P.side });
        if (M.footsteps.length > 400) M.footsteps.shift();
        this.deskDirty = true;
      }
    }
    this.moving = speed > 0;
    const bob = Math.sin(P.bob) * 0.012 * (this.moving ? 1 : 0);
    if (this.mode === 'inside') this.setCam(new THREE.Vector3(P.pos.x, (this._eyeY || EYE) + bob, P.pos.y), P.yaw, P.pitch, this.interiorFov());
  }

  _checkLight(dt) {
    const R = this.reader, M = this.M;
    if (R.state !== 'reading' || !this.sunDir || this.sunDir.y < 0.004) { this.lit = 0; return; }
    const pts = [[0, 0.02, 0], [-0.075, 0.02, 0.02], [0.075, 0.02, -0.02]].map(([x, y, z]) => R.book.localToWorld(new THREE.Vector3(x, y, z)));
    let n = 0;
    for (const p of pts) {
      this.raycaster.set(p, this.sunDir);
      this.raycaster.far = 80;
      const hit = this.raycaster.intersectObjects(this.colliders, false)[0];
      if (!hit) n++;
    }
    this.pageLit = n;
    if (n >= 2 && M.windows.length) this.lit += dt; else this.lit = Math.max(0, this.lit - dt * 0.4);
    if (this.lit > 0.7) { R.goHome(M, this.ctxFor()); this.app.onLightReached(); }
  }

  _particles(dt) {
    const keep = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.dust) {
        p.m.position.addScaledVector(p.v, dt);
        p.m.scale.multiplyScalar(1 + dt * 0.8);
        p.m.material.opacity = 0.35 * clamp(p.life / p.life0, 0, 1);
      } else {
        p.v.y -= 9.8 * dt;
        p.m.position.addScaledVector(p.v, dt);
        p.m.rotation.x += p.r.x * dt; p.m.rotation.y += p.r.y * dt;
        if (p.m.position.y < p.m.scale.y / 2) { p.m.position.y = p.m.scale.y / 2; p.v.multiplyScalar(0.3); p.v.y = Math.abs(p.v.y) * 0.2; p.r.multiplyScalar(0.5); }
      }
      if (p.life > 0 || !p.dust) keep.push(p); else { this.scene.remove(p.m); p.m.material.dispose(); }
    }
    this.particles = keep.length > 400 ? keep.slice(-400) : keep;
  }

  // if frames come slowly, draw fewer pixels rather than drop the moment
  _adapt() {
    const P = this.perf || (this.perf = { last: performance.now(), n: 0, acc: 0, level: 0 });
    const real = performance.now(), d = real - P.last;
    P.last = real;
    if (d > 0 && d < 400) { P.acc += d; P.n++; }
    if (P.n < 50) return;
    const avg = P.acc / P.n;
    P.n = 0; P.acc = 0;
    const levels = [this.dpr, Math.min(this.dpr, 1.5), Math.min(this.dpr, 1.2), 1];
    if (avg > 36 && P.level < levels.length - 1) {
      P.level++;
      this.renderer.setPixelRatio(levels[P.level]);
      this.renderer.setSize(this.W, this.H, false);
    }
  }

  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.W, y: ((1 - v.y) / 2) * this.H, z: v.z };
  }

  // the first descent should never wait on a compile
  warm() {
    if (!this.M) return;
    const pose = this.planPose();
    this.setCam(pose.p, 0, -Math.PI / 2, PLAN_FOV);
    try { this.renderer.compile(this.scene, this.camera); } catch (e) {}
  }
}

function makeDustTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function keyOf(e) { return `${e.a.x.toFixed(3)},${e.a.y.toFixed(3)},${e.b.x.toFixed(3)},${e.b.y.toFixed(3)}`; }
function isChild(o, parent) { while (o) { if (o === parent) return true; o = o.parent; } return false; }
