// Original procedural sound, generated in the browser (nothing is sampled or
// licensed): an oud-like plucked line (Karplus–Strong) in a maqam chosen by the
// mood of the moment, a frame drum, a soft drone, an ambience bed (wind,
// market, crowd, fire, palace), announcement chimes and quiet interface ticks.
// Five independent volumes: master, music, ambience, announcements, interface.

import { getState, onPrefs } from './store';

export type Mood = 'peace' | 'court' | 'diplomacy' | 'exploration' | 'crisis' | 'war' | 'celebration' | 'loss' | 'private';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicBus: GainNode | null = null;
let ambBus: GainNode | null = null;
let notifyBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicTimer: number | null = null;
let ambTimer: number | null = null;
let droneNodes: AudioNode[] = [];
let droneGain: GainNode | null = null;
let ambNodes: AudioNode[] = [];
let mood: Mood = 'peace';
let ambKind: string | null = null;

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof window === 'undefined') return null;
  const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  const p = getState().prefs;
  master = ctx!.createGain();
  master.gain.value = p.volume;
  master.connect(ctx!.destination);
  const bus = (v: number) => {
    const g = ctx!.createGain();
    g.gain.value = v;
    g.connect(master!);
    return g;
  };
  musicBus = bus(p.musicVol ?? 0.55);
  ambBus = bus(p.ambVol ?? 0.45);
  notifyBus = bus(p.notifyVol ?? 0.8);
  sfxBus = bus(p.sfxVol ?? 0.8);
  return ctx;
}

export function setVolume(v: number) {
  if (master) master.gain.value = v;
}
// every channel follows its own volume, under the master volume
onPrefs((p) => {
  if (!ctx) return;
  const t = ctx.currentTime;
  master?.gain.setTargetAtTime(p.volume, t, 0.05);
  musicBus?.gain.setTargetAtTime(p.musicVol, t, 0.05);
  ambBus?.gain.setTargetAtTime(p.ambVol ?? 0.45, t, 0.05);
  notifyBus?.gain.setTargetAtTime(p.notifyVol ?? 0.8, t, 0.05);
  sfxBus?.gain.setTargetAtTime(p.sfxVol, t, 0.05);
  if ((p.ambVol ?? 0) <= 0 || !p.music) stopAmbience();
  else if (musicTimer !== null && !ambKind) startAmbience();
});

/** Must be called from a user gesture (browsers block autoplay). */
export function unlockAudio() {
  const c = ensure();
  if (c && c.state === 'suspended') void c.resume();
  if (getState().prefs.music) startMusic();
}

// the first touch anywhere unlocks sound (when the player wants music); a hidden page goes quiet
if (typeof window !== 'undefined') {
  const first = () => {
    window.removeEventListener('pointerdown', first);
    window.removeEventListener('keydown', first);
    unlockAudio(); // the context is allowed to run from now on; music starts only if wanted
  };
  window.addEventListener('pointerdown', first);
  window.addEventListener('keydown', first);
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.visibilityState === 'hidden') void ctx.suspend();
    else void ctx.resume();
  });
}

