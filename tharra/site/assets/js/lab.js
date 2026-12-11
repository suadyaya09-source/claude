// «التجارب» UI: curated catalog, bench with gram inputs, animated beaker, results.
import { h, $, $$, parseGrams, fmt, fmtSig, announce, prefersReducedMotion, ltr } from './util.js';
import {
  CATALOG, CATALOG_BY_ID, LOCKED, PRESETS, SUBSTANCES, MIN_GRAMS, MAX_GRAMS, MAX_ITEMS,
  classifyFreeText, evaluate, molarMass, prettyFormula, equationText, HAZARD_DEMO,
} from './lab-engine.js';

const bench = []; // [{id, raw}]
let lastResult = null;
let anims = [];

const nameOf = (s) => SUBSTANCES[s].ar;
const formulaOf = (s) => prettyFormula(SUBSTANCES[s].formula);

export function initLab(root) {
  const catalog = h('section', { class: 'panel catalog', 'aria-labelledby': 'cat-h' },
    h('h2', { id: 'cat-h' }, 'كتالوج المواد المعتمدة'),
    h('p', { class: 'hint' }, 'قائمة مغلقة من مواد منزلية وتعليمية منخفضة الخطورة. لا يمكن إضافة غيرها.'),
    h('h3', {}, 'مركّبات ومخاليط'),
    h('ul', { class: 'cat-list' }, CATALOG.filter((m) => m.kind !== 'element').map(catItem)),
    h('h3', {}, 'عناصر'),
    h('ul', { class: 'cat-list' }, CATALOG.filter((m) => m.kind === 'element').map(catItem)),
    h('h3', {}, 'مواد مشعة — للعرض فقط'),
    h('ul', { class: 'cat-list locked' }, LOCKED.map((e) => h('li', { class: 'cat-item is-locked' },
      h('span', { class: 'cat-name' }, `${e.ar} `, ltr(`(${e.sym})`, 'muted')),
      h('button', { type: 'button', class: 'btn btn-small', 'aria-label': `${e.ar}: مقفل، للعرض فقط`, 'data-testid': `locked-${e.sym}`, onclick: (ev) => { showBlocked(e); inlineCue(ev.currentTarget.closest('li'), { kind: 'blocked', text: `🔒 ${e.ar} مادة مشعة — للعرض فقط، لا تُضاف إلى الكأس.` }); } }, '🔒 مقفل')))),
    h('form', { class: 'other', id: 'other-form', onsubmit: onOther },
      h('label', { for: 'other-input', class: 'label' }, 'إضافة مادة أخرى'),
      h('div', { class: 'row' },
        h('input', { id: 'other-input', type: 'text', autocomplete: 'off', placeholder: 'اكتب اسم المادة', 'aria-describedby': 'other-msg' }),
        h('button', { type: 'submit', class: 'btn' }, 'تحقّق')),
      h('p', { id: 'other-msg', class: 'msg', role: 'status' }, 'تُقبل فقط مواد الكتالوج. أي مادة أخرى تُرفض وتُعدّ مجهولة، لا آمنة.')));

  const benchPanel = h('section', { class: 'panel bench', 'aria-labelledby': 'bench-h' },
    h('h2', { id: 'bench-h' }, 'طاولة التجربة'),
    h('div', { id: 'bench-cue-slot' }), // inline add feedback when arriving from an element card
    h('ol', { id: 'bench-list', class: 'bench-list', 'aria-label': 'المواد على الطاولة' }),
    h('p', { id: 'bench-empty', class: 'empty' }, `أضف من مادتين إلى ${MAX_ITEMS} مواد من `, h('a', { href: '#cat-h', onclick: (ev) => { ev.preventDefault(); $('#cat-h').scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); $('[data-add]')?.focus({ preventScroll: true }); } }, 'الكتالوج'), `، ثم أدخل الكتلة بالغرام (${MIN_GRAMS}–${MAX_GRAMS} غ) أو اختر مثالاً جاهزاً.`),
    h('div', { class: 'bench-actions' },
      h('button', { type: 'button', class: 'btn btn-primary', id: 'run-btn', onclick: () => { clearPresetStatus(); run(); } }, 'شغّل التجربة'),
      h('button', { type: 'button', class: 'btn', id: 'replay-btn', disabled: true, onclick: replay }, 'أعد التشغيل'),
      h('button', { type: 'button', class: 'btn', id: 'reset-btn', onclick: reset }, 'تجربة جديدة')));

  // one-press examples: first thing after the safety notice, before catalog and bench
  const presetsPanel = h('section', { class: 'panel presets-panel', id: 'presets', 'aria-labelledby': 'presets-h' },
    h('h2', { id: 'presets-h' }, 'جرّب مثالًا جاهزًا'),
    h('p', { class: 'hint', id: 'presets-hint' }, 'ضغطة واحدة تضع المواد والكميات المعتمدة على الطاولة وتشغّل التجربة. يمكنك بعدها تعديل الغرامات وإعادة التشغيل.'),
    h('div', { class: 'presets', role: 'group', 'aria-labelledby': 'presets-h', 'aria-describedby': 'presets-hint' },
      PRESETS.map((p, i) => h('button', { type: 'button', class: 'chip', 'data-preset': String(i), onclick: () => loadPreset(p) }, p.label))),
    h('div', { id: 'preset-status', class: 'preset-status', hidden: true }));

  const beakerPanel = h('section', { class: 'panel beaker-panel', 'aria-labelledby': 'beaker-h' },
    h('h2', { id: 'beaker-h' }, 'الكأس'),
    beakerSvg(),
    h('p', { id: 'beaker-caption', class: 'beaker-caption', 'aria-live': 'polite' }, 'الكأس فارغة.'));

  const results = h('section', { class: 'panel results', id: 'results', 'aria-labelledby': 'res-h', tabindex: '-1' },
    h('h2', { id: 'res-h' }, 'النتيجة'),
    h('div', { id: 'result-body' }, h('p', { class: 'hint' }, 'لم تُشغَّل تجربة بعد.')));

  const safety = h('aside', { class: 'safety', 'aria-label': 'تنبيه السلامة' },
    h('strong', {}, 'مختبر افتراضي للتعلّم فقط. '),
    'لا يقدّم إجراءات عملية ولا تعليمات تحضير. يحاكي فقط تجارب منخفضة الخطورة من قائمة معتمدة مسبقاً بمطابقة تامة للمواد، ولا يتنبأ بتفاعلات غير مدرجة. المواد المشعة والنووية للعرض فقط.');

  const demo = h('details', { class: 'demo' },
    h('summary', {}, 'وضع العرض التوضيحي (للاختبار)'),
    h('p', { class: 'hint' }, 'يعرض شكل حالة التحذير العامة في الواجهة دون أي مواد أو كميات أو تفاعل.'),
    h('button', { type: 'button', class: 'btn btn-danger-outline', id: 'hazard-demo-btn', onclick: showHazardDemo }, 'اعرض حالة الخطر العامة'));

  root.append(safety, presetsPanel, h('div', { class: 'lab-grid' }, catalog, h('div', { class: 'lab-main' }, benchPanel, h('div', { class: 'lab-out' }, beakerPanel, results))), demo);
  renderBench();
}

