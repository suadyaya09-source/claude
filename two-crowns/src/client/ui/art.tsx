// Original heraldry and portrait medallions, drawn procedurally in SVG.
import { memo } from 'react';
import type { Emblem as EmblemT } from '../../sim/types';

function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

function starPoints(cx: number, cy: number, r1: number, r2: number, n: number) {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? r2 : r1;
    const a = (Math.PI * i) / n - Math.PI / 2;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

export function Symbol({ shape, color }: { shape: EmblemT['shape']; color: string }) {
  const c = color;
  switch (shape) {
    case 'crescent':
      return <path d="M60 38 A22 22 0 1 0 60 82 A17 17 0 1 1 60 38 Z" fill={c} />;
    case 'star':
      return <polygon points={starPoints(50, 60, 22, 10, 8)} fill={c} />;
    case 'falcon':
      return (
        <g fill={c}>
          <path d="M50 44 C40 47 31 55 22 66 L40 62 L36 80 L50 70 L64 80 L60 62 L78 66 C69 55 60 47 50 44 Z" />
          <circle cx="50" cy="41" r="6" />
          <path d="M55 40 L62 42 L55 44 Z" />
        </g>
      );
    case 'palm':
      return (
        <g fill={c}>
          <path d="M48 58 L52 58 L55 86 L45 86 Z" />
          <path d="M50 58 C40 46 30 46 22 52 C32 48 40 52 50 58 Z" />
          <path d="M50 58 C60 46 70 46 78 52 C68 48 60 52 50 58 Z" />
          <path d="M50 58 C46 44 38 36 28 36 C38 40 44 48 50 58 Z" />
          <path d="M50 58 C54 44 62 36 72 36 C62 40 56 48 50 58 Z" />
          <path d="M50 58 C50 46 48 38 50 30 C52 38 50 46 50 58 Z" />
        </g>
      );
    case 'sword':
      return (
        <g fill={c}>
          <path d="M47 32 L53 32 L53 72 L50 80 L47 72 Z" transform="rotate(180 50 60)" />
          <rect x="36" y="44" width="28" height="5" rx="2" />
          <rect x="47.5" y="34" width="5" height="10" rx="1.5" />
          <circle cx="50" cy="32" r="4" />
        </g>
      );
    case 'lion':
      return (
        <g fill={c}>
          <polygon points={starPoints(50, 58, 24, 15, 12)} />
          <circle cx="50" cy="58" r="13" fill={c} stroke="rgba(0,0,0,.35)" strokeWidth="2" />
          <path d="M44 62 Q50 68 56 62" stroke="rgba(0,0,0,.45)" strokeWidth="2" fill="none" />
          <circle cx="45" cy="55" r="1.8" fill="rgba(0,0,0,.5)" />
          <circle cx="55" cy="55" r="1.8" fill="rgba(0,0,0,.5)" />
        </g>
      );
    case 'tower':
      return (
        <g fill={c}>
          <path d="M36 84 L38 46 L62 46 L64 84 Z" />
          <path d="M34 46 L34 36 L40 36 L40 41 L45 41 L45 36 L55 36 L55 41 L60 41 L60 36 L66 36 L66 46 Z" />
          <path d="M45 84 L45 72 A5 5 0 0 1 55 72 L55 84 Z" fill="rgba(0,0,0,.4)" />
          <rect x="47" y="54" width="6" height="8" rx="3" fill="rgba(0,0,0,.35)" />
        </g>
      );
    case 'rose':
      return (
        <g fill={c}>
          {[0, 72, 144, 216, 288].map((a) => (
            <circle key={a} cx={50 + 11 * Math.cos(((a - 90) * Math.PI) / 180)} cy={58 + 11 * Math.sin(((a - 90) * Math.PI) / 180)} r="10" />
          ))}
          <circle cx="50" cy="58" r="7" fill="rgba(0,0,0,.3)" />
          <circle cx="50" cy="58" r="4" />
        </g>
      );
    case 'sun':
      return (
        <g fill={c}>
          <polygon points={starPoints(50, 58, 26, 15, 16)} />
          <circle cx="50" cy="58" r="12" stroke="rgba(0,0,0,.3)" strokeWidth="2" />
        </g>
      );
    case 'horse':
      return <path d="M40 84 L42 70 C36 66 34 58 38 50 L44 38 L46 30 L50 36 C58 36 66 42 68 52 L70 62 L64 64 L58 58 L56 66 L60 84 Z" fill={c} />;
    case 'ship':
      return (
        <g fill={c}>
          <path d="M26 70 L74 70 L66 82 L34 82 Z" />
          <rect x="49" y="32" width="3" height="38" />
          <path d="M52 34 L70 64 L52 64 Z" />
          <path d="M49 38 L34 62 L49 62 Z" opacity=".8" />
        </g>
      );
    case 'key':
    default:
      return (
        <g fill={c}>
          <circle cx="50" cy="42" r="11" fill="none" stroke={c} strokeWidth="6" />
          <rect x="47" y="52" width="6" height="32" />
          <rect x="53" y="70" width="9" height="5" />
          <rect x="53" y="78" width="6" height="5" />
        </g>
      );
  }
}

export const Emblem = memo(function Emblem({ emblem, size = 44, title }: { emblem: EmblemT; size?: number; title?: string }) {
  const id = `e${emblem.shape}${emblem.field.slice(1)}${emblem.accent.slice(1)}${emblem.division}`;
  const shield = 'M10 8 L90 8 L90 62 C90 88 70 104 50 114 C30 104 10 88 10 62 Z';
  const dark = 'rgba(0,0,0,0.28)';
  return (
    <svg className="emblem" width={size} height={size * 1.2} viewBox="0 0 100 120" role="img" aria-label={title ?? 'شعار'}>
      <defs>
        <clipPath id={`c${id}`}>
          <path d={shield} />
        </clipPath>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".18" />
          <stop offset="1" stopColor="#000" stopOpacity=".25" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#c${id})`}>
        <rect width="100" height="120" fill={emblem.field} />
        {emblem.division === 'bend' && <path d="M0 20 L20 0 L100 80 L100 100 Z" fill={dark} />}
        {emblem.division === 'chief' && <rect width="100" height="30" fill={dark} />}
        {emblem.division === 'pale' && <rect x="36" width="28" height="120" fill={dark} />}
        {emblem.division === 'border' && <path d={shield} fill="none" stroke={emblem.accent} strokeOpacity=".55" strokeWidth="14" />}
        {emblem.division === 'chevron' && <path d="M0 110 L50 70 L100 110 L100 120 L0 120 Z" fill={dark} />}
        <Symbol shape={emblem.shape} color={emblem.accent} />
        <rect width="100" height="120" fill={`url(#g${id})`} />
      </g>
      <path d={shield} fill="none" stroke="#e8c97a" strokeWidth="3" />
      <path d={shield} fill="none" stroke="#3a2a12" strokeWidth="1" transform="translate(50 61) scale(.93) translate(-50 -61)" />
    </svg>
  );
});

export const Portrait = memo(function Portrait({ seed, gender, role, size = 52, age = 35, dead = false }: { seed: number; gender: 'm' | 'f'; role?: string; size?: number; age?: number; dead?: boolean }) {
  const r = rand(seed);
  const skins = ['#d9b08c', '#c99a72', '#b5835c', '#a0714c', '#8a5e3c', '#e2bf9b'];
  const skin = skins[Math.floor(r() * skins.length)];
  const cloths = ['#e9e2d0', '#d8c9a6', '#7b2d43', '#1f4e5f', '#3b4a2a', '#5c3a6e', '#2c2c2c', '#8c4a2b'];
  const cloth = cloths[Math.floor(r() * cloths.length)];
  const robe = cloths[Math.floor(r() * cloths.length)];
  const hairC = age > 55 ? '#9a9187' : ['#1a120c', '#2b1d12', '#3a2717'][Math.floor(r() * 3)];
  const ruler = role === 'ruler';
  const scholar = role === 'scholar' || role === 'cleric';
  const bg = ruler ? ['#4a3410', '#1c1208'] : ['#2a2118', '#100c08'];
  const uid = `p${seed}`;
  const eyeY = 44 + r() * 2;
  const wide = 0.95 + r() * 0.12;
  return (
    <svg className="portrait" width={size} height={size} viewBox="0 0 100 100" role="img" aria-hidden="true" style={dead ? { filter: 'grayscale(1) brightness(.7)' } : undefined}>
      <defs>
        <radialGradient id={`bg${uid}`} cx="50%" cy="35%" r="70%">
          <stop offset="0" stopColor={bg[0]} />
          <stop offset="1" stopColor={bg[1]} />
        </radialGradient>
        <clipPath id={`cl${uid}`}>
          <circle cx="50" cy="50" r="48" />
        </clipPath>
      </defs>
      <circle cx="50" cy="50" r="50" fill={`url(#bg${uid})`} />
      <g clipPath={`url(#cl${uid})`}>
        {/* shoulders & robe */}
        <path d="M8 104 C10 80 28 70 50 70 C72 70 90 80 92 104 Z" fill={robe} />
        <path d="M50 70 L44 104 L56 104 Z" fill="rgba(0,0,0,.22)" />
        {ruler && <path d="M30 76 Q50 86 70 76" stroke="#e8c97a" strokeWidth="2.5" fill="none" />}
        {/* neck & face */}
        <rect x="43" y="56" width="14" height="16" rx="5" fill={skin} />
        <ellipse cx="50" cy="45" rx={15 * wide} ry="18" fill={skin} />
        {/* eyes & brows */}
        <ellipse cx="44" cy={eyeY} rx="2" ry="1.3" fill="#1b130c" />
        <ellipse cx="56" cy={eyeY} rx="2" ry="1.3" fill="#1b130c" />
        <path d={`M40 ${eyeY - 4} Q44 ${eyeY - 6} 47 ${eyeY - 4}`} stroke={hairC} strokeWidth="1.4" fill="none" />
        <path d={`M53 ${eyeY - 4} Q56 ${eyeY - 6} 60 ${eyeY - 4}`} stroke={hairC} strokeWidth="1.4" fill="none" />
        <path d="M50 47 L48.5 52 L51 52" stroke="rgba(0,0,0,.25)" strokeWidth="1" fill="none" />
        {gender === 'm' && age >= 18 ? (
          <path d={`M36 46 C36 ${60 + r() * 6} 44 ${66 + r() * 4} 50 ${66 + r() * 4} C56 66 64 60 64 46 C61 53 57 56 50 56 C43 56 39 53 36 46 Z`} fill={hairC} opacity=".92" />
        ) : (
          <path d="M46 57 Q50 59 54 57" stroke="#7a3b2e" strokeWidth="1.4" fill="none" />
        )}
        {gender === 'm' && age >= 18 && <path d="M45 57 Q50 59 55 57" stroke="#5a2b20" strokeWidth="1.2" fill="none" />}
        {/* headwear */}
        {gender === 'm' ? (
          scholar ? (
            <g>
              <ellipse cx="50" cy="28" rx="20" ry="11" fill={cloth} />
              <path d="M31 30 Q50 22 69 30" stroke="rgba(0,0,0,.18)" strokeWidth="2" fill="none" />
              <path d="M32 26 Q50 18 68 26" stroke="rgba(0,0,0,.14)" strokeWidth="2" fill="none" />
            </g>
          ) : (
            <g>
              <path d={`M30 36 C30 18 70 18 70 36 L76 78 L64 70 L64 40 C60 34 40 34 36 40 L36 70 L24 78 Z`} fill={cloth} />
              <path d="M33 33 Q50 27 67 33" stroke="#151515" strokeWidth="4" fill="none" />
              <path d="M33 37 Q50 31 67 37" stroke="#151515" strokeWidth="3" fill="none" />
            </g>
          )
        ) : (
          <g>
            <path d="M28 46 C26 18 74 18 72 46 L80 100 L66 100 L64 50 C64 34 36 34 36 50 L34 100 L20 100 Z" fill={cloth} />
            <path d="M36 34 Q50 26 64 34" stroke="rgba(0,0,0,.15)" strokeWidth="2" fill="none" />
          </g>
        )}
        {ruler && (
          <g fill="#e8c97a" stroke="#8a6a26" strokeWidth=".8">
            <path d="M36 24 L39 12 L44 19 L50 9 L56 19 L61 12 L64 24 Z" />
            <circle cx="50" cy="9" r="2" fill="#b33" />
          </g>
        )}
      </g>
      <circle cx="50" cy="50" r="48.5" fill="none" stroke={ruler ? '#e8c97a' : '#8a6a26'} strokeWidth="2" />
    </svg>
  );
});

export function Crowns({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 300 220" role="img" aria-label="تاجان">
      <defs>
        <linearGradient id="au1" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f6e2a0" />
          <stop offset=".5" stopColor="#c9a24a" />
          <stop offset="1" stopColor="#7d5e20" />
        </linearGradient>
        <linearGradient id="au2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f0d6a8" />
          <stop offset=".5" stopColor="#b88a5a" />
          <stop offset="1" stopColor="#6e4a2a" />
        </linearGradient>
      </defs>
      <g transform="translate(18 40) rotate(-8 70 70)">
        <path d="M10 120 L22 40 L52 82 L72 24 L92 82 L122 40 L134 120 Z" fill="url(#au1)" stroke="#5d4317" strokeWidth="2" />
        <rect x="6" y="118" width="132" height="20" rx="5" fill="url(#au1)" stroke="#5d4317" strokeWidth="2" />
        <circle cx="72" cy="22" r="7" fill="#3d8aa3" stroke="#e8c97a" strokeWidth="2" />
        <circle cx="22" cy="38" r="5" fill="#e8c97a" />
        <circle cx="122" cy="38" r="5" fill="#e8c97a" />
        <circle cx="72" cy="128" r="5" fill="#3d8aa3" />
      </g>
      <g transform="translate(146 46) rotate(8 70 70)">
        <path d="M14 120 L26 52 L50 84 L70 34 L90 84 L114 52 L126 120 Z" fill="url(#au2)" stroke="#5a3a1e" strokeWidth="2" />
        <rect x="10" y="118" width="120" height="18" rx="5" fill="url(#au2)" stroke="#5a3a1e" strokeWidth="2" />
        <circle cx="70" cy="32" r="7" fill="#b25a73" stroke="#f0d6a8" strokeWidth="2" />
        <circle cx="26" cy="50" r="5" fill="#f0d6a8" />
        <circle cx="114" cy="50" r="5" fill="#f0d6a8" />
        <circle cx="70" cy="127" r="5" fill="#b25a73" />
      </g>
      <path d="M90 200 Q150 226 210 200" stroke="#c9a24a" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <circle cx="150" cy="211" r="4" fill="#c9a24a" />
    </svg>
  );
}
