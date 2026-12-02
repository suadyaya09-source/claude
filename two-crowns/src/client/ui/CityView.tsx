// A city you can see: a lightweight illustrated scene drawn from the real state
// of one province (its people, prosperity, damage, buildings) and the royal
// creations that stand there. Nothing appears that the simulation does not hold.

import { useMemo, useState, type ReactNode } from 'react';
import { useView } from './common';
import { BUILDING_AR, num } from '../format';
import { cityModel, VIEW, type CityModel, type CreationMark, type House, type Landmark, type Shape } from '../cityModel';
import '../styles/city.css';

const SKY: Record<CityModel['season'], [string, string, string]> = {
  winter: ['#151c2b', '#3f4a66', '#c2956f'],
  spring: ['#21172b', '#6e4258', '#e2a06e'],
  summer: ['#24150b', '#7d4219', '#efb25a'],
  autumn: ['#1f130c', '#62351f', '#d8874a'],
};
const GROUND: Record<string, string> = {
  desert: '#b9955d', plains: '#8d8350', valley: '#7f8a4c', hills: '#8a7550', mountains: '#776552', oasis: '#7e8f52', steppe: '#9d8857', marsh: '#66704f',
};
const STATUS_AR: Record<string, string> = { scaffold: 'قيد الإنشاء', lit: 'قائم ويعمل', grey: 'معلّق', muted: 'متوقف', abandoned: 'مهجور قبل اكتماله', ruins: 'أطلال' };

const STONE = '#dcc59a';
const STONE_D = '#b49563';
const STONE_DD = '#8a6d43';
const GOLD = '#e8c97a';
const TEAL = '#3f7f86';
const WOOD = '#7a5332';

