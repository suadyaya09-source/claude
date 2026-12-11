// Periodic table (grid + list), search, family filters and legend.
import { h, $, $$, announce, normalizeText } from './util.js';
import { ELEMENTS, FAMILIES, FAMILY, METAL_CLASS, PHASE, gridPos, searchElements } from './data.js';

const state = { query: '', families: new Set(), view: null };
let openElement = () => {};

function tileLabel(e) {
  const w = e.saw ? `الوزن الذري القياسي ${e.saw.value}` : 'لا وزن ذري قياسي';
  return `${e.ar}، ${e.en}، الرمز ${e.sym}، العدد الذري ${e.z}، ${FAMILY[e.family].ar}، ${w}${e.radioactive ? '، مشع' : ''}`;
}

function buildGrid() {
  const grid = h('div', { class: 'ptable', dir: 'ltr', id: 'ptable', role: 'group', 'aria-label': 'الجدول الدوري: 18 مجموعة و7 دورات، مع صفّي اللانثانيدات والأكتينيدات' });
  for (let g = 1; g <= 18; g++) {
    const el = h('div', { class: 'gnum', 'aria-hidden': 'true' }, String(g));
    el.style.gridColumn = String(g + 1);
    el.style.gridRow = '1';
    grid.append(el);
  }
  for (let p = 1; p <= 7; p++) {
    const el = h('div', { class: 'pnum', 'aria-hidden': 'true' }, String(p));
    el.style.gridColumn = '1';
    el.style.gridRow = String(p + 1);
    grid.append(el);
  }
  // f-block markers in group 3, periods 6 and 7
  for (const [row, text, cls] of [[7, '57–71', 'fam-lanthanide'], [8, '89–103', 'fam-actinide']]) {
    const el = h('div', { class: `fmark ${cls}`, 'aria-hidden': 'true' }, text);
    el.style.gridColumn = '4';
    el.style.gridRow = String(row);
    grid.append(el);
  }
  for (const [row, text] of [[10, 'اللانثانيدات'], [11, 'الأكتينيدات']]) {
    const el = h('div', { class: 'frow-label', dir: 'rtl', 'aria-hidden': 'true' }, text);
    el.style.gridColumn = '1 / span 3';
    el.style.gridRow = String(row);
    grid.append(el);
  }
  const spacer = h('div', { class: 'fgap', 'aria-hidden': 'true' });
  spacer.style.gridRow = '9';
  spacer.style.gridColumn = '1 / -1';
  grid.append(spacer);

  for (const e of ELEMENTS) {
    const { col, row } = gridPos(e);
    const tile = h('button', {
      type: 'button',
      class: `tile fam-${e.family}`,
      'data-z': e.z,
      'aria-label': tileLabel(e),
      tabindex: e.z === 1 ? '0' : '-1',
      onclick: () => openElement(e.z, tile),
    },
    h('span', { class: 't-z' }, String(e.z)),
    e.radioactive ? h('span', { class: 't-rad', 'aria-hidden': 'true', title: 'مشع' }, '☢') : null,
    h('span', { class: 't-sym' }, e.sym),
    h('span', { class: 't-name', dir: 'rtl' }, e.ar),
    h('span', { class: 't-w' }, e.saw ? e.saw.value : '—'));
    tile.style.gridColumn = String(col + 1);
    tile.style.gridRow = String(row + 1 + (row >= 9 ? 0 : 0));
    tile.dataset.col = String(col);
    tile.dataset.row = String(row);
    grid.append(tile);
  }
  grid.addEventListener('keydown', onGridKey);
  return grid;
}

