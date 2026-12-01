// Original procedural sound: a drone and wind bed, an oud-like plucked melody
// in maqam Hijaz (Karplus–Strong synthesis), a frame drum, and short stingers.
// Nothing is sampled or licensed; everything is generated in the browser.

import { getState, onPrefs } from './store';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicTimer: number | null = null;
let droneNodes: AudioNode[] = [];
let battleMood = false;

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx!.createGain();
  master.gain.value = getState().prefs.volume;
  master.connect(ctx!.destination);
  musicBus = ctx!.createGain();
  musicBus.gain.value = getState().prefs.musicVol ?? 0.55;
  musicBus.connect(master);
  sfxBus = ctx!.createGain();
  sfxBus.gain.value = getState().prefs.sfxVol ?? 0.8;
  sfxBus.connect(master);
  return ctx;
}

export function setVolume(v: number) {
  if (master) master.gain.value = v;
}
// music and effects have their own volumes, under the master volume
onPrefs((p) => {
  if (master) master.gain.value = p.volume;
  if (musicBus) musicBus.gain.value = p.musicVol;
  if (sfxBus) sfxBus.gain.value = p.sfxVol;
});

/** Must be called from a user gesture (browsers block autoplay). */
export function unlockAudio() {
  const c = ensure();
  if (c && c.state === 'suspended') void c.resume();
  if (getState().prefs.music) startMusic();
}

// D Hijaz: D Eb F# G A Bb C D
const HIJAZ = [0, 1, 4, 5, 7, 8, 10, 12];
const BASE = 146.83; // D3

function pluck(freq: number, when: number, dur = 1.6, gain = 0.25, bus: GainNode | null = musicBus) {
  const c = ctx!;
  const sr = c.sampleRate;
  const period = Math.max(2, Math.round(sr / freq));
  const len = Math.round(sr * dur);
  const buf = c.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const ring = new Float32Array(period);
  for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;
  let idx = 0;
  for (let i = 0; i < len; i++) {
    const next = (idx + 1) % period;
    const v = (ring[idx] + ring[next]) * 0.5 * 0.996;
    d[i] = ring[idx];
    ring[idx] = v;
    idx = next;
  }
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + dur);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2600;
  src.connect(lp).connect(g).connect(bus!);
  src.start(when);
}

function drum(when: number, strength = 1, bus: GainNode | null = musicBus) {
  const c = ctx!;
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(110, when);
  o.frequency.exponentialRampToValueAtTime(48, when + 0.25);
  const g = c.createGain();
  g.gain.setValueAtTime(0.32 * strength, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.45);
  o.connect(g).connect(bus!);
  o.start(when);
  o.stop(when + 0.5);
  // skin
  const n = noiseBuffer(0.12);
  const s = c.createBufferSource();
  s.buffer = n;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800;
  const g2 = c.createGain();
  g2.gain.setValueAtTime(0.08 * strength, when);
  g2.gain.exponentialRampToValueAtTime(0.001, when + 0.1);
  s.connect(bp).connect(g2).connect(bus!);
  s.start(when);
}

let noiseCache: AudioBuffer | null = null;
function noiseBuffer(sec: number) {
  const c = ctx!;
  if (noiseCache && noiseCache.duration >= sec) return noiseCache;
  const len = Math.round(c.sampleRate * Math.max(sec, 2));
  const b = c.createBuffer(1, len, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  noiseCache = b;
  return b;
}

function startDrone() {
  const c = ctx!;
  stopDrone();
  const g = c.createGain();
  g.gain.value = 0.05;
  g.connect(musicBus!);
  for (const [f, det] of [
    [BASE / 2, -4],
    [BASE / 2, 5],
    [(BASE / 2) * 1.5, 2],
  ]) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.detune.value = det;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    o.connect(lp).connect(g);
    o.start();
    droneNodes.push(o);
  }
  // desert wind
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(4);
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 500;
  bp.Q.value = 0.6;
  const wg = c.createGain();
  wg.gain.value = 0.025;
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.07;
  const lg = c.createGain();
  lg.gain.value = 300;
  lfo.connect(lg).connect(bp.frequency);
  src.connect(bp).connect(wg).connect(musicBus!);
  src.start();
  lfo.start();
  droneNodes.push(src, lfo, g);
}
function stopDrone() {
  for (const n of droneNodes) {
    try {
      (n as any).stop?.();
      n.disconnect();
    } catch {}
  }
  droneNodes = [];
}

