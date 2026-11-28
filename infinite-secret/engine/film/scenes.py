"""Procedural monochrome scenes for the film.

Every scene is a pure function of continuous space and time that returns a
luminance field G in [0, 1] (0 = black). Space is measured in units of half the
frame height: Y runs from -1 (top) to +1 (bottom), X spans the 16:9 width, and
(0, 0) is the centre of the functional QR. Because scenes are continuous
fields, they are sampled at whatever resolution the compositor asks for and
the QR engine decides how they become modules.
"""
from __future__ import annotations

import numpy as np

from .noise import (ease_in, ease_in_out, ease_out, fbm, hash2, hash3, mix, perlin3, rot,
                    smoothstep)

TAU = 2 * np.pi
LOOP = 10.0   # seconds; every global periodic motion repeats with this period


# --------------------------------------------------------------------- eye
def _bump(t, a, b, c, d):
    """0 before a, rises to 1 by b, holds, falls to 0 between c and d."""
    return smoothstep(a, b, t) * (1 - smoothstep(c, d, t))


def eye_state(t: float) -> dict:
    """Animation curves for the eye, periodic over the loop (t=10 == t=0)."""
    tl = t % LOOP
    # time measured on a circle that starts at 9.0s (final eye forms) and wraps
    u = (tl - 9.0) % LOOP            # 0 at 9.0s, 1.0 at loop point, 2.0 at 1.0s
    complexity = float(np.clip(1.0 - smoothstep(0.15, 0.85, u - 1.0), 0, 1) * smoothstep(0.05, 0.55, u))
    blink = float(_bump(u, 1.28, 1.38, 1.42, 1.56))
    openness = float(smoothstep(0.0, 0.45, u)) * (1 - 0.97 * blink)
    pupil = 0.30 + 0.06 * np.sin(TAU * u / 2.0) - 0.08 * float(_bump(u, 1.4, 1.55, 1.62, 1.85))
    gx = 0.05 * np.sin(TAU * u / 2.0 * 3) * (1 - blink)
    gy = 0.025 * np.sin(TAU * u / 2.0 * 2 + 1.0)
    return dict(complexity=complexity, openness=openness, pupil=float(pupil), gaze=(float(gx), float(gy)), u=u)


def lid_curves(X, openness, w=1.62):
    q = np.clip(1 - (X / w) ** 2, 0, 1)
    shape_u = q ** 1.15
    shape_l = q ** 1.35
    closed = 0.10 * shape_l
    yu = mix(closed, -0.66 * shape_u, openness)
    yl = mix(closed + 0.002, 0.50 * shape_l, openness)
    return yu, yl