function catItem(m) {
  const M = m.substance ? molarMass(m.substance) : null;
  return h('li', { class: 'cat-item' },
    h('i', { class: 'mat-dot', 'aria-hidden': 'true', vars: { '--c': m.color } }),
    h('span', { class: 'cat-name' }, m.ar,
      h('small', {}, m.substance ? [ltr(formulaOf(m.substance), 'formula'), ' · ', ltr(`M ≈ ${fmt(M, 3)} g/mol`)] : m.desc)),
    h('button', { type: 'button', class: 'btn btn-small', 'data-add': m.id, 'aria-label': `أضف ${m.ar}`, onclick: (ev) => addMaterial(m.id, undefined, { anchor: ev.currentTarget.closest('li') }) }, 'أضف'));
}

// Returns 'added' | 'duplicate' | 'full' | null. Only a successful addition animates;
// duplicates and a full bench get static text feedback and leave the beaker untouched.
export function addMaterial(id, grams, { anchor = null } = {}) {
  const mat = CATALOG_BY_ID.get(id);
  if (!mat) return null;
  if (bench.some((b) => b.id === id)) {
    const text = `${mat.short} في الكأس مسبقاً — عدّل كتلته في «طاولة التجربة».`;
    announce(text);
    inlineCue(anchor, { kind: 'note', text });
    focusGramIfVisible(id);
    return 'duplicate';
  }
  if (bench.length >= MAX_ITEMS) {
    const text = `الحد الأقصى ${MAX_ITEMS} مواد في التجربة الواحدة — أزل مادة أولاً.`;
    setMsg(text, 'warn');
    announce(text);
    inlineCue(anchor, { kind: 'warn', text });
    return 'full';
  }
  bench.push({ id, raw: grams != null ? String(grams) : '' });
  clearPresetStatus();
  renderBench();
  drawStaged(id); // short pour (liquids) or drop (solids) into the beaker, before any run
  const where = beakerOffscreen();
  if (where) {
    // beaker not in view (e.g. phone, catalog scrolled): show the pour where the user is; never scroll
    inlineCue(anchor || $('#bench-cue-slot'), {
      kind: 'added', color: mat.color, liquid: LIQUID_IDS.has(id),
      text: `✓ أُضيف ${mat.short} إلى الكأس (${bench.length}/${MAX_ITEMS})${where === 'above' ? ' — الكأس أعلى الصفحة ↑' : where === 'below' ? ' — الكأس أسفل ↓' : ''}`,
    });
  } else {
    clearCue();
  }
  focusGramIfVisible(id);
  return 'added';
}

function removeMaterial(id) {
  const i = bench.findIndex((b) => b.id === id);
  if (i >= 0) bench.splice(i, 1);
  clearPresetStatus();
  renderBench();
  clearCue();
  drawStaged(null);
  announce('أُزيلت المادة.');
}

function renderBench() {
  const list = $('#bench-list');
  list.replaceChildren(...bench.map((b) => {
    const mat = CATALOG_BY_ID.get(b.id);
    const v = parseGrams(b.raw, MIN_GRAMS, MAX_GRAMS);
    const showErr = b.touched && !v.ok;
    const input = h('input', {
      id: `g-${b.id}`, type: 'text', inputmode: 'decimal', value: b.raw, autocomplete: 'off',
      'aria-invalid': showErr ? 'true' : 'false', 'aria-describedby': `e-${b.id}`, class: 'grams',
      oninput: (ev) => { b.raw = ev.target.value; },
      onblur: (ev) => { b.raw = ev.target.value; b.touched = true; updateError(b); },
    });
    return h('li', { class: 'bench-item', 'data-id': b.id },
      h('i', { class: 'mat-dot', 'aria-hidden': 'true', vars: { '--c': mat.color } }),
      h('label', { for: `g-${b.id}` }, mat.ar),
      h('span', { class: 'gram-field' }, input, h('span', { class: 'unit' }, 'غ')),
      h('button', { type: 'button', class: 'btn btn-icon', 'aria-label': `أزل ${mat.short}`, onclick: () => removeMaterial(b.id) }, '✕'),
      h('p', { id: `e-${b.id}`, class: 'field-err' }, showErr ? v.error : ''));
  }));
  $('#bench-empty').hidden = bench.length > 0;
  syncCatalogButtons();
}

