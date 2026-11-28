"""Are the 600 destinations meaningfully different from each other?

    python3 tools/qa_diversity.py

Three checks, written to out/qa/diversity.json:
  1. recipe   no two generated sites share the same (world, palette, type)
              combination, and neighbouring frames never share a world;
  2. words    every site has its own message (the content registry already
              rejects near-duplicates; this confirms each site uses a different one);
  3. looks    a perceptual hash (16x16 difference hash, 512 bits on a 2x2 grid
              of colour + structure) of each ending screenshot from
              tests/qa_all.mjs; pairs that look almost identical are listed.
"""
from __future__ import annotations

import json
from collections import Counter
from itertools import combinations
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
man = json.loads((ROOT / 'manifest/destinations.json').read_text())['destinations']
gen = [d for d in man if d['kind'] == 'world']

combo = Counter((d['world'], d['palette'], d['type']) for d in gen)
same_combo = [list(k) for k, v in combo.items() if v > 1]
adjacent_world = [man[i]['slug'] for i in range(1, len(man)) if man[i].get('world') and man[i].get('world') == man[i - 1].get('world')]
pieces = Counter(d['piece'] for d in gen)
shared_piece = [k for k, v in pieces.items() if v > 1]


def dhash(path: Path) -> np.ndarray:
    im = Image.open(path).convert('RGB').resize((17, 16), Image.LANCZOS)
    a = np.asarray(im, dtype=np.float32)
    g = a.mean(axis=2)
    bits = [(g[:, 1:] > g[:, :-1]).ravel()]
    for c in range(3):  # coarse colour layout
        ch = a[:, :, c]
        bits.append((ch[:, :16] > ch.mean()).ravel()[:128])
    return np.concatenate(bits)


hashes = {}
for d in man:
    p = ROOT / 'out/qa' / f"{d['slug']}-b.png"
    if p.exists():
        hashes[d['slug']] = dhash(p)
slugs = list(hashes)
H = np.array([hashes[s] for s in slugs], dtype=np.uint8) if slugs else np.zeros((0, 0))
close = []
if len(slugs) > 1:
    for i, j in combinations(range(len(slugs)), 2):
        dist = int(np.count_nonzero(H[i] != H[j]))
        if dist < 40:
            close.append((dist, slugs[i], slugs[j]))
close.sort()
nearest = []
if len(slugs) > 1:
    for i in range(len(slugs)):
        d = np.count_nonzero(H != H[i], axis=1)
        d[i] = 10 ** 6
        nearest.append(int(d.min()))
out = {
    'generated_sites': len(gen),
    'recipe': {'distinct_world_palette_type': len(combo), 'repeated_combinations': same_combo, 'adjacent_same_world': adjacent_world},
    'words': {'distinct_messages': len(pieces), 'shared_messages': shared_piece},
    'looks': {'screenshots': len(slugs), 'hash_bits': int(H.shape[1]) if len(slugs) else 0,
              'near_identical_pairs': [{'distance': a, 'a': b, 'b': c} for a, b, c in close[:40]],
              'median_nearest_distance': float(np.median(nearest)) if nearest else None,
              'min_nearest_distance': int(min(nearest)) if nearest else None},
}
(ROOT / 'out/qa').mkdir(parents=True, exist_ok=True)
(ROOT / 'out/qa/diversity.json').write_text(json.dumps(out, indent=1, ensure_ascii=False))
print(f"recipe: {len(combo)} distinct world/palette/type for {len(gen)} sites; repeats {len(same_combo)}; adjacent same world {len(adjacent_world)}")
print(f"words: {len(pieces)} distinct messages; shared {len(shared_piece)}")
if slugs:
    print(f"looks: {len(slugs)} screenshots; nearest-neighbour distance median {out['looks']['median_nearest_distance']:.0f} / min {out['looks']['min_nearest_distance']} of {H.shape[1]} bits; {len(close)} pairs under 40")
    for a, b, c in close[:10]:
        print(f"   {a:3d}  {b}  {c}")