def eye(X, Y, t, st=None, scale=1.0):
    st = st or eye_state(t)
    X = X / scale
    Y = Y / scale
    op, cx = st['openness'], st['complexity']
    gx, gy = st['gaze']
    yu, yl = lid_curves(X, op)
    inside = (Y > yu) & (Y < yl)
    phase = TAU * t / LOOP

    # ---- outside: topographic almond contours (op art), drifting outward
    rho = np.sqrt((X / 1.62) ** 2 + (Y / 0.64) ** 2 * (1 + 0.9 * (X / 1.62) ** 2))
    warp = 0.035 * fbm(X * 1.3, Y * 1.3, np.cos(phase) * 0.8 + 3, 3)
    bands = np.sin(TAU * ((rho + warp) * 9.0 - 10 * t / LOOP))
    width = 0.55 + 0.35 * smoothstep(0.9, 2.4, rho)
    out = np.where(bands > width - 1 + 0.25, 1.0, 0.0).astype(np.float32)
    if cx > 0:
        rho2 = np.hypot(X - 0.18, (Y + 0.05) / 0.62)
        moire = np.sin(TAU * (rho2 * 13.0 + 20 * t / LOOP)) > 0.55
        out = np.where(moire & (rho > 1.15), mix(out, 1 - out, cx), out)
    # lashes: dark strands growing from the upper lid
    lid_dist = yu - Y
    xs = X / 1.62
    lash_angle = xs * 1.4
    lash_coord = (X - lid_dist * np.tan(lash_angle)) * 26
    lashes = (np.abs(np.sin(lash_coord * np.pi)) < 0.22) & (lid_dist > 0) & \
             (lid_dist < 0.20 * np.clip(1 - np.abs(xs) ** 2, 0, 1) * op) & (np.abs(xs) < 0.92)
    out = np.where(lashes, 0.0, out)
    lid_line = (np.abs(Y - yu) < 0.022 + 0.01 * (1 - op)) | (np.abs(Y - yl) < 0.012)
    out = np.where(lid_line & (np.abs(X) < 1.62), 0.0, out)

    # ---- sclera with depth shading
    edge = np.minimum(Y - yu, yl - Y)
    sclera = 0.97 - 0.55 * (1 - smoothstep(0.0, 0.16, edge)) - 0.35 * smoothstep(0.55, 1.0, np.abs(X) / 1.62)

    # ---- iris
    dx, dy = X - gx, Y - gy
    d = np.hypot(dx, dy)
    a = np.arctan2(dy, dx)
    ri = 0.47
    rp = ri * np.clip(st['pupil'], 0.05, 0.98)
    ca, sa = np.cos(a), np.sin(a)
    t3 = np.cos(phase) * 0.3
    n1 = perlin3(ca * 2.2 + 7, sa * 2.2, d * 5 + t3)
    fibers = 0.5 + 0.5 * np.sin(a * 110 + 9 * n1 + 4 * np.sin(d * 40))
    fibers2 = 0.5 + 0.5 * np.sin(a * 47 - 5 * perlin3(ca * 4, sa * 4 + 3, d * 9))
    crypts = fbm(ca * 5 + d * 9, sa * 5 - d * 9, 1.7 + t3 * 0.5, 3)
    rel = (d - rp) / np.maximum(ri - rp, 1e-3)
    collar = np.abs(d - (rp + (ri - rp) * (0.33 + 0.04 * np.sin(a * 17 + 2 * n1)))) < 0.012
    iris = 0.10 + 0.62 * (0.55 * fibers + 0.45 * fibers2) * (0.35 + 0.65 * smoothstep(0.0, 0.5, rel))
    iris = np.where(crypts > 0.18, iris * 0.35, iris)
    iris = np.where(collar, 0.95, iris)
    iris = iris * (1 - 0.85 * smoothstep(0.80, 1.0, rel))     # limbal ring
    if cx > 0:
        # the final eye: a spiral galaxy turning inside the iris
        spiral = np.sin(2 * a + 11 * np.log(np.maximum(d, 1e-3)) - TAU * t / LOOP * 3)
        arms = smoothstep(0.35, 0.95, spiral) * smoothstep(0.05, 0.35, rel) * (1 - smoothstep(0.6, 0.95, rel))
        stars = hash2(np.floor(X * 160), np.floor(Y * 160), 3) > 0.985
        iris = mix(iris, np.maximum(iris * 0.4, arms * 0.95), cx * 0.85)
        iris = np.where(stars & (rel > 0) & (rel < 0.9) & (cx > 0.3), 1.0, iris)
    # shadow of the upper lid across the iris
    iris = iris * (0.35 + 0.65 * smoothstep(0.0, 0.10, Y - yu))
    # pupil
    pupil_edge = rp * (1 + 0.025 * perlin3(ca * 3, sa * 3, 5.0))
    in_pupil = d < pupil_edge
    pupil = np.zeros_like(X)
    if cx > 0:
        # inside the pupil: a tiny square tunnel and a field of points
        cheb = np.maximum(np.abs(dx), np.abs(dy)) / np.maximum(rp, 1e-3)
        z = 0.12 / np.maximum(cheb, 1e-3) + TAU * t / LOOP * 0.8
        ring = (np.mod(z, 1.0) < 0.16) & (cheb > 0.08)
        pts = hash2(np.floor(X * 220), np.floor(Y * 220), 9) > 0.992
        pupil = np.where((ring | pts) & (cheb < 0.62), 0.85 * cx, 0.0)
    g_in = np.where(d < ri, iris, sclera)
    g_in = np.where(in_pupil, pupil, g_in)
    # window reflection: a small square light, the only rectangle of pure white
    hx, hy = gx - 0.165, gy - 0.155
    win = (np.abs(X - hx) < 0.052) & (np.abs(Y - hy) < 0.042)
    mull = (np.abs(X - hx) < 0.006) | (np.abs(Y - hy) < 0.005)
    g_in = np.where(win & ~mull & (d < ri * 1.05), 1.0, g_in)
    g_in = np.where(np.hypot(X - gx - 0.11, Y - gy + 0.10) < 0.018, 1.0, g_in)
    G = np.where(inside, g_in, out)
    return G.astype(np.float32)