// persistent "added" state on the catalog buttons
function syncCatalogButtons() {
  for (const btn of $$('[data-add]')) {
    const m = CATALOG_BY_ID.get(btn.dataset.add);
    const on = bench.some((b) => b.id === m.id);
    btn.classList.toggle('is-added', on);
    btn.textContent = on ? '✓ أُضيف' : 'أضف';
    btn.setAttribute('aria-label', on ? `${m.ar}: في الكأس` : `أضف ${m.ar}`);
  }
}

function focusGramIfVisible(id) {
  // move focus to the grams field only when it is already on screen (no scrolling, no keyboard pop-up on touch)
  const input = $(`#g-${id}`);
  if (!input || !window.matchMedia('(pointer: fine)').matches) return;
  const r = input.getBoundingClientRect();
  if (r.top >= 0 && r.bottom <= window.innerHeight) input.focus({ preventScroll: true });
}

function updateError(b) {
  const v = parseGrams(b.raw, MIN_GRAMS, MAX_GRAMS);
  const input = $(`#g-${b.id}`);
  const err = $(`#e-${b.id}`);
  if (!input) return v;
  input.setAttribute('aria-invalid', v.ok ? 'false' : 'true');
  err.textContent = v.ok ? '' : v.error;
  return v;
}

function setMsg(text, kind = '') {
  const m = $('#other-msg');
  m.textContent = text;
  m.className = `msg ${kind}`;
}

function onOther(ev) {
  ev.preventDefault();
  const input = $('#other-input');
  const c = classifyFreeText(input.value);
  switch (c.kind) {
    case 'empty': setMsg('اكتب اسم مادة أولاً.', 'warn'); break;
    case 'catalog': {
      const res = addMaterial(c.id, undefined, { anchor: $('#other-form') });
      if (res === 'added') { setMsg(`«${input.value}» من الكتالوج وأُضيفت.`, 'ok'); input.value = ''; }
      else if (res === 'duplicate') setMsg(`«${input.value}» في الكأس مسبقاً.`, 'warn');
      break;
    }
    case 'radioactive': setMsg(`مرفوض: ${c.element.ar} مادة مشعة. المحتوى النووي والإشعاعي للعرض فقط.`, 'danger'); showBlocked(c.element); break;
    case 'not-in-catalog': setMsg(`غير مدعوم: ${c.element.ar} ليس ضمن كتالوج المختبر. هذا لا يعني أنه آمن؛ سلامته غير مقيَّمة هنا، لذلك لا يُحاكى.`, 'warn'); break;
    default: setMsg(`مرفوض: «${input.value}» ليست ضمن الكتالوج المعتمد. مادة مجهولة — لا تُعدّ آمنة ولا تُحاكى.`, 'warn');
  }
  announce($('#other-msg').textContent);
}

function loadPreset(p) {
  clearCue();
  bench.length = 0;
  for (const [id, g] of p.items) bench.push({ id, raw: String(g) });
  renderBench();
  announce(`تم تحميل المثال: ${p.label}`);
  run();
  showPresetStatus(p);
}

function showPresetStatus(p) {
  for (const chip of $$('[data-preset]')) {
    if (PRESETS[Number(chip.dataset.preset)] === p) chip.setAttribute('aria-current', 'true');
    else chip.removeAttribute('aria-current');
  }
  const state = $('#result-body .state-title')?.textContent || '';
  const started = Boolean(lastResult);
  const box = $('#preset-status');
  box.replaceChildren(
    h('p', {}, h('strong', {}, started ? '▶ بدأت التجربة: ' : 'لم تبدأ: '), `${p.label} — ${state}.`),
    h('button', { type: 'button', class: 'btn btn-small', id: 'preset-jump', onclick: jumpToResult }, started ? 'اعرض الكأس والنتيجة ↓' : 'اعرض النتيجة ↓'));
  box.hidden = false;
}

function clearPresetStatus() {
  const box = $('#preset-status');
  if (!box || box.hidden) return;
  box.hidden = true;
  box.replaceChildren();
  for (const chip of $$('[data-preset]')) chip.removeAttribute('aria-current');
}

// user-requested jump to the beaker and result (never automatic); focus goes to the result
function jumpToResult() {
  const target = $('.lab-out');
  const header = $('.site-header')?.getBoundingClientRect().height || 0;
  const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - header - 8);
  window.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  $('#results').focus({ preventScroll: true });
}

