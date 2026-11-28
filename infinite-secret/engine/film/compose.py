"""Frame composition: one continuous field becomes QR modules, stipple and couriers.

Layers (all monochrome):

1. Outer field   -- the scene outside the QR, drawn as a halftone of shapes on
                    a 3-cell pitch. Shapes morph between discs and squares as
                    the film moves between organic and architectural movements;
                    tones above 50% flip to white-on-black so both ends of the
                    range stay crisp.
2. QR aperture   -- the functional symbol plus its 4-module quiet zone. Its
                    modules are solved from the same field by the QArt
                    optimiser and drawn with the sub-module halftone, so the
                    scene literally continues *through* the code.
3. Couriers      -- small module-sized particles that follow the movement's
                    flow (orbit, inflow, outflow, drift, vortex) and are
                    absorbed at the edge of the aperture. Their motion is
                    integrated analytically from their birth, so every frame
                    can be rendered independently and in parallel.

Nothing is drawn inside the quiet zone, and the outer field fades out before
it, keeping the functional matrix optically separate from the decoration.
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache

import numpy as np

from ..qr import encoder as E
from ..qr import halftone as HT
from ..qr import qart
from . import timeline
from .noise import hash2, perlin3, smoothstep


@dataclass(frozen=True)
class FrameSpec:
    width: int = 3840
    height: int = 2160
    px: int = 4                 # pixels per micro-cell
    version: int = 15
    level: str = 'M'
    mask: int = 2
    n: int = 6
    center: int = 2
    halo: int = 1
    qz: int = 4
    pitch: int = 3              # outer stipple pitch in cells
    ramp: int = 30              # cells over which the outer field fades in
    particles: int = 2600
    ec_budget: float = 0.0
    fps: int = 60
    feedback: bool = True       # decode every frame and escalate robustness on failure

    @property
    def cols(self):
        return self.width // self.px

    @property
    def rows(self):
        return self.height // self.px

    @property
    def modules(self):
        return 17 + 4 * self.version

    @property
    def data_cells(self):
        return self.modules * self.n

    @property
    def qr_cells(self):
        return (self.modules + 2 * self.qz) * self.n

    @property
    def qr_origin(self):
        """(row, col) of the quiet-zone's top-left cell."""
        return ((self.rows - self.qr_cells) // 2, (self.cols - self.qr_cells) // 2)

    @classmethod
    def from_config(cls, cfg: dict, scale: float = 1.0):
        f = cfg['film']
        q = f['qr']
        px = max(1, int(round(f['pxPerCell'] * scale)))
        return cls(width=f['width'] * px // f['pxPerCell'], height=f['height'] * px // f['pxPerCell'], px=px,
                   version=q['version'], level=q['level'], mask=q['mask'], n=q['cellsPerModule'],
                   center=q['centerCells'], halo=q['haloCells'], qz=q['quietZoneModules'],
                   pitch=f['outer']['pitchCells'], ramp=f['outer']['rampCells'],
                   particles=f['particles'], ec_budget=q.get('ecArtBudget', 0.0), fps=f['fps'])


@lru_cache(maxsize=4)
def _grid(cols: int, rows: int):
    ys, xs = np.mgrid[0:rows, 0:cols]
    X = ((xs + 0.5 - cols / 2) / (rows / 2)).astype(np.float32)
    Y = ((ys + 0.5 - rows / 2) / (rows / 2)).astype(np.float32)
    return X, Y


def _shape_exponent(t: float) -> float:
    """Superellipse exponent of the outer stipple: 2 = disc, large = square."""
    keys = [(0.0, 2.0), (1.9, 2.0), (2.2, 9.0), (3.9, 9.0), (4.2, 2.0), (7.3, 2.0), (7.6, 9.0),
            (8.2, 9.0), (8.5, 2.0), (10.0, 2.0)]
    for (t0, p0), (t1, p1) in zip(keys, keys[1:]):
        if t0 <= t <= t1:
            u = smoothstep(t0, t1, t) if t1 > t0 else 1.0
            return float(p0 + (p1 - p0) * u)
    return 2.0


_FLOW_KEYS = np.array([
    (0.00, 0.45, -0.10, 0.00, 0.0), (0.80, 0.50, -0.15, 0.00, 0.0),
    (1.10, 1.25, -0.75, 0.00, 0.0), (1.95, 1.25, -0.75, 0.00, 0.0),
    (2.25, 0.15, 1.40, 0.00, 0.0), (2.95, 0.20, 1.50, 0.00, 0.0),
    (3.20, 0.70, 0.90, 0.00, 0.0), (3.95, 0.60, 0.90, 0.00, 0.0),
    (4.20, 0.20, -0.45, 0.00, 0.0), (4.95, 0.30, -0.30, 0.00, 0.0),
    (5.25, 0.00, 0.00, 0.95, 0.0), (6.05, 0.00, 0.00, 0.95, 0.0),
    (6.35, 0.00, 0.00, 0.00, 0.9), (7.15, 0.00, 0.00, 0.00, 0.9),
    (7.45, 1.00, -0.95, 0.00, 0.0), (8.25, 1.10, -1.00, 0.00, 0.0),
    (8.50, 2.10, 0.05, 0.00, 0.0), (8.95, 2.10, 0.00, 0.00, 0.0),
    (9.30, 0.60, -0.25, 0.00, 0.0), (10.0, 0.45, -0.10, 0.00, 0.0)])


def _flow(t):
    """(swirl, radial, horizontal, iso) courier flow strengths; t may be an array."""
    tt = np.mod(t, 10.0)
    k = _FLOW_KEYS
    return tuple(np.interp(tt, k[:, 0], k[:, j]) for j in range(1, 5))


def couriers(t: float, spec: FrameSpec, aspect: float, aperture: float):
    """Positions (X, Y in frame units), sizes (cells) and life fade of all couriers."""
    n = spec.particles
    idx = np.arange(n)
    life = 0.55 + 0.75 * hash2(idx, 1, 401)
    phase = hash2(idx, 2, 402)
    k = np.floor(t / life + phase)                       # which life we are in
    born = (k - phase) * life
    age = t - born
    sx = (hash2(idx, k, 403) * 2 - 1) * aspect
    sy = hash2(idx, k, 404) * 2 - 1
    x, y = sx.astype(np.float64), sy.astype(np.float64)
    dt = 1.0 / spec.fps
    steps = np.ceil(age / dt).astype(int)
    for s in range(int(steps.max())):
        active = s < steps
        tt = born + s * dt
        sw, rad, hor, iso = _flow(tt)
        r = np.hypot(x, y) + 1e-3
        ux, uy = x / r, y / r
        vx = sw * (-uy) / np.sqrt(r) + rad * ux + hor + iso * 0.866
        vy = sw * (ux) / np.sqrt(r) + rad * uy - iso * 0.5
        nz = perlin3(x * 1.3, y * 1.3, tt * 0.5) * 0.25
        vx = vx + nz
        vy = vy + perlin3(x * 1.3 + 9, y * 1.3, tt * 0.5) * 0.25
        x = np.where(active, x + vx * dt * 0.55, x)
        y = np.where(active, y + vy * dt * 0.55, y)
        x = np.where(x > aspect, x - 2 * aspect, np.where(x < -aspect, x + 2 * aspect, x))
    u = age / life
    fade = np.clip(np.minimum(u / 0.15, (1 - u) / 0.2), 0, 1)
    size_class = hash2(idx, 3, 405)
    size = np.where(size_class < 0.62, 1, np.where(size_class < 0.92, 2, spec.n))
    inside = (np.abs(x) < aperture) & (np.abs(y) < aperture)
    return x, y, size, fade * (~inside)


def robustness_tiers(style: HT.HalftoneStyle):
    """Progressively safer renderings, used only when a decoder rejects a frame."""
    from dataclasses import replace
    yield style                                                   # 0: art first
    yield replace(style, halo=style.halo + 1)                     # 1: wider data halo on disagreeing modules
    yield replace(style, halo=style.halo + 1, contrast=1.0, timing_halftone=False)
    yield replace(style, center=style.n, halo=0)                  # 3: plain modules (always valid)


def _decodes(cells: np.ndarray, payload: str, spec: FrameSpec) -> bool:
    """Decoder feedback: the aperture alone must read with zxing AND zbar at the
    module size it has in the 1080p version of the film (12 px per module)."""
    from ..validate import decoders as D
    img = HT.to_pixels(cells, max(1, 12 // spec.n))
    img = np.pad(img, 16, constant_values=255)
    return (payload in D.zxing(img)) and (payload in D.zbar(img))


def _decodes_full(img: np.ndarray, payload: str) -> bool:
    """The whole frame, as a viewer would screenshot it, scaled to 1080p."""
    from ..validate import decoders as D
    h, w = img.shape
    probe = D.perturb(img, f'scale{1080 / h:.4f}') if h > 1080 else img
    return (payload in D.zxing(probe)) and (payload in D.zbar(probe))


def _outer(G: np.ndarray, spec: FrameSpec, t: float, tier: int) -> np.ndarray:
    """Halftone of the scene outside the aperture. Higher tiers are calmer."""
    cols, rows, px, p = spec.cols, spec.rows, spec.px, spec.pitch
    r0, c0 = spec.qr_origin
    Gc = G[:rows - rows % p, :cols - cols % p]
    dark = 1 - Gc.reshape(rows // p, p, cols // p, p).mean(axis=(1, 3))
    pr, pc = np.mgrid[0:dark.shape[0], 0:dark.shape[1]]
    cy, cx = (pr + 0.5) * p, (pc + 0.5) * p
    dist = np.maximum(np.maximum(r0 - cy, cy - (r0 + spec.qr_cells)), np.maximum(c0 - cx, cx - (c0 + spec.qr_cells)))
    ramp_len = float(spec.ramp) * (1, 2.5, 3.5)[tier]
    dark = dark * smoothstep(2.0, ramp_len, dist)
    if tier >= 1:
        dark = 0.5 + (dark - 0.5) * (0.55 if tier == 1 else 0.3)
        dark = dark * smoothstep(2.0, ramp_len, dist)
    pitch_px = p * px
    H, W = dark.shape[0] * pitch_px, dark.shape[1] * pitch_px
    loc = (np.arange(pitch_px) + 0.5) - pitch_px / 2
    ly, lx = np.meshgrid(loc, loc, indexing='ij')
    e = 2.0 if tier >= 1 else _shape_exponent(t % 10)
    dist_tile = (np.abs(lx) ** e + np.abs(ly) ** e) ** (1 / e)
    up = lambda a_: np.repeat(np.repeat(a_, pitch_px, axis=0), pitch_px, axis=1)
    darkU = up(dark.astype(np.float32))
    distU = np.tile(dist_tile.astype(np.float32), (dark.shape[0], dark.shape[1]))
    rmax = pitch_px * 0.71
    black_dot_r = rmax * np.sqrt(np.clip(darkU * 2, 0, 1)) * 0.71
    white_dot_r = rmax * np.sqrt(np.clip((1 - darkU) * 2, 0, 1)) * 0.71
    cov_black = np.clip(black_dot_r - distU + 0.5, 0, 1)
    cov_white = np.clip(white_dot_r - distU + 0.5, 0, 1)
    img = np.where(darkU <= 0.5, 1 - cov_black, cov_white)
    canvas = np.ones((spec.height, spec.width), np.float32)
    canvas[:H, :W] = img
    return canvas


def _draw_couriers(canvas: np.ndarray, t: float, spec: FrameSpec) -> None:
    cols, rows, px = spec.cols, spec.rows, spec.px
    r0, c0 = spec.qr_origin
    aspect = cols / rows
    ap = (spec.qr_cells / 2 + 6) / (rows / 2)
    x, y, size, fade = couriers(t % 10, spec, aspect, ap)
    pxr = ((y + 1) * rows / 2 * px).astype(int)
    pxc = ((x + aspect) * rows / 2 * px).astype(int)
    qr_y0, qr_x0 = r0 * px, c0 * px
    qr_y1, qr_x1 = (r0 + spec.qr_cells) * px, (c0 + spec.qr_cells) * px
    keep = 8 * px
    for i in np.flatnonzero(fade > 0.05):
        s = max(1, int(round(size[i] * px * fade[i])))
        y0, x0 = pxr[i] - s // 2, pxc[i] - s // 2
        y1, x1 = y0 + s, x0 + s
        if y1 <= 0 or x1 <= 0 or y0 >= spec.height or x0 >= spec.width:
            continue
        if not (y1 <= qr_y0 - keep or y0 >= qr_y1 + keep or x1 <= qr_x0 - keep or x0 >= qr_x1 + keep):
            continue
        cyy, cxx = min(spec.height - 1, max(0, pxr[i])), min(spec.width - 1, max(0, pxc[i]))
        canvas[max(0, y0):y1, max(0, x0):x1] = 0.0 if canvas[cyy, cxx] > 0.5 else 1.0


def render_frame(t: float, url: str, spec: FrameSpec, min_qtier: int = 0, min_otier: int = 0):
    """Return (uint8 image [H,W], info dict).

    Decoder feedback: the QR aperture is decoded on its own and the whole frame
    is decoded at 1080p by zxing and zbar. On failure the frame is rebuilt with
    a calmer surround and then, if needed, a more conservative module style."""
    cols, rows, px = spec.cols, spec.rows, spec.px
    X, Y = _grid(cols, rows)
    G = timeline.field(t, X, Y)

    r0, c0 = spec.qr_origin
    q = spec.qz * spec.n
    dr, dc = r0 + q, c0 + q
    D = spec.data_cells
    region = G[dr:dr + D, dc:dc + D]
    style = HT.HalftoneStyle(n=spec.n, center=spec.center, halo=spec.halo)
    g = np.clip(0.5 + (region - 0.5) * style.contrast, 0, 1)
    art = g < HT.threshold_map(D, D)
    N = spec.modules
    frac = art.reshape(N, spec.n, N, spec.n).mean(axis=(1, 3))
    target = frac > 0.5
    weight = np.abs(frac - 0.5) * 2 + 0.02
    a = qart.optimise(url, target, weight, spec.version, spec.level, spec.mask)
    lay = E.layout(spec.version, spec.level)
    override = qart.ec_art_overrides(a, target, weight, spec.ec_budget) if spec.ec_budget > 0 else None
    qr_y0, qr_x0 = r0 * px, c0 * px
    qr_y1, qr_x1 = (r0 + spec.qr_cells) * px, (c0 + spec.qr_cells) * px

    out = None
    for qtier, st in enumerate(robustness_tiers(style)):
        if qtier < min_qtier:
            continue
        cells = HT.module_image(a.qr.matrix, lay.kind, region, st, override if qtier == 0 else None, target)
        cells = HT.quiet_zone(cells, spec.qz, spec.n)
        if spec.feedback and not _decodes(cells, a.payload, spec):
            continue
        qr_px = HT.to_pixels(cells, px).astype(np.float32) / 255.0
        for otier in range(min_otier, 3):
            canvas = _outer(G, spec, t, otier)
            if otier < 2:
                _draw_couriers(canvas, t, spec)
            canvas[qr_y0:qr_y1, qr_x0:qr_x1] = qr_px          # nothing may touch the aperture
            out = (np.clip(canvas, 0, 1) * 255 + 0.5).astype(np.uint8)
            if not spec.feedback or _decodes_full(out, a.payload):
                break
            out = None
        if out is not None:
            break
    if out is None:
        raise RuntimeError(f'frame at t={t:.4f} failed every robustness tier')
    info = {'url': url, 'payload': a.payload, 'agreement': round(a.agreement, 4),
            'controlled': a.stats['controlled'], 'free_bits': a.stats['free_bits'],
            'qr_tier': qtier, 'outer_tier': otier, 'movement': timeline.movement_at(t % 10),
            'qr_box': [int(qr_x0), int(qr_y0), int(qr_x1), int(qr_y1)]}
    return out, info
