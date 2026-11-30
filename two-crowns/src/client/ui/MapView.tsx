// The living map: provinces, borders, rivers, trade routes, settlements, armies.
// Every colour comes from the simulation (through the player's fog of war).

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Geo } from '../../sim/types';
import type { PlayerView, ProvView } from '../../sim/view';
import { compact, num } from '../format';

export type MapMode = 'political' | 'military' | 'economy' | 'population' | 'diplomacy' | 'stability' | 'food' | 'history';

export const MODE_AR: [MapMode, string][] = [
  ['political', 'السياسة'],
  ['military', 'العسكر'],
  ['economy', 'الاقتصاد'],
  ['population', 'السكان'],
  ['diplomacy', 'العلاقات'],
  ['stability', 'الاستقرار'],
  ['food', 'الغذاء'],
  ['history', 'التاريخ'],
];

const TERRAIN_FILL: Record<string, string> = {
  plains: '#cdb98b',
  valley: '#a9b57a',
  desert: '#e3c88f',
  steppe: '#c9b17c',
  hills: '#b39a6c',
  mountains: '#8f7d66',
  oasis: '#9fb37a',
  marsh: '#8fa58a',
  sea: '#20384a',
};

function lerpColor(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const c = pa.map((x, i) => Math.round(x + (pb[i] - x) * Math.max(0, Math.min(1, t))));
  return `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}
function scale3(t: number, lo: string, mid: string, hi: string) {
  return t < 0.5 ? lerpColor(lo, mid, t * 2) : lerpColor(mid, hi, (t - 0.5) * 2);
}

interface GeoCache {
  paths: string[];
  edges: { a: number; b: number; d: string }[]; // shared edges between two cells
  coast: string;
  rivers: string[];
}

function buildGeo(geo: Geo): GeoCache {
  const paths: string[] = [];
  const edgeMap = new Map<string, { cells: number[]; x1: number; y1: number; x2: number; y2: number }>();
  for (const c of geo.cells) {
    const p = c.poly;
    let d = '';
    for (let i = 0; i < p.length; i += 2) d += (i ? 'L' : 'M') + p[i] + ',' + p[i + 1];
    paths[c.id] = d + 'Z';
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const x1 = p[i * 2], y1 = p[i * 2 + 1];
      const x2 = p[((i + 1) % n) * 2], y2 = p[((i + 1) % n) * 2 + 1];
      const k1 = `${Math.round(x1)},${Math.round(y1)}`;
      const k2 = `${Math.round(x2)},${Math.round(y2)}`;
      const key = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1;
      const e = edgeMap.get(key);
      if (e) e.cells.push(c.id);
      else edgeMap.set(key, { cells: [c.id], x1, y1, x2, y2 });
    }
  }
  const edges: GeoCache['edges'] = [];
  let coast = '';
  for (const e of edgeMap.values()) {
    if (e.cells.length !== 2) continue;
    const [a, b] = e.cells;
    const seaA = geo.cells[a].terrain === 'sea';
    const seaB = geo.cells[b].terrain === 'sea';
    const d = `M${e.x1},${e.y1}L${e.x2},${e.y2}`;
    if (seaA !== seaB) coast += d;
    else if (!seaA) edges.push({ a, b, d });
  }
  const rivers = geo.rivers.map((r) => {
    let d = `M${r[0]},${r[1]}`;
    for (let i = 2; i < r.length - 2; i += 2) {
      const mx = (r[i] + r[i + 2]) / 2;
      const my = (r[i + 1] + r[i + 3]) / 2;
      d += `Q${r[i]},${r[i + 1]} ${mx},${my}`;
    }
    d += `L${r[r.length - 2]},${r[r.length - 1]}`;
    return d;
  });
  return { paths, edges, coast, rivers };
}

const geoCaches = new WeakMap<Geo, GeoCache>();
function geoCache(geo: Geo) {
  let c = geoCaches.get(geo);
  if (!c) {
    c = buildGeo(geo);
    geoCaches.set(geo, c);
  }
  return c;
}

export function ownerAt(p: ProvView, day: number): number {
  let o = p.hist.length ? p.hist[0].owner : p.owner;
  for (const h of p.hist) if (h.day <= day) o = h.owner;
  return o;
}

function provinceFill(p: ProvView | undefined, terrain: string, v: PlayerView, mode: MapMode, histDay: number): { fill: string; opacity: number } {
  if (terrain === 'sea' || !p) return { fill: TERRAIN_FILL.sea, opacity: 1 };
  const me = v.me.faction;
  const fac = (id: number) => v.factions[id];
  switch (mode) {
    case 'political': {
      if (p.owner < 0) return { fill: '#d8c8a0', opacity: 0.25 };
      return { fill: fac(p.owner)?.color ?? '#777', opacity: p.owner === me ? 0.72 : 0.55 };
    }
    case 'history': {
      const o = ownerAt(p, histDay);
      if (o < 0) return { fill: '#d8c8a0', opacity: 0.25 };
      return { fill: fac(o)?.color ?? '#777', opacity: 0.62 };
    }
    case 'diplomacy': {
      if (p.owner < 0) return { fill: '#d8c8a0', opacity: 0.2 };
      if (p.owner === me) return { fill: '#e8c97a', opacity: 0.6 };
      if (p.owner === v.partner.faction) return { fill: '#b25a73', opacity: 0.6 };
      const f = fac(p.owner);
      if (f.atWar) return { fill: '#7a1a12', opacity: 0.75 };
      const t = (f.opinionOfThem + 100) / 200;
      return { fill: scale3(t, '#9a3324', '#8a7a5a', '#3f7a52'), opacity: 0.6 };
    }
    case 'stability': {
      if (p.unrestEst === null) return { fill: '#555', opacity: 0.35 };
      return { fill: scale3(p.unrestEst / 100, '#3f7a52', '#b49a3a', '#9a2a1a'), opacity: 0.7 };
    }
    case 'food': {
      if (p.famine) return { fill: '#8a1f14', opacity: 0.8 };
      if (p.foodMonths === null) return { fill: '#555', opacity: 0.35 };
      return { fill: scale3(Math.min(1, p.foodMonths / 8), '#a0502a', '#b49a3a', '#3f7a52'), opacity: 0.7 };
    }
    case 'economy': {
      if (p.prosperity === null) return { fill: '#555', opacity: 0.35 };
      return { fill: scale3(p.prosperity / 100, '#5a4632', '#b48a33', '#f2d27a'), opacity: 0.75 };
    }
    case 'population': {
      const t = Math.min(1, Math.sqrt(p.popEst / 260000));
      return { fill: scale3(t, '#3a3022', '#8a6a3a', '#f0c870'), opacity: 0.78 };
    }
    case 'military': {
      const mine = v.armies.filter((a) => a.location === p.id && a.faction === me).reduce((x, a) => x + a.size, 0);
      const foe = v.armies.filter((a) => a.location === p.id && a.faction !== me && (v.factions[a.faction]?.atWar ?? false)).reduce((x, a) => x + a.size, 0);
      const other = v.armies.filter((a) => a.location === p.id && a.faction !== me).reduce((x, a) => x + a.size, 0);
      if (foe) return { fill: '#9a2a1a', opacity: 0.4 + Math.min(0.45, foe / 20000) };
      if (mine) return { fill: '#3f7a52', opacity: 0.4 + Math.min(0.45, mine / 20000) };
      if (other) return { fill: '#7a6a4a', opacity: 0.35 };
      return { fill: '#2a2118', opacity: 0.15 + (p.walls * 0.08) };
    }
  }
}

const Layers = memo(function Layers({ geo, v, mode, histDay, selected }: { geo: Geo; v: PlayerView; mode: MapMode; histDay: number; selected: number | null }) {
  const gc = geoCache(geo);
  const byId = useMemo(() => {
    const m = new Map<number, ProvView>();
    for (const p of v.provinces) m.set(p.id, p);
    return m;
  }, [v]);
  const ownerOf = (id: number) => {
    const p = byId.get(id);
    if (!p) return -2;
    return mode === 'history' ? ownerAt(p, histDay) : p.owner;
  };
  let borders = '';
  let realmBorders = '';
  for (const e of gc.edges) {
    const oa = ownerOf(e.a);
    const ob = ownerOf(e.b);
    if (oa !== ob) realmBorders += e.d;
    else borders += e.d;
  }
  const routes = v.tradeRoutes.map((r) => {
    const pts = r.path.map((id) => geo.cells[id]).filter(Boolean);
    let d = '';
    pts.forEach((c, i) => (d += (i ? 'L' : 'M') + c.x + ',' + c.y));
    return { d, disrupted: r.disrupted, id: r.id };
  });
  return (
    <g>
      {/* terrain base */}
      {geo.cells.map((c) => (
        <path key={c.id} d={gc.paths[c.id]} fill={TERRAIN_FILL[c.terrain]} />
      ))}
      <path d={gc.coast} stroke="#e9dcc0" strokeOpacity=".5" strokeWidth="2.4" fill="none" />
      {/* overlay */}
      {geo.cells.map((c) => {
        if (c.terrain === 'sea') return null;
        const p = byId.get(c.id);
        const { fill, opacity } = provinceFill(p, c.terrain, v, mode, histDay);
        const occupied = p && p.controller !== p.owner && p.controller >= 0 && mode === 'political';
        return (
          <g key={c.id}>
            <path d={gc.paths[c.id]} fill={fill} fillOpacity={opacity} data-id={c.id} />
            {occupied && <path d={gc.paths[c.id]} fill="url(#hatch)" fillOpacity=".8" style={{ pointerEvents: 'none' }} />}
            {p?.rebels && mode !== 'history' && <path d={gc.paths[c.id]} fill="url(#rebel)" style={{ pointerEvents: 'none' }} />}
          </g>
        );
      })}
      {/* terrain glyphs */}
      {geo.cells.map((c) => {
        const x = c.x;
        const y = c.y;
        if (c.terrain === 'mountains')
          return <path key={c.id} d={`M${x - 14},${y + 8}L${x - 5},${y - 9}L${x + 2},${y + 2}L${x + 7},${y - 5}L${x + 15},${y + 8}`} stroke="#4a3b2a" strokeWidth="1.6" fill="rgba(240,230,210,.25)" style={{ pointerEvents: 'none' }} />;
        if (c.terrain === 'hills') return <path key={c.id} d={`M${x - 12},${y + 5}Q${x - 6},${y - 5} ${x},${y + 5}Q${x + 6},${y - 5} ${x + 12},${y + 5}`} stroke="#5a4a36" strokeWidth="1.4" fill="none" style={{ pointerEvents: 'none' }} />;
        if (c.terrain === 'oasis') return <g key={c.id} style={{ pointerEvents: 'none' }} stroke="#3f5a2a" strokeWidth="1.6" fill="none"><path d={`M${x},${y + 8}L${x},${y - 4}M${x},${y - 4}Q${x - 7},${y - 8} ${x - 10},${y - 2}M${x},${y - 4}Q${x + 7},${y - 8} ${x + 10},${y - 2}`} /></g>;
        if (c.terrain === 'marsh') return <path key={c.id} d={`M${x - 10},${y}h6M${x + 2},${y}h8M${x - 6},${y + 5}h10`} stroke="#3e5a52" strokeWidth="1.4" style={{ pointerEvents: 'none' }} />;
        if (c.terrain === 'desert') return <g key={c.id} fill="#a88a58" style={{ pointerEvents: 'none' }}><circle cx={x - 8} cy={y + 3} r="1.1" /><circle cx={x + 4} cy={y - 4} r="1.1" /><circle cx={x + 9} cy={y + 5} r="1.1" /><circle cx={x - 2} cy={y + 8} r="1.1" /></g>;
        return null;
      })}
      {gc.rivers.map((d, i) => (
        <path key={i} d={d} stroke="#4f86a3" strokeWidth="3.2" fill="none" strokeLinecap="round" opacity=".9" style={{ pointerEvents: 'none' }} />
      ))}
      <path d={borders} stroke="rgba(40,28,14,.22)" strokeWidth=".8" fill="none" style={{ pointerEvents: 'none' }} />
      <path d={realmBorders} stroke="#1b130a" strokeWidth="2.6" fill="none" strokeLinecap="round" style={{ pointerEvents: 'none' }} />
      <path d={realmBorders} stroke="#e8c97a" strokeOpacity=".28" strokeWidth=".9" fill="none" style={{ pointerEvents: 'none' }} />
      {(mode === 'economy' || mode === 'political') &&
        routes.map((r) => <path key={r.id} d={r.d} stroke={r.disrupted ? '#c9644f' : '#f2d27a'} strokeOpacity={r.disrupted ? 0.7 : 0.55} strokeWidth="1.6" strokeDasharray="5 5" fill="none" style={{ pointerEvents: 'none' }} />)}
      {selected !== null && geo.cells[selected] && <path d={gc.paths[selected]} fill="none" stroke="#f6e2a0" strokeWidth="3.2" style={{ pointerEvents: 'none' }} />}
    </g>
  );
});

export function MapView({ geo, v, mode, histDay, selected, onSelect, focus }: { geo: Geo; v: PlayerView; mode: MapMode; histDay: number; selected: number | null; onSelect: (id: number) => void; focus?: number | null }) {
  const wrap = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [vb, setVb] = useState(() => {
    const cap = geo.cells[v.realm.capital] ?? { x: geo.width / 2, y: geo.height / 2 };
    const w = 760;
    const h = 620;
    return { x: cap.x - w / 2, y: cap.y - h / 2, w, h };
  });
  const [px, setPx] = useState(400);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPx(el.clientWidth || 400));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (focus === null || focus === undefined) return;
    const c = geo.cells[focus];
    if (c) setVb((b) => ({ ...b, x: c.x - b.w / 2, y: c.y - b.h / 2 }));
  }, [focus, geo]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const last = useRef<{ dist: number; cx: number; cy: number } | null>(null);

  const clampVb = (b: typeof vb) => {
    const w = Math.max(180, Math.min(geo.width * 1.1, b.w));
    const h = (w * b.h) / b.w;
    return { x: Math.max(-200, Math.min(geo.width - w + 200, b.x)), y: Math.max(-200, Math.min(geo.height - h + 200, b.y)), w, h };
  };
  const zoomAt = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      setVb((b) => {
        const el = wrap.current!;
        const rect = el.getBoundingClientRect();
        const fx = cx !== undefined ? (cx - rect.left) / rect.width : 0.5;
        const fy = cy !== undefined ? (cy - rect.top) / rect.height : 0.5;
        const nw = b.w * factor;
        const nh = b.h * factor;
        return clampVb({ x: b.x + (b.w - nw) * fx, y: b.y + (b.h - nh) * fy, w: nw, h: nh });
      });
    },
    [geo],
  );
  // keep aspect ratio in sync with the container
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ratio = el.clientHeight / Math.max(1, el.clientWidth);
    setVb((b) => ({ ...b, h: b.w * ratio }));
  }, [px]);

  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = 0;
    last.current = null;
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const rect = wrap.current!.getBoundingClientRect();
    if (pointers.current.size === 1) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      moved.current += Math.abs(dx) + Math.abs(dy);
      setVb((b) => clampVb({ ...b, x: b.x - (dx * b.w) / rect.width, y: b.y - (dy * b.h) / rect.height }));
    } else if (pointers.current.size === 2) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a, b2] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b2.x, a.y - b2.y);
      const cx = (a.x + b2.x) / 2;
      const cy = (a.y + b2.y) / 2;
      if (last.current) zoomAt(last.current.dist / dist, cx, cy);
      last.current = { dist, cx, cy };
      moved.current += 10;
      return;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) last.current = null;
    if (moved.current < 8) {
      // Voronoi cells: the nearest province centre is the province under the finger
      const svg = svgRef.current;
      const ctm = svg?.getScreenCTM();
      if (!svg || !ctm) return;
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      let best = -1;
      let bd = Infinity;
      for (const c of geo.cells) {
        const d = (c.x - pt.x) ** 2 + (c.y - pt.y) ** 2;
        if (d < bd) {
          bd = d;
          best = c.id;
        }
      }
      if (best >= 0 && geo.cells[best].terrain !== 'sea') onSelect(best);
    }
  };
  const unit = vb.w / Math.max(1, px); // map units per screen pixel
  const fs = 12.5 * unit;
  const showCities = unit < 1.15;
  const showTowns = unit < 0.6;
  const capitals = v.factions.filter((f) => f.alive).map((f) => f.capital);
  const armiesByLoc = useMemo(() => {
    const m = new Map<number, PlayerView['armies']>();
    for (const a of v.armies) {
      const arr = m.get(a.location) ?? [];
      arr.push(a);
      m.set(a.location, arr);
    }
    return m;
  }, [v]);

  return (
    <div className="mapwrap" ref={wrap} onWheel={(e) => zoomAt(e.deltaY > 0 ? 1.12 : 0.89, e.clientX, e.clientY)}>
      <svg ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} preserveAspectRatio="xMidYMid slice" role="img" aria-label="خريطة العالم">
        <defs>
          <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="3" height="8" fill="#1b130a" fillOpacity=".45" />
          </pattern>
          <pattern id="rebel" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
            <rect width="2" height="10" fill="#c9644f" fillOpacity=".6" />
          </pattern>
          <radialGradient id="vignette" cx="50%" cy="50%" r="75%">
            <stop offset="60%" stopColor="#000" stopOpacity="0" />
            <stop offset="100%" stopColor="#000" stopOpacity=".35" />
          </radialGradient>
        </defs>
        <rect x={-400} y={-400} width={geo.width + 800} height={geo.height + 800} fill="#20384a" />
        <Layers geo={geo} v={v} mode={mode} histDay={histDay} selected={selected} />
        {/* movement paths of our armies */}
        {v.armies.filter((a) => a.mine && a.path && a.path.length).map((a) => {
          let d = `M${geo.cells[a.location].x},${geo.cells[a.location].y}`;
          for (const pid of a.path!) d += `L${geo.cells[pid].x},${geo.cells[pid].y}`;
          return <path key={a.id} d={d} stroke="#f6e2a0" strokeWidth={2.2 * unit * 1.2} strokeDasharray={`${6 * unit} ${4 * unit}`} fill="none" markerEnd="" style={{ pointerEvents: 'none' }} />;
        })}
        {/* settlements & labels */}
        {v.provinces.map((p) => {
          const isCap = capitals.includes(p.id) && p.kind === 'capital';
          if (!isCap && !(showCities && p.kind === 'city') && !(showTowns && p.kind === 'town')) return null;
          const c = geo.cells[p.id];
          return (
            <g key={p.id} style={{ pointerEvents: 'none' }}>
              {isCap ? (
                <path d={`M${c.x - 6 * unit},${c.y + 3 * unit}L${c.x - 7 * unit},${c.y - 5 * unit}L${c.x - 2.5 * unit},${c.y - 1 * unit}L${c.x},${c.y - 7 * unit}L${c.x + 2.5 * unit},${c.y - 1 * unit}L${c.x + 7 * unit},${c.y - 5 * unit}L${c.x + 6 * unit},${c.y + 3 * unit}Z`} fill="#e8c97a" stroke="#3a2a12" strokeWidth={unit} />
              ) : (
                <circle cx={c.x} cy={c.y} r={(p.kind === 'city' ? 3.2 : 2.2) * unit} fill="#f3e6c8" stroke="#2b1f12" strokeWidth={unit * 0.8} />
              )}
              <text x={c.x} y={c.y + (isCap ? 16 : 13) * unit} textAnchor="middle" fontSize={isCap ? fs * 1.15 : fs * 0.92} className={`prov-label ${isCap ? 'cap' : ''}`}>
                {p.town}
              </text>
            </g>
          );
        })}
        {/* armies */}
        {[...armiesByLoc.entries()].map(([loc, list]) => {
          const c = geo.cells[loc];
          if (!c) return null;
          return list.slice(0, 3).map((a, i) => {
            const f = v.factions[a.faction];
            const mine = a.mine;
            const hostile = f?.atWar;
            const x = c.x + (i - (list.length - 1) / 2) * 20 * unit;
            const y = c.y - 20 * unit;
            return (
              <g key={a.id} style={{ pointerEvents: 'none' }} transform={`translate(${x} ${y}) scale(${unit})`}>
                <path d="M-11,-9 H11 V3 C11,9 0,13 0,13 C0,13 -11,9 -11,3 Z" fill={f?.color ?? '#555'} stroke={mine ? '#f6e2a0' : hostile ? '#ff7b5c' : '#1b130a'} strokeWidth={mine || hostile ? 2.2 : 1.2} />
                <text y="2.5" textAnchor="middle" fontSize="8.5" fill="#fff" fontWeight="700">{compact(a.size).replace(' ألف', 'ك')}</text>
              </g>
            );
          });
        })}
        {/* sieges */}
        {v.provinces.filter((p) => p.siege).map((p) => {
          const c = geo.cells[p.id];
          return <circle key={p.id} cx={c.x} cy={c.y} r={14 * unit} fill="none" stroke="#ff7b5c" strokeWidth={2 * unit} strokeDasharray={`${3 * unit} ${3 * unit}`} style={{ pointerEvents: 'none' }} />;
        })}
        <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="url(#vignette)" style={{ pointerEvents: 'none' }} />
      </svg>
      <div className="map-zoom">
        <button className="btn icon small" onClick={() => zoomAt(0.75)} aria-label="تكبير">＋</button>
        <button className="btn icon small" onClick={() => zoomAt(1.33)} aria-label="تصغير">－</button>
      </div>
      <Legend v={v} mode={mode} />
    </div>
  );
}

function Legend({ v, mode }: { v: PlayerView; mode: MapMode }) {
  const items: [string, string][] =
    mode === 'political' ? [[v.realm.color, 'مملكتك'], [v.factions[v.partner.faction]?.color ?? '#7b2d43', 'التاج الآخر']]
      : mode === 'diplomacy' ? [['#e8c97a', 'مملكتك'], ['#b25a73', 'التاج الآخر'], ['#3f7a52', 'ودّ'], ['#9a3324', 'عداء'], ['#7a1a12', 'حرب']]
      : mode === 'stability' ? [['#3f7a52', 'هادئ'], ['#b49a3a', 'متوتر'], ['#9a2a1a', 'مضطرب'], ['#555', 'لا معلومات']]
      : mode === 'food' ? [['#3f7a52', 'وفرة'], ['#b49a3a', 'كفاف'], ['#8a1f14', 'مجاعة']]
      : mode === 'economy' ? [['#5a4632', 'فقر'], ['#f2d27a', 'ازدهار'], ['#f2d27a', '— طرق التجارة']]
      : mode === 'population' ? [['#3a3022', 'قليل'], ['#f0c870', 'كثيف']]
      : mode === 'military' ? [['#3f7a52', 'جيوشنا'], ['#9a2a1a', 'جيوش معادية']]
      : [['#c9a24a', 'حرّك المؤشر لرؤية الحدود عبر الزمن']];
  return (
    <div className="map-legend row wrap" style={{ gap: 8 }}>
      {items.map(([c, l]) => (
        <span key={l} className="row" style={{ gap: 4 }}>
          <i style={{ width: 10, height: 10, borderRadius: 3, background: c, display: 'inline-block' }} />
          {l}
        </span>
      ))}
      <span className="faint">{num(v.provinces.filter((p) => p.owner === v.me.faction).length)} أقاليم</span>
    </div>
  );
}