// ------------------------------------------------------------------ the moods
// Maqamat in semitones from the tonic (fractions are quarter tones).
const MAQAM = {
  rast: [0, 2, 3.5, 5, 7, 9, 10.5, 12],
  bayati: [0, 1.5, 3, 5, 7, 8, 10, 12],
  nahawand: [0, 2, 3, 5, 7, 8, 11, 12],
  hijaz: [0, 1, 4, 5, 7, 8, 10, 12],
  saba: [0, 1.5, 3, 4, 7, 8, 10, 12],
  ajam: [0, 2, 4, 5, 7, 9, 11, 12],
  kurd: [0, 1, 3, 5, 7, 8, 10, 12],
};
interface MoodSpec {
  maqam: number[];
  base: number; // tonic (Hz)
  durs: number[]; // note lengths (s)
  len: [number, number]; // notes per phrase
  rest: [number, number]; // silence between phrases (s)
  drum: number[] | null; // pattern (strengths) per beat, or none
  beat: number;
  drumEvery: number; // drum under one phrase in N
  drone: number; // 0..1
  bright: number; // pluck brightness (lowpass Hz)
  octave: number; // chance of an octave leap
  amb: 'wind' | 'market' | 'crowd' | 'fire' | 'palace' | 'storm';
}
const MOODS: Record<Mood, MoodSpec> = {
  peace: { maqam: MAQAM.rast, base: 146.83, durs: [0.5, 0.7, 1], len: [6, 11], rest: [2, 4.5], drum: [1, 0, 0.5, 0, 1, 0.6, 0, 0.5], beat: 0.45, drumEvery: 3, drone: 0.7, bright: 2600, octave: 0.12, amb: 'market' },
  court: { maqam: MAQAM.bayati, base: 146.83, durs: [0.6, 0.8, 1.2], len: [5, 9], rest: [2.5, 5], drum: [0.7, 0, 0, 0.4, 0.7, 0, 0.4, 0], beat: 0.55, drumEvery: 4, drone: 0.5, bright: 2200, octave: 0.08, amb: 'palace' },
  diplomacy: { maqam: MAQAM.nahawand, base: 164.81, durs: [0.55, 0.8, 1.1], len: [5, 8], rest: [3, 5], drum: null, beat: 0.5, drumEvery: 9, drone: 0.4, bright: 2400, octave: 0.15, amb: 'palace' },
  exploration: { maqam: MAQAM.hijaz, base: 146.83, durs: [0.45, 0.6, 0.9], len: [6, 12], rest: [1.5, 4], drum: [1, 0, 0.5, 0, 1, 0.6, 0, 0.5], beat: 0.42, drumEvery: 2, drone: 0.8, bright: 2700, octave: 0.15, amb: 'wind' },
  crisis: { maqam: MAQAM.saba, base: 130.81, durs: [0.7, 1, 1.4], len: [4, 7], rest: [2.5, 4], drum: [1, 0, 0, 0, 0.6, 0, 0, 0], beat: 0.6, drumEvery: 2, drone: 1, bright: 1800, octave: 0.05, amb: 'storm' },
  war: { maqam: MAQAM.hijaz, base: 130.81, durs: [0.26, 0.3, 0.4], len: [8, 14], rest: [0.8, 2], drum: [1.2, 0, 0.8, 0.5, 1.2, 0.8, 0, 0.8], beat: 0.3, drumEvery: 1, drone: 0.9, bright: 3000, octave: 0.1, amb: 'wind' },
  celebration: { maqam: MAQAM.ajam, base: 174.61, durs: [0.22, 0.3, 0.45], len: [8, 14], rest: [0.6, 1.6], drum: [1, 0.4, 0.6, 0.4, 1, 0.6, 0.8, 0.4], beat: 0.26, drumEvery: 1, drone: 0.3, bright: 3200, octave: 0.25, amb: 'crowd' },
  loss: { maqam: MAQAM.saba, base: 110, durs: [1, 1.4, 2], len: [3, 6], rest: [3.5, 6], drum: null, beat: 0.8, drumEvery: 9, drone: 0.8, bright: 1500, octave: 0, amb: 'wind' },
  private: { maqam: MAQAM.kurd, base: 196, durs: [0.7, 1, 1.3], len: [4, 7], rest: [3, 6], drum: null, beat: 0.6, drumEvery: 9, drone: 0.25, bright: 2000, octave: 0.2, amb: 'fire' },
};

export function currentMood() {
  return mood;
}

/** Change the musical mood; the drone and ambience follow smoothly. */
export function setMood(m: Mood) {
  if (!MOODS[m] || m === mood) return;
  mood = m;
  if (ctx && musicTimer !== null) {
    startDrone();
    if (ambKind && ambKind !== MOODS[m].amb) startAmbience();
  }
}

/** War music while a crown we care about is at war, otherwise the peace of the realm. */
export function setBattleMood(on: boolean) {
  if (on) setMood('war');
  else if (mood === 'war') setMood('peace');
}