function reset() {
  clearCue();
  clearPresetStatus();
  bench.length = 0;
  lastResult = null;
  stopAnims();
  renderBench();
  drawBeaker(null, { instant: true });
  $('#beaker-caption').textContent = 'الكأس فارغة.';
  $('#result-body').replaceChildren(h('p', { class: 'hint' }, 'لم تُشغَّل تجربة بعد.'));
  $('#replay-btn').disabled = true;
  $('#results').className = 'panel results';
  setMsg('تُقبل فقط مواد الكتالوج. أي مادة أخرى تُرفض وتُعدّ مجهولة، لا آمنة.');
  announce('بدأت تجربة جديدة. الطاولة فارغة.');
  $('#run-btn').focus();
}

function run() {
  for (const b of bench) {
    const input = $(`#g-${b.id}`);
    if (input) b.raw = input.value;
    b.touched = true;
  }
  const parsed = bench.map((b) => ({ b, v: updateError(b) }));
  const bad = parsed.filter((p) => !p.v.ok);
  if (bench.length < 2) {
    showResult({ status: 'invalid', errors: ['أضف مادتين على الأقل من الكتالوج.'] });
    return;
  }
  if (bad.length) {
    showResult({ status: 'invalid', errors: bad.map((p) => `${CATALOG_BY_ID.get(p.b.id).short}: ${p.v.error}`) });
    $(`#g-${bad[0].b.id}`)?.focus();
    return;
  }
  const result = evaluate(parsed.map((p) => ({ id: p.b.id, grams: p.v.value })));
  showResult(result);
}

function replay() {
  if (lastResult) {
    drawBeaker(lastResult, { instant: false });
    announce('أُعيد تشغيل الحركة نفسها.');
  }
}

function showBlocked(e) {
  clearPresetStatus();
  lastResult = null;
  $('#replay-btn').disabled = true;
  stopAnims();
  drawBeaker(null, { instant: true, locked: true });
  $('#beaker-caption').textContent = 'لا محاكاة: مادة مشعة مقفلة.';
  const res = $('#results');
  res.className = 'panel results state-blocked';
  $('#result-body').replaceChildren(
    h('p', { class: 'state-title', 'data-state': 'blocked-radioactive' }, '🔒 محظور: مادة مشعة'),
    h('p', {}, `${e.ar} (${e.sym}) لا نظير مستقراً له. المحتوى النووي والإشعاعي في «ذَرّة» للقراءة فقط: يمكنك تصفح بياناته في الجدول، لكنه لا يُضاف إلى التجارب ولا يُحاكى.`));
  announce('محظور: مادة مشعة للعرض فقط.');
}

function showHazardDemo() {
  clearPresetStatus();
  lastResult = null;
  $('#replay-btn').disabled = true;
  stopAnims();
  drawBeaker(null, { instant: true, hazard: true });
  $('#beaker-caption').textContent = 'معاينة حالة تحذير — لا توجد مواد في الكأس.';
  const res = $('#results');
  res.className = 'panel results state-hazard';
  $('#result-body').replaceChildren(
    h('p', { class: 'state-title', role: 'alert', 'data-state': 'hazard-demo' }, `⚠ ${HAZARD_DEMO.title}`),
    h('p', {}, HAZARD_DEMO.body),
    h('p', { class: 'tag' }, 'عرض توضيحي / اختبار'));
  res.focus();
}

