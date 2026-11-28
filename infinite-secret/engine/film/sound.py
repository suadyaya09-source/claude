"""Original soundtrack for the 10-second loop, synthesised from scratch (numpy).

Every element follows the choreography in timeline.py:

* a sub-bass drone whose frequencies complete whole cycles in 10 s (loopable);
* "bits": tiny filtered clicks whose density follows how busy each movement is;
* a barely audible heartbeat under the eye (the only warm sound in the film);
* soft risers into every transition;
* a downward glide into the black hole, doppler pulses in the tunnel;
* a shimmering chord at the moment of totality;
* a wash of filtered noise for the ocean;
* a Shepard-Risset glissando for the endless staircase;
* a falling grain cascade for the fractal collapse, wind for the storm;
* a resolving chord as the final eye opens.

The last second is cross-faded into the first so the loop has no seam.
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, lfilter

SR = 48000
LOOP = 10.0


def env(t, a, b, c, d):
    """trapezoid: 0 before a, ramps to 1 at b, holds to c, falls to 0 at d."""
    return np.clip(np.minimum((t - a) / max(b - a, 1e-6), (d - t) / max(d - c, 1e-6)), 0, 1)


def bandpass(x, lo, hi, order=2):
    b, a = butter(order, [lo / (SR / 2), hi / (SR / 2)], btype='band')
    return lfilter(b, a, x)


def lowpass(x, f, order=2):
    b, a = butter(order, f / (SR / 2))
    return lfilter(b, a, x)


def render(seconds: float = LOOP, seed: int = 600) -> np.ndarray:
    rng = np.random.default_rng(seed)
    tail = 1.0
    n = int((seconds + tail) * SR)
    t = np.arange(n) / SR
    L = np.zeros(n)
    Rr = np.zeros(n)

    def add(sig, pan=0.0, gain=1.0):
        nonlocal L, Rr
        l = np.cos((pan + 1) * np.pi / 4)
        r = np.sin((pan + 1) * np.pi / 4)
        L += sig * gain * l
        Rr += sig * gain * r

    # 1. drone: D1 + A1 + D2, whole cycles per loop, breathing with the film
    for f, g in ((36.7, 0.30), (55.0, 0.16), (73.4, 0.10)):
        breath = 0.75 + 0.25 * np.sin(2 * np.pi * t / LOOP)
        add(np.sin(2 * np.pi * f * t) * breath, 0, g)

    # 2. bits: click density per movement
    dens_keys = [(0, 6), (0.85, 14), (2.0, 40), (3.0, 26), (4.0, 10), (5.0, 22), (6.1, 30), (7.2, 55), (8.3, 70), (9.0, 8), (11, 6)]
    kt = np.array([k[0] for k in dens_keys])
    kv = np.array([k[1] for k in dens_keys], float)
    pos = 0.0
    while pos < seconds + tail:
        rate = np.interp(pos % LOOP, kt, kv)
        pos += rng.exponential(1.0 / rate)
        i0 = int(pos * SR)
        if i0 >= n - 400:
            break
        ln = rng.integers(60, 260)
        click = rng.standard_normal(ln) * np.exp(-np.arange(ln) / (ln / 5))
        click = bandpass(click, 2500, 9000)
        sig = np.zeros(n)
        sig[i0:i0 + ln] = click
        add(sig, rng.uniform(-0.9, 0.9), 0.09)

    # 3. heartbeat under the eye (0-0.85 s and 9-10 s, plus the loop tail)
    hb = np.zeros(n)
    for beat in (0.12, 0.40, 9.25, 9.55, 10.12, 10.40):
        for k, (off, amp) in enumerate(((0.0, 1.0), (0.17, 0.6))):
            i0 = int((beat + off) * SR)
            ln = int(0.18 * SR)
            if i0 + ln >= n:
                continue
            tt = np.arange(ln) / SR
            hb[i0:i0 + ln] += amp * np.sin(2 * np.pi * (52 - 18 * tt / 0.18) * tt) * np.exp(-tt * 22)
    add(lowpass(hb, 120), 0, 0.55)

    # 4. risers into each transition
    noise = rng.standard_normal(n)
    for tc in (0.85, 2.0, 3.0, 4.0, 5.0, 6.1, 7.2, 8.3, 9.0):
        e = env(t, tc - 0.45, tc - 0.02, tc, tc + 0.12) ** 2
        add(bandpass(noise, 1200, 6000) * e, rng.uniform(-0.4, 0.4), 0.05)

    # 5. black hole: a long downward glide
    seg = env(t, 0.85, 1.1, 1.9, 2.1)
    f = 220 * np.exp(-1.6 * np.clip(t - 0.85, 0, None))
    ph = 2 * np.pi * np.cumsum(f) / SR
    add(np.sin(ph) * seg, 0, 0.10)

    # 6. tunnel: doppler pulses (16ths) with stereo motion
    seg = env(t, 2.0, 2.1, 2.9, 3.05)
    pulse = (np.sin(2 * np.pi * 8.8 * t) > 0.6).astype(float)
    tone = np.sin(2 * np.pi * (330 + 60 * np.sin(2 * np.pi * 0.9 * t)) * t)
    add(lowpass(pulse * tone, 2500) * seg, np.sin(2 * np.pi * 0.5 * t).mean(), 0.07)

    # 7. totality: a shimmering chord (D major add9) blooming at ~4.65 s
    seg = env(t, 4.35, 4.7, 5.0, 5.6)
    for k, fr in enumerate((293.66, 369.99, 440.0, 659.25, 880.0, 1318.5)):
        add(np.sin(2 * np.pi * fr * t + k) * (0.6 + 0.4 * np.sin(2 * np.pi * (3 + k) * t)) * seg, (k % 3 - 1) * 0.5, 0.035)

    # 8. ocean: a wash of noise that breathes with the swell
    seg = env(t, 5.0, 5.3, 5.9, 6.2)
    wave = 0.5 + 0.5 * np.sin(2 * np.pi * 1.1 * t)
    add(lowpass(noise, 900) * seg * wave, -0.3, 0.16)
    add(lowpass(np.roll(noise, 999), 900) * seg * (1 - wave), 0.3, 0.16)

    # 9. impossible staircase: Shepard-Risset glissando (endless ascent)
    seg = env(t, 6.1, 6.35, 7.0, 7.3)
    rate = 0.9
    base = 55.0
    for k in range(7):
        pos_oct = (k + rate * (t - 6.1)) % 7
        fr = base * 2 ** pos_oct
        amp = np.exp(-((pos_oct - 3.5) ** 2) / 2.5)
        ph = 2 * np.pi * np.cumsum(fr) / SR
        add(np.sin(ph) * amp * seg, 0, 0.035)

    # 10. fractal collapse: a falling cascade of grains
    seg = env(t, 7.2, 7.4, 8.1, 8.35)
    for _ in range(90):
        tc = rng.uniform(7.2, 8.3)
        i0 = int(tc * SR)
        ln = int(0.06 * SR)
        tt = np.arange(ln) / SR
        fr = 1800 * np.exp(-2.2 * (tc - 7.2))
        g = np.sin(2 * np.pi * fr * tt) * np.sin(np.pi * tt / 0.06) ** 2
        sig = np.zeros(n)
        sig[i0:i0 + ln] = g
        add(sig * seg, rng.uniform(-0.8, 0.8), 0.05)

    # 11. storm: resonant wind
    seg = env(t, 8.3, 8.45, 8.9, 9.2)
    add(bandpass(noise, 300, 1600) * seg * (0.6 + 0.4 * np.sin(2 * np.pi * 2.7 * t)), 0, 0.12)

    # 12. the final eye: a resolving chord that becomes the start of the loop
    seg = env(t, 9.0, 9.6, 10.6, 11.0)
    for k, fr in enumerate((146.83, 220.0, 293.66, 369.99)):
        add(np.sin(2 * np.pi * fr * t) * seg, (k - 1.5) * 0.3, 0.045)

    # seamless loop: cross-fade the tail onto the head
    m = int(seconds * SR)
    tl = int(tail * SR)
    fade = np.sin(np.linspace(0, np.pi / 2, tl)) ** 2
    out = np.stack([L, Rr], axis=1)
    head = out[:m].copy()
    head[:tl] = head[:tl] * fade[:, None] + out[m:m + tl] * (1 - fade[:, None])
    peak = np.abs(head).max()
    head = head / peak * 0.89
    return head


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=str(Path(__file__).resolve().parents[2] / 'out/soundtrack.wav'))
    a = ap.parse_args()
    audio = render()
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    wavfile.write(a.out, SR, (audio * 32767).astype(np.int16))
    print(f'wrote {a.out}: {len(audio) / SR:.2f}s stereo {SR} Hz')


if __name__ == '__main__':
    main()
