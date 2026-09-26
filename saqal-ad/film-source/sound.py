"""Sound design for the Saqal film. Cue times mirror STROKES in film.src.html."""
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile

SR = 48000
DUR = 30.0
N = int(SR * DUR)
L = np.zeros(N)
R = np.zeros(N)
rng = np.random.default_rng(11)


def band(sig, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], btype='band', fs=SR, output='sos'), sig)


def low(sig, f, order=2):
    return sosfilt(butter(order, f, btype='low', fs=SR, output='sos'), sig)


def high(sig, f, order=2):
    return sosfilt(butter(order, f, btype='high', fs=SR, output='sos'), sig)


def norm(sig):
    return sig / (np.max(np.abs(sig)) + 1e-9)


def add(sig, t0, gain=1.0, pan=0.0):
    i = int(t0 * SR)
    n = min(len(sig), N - i)
    if n <= 0:
        return
    s = sig[:n] * gain
    p = np.full(n, pan) if np.isscalar(pan) else np.asarray(pan)[:n]
    L[i:i + n] += s * np.cos((p + 1) * np.pi / 4)
    R[i:i + n] += s * np.sin((p + 1) * np.pi / 4)


def tt(dur):
    return np.arange(int(dur * SR)) / SR


def scrape(dur, bright=1.0):
    t = tt(dur)
    n = len(t)
    noise = rng.standard_normal(n)
    body = band(noise, 1300, 6500)
    hiss = band(noise, 5500, 13000) * 0.45 * bright
    grain = low(rng.standard_normal(n), 40)
    grain = 1 + 0.7 * grain / (np.max(np.abs(grain)) + 1e-9)
    f0 = 2800 + 600 * np.sin(np.pi * t / dur) + 80 * rng.standard_normal()
    ring = np.sin(2 * np.pi * np.cumsum(f0) / SR) * 0.22 + np.sin(2 * np.pi * np.cumsum(f0 * 1.53) / SR) * 0.1
    env = np.minimum(1, t / 0.02) * np.clip((dur - t) / 0.12, 0, 1)
    swell = 0.55 + 0.45 * np.sin(np.pi * t / dur)
    return norm((norm(body) + norm(hiss) * 0.4) * grain * env * swell + ring * env * swell * 0.5)


def boom(dur=1.4, f0=95, f1=36, decay=3.2):
    t = tt(dur)
    f = f1 + (f0 - f1) * np.exp(-t * 9)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * decay)
    click = high(rng.standard_normal(len(t)), 2000) * np.exp(-t * 70) * 0.25
    return norm(s + click)


def kick(dur=0.5):
    return boom(dur, 130, 48, 9)


def whoosh(dur=0.4, lo=300, hi=3500):
    t = tt(dur)
    s = band(rng.standard_normal(len(t)), lo, hi) * np.sin(np.pi * t / dur) ** 2
    return norm(s)


def riser(dur):
    t = tt(dur)
    n = len(t)
    noise = rng.standard_normal(n)
    bands = [(300, 700), (700, 1500), (1500, 3200), (3200, 6500), (6500, 13000)]
    parts = [norm(band(noise, lo, hi)) for lo, hi in bands]
    pos = (t / dur) * (len(bands) - 1)
    out = np.zeros(n)
    for k, p in enumerate(parts):
        out += p * np.clip(1 - np.abs(pos - k), 0, 1)
    tone = np.sin(2 * np.pi * np.cumsum(180 + 620 * (t / dur) ** 2) / SR) * 0.25
    return norm((out + tone) * (t / dur) ** 2.2)


def shimmer(dur, density=40, lo=4000, hi=9000, grow=False):
    t = tt(dur)
    out = np.zeros(len(t))
    count = int(density * dur)
    for _ in range(count):
        u = rng.random() ** (0.5 if grow else 1.0)
        start = int(u * (len(t) - 1))
        f = rng.uniform(lo, hi)
        ln = int(0.18 * SR)
        seg = np.sin(2 * np.pi * f * np.arange(ln) / SR) * np.exp(-np.arange(ln) / SR * 22)
        end = min(len(t), start + ln)
        out[start:end] += seg[:end - start] * rng.uniform(0.3, 1)
    return norm(out)


def bell(f=220, dur=4.5):
    t = tt(dur)
    ratios = [1, 2.0, 2.76, 5.40, 8.93, 13.34]
    amps = [1, 0.5, 0.6, 0.35, 0.22, 0.12]
    decs = [3.8, 2.8, 2.2, 1.3, 0.8, 0.5]
    s = np.zeros(len(t))
    for r_, a, d in zip(ratios, amps, decs):
        s += a * np.sin(2 * np.pi * f * r_ * t) * np.exp(-t / d)
        s += a * 0.5 * np.sin(2 * np.pi * f * r_ * 1.0035 * t) * np.exp(-t / d)
    s *= np.minimum(1, t / 0.004)
    return norm(s)


def envelope(points):
    xs, ys = zip(*points)
    return np.interp(np.arange(N) / SR, xs, ys)


