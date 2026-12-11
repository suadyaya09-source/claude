// «ذَرّة» — app shell: hash routing, motion preference, sources page.
import { h, $, $$, announce } from './util.js';
import { ELEMENTS, SOURCES } from './data.js';
import { initTable } from './table.js';
import { initDetails, openDetails, closeDetails, isOpen, stepDetails } from './details.js';
import { initLab, addMaterial } from './lab.js';
import { initCompare, setCompare, compareWith, getCompare } from './compare.js';

const VIEWS = ['table', 'lab', 'compare', 'sources'];
let tableApi;
let suppressHash = false;

function show(view) {
  for (const v of VIEWS) {
    const sec = $(`#view-${v}`);
    sec.hidden = v !== view;
  }
  for (const a of $$('.nav a')) {
    if (a.dataset.view === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${{ table: 'الجدول الدوري', lab: 'التجارب', compare: 'المقارنة', sources: 'المصادر والمنهجية' }[view]} — ذَرّة`;
}

function setHash(hash) {
  if (location.hash === hash) return;
  suppressHash = true;
  history.replaceState(null, '', hash);
  suppressHash = false;
}

function navigate(hash) {
  history.pushState(null, '', hash);
  route();
}

function route() {
  if (suppressHash) return;
  const hash = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const [view, a, b] = hash.split('/');
  if (view === 'element' && Number(a) >= 1 && Number(a) <= 118) {
    show('table');
    openDetails(Number(a), $(`.ptable .tile[data-z="${a}"]`) || undefined);
    return;
  }
  if (isOpen()) closeDetails();
  if (view === 'compare') {
    show('compare');
    if (a && b) setCompare(Number(a), Number(b));
    return;
  }
  show(VIEWS.includes(view) ? view : 'table');
}

function initMotion() {
  const btn = $('#motion-toggle');
  const stored = localStorage.getItem('tharra-reduce-motion');
  const apply = (on) => {
    document.documentElement.classList.toggle('reduce-motion', on);
    btn.setAttribute('aria-pressed', String(on));
  };
  apply(stored === '1');
  btn.addEventListener('click', () => {
    const on = btn.getAttribute('aria-pressed') !== 'true';
    apply(on);
    try { localStorage.setItem('tharra-reduce-motion', on ? '1' : '0'); } catch { /* private mode */ }
    announce(on ? 'تم تقليل الحركة.' : 'الحركة مفعّلة (ما لم يطلب نظامك تقليلها).');
  });
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const note = $('#motion-note');
  const upd = () => { note.hidden = !media.matches; };
  media.addEventListener?.('change', upd);
  upd();
}

function sourcesPage(root) {
  const link = (k) => h('a', { href: SOURCES[k].url, target: '_blank', rel: 'noopener noreferrer', dir: 'ltr' }, SOURCES[k].label);
  const nSaw = ELEMENTS.filter((e) => e.saw).length;
  root.append(
    h('section', { class: 'panel prose' },
      h('h2', {}, 'من أين تأتي الأرقام؟'),
      h('p', {}, 'لا تحتوي «ذَرّة» على أرقام علمية مكتوبة يدوياً. القيم مستخرجة آلياً من جداول منشورة عبر سكربت ', h('code', {}, 'tools/build_data.py'), ' ومخزّنة في ملف بيانات ثابت داخل الموقع؛ لا يتصل التطبيق بأي خادم أثناء الاستخدام.'),
      h('ul', { class: 'sources' },
        h('li', {}, h('strong', {}, 'الأوزان الذرية القياسية: '), `${nSaw} عنصراً وفق IUPAC/CIAAW 2021 (مع النطاقات والملاحظات g و m و r)، مع تنقيحات 2024 للزركونيوم والغادولينيوم واللوتيشيوم. `, link('ciaaw2021'), ' · ', link('ciaaw2024'), ' · ', link('ciaaw')),
        h('li', {}, h('strong', {}, 'التركيب النظيري: '), 'CIAAW 2021. ', link('isotopic')),
        h('li', {}, h('strong', {}, 'كتل النظائر: '), 'AME2020. ', link('ame2020')),
        h('li', {}, h('strong', {}, 'أعمار النصف: '), 'NUBASE2020. ', link('nubase2020')),
        h('li', {}, h('strong', {}, 'الترتيب الإلكتروني وطاقة التأين الأولى: '), link('asd')),
        h('li', {}, h('strong', {}, 'درجات الانصهار والغليان والكهرسلبية: '), link('crc')),
        h('li', {}, h('strong', {}, 'مراجع عامة: '), link('iupac'), ' · ', link('nist'), ' · ', link('pubchem')),
        h('li', {}, h('strong', {}, 'أدوات الاستخراج: '), link('periodictable'), ' · ', link('mendeleev'))),
      h('h2', {}, 'أربع كميات لا يجوز الخلط بينها'),
      h('dl', { class: 'defs' },
        h('dt', {}, 'الوزن الذري القياسي Ar(E)'), h('dd', {}, 'متوسط مرجّح لكتل نظائر العنصر في المواد الأرضية الطبيعية، بلا وحدة. بعض العناصر لها نطاق بدل قيمة واحدة (مثل الهيدروجين والكربون)، وتُعرض معه القيمة المختصرة. 34 عنصراً ليس لها وزن ذري قياسي.'),
        h('dt', {}, 'العدد الكتلي A'), h('dd', {}, 'عدد صحيح لنظير محدد = البروتونات + النيوترونات.'),
        h('dt', {}, 'الكتلة الذرية النسبية للنظير'), h('dd', {}, 'كتلة نظير بعينه مقيسة بدقة (AME2020)؛ ليست عدداً صحيحاً تماماً إلا للكربون-12 بالتعريف.'),
        h('dt', {}, 'الكتلة المولية التقريبية M'), h('dd', {}, 'للعينة الطبيعية = الوزن الذري القياسي ', h('bdi', { dir: 'ltr' }, '× 1 g/mol'), '. حين لا يوجد وزن ذري قياسي تُعرض «غير متاحة» ولا نستبدلها بالعدد الكتلي.'),
        h('dt', {}, 'النيوترونات'), h('dd', {}, 'تُحسب دائماً N = A − Z لنظير حقيقي مختار من القائمة، ولا تُشتق أبداً بتقريب الوزن الذري.')),
      h('h2', {}, 'ما الذي صُنِّف يدوياً؟'),
      h('p', {}, 'الأسماء العربية، وتسميات العائلات، وتصنيف فلز/لافلز/شبه فلز. اعتمدنا الاصطلاح الشائع في الجداول التعليمية؛ وعُدَّت العناصر من 100 فما فوق، والبولونيوم والأستاتين، «غير مؤكدة» لأن خواصها الكتلية لم تُقس أو مختلف عليها. العناصر 109–118 مصنفة «خواص غير معروفة».'),
      h('h2', {}, 'حدود معروفة'),
      h('ul', {},
        h('li', {}, 'المخطط الذري تبسيطي: الأغلفة ليست مدارات، ومواقع الإلكترونات رمزية.'),
        h('li', {}, 'تُعرض للعناصر المشعة أطول النظائر عمراً وفق NUBASE2020؛ قيم العناصر فائقة الثقل مبدئية وقد تتغير.'),
        h('li', {}, 'الحالة الفيزيائية مستنتجة من درجتي الانصهار والغليان عند ', h('bdi', { dir: 'ltr' }, '25 °C'), ' و', h('bdi', { dir: 'ltr' }, '1 atm'), '، وتُترك «غير معروفة» للعناصر التي لم تُحضَّر بكمية تكفي للقياس.'),
        h('li', {}, 'لم نتمكن أثناء البناء من الوصول المباشر إلى مواقع NIST وIUPAC من بيئة العمل؛ القيم مأخوذة من نسخ الجداول الرسمية المضمّنة في حزم Python المذكورة أعلاه.')),
      h('h2', {}, 'المختبر الافتراضي'),
      h('p', {}, 'المختبر يحاكي فقط قائمة مغلقة من التجارب منخفضة الخطورة بمطابقة تامة للمواد؛ لا يتنبأ بأي تفاعل آخر، ولا يقدّم إجراءات عملية أو تراكيز أو ظروفاً. أي مادة خارج الكتالوج تُرفض بوصفها «مجهولة»، لا «آمنة». المواد المشعة للعرض فقط. في نموذج الكأس المفتوحة يغادر الغاز الناتج الكأس، بينما تبقى الكتلة الكلية محفوظة.'),
      h('h2', {}, 'الخصوصية'),
      h('p', {}, 'لا تتبّع، لا إعلانات، لا تسجيل دخول، ولا طلبات شبكة إلى أطراف ثالثة. يُحفظ تفضيل «تقليل الحركة» محلياً في متصفحك فقط.')));
}

function main() {
  tableApi = initTable($('#table-root'), {
    onOpen: (z, opener) => {
      openDetails(z, opener);
      setHash(`#element/${z}`);
    },
  });
  initDetails({
    onClose: () => { if (location.hash.startsWith('#element/')) setHash('#table'); },
    onNavigate: (z) => setHash(`#element/${z}`),
    onAddToLab: (id) => {
      navigate('#lab');
      window.scrollTo(0, 0); // land at the top of the lab view (bench + beaker), like any page change
      addMaterial(id);
    },
    onCompare: (z) => {
      compareWith(z);
      const { a, b } = getCompare();
      navigate(`#compare/${a}/${b}`);
      $('#cmp-b')?.focus();
    },
  });
  $('#dlg-close').addEventListener('click', () => closeDetails());
  $('#dlg-prev').addEventListener('click', () => stepDetails(-1));
  $('#dlg-next').addEventListener('click', () => stepDetails(1));
  initLab($('#lab-root'));
  initCompare($('#compare-root'), { onSelect: (a, b) => setHash(`#compare/${a}/${b}`) });
  sourcesPage($('#sources-root'));
  initMotion();
  window.addEventListener('hashchange', route);
  route();
  document.documentElement.classList.add('is-ready');
}

main();