/** Roving focus with arrow keys across the table layout (visual, LTR). */
function onGridKey(ev) {
  const t = ev.target.closest('.tile');
  if (!t) return;
  const col = Number(t.dataset.col);
  const row = Number(t.dataset.row);
  const tiles = $$('.tile', ev.currentTarget);
  let next = null;
  const at = (c, r) => tiles.find((x) => Number(x.dataset.col) === c && Number(x.dataset.row) === r);
  const scan = (dc, dr) => {
    let c = col + dc;
    let r = row + dr;
    for (let i = 0; i < 20; i++) {
      if (c < 1 || c > 18 || r < 1 || r > 10) return null;
      const f = at(c, r);
      if (f) return f;
      c += dc;
      r += dr;
    }
    return null;
  };
  switch (ev.key) {
    case 'ArrowRight': next = scan(1, 0); break;
    case 'ArrowLeft': next = scan(-1, 0); break;
    case 'ArrowDown': next = scan(0, 1); break;
    case 'ArrowUp': next = scan(0, -1); break;
    case 'Home': next = tiles[0]; break;
    case 'End': next = tiles[tiles.length - 1]; break;
    default: return;
  }
  ev.preventDefault();
  if (next) focusTile(next);
}

function focusTile(tile) {
  for (const x of $$('.ptable .tile')) x.tabIndex = -1;
  tile.tabIndex = 0;
  tile.focus();
}

function buildList() {
  const list = h('ol', { class: 'elist', id: 'elist', 'aria-label': 'قائمة العناصر' });
  for (const e of ELEMENTS) {
    const li = h('li', { class: `erow fam-${e.family}`, 'data-z': e.z },
      h('button', { type: 'button', class: 'erow-btn', 'aria-label': tileLabel(e), onclick: (ev) => openElement(e.z, ev.currentTarget) },
        h('span', { class: 'e-z' }, String(e.z)),
        h('span', { class: 'e-sym', dir: 'ltr' }, e.sym),
        h('span', { class: 'e-names' },
          h('span', { class: 'e-ar' }, e.ar),
          h('span', { class: 'e-en', dir: 'ltr' }, e.en)),
        h('span', { class: 'e-fam' }, h('i', { class: 'swatch', 'aria-hidden': 'true' }), FAMILY[e.family].ar),
        h('span', { class: 'e-w', dir: 'ltr' }, e.saw ? e.saw.value : '—'),
        h('span', { class: 'e-meta' }, `${METAL_CLASS[e.metal]} · ${e.phase ? PHASE[e.phase] : 'الحالة غير معروفة'}${e.radioactive ? ' · مشع ☢' : ''}`)));
    list.append(li);
  }
  return list;
}

function buildLegend() {
  const legend = h('div', { class: 'legend', role: 'group', 'aria-label': 'مفتاح الألوان وتصفية العائلات' });
  for (const f of FAMILIES) {
    const count = ELEMENTS.filter((e) => e.family === f.id).length;
    legend.append(h('button', {
      type: 'button', class: `chip fam-${f.id}`, 'aria-pressed': 'false', 'data-family': f.id,
      onclick: (ev) => toggleFamily(f.id, ev.currentTarget),
    }, h('i', { class: 'swatch', 'aria-hidden': 'true' }), f.ar, h('span', { class: 'chip-count' }, String(count))));
  }
  legend.append(h('button', { type: 'button', class: 'chip chip-reset', id: 'family-reset', onclick: resetFilters }, 'عرض الكل'));
  return legend;
}

function toggleFamily(id, btn) {
  if (state.families.has(id)) state.families.delete(id);
  else state.families.add(id);
  btn.setAttribute('aria-pressed', String(state.families.has(id)));
  apply();
}

function resetFilters() {
  state.families.clear();
  state.query = '';
  $('#search').value = '';
  for (const b of $$('.legend .chip[data-family]')) b.setAttribute('aria-pressed', 'false');
  apply();
}

function matches() {
  const found = searchElements(state.query);
  const out = new Set();
  for (const e of ELEMENTS) {
    if (found && !found.has(e.z)) continue;
    if (state.families.size && !state.families.has(e.family)) continue;
    out.add(e.z);
  }
  return out;
}