export function CityView({ provinceId, onOpenProject }: { provinceId: number; onOpenProject?: (id: number) => void }) {
  const v = useView();
  const p = v.provinces.find((x) => x.id === provinceId);
  const [sel, setSel] = useState<string | null>(null);
  const customs = useMemo(() => v.customs.filter((c) => c.location === provinceId), [v.customs, provinceId]);
  const model = useMemo(
    () =>
      p
        ? cityModel({ ...p, season: v.meta.season, customs: customs.map((c) => ({ id: c.id, name: c.name, kind: c.kind, category: c.category, scale: c.scale, status: c.status, progress: c.progress, efficiency: c.efficiency, damaged: c.damaged })) })
        : null,
    [p, customs, v.meta.season],
  );
  if (!p || !model) return <div className="empty">لا تتوفر صورة هذه المدينة.</div>;
  const [s0, s1, s2] = SKY[model.season];
  const ground = GROUND[p.terrain] ?? '#8d8350';
  const sceneBuildings = model.landmarks.filter((l) => l.x < 0);
  const caption = (() => {
    if (!sel) return null;
    if (sel.startsWith('b:')) {
      const l = model.landmarks.find((x) => `b:${x.key}` === sel);
      if (!l) return null;
      return `${BUILDING_AR[l.key] ?? l.key}: ${l.level ? `المستوى ${num(l.level)} من ${num(l.max)}` : 'لم يُبنَ بعد'}${l.building ? ' — يجري العمل فيه الآن' : ''}`;
    }
    const c = model.creations.find((x) => `c:${x.id}` === sel);
    if (!c) return null;
    return `«${c.name}» — ${STATUS_AR[c.visual]}${c.visual === 'scaffold' ? `، أُنجز ${num(c.progress)}٪` : ''}${c.visual === 'lit' ? `، الكفاءة ${num(Math.round(c.glow * 100))}٪` : ''}${c.damaged ? `، أضرار ${num(c.damaged)}٪` : ''}`;
  })();
  const pick = (key: string) => setSel(sel === key ? null : key);
  return (
    <figure className="cityview" aria-label={`مدينة ${p.town}`}>
      <svg viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} className="city-svg" role="img" aria-label={`${p.town}: ${model.summary.join('، ')}`}>
        <defs>
          <linearGradient id={`sky${p.id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={s0} />
            <stop offset="0.55" stopColor={s1} />
            <stop offset="1" stopColor={s2} />
          </linearGradient>
          <linearGradient id={`gr${p.id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={ground} />
            <stop offset="1" stopColor={shade(ground, -0.35)} />
          </linearGradient>
          <radialGradient id="cityGlow">
            <stop offset="0" stopColor="#ffd98a" stopOpacity="0.7" />
            <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
          </radialGradient>
          <pattern id="scaffold" width="6" height="6" patternUnits="userSpaceOnUse">
            <path d="M0 6 L6 0 M0 0 L6 6" stroke={WOOD} strokeWidth="0.7" />
          </pattern>
        </defs>
        {/* sky and horizon */}
        <rect width={VIEW.w} height={VIEW.h} fill={`url(#sky${p.id})`} />
        <circle cx="300" cy="52" r="15" fill={model.season === 'winter' ? '#e8e1d0' : '#f6d48a'} opacity="0.85" />
        <Backdrop terrain={p.terrain} />
        <rect x="0" y={VIEW.horizon} width={VIEW.w} height={VIEW.h - VIEW.horizon} fill={`url(#gr${p.id})`} />
        {model.coastal && <path d={`M0 ${VIEW.horizon} H${model.harbour ? 104 : 60} L${model.harbour ? 82 : 40} ${VIEW.h} H0 Z`} fill="#2f5a66" opacity="0.95" />}
        {model.coastal && <path d={`M${model.harbour ? 104 : 60} ${VIEW.horizon} L${model.harbour ? 82 : 40} ${VIEW.h}`} stroke="#e9dcc0" strokeOpacity="0.35" strokeWidth="1.5" />}
        {model.fields && <Fields irrigated={model.fields.irrigated} onPick={() => pick('b:irrigation')} />}
        {model.river && <path d={`M ${VIEW.w} ${VIEW.horizon + 18} C 260 ${VIEW.horizon + 30} 160 ${VIEW.horizon + 12} ${model.coastal ? 90 : 0} ${VIEW.horizon + 26}`} stroke="#3c6f7d" strokeWidth="6" fill="none" opacity="0.9" />}
        {sceneBuildings.some((l) => l.key === 'road') && <path className="tap" onClick={() => pick('b:road')} d={`M${VIEW.w / 2 + 20} ${VIEW.h} L${VIEW.w / 2 + 26} ${VIEW.frontWall} L${VIEW.w / 2 + 34} ${VIEW.backWall}`} stroke="#cdb38a" strokeWidth="10" fill="none" opacity="0.6" />}
        {model.walls && <BackWall level={model.walls.level} breached={model.walls.breached} />}
        {model.harbour && <Harbour ships={model.harbour.ships} onPick={() => pick('b:port')} />}
        {/* the city, back to front */}
        {[...model.houses.map((h) => ({ kind: 'h' as const, y: h.y, h })), ...model.landmarks.filter((l) => l.x >= 0).map((l) => ({ kind: 'l' as const, y: l.y, l })), ...model.creations.map((c) => ({ kind: 'c' as const, y: c.y, c }))]
          .sort((a, b) => a.y - b.y)
          .map((it, i) =>
            it.kind === 'h' ? (
              <HouseShape key={`h${i}`} h={it.h} />
            ) : it.kind === 'l' ? (
              <BuildingShape key={`l${it.l.key}`} l={it.l} empty={!!model.stalls?.empty} selected={sel === `b:${it.l.key}`} onPick={() => pick(`b:${it.l.key}`)} />
            ) : (
              <Creation key={`c${it.c.id}`} c={it.c} selected={sel === `c:${it.c.id}`} onPick={() => { pick(`c:${it.c.id}`); onOpenProject?.(it.c.id); }} />
            ),
          )}
        {model.palms.map((t, i) => <Palm key={`p${i}`} x={t.x} y={t.y} s={t.s} />)}
        {model.ruins.map((t, i) => <path key={`r${i}`} d={`M${t.x - 9 * t.s} ${t.y} l${4 * t.s} ${-7 * t.s} l${3 * t.s} ${4 * t.s} l${4 * t.s} ${-9 * t.s} l${5 * t.s} ${12 * t.s} Z`} fill="#5e4a34" opacity="0.85" />)}
        {model.walls && <FrontWall level={model.walls.level} breached={model.walls.breached} onPick={() => pick('b:walls')} />}
        {model.lanterns.map((t, i) => <circle key={`n${i}`} cx={t.x} cy={t.y} r="1.6" fill={GOLD} className="lantern" />)}
        {model.people.map((t, i) => <g key={`m${i}`} transform={`translate(${t.x} ${t.y})`}><circle r="1.6" cy="-6" fill="#2a1d12" /><path d="M-2 0 L0 -5 L2 0 Z" fill={i % 3 ? '#6b3a2a' : '#2f5a66'} /></g>)}
        {model.tents.map((t, i) => <g key={`t${i}`} transform={`translate(${t.x} ${t.y})`}><path d="M-8 4 L0 -8 L8 4 Z" fill="#7a2a2a" stroke="#3a1010" strokeWidth="0.6" /><path d="M0 -8 L0 -14 L5 -12 L0 -10" fill="#c94a3a" stroke="#3a1010" strokeWidth="0.4" /></g>)}
        {model.smoke.map((t, i) => <g key={`s${i}`} className="smoke" style={{ animationDelay: `${(i % 5) * 0.7}s` }}><circle cx={t.x} cy={t.y - 6} r="4" fill="#4a4038" opacity="0.5" /><circle cx={t.x + 3} cy={t.y - 13} r="5.5" fill="#4a4038" opacity="0.35" /><circle cx={t.x - 2} cy={t.y - 21} r="7" fill="#4a4038" opacity="0.2" /></g>)}
        {model.sick && <rect width={VIEW.w} height={VIEW.h} fill="#9aa84a" opacity="0.1" pointerEvents="none" />}
        {model.rebels && <g><path d="M60 236 L60 214 L74 218 L60 222" fill="#b23a2a" stroke="#2a1010" strokeWidth="0.6" /><path d="M350 238 L350 216 L364 220 L350 224" fill="#b23a2a" stroke="#2a1010" strokeWidth="0.6" /></g>}
        {model.decrees > 0 && (
          <g className="tap" transform={`translate(${VIEW.w - 18} ${VIEW.frontWall - 8})`} aria-label={`${num(model.decrees)} من المراسيم سارية هنا`}>
            <rect x="-10" y="-20" width="20" height="16" rx="1.5" fill="#e9dcc0" stroke={STONE_DD} strokeWidth="0.8" />
            <path d="M-6 -15 H6 M-6 -11 H4 M-6 -7 H5" stroke="#6b5537" strokeWidth="0.8" />
            <path d="M0 -4 V4" stroke={WOOD} strokeWidth="1.6" />
          </g>
        )}
        <text x={VIEW.w - 12} y="30" textAnchor="start" className="city-name" direction="rtl">{p.town}</text>
        {model.tents.length > 0 && <text x={VIEW.w / 2} y={VIEW.h - 4} textAnchor="middle" className="city-note">معسكر المحاصِرين</text>}
      </svg>
      <figcaption className="city-caption" aria-live="polite">{caption ?? model.summary.join(' · ')}</figcaption>
      {model.creations.length > 0 && (
        <div className="city-index" aria-label="مؤسسات المدينة">
          {model.creations.map((c) => (
            <button key={c.id} className={`city-chip creation ${c.visual}`} onClick={() => { setSel(`c:${c.id}`); onOpenProject?.(c.id); }}>
              <span className="dot" aria-hidden />{c.name}<span className="faint"> · {STATUS_AR[c.visual]}{c.visual === 'scaffold' ? ` ${num(c.progress)}٪` : ''}</span>
            </button>
          ))}
        </div>
      )}
      {model.landmarks.length > 0 && (
        <details className="city-buildings">
          <summary>مباني المدينة ({num(model.landmarks.length)})</summary>
          <div className="city-index">
            {model.landmarks.map((l) => (
              <button key={l.key} className={`city-chip ${sel === `b:${l.key}` ? 'on' : ''}`} onClick={() => pick(`b:${l.key}`)}>
                {BUILDING_AR[l.key] ?? l.key}<span className="faint"> {l.level ? `${num(l.level)}/${num(l.max)}` : 'قيد البناء'}</span>
              </button>
            ))}
          </div>
        </details>
      )}
      <p className="city-legend">ما تراه هنا مأخوذ من حال المدينة الفعلية: سكانها وعمرانها ومؤسساتها وما أصابها.</p>
    </figure>
  );
}

/** Own cities to look at, the capital first. */
export function CityPicker({ value, onChange }: { value: number; onChange: (id: number) => void }) {
  const v = useView();
  const cap = v.realm.capital;
  const mine = v.provinces
    .filter((p) => p.owner === v.me.faction)
    .sort((a, b) => Number(b.id === cap) - Number(a.id === cap) || b.popEst - a.popEst);
  if (mine.length <= 1) return null;
  return (
    <div className="city-picker" role="tablist" aria-label="مدن المملكة">
      {mine.map((p) => (
        <button key={p.id} role="tab" aria-selected={p.id === value} className={p.id === value ? 'on' : ''} onClick={() => onChange(p.id)}>
          {p.id === cap ? '♛ ' : ''}{p.town}
        </button>
      ))}
    </div>
  );
}

/** Picker and view together, starting at the capital. */
export function KingdomCity({ onOpenProject }: { onOpenProject?: (id: number) => void }) {
  const v = useView();
  const first = v.provinces.some((p) => p.id === v.realm.capital && p.owner === v.me.faction) ? v.realm.capital : v.provinces.find((p) => p.owner === v.me.faction)?.id ?? v.realm.capital;
  const [id, setId] = useState<number>(first);
  return (
    <div className="kingdom-city">
      <CityPicker value={id} onChange={setId} />
      <CityView provinceId={id} onOpenProject={onOpenProject} />
    </div>
  );
}

// ------------------------------------------------------------------ drawing

function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + (k > 0 ? (255 - c) * k : c * k))));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('')}`;
}

function Backdrop({ terrain }: { terrain: string }) {
  if (terrain === 'mountains' || terrain === 'hills') {
    const h = terrain === 'mountains' ? 1 : 0.55;
    return <path d={`M0 ${VIEW.horizon} L36 ${VIEW.horizon - 30 * h} L72 ${VIEW.horizon - 9 * h} L118 ${VIEW.horizon - 42 * h} L170 ${VIEW.horizon - 7 * h} L226 ${VIEW.horizon - 34 * h} L270 ${VIEW.horizon - 12 * h} L324 ${VIEW.horizon - 27 * h} L360 ${VIEW.horizon - 6 * h} V${VIEW.horizon} Z`} fill="#3a2c27" opacity="0.75" />;
  }
  if (terrain === 'desert' || terrain === 'steppe') return <path d={`M0 ${VIEW.horizon} Q54 ${VIEW.horizon - 13} 108 ${VIEW.horizon - 2} T216 ${VIEW.horizon - 4} T360 ${VIEW.horizon - 6} V${VIEW.horizon} Z`} fill="#8a6440" opacity="0.6" />;
  return <path d={`M0 ${VIEW.horizon} Q90 ${VIEW.horizon - 8} 180 ${VIEW.horizon - 3} T360 ${VIEW.horizon - 5} V${VIEW.horizon} Z`} fill="#4a4a32" opacity="0.55" />;
}

function Fields({ irrigated, onPick }: { irrigated: number; onPick: () => void }) {
  const y0 = VIEW.horizon + 4;
  const y1 = VIEW.backWall - 6;
  const rows = 6 + irrigated * 3;
  return (
    <g className={irrigated ? 'tap' : undefined} onClick={irrigated ? onPick : undefined} opacity="0.9">
      {Array.from({ length: rows }, (_, i) => {
        const x = 120 + (i * (VIEW.w - 130)) / rows;
        return <path key={i} d={`M${x} ${y1} L${x + 14} ${y0}`} stroke={i % 2 ? '#6f7f3a' : '#8a8f45'} strokeWidth={(VIEW.w - 130) / rows - 2} />;
      })}
      {irrigated > 0 && Array.from({ length: irrigated + 1 }, (_, i) => <path key={`c${i}`} d={`M120 ${y1 - 3 - i * 6} H${VIEW.w}`} stroke="#4f8a96" strokeWidth="1.4" />)}
    </g>
  );
}

function BackWall({ level, breached }: { level: number; breached: boolean }) {
  const h = 8 + level * 4;
  const y = VIEW.backWall;
  return (
    <g>
      <rect x="14" y={y - h} width={VIEW.w - 28} height={h} fill={STONE_D} opacity="0.92" />
      {Array.from({ length: 17 }, (_, i) => <rect key={i} x={16 + i * 20} y={y - h - 3} width="8" height="3" fill={STONE_D} />)}
      {breached && <path d={`M170 ${y - h - 3} l6 ${h * 0.6} l6 ${-h * 0.4} l6 ${h * 0.7} V${y} H170 Z`} fill="#3a2c22" />}
    </g>
  );
}

function FrontWall({ level, breached, onPick }: { level: number; breached: boolean; onPick: () => void }) {
  const h = 7 + level * 4;
  const y = VIEW.frontWall;
  const gx = VIEW.w / 2 + 26;
  return (
    <g className="tap" onClick={onPick} role="button" aria-label={`الأسوار، المستوى ${level}`}>
      <rect x="0" y={y - h} width={VIEW.w} height={h + 6} fill={STONE} stroke={STONE_DD} strokeWidth="0.6" />
      {Array.from({ length: 23 }, (_, i) => <rect key={i} x={i * 16 + 3} y={y - h - 4} width="8" height="4" fill={STONE} />)}
      {[30, 130, 250, 340].map((x) => <rect key={x} x={x - 9} y={y - h - 12} width="18" height={h + 18} fill={STONE_D} stroke={STONE_DD} strokeWidth="0.6" />)}
      <path d={`M${gx - 8} ${y + 6} V${y - h + 6} Q${gx} ${y - h - 4} ${gx + 8} ${y - h + 6} V${y + 6} Z`} fill="#3b2a1a" />
      {breached && <path d={`M280 ${y - h - 4} l8 ${h * 0.7} l7 ${-h * 0.3} l7 ${h * 0.8} V${y + 6} H280 Z`} fill="#2a1e15" />}
    </g>
  );
}

function Harbour({ ships, onPick }: { ships: number; onPick: () => void }) {
  const pier = VIEW.backWall + 40;
  return (
    <g className="tap" onClick={onPick} role="button" aria-label="الميناء">
      <rect x="54" y={pier} width="44" height="6" fill={WOOD} />
      <rect x="54" y={pier - 60} width="6" height="66" fill={WOOD} opacity="0.85" />
      {Array.from({ length: ships }, (_, i) => (
        <g key={i} transform={`translate(${24 + (i % 2) * 26} ${pier - 30 + i * 26})`}>
          <path d="M-13 0 Q0 9 13 0 Z" fill="#4a2e18" />
          <path d="M0 0 V-20 L10 -4 Z" fill="#e9dcc0" />
        </g>
      ))}
    </g>
  );
}

function Palm({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M0 0 Q2 -10 0 -20" stroke="#5a3b22" strokeWidth="2" fill="none" />
      <path d="M0 -20 q-9 -1 -13 5 M0 -20 q9 -1 13 5 M0 -20 q-6 -6 -11 -5 M0 -20 q6 -6 11 -5 M0 -20 q0 -6 2 -9" stroke="#3f5a2a" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </g>
  );
}

function HouseShape({ h }: { h: House }) {
  const w = h.w * h.s;
  const ht = h.h * h.s;
  if (h.ruined) {
    return <path d={`M${h.x - w / 2} ${h.y} V${h.y - ht * 0.6} l${w * 0.25} ${-ht * 0.3} l${w * 0.2} ${ht * 0.25} l${w * 0.3} ${-ht * 0.4} V${h.y} Z`} fill="#6e5a42" stroke="#3a2c20" strokeWidth="0.5" />;
  }
  return (
    <g>
      <rect x={h.x - w / 2} y={h.y - ht} width={w} height={ht} fill={STONE} stroke={STONE_DD} strokeWidth="0.5" />
      <rect x={h.x + w / 2 - w * 0.28} y={h.y - ht} width={w * 0.28} height={ht} fill={STONE_D} opacity="0.55" />
      <rect x={h.x - w / 2 - 1} y={h.y - ht - 1.5} width={w + 2} height="1.8" fill={STONE_D} />
      {h.dome && <path d={`M${h.x - w * 0.22} ${h.y - ht} A${w * 0.22} ${w * 0.22} 0 0 1 ${h.x + w * 0.22} ${h.y - ht}`} fill={TEAL} />}
      <rect x={h.x - 1.6 * h.s} y={h.y - 6 * h.s} width={3.2 * h.s} height={6 * h.s} fill="#3b2a1a" />
      {h.lit > 0 && <rect x={h.x - w / 2 + 2.5 * h.s} y={h.y - ht + 3 * h.s} width={2.4 * h.s} height={3 * h.s} fill={GOLD} className="window" />}
      {h.lit > 1 && <rect x={h.x + w / 2 - 5 * h.s} y={h.y - ht + 3 * h.s} width={2.4 * h.s} height={3 * h.s} fill={GOLD} className="window" />}
    </g>
  );
}

function BuildingShape({ l, empty, selected, onPick }: { l: Landmark; empty: boolean; selected: boolean; onPick: () => void }) {
  const k = l.s;
  let body: ReactNode;
  switch (l.key) {
    case 'granary':
      body = <g>{[-8, 6].map((dx) => <g key={dx}><rect x={dx - 6} y={-20} width="12" height="20" fill={STONE} stroke={STONE_DD} strokeWidth="0.6" /><ellipse cx={dx} cy={-20} rx="6" ry="4" fill={STONE_D} /></g>)}</g>;
      break;
    case 'market':
      body = (
        <g>
          {[-18, -4, 10].map((dx, i) => (
            <g key={dx}>
              <rect x={dx} y={-10} width="12" height="10" fill={empty ? '#7a6a55' : '#5a3b22'} />
              <path d={`M${dx - 2} -10 L${dx + 6} -18 L${dx + 14} -10 Z`} fill={empty ? '#8a7c6a' : i % 2 ? '#a33545' : '#c9a24a'} />
              {!empty && <circle cx={dx + 6} cy={-4} r="2.2" fill={i % 2 ? '#d9a441' : '#6fbf8f'} />}
            </g>
          ))}
        </g>
      );
      break;
    case 'caravanserai':
      body = <g><rect x={-22} y={-16} width="44" height="16" fill={STONE} stroke={STONE_DD} strokeWidth="0.6" /><path d="M-6 0 V-9 Q0 -15 6 -9 V0 Z" fill="#3b2a1a" />{[-18, 14].map((dx) => <rect key={dx} x={dx} y={-22} width="4" height="6" fill={STONE_D} />)}</g>;
      break;
    case 'madrasa':
      body = <g><rect x={-14} y={-22} width="28" height="22" fill={STONE} stroke={STONE_DD} strokeWidth="0.6" /><path d="M-6 0 V-14 Q0 -22 6 -14 V0 Z" fill="#2f5a66" /><path d="M2 -22 A8 8 0 0 1 14 -22" fill={TEAL} /></g>;
      break;
    case 'hospital':
      body = <g><rect x={-16} y={-16} width="32" height="16" fill={STONE} stroke={STONE_DD} strokeWidth="0.6" />{[-12, -4, 4].map((dx) => <path key={dx} d={`M${dx} 0 V-8 Q${dx + 3} -12 ${dx + 6} -8 V0`} fill="#3b2a1a" />)}<circle cx="20" cy="-6" r="5" fill="#4f7a3a" /></g>;
      break;
    case 'aqueduct':
      body = <g>{[-24, -12, 0, 12].map((dx) => <path key={dx} d={`M${dx} 0 V-16 H${dx + 12} V0 H${dx + 9} V-8 Q${dx + 6} -12 ${dx + 3} -8 V0 Z`} fill={STONE_D} />)}<rect x={-24} y={-19} width="48" height="3" fill={STONE} /></g>;
      break;
    case 'barracks':
      body = <g><rect x={-20} y={-12} width="40" height="12" fill={STONE_D} stroke={STONE_DD} strokeWidth="0.6" />{[-14, 14].map((dx) => <g key={dx}><path d={`M${dx} -12 V-26`} stroke={WOOD} strokeWidth="1" /><path d={`M${dx} -26 L${dx + 8} -23 L${dx} -20`} fill="#a33545" /></g>)}</g>;
      break;
    case 'workshop':
      body = <g><rect x={-14} y={-12} width="28" height="12" fill={STONE} stroke={STONE_DD} strokeWidth="0.6" /><rect x={6} y={-22} width="5" height="10" fill={STONE_DD} /><circle cx="9" cy="-26" r="3" fill="#6a5d52" opacity="0.6" className="smoke" /></g>;
      break;
    default:
      body = <rect x={-10} y={-12} width="20" height="12" fill={STONE} />;
  }
  return (
    <g transform={`translate(${l.x} ${l.y}) scale(${k})`} className={`tap landmark ${selected ? 'selected' : ''} ${l.building && !l.level ? 'v-scaffold' : ''}`} onClick={onPick} role="button" aria-label={`${BUILDING_AR[l.key] ?? l.key}: المستوى ${l.level}`}>
      <rect x={-26} y={-34} width="52" height="40" fill="transparent" />
      {body}
      {l.building && <rect x={-22} y={-26} width="44" height="26" fill="url(#scaffold)" opacity="0.8" />}
    </g>
  );
}

function shapeBody(shape: Shape): ReactNode {
  switch (shape) {
    case 'fort':
      return <g><rect x={-16} y={-20} width="32" height="20" fill={STONE_D} stroke={STONE_DD} strokeWidth="0.7" />{[-16, -8, 0, 8].map((dx) => <rect key={dx} x={dx} y={-24} width="5" height="4" fill={STONE_D} />)}<rect x={-20} y={-28} width="8" height="28" fill={STONE} stroke={STONE_DD} strokeWidth="0.6" /><path d="M-16 -28 V-40 L-6 -36 L-16 -32" fill="#a33545" stroke={WOOD} strokeWidth="0.6" /><path d="M-4 0 V-10 Q0 -15 4 -10 V0 Z" fill="#3b2a1a" /><rect className="win" x={6} y={-14} width="3" height="4" fill={GOLD} /></g>;
    case 'library':
      return <g><rect x={-16} y={-18} width="32" height="18" fill={STONE} stroke={STONE_DD} strokeWidth="0.7" /><path d="M-11 -18 A11 11 0 0 1 11 -18" fill={TEAL} stroke="#2a5a60" strokeWidth="0.6" /><path d="M0 -29 V-33" stroke={GOLD} strokeWidth="1.2" /><path d="M-5 0 V-10 Q0 -16 5 -10 V0 Z" fill="#2f5a66" /><path d="M-12 -6 h6 v-4 h-6 Z M6 -6 h6 v-4 h-6 Z" className="win" fill={GOLD} /></g>;
    case 'hospital':
      return <g><rect x={-18} y={-16} width="36" height="16" fill={STONE} stroke={STONE_DD} strokeWidth="0.7" />{[-14, -6, 2, 10].map((dx) => <path key={dx} d={`M${dx} 0 V-8 Q${dx + 2.5} -12 ${dx + 5} -8 V0`} fill="#3b2a1a" />)}<path d="M-8 -16 A8 6 0 0 1 8 -16" fill="#d8c9a6" /><circle cx="-22" cy="-6" r="5" fill="#4f7a3a" /><circle cx="22" cy="-7" r="6" fill="#4f7a3a" /><rect className="win" x={-2} y={-14} width="4" height="3" fill={GOLD} /></g>;
    case 'bazaar':
      return <g>{[-20, -8, 4, 16].map((dx, i) => <g key={dx}><rect x={dx - 6} y={-12} width="12" height="12" fill="#5a3b22" /><path d={`M${dx - 8} -12 L${dx} -21 L${dx + 8} -12 Z`} fill={['#a33545', GOLD, '#2f7a6a', '#d77a3a'][i]} /><circle className="win" cx={dx} cy={-5} r="2" fill={GOLD} /></g>)}</g>;
    case 'mill':
      return <g><circle cx="0" cy="-14" r="13" fill="none" stroke={WOOD} strokeWidth="2.4" />{[0, 45, 90, 135].map((a) => <path key={a} d="M0 -27 V-1" stroke={WOOD} strokeWidth="1.4" transform={`rotate(${a} 0 -14)`} />)}<rect x={10} y={-12} width="14" height="12" fill={STONE} stroke={STONE_DD} strokeWidth="0.6" /><path d="M-26 0 H26" stroke="#3c6f7d" strokeWidth="3" /><rect className="win" x={14} y={-9} width="3" height="3" fill={GOLD} /></g>;
    case 'arches':
      return <g>{[-26, -13, 0, 13].map((dx) => <path key={dx} d={`M${dx} 0 V-14 H${dx + 13} V0 H${dx + 10} V-6 Q${dx + 6.5} -11 ${dx + 3} -6 V0 Z`} fill={STONE} stroke={STONE_DD} strokeWidth="0.5" />)}<rect x={-28} y={-17} width="56" height="3" fill={STONE_D} /><circle className="win" cx="0" cy="-20" r="1.5" fill={GOLD} /></g>;
    case 'dome':
      return <g><rect x={-16} y={-16} width="32" height="16" fill={STONE} stroke={STONE_DD} strokeWidth="0.7" /><path d="M-13 -16 A13 13 0 0 1 13 -16" fill={GOLD} stroke="#8a6a26" strokeWidth="0.6" /><rect x={18} y={-38} width="5" height="38" fill={STONE} stroke={STONE_DD} strokeWidth="0.5" /><path d="M17 -38 h7 l-3.5 -5 Z" fill={GOLD} /><path className="win" d="M-4 -6 h8 v-5 h-8 Z" fill={GOLD} /></g>;
    case 'theatre':
      return <g><path d="M-24 0 A24 16 0 0 1 24 0 Z" fill={STONE_D} stroke={STONE_DD} strokeWidth="0.6" /><path d="M-18 0 A18 11 0 0 1 18 0" fill="none" stroke={STONE} strokeWidth="1.2" /><path d="M-12 0 A12 7 0 0 1 12 0" fill="none" stroke={STONE} strokeWidth="1.2" /><circle cx="-26" cy="-4" r="4" fill="#4f7a3a" /><circle cx="26" cy="-4" r="4" fill="#4f7a3a" /><circle className="win" cx="0" cy="-3" r="2" fill={GOLD} /></g>;
    case 'palace':
      return <g><rect x={-22} y={-20} width="44" height="20" fill={STONE} stroke={STONE_DD} strokeWidth="0.7" />{[-18, -9, 0, 9].map((dx) => <rect key={dx} x={dx} y={-17} width="5" height="17" fill={STONE_D} />)}{Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${-22 + i * 5.5} -20 l2.75 -4 l2.75 4`} fill={STONE_D} />)}<path d="M-8 -24 A8 8 0 0 1 8 -24" fill={GOLD} /><rect className="win" x={-2} y={-12} width="4" height="5" fill={GOLD} /></g>;
    case 'vault':
      return <g><rect x={-16} y={-16} width="32" height="16" fill={STONE_DD} stroke="#5a4428" strokeWidth="0.8" /><rect x={-18} y={-19} width="36" height="3" fill={STONE_D} /><circle cx="0" cy="-8" r="5" fill={GOLD} stroke="#8a6a26" strokeWidth="0.8" /><path d="M-2 -8 h4" stroke="#8a6a26" strokeWidth="0.8" /><rect className="win" x={-12} y={-10} width="3" height="3" fill={GOLD} /></g>;
    case 'tower':
      return <g><rect x={-7} y={-44} width="14" height="44" fill={STONE_D} stroke={STONE_DD} strokeWidth="0.7" /><path d="M-9 -44 h18 l-9 -9 Z" fill="#5a3b22" /><rect className="win" x={-2} y={-36} width="4" height="5" fill={GOLD} /><rect className="win" x={-2} y={-22} width="4" height="5" fill={GOLD} /></g>;
    case 'embassy':
      return <g><rect x={-16} y={-16} width="32" height="16" fill={STONE} stroke={STONE_DD} strokeWidth="0.7" />{[-12, 12].map((dx, i) => <g key={dx}><path d={`M${dx} -16 V-32`} stroke={WOOD} strokeWidth="1" /><path d={`M${dx} -32 L${dx + 9} -29 L${dx} -26`} fill={i ? '#b25a73' : '#3d8aa3'} /></g>)}<path d="M-4 0 V-8 Q0 -12 4 -8 V0 Z" fill="#3b2a1a" /><rect className="win" x={6} y={-12} width="3" height="3" fill={GOLD} /></g>;
    case 'almshouse':
      return <g><rect x={-14} y={-12} width="28" height="12" fill={STONE} stroke={STONE_DD} strokeWidth="0.7" /><path d="M-16 -12 L0 -20 L16 -12 Z" fill="#8a5a3a" /><ellipse cx="18" cy="-2" rx="4" ry="2" fill="#d8c9a6" /><rect className="win" x={-8} y={-8} width="3" height="3" fill={GOLD} /><rect className="win" x={5} y={-8} width="3" height="3" fill={GOLD} /></g>;
    case 'citadel':
      return <g><rect x={-28} y={-14} width="56" height="14" fill={STONE_D} stroke={STONE_DD} strokeWidth="0.7" />{[-28, 22].map((dx) => <rect key={dx} x={dx} y={-24} width="6" height="24" fill={STONE} />)}<rect x={-12} y={-26} width="24" height="14" fill={STONE} stroke={STONE_DD} strokeWidth="0.6" /><path d="M-9 -26 A9 9 0 0 1 9 -26" fill={GOLD} /><rect className="win" x={-2} y={-20} width="4" height="4" fill={GOLD} /></g>;
    case 'observatory':
      return <g><rect x={-12} y={-18} width="24" height="18" fill={STONE} stroke={STONE_DD} strokeWidth="0.7" /><path d="M-10 -18 A10 10 0 0 1 10 -18" fill="#5a6a7a" /><path d="M2 -24 L14 -34" stroke={GOLD} strokeWidth="2" /><path d="M-18 0 A18 18 0 0 1 -6 -16" fill="none" stroke={GOLD} strokeWidth="1" /><rect className="win" x={-2} y={-10} width="4" height="4" fill={GOLD} /></g>;
    case 'workshops':
    default:
      return <g>{[-16, 2].map((dx) => <g key={dx}><rect x={dx} y={-12} width="14" height="12" fill={STONE} stroke={STONE_DD} strokeWidth="0.6" /><path d={`M${dx} -12 l7 -6 l7 6`} fill={STONE_D} /><rect x={dx + 9} y={-22} width="3.5" height="10" fill={STONE_DD} /><rect className="win" x={dx + 3} y={-8} width="3" height="3" fill={GOLD} /></g>)}</g>;
  }
}

