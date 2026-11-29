// The reader: a few rigid parts, slow movements.
import * as THREE from 'three';
import { V, add, sub, mul, dot, dist, norm, clamp, smooth, findPath, leftN } from './geom.js';

const POSES = {
  read: { hipY: 0.47, hip: -1.47, knee: 1.47, lean: 0.1, head: 0.5, shL: -0.42, elL: -1.2, shR: -0.42, elR: -1.2, abd: 0.12, skirt: 0 },
  look: { hipY: 0.47, hip: -1.47, knee: 1.47, lean: 0.02, head: -0.18, shL: -0.42, elL: -1.2, shR: -0.42, elR: -1.2, abd: 0.12, skirt: 0 },
  stand: { hipY: 0.93, hip: 0, knee: 0, lean: 0.0, head: 0.08, shL: 0.02, elL: -0.12, shR: 0.02, elR: -0.12, abd: 0.05, skirt: 1 },
  bend: { hipY: 0.84, hip: -0.3, knee: 0.36, lean: 0.55, head: 0.25, shL: -1.0, elL: -0.25, shR: -1.0, elR: -0.25, abd: 0.25, skirt: 1 },
  carry: { hipY: 0.93, hip: 0, knee: 0, lean: 0.04, head: 0.12, shL: -0.85, elL: -0.55, shR: -0.85, elR: -0.55, abd: 0.28, skirt: 1 },
  desk: { hipY: 0.47, hip: -1.47, knee: 1.47, lean: 0.24, head: 0.62, shL: -0.75, elL: -0.95, shR: -0.62, elR: -1.05, abd: 0.15, skirt: 0 },
};

