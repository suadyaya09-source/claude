import { clock } from './clock.js';
import { Sheet } from './sheet.js';
import { World } from './world.js';
import { Model } from './model.js';
import { Audio } from './audio.js';
import { add, mul } from './geom.js';

class App {
  constructor(root) {
    this.root = root;
    this.audio = new Audio();
    this.busy = false;
    this.model = null;
    this.world = null;
    this.measure();
    this.gl = document.createElement('canvas'); this.gl.className = 'gl';
    this.ui = document.createElement('canvas'); this.ui.className = 'ui';
    root.appendChild(this.gl); root.appendChild(this.ui);
    this.gl.style.visibility = 'hidden';
    this.sheet = new Sheet(this, root);
    this.clock = clock;
    const loop = (real) => {
      const dt = clock.tick(real);
      if (!clock.paused) this.frame(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    // prepare what lies below while the note is being written
    setTimeout(() => {
      try { this.world = new World(this, this.gl, this.ui); }
      catch (e) { console.warn('3D unavailable', e); this.world = null; }
    }, 30);
    window.addEventListener('resize', () => this.measure());
    // some browsers only let sound start on the release of a touch
    for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(ev, () => this.audio.unlock(), { passive: true });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault());
    document.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  measure() { const r = this.root.getBoundingClientRect(); this.view = { x: r.left, y: r.top, w: r.width || window.innerWidth, h: r.height || window.innerHeight }; }
  timer(ms, fn) { return clock.after(ms, fn); }
  frame(dt) {
    const now = clock.now();
    clock.run();
    try {
      this.sheet.update(dt, now);
      if (this.world) this.world.update(dt, now);
    } catch (e) { console.error(e); }
  }
  // for tests: step the whole piece by hand
  step(ms, frames = 1) { for (let i = 0; i < frames; i++) this.frame(clock.advance(ms / frames)); }

  doorForSheet() {
    const M = this.model;
    const h = M.edgeAt(M.door.c, 0.1, 0.1) || { e: M.E };
    return { c: M.toSheet(M.door.c), d: h.e.d, n: h.e.nIn, w: M.door.w / M.m, hingeSign: -1 };
  }

  planHouse(poly) {
    const M = new Model(this.sheet.SW, this.sheet.SH);
    M.plan(poly);
    this.model = M;
    // build the rooms now, so the door opens onto something real
    clock.after(380, () => {
      if (this.model !== M || !this.world) return;
      this.world.setModel(M);
      clock.after(60, () => { if (this.model === M && this.world) this.world.warm(); });
    });
    return this.doorForSheet();
  }

  editHouse(poly) {
    const M = this.model;
    if (!M) return null;
    M.edit(poly);
    if (this.world && this.world.M === M) {
      this.world.rebuild();
      this.world._placeFurniture();
      if (this.world.deskSheet) { this.world.deskSheet.g.position.set(M.sheetSpot.x, 0.767, M.sheetSpot.y); }
      this.world.deskDirty = true;
    }
    return this.doorForSheet();
  }

  forgetHouse() { if (!this.sheet.entered) this.model = null; }
  onSheetChanged() { if (this.world) this.world.deskDirty = true; }
  onLightReached() {}
  onReaderHome() {}

  descend() {
    const W = this.world, M = this.model;
    if (!M || this.busy) return;
    if (!W) {
      // no 3D here: the house stays on paper, drawn the way a plan draws what is inside
      M.visits++;
      this.sheet.entered = true;
      this.sheet.enterPlanMode(null);
      return;
    }
    if (W.M !== M) W.setModel(M);
    this.busy = true;
    M.visits++;
    const k = Math.min(window.devicePixelRatio || 1, 2);
    const cvs = document.createElement('canvas');
    this.sheet.renderTo(cvs, k, { figure: true, fullNote: true, interior: this.sheet.entered });
    this.gl.style.visibility = 'visible';
    this.ui.style.visibility = 'visible';
    W.descend(cvs, () => { this.busy = false; });
    // the first frame below is the same as the sheet above; then the sheet steps aside
    clock.after(40, () => { this.sheet.show(false); });
    this.audio.setScene('descend');
  }

  lift() {
    const W = this.world;
    if (!W || this.busy) return;
    this.busy = true;
    const at = { x: W.player.pos.x, y: W.player.pos.y };
    this.sheet.entered = true;
    this.sheet.fig.sitByDoor();
    W.deskDirty = true;
    W.lift(() => {
      this.sheet.enterPlanMode(at);
      this.sheet.dot = Object.assign(this.model.toSheet(at), { t0: clock.now() + 500 });
      this.sheet.show(true);
      this.sheet.render(clock.now());
      clock.after(30, () => { this.gl.style.visibility = 'hidden'; this.ui.style.visibility = 'hidden'; W.mode = 'off'; this.busy = false; });
      this.audio.setScene('paper');
    });
  }
}

const root = document.getElementById('app');
const start = () => {
  const app = new App(root);
  if (/[?&#]test/.test(location.search + location.hash)) window.__app = app;
};
if (document.fonts && document.fonts.load) {
  Promise.race([document.fonts.load('30px "Aref Ruqaa"', 'ارسم'), new Promise((r) => setTimeout(r, 1500))]).then(start, start);
} else start();
