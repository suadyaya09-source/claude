"""Render film frames in parallel.

    python -m engine.film.render                       # all frames, full resolution
    python -m engine.film.render --frames 0-59 --scale 0.5 --out out/preview

Each frame t = i / fps gets destination i from manifest/destinations.json and
its own freshly solved QR. Per-frame metadata goes to <out>/frames.jsonl.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from multiprocessing import Pool
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]


def _parse_frames(s: str, total: int):
    if not s:
        return list(range(total))
    out = []
    for part in s.split(','):
        if '-' in part:
            a, b = part.split('-')
            out += list(range(int(a), int(b) + 1))
        else:
            out.append(int(part))
    return out


_ctx = {}


def _init(scale, out, tiers_file=None):
    sys.path.insert(0, str(ROOT))
    from engine.film.compose import FrameSpec
    cfg = json.loads((ROOT / 'project.config.json').read_text())
    man = json.loads((ROOT / 'manifest/destinations.json').read_text())
    _ctx['spec'] = FrameSpec.from_config(cfg, scale)
    _ctx['urls'] = [d['url'] for d in man['destinations']]
    _ctx['out'] = Path(out)
    _ctx['tiers'] = {}
    if tiers_file and Path(tiers_file).exists():
        _ctx['tiers'] = {int(k): v for k, v in json.loads(Path(tiers_file).read_text()).items()}


def _work(i):
    from engine.film.compose import render_frame
    spec = _ctx['spec']
    t0 = time.time()
    qmin, omin = _ctx['tiers'].get(i, (0, 0))
    img, info = render_frame(i / spec.fps, _ctx['urls'][i], spec, qmin, omin)
    t1 = time.time()
    Image.fromarray(img).save(_ctx['out'] / f'f{i:04d}.png', compress_level=3)
    info.update(qr_min=qmin, outer_min=omin, frame=i, t=round(i / spec.fps, 5), render_s=round(t1 - t0, 2), save_s=round(time.time() - t1, 2))
    return info


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--frames', default='')
    ap.add_argument('--scale', type=float, default=1.0)
    ap.add_argument('--out', default=str(ROOT / 'out/frames'))
    ap.add_argument('--workers', type=int, default=os.cpu_count() or 2)
    ap.add_argument('--tiers', default='', help='JSON {frame: [min_qr_tier, min_outer_tier]} from tools/smooth_tiers.py')
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    cfg = json.loads((ROOT / 'project.config.json').read_text())
    total = int(cfg['film']['seconds'] * cfg['film']['fps'])
    frames = _parse_frames(a.frames, total)
    t0 = time.time()
    log = out / 'frames.jsonl'
    with Pool(a.workers, initializer=_init, initargs=(a.scale, str(out), a.tiers or str(out / 'tier_overrides.json'))) as pool, open(log, 'a') as fh:
        for n, info in enumerate(pool.imap_unordered(_work, frames), 1):
            fh.write(json.dumps(info) + '\n')
            fh.flush()
            if n % 10 == 0 or n == len(frames):
                el = time.time() - t0
                print(f'{n}/{len(frames)} frames  {el:.0f}s elapsed  ~{el / n * (len(frames) - n):.0f}s left', flush=True)


if __name__ == '__main__':
    main()
