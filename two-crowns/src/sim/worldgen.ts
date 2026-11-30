// Procedural geography: Voronoi provinces over a jittered hex lattice,
// elevation from continental shape + mountain ranges + fractal noise,
// moisture from seas, mountains and latitude, rivers flowing downhill.

import { Delaunay } from 'd3-delaunay';
import { Rng, hashNoise } from './rng';
import type { Geo, Terrain } from './types';

export const MAP_W = 1600;
export const MAP_H = 1000;

export interface Cell {
  id: number;
  x: number;
  y: number;
  poly: number[];
  neighbors: number[];
  elevation: number;
  moisture: number;
  terrain: Terrain;
  river: boolean;
  coastal: boolean;
  climate: number;
}

export interface GeoResult {
  cells: Cell[];
  rivers: number[][];
  climateZones: number;
}

function smooth(t: number) {
  return t * t * (3 - 2 * t);
}

function valueNoise(seed: string, x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const a = hashNoise(seed, xi, yi);
  const b = hashNoise(seed, xi + 1, yi);
  const c = hashNoise(seed, xi, yi + 1);
  const d = hashNoise(seed, xi + 1, yi + 1);
  const u = smooth(xf);
  const v = smooth(yf);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function fbm(seed: string, x: number, y: number, oct = 4): number {
  let amp = 1;
  let freq = 1;
  let total = 0;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    total += amp * valueNoise(seed + i, x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return total / norm;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function generateGeography(seed: string, rng: Rng): GeoResult {
  // 1. jittered hex lattice
  const spacing = 66;
  const pts: [number, number][] = [];
  const rowH = spacing * 0.866;
  for (let r = 0, y = spacing * 0.45; y < MAP_H - 8; r++, y += rowH) {
    for (let x = (r % 2 ? spacing / 2 : 0) + spacing * 0.4; x < MAP_W - 8; x += spacing) {
      pts.push([x + rng.range(-0.3, 0.3) * spacing, y + rng.range(-0.3, 0.3) * rowH]);
    }
  }
  const delaunay = Delaunay.from(pts);
  const vor = delaunay.voronoi([0, 0, MAP_W, MAP_H]);

  // 2. continental shape: choose which edges are sea
  const edges = { west: rng.chance(0.75), south: rng.chance(0.8), east: rng.chance(0.7), north: rng.chance(0.25) };
  if ([edges.west, edges.south, edges.east, edges.north].filter(Boolean).length < 2) {
    edges.west = true;
    edges.south = true;
  }
  const seaBlobs: { x: number; y: number; r: number }[] = [];
  const blobCount = rng.int(1, 3);
  for (let i = 0; i < blobCount; i++) {
    const side = rng.pick(['w', 'e', 's', 'n'] as const);
    const x = side === 'w' ? rng.range(0, 250) : side === 'e' ? rng.range(MAP_W - 250, MAP_W) : rng.range(200, MAP_W - 200);
    const y = side === 'n' ? rng.range(0, 200) : side === 's' ? rng.range(MAP_H - 220, MAP_H) : rng.range(150, MAP_H - 150);
    seaBlobs.push({ x, y, r: rng.range(120, 260) });
  }
  // an inland gulf reaching into the land (like a long sea arm)
  const gulf = rng.chance(0.65)
    ? (() => {
        const fromEast = rng.chance(0.5);
        const ax = fromEast ? MAP_W : 0;
        const ay = rng.range(300, 750);
        const bx = fromEast ? MAP_W - rng.range(260, 480) : rng.range(260, 480);
        const by = ay + rng.range(-180, 180);
        return { ax, ay, bx, by, w: rng.range(45, 75) };
      })()
    : null;

  // mountain ranges
  const ranges: { pts: [number, number][]; w: number; h: number }[] = [];
  const nRanges = rng.int(2, 4);
  for (let i = 0; i < nRanges; i++) {
    let x = rng.range(250, MAP_W - 250);
    let y = rng.range(180, MAP_H - 220);
    let ang = rng.range(0, Math.PI * 2);
    const segs = rng.int(4, 7);
    const rp: [number, number][] = [[x, y]];
    for (let s = 0; s < segs; s++) {
      ang += rng.range(-0.6, 0.6);
      x += Math.cos(ang) * rng.range(70, 120);
      y += Math.sin(ang) * rng.range(70, 120);
      rp.push([x, y]);
    }
    ranges.push({ pts: rp, w: rng.range(38, 62), h: rng.range(0.32, 0.48) });
  }

  const elev = (x: number, y: number) => {
    let e = 0.47 + (fbm(seed + 'e', x / 260, y / 260, 5) - 0.5) * 0.75;
    const band = 270;
    if (edges.west) e -= 0.5 * Math.max(0, 1 - x / band) ** 1.4;
    if (edges.east) e -= 0.5 * Math.max(0, 1 - (MAP_W - x) / band) ** 1.4;
    if (edges.south) e -= 0.5 * Math.max(0, 1 - (MAP_H - y) / band) ** 1.4;
    if (edges.north) e -= 0.5 * Math.max(0, 1 - y / (band * 0.8)) ** 1.4;
    for (const b of seaBlobs) {
      const d = Math.hypot(x - b.x, y - b.y);
      if (d < b.r) e -= 0.45 * (1 - d / b.r) ** 1.2;
    }
    if (gulf) {
      const d = distToSegment(x, y, gulf.ax, gulf.ay, gulf.bx, gulf.by);
      if (d < gulf.w * 2) e -= 0.42 * Math.max(0, 1 - d / (gulf.w * 2));
    }
    for (const r of ranges) {
      let md = 1e9;
      for (let i = 0; i < r.pts.length - 1; i++) md = Math.min(md, distToSegment(x, y, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]));
      e += r.h * Math.exp(-((md / r.w) ** 2));
    }
    return e;
  };

  const cells: Cell[] = pts.map(([x, y], i) => {
    const poly = vor.cellPolygon(i);
    const flat: number[] = [];
    if (poly) for (let k = 0; k < poly.length - 1; k++) flat.push(Math.round(poly[k][0] * 10) / 10, Math.round(poly[k][1] * 10) / 10);
    return {
      id: i,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      poly: flat,
      neighbors: [...delaunay.neighbors(i)],
      elevation: elev(x, y),
      moisture: 0,
      terrain: 'plains' as Terrain,
      river: false,
      coastal: false,
      climate: 0,
    };
  });

  const SEA = 0.34;
  for (const c of cells) if (c.elevation < SEA) c.terrain = 'sea';

  // remove tiny islands (land cells with no land neighbours) & tiny lakes
  for (const c of cells) {
    const landN = c.neighbors.filter((n) => cells[n].terrain !== 'sea').length;
    if (c.terrain !== 'sea' && landN === 0) c.terrain = 'sea';
    if (c.terrain === 'sea' && landN === c.neighbors.length && c.x > 40 && c.x < MAP_W - 40 && c.y > 40 && c.y < MAP_H - 40) {
      c.terrain = 'plains';
      c.elevation = SEA + 0.02;
    }
  }
  // keep only the largest landmass + islands of size >= 3
  const comp = new Array(cells.length).fill(-1);
  const sizes: number[] = [];
  for (const c of cells) {
    if (c.terrain === 'sea' || comp[c.id] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const st = [c.id];
    comp[c.id] = id;
    while (st.length) {
      const k = st.pop()!;
      n++;
      for (const m of cells[k].neighbors) if (cells[m].terrain !== 'sea' && comp[m] < 0) {
        comp[m] = id;
        st.push(m);
      }
    }
    sizes.push(n);
  }
  for (const c of cells) if (c.terrain !== 'sea' && sizes[comp[c.id]] < 3) c.terrain = 'sea';

  for (const c of cells) {
    if (c.terrain === 'sea') continue;
    c.coastal = c.neighbors.some((n) => cells[n].terrain === 'sea');
  }

  // moisture: distance to sea (BFS steps), mountains, latitude, noise
  const seaDist = new Array(cells.length).fill(99);
  const q: number[] = [];
  for (const c of cells) if (c.terrain === 'sea') {
    seaDist[c.id] = 0;
    q.push(c.id);
  }
  while (q.length) {
    const k = q.shift()!;
    for (const m of cells[k].neighbors) if (seaDist[m] > seaDist[k] + 1) {
      seaDist[m] = seaDist[k] + 1;
      q.push(m);
    }
  }
  const northWet = rng.range(0.15, 0.35);
  for (const c of cells) {
    if (c.terrain === 'sea') continue;
    let m = (fbm(seed + 'm', c.x / 300, c.y / 300, 4) - 0.5) * 0.6 + 0.2;
    m += Math.max(0, 0.3 - (seaDist[c.id] - 1) * 0.1);
    m += northWet * Math.pow(1 - c.y / MAP_H, 1.4) * 1.3;
    m += Math.max(0, c.elevation - 0.6) * 0.7;
    c.moisture = Math.max(0, Math.min(1, m));
  }

  // rivers: from wet highlands, downhill to the sea
  const rivers: number[][] = [];
  const sources = cells
    .filter((c) => c.terrain !== 'sea' && c.elevation > 0.62 && c.moisture > 0.38)
    .sort((a, b) => b.elevation - a.elevation);
  const usedSrc: Cell[] = [];
  for (const s of sources) {
    if (rivers.length >= 7) break;
    if (usedSrc.some((u) => Math.hypot(u.x - s.x, u.y - s.y) < 260)) continue;
    const path: number[] = [s.id];
    let cur = s;
    for (let step = 0; step < 40; step++) {
      let best: Cell | null = null;
      for (const n of cur.neighbors) {
        const nc = cells[n];
        if (path.includes(n)) continue;
        if (!best || nc.elevation < best.elevation) best = nc;
      }
      if (!best) break;
      if (best.elevation >= cur.elevation) {
        // carve: allow a tiny uphill if it reaches the sea quickly
        if (best.elevation - cur.elevation > 0.05) break;
      }
      path.push(best.id);
      cur = best;
      if (best.terrain === 'sea') break;
    }
    if (path.length < 4 || cells[path[path.length - 1]].terrain !== 'sea') continue;
    usedSrc.push(s);
    for (const id of path) if (cells[id].terrain !== 'sea') cells[id].river = true;
    const line: number[] = [];
    for (let i = 0; i < path.length; i++) {
      const c = cells[path[i]];
      if (i === path.length - 1) {
        const p = cells[path[i - 1]];
        line.push(Math.round((c.x + p.x) / 2), Math.round((c.y + p.y) / 2));
      } else line.push(c.x, c.y);
    }
    rivers.push(line);
  }

  // terrain classification
  for (const c of cells) {
    if (c.terrain === 'sea') continue;
    const e = c.elevation;
    const m = c.moisture + (c.river ? 0.25 : 0);
    let t: Terrain;
    if (e > 0.8) t = 'mountains';
    else if (e > 0.64) t = 'hills';
    else if (c.river && e < 0.62) t = m > 0.85 && e < 0.42 ? 'marsh' : 'valley';
    else if (m < 0.27) t = 'desert';
    else if (m < 0.4) t = 'steppe';
    else if (m > 0.8 && e < 0.42 && c.coastal) t = 'marsh';
    else t = 'plains';
    if (t === 'desert' && hashNoise(seed, 'oasis', c.id) < 0.14) t = 'oasis';
    c.terrain = t;
  }

  // climate zones: 3x2 grid
  for (const c of cells) {
    const cx = Math.min(2, Math.floor((c.x / MAP_W) * 3));
    const cy = Math.min(1, Math.floor((c.y / MAP_H) * 2));
    c.climate = cy * 3 + cx;
  }

  return { cells, rivers, climateZones: 6 };
}

export function geoFromCells(version: string, g: GeoResult): Geo {
  return {
    version,
    width: MAP_W,
    height: MAP_H,
    cells: g.cells.map((c) => ({ id: c.id, poly: c.poly, x: c.x, y: c.y, terrain: c.terrain, river: c.river, coastal: c.coastal })),
    rivers: g.rivers,
  };
}
