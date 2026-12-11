// Simplified shell ("Bohr-style") diagram. Deliberately schematic:
// shells are drawn as rings, electron positions are symbolic, nothing is to scale.
import { h } from './util.js';
import { SHELL_LETTERS } from './data.js';

const NS = 'svg:';

export function atomDiagram({ element, isotope, animate, onShellFocus }) {
  const size = 320;
  const c = size / 2;
  const shells = element.shells;
  const inner = 50;
  const outer = 146;
  const step = shells.length > 1 ? (outer - inner) / (shells.length - 1) : 0;
  const titleId = `atom-title-${element.z}`;

  const svg = h(`${NS}svg`, {
    viewBox: `0 0 ${size} ${size}`,
    class: `atom${animate ? ' is-animated' : ''}`,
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
  nucleus.append(h(`${NS}circle`, { cx: c, cy: c, r: 34, class: 'nucleus-core' }));
  nucleus.append(h(`${NS}text`, { x: c, y: c - 4, class: 'nucleus-text' }, `p⁺ ${element.z}`));
  nucleus.append(h(`${NS}text`, { x: c, y: c + 14, class: 'nucleus-text n' }, `n⁰ ${isotope.n}`));
  svg.append(nucleus);
  return svg;
}