/** A mood that fits what the crown is looking at and what is happening (no state is changed). */
export function moodFor(v: any, screen: string): Mood {
  if (!v) return 'peace';
  if (v.me?.defeated) return 'loss';
  const atWar = (v.wars ?? []).some((w: any) => w.mySide);
  if (atWar && (screen === 'map' || screen === 'military' || screen === 'dashboard' || screen === 'story')) return 'war';
  const own = (v.provinces ?? []).filter((p: any) => p.owner === v.me?.faction);
  const crisis = own.some((p: any) => p.famine || p.rebels || p.siege) || (v.decisions ?? []).some((d: any) => d.urgent);
  if (screen === 'letters' || screen === 'palace') return 'private';
  if (screen === 'diplomacy') return 'diplomacy';
  if (screen === 'council' || screen === 'audience' || screen === 'crises' || screen === 'intel') return crisis ? 'crisis' : 'court';
  if (screen === 'map') return atWar ? 'war' : 'exploration';
  if (crisis) return 'crisis';
  if (atWar) return 'war';
  const lastFestive = (v.chronicle ?? []).slice(-6).some((n: any) => n.cinematic === 'celebration' || n.type === 'activity.done' || n.type === 'custom.completed');
  return lastFestive ? 'celebration' : 'peace';
}

// ------------------------------------------------------------------ voices

function pluck(freq: number, when: number, dur = 1.6, gain = 0.25, bus: GainNode | null = musicBus, bright = 2600) {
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
  lp.frequency.value = bright;
  src.connect(lp).connect(g).connect(bus!);
  src.start(when);
}

function drum(when: number, strength = 1, bus: GainNode | null = musicBus, low = false) {
  const c = ctx!;
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(low ? 80 : 110, when);
  o.frequency.exponentialRampToValueAtTime(low ? 38 : 48, when + 0.25);
  const g = c.createGain();
  g.gain.setValueAtTime(0.3 * strength, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + (low ? 0.7 : 0.45));
  o.connect(g).connect(bus!);
  o.start(when);
  o.stop(when + 0.8);
  const s = c.createBufferSource();
  s.buffer = noiseBuffer(0.12);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800;
  const g2 = c.createGain();
  g2.gain.setValueAtTime(0.07 * strength, when);
  g2.gain.exponentialRampToValueAtTime(0.001, when + 0.1);
  s.connect(bp).connect(g2).connect(bus!);
  s.start(when, Math.random() * 1.5, 0.12);
}

function chime(freq: number, when: number, gain: number, bus: GainNode | null) {
  const c = ctx!;
  for (const [mult, amp] of [[1, 1], [2.76, 0.4], [5.4, 0.18]] as const) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq * mult;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(gain * amp, when + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 1.8 / mult + 0.3);
    o.connect(g).connect(bus!);
    o.start(when);
    o.stop(when + 2.2);
  }
}

let noiseCache: AudioBuffer | null = null;
function noiseBuffer(sec: number) {
  const c = ctx!;
  if (noiseCache && noiseCache.duration >= sec) return noiseCache;
  const len = Math.round(c.sampleRate * Math.max(sec, 3));
  const b = c.createBuffer(1, len, c.sampleRate);
  const d = b.getChannelData(0);
  // gently pinked noise: warmer than white
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = 0.97 * last + 0.03 * w;
    d[i] = w * 0.5 + last * 4;
  }
  noiseCache = b;
  return b;
}

function startDrone() {
  const c = ctx!;
  const spec = MOODS[mood];
  const old = droneNodes;
  const oldGain = droneGain;
  droneNodes = [];
  // fade the old drone out, the new one in
  if (oldGain) {
    oldGain.gain.setTargetAtTime(0.0001, c.currentTime, 0.6);
    window.setTimeout(() => {
      for (const n of old) {
        try {
          (n as any).stop?.();
          n.disconnect();
        } catch {}
      }
    }, 2500);
  }
  const g = c.createGain();
  g.gain.value = 0.0001;
  g.gain.setTargetAtTime(0.045 * spec.drone, c.currentTime, 0.8);
  g.connect(musicBus!);
  droneGain = g;
  for (const [f, det] of [
    [spec.base / 2, -4],
    [spec.base / 2, 5],
    [(spec.base / 2) * 1.5, 2],
  ]) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.detune.value = det;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    o.connect(lp).connect(g);
    o.start();
    droneNodes.push(o, lp);
  }
  droneNodes.push(g);
}
function stopDrone() {
  for (const n of droneNodes) {
    try {
      (n as any).stop?.();
      n.disconnect();
    } catch {}
  }
  droneNodes = [];
  droneGain = null;
}

