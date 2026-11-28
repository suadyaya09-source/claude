// Content checks: every sentence used anywhere is unique, pools are large
// enough for the manifest, {name} placeholders are well-formed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const lines = (f) => rd(f).split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
const manifest = JSON.parse(rd('manifest/destinations.json'));
const problems = [];
const seen = new Map();
const norm = (s) => s.toLowerCase().replace(/[ً-ْ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function add(s, where) {
  if (typeof s !== 'string') return;
  const words = s.trim().split(/\s+/).length;
  if (words < 4) return;                     // labels and single words may repeat
  const k = norm(s);
  if (seen.has(k)) problems.push(`duplicate sentence:\n   "${s}"\n   in ${where} and ${seen.get(k)}`);
  else seen.set(k, where);
  if (/\{(?!name\})/.test(s)) problems.push(`bad placeholder in ${where}: ${s}`);
}
const walk = (v, where) => { if (typeof v === 'string') add(v, where); else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${where}[${i}]`)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!k.startsWith('_')) walk(x, `${where}.${k}`); };

const en = lines('content/lines.en.txt'), ar = lines('content/lines.ar.txt');
en.forEach((s, i) => add(s, `lines.en.txt:${i + 1}`));
ar.forEach((s, i) => add(s, `lines.ar.txt:${i + 1}`));
const dir = path.join(ROOT, 'content/flagship');
if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) walk(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), `flagship/${f}`);

const need = { en: 0, ar: 0 };
for (const d of manifest.destinations) if (d.kind === 'world') { if (d.lang !== 'ar') need.en++; if (d.lang !== 'en') need.ar++; }
if (en.length < need.en) problems.push(`lines.en.txt has ${en.length} lines; the manifest needs ${need.en}`);
if (ar.length < need.ar) problems.push(`lines.ar.txt has ${ar.length} lines; the manifest needs ${need.ar}`);

console.log(`content: ${seen.size} unique sentences; english pool ${en.length}/${need.en} needed, arabic pool ${ar.length}/${need.ar} needed`);
if (problems.length) { console.log(problems.join('\n')); process.exit(1); }
console.log('content OK');
