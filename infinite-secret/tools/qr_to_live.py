"""End to end: read the QR code in every frame of a film file, then open the
address it holds on the live site.

    python3 tools/qr_to_live.py [video]   (default: the shareable cut)

For each of the 600 frames: decode with zxing (zbar as a fallback), drop the
#fragment (it never reaches the server), request the URL, and require HTTP 200
with the title of destination i. Writes out/validation/qr_to_live.json.
"""
import json, re, subprocess, sys, urllib.request, concurrent.futures as cf
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from engine.validate import decoders as D  # noqa: E402

video = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'media/the-infinite-secret-1080p60-share.mp4'
man = json.loads((ROOT / 'manifest/destinations.json').read_text())['destinations']
w, h = 1920, 1080
p = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-i', str(video), '-f', 'rawvideo', '-pix_fmt', 'gray', '-vf', f'scale={w}:{h}', '-'], stdout=subprocess.PIPE)
reads = []
while True:
    b = p.stdout.read(w * h)
    if len(b) < w * h:
        break
    img = np.frombuffer(b, np.uint8).reshape(h, w)
    got = D.zxing(img) or D.zbar(img)
    reads.append(got[0] if got else None)
p.wait()
proxy = urllib.request.ProxyHandler()  # honours HTTPS_PROXY when set
opener = urllib.request.build_opener(proxy)

def visit(i):
    payload = reads[i]
    row = {'frame': i, 'decoded': bool(payload)}
    if not payload:
        return {**row, 'ok': False}
    url = payload.split('#')[0]
    row['url'] = url
    try:
        with opener.open(url, timeout=30) as r:
            html = r.read().decode('utf-8', 'replace')
            row['status'] = r.status
    except Exception as e:  # noqa: BLE001
        return {**row, 'status': str(e)[:80], 'ok': False}
    title = (re.search(r'<title>([^<]*)</title>', html) or [None, ''])[1]
    row['title_ok'] = title == man[i]['title']
    row['url_ok'] = url == man[i]['url']
    row['ok'] = row['status'] == 200 and row['title_ok'] and row['url_ok']
    return row

with cf.ThreadPoolExecutor(12) as ex:
    rows = list(ex.map(visit, range(len(reads))))
ok = sum(r['ok'] for r in rows)
out = {'video': video.name, 'frames': len(reads), 'decoded': sum(r['decoded'] for r in rows), 'live_ok': ok,
       'distinct_urls': len({r.get('url') for r in rows if r.get('url')}), 'failures': [r for r in rows if not r['ok']][:20]}
(ROOT / 'out/validation').mkdir(parents=True, exist_ok=True)
(ROOT / 'out/validation/qr_to_live.json').write_text(json.dumps(out, indent=1, ensure_ascii=False))
print(f"{video.name}: {out['frames']} frames, {out['decoded']} decoded, {out['distinct_urls']} distinct URLs, {ok}/{out['frames']} open their own live page")
sys.exit(0 if ok == len(reads) == 600 else 1)
