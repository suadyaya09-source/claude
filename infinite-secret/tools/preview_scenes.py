"""Quick contact sheet of the raw luminance field (no QR) for art direction."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from PIL import Image
from engine.film import timeline

W, H = 480, 270
ys, xs = np.mgrid[0:H, 0:W]
X = ((xs + 0.5) / H * 2 - W / H).astype(np.float32)
Y = ((ys + 0.5) / H * 2 - 1).astype(np.float32)
times = [float(a) for a in sys.argv[2:]] or [i * 0.5 for i in range(20)]
tiles = []
for t in times:
    g = timeline.field(t, X, Y)
    tiles.append(Image.fromarray((np.clip(g, 0, 1) * 255).astype(np.uint8)))
cols = 4
rows = (len(tiles) + cols - 1) // cols
sheet = Image.new('L', (cols * W, rows * H), 128)
for i, im in enumerate(tiles):
    sheet.paste(im, ((i % cols) * W, (i // cols) * H))
sheet.save(sys.argv[1])
