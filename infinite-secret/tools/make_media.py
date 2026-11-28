"""Refresh the committed film media in media/ from the latest render.

    python3 tools/make_media.py

  poster.jpg          frame 0 (the eye), 1920x1080
  contact-sheet.jpg   one frame from the middle of each of the ten movements, 5x2
  the-infinite-secret-1080p60-share.mp4, the-infinite-secret-soundtrack.wav
  validation-report.md
Run it only after `python3 -m engine.validate.validate_film` has passed.
"""
import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
frames, media = ROOT / 'out/frames', ROOT / 'media'
media.mkdir(exist_ok=True)
Image.open(frames / 'f0000.png').convert('L').resize((1920, 1080), Image.LANCZOS).save(media / 'poster.jpg', quality=88)
picks = [30 + 60 * k for k in range(10)]
w, h = 768, 432
sheet = Image.new('L', (w * 5, h * 2), 255)
for k, f in enumerate(picks):
    im = Image.open(frames / f'f{f:04d}.png').convert('L').resize((w, h), Image.LANCZOS)
    sheet.paste(im, ((k % 5) * w, (k // 5) * h))
sheet.save(media / 'contact-sheet.jpg', quality=86)
shutil.copy(ROOT / 'out/film/the-infinite-secret-1080p60-share.mp4', media / 'the-infinite-secret-1080p60-share.mp4')
shutil.copy(ROOT / 'out/soundtrack.wav', media / 'the-infinite-secret-soundtrack.wav')
shutil.copy(ROOT / 'out/validation/report.md', media / 'validation-report.md')
print('media refreshed:', ', '.join(sorted(p.name for p in media.iterdir() if p.is_file())))
