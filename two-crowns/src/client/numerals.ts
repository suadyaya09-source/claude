// One numeral system across the whole interface. Arabic-Indic digits are the
// default; Western digits are a setting. Numbers formatted by the client follow
// the setting directly; text written by the server or the AI (chronicles,
// reports, letters) is normalised as it is displayed, so a page never mixes
// the two systems. Codes, links and anything marked dir="ltr" or .raw are left
// exactly as they are, and so is whatever the player is typing.

import { onPrefs } from './store';
import { setNumberSystem } from './format';

// numbers formatted by the client follow the setting from the start
onPrefs((p) => setNumberSystem(p.numerals));

const AR = '٠١٢٣٤٥٦٧٨٩';
let mode: 'arab' | 'latn' = 'arab';

export function numeralsMode() {
  return mode;
}

/** Convert the digits in a string to the chosen system. */
export function toDigits(s: string, m = mode): string {
  if (m === 'latn') {
    if (!/[٠-٩٪٫٬]/.test(s)) return s;
    return s
      .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)))
      .replace(/٪/g, '%')
      .replace(/(\d)٫(\d)/g, '$1.$2')
      .replace(/(\d)٬(\d)/g, '$1,$2');
  }
  if (!/[0-9]/.test(s)) return s;
  return s
    .replace(/(\d),(\d{3})/g, '$1٬$2')
    .replace(/(\d)\.(\d)/g, '$1٫$2')
    .replace(/(\d)%/g, '$1٪')
    .replace(/[0-9]/g, (d) => AR[Number(d)]);
}

function skip(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    const t = e.tagName;
    if (t === 'INPUT' || t === 'TEXTAREA' || t === 'CODE' || t === 'SCRIPT' || t === 'STYLE') return true;
    if (e.getAttribute('dir') === 'ltr' || e.classList.contains('raw')) return true;
  }
  return false;
}

function fixText(n: Text) {
  const v = n.nodeValue;
  if (!v) return;
  const out = toDigits(v);
  if (out !== v && !skip(n.parentElement)) n.nodeValue = out;
}

function fixTree(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) return fixText(root as Text);
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) fixText(n as Text);
}

let observer: MutationObserver | null = null;
export function installNumerals(root: HTMLElement) {
  observer?.disconnect();
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') fixText(m.target as Text);
      else m.addedNodes.forEach(fixTree);
    }
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true });
  onPrefs((p) => {
    if (p.numerals === mode) return;
    mode = p.numerals;
    document.documentElement.dataset.numerals = mode;
    fixTree(root);
  });
  fixTree(root);
}
