"""Sub-module halftone rendering of an ArtQR.

Every module is drawn as an n x n grid of micro-cells. The central c x c cells
carry the module's true value (this is where decoders sample); the surrounding
cells reproduce the image through a temporally stable blue-noise threshold, so
the picture is drawn by the QR itself at n times its module resolution.

Function patterns (finders, separators, alignment, timing, format, version and
the dark module) are drawn according to `FunctionStyle` and are solid by
default: they are what a decoder uses to find and calibrate the grid.
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np

from . import encoder as E

CACHE = Path(__file__).resolve().parent / '_cache'


@lru_cache(maxsize=None)
def blue_noise(size: int = 64, seed: int = 11) -> np.ndarray:
    """Void-and-cluster blue-noise threshold map in (0,1), cached on disk."""
    CACHE.mkdir(exist_ok=True)
    f = CACHE / f'bluenoise_{size}_{seed}.npy'
    if f.exists():
        return np.load(f)
    rng = np.random.default_rng(seed)
    n = size * size
    fy = np.fft.fftfreq(size)[:, None]
    fx = np.fft.fftfreq(size)[None, :]
    sigma = 1.5
    kern = np.exp(-2 * (np.pi * sigma) ** 2 * (fx ** 2 + fy ** 2))

    def energy(m):
        return np.real(np.fft.ifft2(np.fft.fft2(m.astype(np.float64)) * kern))

    pattern = rng.random((size, size)) < 0.1
    # relax initial pattern: move tightest cluster to largest void until stable
    for _ in range(n):
        e = energy(pattern)
        cluster = np.unravel_index(np.argmax(np.where(pattern, e, -np.inf)), pattern.shape)
        pattern[cluster] = False
        e = energy(pattern)
        void = np.unravel_index(np.argmin(np.where(pattern, np.inf, e)), pattern.shape)
        if void == cluster:
            pattern[cluster] = True
            break
        pattern[void] = True
    rank = np.zeros((size, size), np.int64)
    ones = int(pattern.sum())
    p = pattern.copy()
    for r in range(ones - 1, -1, -1):          # phase 1: remove clusters
        e = energy(p)
        idx = np.unravel_index(np.argmax(np.where(p, e, -np.inf)), p.shape)
        p[idx] = False
        rank[idx] = r
    p = pattern.copy()
    for r in range(ones, n):                   # phase 2/3: fill voids
        e = energy(p)
        idx = np.unravel_index(np.argmin(np.where(p, np.inf, e)), p.shape)
        p[idx] = True
        rank[idx] = r
    out = (rank + 0.5) / n
    np.save(f, out)
    return out


def threshold_map(h: int, w: int, offset: tuple[int, int] = (0, 0)) -> np.ndarray:
    bn = blue_noise()
    s = bn.shape[0]
    oy, ox = offset
    ry = (np.arange(h) + oy) % s
    rx = (np.arange(w) + ox) % s
    return bn[np.ix_(ry, rx)]


@dataclass
class HalftoneStyle:
    n: int = 6                 # micro-cells per module side
    center: int = 2            # data cells per module side (centred)
    halo: int = 1              # extra ring of data-coloured cells for modules that disagree with the image
    contrast: float = 1.35     # S-curve on the image before dithering
    function_solid: bool = True
    timing_halftone: bool = True   # timing modules drawn as centre+halo instead of solid squares


def module_image(matrix: np.ndarray, kind: np.ndarray, image: np.ndarray, style: HalftoneStyle,
                 override: np.ndarray | None = None, target_dark: np.ndarray | None = None,
                 thr_offset: tuple[int, int] = (0, 0)) -> np.ndarray:
    """Return bool [N*n, N*n] micro-cell image, True = dark.

    `image` is grayscale in [0,1] (0 = black) at micro-cell resolution."""
    N = matrix.shape[0]
    n, c = style.n, style.center
    H = N * n
    if image.shape != (H, H):
        raise ValueError(f'image must be {H}x{H}, got {image.shape}')
    g = np.clip(image, 0, 1)
    if style.contrast != 1:
        g = 0.5 + (g - 0.5) * style.contrast
        g = np.clip(g, 0, 1)
    art = g < threshold_map(H, H, thr_offset)

    # module-centre geometry
    cell = np.arange(H) % n
    lo = (n - c) // 2
    in_center_1d = (cell >= lo) & (cell < lo + c)
    in_halo_1d = (cell >= lo - style.halo) & (cell < lo + c + style.halo)
    center = in_center_1d[:, None] & in_center_1d[None, :]
    halo = in_halo_1d[:, None] & in_halo_1d[None, :]

    value = matrix.copy()
    if override is not None and target_dark is not None:
        value = np.where(override, target_dark, value)
    up = lambda a: np.repeat(np.repeat(a, n, axis=0), n, axis=1)
    v_up = up(value)

    # modules whose value disagrees with the picture around them get a halo
    dark_frac = art.reshape(N, n, N, n).mean(axis=(1, 3))
    disagree = np.where(value, dark_frac < 0.5, dark_frac > 0.5)
    region = np.where(up(disagree), halo, center)

    out = np.where(region, v_up, art)
    func = kind != E.KIND_DATA
    if style.timing_halftone:
        timing = kind == E.KIND_TIMING
        func = func & ~timing
        out = np.where(up(timing) & halo, up(matrix), out)
    if style.function_solid:
        out = np.where(up(func), up(matrix), out)
    return out


def quiet_zone(cells: np.ndarray, modules: int, n: int) -> np.ndarray:
    pad = modules * n
    return np.pad(cells, pad, constant_values=False)


def to_pixels(cells: np.ndarray, px_per_cell: int) -> np.ndarray:
    """Upscale micro-cells to an 8-bit image (0 black, 255 white), crisp edges."""
    img = np.where(cells, 0, 255).astype(np.uint8)
    if px_per_cell == 1:
        return img
    return np.repeat(np.repeat(img, px_per_cell, axis=0), px_per_cell, axis=1)