# --------------------------------------------------------------------- black hole
def lattice(x, y, size, seed, density=0.5):
    return (hash2(np.floor(x / size), np.floor(y / size), seed) < density)


def black_hole(X, Y, t, tau):
    """tau: 0..1 local time. Horizon radius starts where the dilated pupil left off."""
    Rh = mix(0.40, 0.27, ease_out(tau, 2))
    spin = TAU * t / LOOP * 6
    r = np.hypot(X, Y) + 1e-6
    a = np.arctan2(Y, X)
    # gravitational lensing of a module lattice (thin-lens point mass)
    Re = 0.62
    rs = r - Re * Re / r
    swirl = 0.9 * ease_in_out(tau) / (r + 0.15)
    sa = a + swirl + spin * 0.05
    sx, sy = rs * np.cos(sa), rs * np.sin(sa)
    drift = tau * 0.4
    bg = lattice(sx + drift, sy, 0.05, 21, 0.09)
    fine = lattice(sx * 1.0 + drift, sy, 0.016, 22, 0.035)
    G = np.where(bg | fine, 1.0, 0.0)
    G = G * smoothstep(Rh * 1.05, Rh * 2.4, r)            # strong redshift near the hole
    # accretion disk (tilted), Doppler-boosted on the approaching side
    k = 0.21
    dy = Y / k
    rd = np.hypot(X, dy)
    ad = np.arctan2(dy, X)
    band = smoothstep(Rh * 1.45, Rh * 1.9, rd) * (1 - smoothstep(Rh * 3.3, Rh * 4.6, rd))
    streak = (np.sin(rd * 55 - ad * 3 - spin * 2.2 + 3 * perlin3(rd * 6, ad, t)) > -0.1).astype(np.float32)
    boost = 0.65 + 0.35 * np.cos(ad)
    disk = band * (0.15 + 0.85 * streak) * boost
    # lensed image of the far side of the disk arching over and under the hole
    halo_r = Rh * (1.55 + 0.18 * np.cos(a * 2))
    halo = np.exp(-((r - halo_r) / (Rh * 0.20)) ** 2) * (np.sin(a * 9 - spin * 1.5 + r * 30) > -0.3)
    photon = np.exp(-((r - Rh * 1.10) / (Rh * 0.035)) ** 2)
    G = np.maximum(G, halo * 0.95)
    G = np.maximum(G, photon)
    G = np.where(r < Rh, 0.0, G)
    front = (dy > 0) | (r > Rh)
    G = np.where(front, np.maximum(G, disk), G)
    return np.clip(G, 0, 1).astype(np.float32)


# --------------------------------------------------------------------- tunnel
def tunnel(X, Y, t, tau):
    """A square tunnel of recursive module rings.

    Flight speed is deliberately steady (about two rings per second) and the
    rings are thin: fast rings filling the near field read as full-screen
    flashing, which the flash-safety check rejects."""
    ang = 0.55 * tau + 0.2 * np.sin(tau * 3)
    x, y = rot(X, Y, ang)
    cheb = np.maximum(np.abs(x), np.abs(y)) + 1e-4
    z = 0.21 / cheb + 2.0 * tau
    side = np.where(np.abs(x) > np.abs(y), np.where(x > 0, 0, 2), np.where(y > 0, 1, 3))
    along = np.where(np.abs(x) > np.abs(y), y / cheb, x / cheb) * 0.5 + 0.5
    u = side * 1.0 + along                                  # 0..4 around the square
    cell_u = np.floor(u * 9)
    cell_z = np.floor(z * 5)
    bits = hash3(cell_u, cell_z, 5) < 0.5
    fz = np.mod(z, 1.0)
    frame = (fz < 0.045) | ((fz > 0.12) & (fz < 0.14))
    inner = (np.mod(u * 9, 1.0) > 0.16) & (np.mod(z * 5, 1.0) > 0.16)
    G = np.where(bits & inner, 0.0, 1.0)
    G = np.where(frame, 0.0, G)
    # the near field is soft grey modules rather than slabs of black and white
    near = smoothstep(0.55, 1.4, cheb)
    G = mix(G, 0.5 + (G - 0.5) * 0.45, near)
    fog = smoothstep(0.09, 0.03, cheb)
    G = mix(G, 1.0, fog)
    return G.astype(np.float32)