function showResult(r) {
  stopAnims();
  const body = $('#result-body');
  const res = $('#results');
  body.replaceChildren();
  lastResult = null;
  $('#replay-btn').disabled = true;

  if (r.status === 'invalid') {
    res.className = 'panel results state-invalid';
    body.append(h('p', { class: 'state-title', 'data-state': 'invalid' }, 'تحقّق من المدخلات'), h('ul', {}, r.errors.map((e) => h('li', {}, e))));
    drawStaged(null);
    $('#beaker-caption').textContent = 'لم تبدأ التجربة.';
    announce(r.errors.join(' '));
    return;
  }
  if (r.status === 'blocked-radioactive') {
    showBlocked({ ar: 'مادة مشعة', sym: '?' });
    return;
  }
  if (r.status === 'unknown-material') {
    res.className = 'panel results state-unknown';
    body.append(h('p', { class: 'state-title', 'data-state': 'unknown-material' }, 'مادة غير مدعومة'), h('p', {}, 'تحتوي الطاولة على مادة خارج الكتالوج؛ تُعدّ مجهولة لا آمنة، ولا تُحاكى.'));
    drawBeaker(null, { instant: true });
    return;
  }
  if (r.status === 'unavailable') {
    res.className = 'panel results state-unavailable';
    body.append(
      h('p', { class: 'state-title', 'data-state': 'unavailable' }, 'التجربة غير متاحة'),
      h('p', {}, 'هذه التوليفة غير موجودة في قائمة التجارب المعتمدة، و«ذَرّة» لا يتنبأ بنتائج التفاعلات.'),
      h('p', { class: 'note' }, 'عدم الإتاحة ≠ «لا يحدث تفاعل» و≠ «آمن»: النتيجة ببساطة غير معروفة لهذا النموذج. جرّب أحد الأمثلة الجاهزة.'));
    drawBeaker(null, { instant: true });
    $('#beaker-caption').textContent = 'لا محاكاة لهذه التوليفة.';
    announce('التجربة غير متاحة.');
    res.focus();
    return;
  }

  // ok
  lastResult = r;
  $('#replay-btn').disabled = false;
  const exp = r.experiment;
  const kind = r.type === 'reaction' ? 'reaction' : r.type === 'none' ? 'none' : 'physical';
  res.className = `panel results state-${kind}`;
  const label = { reaction: 'تفاعل كيميائي (نموذج معتمد)', physical: 'خلط فيزيائي — ليس تفاعلاً كيميائياً', none: 'لا يحدث تفاعل' }[kind];
  body.append(h('p', { class: 'state-title', 'data-state': kind }, label), h('p', { class: 'exp-title' }, exp.title));

  const scroll = (t) => h('div', { class: 'table-scroll' }, t);
  const inTable = h('table', { class: 'data' },
    h('caption', {}, 'المواد قبل التجربة'),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'المادة'), h('th', { scope: 'col' }, 'الكتلة (غ)'))),
    h('tbody', {}, r.inputs.map((i) => h('tr', {}, h('th', { scope: 'row' }, i.mat.ar), h('td', {}, ltr(fmt(i.grams)))))),
    h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'المجموع'), h('td', { 'data-testid': 'total-before' }, ltr(fmt(r.totalBefore))))));

  if (r.type === 'reaction') {
    body.append(
      h('div', { class: 'equation', 'aria-label': `المعادلة الموزونة: ${equationText(exp)}` },
        h('span', { class: 'eq-label' }, 'المعادلة الموزونة'),
        ltr(equationText(exp), 'eq')),
      h('p', { class: 'note' }, exp.explain),
      scroll(inTable),
      scroll(h('table', { class: 'data', 'data-testid': 'reactants' },
        h('caption', {}, 'المتفاعلات: الكميات المولية'),
        h('thead', {}, h('tr', {}, ['المادة', 'الكتلة المتاحة (غ)', 'M (g/mol)', 'المول', 'المعامل', 'المول ÷ المعامل'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, r.reactants.map((x) => h('tr', { class: r.limiting === x.s ? 'is-limiting' : '' },
          h('th', { scope: 'row' }, nameOf(x.s), ' ', ltr(formulaOf(x.s), 'formula')),
          h('td', {}, ltr(fmt(x.grams))), h('td', {}, ltr(fmt(x.M, 3))), h('td', {}, ltr(fmtSig(x.mol))),
          h('td', {}, ltr(String(x.coef))), h('td', {}, ltr(fmtSig(x.extent)))))))),
      h('p', { class: 'limiting', 'data-testid': 'limiting' }, r.stoichiometric
        ? 'مزيج متكافئ: تُستهلك المتفاعلات كلها معاً دون فائض.'
        : r.nearStoichiometric
          ? `مزيج متكافئ ضمن دقة الإدخال: الفائض من ${nameOf(r.leftovers[0].s)} أقل من 0.0005 غ.`
          : [h('strong', {}, 'المتفاعل المحدِّد: '), `${nameOf(r.limiting)} — أصغر قيمة لـ «المول ÷ المعامل»، فيُستهلك كاملاً ويبقى فائض من الآخر.`]),
      h('p', { class: 'hint' }, r.needed.map((n) => `لاستهلاك كل ما سواه يلزم ${fmt(n.grams)} غ من ${nameOf(n.s)}.`).join(' ')),
      scroll(h('table', { class: 'data', 'data-testid': 'after' },
        h('caption', {}, 'بعد التفاعل'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'المادة'), h('th', { scope: 'col' }, 'الدور'), h('th', { scope: 'col' }, 'الكتلة (غ)'))),
        h('tbody', {},
          r.products.map((p) => h('tr', {}, h('th', { scope: 'row' }, nameOf(p.s), ' ', ltr(formulaOf(p.s), 'formula')), h('td', {}, p.gas ? 'ناتج (غاز)' : 'ناتج'), h('td', {}, ltr(fmt(p.grams))))),
          r.leftovers.map((l) => h('tr', { class: 'is-left' }, h('th', { scope: 'row' }, nameOf(l.s)), h('td', {}, 'فائض لم يتفاعل'), h('td', { 'data-testid': `left-${l.s}` }, ltr(fmt(l.grams))))),
          r.unchanged.map((u) => h('tr', {}, h('th', { scope: 'row' }, nameOf(u.s)), h('td', {}, 'موجود أصلاً ولم يتغير'), h('td', {}, ltr(fmt(u.grams)))))),
        h('tfoot', {}, h('tr', {}, h('th', { scope: 'row', colspan: '2' }, 'المجموع بعد التفاعل (مع الغاز)'), h('td', { 'data-testid': 'total-after' }, ltr(fmt(r.totalAfter))))))),
      h('div', { class: 'conservation', 'data-testid': 'conservation' },
        h('p', {}, h('strong', {}, 'حفظ الكتلة: '), `الكتلة قبل = ${fmt(r.totalBefore)} غ، والكتلة بعد (بما فيها الغاز) = ${fmt(r.totalAfter)} غ. الذرات لا تُفنى ولا تُستحدث، بل يُعاد ترتيبها.`),
        h('p', {}, h('strong', {}, 'في كأس مفتوحة: '), `في هذا النموذج يغادر غاز ثاني أكسيد الكربون (${fmt(r.gasLost)} غ) الكأس، فيبقى فيها ${fmt(r.inBeaker)} غ؛ لذلك يقرأ الميزان قيمة أقل رغم أن الكتلة الكلية محفوظة.`)));
  } else {
    body.append(
      h('p', { class: 'note' }, exp.explain),
      scroll(inTable),
      h('div', { class: 'conservation', 'data-testid': 'conservation' },
        h('p', {}, h('strong', {}, 'حفظ الكتلة: '), `الكتلة بعد الخلط = ${fmt(r.totalAfter)} غ = مجموع الكتل قبل الخلط. لا تتكوّن مواد جديدة.`)));
  }
  drawBeaker(r, { instant: false });
  announce(`${label}. ${exp.title}.`);
}

