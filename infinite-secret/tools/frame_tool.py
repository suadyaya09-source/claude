"""Re-render and re-validate selected film frames (used by the private studio).

    python3 tools/frame_tool.py 41 42 300        re-render, decode, thumbnail
    python3 tools/frame_tool.py --check 41       decode only (no render)

Each frame is decoded with zxing AND zbar at the validation probe size (and
zxing at full resolution); the payload must be exactly the one the renderer
recorded for that frame and its URL must be the manifest URL of that frame.
The rows in out/validation/frames.json are updated in place, and the encoded
videos are marked stale in out/validation/stale.json until the film is
re-encoded (python3 -m engine.film.encode) and validated again.
Prints one JSON object per frame.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from engine.validate import decoders as D  # noqa: E402

FRAMES = ROOT / 'out/frames'


def records() -> dict[int, dict]:
    out = {}
    jl = FRAMES / 'frames.jsonl'
    if jl.exists():
        for line in jl.read_text().splitlines():
            if line.strip():
                r = json.loads(line)
                out[r['frame']] = r  # later lines (re-renders) win
    return out


def check(i: int, urls: list[str], recs: dict[int, dict]) -> dict:
    png = FRAMES / f'f{i:04d}.png'
    row = {'frame': i, 'url': urls[i], 'exists': png.exists()}
    if not png.exists():
        row['ok'] = False
        return row
    payload = recs.get(i, {}).get('payload', '')
    img = np.asarray(Image.open(png).convert('L'))
    h = img.shape[0]
    probe = D.perturb(img, f'scale{1080 / h:.4f}') if h > 1080 else img
    zx, zb = D.zxing(probe), D.zbar(probe)
    row.update(payload=payload, zxing=payload in zx, zbar=payload in zb, zxing_full=payload in D.zxing(img),
               payload_ok=bool(payload) and payload.startswith(urls[i] + '#'))
    row['ok'] = row['zxing'] and row['zbar'] and row['payload_ok']
    thumbs = ROOT / 'out/thumbs'
    thumbs.mkdir(parents=True, exist_ok=True)
    Image.fromarray(img).resize((640, 360), Image.LANCZOS).save(thumbs / f'f{i:04d}.jpg', quality=82)
    return row


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    frames = sorted({int(a) for a in args})
    if not frames:
        print(__doc__)
        sys.exit(2)
    man = json.loads((ROOT / 'manifest/destinations.json').read_text())
    urls = [d['url'] for d in man['destinations']]
    if '--check' not in sys.argv:
        subprocess.run([sys.executable, '-m', 'engine.film.render', '--frames', ','.join(map(str, frames))], cwd=ROOT, check=True,
                       stdout=subprocess.DEVNULL)
        stale = ROOT / 'out/validation/stale.json'
        stale.parent.mkdir(parents=True, exist_ok=True)
        prev = json.loads(stale.read_text()) if stale.exists() else {'frames': []}
        stale.write_text(json.dumps({'frames': sorted(set(prev['frames']) | set(frames)),
                                     'note': 'frames re-rendered after the last encode; re-encode and validate the film'}))
    recs = records()
    rows = [check(i, urls, recs) for i in frames]
    fj = ROOT / 'out/validation/frames.json'
    if fj.exists():
        allrows = json.loads(fj.read_text())
        by = {r['frame']: r for r in allrows}
        for r in rows:
            old = by.get(r['frame'], {'frame': r['frame']})
            old['png'] = {'zxing': r.get('zxing', False), 'zbar': r.get('zbar', False), 'opencv': old.get('png', {}).get('opencv', False)}
            old['png_full_res_zxing'] = r.get('zxing_full', False)
            old['payload_ok'] = r.get('payload_ok', False)
            by[r['frame']] = old
        fj.write_text(json.dumps([by[k] for k in sorted(by)], indent=0))
    for r in rows:
        print(json.dumps(r, ensure_ascii=False))
    sys.exit(0 if all(r['ok'] for r in rows) else 1)


if __name__ == '__main__':
    main()