# --------------------------------------------------------------------- portal
def portal(X, Y, t, tau, inner_fn):
    R = 0.10 * np.exp(3.55 * ease_in(tau, 1.6))
    r = np.hypot(X, Y)
    a = np.arctan2(Y, X)
    rel = r / R
    G = tunnel(X, Y, t, 1.0 + tau * 0.6)
    ring = (rel > 1.0) & (rel < 1.55)
    band = np.floor((rel - 1.0) / 0.55 * 4)
    speed = np.where(np.mod(band, 2) == 0, 1.0, -1.3) * (1.2 + band * 0.3)
    seg = np.floor((a / TAU + speed * tau * 0.35) * (36 + band * 12))
    bits = hash3(seg, band, 13) < 0.55
    gap = np.mod((rel - 1.0) / 0.55 * 4, 1.0) < 0.14
    ringG = np.where(bits & ~gap, 0.0, 1.0)
    G = np.where(ring, ringG, G)
    G = np.where(np.abs(rel - 1.0) < 0.018, 0.0, G)
    inside = rel <= 1.0
    if inside.any():
        G = np.where(inside, inner_fn(X, Y), G)
    return G.astype(np.float32)


# --------------------------------------------------------------------- eclipse
def eclipse(X, Y, t, tau, cx=0.0, cy=0.0, size=1.0):
    x, y = (X - cx) / size, (Y - cy) / size
    r = np.hypot(x, y)
    a = np.arctan2(y, x)
    Rs = 0.50
    gather = ease_out(np.clip(tau / 0.45, 0, 1), 3)
    # modules on a polar grid fall inward to build the solar disk
    ring_i = np.floor(r / 0.034)
    seg = np.floor((a / TAU + 0.5) * np.maximum(6, ring_i * 6.3))
    h = hash3(ring_i, seg, 31)
    reach = Rs + (1 - gather) * 1.6 * h
    cell_ok = (np.mod(r / 0.034, 1) > 0.18) & (np.mod((a / TAU + 0.5) * np.maximum(6, ring_i * 6.3), 1) > 0.18)
    sun = (r < reach) & (h < 0.25 + 0.75 * gather) & (r < Rs + (1 - gather) * 1.6)
    G = np.where(sun & (cell_ok | (gather > 0.97)), 1.0, 0.0)
    G = np.where((r < Rs) & (gather > 0.97), 1.0, G)
    # moon slides across
    mt = ease_in_out(np.clip((tau - 0.30) / 0.42, 0, 1))
    mx = mix(1.25, 0.0, mt)
    my = mix(-0.22, 0.0, mt)
    moon = np.hypot(x - mx, y - my) < Rs * 1.015
    total = smoothstep(0.62, 0.74, tau)
    # corona streamers grow as totality arrives
    ca, sa = np.cos(a), np.sin(a)
    streamer = fbm(ca * 3.0, sa * 3.0, r * 1.2 - tau * 0.6, 4)
    rays = 0.5 + 0.5 * np.sin(a * 46 + streamer * 9)
    falloff = np.exp(-(r - Rs) / (0.18 + 0.55 * total * (0.6 + 0.4 * streamer)))
    corona = (r > Rs) * falloff * (0.35 + 0.65 * rays) * (0.25 + 0.75 * total)
    G = np.maximum(G, np.clip(corona * 1.15, 0, 1) * gather)
    G = np.where(moon, 0.0, G)
    # diamond ring at the instant of totality
    bead = np.exp(-(np.hypot(x - Rs * 0.72, y + Rs * 0.70) / 0.05) ** 2) * _bump(tau, 0.60, 0.66, 0.70, 0.80)
    G = np.maximum(G, bead)
    # sparse dust in the dark sky
    dust = hash2(np.floor(X * 70), np.floor(Y * 70), 41) > 0.985
    G = np.where(dust & (G < 0.1) & ~moon, 0.8, G)
    return np.clip(G, 0, 1).astype(np.float32)


