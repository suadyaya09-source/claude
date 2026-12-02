// The reusable stage for historical moments: a layered, procedural backdrop
// with gentle parallax, an optional portrait, Arabic display typography, a
// sound cue, and always a way to skip. Every moment comes from a real event.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { setState, useApp } from '../store';
import { cue } from '../audio';
import { Portrait } from './art';
import type { RichCine, Scene } from '../cinematics';
import '../styles/cinematic.css';

export function Cinematics() {
  const cine = useApp((s) => s.cine) as RichCine[];
  const motion = useApp((s) => s.prefs.motion);
  const [out, setOut] = useState(false);
  const c = cine[0];
  const timer = useRef<number | null>(null);
  const leaving = useRef(false);
  useEffect(() => {
    if (!c) return;
    cue(c.kind, c.tone === 'grave');
    // without motion the moment shows briefly and moves on by itself
    if (!motion) {
      timer.current = window.setTimeout(() => setState((s) => ({ cine: s.cine.slice(1) })), 2600 + (c.lines?.length ?? 0) * 900);
      return () => {
        if (timer.current) clearTimeout(timer.current);
      };
    }
  }, [c?.id]);
  useEffect(() => {
    if (!c) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skipAll();
      else if (e.key === 'Enter' || e.key === ' ') next();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  if (!c) return null;
  function next() {
    if (leaving.current) return; // one tap, one step (a key press and a click may arrive together)
    leaving.current = true;
    setOut(true);
    window.setTimeout(() => {
      leaving.current = false;
      setOut(false);
      setState((s) => ({ cine: s.cine.slice(1) }));
    }, motion ? 420 : 0);
  }
  function skipAll() {
    leaving.current = false;
    setOut(false);
    setState({ cine: [] });
  }
  const scene: Scene = c.scene ?? 'palace';
  const grave = c.tone === 'grave';
  return (
    <div className={`cin ${grave ? 'grave' : ''} ${out ? 'out' : ''} ${motion ? 'moving' : ''} scene-${scene}`} onClick={next} role="dialog" aria-modal="true" aria-label={c.headline}>
      <Backdrop scene={scene} grave={grave} />
      <div className="cin-shade" />
      <div className="cin-content">
        {c.portrait ? (
          <div className="cin-portrait">
            <Portrait seed={c.portrait.seed} gender={c.portrait.gender} role={c.portrait.role} age={c.portrait.age} size={96} />
            {c.portrait.name && <span className="cin-who">{c.portrait.name}</span>}
          </div>
        ) : (
          <Seal grave={grave} />
        )}
        {c.kicker && <div className="cin-kicker">{c.kicker}</div>}
        <h2 className="cin-headline">{c.headline}</h2>
        <p className="cin-text">{c.text}</p>
        {c.lines?.length ? (
          <ul className="cin-lines">
            {c.lines.map((l, i) => <li key={i} style={{ animationDelay: `${1.1 + i * 0.5}s` }}>{l}</li>)}
          </ul>
        ) : null}
        <div className="cin-tap">انقر للمتابعة</div>
      </div>
      <div className="cin-skip" onClick={(e) => e.stopPropagation()}>
        {cine.length > 1 && <button className="cin-btn" onClick={skipAll}>تخطّي الكل ({cine.length})</button>}
        <button className="cin-btn" onClick={next} autoFocus>تخطٍّ</button>
      </div>
    </div>
  );
}

function Seal({ grave }: { grave: boolean }) {
  const a = grave ? '#d87a64' : '#e8c97a';
  const b = grave ? '#a84a3a' : '#c9a24a';
  return (
    <svg className="cin-seal" width="84" height="84" viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="44" fill="none" stroke={a} strokeWidth="2" />
      <circle cx="50" cy="50" r="36" fill="none" stroke={b} strokeWidth="1" strokeDasharray="3 4" />
      <path d="M28 62 L33 36 L43 50 L50 30 L57 50 L67 36 L72 62 Z" fill={a} />
    </svg>
  );
}

/** Three layers per scene (far, middle, near) that drift at different speeds. */
function Backdrop({ scene, grave }: { scene: Scene; grave: boolean }) {
  const far = grave ? '#2a0f0c' : '#2b1b0c';
  const mid = grave ? '#1a0907' : '#1c1209';
  const near = grave ? '#0e0504' : '#0f0a05';
  const glow = grave ? '#c9644f' : '#e8c97a';
  let farL: ReactNode = null;
  let midL: ReactNode = null;
  let nearL: ReactNode = null;
  switch (scene) {
    case 'palace':
      farL = <g fill={far}>{Array.from({ length: 7 }, (_, i) => <path key={i} d={`M${i * 160 - 20} 600 V260 Q${i * 160 + 50} 150 ${i * 160 + 120} 260 V600 Z`} />)}</g>;
      midL = <g>{Array.from({ length: 9 }, (_, i) => <g key={i}><path d={`M${i * 120 + 40} 0 V${90 + (i % 3) * 30}`} stroke={mid} strokeWidth="2" /><path d={`M${i * 120 + 30} ${90 + (i % 3) * 30} h20 l-4 18 h-12 Z`} fill={glow} opacity="0.55" className="cin-flicker" /></g>)}</g>;
      nearL = <g fill={near}><rect x="0" y="540" width="1200" height="60" />{[0, 1100].map((x) => <rect key={x} x={x} y="0" width="100" height="600" />)}</g>;
      break;
    case 'city':
      farL = <g fill={far}>{Array.from({ length: 14 }, (_, i) => <rect key={i} x={i * 90} y={380 - (i * 37) % 120} width="80" height="300" />)}</g>;
      midL = <g fill={mid}>{[160, 420, 760, 980].map((x, i) => <g key={x}><path d={`M${x - 60} 600 V400 H${x + 60} V600 Z`} /><path d={`M${x - 50} 400 A50 50 0 0 1 ${x + 50} 400`} /><rect x={x + 70} y={260 + i * 10} width="16" height="340" /><path d={`M${x + 66} ${260 + i * 10} h24 l-12 -22 Z`} /></g>)}{Array.from({ length: 30 }, (_, i) => <rect key={`w${i}`} x={60 + i * 37} y={440 + (i * 53) % 90} width="6" height="9" fill={glow} opacity="0.6" className="cin-flicker" />)}</g>;
      nearL = <g fill={near}><path d="M0 600 V520 Q300 490 600 520 T1200 510 V600 Z" /></g>;
      break;
    case 'caravan':
      farL = <path d="M0 420 Q200 360 420 410 T860 390 T1200 400 V600 H0 Z" fill={far} />;
      midL = <g fill={mid}><path d="M0 480 Q300 430 600 470 T1200 460 V600 H0 Z" />{[260, 380, 500, 620].map((x) => <g key={x} transform={`translate(${x} 452)`}><path d="M-30 0 Q-28 -26 -10 -30 Q0 -44 10 -30 Q22 -40 30 -22 L34 -40 L40 -40 L38 -14 Q30 -2 24 0 L24 18 L20 18 L18 2 L-12 2 L-14 18 L-18 18 L-20 0 Z" /></g>)}</g>;
      nearL = <path d="M0 560 Q400 520 800 555 T1200 540 V600 H0 Z" fill={near} />;
      break;
    case 'battle':
      farL = <path d="M0 450 L120 400 L260 440 L420 380 L600 430 L780 390 L940 440 L1200 400 V600 H0 Z" fill={far} />;
      midL = <g>{Array.from({ length: 16 }, (_, i) => <g key={i} transform={`translate(${40 + i * 75} ${470 - (i % 4) * 8})`}><path d="M0 0 V-120" stroke={mid} strokeWidth="3" /><path d={`M0 -120 L${30 + (i % 3) * 6} -108 L0 -96`} fill={i % 2 ? glow : mid} opacity={i % 2 ? 0.5 : 1} /></g>)}</g>;
      nearL = <g fill={near}><rect x="0" y="520" width="1200" height="80" />{Array.from({ length: 40 }, (_, i) => <path key={i} d={`M${i * 31} 520 l3 -60 l3 60 Z`} />)}</g>;
      break;
    case 'harbour':
      farL = <rect x="0" y="420" width="1200" height="180" fill={far} />;
      midL = <g fill={mid}>{[200, 520, 860].map((x) => <g key={x} transform={`translate(${x} 440)`}><path d="M-80 0 Q0 40 80 0 Z" /><path d="M0 0 V-150 L70 -30 Z" opacity="0.8" /></g>)}</g>;
      nearL = <path d="M0 540 Q150 520 300 540 T600 540 T900 540 T1200 540 V600 H0 Z" fill={near} />;
      break;
    case 'festival':
      farL = <g fill={far}>{Array.from({ length: 12 }, (_, i) => <rect key={i} x={i * 100} y={400 - (i * 29) % 90} width="90" height="300" />)}</g>;
      midL = <g>{[0, 1, 2].map((row) => <path key={row} d={`M0 ${90 + row * 60} Q600 ${180 + row * 60} 1200 ${90 + row * 60}`} stroke={mid} strokeWidth="2" fill="none" />)}{Array.from({ length: 36 }, (_, i) => <circle key={i} cx={20 + (i % 12) * 100} cy={110 + Math.floor(i / 12) * 60 + Math.sin(i) * 12} r="7" fill={['#e8c97a', '#d77a3a', '#a33545', '#4fb08a'][i % 4]} opacity="0.75" className="cin-flicker" style={{ animationDelay: `${(i % 7) * 0.3}s` }} />)}</g>;
      nearL = <path d="M0 560 Q600 520 1200 560 V600 H0 Z" fill={near} />;
      break;
    case 'storm':
    default:
      farL = <g fill={far} opacity="0.9">{Array.from({ length: 6 }, (_, i) => <ellipse key={i} cx={i * 220 + 80} cy={120 + (i % 2) * 40} rx="220" ry="80" />)}</g>;
      midL = <g stroke={mid} strokeWidth="2" opacity="0.7">{Array.from({ length: 50 }, (_, i) => <path key={i} d={`M${(i * 61) % 1200} ${(i * 37) % 300 + 150} l-14 40`} />)}</g>;
      nearL = <g fill={near}><path d="M0 600 V500 L140 460 L260 500 L380 440 L520 500 L700 470 L860 510 L1000 450 L1200 500 V600 Z" /></g>;
      break;
  }
  return (
    <svg className="cin-back" viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <radialGradient id="cinSky" cx="50%" cy="40%" r="75%">
          <stop offset="0" stopColor={grave ? '#3a1712' : '#3d2a12'} />
          <stop offset="1" stopColor={grave ? '#080303' : '#070503'} />
        </radialGradient>
      </defs>
      <rect width="1200" height="600" fill="url(#cinSky)" />
      <g className="cin-layer far">{farL}</g>
      <g className="cin-layer mid">{midL}</g>
      <g className="cin-layer near">{nearL}</g>
    </svg>
  );
}
