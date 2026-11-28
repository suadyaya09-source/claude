"""Vectorised procedural primitives (numpy): hashing, gradient noise, fbm, easing."""
from __future__ import annotations

import numpy as np

_rng = np.random.default_rng(1729)
_PERM = np.concatenate([_rng.permutation(256)] * 2).astype(np.int64)
_G3 = np.array([[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1],
                [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]], np.float32)


def _fade(t):
    return t * t * t * (t * (t * 6 - 15) + 10)


def perlin3(x, y, z):
    """Classic improved Perlin noise in [-1,1] (roughly), any broadcastable shape."""
    x = np.asarray(x, np.float32)
    y = np.asarray(y, np.float32)
    z = np.asarray(z, np.float32)
    x, y, z = np.broadcast_arrays(x, y, z)
    xi = np.floor(x).astype(np.int64)
    yi = np.floor(y).astype(np.int64)
    zi = np.floor(z).astype(np.int64)
    xf, yf, zf = x - xi, y - yi, z - zi
    xi &= 255
    yi &= 255
    zi &= 255
    u, v, w = _fade(xf), _fade(yf), _fade(zf)
    P = _PERM

    def grad(h, dx, dy, dz):
        g = _G3[h % 12]
        return g[..., 0] * dx + g[..., 1] * dy + g[..., 2] * dz

    a = P[xi] + yi
    aa = P[a] + zi
    ab = P[a + 1] + zi
    b = P[xi + 1] + yi
    ba = P[b] + zi
    bb = P[b + 1] + zi
    x1 = grad(P[aa], xf, yf, zf) * (1 - u) + grad(P[ba], xf - 1, yf, zf) * u
    x2 = grad(P[ab], xf, yf - 1, zf) * (1 - u) + grad(P[bb], xf - 1, yf - 1, zf) * u
    y1 = x1 * (1 - v) + x2 * v
    x1 = grad(P[aa + 1], xf, yf, zf - 1) * (1 - u) + grad(P[ba + 1], xf - 1, yf, zf - 1) * u
    x2 = grad(P[ab + 1], xf, yf - 1, zf - 1) * (1 - u) + grad(P[bb + 1], xf - 1, yf - 1, zf - 1) * u
    y2 = x1 * (1 - v) + x2 * v
    return (y1 * (1 - w) + y2 * w).astype(np.float32)


def fbm(x, y, z, octaves=4, lac=2.0, gain=0.5):
    s, amp, f = 0.0, 1.0, 1.0
    norm = 0.0
    for _ in range(octaves):
        s = s + amp * perlin3(x * f, y * f, z * f)
        norm += amp
        amp *= gain
        f *= lac
    return s / norm


def hash2(i, j, seed=0):
    """Deterministic integer hash -> float in [0,1)."""
    i = np.asarray(i, np.int64)
    j = np.asarray(j, np.int64)
    h = (i * 374761393 + j * 668265263 + seed * 982451653) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF) / float(0x1000000)


def hash3(i, j, k, seed=0):
    return hash2(np.asarray(i, np.int64) * 31 + np.asarray(k, np.int64) * 7919, j, seed)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def ease_in_out(t):
    t = np.clip(t, 0, 1)
    return np.where(t < 0.5, 4 * t ** 3, 1 - (-2 * t + 2) ** 3 / 2)


def ease_out(t, p=3):
    t = np.clip(t, 0, 1)
    return 1 - (1 - t) ** p


def ease_in(t, p=3):
    return np.clip(t, 0, 1) ** p


def mix(a, b, t):
    return a + (b - a) * t


def rot(x, y, ang):
    c, s = np.cos(ang), np.sin(ang)
    return x * c - y * s, x * s + y * c
