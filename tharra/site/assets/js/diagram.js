// Simplified shell ("Bohr-style") diagram. Deliberately schematic:
// shells are drawn as rings, electron positions are symbolic, nothing is to scale.
import { h } from './util.js';
import { SHELL_LETTERS } from './data.js';

const NS = 'svg:';

export function atomDiagram({ element, isotope, animate, animateNucleus = false, onShellFocus }) {
  const size = 320;
  const c = size / 2;
  const shells = element.shells;
  const inner = 50;
  const outer = 146;
  const step = shells.length > 1 ? (outer - inner) / (shells.length - 1) : 0;
  const titleId = `atom-title-${element.z}`;

  const svg = h(`${NS}svg`, {
    viewBox: `0 0 ${size} ${size}`,
    class: `atom${animate ? ' is-animated' : ''}${animateNucleus && isotope.n > 0 ? ' nuc-animated' : ''}`,
    role: 'group',
    'aria-labelledby': titleId,
  });
  svg.append(
    h(`${NS}title`, { id: titleId }, `مخطط تبسيطي لذرة ${element.ar}: ${element.z} بروتوناً و${isotope.n} نيوتروناً في النواة، و${element.z} إلكتروناً موزعة على ${shells.length} أغلفة`),
  );

  shells.forEach((count, i) => {
    const r = inner + i * step;
    const g = h(`${NS}g`, {
      class: 'shell',
      tabindex: '0',
      role: 'img',
      'aria-label': `الغلاف ${i + 1} (${SHELL_LETTERS[i]}): ${count} إلكترون`,
      dataset: { shell: String(i + 1) },
    });
    g.append(h(`${NS}circle`, { cx: c, cy: c, r, class: 'ring' }));
    const spin = h(`${NS}g`, { class: 'spin', vars: { '--dur': `${18 + i * 7}s`, '--dir': i % 2 ? 'reverse' : 'normal' } });
    for (let k = 0; k < count; k++) {
      const a = (2 * Math.PI * k) / count + i * 0.35;
      spin.append(h(`${NS}circle`, { cx: (c + r * Math.cos(a)).toFixed(2), cy: (c + r * Math.sin(a)).toFixed(2), r: count > 18 ? 3.2 : 4.2, class: 'electron' }));
    }
    g.append(spin);
    g.append(h(`${NS}text`, { x: c, y: c - r - 4, class: 'shell-label' }, SHELL_LETTERS[i]));
    const notify = () => onShellFocus?.(i, count);
    g.addEventListener('focus', notify);
    g.addEventListener('mouseenter', notify);
    g.addEventListener('click', notify);
    svg.append(g);
  });

  const nucleus = h(`${NS}g`, { class: 'nucleus' });
  nucleus.append(h(`${NS}circle`, { cx: c, cy: c, r: NUCLEUS_R, class: 'nucleus-core' }));
  nucleus.append(nucleons(element.z, isotope.n, c));
  // key: same colours as the nucleons, outside the outermost shell (bottom corner)
  const key = h(`${NS}g`, { class: 'nucleus-legend' });
  key.append(
    h(`${NS}circle`, { cx: 262, cy: 291, r: 4.5, class: 'proton-key' }),
    h(`${NS}text`, { x: 271, y: 295, class: 'nucleus-text' }, `p⁺ ${element.z}`),
    h(`${NS}circle`, { cx: 262, cy: 309, r: 4.5, class: 'neutron-key' }),
    h(`${NS}text`, { x: 271, y: 313, class: 'nucleus-text n' }, `n⁰ ${isotope.n}`));
  nucleus.append(key);
  svg.append(nucleus);
  return svg;
}

// ------------------------------------------------------------------ nucleus
// Every nucleon is drawn (Z protons, N neutrons of the selected isotope), packed on a
// sunflower spiral inside the nucleus circle. Each neutron gets its own small, slow drift
// (amplitude, direction, period and phase differ), applied by CSS only when the svg has
// .nuc-animated. Purely illustrative: nucleons have no fixed positions or paths.
const NUCLEUS_R = 36;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function seeded(z, k) {
  const x = Math.sin(k * 12.9898 + z * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function nucleons(z, n, c) {
  const a = z + n;
  const nr = Math.min(6.2, Math.max(1.5, (0.86 * NUCLEUS_R) / Math.sqrt(a)));
  const amp = Math.min(2.6, Math.max(1, nr * 0.42));
  const rp = Math.max(0, NUCLEUS_R - nr - amp - 0.8); // drift never leaves the circle
  const protons = h(`${NS}g`, { class: 'protons' });
  const neutrons = h(`${NS}g`, { class: 'neutrons' });
  // which packing slots hold neutrons: a fixed, well-mixed choice (no spiral banding)
  const neutronSlots = new Set([...Array(a).keys()].sort((p, q) => seeded(z + 500, p) - seeded(z + 500, q)).slice(0, n));
  let j = 0;
  for (let i = 0; i < a; i++) {
    const rr = a === 1 ? 0 : rp * Math.sqrt((i + 0.5) / a);
    const th = i * GOLDEN;
    const cx = (c + rr * Math.cos(th)).toFixed(2);
    const cy = (c + rr * Math.sin(th)).toFixed(2);
    if (!neutronSlots.has(i)) {
      protons.append(h(`${NS}circle`, { cx, cy, r: nr.toFixed(2), class: 'proton' }));
      continue;
    }
    const t1 = seeded(z, 4 * j + 1) * 2 * Math.PI;
    const t2 = t1 + Math.PI * (0.55 + 0.8 * seeded(z, 4 * j + 2));
    const dur = 2.4 + 1.8 * seeded(z, 4 * j + 3);
    const px = (v) => `${v.toFixed(2)}px`;
    neutrons.append(h(`${NS}circle`, {
      cx, cy, r: nr.toFixed(2), class: 'neutron',
      vars: {
        '--nx1': px(amp * Math.cos(t1)), '--ny1': px(amp * Math.sin(t1)),
        '--nx2': px(0.8 * amp * Math.cos(t2)), '--ny2': px(0.8 * amp * Math.sin(t2)),
        '--nd': `${dur.toFixed(2)}s`, '--ndl': `${(-seeded(z, 4 * j + 4) * dur).toFixed(2)}s`,
      },
    }));
    j++;
  }
  const g = h(`${NS}g`, { class: 'nucleons', 'aria-hidden': 'true' });
  g.append(protons, neutrons);
  return g;
}