# --------------------------------------------------------------------- ocean
def ocean(X, Y, t, tau):
    horizon = mix(-0.05, -0.40, ease_in_out(tau))
    # sky: the eclipsed sun sets into the sea of code
    sun_y = horizon - 0.02 + 0.12 * (1 - ease_out(tau, 2))
    sky_g = eclipse(X, Y, t, 1.0, 0.0, sun_y, 0.55)
    sky = Y < horizon
    # water: perspective stripes of constant depth, displaced by the swell
    dz = np.maximum(Y - horizon, 1e-3)
    z = 0.42 / dz
    xw = X * z
    # slow, steady swell: near stripes are large, so their temporal frequency is
    # kept low enough that the sea never reads as flashing
    zw = z + tau * 0.35 + t * 0.12
    h = (0.55 * np.sin(zw * 1.25 + xw * 0.45 + t * 0.9)
         + 0.32 * np.sin(zw * 2.7 - xw * 0.85 + 1.3 - t * 0.6)
         + 0.18 * np.sin(zw * 5.3 + xw * 1.9 + 0.4)
         + 0.30 * perlin3(xw * 0.7, zw * 0.7, t * 0.6))
    band = np.mod(zw * 3.4 + h * 1.6, 1.0)
    water = (band < 0.46 + 0.1 * np.tanh(h)).astype(np.float32)
    cells = hash2(np.floor(xw * 5.0), np.floor(zw * 7.0), 51) < 0.5
    crest = (h > 0.55) & (band > 0.40) & (band < 0.62)
    water = np.where(crest, cells.astype(np.float32), water)
    glitter = (np.abs(xw) < 0.16 + 0.03 * z) & (band > 0.55) & (band < 0.8) & (hash2(np.floor(xw * 9), np.floor(zw * 9), 52) < 0.45)
    water = np.where(glitter, 1.0, water)
    water = mix(water, 0.45, smoothstep(7, 28, z))
    water = mix(water, 0.5 + (water - 0.5) * 0.5, 1 - smoothstep(0.3, 0.9, z))
    G = np.where(sky, sky_g, water)
    G = np.where(np.abs(Y - horizon) < 0.005, 0.0, G)
    return np.clip(G, 0, 1).astype(np.float32)


# --------------------------------------------------------------------- staircase
def staircase(X, Y, t, tau, flip=0.0):
    """Isometric terraced stairs, ray-cast through a voxel height field.

    In an isometric view, climbing one step is indistinguishable from sliding
    along the view axis, so a continuous climb loops forever -- the endless
    ascent of a Penrose staircase. `flip` sweeps a reversal of the face
    shading (Schroder-stairs inversion): the same stairs now descend."""
    scale = 6.5
    c = np.cos(np.pi / 6)
    climb = tau * 2.4                                   # steps climbed
    sx = X * scale / c + climb * (-2 * c) / c * 0.5
    sy = Y * scale + climb * 2.0 * 0.5
    i0 = (sx + 2 * sy) / 2
    j0 = (2 * sy - sx) / 2

    def H(fi, fj):
        return np.floor(-fi / 2.0) + np.floor(-fj / 3.0)
    hit = np.zeros(X.shape, bool)
    face = np.zeros(X.shape, np.int8)
    hi = np.zeros(X.shape, np.float32)
    hj = np.zeros(X.shape, np.float32)
    hk = np.zeros(X.shape, np.float32)
    prev_i = prev_j = None
    step = 1 / 8
    kr = int(scale * 3.2) + 6
    for k in np.arange(kr, -kr, -step):
        i = i0 + k
        j = j0 + k
        fi, fj = np.floor(i), np.floor(j)
        solid = (k < H(fi, fj)) & ~hit
        if prev_i is not None and solid.any():
            f = np.where(fi != prev_i, 1, np.where(fj != prev_j, 2, 0))
            face = np.where(solid, f, face)
            hi = np.where(solid, i, hi)
            hj = np.where(solid, j, hj)
            hk = np.where(solid, k, hk)
        hit |= solid
        prev_i, prev_j = fi, fj
        if hit.all():
            break
    # faces: tops white with module inlays, i-risers black with light bits, j-risers hatched
    inlay = hash2(np.floor(hi * 3), np.floor(hj * 3), 61) < 0.12
    top = np.where(inlay, 0.0, 0.97)
    bits = hash2(np.floor(hj * 4), np.floor(hk * 4), 62) < 0.10
    right = np.where(bits, 0.9, 0.03)
    hatch = np.mod(np.floor((hi + hk) * 7), 2) == 0
    left = np.where(hatch, 0.12, 0.62)
    G = np.where(face == 0, top, np.where(face == 1, right, left))
    if flip > 0:
        inv = np.where(face == 0, 0.03, np.where(face == 1, 0.97, left))
        front = smoothstep(flip * 3.4 - 1.7 - 0.05, flip * 3.4 - 1.7 + 0.05, X * 0.8 + Y * 0.5)
        G = mix(G, inv, 1 - front)
    G = np.where(hit, G, 1.0)
    return G.astype(np.float32)