// ------------------------------------------------------------------ ambience

function startAmbience() {
  const c = ensure();
  if (!c) return;
  stopAmbience();
  const p = getState().prefs;
  if (!p.music || (p.ambVol ?? 0) <= 0) return;
  const kind = MOODS[mood].amb;
  ambKind = kind;
  // a steady, very soft bed
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(3);
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = kind === 'fire' ? 'lowpass' : 'bandpass';
  bp.frequency.value = kind === 'wind' || kind === 'storm' ? 480 : kind === 'market' || kind === 'crowd' ? 900 : kind === 'palace' ? 300 : 600;
  bp.Q.value = 0.5;
  const g = c.createGain();
  g.gain.value = kind === 'storm' ? 0.06 : kind === 'crowd' ? 0.05 : kind === 'palace' ? 0.015 : 0.03;
  const lfo = c.createOscillator();
  lfo.frequency.value = kind === 'storm' ? 0.13 : 0.06;
  const lg = c.createGain();
  lg.gain.value = kind === 'wind' || kind === 'storm' ? 320 : 120;
  lfo.connect(lg).connect(bp.frequency);
  src.connect(bp).connect(g).connect(ambBus!);
  src.start();
  lfo.start();
  ambNodes.push(src, lfo, g, bp, lg);
  // occasional grains: voices in the market, a crackle of fire, a far bell in the palace
  ambTimer = window.setInterval(() => {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + Math.random() * 0.8;
    if (kind === 'market' || kind === 'crowd') {
      const n = kind === 'crowd' ? 3 : 1;
      for (let i = 0; i < n; i++) murmur(t + i * 0.3, kind === 'crowd' ? 0.04 : 0.025);
    } else if (kind === 'fire') {
      for (let i = 0; i < 3; i++) crackle(t + Math.random() * 0.9);
    } else if (kind === 'palace' && Math.random() < 0.25) {
      chime(MOODS[mood].base * 4, t, 0.01, ambBus);
    }
  }, 1300);
}
function stopAmbience() {
  if (ambTimer !== null) clearInterval(ambTimer);
  ambTimer = null;
  for (const n of ambNodes) {
    try {
      (n as any).stop?.();
      n.disconnect();
    } catch {}
  }
  ambNodes = [];
  ambKind = null;
}
function murmur(when: number, gain: number) {
  const c = ctx!;
  const s = c.createBufferSource();
  s.buffer = noiseBuffer(1);
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 500 + Math.random() * 700; // a vowel-like formant
  f.Q.value = 6;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(gain, when + 0.08);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.4 + Math.random() * 0.3);
  s.connect(f).connect(g).connect(ambBus!);
  s.start(when, Math.random() * 2, 0.8);
}
function crackle(when: number) {
  const c = ctx!;
  const s = c.createBufferSource();
  s.buffer = noiseBuffer(1);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 2500;
  const g = c.createGain();
  g.gain.setValueAtTime(0.03, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.03);
  s.connect(hp).connect(g).connect(ambBus!);
  s.start(when, Math.random() * 2, 0.04);
}

// ------------------------------------------------------------------ music