// ---------------------------------------------------------------- beaker
const NS = 'svg:';
function beakerSvg() {
  const svg = h(`${NS}svg`, { viewBox: '0 0 240 260', class: 'beaker', role: 'img', 'aria-labelledby': 'beaker-title', id: 'beaker' });
  svg.append(
    h(`${NS}title`, { id: 'beaker-title' }, 'كأس زجاجية فارغة'),
    h(`${NS}defs`, {}, h(`${NS}clipPath`, { id: 'beaker-clip' }, h(`${NS}path`, { d: 'M52 40 L52 222 Q52 236 66 236 L174 236 Q188 236 188 222 L188 40 Z' }))),
    h(`${NS}g`, { id: 'beaker-content', 'clip-path': 'url(#beaker-clip)' }),
    h(`${NS}path`, { class: 'glass', d: 'M44 30 L52 40 L52 222 Q52 236 66 236 L174 236 Q188 236 188 222 L188 40 L196 30' }),
    h(`${NS}g`, { class: 'ticks' }, [80, 120, 160, 200].map((y) => h(`${NS}line`, { x1: 178, x2: 188, y1: y, y2: y }))),
    h(`${NS}g`, { id: 'beaker-overlay' }));
  return svg;
}

function stopAnims() {
  for (const a of anims) a.cancel();
  anims = [];
}

function animate(el, keyframes, opts) {
  if (prefersReducedMotion()) {
    // final state only, no motion
    const last = keyframes[keyframes.length - 1];
    for (const [k, v] of Object.entries(last)) if (k !== 'offset' && k !== 'easing') el.style[k] = v;
    return null;
  }
  const a = el.animate(keyframes, { fill: 'both', ...opts });
  anims.push(a);
  return a;
}

function drawBeaker(r, { instant, locked, hazard } = {}) {
  stopAnims();
  const content = $('#beaker-content');
  const overlay = $('#beaker-overlay');
  content.replaceChildren();
  overlay.replaceChildren();
  const title = $('#beaker-title');
  if (locked) {
    overlay.append(h(`${NS}text`, { x: 120, y: 150, class: 'beaker-icon' }, '🔒'));
    title.textContent = 'كأس فارغة: المادة المشعة مقفلة ولا تُحاكى';
    return;
  }
  if (hazard) {
    overlay.append(h(`${NS}path`, { class: 'hazard-sign', d: 'M120 92 L160 168 L80 168 Z' }), h(`${NS}text`, { x: 120, y: 160, class: 'hazard-mark' }, '!'));
    title.textContent = 'معاينة تحذير عامة دون مواد';
    return;
  }
  if (!r) {
    title.textContent = 'كأس زجاجية فارغة';
    return;
  }
  const exp = r.experiment;
  const liquidInputs = r.inputs.filter((i) => ['water', 'vinegar'].includes(i.id));
  const solids = r.inputs.filter((i) => !['water', 'vinegar'].includes(i.id));
  const hasLiquid = liquidInputs.length > 0;
  const total = r.totalBefore;
  const steps = [];
  let t = 0;
  const D = instant ? 0 : 1;

  // liquid body
  const level = hasLiquid ? 150 : 0; // px of height
  const yTop = 236 - level;
  if (hasLiquid) {
    const color = exp.liquid || liquidInputs[0].mat.color;
    const liquid = h(`${NS}rect`, { x: 40, y: yTop, width: 160, height: level + 4, class: 'liquid', fill: color });
    content.append(liquid);
    animate(liquid, [{ transform: `translateY(${level}px)` }, { transform: 'translateY(0)' }], { duration: 900 * D, easing: 'ease-out' });
    steps.push(`صُبّ ${liquidInputs.map((l) => l.mat.short).join(' و')}`);
    t += 900;
  }
  // solids fall in as particles
  solids.forEach((s, si) => {
    const share = Math.max(0.15, s.grams / total);
    const n = Math.round(10 + share * 26);
    const g = h(`${NS}g`, { class: 'particles' });
    for (let k = 0; k < n; k++) {
      const x = 64 + ((k * 37 + si * 19) % 112);
      const settleY = exp.mode === 'dissolve' || (exp.mode === 'dissolve-settle' && s.id === 'salt') || r.type === 'reaction'
        ? yTop + 20 + ((k * 13) % Math.max(20, level - 40))
        : 226 - ((k * 7 + si * 9) % 22) - si * 6;
      const p = h(`${NS}circle`, { cx: x, cy: settleY, r: s.id === 'Cu' ? 4 : 2.6, fill: s.mat.color, class: 'particle' });
      g.append(p);
      const from = { transform: `translateY(${-(settleY - 10)}px)`, opacity: 0 };
      const delay = (t + si * 350 + (k % 6) * 40) * D;
      // dissolving (or reacting) particles fade away once in the liquid
      const dissolves = hasLiquid && (r.type === 'reaction' || exp.mode === 'dissolve' || (exp.mode === 'dissolve-settle' && s.id === 'salt'));
      if (dissolves) {
        animate(p, [from, { transform: 'translateY(0)', opacity: 1, offset: 0.3 }, { transform: 'translateY(0)', opacity: 1, offset: 0.55 }, { transform: 'translateY(0)', opacity: 0 }],
          { duration: 2400 * D, delay, easing: 'ease-out' });
      } else {
        animate(p, [from, { transform: 'translateY(0)', opacity: 1 }], { duration: 700 * D, delay, easing: 'cubic-bezier(.3,.7,.4,1)' });
      }
    }
    content.append(g);
    steps.push(`أُضيف ${s.mat.short}`);
  });
  t += 1200 + solids.length * 350;

  if (r.type === 'reaction') {
    // product tint + CO2 bubbles rising out of the open top
    const tint = h(`${NS}rect`, { x: 40, y: yTop, width: 160, height: level + 4, fill: exp.productColor, class: 'tint' });
    content.append(tint);
    animate(tint, [{ opacity: 0 }, { opacity: 0.55 }], { duration: 1200 * D, delay: t * D });
    const bubbleCount = Math.min(40, 10 + Math.round(r.gasLost * 4));
    const bubbles = h(`${NS}g`, { class: 'bubbles' });
    for (let k = 0; k < bubbleCount; k++) {
      const x = 62 + ((k * 29) % 116);
      const b = h(`${NS}circle`, { cx: x, cy: 228, r: 2 + (k % 3), class: 'bubble' });
      bubbles.append(b);
      animate(b, [{ transform: 'translateY(0)', opacity: 0 }, { opacity: 0.9, offset: 0.15 }, { transform: `translateY(${-(228 - 8)}px)`, opacity: 0 }],
        { duration: 2200 * D, delay: (t + (k * 97) % 2400) * D, easing: 'ease-in', iterations: 1 });
    }
    overlay.append(bubbles);
    const gasLabel = h(`${NS}text`, { x: 120, y: 20, class: 'gas-label' }, `↑ CO₂ ${fmt(r.gasLost)} غ يغادر`);
    overlay.append(gasLabel);
    animate(gasLabel, [{ opacity: 0 }, { opacity: 1 }], { duration: 600 * D, delay: (t + 900) * D });
    steps.push('تصاعدت فقاعات ثاني أكسيد الكربون وغادرت الكأس المفتوحة');
    if (r.leftovers.length) steps.push(`بقي فائض من ${r.leftovers.map((l) => nameOf(l.s)).join(' و')}`);
  } else if (exp.magnet) {
    const mag = h(`${NS}text`, { x: 120, y: 26, class: 'gas-label' }, 'يمكن فصل الحديد بمغناطيس');
    overlay.append(mag);
    animate(mag, [{ opacity: 0 }, { opacity: 1 }], { duration: 600 * D, delay: t * D });
    steps.push('تكوّن خليط جاف؛ يبقى الحديد قابلاً للفصل بمغناطيس');
  } else if (exp.mode === 'dissolve') {
    steps.push('ذابت المادة في الماء دون تكوّن مادة جديدة');
  } else if (exp.mode === 'settle' || exp.mode === 'dissolve-settle') {
    steps.push('ترسبت المادة غير الذائبة في القاع');
  } else {
    steps.push('اختلطت المساحيق دون تفاعل');
  }
  const caption = `${steps.join('، ثم ')}. الكتلة في الكأس الآن ${fmt(r.inBeaker)} غ.`;
  title.textContent = caption;
  $('#beaker-caption').textContent = caption;
}