export function startMusic() {
  const c = ensure();
  if (!c || musicTimer !== null) return;
  startDrone();
  let t = c.currentTime + 0.2;
  let phrase = 0;
  const schedule = () => {
    if (!ctx) return;
    while (t < ctx.currentTime + 2.5) {
      // a slow taqsim-like phrase: stepwise motion, rests, cadences on the tonic
      const len = 6 + Math.floor(Math.random() * 6);
      let deg = phrase % 3 === 0 ? 4 : Math.floor(Math.random() * 5);
      for (let i = 0; i < len; i++) {
        deg = Math.max(0, Math.min(HIJAZ.length - 1, deg + (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.8 ? 1 : 2)));
        if (i === len - 1) deg = 0;
        const semis = HIJAZ[deg] + (Math.random() < 0.15 ? 12 : 0);
        const f = BASE * Math.pow(2, semis / 12);
        const dur = battleMood ? 0.28 : [0.45, 0.6, 0.9][Math.floor(Math.random() * 3)];
        pluck(f, t, 2.2, 0.16 + Math.random() * 0.06);
        if (Math.random() < 0.18) pluck(f * 2, t + dur / 2, 1.2, 0.06);
        t += dur;
      }
      // frame drum pattern (maqsum-like) under some phrases
      if (battleMood || phrase % 2 === 1) {
        const beat = battleMood ? 0.3 : 0.42;
        const pattern = [1, 0, 0.5, 0, 1, 0.6, 0, 0.5];
        for (let k = 0; k < 8; k++) if (pattern[k]) drum(t - 8 * beat + k * beat, pattern[k] * (battleMood ? 1.2 : 0.7));
      }
      t += 1.5 + Math.random() * 2.5;
      phrase++;
    }
  };
  schedule();
  musicTimer = window.setInterval(schedule, 900);
}

export function stopMusic() {
  if (musicTimer !== null) clearInterval(musicTimer);
  musicTimer = null;
  stopDrone();
}

export function setBattleMood(on: boolean) {
  battleMood = on;
}

export type Sfx = 'quill' | 'turn' | 'letter' | 'error' | 'war' | 'victory' | 'death' | 'celebration' | 'click';
export function sfx(kind: Sfx) {
  if (!getState().prefs.sfx) return;
  const c = ensure();
  if (!c || c.state !== 'running') return;
  const t = c.currentTime + 0.01;
  const N = (s: number) => BASE * Math.pow(2, s / 12);
  switch (kind) {
    case 'click':
    case 'quill': {
      const s = c.createBufferSource();
      s.buffer = noiseBuffer(0.2);
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3000;
      const g = c.createGain();
      g.gain.setValueAtTime(0.05, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      s.connect(hp).connect(g).connect(sfxBus!);
      s.start(t, Math.random(), 0.15);
      break;
    }
    case 'turn':
      pluck(N(12), t, 1.8, 0.2, sfxBus);
      pluck(N(19), t + 0.12, 1.8, 0.14, sfxBus);
      break;
    case 'letter':
      pluck(N(24), t, 1.4, 0.12, sfxBus);
      pluck(N(28), t + 0.15, 1.4, 0.1, sfxBus);
      pluck(N(31), t + 0.3, 1.6, 0.1, sfxBus);
      break;
    case 'error':
      pluck(N(1), t, 0.8, 0.15, sfxBus);
      break;
    case 'war':
      for (let i = 0; i < 6; i++) drum(t + i * 0.22, 1.4 - i * 0.12, sfxBus);
      pluck(N(-12), t, 3, 0.25, sfxBus);
      break;
    case 'victory':
      [0, 4, 7, 12].forEach((s, i) => pluck(N(s + 12), t + i * 0.16, 2, 0.18, sfxBus));
      drum(t, 1.2, sfxBus);
      break;
    case 'death':
      pluck(N(-12), t, 4, 0.22, sfxBus);
      pluck(N(-11), t + 0.6, 4, 0.16, sfxBus);
      break;
    case 'celebration':
      [12, 13, 16, 17, 19, 24].forEach((s, i) => pluck(N(s), t + i * 0.11, 1.6, 0.14, sfxBus));
      for (let i = 0; i < 4; i++) drum(t + i * 0.2, 0.8, sfxBus);
      break;
  }
}