# ---------- beds ----------
T = np.arange(N) / SR
drone = (np.sin(2 * np.pi * 55 * T) + 0.6 * np.sin(2 * np.pi * 82.4 * T)
         + 0.35 * np.sin(2 * np.pi * 110 * T + 0.6 * np.sin(2 * np.pi * 0.21 * T))
         + 0.8 * norm(low(rng.standard_normal(N), 140)))
drone = norm(drone) * envelope([(0, 0), (2.4, 0), (4.4, 0.2), (8.4, 0.26), (12, 0.32), (15.3, 0.46), (15.45, 0.1),
                                (19.0, 0.12), (19.3, 0.3), (22.35, 0.32), (22.6, 0.0), (30, 0)])
add(drone, 0, 1.0, 0)

pad = sum(np.sin(2 * np.pi * f * T + ph) for f, ph in [(110, 0), (164.8, 1.3), (220, 2.1), (329.6, 0.7)])
pad = norm(low(pad, 900)) * envelope([(0, 0), (26.3, 0), (27.2, 0.2), (29.2, 0.18), (30, 0)])
add(pad, 0, 1.0, 0)

# ---------- cues ----------
# cold open: glint travels right -> left
add(scrape(1.4, 1.2), 0.35, 0.5, np.linspace(0.6, -0.6, int(1.4 * SR)))
add(shimmer(1.3, 30), 0.4, 0.12, np.linspace(0.6, -0.6, int(1.3 * SR)))

for t0, g in [(2.55, 0.16), (3.25, 0.14), (6.0, 0.14), (15.9, 0.12), (19.6, 0.12), (20.8, 0.1), (27.3, 0.12)]:
    add(whoosh(0.45), t0, g, 0)
add(whoosh(1.0, 150, 1800), 5.6, 0.2, 0)

main = [(8.6, -1), (9.8, 1), (11.0, -1)]
for t0, d in main:
    add(scrape(0.55), t0, 0.85, np.linspace(0.55 * -d, 0.55 * d, int(0.55 * SR)))
    add(boom(1.3, 92, 36, 3.4), t0, 0.75, 0)

fast = [12.0, 12.5, 12.9, 13.25, 13.55, 13.8, 14.05, 14.25, 14.45, 14.6, 14.75, 14.9, 15.05, 15.2]
for i, t0 in enumerate(fast):
    nxt = fast[i + 1] if i + 1 < len(fast) else t0 + 0.2
    d = min(0.4, (nxt - t0) * 0.85)
    direction = -1 if i % 2 else 1
    add(scrape(d), t0, 0.5 + 0.2 * i / len(fast), np.linspace(0.5 * -direction, 0.5 * direction, int(d * SR)))
    add(kick(), t0, 0.4 + 0.2 * i / len(fast), 0)

r = riser(3.5)
add(r, 11.85, 0.32, 0)
add(boom(1.8, 80, 30, 2.4), 15.3, 0.85, 0)

add(scrape(1.1, 0.8), 17.5, 0.7, np.linspace(-0.5, 0.5, int(1.1 * SR)))

add(shimmer(1.3, 50), 19.2, 0.22, np.linspace(0.5, -0.5, int(1.3 * SR)))
add(whoosh(0.9, 800, 8000), 19.15, 0.16, 0)
add(boom(1.4, 70, 32, 3.0), 19.2, 0.45, 0)
add(shimmer(0.9, 30), 21.2, 0.09, 0)

# convergence into the logo, then the ring
add(shimmer(1.75, 70, 3000, 9000, grow=True), 24.55, 0.2, 0)
add(riser(1.7), 24.6, 0.18, 0)
add(bell(220, 4.2), 26.3, 0.55, -0.1)
add(bell(440, 3.5), 26.3, 0.22, 0.15)
add(boom(2.0, 85, 30, 2.2), 26.3, 0.8, 0)

# ---------- space + master ----------
ir_t = tt(1.8)
irL = low(rng.standard_normal(len(ir_t)), 6000) * np.exp(-ir_t / 0.42)
irR = low(rng.standard_normal(len(ir_t)), 6000) * np.exp(-ir_t / 0.42)
irL, irR = irL / np.sum(np.abs(irL)) * 40, irR / np.sum(np.abs(irR)) * 40
wetL = fftconvolve(L, irL)[:N]
wetR = fftconvolve(R, irR)[:N]
mixL = high(L + 0.2 * wetL, 28)
mixR = high(R + 0.2 * wetR, 28)
peak = max(np.max(np.abs(mixL)), np.max(np.abs(mixR)))
mixL, mixR = mixL / peak, mixR / peak
drive = 1.6
mixL, mixR = np.tanh(mixL * drive) / np.tanh(drive), np.tanh(mixR * drive) / np.tanh(drive)
fade = np.clip((DUR - T) / 0.25, 0, 1)
stereo = np.stack([mixL * fade, mixR * fade], axis=1) * 0.92
wavfile.write('sound.wav', SR, (stereo * 32767).astype(np.int16))
print('wrote sound.wav', stereo.shape)
