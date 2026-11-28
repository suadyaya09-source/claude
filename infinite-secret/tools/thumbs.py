"""Small JPEG thumbnails of every film frame for the private dashboard."""
import sys
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
src, dst = root / 'out/frames', root / 'out/thumbs'
dst.mkdir(parents=True, exist_ok=True)
for p in sorted(src.glob('f*.png')):
    out = dst / (p.stem + '.jpg')
    if out.exists() and out.stat().st_mtime > p.stat().st_mtime and '--force' not in sys.argv:
        continue
    Image.open(p).convert('L').resize((640, 360), Image.LANCZOS).save(out, quality=82)
print('thumbnails in', dst)
