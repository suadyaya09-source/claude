"""Content registry: every Arabic message in the project, where it is used,
and whether anything repeats.

    python3 tools/content_registry.py            # writes content/registry.json, exits 1 on problems
    python3 tools/content_registry.py --report   # also prints the near-duplicate pairs

Checks
  * exact duplicates after Arabic normalisation (diacritics, tatweel, hamza
    forms, alef maqsura, ta marbuta, punctuation are ignored);
  * near-duplicates: character 5-gram Jaccard >= 0.42, or word 3-gram
    containment >= 0.5 (same sentence with a few words swapped);
  * placeholder leftovers ({...} other than {name} {frame} {sec}), Latin
    letters in public text, and very repetitive openings.
"""
import itertools
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIAC = re.compile('[ؐ-ًؚ-ٰٟۖ-ۭـ]')


def norm(s: str) -> str:
    s = s.replace('{name}', 'لينا').replace('{frame}', '').replace('{sec}', '')
    s = DIAC.sub('', s)
    s = re.sub('[إأآٱ]', 'ا', s).replace('ى', 'ي').replace('ة', 'ه').replace('ؤ', 'و').replace('ئ', 'ي')
    s = re.sub(r'[^\w\s]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def shingles(s, n=5):
    s = s.replace(' ', '_')
    return {s[i:i + n] for i in range(max(1, len(s) - n + 1))}


def wgrams(s, n=3):
    w = s.split()
    return {' '.join(w[i:i + n]) for i in range(max(1, len(w) - n + 1))}


# short interface strings and signatures may repeat by design
UI_KEYS = {'en', 'signature', 'coda', 'for', 'after', 'label', 'name', 'hint', 'found', 'opened', 'gather', 'roomNames',
           'inhale', 'exhale', 'next', 'end', 'finalTitle', 'finalMedium', 'medium', 'title', 'choices', 'from', 'kind', 'scene', 'mode', 'fx'}


def collect():
    items = []
    for f in sorted((ROOT / 'content/ar').glob('*.json')):
        for e in json.loads(f.read_text()):
            items.append({'id': e['id'], 'source': f'ar/{f.name}', 'category': f.stem, 'text': e['text']})
    for f in sorted((ROOT / 'content/flagship').glob('*.json')):
        data = json.loads(f.read_text())

        def walk(v, path):
            if isinstance(v, str):
                if len(v.split()) >= 4:
                    items.append({'id': f'flagship-{f.stem}:{path}', 'source': f'flagship/{f.name}', 'category': 'flagship', 'text': v})
            elif isinstance(v, list):
                for i, x in enumerate(v):
                    walk(x, f'{path}[{i}]')
            elif isinstance(v, dict):
                for k, x in v.items():
                    if not k.startswith('_') and k not in UI_KEYS:
                        walk(x, f'{path}.{k}' if path else k)
        walk(data, '')
    return items


def main():
    items = collect()
    problems = []
    for it in items:
        it['norm'] = norm(it['text'])
        if re.search(r'\{(?!name\}|frame\}|sec\})[^}]*\}', it['text']):
            problems.append(f"placeholder left in {it['id']}")
        if re.search('[A-Za-z]{3,}', re.sub(r'\{(name|frame|sec)\}', '', it['text'])) and 'QR' not in it['text']:
            problems.append(f"Latin text in {it['id']}: {it['text'][:60]}")
    seen = {}
    for it in items:
        if it['norm'] in seen:
            problems.append(f"exact duplicate: {it['id']} == {seen[it['norm']]}")
        seen.setdefault(it['norm'], it['id'])
    sh = [shingles(it['norm']) for it in items]
    wg = [wgrams(it['norm']) for it in items]
    near = []
    for i, j in itertools.combinations(range(len(items)), 2):
        a, b = sh[i], sh[j]
        jac = len(a & b) / max(1, len(a | b))
        cont = len(wg[i] & wg[j]) / max(1, min(len(wg[i]), len(wg[j])))
        if (jac >= 0.42 or (cont >= 0.5 and min(len(wg[i]), len(wg[j])) >= 4)) and items[i]['norm'] != items[j]['norm']:
            near.append((round(jac, 2), round(cont, 2), items[i]['id'], items[j]['id']))
    for n in near:
        problems.append(f"near duplicate (jaccard {n[0]}, containment {n[1]}): {n[2]} ~ {n[3]}")
    openings = Counter(' '.join(it['norm'].split()[:2]) for it in items if it['category'] != 'flagship')
    usage = {}
    man = ROOT / 'manifest/destinations.json'
    if man.exists():
        for d in json.loads(man.read_text())['destinations']:
            if d.get('piece'):
                usage[d['piece']] = {'slug': d['slug'], 'frame': d['frame']}
    for it in items:
        if it['id'] in usage:
            it['used_by'] = usage[it['id']]
        elif it['category'] == 'flagship':
            fid = it['id'].split(':')[0].replace('flagship-', '')
            it['used_by'] = {'flagship': fid}
        it['words'] = len(it['norm'].split())
        del it['norm']
    out = {'items': len(items), 'categories': dict(Counter(i['category'] for i in items)),
           'top_openings': openings.most_common(12), 'near_duplicates': near, 'problems': problems, 'entries': items}
    (ROOT / 'content/registry.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"registry: {len(items)} messages; {len(near)} near-duplicate pairs; {len(problems)} problems")
    print('most common openings:', ', '.join(f'{k} ({v})' for k, v in openings.most_common(6)))
    if '--report' in sys.argv or problems:
        for p in problems[:60]:
            print(' -', p)
    sys.exit(1 if problems else 0)


if __name__ == '__main__':
    main()