function apply() {
  const m = matches();
  const filtering = state.query.trim() !== '' || state.families.size > 0;
  for (const t of $$('.ptable .tile')) t.classList.toggle('is-dim', filtering && !m.has(Number(t.dataset.z)));
  for (const r of $$('.elist .erow')) r.hidden = !m.has(Number(r.dataset.z));
  const n = m.size;
  const status = $('#result-count');
  status.textContent = filtering ? (n ? `${n} عنصر مطابق` : 'لا توجد نتائج مطابقة') : 'كل العناصر الـ118';
  $('#no-results').hidden = n !== 0;
  return m;
}

function setView(view) {
  state.view = view;
  $('#grid-wrap').hidden = view !== 'grid';
  $('#elist').hidden = view !== 'list';
  for (const b of $$('.viewtoggle button')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
}

export function initTable(root, { onOpen }) {
  openElement = onOpen;
  const search = h('input', {
    id: 'search', type: 'search', class: 'search', autocomplete: 'off', spellcheck: 'false',
    placeholder: 'حديد، Iron، Fe أو 26', 'aria-describedby': 'search-help',
    enterkeyhint: 'search',
  });
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.query = search.value;
      const m = apply();
      announce($('#result-count').textContent);
      if (m.size === 1 && state.view === 'grid') {
        /* keep focus in the box; Enter opens */
      }
    }, 120);
  });
  search.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      state.query = search.value;
      const m = apply();
      const first = ELEMENTS.find((e) => m.has(e.z));
      if (first && state.query.trim()) openElement(first.z, search);
    }
  });

  const toolbar = h('div', { class: 'toolbar' },
    h('div', { class: 'searchbox' },
      h('label', { for: 'search', class: 'label' }, 'ابحث عن عنصر'),
      search,
      h('p', { id: 'search-help', class: 'hint' }, 'بالاسم العربي أو الإنجليزي أو الرمز أو العدد الذري. اضغط Enter لفتح أول نتيجة.')),
    h('div', { class: 'viewtoggle', role: 'group', 'aria-label': 'طريقة العرض' },
      h('button', { type: 'button', 'data-view': 'grid', 'aria-pressed': 'false', onclick: () => setView('grid') }, 'الجدول'),
      h('button', { type: 'button', 'data-view': 'list', 'aria-pressed': 'false', onclick: () => setView('list') }, 'القائمة')));

  const grid = buildGrid();
  const gridWrap = h('div', { class: 'grid-wrap', id: 'grid-wrap' },
    h('p', { class: 'hint scroll-hint' }, 'اسحب أفقياً لرؤية الجدول كاملاً، أو انتقل إلى «القائمة».'),
    h('div', { class: 'grid-scroll', tabindex: '-1' }, grid));

  root.append(
    toolbar,
    buildLegend(),
    h('p', { class: 'legend-notes' },
      h('span', {}, h('b', { 'aria-hidden': 'true' }, '☢'), ' لا نظير مستقراً له (مشع)'),
      h('span', {}, h('b', {}, '—'), ' لا وزن ذري قياسي (IUPAC)'),
      h('span', {}, 'الرقم أسفل الرمز: الوزن الذري القياسي المختصر')),
    h('p', { id: 'result-count', class: 'result-count', role: 'status' }, 'كل العناصر الـ118'),
    h('p', { id: 'no-results', class: 'empty', hidden: true }, 'لا يوجد عنصر بهذا الاسم أو الرمز أو العدد. جرّب «أكسجين» أو «O» أو «8».'),
    gridWrap,
    buildList(),
  );
  setView(window.matchMedia('(max-width: 760px)').matches ? 'list' : 'grid');
  apply();
  return { focusTile: (z) => { const t = $(`.ptable .tile[data-z="${z}"]`); if (t && state.view === 'grid') focusTile(t); } };
}

export const _test = { normalizeText };