# --------------------------------------------------------------------- fractal collapse
def droste(X, Y, t, tau):
    r = np.hypot(X, Y) + 1e-6
    a = np.arctan2(Y, X)
    S = 2.6
    zoom = 1.4 * tau + 1.8 * ease_in(tau, 3)
    p = np.log(r) / np.log(S) + a / TAU - zoom
    level = np.floor(p)
    q = p - level
    rho = S ** q
    xx, yy = rho * np.cos(a), rho * np.sin(a)
    cheb = np.maximum(np.abs(xx), np.abs(yy))
    cells = hash3(np.floor(xx * 5), np.floor(yy * 5), level.astype(np.int64) & 1023) < 0.47
    border = (np.abs(cheb - 1.0) < 0.07) | (np.abs(cheb - S * 0.97) < 0.05)
    grid = (np.mod(xx * 5, 1) < 0.12) | (np.mod(yy * 5, 1) < 0.12)
    G = np.where(cells, 0.0, 1.0)
    G = np.where(grid & (cheb > 1.0), 1.0, G)
    G = np.where(border, 0.0, G)
    # finder-like eye at the centre of every tile
    fx = np.abs(xx - 1.7 * np.sign(xx)) ; fy = np.abs(yy - 1.7 * np.sign(yy))
    finder = np.maximum(fx, fy)
    G = np.where(finder < 0.42, np.where((finder > 0.28) | (finder < 0.15), 0.0, 1.0), G)
    collapse = ease_in(np.clip((tau - 0.55) / 0.45, 0, 1), 2)
    core = r < 0.04 + 2.2 * collapse
    return np.where(core & (collapse > 0), storm(X, Y, t, 0.0), G).astype(np.float32)


# --------------------------------------------------------------------- storm
def storm(X, Y, t, tau, calm=0.0):
    r = np.hypot(X, Y) + 1e-6
    a = np.arctan2(Y, X)
    ts = t * 1.0
    omega = 2.4 / (r + 0.18)
    phi = a + omega * ts * 0.6
    order = smoothstep(0.35, 1.0, tau)            # chaos resolves into radial order
    turb = fbm(X * 1.5, Y * 1.5, ts * 0.8, 3) * (1 - order)
    s = perlin3(r * 34 + turb * 6, np.cos(phi + turb) * 2.4, np.sin(phi + turb) * 2.4)
    streak = s > 0.08 - 0.1 * order
    debris = hash3(np.floor(r * 22), np.floor((phi / TAU) * 64), 71) < 0.07
    G = np.where(streak, 1.0, 0.0)
    G = np.where(debris & (np.mod(r * 22, 1) > 0.3), 1.0 - G, G)
    # radial order: spokes that become iris fibres
    spokes = np.sin(a * 110 + 4 * perlin3(np.cos(a) * 2, np.sin(a) * 2, r * 3)) > 0.2
    G = np.where(order > 0, mix(G, spokes.astype(np.float32), order * smoothstep(0.1, 0.9, 1.6 - r)), G)
    eye_of_storm = r < 0.12 + 0.10 * calm
    G = np.where(eye_of_storm, 0.0, G)
    return np.clip(G, 0, 1).astype(np.float32)
