// Deterministic, seedable random number generation.
// The authoritative RNG state lives inside GameState so that a campaign replays
// identically from any snapshot. View-building code never consumes this state;
// it uses the stateless `hashNoise` helpers instead.

export type RngState = [number, number, number, number];

export function seedFromString(s: string): RngState {
  // xmur3 string hash -> four 32-bit seeds
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const out: number[] = [];
  for (let k = 0; k < 4; k++) {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    out.push(h >>> 0);
  }
  return out as RngState;
}

export class Rng {
  s: RngState;
  constructor(state: RngState) {
    this.s = [state[0] >>> 0, state[1] >>> 0, state[2] >>> 0, state[3] >>> 0];
    if ((this.s[0] | this.s[1] | this.s[2] | this.s[3]) === 0) this.s[0] = 0x9e3779b9;
  }
  static fromSeed(seed: string): Rng {
    const r = new Rng(seedFromString(seed));
    for (let i = 0; i < 16; i++) r.next();
    return r;
  }
  /** sfc32 */
  next(): number {
    let [a, b, c, d] = this.s;
    const t = (((a + b) >>> 0) + d) >>> 0;
    d = (d + 1) >>> 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) >>> 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) >>> 0;
    this.s = [a >>> 0, b >>> 0, c >>> 0, d];
    return t >>> 0;
  }
  float(): number {
    return this.next() / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.float();
  }
  int(a: number, b: number): number {
    // inclusive
    return a + Math.floor(this.float() * (b - a + 1));
  }
  chance(p: number): boolean {
    return this.float() < p;
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.float() * arr.length)];
  }
  normal(mean = 0, sd = 1): number {
    // Box-Muller (one value)
    let u = 0;
    while (u === 0) u = this.float();
    const v = this.float();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  weighted<T>(items: readonly T[], weight: (t: T) => number): T | undefined {
    let total = 0;
    for (const it of items) total += Math.max(0, weight(it));
    if (total <= 0) return undefined;
    let r = this.float() * total;
    for (const it of items) {
      const w = Math.max(0, weight(it));
      if (r < w) return it;
      r -= w;
    }
    return items[items.length - 1];
  }
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.float() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  /** Poisson-distributed count (small lambda). */
  poisson(lambda: number): number {
    const L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= this.float();
    } while (p > L && k < 1000);
    return k - 1;
  }
  fork(label: string): Rng {
    const base = seedFromString(label + ':' + this.s.join(','));
    return new Rng(base);
  }
}

/** Stateless deterministic noise in [0,1) from integer/string keys. */
export function hashNoise(...keys: (number | string)[]): number {
  let h = 2166136261 >>> 0;
  for (const k of keys) {
    const s = typeof k === 'number' ? String(Math.round(k * 1000) / 1000) : k;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= 0x2c;
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Stateless approx-normal noise (sum of 3 uniforms, sd≈1). */
export function hashNormal(...keys: (number | string)[]): number {
  const a = hashNoise(...keys, 'a');
  const b = hashNoise(...keys, 'b');
  const c = hashNoise(...keys, 'c');
  return (a + b + c - 1.5) * 2;
}
