// Procedural sound. Nothing starts before the first touch.
export class Audio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.openings = [];
    this.scene = 'paper';
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = 0.9;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(c.destination);
    this.dry = c.createGain(); this.dry.connect(this.master);
    this.verb = c.createConvolver(); this.verb.buffer = this._ir(1.25, 2.6);
    this.verbIn = c.createGain(); this.verbIn.gain.value = 0.0;
    this.verbIn.connect(this.verb); this.verb.connect(this.master);
    this.noise = this._noise(3);
    this.brown = this._brown(4);
    this._pen();
    this._ambience();
    if (c.state !== 'running') c.resume().catch(() => {});
    this.ready = true;
  }

  _noise(sec) {
    const c = this.ctx, b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  _brown(sec) {
    const c = this.ctx, b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    return b;
  }
  _ir(sec, decay) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.45 * t);
        d[i] = lp * Math.pow(1 - t, decay) * (i < 90 ? i / 90 : 1);
      }
    }
    return b;
  }
  now() { return this.ctx ? this.ctx.currentTime : 0; }

  setScene(s) {
    this.scene = s;
    if (!this.ctx) return;
    const t = this.now();
    this.verbIn.gain.setTargetAtTime(s === 'inside' ? 0.32 : 0.0, t, 0.4);
    this.roomTone.gain.setTargetAtTime(s === 'inside' ? 0.05 : 0.0, t, 0.8);
    this._updateOpenings();
  }

  setListener(p, f, u) {
    if (!this.ctx) return;
    const L = this.ctx.listener, t = this.now();
    if (L.positionX) {
      L.positionX.setTargetAtTime(p.x, t, 0.02); L.positionY.setTargetAtTime(p.y, t, 0.02); L.positionZ.setTargetAtTime(p.z, t, 0.02);
      L.forwardX.setTargetAtTime(f.x, t, 0.02); L.forwardY.setTargetAtTime(f.y, t, 0.02); L.forwardZ.setTargetAtTime(f.z, t, 0.02);
      L.upX.setTargetAtTime(u.x, t, 0.02); L.upY.setTargetAtTime(u.y, t, 0.02); L.upZ.setTargetAtTime(u.z, t, 0.02);
    } else if (L.setPosition) { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  }

  _panner(pos) {
    const c = this.ctx, p = c.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 1.1; p.rolloffFactor = 1.1; p.maxDistance = 60;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
    else p.setPosition(pos.x, pos.y, pos.z);
    return p;
  }
  // output chain: spatial panner (3D), stereo pan (2D) or plain
  _out(opts = {}) {
    const c = this.ctx, g = c.createGain();
    g.gain.value = opts.vol == null ? 1 : opts.vol;
    let head = g;
    if (opts.pos) { const p = this._panner(opts.pos); g.connect(p); head = p; }
    else if (opts.pan != null && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, opts.pan)); g.connect(p); head = p; }
    head.connect(this.dry);
    if (opts.verb !== false) { const s = c.createGain(); s.gain.value = opts.send == null ? 1 : opts.send; head.connect(s); s.connect(this.verbIn); }
    return g;
  }
  _burst(dest, t, dur, type, freq, q, gain, attack = 0.002) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 2, dur + 0.05);
  }
  _tone(dest, t, f0, f1, dur, gain, type = 'sine') {
    const c = this.ctx, o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }

  // ---------- the sheet ----------
  _pen() {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 0.8;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1200;
    this.penGain = c.createGain(); this.penGain.gain.value = 0;
    src.connect(bp); bp.connect(hp); hp.connect(this.penGain); this.penGain.connect(this.dry);
    src.start();
  }
  pen(speed) {
    if (!this.ctx) return;
    const v = Math.min(0.075, speed * 0.05);
    this.penGain.gain.setTargetAtTime(v, this.now(), 0.03);
  }
  knock(pan = 0, vol = 1) {
    if (!this.ctx) return;
    const t = this.now() + 0.005, out = this._out({ pan, vol, send: 0.6 });
    this._tone(out, t, 190, 92, 0.13, 0.55);
    this._burst(out, t, 0.035, 'bandpass', 1250, 2.5, 0.9);
    this._burst(out, t, 0.11, 'bandpass', 430, 7, 0.5);
  }
  dust(pan = 0) {
    if (!this.ctx) return;
    const t = this.now(), out = this._out({ pan, vol: 0.12, verb: false });
    for (let i = 0; i < 6; i++) this._burst(out, t + 0.05 + Math.random() * 0.4, 0.02, 'highpass', 5000, 0.7, 0.3);
  }
  creak(opts = {}, dur = 1.4) {
    if (!this.ctx) return;
    const t0 = this.now() + 0.02, out = this._out(Object.assign({ vol: 0.5, send: 0.8 }, opts));
    const f1 = this.ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 620; f1.Q.value = 6;
    const f2 = this.ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1480; f2.Q.value = 9;
    const mix = this.ctx.createGain(); f1.connect(mix); f2.connect(mix); mix.connect(out);
    let t = t0;
    while (t < t0 + dur) {
      const u = (t - t0) / dur;
      const rate = 26 + 60 * Math.sin(u * Math.PI);
      const g = 0.25 + 0.6 * Math.sin(u * Math.PI);
      const src = this.ctx.createBufferSource(); src.buffer = this.noise;
      const gg = this.ctx.createGain();
      gg.gain.setValueAtTime(0.0001, t); gg.gain.exponentialRampToValueAtTime(g, t + 0.002); gg.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
      src.connect(gg); gg.connect(f1); gg.connect(f2); src.start(t, Math.random() * 2, 0.02);
      t += (1 / rate) * (0.7 + Math.random() * 0.6);
    }
  }
  latch(opts = {}) {
    if (!this.ctx) return;
    const t = this.now() + 0.01, out = this._out(Object.assign({ vol: 0.6, send: 0.8 }, opts));
    this._burst(out, t, 0.03, 'bandpass', 2600, 4, 0.7);
    this._burst(out, t + 0.06, 0.05, 'bandpass', 1500, 4, 0.5);
    this._tone(out, t + 0.06, 140, 80, 0.12, 0.3);
  }
  whoosh(dur = 3.6, up = false) {
    if (!this.ctx) return;
    const c = this.ctx, t = this.now() + 0.02;
    const src = c.createBufferSource(); src.buffer = this.brown; src.loop = true;
    const src2 = c.createBufferSource(); src2.buffer = this.noise; src2.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.6;
    const g = c.createGain(), g2 = c.createGain(); g2.gain.value = 0.05;
    lp.frequency.setValueAtTime(up ? 300 : 1400, t);
    lp.frequency.exponentialRampToValueAtTime(up ? 1600 : 900, t + dur * 0.45);
    lp.frequency.exponentialRampToValueAtTime(up ? 2200 : 180, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(lp); src2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(this.dry);
    src.start(t); src2.start(t); src.stop(t + dur + 0.1); src2.stop(t + dur + 0.1);
  }
  rustle(vol = 0.25) {
    if (!this.ctx) return;
    const t = this.now(), out = this._out({ vol, verb: false });
    for (let i = 0; i < 9; i++) this._burst(out, t + i * 0.035 + Math.random() * 0.02, 0.07, 'bandpass', 2200 + Math.random() * 2400, 0.8, 0.5);
  }

  // ---------- inside ----------
  step(vol = 0.2, pos) {
    if (!this.ctx) return;
    const t = this.now(), out = this._out({ vol: vol * (0.8 + Math.random() * 0.4), pos, send: 0.9 });
    this._burst(out, t, 0.07, 'lowpass', 650 + Math.random() * 200, 0.7, 0.9, 0.006);
    this._tone(out, t, 95, 60, 0.06, 0.35);
    this._burst(out, t + 0.03, 0.05, 'bandpass', 3200, 1.5, 0.08);
  }
  page(pos) {
    if (!this.ctx) return;
    const t = this.now(), out = this._out({ vol: 0.45, pos, send: 0.5 });
    for (let i = 0; i < 10; i++) this._burst(out, t + i * 0.03 + Math.random() * 0.02, 0.05, 'bandpass', 2600 + Math.random() * 1800, 0.9, 0.4 * (1 - i / 12));
    this._burst(out, t + 0.33, 0.06, 'lowpass', 900, 0.7, 0.3);
  }
  thump(pos, vol = 0.5, f = 110) {
    if (!this.ctx) return;
    const t = this.now(), out = this._out({ vol, pos });
    this._tone(out, t, f, f * 0.55, 0.14, 0.6);
    this._burst(out, t, 0.09, 'lowpass', 500, 0.8, 0.6);
    this._burst(out, t, 0.02, 'bandpass', 1800, 2, 0.3);
  }
  crumble(pos) {
    if (!this.ctx) return;
    const t = this.now(), out = this._out({ vol: 0.65, pos });
    for (let i = 0; i < 46; i++) {
      const u = Math.pow(Math.random(), 1.8);
      this._burst(out, t + u * 0.9, 0.015 + Math.random() * 0.03, 'bandpass', 1400 + Math.random() * 3500, 1.2, 0.25 + Math.random() * 0.4);
    }
    this._burst(out, t, 0.55, 'lowpass', 220, 0.7, 0.7, 0.02);
    for (let i = 0; i < 12; i++) this._burst(out, t + 0.35 + Math.random() * 0.9, 0.02, 'bandpass', 900 + Math.random() * 1200, 2, 0.2);
  }
  sliding(pos) {
    if (!this.ctx) return null;
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 820; bp.Q.value = 1.6;
    const out = this._out({ vol: 1, pos });
    const g = c.createGain(); g.gain.value = 0;
    src.connect(bp); bp.connect(g); g.connect(out); src.start();
    return {
      set: (v) => g.gain.setTargetAtTime(Math.min(0.5, v * 0.9), c.currentTime, 0.03),
      stop: () => { g.gain.setTargetAtTime(0, c.currentTime, 0.05); setTimeout(() => { try { src.stop(); } catch (e) {} }, 400); },
    };
  }
  coo(pos) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = this.now() + 0.02;
    const out = this._out({ vol: 0.2, pos, send: 0.3 });
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.connect(out);
    const notes = [[0, 0.5, 300, 410, 300], [0.62, 0.3, 320, 360, 290], [1.05, 0.55, 290, 380, 270]];
    for (const [dt, dur, a, b, z] of notes) {
      const t = t0 + dt;
      const o = c.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(a, t); o.frequency.linearRampToValueAtTime(b, t + dur * 0.4); o.frequency.linearRampToValueAtTime(z, t + dur);
      const trem = c.createOscillator(); trem.frequency.value = 24 + Math.random() * 6;
      const tg = c.createGain(); tg.gain.value = 0.45; trem.connect(tg);
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.5, t + 0.06); g.gain.linearRampToValueAtTime(0.4, t + dur * 0.7); g.gain.linearRampToValueAtTime(0.0001, t + dur);
      const am = c.createGain(); am.gain.value = 0.6; tg.connect(am.gain);
      o.connect(am); am.connect(g); g.connect(lp);
      o.start(t); o.stop(t + dur + 0.05); trem.start(t); trem.stop(t + dur + 0.05);
    }
  }

  _ambience() {
    const c = this.ctx;
    // wind and street, heard only through openings
    const w = c.createBufferSource(); w.buffer = this.brown; w.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    this.windBus = c.createGain(); this.windBus.gain.value = 0.6;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.06;
    const lfoG = c.createGain(); lfoG.gain.value = 0.25; lfo.connect(lfoG); lfoG.connect(this.windBus.gain);
    w.connect(lp); lp.connect(this.windBus); w.start(); lfo.start();
    const hiss = c.createBufferSource(); hiss.buffer = this.noise; hiss.loop = true;
    const hb = c.createBiquadFilter(); hb.type = 'bandpass'; hb.frequency.value = 2400; hb.Q.value = 0.4;
    const hg = c.createGain(); hg.gain.value = 0.02; hiss.connect(hb); hb.connect(hg); hg.connect(this.windBus); hiss.start();
    this.openingNodes = [];
    // room tone
    const r = c.createBufferSource(); r.buffer = this.brown; r.loop = true;
    const rl = c.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 140;
    this.roomTone = c.createGain(); this.roomTone.gain.value = 0;
    r.connect(rl); rl.connect(this.roomTone); this.roomTone.connect(this.dry); r.start();
    this._cooTimer();
  }
  _cooTimer() {
    const next = 7000 + Math.random() * 11000;
    setTimeout(() => {
      if (this.scene === 'inside' && this.openings.length) {
        const o = this.openings.reduce((a, b) => (b.area > a.area ? b : a));
        const out = { x: o.pos.x + o.n.x * 3, y: o.pos.y + 0.8, z: o.pos.z + o.n.z * 3 };
        if (o.area > 0.1 || Math.random() < 0.4) this.coo(out);
      }
      this._cooTimer();
    }, next);
  }
  setOpenings(list) { this.openings = list; this._updateOpenings(); }
  _updateOpenings() {
    if (!this.ctx) return;
    for (const n of this.openingNodes) { try { this.windBus.disconnect(n.g); n.g.disconnect(); n.p.disconnect(); } catch (e) {} }
    this.openingNodes = [];
    const t = this.now();
    if (this.scene !== 'inside') return;
    for (const o of this.openings) {
      const g = this.ctx.createGain(); g.gain.value = 0;
      g.gain.setTargetAtTime(Math.min(0.5, 0.06 + o.area * 0.3), t, 0.6);
      const p = this._panner({ x: o.pos.x + o.n.x * 0.5, y: o.pos.y, z: o.pos.z + o.n.z * 0.5 });
      this.windBus.connect(g); g.connect(p); p.connect(this.dry);
      this.openingNodes.push({ g, p });
    }
  }
}
