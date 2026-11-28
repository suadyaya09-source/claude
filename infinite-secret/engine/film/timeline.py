"""The film's choreography: one continuous organism, ten movements.

    0.00  The Living Eye        (blinks, the pupil breathes, then dilates)
    0.85  The Black Hole        (the pupil becomes an event horizon)
    2.00  The Infinite Tunnel   (a square aperture opens inside the horizon)
    3.00  The Endless Portal    (a ring of modules carries us into another universe)
    4.00  The Eclipse           (modules gather into a sun; a moon covers it)
    5.00  The Ocean of Code     (the eclipsed sun sets into binary waves)
    6.10  The Impossible Stairs (waves freeze into an endless iso staircase)
    7.20  The Fractal Collapse  (a recursive square spiral swallows everything)
    8.30  The Digital Storm     (fragments orbit a calm centre, then align)
    9.00  The Final Eye         (the storm becomes an iris; the eye opens)
   10.00 == 0.00                (seamless loop)

Transitions are spatial fronts (radial, square, tidal, diagonal) with a noisy
edge -- information re-encoding itself across the frame -- never crossfades.
"""
from __future__ import annotations

import numpy as np

from . import scenes as S
from .noise import ease_in_out, ease_out, fbm, smoothstep

MOVEMENTS = [
    (0.00, 'The Living Eye'), (0.85, 'The Black Hole'), (2.00, 'The Infinite Tunnel'),
    (3.00, 'The Endless Portal'), (4.00, 'The Eclipse'), (5.00, 'The Ocean of Code'),
    (6.10, 'The Impossible Staircase'), (7.20, 'The Fractal Collapse'), (8.30, 'The Digital Storm'),
    (9.00, 'The Final Eye'),
]


def movement_at(t: float) -> str:
    name = MOVEMENTS[0][1]
    for start, n in MOVEMENTS:
        if t >= start:
            name = n
    return name


def _front(dist, pos, X, Y, t, width=0.05, jitter=0.06):
    n = fbm(X * 4.0, Y * 4.0, t * 2.0, 2) * jitter
    return smoothstep(pos - width, pos + width, -(dist + n) + 2 * pos)  # 1 where dist < pos


def front_mask(dist, pos, X, Y, t, width=0.04, jitter=0.07):
    n = fbm(X * 3.5 + 11, Y * 3.5, t * 1.7, 2) * jitter
    return 1.0 - smoothstep(pos - width, pos + width, dist + n)


def field(t: float, X: np.ndarray, Y: np.ndarray) -> np.ndarray:
    t = float(t) % S.LOOP
    R = np.hypot(X, Y)
    cheb = np.maximum(np.abs(X), np.abs(Y))

    if t < 0.85:
        st = S.eye_state(t)
        dil = smoothstep(0.55, 0.85, t)
        st['pupil'] = st['pupil'] + dil * 0.55
        return S.eye(X, Y, t, st)
    if t < 1.50:
        tau = (t - 0.85) / 0.65
        st = S.eye_state(t)
        st['pupil'] = min(0.98, st['pupil'] + 0.55 + tau * 0.4)
        e = S.eye(X, Y, t, st, scale=1.0 + 0.9 * smoothstep(0.0, 1.0, tau))
        bh = S.black_hole(X, Y, t, tau * 0.45)
        # the horizon grows at a steady pace so the frame darkens gently
        m = front_mask(R, 0.30 + 2.5 * (0.5 - 0.5 * np.cos(np.pi * tau)), X, Y, t, 0.12, 0.10)
        return (e * (1 - m) + bh * m).astype(np.float32)
    if t < 2.00:
        return S.black_hole(X, Y, t, 0.45 + 0.55 * (t - 1.50) / 0.50)
    if t < 2.40:
        tau = (t - 2.00) / 0.40
        bh = S.black_hole(X, Y, t, 1.0)
        tn = S.tunnel(X, Y, t, tau * 0.4)
        m = front_mask(cheb, 0.02 + 2.0 * ease_in_out(tau) ** 1.5, X, Y, t)
        return (bh * (1 - m) + tn * m).astype(np.float32)
    if t < 3.00:
        return S.tunnel(X, Y, t, 0.4 + 0.6 * (t - 2.40) / 0.60)
    if t < 4.00:
        tau = (t - 3.00) / 1.00
        return S.portal(X, Y, t, tau, lambda x, y: S.eclipse(x, y, t, 0.0))
    if t < 5.00:
        return S.eclipse(X, Y, t, (t - 4.00) / 1.00)
    if t < 5.30:
        tau = (t - 5.00) / 0.30
        ec = S.eclipse(X, Y, t, 1.0)
        oc = S.ocean(X, Y, t, 0.0)
        tide = 1.0 - (Y + 1.1) / 2.2   # 0 at bottom
        m = front_mask(tide, 1.1 * ease_in_out(tau) + 0.0, X, Y, t, 0.03, 0.1)
        return (ec * (1 - m) + oc * m).astype(np.float32)
    if t < 6.10:
        return S.ocean(X, Y, t, (t - 5.30) / 0.80)
    if t < 6.45:
        tau = (t - 6.10) / 0.35
        oc = S.ocean(X, Y, t, 1.0)
        stc = S.staircase(X, Y, t, 0.0)
        diag = (X - Y * 0.6 + 2.6) / 5.2
        m = front_mask(diag, 1.1 * ease_in_out(tau), X, Y, t, 0.03, 0.1)
        return (oc * (1 - m) + stc * m).astype(np.float32)
    if t < 7.20:
        tau = (t - 6.45) / 0.75
        return S.staircase(X, Y, t, tau, flip=smoothstep(0.45, 1.0, tau))
    if t < 7.55:
        tau = (t - 7.20) / 0.35
        stc = S.staircase(X, Y, t, 1.0, flip=1.0)
        dr = S.droste(X, Y, t, 0.0)
        m = front_mask(cheb, 2.1 * ease_in_out(tau), X, Y, t)
        return (stc * (1 - m) + dr * m).astype(np.float32)
    if t < 8.30:
        return S.droste(X, Y, t, (t - 7.55) / 0.75)
    if t < 9.00:
        return S.storm(X, Y, t, (t - 8.30) / 0.70 * 0.6)
    # the final eye opens out of the storm
    tau = (t - 9.00) / 1.00
    st = S.eye_state(t)
    eye_g = S.eye(X, Y, t, st)
    stm = S.storm(X, Y, t, 0.6 + 0.4 * tau)
    yu, yl = S.lid_curves(X, st['openness'])
    inside = (Y > yu) & (Y < yl)
    outside_eye = ~inside
    contour_front = front_mask(R, 3.0 * ease_out(np.clip((tau - 0.05) / 0.8, 0, 1), 2), X, Y, t)
    out = stm * (1 - contour_front) + eye_g * contour_front
    G = np.where(outside_eye, out, eye_g)
    return G.astype(np.float32)