// ---------------------------------------------------------------- staged (pre-run) beaker
// Shows what is in the beaker before «شغّل التجربة»: liquids as a body, solids resting at the
// bottom. Nothing is mixed, dissolved or reacted here; that only happens in drawBeaker(result).
const LIQUID_IDS = new Set(['water', 'vinegar']);
const STAGED_LEVEL = [0, 92, 136];

function stagedCaption(added) {
  const names = bench.map((b) => CATALOG_BY_ID.get(b.id).short).join('، ');
  const head = added ? `أُضيف ${CATALOG_BY_ID.get(added).short} إلى الكأس. ` : '';
  const tail = bench.length < 2 ? ' — أضف مادة ثانية على الأقل.' : '.';
  return `${head}في الكأس (${bench.length}/${MAX_ITEMS}): ${names}. لا خلط ولا محاكاة قبل «شغّل التجربة»${tail}`;
}

function drawStaged(newId = null) {
  if (!bench.length) {
    drawBeaker(null, { instant: true });
    $('#beaker-caption').textContent = 'الكأس فارغة.';
    return;
  }
  stopAnims();
  const content = $('#beaker-content');
  const overlay = $('#beaker-overlay');
  content.replaceChildren();
  overlay.replaceChildren();
  const motion = Boolean(newId) && !prefersReducedMotion();
  const liquids = bench.filter((b) => LIQUID_IDS.has(b.id));
  const solids = bench.filter((b) => !LIQUID_IDS.has(b.id));
  const level = STAGED_LEVEL[Math.min(liquids.length, 2)];
  const yTop = 236 - level;

  if (liquids.length) {
    const liquid = h(`${NS}rect`, { x: 40, y: yTop, width: 160, height: level + 4, class: 'liquid', fill: CATALOG_BY_ID.get(liquids[0].id).color });
    content.append(liquid);
    if (motion && LIQUID_IDS.has(newId)) {
      const rise = level - STAGED_LEVEL[Math.min(liquids.length - 1, 2)];
      const color = CATALOG_BY_ID.get(newId).color;
      const stream = h(`${NS}rect`, { x: 116, y: 24, width: 8, height: yTop - 18, rx: 4, class: 'pour-stream', fill: color });
      const ripple = h(`${NS}ellipse`, { cx: 120, cy: yTop, rx: 16, ry: 4, class: 'ripple' });
      overlay.append(stream, ripple);
      animate(stream, [{ transform: 'scaleY(0)', opacity: 1 }, { transform: 'scaleY(1)', opacity: 1, offset: 0.3 }, { transform: 'scaleY(1)', opacity: 1, offset: 0.72 }, { transform: 'scaleY(1)', opacity: 0 }], { duration: 1100, easing: 'ease-out' });
      animate(liquid, [{ transform: `translateY(${rise}px)` }, { transform: 'translateY(0)' }], { duration: 800, delay: 250, easing: 'ease-out' });
      animate(ripple, [{ transform: 'scale(0.3)', opacity: 0 }, { transform: 'scale(0.7)', opacity: 0.9, offset: 0.3 }, { transform: 'scale(1.6)', opacity: 0 }], { duration: 900, delay: 300, easing: 'ease-out' });
    }
  }

  solids.forEach((b, si) => {
    const mat = CATALOG_BY_ID.get(b.id);
    const fresh = motion && b.id === newId;
    const g = h(`${NS}g`, { class: 'particles' });
    for (let k = 0; k < 16; k++) {
      const x = 70 + ((k * 37 + si * 23) % 100);
      const y = 228 - ((k * 5 + si * 3) % 10) - si * 6;
      const p = h(`${NS}circle`, { cx: x, cy: y, r: b.id === 'Cu' ? 3.6 : 2.6, fill: mat.color, class: 'particle' });
      g.append(p);
      if (fresh) {
        // grains tip in from above the rim at the centre and fall to the bottom
        animate(p, [{ transform: `translate(${120 + ((k % 5) - 2) * 3 - x}px, ${18 - y}px)`, opacity: 0 }, { opacity: 1, offset: 0.12 }, { transform: 'translate(0px, 0px)', opacity: 1 }],
          { duration: 700, delay: k * 35, easing: 'cubic-bezier(.45,.05,.75,.6)' });
      }
    }
    (fresh ? overlay : content).append(g);
  });

  if (motion) {
    const label = h(`${NS}text`, { x: 120, y: 16, class: 'add-label' }, `+ ${CATALOG_BY_ID.get(newId).short}`);
    overlay.append(label);
    animate(label, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: 1600 });
  }
  const caption = stagedCaption(newId);
  $('#beaker-title').textContent = caption;
  $('#beaker-caption').textContent = caption;
}