export class Reader {
  constructor(mats, chairObj, book, closedBook) {
    this.mats = mats;
    const root = new THREE.Group();
    this.root = root;
    const hips = new THREE.Group(); root.add(hips);
    const torso = new THREE.Group(); hips.add(torso);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.185, 0.56, 16), mats.cloth);
    body.position.y = 0.28; torso.add(body);
    const neckG = new THREE.Group(); neckG.position.y = 0.56; torso.add(neckG);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 10), mats.skin); neck.position.y = 0.03; neckG.add(neck);
    const head = new THREE.Group(); head.position.y = 0.07; neckG.add(head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.098, 20, 16), mats.skin); skull.scale.set(0.95, 1.05, 1.02); skull.position.y = 0.1; head.add(skull);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.102, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), mats.cap); cap.position.y = 0.115; head.add(cap);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.04, 6), mats.skin); nose.rotation.x = Math.PI / 2; nose.position.set(0, 0.09, 0.098); head.add(nose);
    const hair = new THREE.MeshStandardMaterial({ color: 0x2a221d, roughness: 0.95 });
    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.094, 16, 10, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.42), hair);
    beard.scale.set(0.98, 1.08, 1.06); beard.position.set(0, 0.095, 0.012); head.add(beard);
    const limb = (r0, r1, L, mat) => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, L, 10), mat); m.position.y = -L / 2; g.add(m); const j = new THREE.Mesh(new THREE.SphereGeometry(r0, 10, 8), mat); g.add(j); return { g, m, L }; };
    const arms = {};
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * 0.19, 0.5, 0); torso.add(sh);
      const up = limb(0.055, 0.05, 0.29, mats.cloth); sh.add(up.g);
      const el = new THREE.Group(); el.position.y = -0.29; up.g.add(el);
      const fo = limb(0.045, 0.04, 0.26, mats.cloth); el.add(fo.g);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), mats.skin); hand.position.y = -0.27; hand.scale.set(0.8, 1.1, 0.6); fo.g.add(hand);
      arms[s] = { sh, el, hand };
    }
    const legs = {};
    for (const s of [-1, 1]) {
      const hp = new THREE.Group(); hp.position.set(s * 0.09, 0, 0); hips.add(hp);
      const th = limb(0.085, 0.07, 0.44, mats.cloth); hp.add(th.g);
      const kn = new THREE.Group(); kn.position.y = -0.44; th.g.add(kn);
      const sn = limb(0.065, 0.05, 0.44, mats.cloth); kn.add(sn.g);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.24), mats.leather); foot.position.set(0, -0.46, 0.05); sn.g.add(foot);
      legs[s] = { hp, kn };
    }
    // the hem of the robe when standing
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.25, 0.8, 18, 1, true), mats.cloth);
    skirt.material = mats.cloth.clone(); skirt.material.side = THREE.DoubleSide;
    skirt.position.y = -0.4; hips.add(skirt);
    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    Object.assign(this, { hips, torso, head, arms, legs, skirt });
    this.cur = { ...POSES.read };
    this.from = { ...POSES.read };
    this.to = POSES.read; this.pt = 1; this.pdur = 1;
    this.tasks = [];
    this.walkPh = 0; this.walkAmp = 0;
    this.chair = chairObj; this.book = book; this.closedBook = closedBook;
    this.state = 'reading';
    this.t = 0;
    this.nextTurn = 7 + Math.random() * 5;
    this.nextGlance = 11;
    this.pos = V(0, 0); this.heading = 0;
  }

  place(x, y, heading) { this.pos = V(x, y); this.heading = heading; this.root.position.set(x, 0, y); this.root.rotation.y = heading; }
  pose(name, dur) { this.from = { ...this.cur }; this.to = POSES[name]; this.pt = 0; this.pdur = dur; }

  holdBook() {
    // the open book in both hands, tipped toward the light
    this.book.visible = true; this.closedBook.visible = false;
    this.root.add(this.book);
    this.book.position.set(0, 0.705, 0.42);
    this.book.rotation.set(0.14, 0, 0);
  }

  seatAt(c) {
    this.place(c.x, c.y, c.rot);
    this.pose('read', 0.01);
    this.cur = { ...POSES.read };
  }

  sitHome(M) {
    const h = M.homeChair;
    this.place(h.x, h.y, h.rot);
    this.cur = { ...POSES.desk }; this.to = POSES.desk; this.pt = 1;
    this.state = 'home';
    this.book.visible = false;
    this.closedBook.visible = true;
  }

  update(dt, ctx) {
    this.t += dt;
    // blend toward the target pose
    if (this.pt < 1) {
      this.pt = Math.min(1, this.pt + dt / this.pdur);
      const u = smooth(this.pt);
      for (const k in this.to) this.cur[k] = this.from[k] + (this.to[k] - this.from[k]) * u;
    }
    // the queue
    const task = this.tasks[0];
    if (task) {
      if (!task.started) { task.started = true; task.t = 0; if (task.start) task.start(this); }
      task.t += dt;
      const done = task.run ? task.run(this, dt, ctx) : task.t >= (task.dur || 0);
      if (done) { this.tasks.shift(); if (task.end) task.end(this); }
    } else if (this.state === 'reading') {
      if (this.t > this.nextTurn) { this.turnPage(ctx); this.nextTurn = this.t + 9 + Math.random() * 7; }
      if (this.t > this.nextGlance) { this.glance(); this.nextGlance = this.t + 14 + Math.random() * 6; }
    } else if (this.state === 'home') {
      // when someone comes to the desk, a glance up, then back to the paper
      if (ctx && ctx.player) {
        const d = Math.hypot(ctx.player.x - this.pos.x, ctx.player.y - this.pos.y);
        if (d < 2.6 && this.noticed == null) this.noticed = this.t;
        if (d > 4) this.noticed = null;
      }
    }
    this.apply(dt);
    if (this.state === 'home' && this.noticed != null && ctx && ctx.player) {
      const u = this.t - this.noticed;
      const w = smooth(u / 0.7) * (1 - smooth((u - 2.4) / 0.9));
      if (w > 0) {
        const dx = ctx.player.x - this.pos.x, dz = ctx.player.y - this.pos.y;
        let a = Math.atan2(dx, dz) - this.heading;
        while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI;
        this.head.rotation.y = clamp(a, -0.9, 0.9) * w;
        this.head.rotation.x = this.cur.head * (1 - w) + (-0.1) * w;
      }
    }
  }

  glance() {
    if (this.tasks.length) return;
    this.tasks.push({ dur: 1.6, start: (r) => r.pose('look', 1.2) }, { dur: 1.3, start: (r) => r.pose('read', 1.1) });
  }

  turnPage(ctx) {
    const tg = this.book.userData.turning;
    if (!this.book.visible) return;
    tg.visible = true;
    const t0 = this.t;
    const tick = () => {
      const u = clamp((this.t - t0) / 0.75, 0, 1);
      tg.rotation.z = -0.12 + smooth(u) * (Math.PI + 0.0);
      if (u < 1) requestAnimationFrame(tick); else tg.visible = false;
    };
    tick();
    if (ctx && ctx.audio) ctx.audio.page(this.bookWorld());
  }

  bookWorld() {
    const v = new THREE.Vector3();
    this.book.getWorldPosition(v);
    return { x: v.x, y: v.y, z: v.z };
  }

  apply(dt) {
    const c = this.cur;
    const walk = this.walkAmp;
    const ph = this.walkPh;
    this.hips.position.y = c.hipY + (walk ? Math.abs(Math.sin(ph)) * 0.025 * walk : 0);
    this.torso.rotation.x = c.lean;
    const breath = Math.sin(this.t * 1.6) * 0.006;
    this.torso.scale.set(1 + breath, 1, 1 + breath);
    this.head.rotation.x = c.head + Math.sin(this.t * 0.4) * 0.02;
    this.head.rotation.y = Math.sin(this.t * 0.23) * 0.05;
    for (const s of [-1, 1]) {
      const sw = walk * Math.sin(ph + (s > 0 ? 0 : Math.PI));
      this.legs[s].hp.rotation.x = c.hip - sw * 0.38;
      this.legs[s].kn.rotation.x = c.knee + Math.max(0, -Math.cos(ph + (s > 0 ? 0 : Math.PI))) * 0.5 * walk;
      const carrying = this.carrying;
      this.arms[s].sh.rotation.x = (s < 0 ? c.shL : c.shR) + (carrying ? 0 : sw * 0.22);
      this.arms[s].sh.rotation.z = s * c.abd * -1 * 0.5;
      this.arms[s].el.rotation.x = s < 0 ? c.elL : c.elR;
    }
    this.skirt.scale.set(1, Math.max(0.02, c.skirt), 1);
    this.skirt.position.y = -0.4 * Math.max(0.02, c.skirt);
    this.skirt.visible = c.skirt > 0.05;
  }

  // light has reached the page: finish, close the book, carry the chair home
  goHome(M, ctx) {
    if (this.state !== 'reading') return;
    this.state = 'leaving';
    this.tasks = [];
    const A = ctx.audio;
    const chairStart = { x: this.chair.position.x, y: this.chair.position.z, rot: this.chair.rotation.y };
    this.tasks.push(
      { dur: 0.9, start: (r) => r.pose('look', 0.6) },
      { dur: 2.6, start: (r) => r.pose('read', 0.9) },
      { dur: 1.1, start: (r) => r.turnPage(ctx) },
      { dur: 1.6 },
      { dur: 0.9, start: (r) => r.closeBook(A) },
      { dur: 1.5, start: (r) => r.pose('stand', 1.4), run: (r, dt) => { r.slide(0.3 * dt / 1.5); return r.tasks[0].t >= 1.5; } },
      { dur: 1.0, run: (r, dt) => { r.turnBy(Math.PI * dt / 1.0); return r.tasks[0].t >= 1.0; } },
      { dur: 0.9, start: (r) => r.pose('bend', 0.8) },
      { dur: 0.9, start: (r) => { r.pickChair(A); r.pose('carry', 0.8); } },
    );
    // walk to the reader's door, open it, walk home
    const segs = M.wallSegs(true);
    const nodes = M.navNodes(0.3);
    const p = M.part;
    let doorSide = null, roomSide = null;
    if (p && !p.gone) { doorSide = add(p.door.c, mul(p.n, -0.62)); roomSide = add(p.door.c, mul(p.n, 0.72)); }
    const h = M.homeChair;
    const fwd = V(Math.sin(h.rot), Math.cos(h.rot));
    const approach = add(V(h.x, h.y), mul(fwd, -0.62));
    this.tasks.push({ run: (r) => true, start: (r) => {
      const from = r.pos;
      let path = [];
      if (doorSide) {
        const a = findPath(from, doorSide, nodes, segs, 0.28) || [doorSide];
        path = path.concat(a);
      }
      r.plannedPath = path;
    } });
    this.tasks.push({ start: (r) => r.beginWalk(r.plannedPath), run: (r, dt, cx) => r.walkStep(dt, cx) });
    if (doorSide) {
      this.tasks.push({ dur: 1.3, start: () => ctx.openRoomDoor(), run: (r) => { r.faceTo(add(p.door.c, mul(p.n, 0.5)), 0.12); return r.tasks[0].t > 1.3; } });
      this.tasks.push({ start: (r) => { const a = findPath(r.pos, approach, nodes, segs, 0.28) || [roomSide, approach]; r.beginWalk([roomSide].concat(a)); }, run: (r, dt, cx) => r.walkStep(dt, cx) });
    } else {
      this.tasks.push({ start: (r) => { const a = findPath(r.pos, approach, nodes, segs, 0.28) || [approach]; r.beginWalk(a); }, run: (r, dt, cx) => r.walkStep(dt, cx) });
    }
    this.tasks.push(
      { dur: 0.7, run: (r, dt) => { r.faceTo(add(V(h.x, h.y), fwd), 0.12); return r.tasks[0].t > 0.7; } },
      { dur: 0.7, start: (r) => r.pose('bend', 0.6) },
      { dur: 0.6, start: (r) => { r.putChair(M, A); r.pose('stand', 0.5); } },
      { dur: 0.7, run: (r, dt) => { const target = V(h.x, h.y); const d = sub(target, r.pos); r.pos = add(r.pos, mul(d, Math.min(1, dt * 5))); r.root.position.set(r.pos.x, 0, r.pos.y); r.faceTo(add(target, fwd), 0.2); return r.tasks[0].t > 0.7; } },
      { dur: 1.3, start: (r) => r.pose('desk', 1.2) },
      { dur: 0.1, start: (r) => { r.state = 'home'; r.place(h.x, h.y, h.rot); ctx.readerHome(); } },
    );
  }

  closeBook(A) {
    const ud = this.book.userData;
    const t0 = this.t;
    const tick = () => {
      const u = smooth(clamp((this.t - t0) / 0.7, 0, 1));
      ud.lp.rotation.z = 0.12 + (-Math.PI / 2 + 0.06 - 0.12) * u;
      ud.rp.rotation.z = -0.12 + (Math.PI / 2 - 0.06 + 0.12) * u;
      if (u < 1) requestAnimationFrame(tick);
      else {
        this.book.visible = false;
        this.root.add(this.closedBook);
        this.closedBook.visible = true;
        this.closedBook.position.set(0, 0.69, 0.36);
        this.closedBook.rotation.set(0, 0, 0);
        if (A) A.thump(this.bookWorld(), 0.25, 220);
      }
    };
    tick();
  }

  pickChair(A) {
    // the book rides on the seat; the chair is lifted in front
    this.carrying = true;
    const ch = this.chair;
    this.root.attach(ch);
    this.chairT0 = this.t;
    this.chairFrom = { p: ch.position.clone(), r: ch.rotation.y };
    ch.add(this.closedBook);
    this.closedBook.position.set(0, 0.49, 0.02);
    this.closedBook.rotation.set(0, 0.2, 0);
    const tick = () => {
      const u = smooth(clamp((this.t - this.chairT0) / 0.7, 0, 1));
      ch.position.lerpVectors(this.chairFrom.p, new THREE.Vector3(0, 0.22, 0.46), u);
      let d0 = -this.chairFrom.r; while (d0 > Math.PI) d0 -= 2 * Math.PI; while (d0 < -Math.PI) d0 += 2 * Math.PI;
      ch.rotation.y = this.chairFrom.r + d0 * u;
      if (u < 1) requestAnimationFrame(tick);
    };
    tick();
    if (A) { const w = new THREE.Vector3(); ch.getWorldPosition(w); A.creak({ pos: { x: w.x, y: 0.5, z: w.z }, vol: 0.25 }, 0.35); }
  }

  putChair(M, A) {
    const ch = this.chair;
    const h = M.homeChair;
    this.scene.attach(ch);
    const from = ch.position.clone(), fr = ch.rotation.y;
    const t0 = this.t;
    const tick = () => {
      const u = smooth(clamp((this.t - t0) / 0.5, 0, 1));
      ch.position.set(from.x + (h.x - from.x) * u, from.y * (1 - u), from.z + (h.y - from.z) * u);
      let d = h.rot - fr; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      ch.rotation.y = fr + d * u;
      if (u < 1) requestAnimationFrame(tick);
      else if (A) A.thump({ x: h.x, y: 0.2, z: h.y }, 0.55, 95);
    };
    tick();
    this.carrying = false;
    M.chair = { x: h.x, y: h.y, rot: h.rot, home: true };
    // the closed book goes onto the desk
    const d = M.desk;
    this.scene.attach(this.closedBook);
    const bp = add(add(V(d.x, d.y), mul(d.d, -0.32)), mul(d.n, -0.05));
    this.closedBook.position.set(bp.x, 0.783, bp.y);
    this.closedBook.rotation.set(0, Math.atan2(d.d.x, d.d.y) + 0.2, 0);
  }

  slide(dz) {
    const f = V(Math.sin(this.heading), Math.cos(this.heading));
    this.pos = add(this.pos, mul(f, dz));
    this.root.position.set(this.pos.x, 0, this.pos.y);
  }
  turnBy(a) { this.heading += a; this.root.rotation.y = this.heading; }
  faceTo(p, rate) {
    const d = sub(p, this.pos);
    if (Math.hypot(d.x, d.y) < 1e-4) return;
    const target = Math.atan2(d.x, d.y);
    let diff = target - this.heading;
    while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
    this.heading += diff * Math.min(1, rate);
    this.root.rotation.y = this.heading;
  }
  beginWalk(path) { this.path = (path || []).filter(Boolean); this.walkAmp = 0; }
  walkStep(dt, ctx) {
    if (!this.path || !this.path.length) { this.walkAmp = Math.max(0, this.walkAmp - dt * 3); return this.walkAmp <= 0.01; }
    const target = this.path[0];
    const d = sub(target, this.pos);
    const L = Math.hypot(d.x, d.y);
    // wait politely if someone stands in the way
    if (ctx && ctx.player) {
      const pp = ctx.player;
      const ahead = dot(sub(pp, this.pos), norm(d));
      if (ahead > 0 && ahead < 1.0 && Math.abs(dot(sub(pp, this.pos), leftN(norm(d)))) < 0.55) { this.walkAmp = Math.max(0, this.walkAmp - dt * 3); this.apply(dt); return false; }
    }
    const speed = 0.8;
    this.walkAmp = Math.min(1, this.walkAmp + dt * 2.5);
    this.walkPh += dt * 6.2;
    const step = Math.min(L, speed * dt * this.walkAmp);
    const desired = Math.atan2(d.x, d.y);
    let diff = desired - this.heading; while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
    this.heading += diff * Math.min(1, dt * 5);
    this.root.rotation.y = this.heading;
    if (L > 1e-3) this.pos = add(this.pos, mul(d, step / L));
    this.root.position.set(this.pos.x, 0, this.pos.y);
    if (Math.floor(this.walkPh / Math.PI) !== this.lastStep) { this.lastStep = Math.floor(this.walkPh / Math.PI); if (ctx && ctx.audio) ctx.audio.step(0.12, { x: this.pos.x, y: 0.05, z: this.pos.y }); }
    if (L < 0.06) this.path.shift();
    return false;
  }
}