function Creation({ c, selected, onPick }: { c: CreationMark; selected: boolean; onPick: () => void }) {
  const k = c.s * c.size * 0.95;
  const clipId = `clip-c${c.id}`;
  const partial = c.visual === 'scaffold' || c.visual === 'abandoned';
  const shown = partial ? Math.max(0.12, c.progress / 100) : 1;
  return (
    <g transform={`translate(${c.x} ${c.y}) scale(${k})`} className={`tap creation v-${c.visual} ${selected ? 'selected' : ''}`} onClick={onPick} role="button" tabIndex={0} aria-label={`${c.name}: ${STATUS_AR[c.visual]}`} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick()}>
      {/* a generous invisible target: at least 44 px on a phone */}
      <rect x={-27 / k} y={-46 / k} width={54 / k} height={54 / k} fill="transparent" />
      {c.visual === 'lit' && <ellipse cx="0" cy="-12" rx="30" ry="20" fill="url(#cityGlow)" opacity={0.25 + c.glow * 0.6} className="glow" />}
      {c.visual === 'ruins' ? (
        <g><path d="M-22 0 l6 -10 l5 5 l7 -14 l6 9 l5 -6 l9 16 Z" fill="#5e4a34" stroke="#2e2218" strokeWidth="0.6" /><path d="M-14 -4 h6 M2 -6 h8" stroke="#2e2218" strokeWidth="0.8" /></g>
      ) : (
        <>
          {partial && (
            <defs>
              <clipPath id={clipId}><rect x="-40" y={-60 * shown} width="80" height={60 * shown + 2} /></clipPath>
            </defs>
          )}
          <g clipPath={partial ? `url(#${clipId})` : undefined} style={{ ['--glow' as any]: c.glow }}>{shapeBody(c.shape)}</g>
          {partial && (
            <g className="scaffold">
              <rect x="-24" y="-34" width="48" height="34" fill="url(#scaffold)" opacity={c.visual === 'abandoned' ? 0.45 : 0.9} />
              <path d="M-24 0 V-34 M24 0 V-34 M-24 -17 H24 M-24 -34 H24" stroke={WOOD} strokeWidth="1" fill="none" />
            </g>
          )}
          {c.damaged > 0 && <path d="M-6 -16 l3 4 l-2 4 l4 5 M8 -12 l-2 3 l3 3" stroke="#2a1d12" strokeWidth="0.9" fill="none" />}
        </>
      )}
      {c.visual === 'scaffold' && <text x="0" y="-38" textAnchor="middle" className="city-progress">{num(c.progress)}٪</text>}
    </g>
  );
}
