"""Validate every frame of the film, and every frame of the encoded videos.

    python -m engine.validate.validate_film                # PNG frames + both videos + links
    python -m engine.validate.validate_film --skip-video   # PNG frames only

For each frame i the decoded payload must be exactly the payload the engine
produced, and its URL part must be destination i of the manifest. Required:
zxing AND zbar must both read it. OpenCV is reported as an extra signal.

Also checks: payload uniqueness, that each destination has a built site in
dist/, robustness under perturbations on a sample of frames, and luminance
flash safety (no rapid opposing full-frame brightness swings).
Writes out/validation/report.json and out/validation/report.md.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from engine.validate import decoders as D  # noqa: E402

PERTURB = ['scale0.5', 'scale0.35', 'blur1.2', 'jpeg55', 'phone']


def _check_png(args):
    i, path, payload, url = args
    img = np.asarray(Image.open(path).convert('L'))
    h = img.shape[0]
    probe = D.perturb(img, f'scale{1080 / h:.4f}') if h > 1080 else img
    res = D.decode_all(probe)
    row = {'frame': i, 'png': {k: (payload in v) for k, v in res.items()}}
    row['png_full_res_zxing'] = payload in D.zxing(img)
    row['payload_ok'] = payload.startswith(url + '#')
    row['lum'] = float(img.mean())
    if i % 10 == 0:
        row['robust'] = {p: (payload in D.zxing(D.perturb(probe, p))) or (payload in D.zbar(D.perturb(probe, p))) for p in PERTURB}
    return row


def check_video(path: Path, payloads: list[str], size: tuple[int, int]):
    w, h = size
    cmd = ['ffmpeg', '-loglevel', 'error', '-i', str(path), '-f', 'rawvideo', '-pix_fmt', 'gray', '-vf', f'scale={w}:{h}', '-']
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    rows = []
    i = 0
    while True:
        buf = proc.stdout.read(w * h)
        if len(buf) < w * h:
            break
        img = np.frombuffer(buf, np.uint8).reshape(h, w)
        zx, zb = D.zxing(img), D.zbar(img)
        p = payloads[i] if i < len(payloads) else None
        rows.append({'frame': i, 'zxing': p in zx, 'zbar': p in zb, 'other': [x[:60] for x in zx if x != p]})
        i += 1
    proc.wait()
    return rows


def flash_check(lums: list[float], fps: int) -> dict:
    """Simplified photosensitivity screen: count opposing full-frame luminance
    swings larger than 10% of the range within any one-second window."""
    L = np.array(lums) / 255.0
    d = np.diff(L)
    big = np.where(np.abs(d) > 0.10)[0]
    worst = 0
    for s in range(len(L)):
        idx = [k for k in big if s <= k < s + fps]
        flips = sum(1 for a, b in zip(idx, idx[1:]) if np.sign(d[a]) != np.sign(d[b]))
        worst = max(worst, flips)
    return {'max_frame_delta': round(float(np.abs(d).max()), 4), 'large_swings': int(len(big)),
            'max_opposing_swings_per_second': int(worst), 'pass': worst < 3}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--frames', default=str(ROOT / 'out/frames'))
    ap.add_argument('--film', default=str(ROOT / 'out/film'))
    ap.add_argument('--skip-video', action='store_true')
    ap.add_argument('--workers', type=int, default=4)
    a = ap.parse_args()
    t0 = time.time()
    man = json.loads((ROOT / 'manifest/destinations.json').read_text())
    urls = [d['url'] for d in man['destinations']]
    records = {}
    for line in (Path(a.frames) / 'frames.jsonl').read_text().splitlines():
        r = json.loads(line)
        records[r['frame']] = r
    n = len(urls)
    payloads = [records[i]['payload'] for i in range(n)]
    report = {'frames': n, 'decoders': D.available(), 'generated': time.strftime('%Y-%m-%d %H:%M:%S')}

    jobs = [(i, str(Path(a.frames) / f'f{i:04d}.png'), payloads[i], urls[i]) for i in range(n)]
    with ProcessPoolExecutor(a.workers) as ex:
        rows = sorted(ex.map(_check_png, jobs, chunksize=8), key=lambda r: r['frame'])
    req_ok = [r['png']['zxing'] and r['png']['zbar'] for r in rows]
    report['png'] = {
        'both_required_decoders': int(sum(req_ok)),
        'zxing': int(sum(r['png']['zxing'] for r in rows)), 'zbar': int(sum(r['png']['zbar'] for r in rows)),
        'opencv': int(sum(r['png']['opencv'] for r in rows)),
        'zxing_full_resolution': int(sum(r['png_full_res_zxing'] for r in rows)),
        'failures': [r['frame'] for r, ok in zip(rows, req_ok) if not ok],
    }
    rob = [r['robust'] for r in rows if 'robust' in r]
    report['robustness_sample'] = {p: f'{sum(x[p] for x in rob)}/{len(rob)}' for p in PERTURB}
    report['payloads'] = {
        'unique': len(set(payloads)) == n,
        'url_matches_manifest_index': all(r['payload_ok'] for r in rows),
        'consecutive_identical': sum(1 for i in range(1, n) if payloads[i] == payloads[i - 1]),
        'mean_length': round(float(np.mean([len(p) for p in payloads])), 1),
    }
    report['flash_safety'] = flash_check([r['lum'] for r in rows], man.get('fps', 60))
    report['tiers'] = dict(Counter(f"qr{records[i]['qr_tier']}/outer{records[i]['outer_tier']}" for i in range(n)))
    report['agreement_mean'] = round(float(np.mean([records[i]['agreement'] for i in range(n)])), 4)

    dist = ROOT / 'dist'
    missing = [d['slug'] for d in man['destinations'] if not (dist / d['slug'] / 'index.html').exists()]
    report['destinations'] = {'built': n - len(missing), 'missing': missing}

    if not a.skip_video:
        report['video'] = {}
        for name, size in (('the-infinite-secret-2160p60.mp4', (1920, 1080)), ('the-infinite-secret-1080p60.mp4', (1920, 1080)),
                           ('the-infinite-secret-1080p60-share.mp4', (1920, 1080))):
            p = Path(a.film) / name
            if not p.exists():
                report['video'][name] = 'missing'
                continue
            vrows = check_video(p, payloads, size)
            ok = [r['zxing'] and r['zbar'] for r in vrows]
            either = [r['zxing'] or r['zbar'] for r in vrows]
            report['video'][name] = {
                'frames_decoded': len(vrows), 'both_required_decoders': int(sum(ok)), 'at_least_one_decoder': int(sum(either)),
                'failures_both': [r['frame'] for r, o in zip(vrows, ok) if not o][:80],
                'wrong_payload_reads': sum(1 for r in vrows if r['other']),
                'size_mb': round(p.stat().st_size / 1e6, 1),
            }
    report['seconds'] = round(time.time() - t0, 1)
    out = ROOT / 'out/validation'
    out.mkdir(parents=True, exist_ok=True)
    (out / 'report.json').write_text(json.dumps(report, indent=1))
    (out / 'frames.json').write_text(json.dumps(rows))
    md = ['# Film validation report', '', f"Generated {report['generated']} in {report['seconds']} s.", '',
          f"- Frames: {n}; unique payloads: {report['payloads']['unique']}; payload URL = manifest[i]: {report['payloads']['url_matches_manifest_index']}",
          f"- PNG frames read by zxing AND zbar (at 1080p): **{report['png']['both_required_decoders']}/{n}** (zxing {report['png']['zxing']}, zbar {report['png']['zbar']}, OpenCV {report['png']['opencv']})",
          f"- PNG frames read by zxing at full 4K: {report['png']['zxing_full_resolution']}/{n}",
          f"- Robustness sample (every 10th frame, zxing or zbar): {report['robustness_sample']}",
          f"- Flash safety: {report['flash_safety']}",
          f"- Built destinations: {report['destinations']['built']}/{n}"]
    for k, v in report.get('video', {}).items():
        if isinstance(v, str):
            md.append(f"- {k}: {v}")
        else:
            md.append(f"- {k}: {v['both_required_decoders']}/{n} frames read by zxing AND zbar, "
                      f"{v['at_least_one_decoder']}/{n} by at least one; {v['size_mb']} MB")
    (out / 'report.md').write_text('\n'.join(md) + '\n')
    print('\n'.join(md))


if __name__ == '__main__':
    main()