export function startMusic() {
  const c = ensure();
  if (!c || musicTimer !== null) return;
  startDrone();
  startAmbience();
  let t = c.currentTime + 0.2;
  let phrase = 0;
  const schedule = () => {
    if (!ctx) return;
    while (t < ctx.currentTime + 2.5) {
      const spec = MOODS[mood];
      const N = (semis: number) => spec.base * Math.pow(2, semis / 12);
      // a taqsim-like phrase: stepwise motion, leaps now and then, cadence on the tonic
      const len = spec.len[0] + Math.floor(Math.random() * (spec.len[1] - spec.len[0] + 1));
      let deg = phrase % 3 === 0 ? 4 : Math.floor(Math.random() * 5);
      const start = t;
      for (let i = 0; i < len; i++) {
        deg = Math.max(0, Math.min(spec.maqam.length - 1, deg + (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.8 ? 1 : 2)));
        if (i === len - 1) deg = 0;
        const semis = spec.maqam[deg] + (Math.random() < spec.octave ? 12 : 0);
        const dur = spec.durs[Math.floor(Math.random() * spec.durs.length)];
        pluck(N(semis), t, 2.2, 0.14 + Math.random() * 0.05, musicBus, spec.bright);
        if (Math.random() < 0.15) pluck(N(semis) * 2, t + dur / 2, 1.2, 0.05, musicBus, spec.bright);
        t += dur;
      }
      if (spec.drum && phrase % spec.drumEvery === 0) {
        for (let at = start, k = 0; at < t; at += spec.beat, k++) {
          const s = spec.drum[k % spec.drum.length];
          if (s) drum(at, s * 0.75, musicBus, mood === 'crisis');
        }
      }
      t += spec.rest[0] + Math.random() * (spec.rest[1] - spec.rest[0]);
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
  stopAmbience();
}

// ------------------------------------------------------------------ effects

export type Sfx = 'quill' | 'turn' | 'letter' | 'error' | 'war' | 'victory' | 'death' | 'celebration' | 'click' | 'chime' | 'reveal';
const INTERFACE = new Set<Sfx>(['click', 'quill', 'error']);

/** Interface ticks go to the interface channel; announcements to the announcements channel. */
export function sfx(kind: Sfx) {
  const p = getState().prefs;
  const ui = INTERFACE.has(kind);
  if (ui ? !p.sfx : (p.notifyVol ?? 0.8) <= 0) return;
  const c = ensure();
  if (!c || c.state !== 'running') return;
  const bus = ui ? sfxBus : notifyBus;
  const t = c.currentTime + 0.01;
  const BASE = 146.83;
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
      g.gain.setValueAtTime(kind === 'click' ? 0.03 : 0.05, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      s.connect(hp).connect(g).connect(bus!);
      s.start(t, Math.random(), 0.12);
      break;
    }
    case 'error':
      pluck(N(1), t, 0.8, 0.12, bus);
      break;
    case 'turn':
      pluck(N(12), t, 1.8, 0.18, bus);
      pluck(N(19), t + 0.12, 1.8, 0.12, bus);
      break;
    case 'letter':
      pluck(N(24), t, 1.4, 0.11, bus);
      pluck(N(28), t + 0.15, 1.4, 0.09, bus);
      pluck(N(31), t + 0.3, 1.6, 0.09, bus);
      break;
    case 'chime':
      chime(N(24), t, 0.05, bus);
      chime(N(31), t + 0.18, 0.035, bus);
      break;
    case 'reveal':
      pluck(N(-12), t, 2.4, 0.16, bus);
      chime(N(25), t + 0.35, 0.03, bus);
      break;
    case 'war':
      for (let i = 0; i < 6; i++) drum(t + i * 0.22, 1.3 - i * 0.12, bus);
      pluck(N(-12), t, 3, 0.22, bus);
      break;
    case 'victory':
      [0, 4, 7, 12].forEach((s, i) => pluck(N(s + 12), t + i * 0.16, 2, 0.16, bus));
      drum(t, 1.1, bus);
      break;
    case 'death':
      pluck(N(-12), t, 4, 0.2, bus);
      pluck(N(-11), t + 0.6, 4, 0.14, bus);
      break;
    case 'celebration':
      [12, 13, 16, 17, 19, 24].forEach((s, i) => pluck(N(s), t + i * 0.11, 1.6, 0.12, bus));
      for (let i = 0; i < 4; i++) drum(t + i * 0.2, 0.7, bus);
      break;
  }
}

/** The sound that announces a historical moment on the stage. */
export function cue(kind: string, grave = false) {
  if (grave) return sfx(kind === 'warDeclaration' ? 'war' : 'death');
  switch (kind) {
    case 'warDeclaration':
    case 'defeat':
      return sfx('war');
    case 'death':
    case 'dynastyCollapse':
    case 'capitalFall':
      return sfx('death');
    case 'victory':
    case 'ambition':
    case 'legacy':
      return sfx('victory');
    case 'mystery':
      return sfx('reveal');
    case 'inauguration':
    case 'activity':
    case 'celebration':
    case 'union':
    case 'coronation':
    case 'restoration':
      return sfx('celebration');
    default:
      return sfx('chime');
  }
}