// 'above' | 'below' | 'partial' when less than ~3/4 of the beaker is on screen, else null
function beakerOffscreen() {
  const el = $('#beaker');
  const r = el?.getBoundingClientRect();
  if (!r || !r.height) return null;
  const vh = window.innerHeight;
  const hdr = $('.site-header'); // sticky header covers the top of the viewport
  const top = hdr && getComputedStyle(hdr).position !== 'static' ? Math.max(0, hdr.getBoundingClientRect().bottom) : 0;
  if (r.bottom <= top) return 'above';
  if (r.top >= vh) return 'below';
  const seen = Math.min(r.bottom, vh) - Math.max(r.top, top);
  return seen >= r.height * 0.75 ? null : 'partial';
}

let cueTimer = 0;
function clearCue() {
  clearTimeout(cueTimer);
  for (const c of $$('.add-cue')) c.remove();
}

// Inline feedback next to the control the user pressed. Only kind 'added' animates
// (a mini pour into a small glass); notes for duplicates, full bench and blocked items are static.
function inlineCue(anchor, { kind, text, color = '#8ecdf7', liquid = false }) {
  clearCue();
  if (!anchor) return;
  const cue = h('div', { class: `add-cue is-${kind}`, 'data-testid': 'add-cue', 'data-kind': kind });
  const motion = kind === 'added' && !prefersReducedMotion();
  const starts = [];
  if (kind === 'added') {
    const svg = h(`${NS}svg`, { viewBox: '0 0 32 32', class: 'cue-beaker', 'aria-hidden': 'true', focusable: 'false' });
    const fill = h(`${NS}rect`, { x: 9, y: 18, width: 14, height: 9, class: 'cue-fill', fill: color });
    svg.append(fill);
    if (motion) {
      const drops = [0, 1, 2].map((k) => h(`${NS}circle`, { cx: 14 + k * 2, cy: 3, r: liquid ? 1.9 : 1.5, fill: color, class: 'cue-drop' }));
      svg.append(...drops);
      drops.forEach((d, k) => starts.push(() => d.animate([{ transform: 'translateY(0)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'translateY(17px)', opacity: 0 }],
        { duration: 600, delay: k * 140, iterations: 2, easing: 'ease-in', fill: 'both' })));
      starts.push(() => fill.animate([{ transform: 'scaleY(0.15)' }, { transform: 'scaleY(1)' }], { duration: 1300, easing: 'ease-out', fill: 'both' }));
    }
    svg.append(h(`${NS}path`, { class: 'cue-glass', d: 'M7 7 L8 8 L8 26 Q8 28 10 28 L22 28 Q24 28 24 26 L24 8 L25 7' }));
    cue.append(svg);
  }
  cue.append(h('span', {}, text));
  anchor.append(cue);
  for (const start of starts) start();
  cueTimer = setTimeout(() => cue.remove(), kind === 'added' ? 4500 : 6000);
}

export function _benchState() {
  return bench.map((b) => ({ ...b }));
}
export { reset as resetLab };
