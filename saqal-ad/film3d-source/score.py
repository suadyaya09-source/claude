"""Score and sound design for the 40s Saqal film. Times mirror main.js (film seconds)."""
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile

SR = 48000
DUR = 40.0
N = int(SR * DUR)
L = np.zeros(N)
R = np.zeros(N)
rng = np.random.default_rng(7)
T = np.arange(N) / SR


def band(s, lo, hi, o=2):
    return sosfilt(butter(o, [lo, hi], btype='band', fs=SR, output='sos'), s)


def low(s, f, o=2):
    return sosfilt(butter(o, f, btype='low', fs=SR, output='sos'), s)


def high(s, f, o=2):
    return sosfilt(butter(o, f, btype='high', fs=SR, output='sos'), s)


def norm(s):
    return s / (np.max(np.abs(s)) + 1e-9)


def tt(d):
    return np.arange(int(d * SR)) / SR


def add(sig, t0, gain=1.0, pan=0.0):
    i = int(t0 * SR)
    if i < 0:
        sig = sig[-i:]
        i = 0
    n = min(len(sig), N - i)
    if n <= 0:
        return
    s = sig[:n] * gain
    p = np.full(n, pan) if np.isscalar(pan) else np.asarray(pan)[:n]
    L[i:i + n] += s * np.cos((p + 1) * np.pi / 4)
    R[i:i + n] += s * np.sin((p + 1) * np.pi / 4)


def env_keys(keys, n):
    xs, ys = zip(*keys)
    return np.interp(np.arange(n) / SR, xs, ys)


def ease(p):
    return p * p * (3 - 2 * p)


# ---------------- instruments ----------------
def scrape(dur, pitch=1.0, bright=1.0):
    t = tt(dur)
    n = len(t)
    noise = rng.standard_normal(n)
    body = norm(band(noise, 1300 * pitch, min(20000, 6500 * pitch)))
    hiss = norm(band(noise, min(15000, 5500 * pitch), min(20000, 13000 * pitch))) * 0.35 * bright
    grain = low(rng.standard_normal(n), 40 * pitch)
    grain = 1 + 0.75 * grain / (np.max(np.abs(grain)) + 1e-9)
    f0 = (2700 + 700 * np.sin(np.pi * t / dur)) * pitch
    ring = np.sin(2 * np.pi * np.cumsum(f0) / SR) * 0.2 + np.sin(2 * np.pi * np.cumsum(f0 * 1.53) / SR) * 0.1
    e = np.minimum(1, t / (0.02 / pitch)) * np.clip((dur - t) / 0.15, 0, 1)
    sw = 0.55 + 0.45 * np.sin(np.pi * t / dur)
    return norm((body + hiss) * grain * e * sw + ring * e * sw * 0.5)


def boom(dur=1.6, f0=100, f1=34, decay=3.0, click=0.25):
    t = tt(dur)
    f = f1 + (f0 - f1) * np.exp(-t * 9)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * decay)
    c = high(rng.standard_normal(len(t)), 1800) * np.exp(-t * 80) * click
    return norm(s + c)


def taiko(dur=1.8):
    t = tt(dur)
    f = 48 + 70 * np.exp(-t * 14)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.6)
    skin = low(rng.standard_normal(len(t)), 500) * np.exp(-t * 11) * 1.2
    slap = band(rng.standard_normal(len(t)), 900, 3200) * np.exp(-t * 55) * 0.8
    return norm(body * 1.2 + norm(skin) * 0.6 + norm(slap) * 0.35)


def tabl(dur=0.7):
    t = tt(dur)
    f = 55 + 55 * np.exp(-t * 22)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 6.5)
    skin = low(rng.standard_normal(len(t)), 700) * np.exp(-t * 25)
    return norm(body + norm(skin) * 0.45)


def tar(dur=0.35):
    t = tt(dur)
    n = band(rng.standard_normal(len(t)), 250, 1600) * np.exp(-t * 26)
    tone = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 18) * 0.6
    jingle = band(rng.standard_normal(len(t)), 5000, 11000) * np.exp(-t * 16) * 0.25
    return norm(norm(n) + tone + norm(jingle) * 0.3)


def heartbeat():
    t = tt(0.6)
    lub = np.sin(2 * np.pi * 52 * t) * np.exp(-t * 16) * (t < 0.25)
    t2 = np.clip(t - 0.24, 0, None)
    dub = np.sin(2 * np.pi * 60 * t2) * np.exp(-t2 * 20) * (t >= 0.24) * 0.7
    return norm(low(lub + dub, 160))


def whoosh(dur=0.5, lo=250, hi=3500):
    t = tt(dur)
    return norm(band(rng.standard_normal(len(t)), lo, hi) * np.sin(np.pi * t / dur) ** 2)


def reverse_swell(dur=0.6):
    t = tt(dur)
    s = band(rng.standard_normal(len(t)), 400, 8000) * (t / dur) ** 3
    return norm(s)


def riser(dur):
    t = tt(dur)
    n = len(t)
    noise = rng.standard_normal(n)
    bands = [(300, 700), (700, 1500), (1500, 3200), (3200, 6500), (6500, 13000)]
    parts = [norm(band(noise, a, b)) for a, b in bands]
    pos = (t / dur) * (len(bands) - 1)
    out = sum(p * np.clip(1 - np.abs(pos - k), 0, 1) for k, p in enumerate(parts))
    tone = np.sin(2 * np.pi * np.cumsum(160 + 700 * (t / dur) ** 2) / SR) * 0.25
    return norm((out + tone) * (t / dur) ** 2.2)


def shimmer(dur, density=40, lo=3500, hi=9000):
    t = tt(dur)
    out = np.zeros(len(t))
    ln = int(0.2 * SR)
    k = np.arange(ln) / SR
    for _ in range(int(density * dur)):
        st = int(rng.random() * max(1, len(t) - 1))
        seg = np.sin(2 * np.pi * rng.uniform(lo, hi) * k) * np.exp(-k * 20) * rng.uniform(0.3, 1)
        e = min(len(t), st + ln)
        out[st:e] += seg[:e - st]
    return norm(out)


def bell(f, dur=5.0):
    t = tt(dur)
    s = np.zeros(len(t))
    for r_, a, d in zip([1, 2.0, 2.76, 5.40, 8.93, 13.34], [1, 0.5, 0.6, 0.35, 0.2, 0.1], [4.5, 3.2, 2.4, 1.4, 0.8, 0.5]):
        s += a * (np.sin(2 * np.pi * f * r_ * t) + 0.5 * np.sin(2 * np.pi * f * r_ * 1.0035 * t)) * np.exp(-t / d)
    return norm(s * np.minimum(1, t / 0.004))


def clack():
    t = tt(0.5)
    s = sum(a * np.sin(2 * np.pi * f * t) * np.exp(-t * d) for f, a, d in [(2830, 1, 14), (4170, 0.7, 20), (6120, 0.4, 28), (1210, 0.5, 18)])
    c = band(rng.standard_normal(len(t)), 1000, 8000) * np.exp(-t * 90)
    return norm(s + c * 0.8)


def saw_voice(f, t, detune=0.0, hmax=24):
    ph = 2 * np.pi * f * (1 + detune) * (t + 0.0025 * np.sin(2 * np.pi * 5.1 * t) / (2 * np.pi * 5.1))
    out = np.zeros(len(t))
    for k in range(1, hmax + 1):
        if f * k > 11000:
            break
        out += np.sin(k * ph) / k * np.exp(-k / 9)
    return out


def chord(freqs, dur, attack=1.0, release=1.4, choir=False):
    t = tt(dur)
    left = np.zeros(len(t))
    right = np.zeros(len(t))
    for f in freqs:
        a = saw_voice(f, t, -0.004)
        b = saw_voice(f, t, 0.004)
        c = saw_voice(f, t, 0.0)
        left += a + 0.6 * c
        right += b + 0.6 * c
    if choir:
        def formant(x):
            return norm(band(x, 600, 850, 2)) + 0.7 * norm(band(x, 1050, 1350, 2)) + 0.35 * norm(band(x, 2400, 2800, 2))
        left, right = formant(left), formant(right)
    else:
        left, right = low(left, 2600), low(right, 2600)
    e = np.minimum(1, t / attack) * np.clip((dur - t) / release, 0, 1)
    m = max(np.max(np.abs(left)), np.max(np.abs(right))) + 1e-9
    return left / m * e, right / m * e


def add_st(lr, t0, gain):
    l, r = lr
    i = int(t0 * SR)
    n = min(len(l), N - i)
    L[i:i + n] += l[:n] * gain
    R[i:i + n] += r[:n] * gain


# note helper
A4 = 440.0
def hz(name):
    names = {'C': -9, 'C#': -8, 'Db': -8, 'D': -7, 'D#': -6, 'Eb': -6, 'E': -5, 'F': -4, 'F#': -3, 'Gb': -3, 'G': -2, 'G#': -1, 'Ab': -1, 'A': 0, 'A#': 1, 'Bb': 1, 'B': 2}
    n, o = name[:-1], int(name[-1])
    return A4 * 2 ** ((names[n] + (o - 4) * 12) / 12)


def chord_notes(*names):
    return [hz(n) for n in names]


# ---------------- beds ----------------
room = norm(low(rng.standard_normal(N), 380)) * (0.55 + 0.45 * np.sin(2 * np.pi * 0.07 * T))
add(room * env_keys([(0, 0.0), (0.6, 0.12), (19.6, 0.1), (24, 0.12), (33, 0.08), (35.6, 0.02), (40, 0.0)], N), 0, 1.0)

# fire crackle
crk = np.zeros(N)
for _ in range(int(9 * 34)):
    i = int(rng.uniform(0, 34) * SR)
    ln = int(0.012 * SR)
    crk[i:i + ln] += rng.standard_normal(ln) * np.exp(-np.arange(ln) / SR * 400) * rng.uniform(0.2, 1)
crk = norm(band(crk, 900, 6000))
add(crk * env_keys([(0, 0.05), (13.8, 0.07), (19.5, 0.1), (19.6, 0.03), (24, 0.04), (33, 0.03), (34, 0.0), (40, 0)], N), 0, 1.0, 0.2)

drone = norm(np.sin(2 * np.pi * 36.7 * T) + 0.7 * np.sin(2 * np.pi * 73.4 * T) + 0.3 * np.sin(2 * np.pi * 110.0 * T + 0.5 * np.sin(2 * np.pi * 0.17 * T)))
add(drone * env_keys([(0, 0), (1.5, 0.16), (8.8, 0.22), (13.8, 0.26), (19.5, 0.34), (19.62, 0.06), (24, 0.08), (26.4, 0.2), (30.3, 0.18), (30.6, 0.05), (33, 0.08), (35.5, 0.3), (36.5, 0.18), (39, 0.1), (40, 0)], N), 0, 1.0)

# ---------------- act A: iron ----------------
add(boom(2.2, 70, 30, 2.0, 0.1), 0.8, 0.55)
add_st(chord(chord_notes('D3', 'A3', 'D4'), 8.6, 3.0, 1.5), 0.4, 0.13)
for hb in np.arange(3.2, 9.0, 1.0):
    add(heartbeat(), hb, 0.35)
for t0, g in [(3.35, 0.1), (6.25, 0.1)]:
    add(whoosh(0.5), t0, g)
add(whoosh(0.6, 400, 5000), 8.3, 0.14)
add(clack(), 8.85, 0.42, -0.1)

# ---------------- act B: the stone ----------------
for (ts, te, d, ch) in [(9.1, 10.45, -1, ('D3', 'F3', 'A3', 'D4')), (10.7, 12.05, 1, ('Bb2', 'F3', 'Bb3', 'D4')), (12.3, 13.6, -1, ('F3', 'A3', 'C4', 'F4'))]:
    pitch = 0.55 if ts < 12.2 else 0.8
    add(reverse_swell(0.5), ts - 0.5, 0.25)
    add(taiko(), ts, 0.95)
    add(boom(2.0, 85, 30, 2.4, 0.05), ts, 0.6)
    add(scrape(te - ts, pitch, 0.7), ts, 0.62, np.linspace(0.5 * -d, 0.5 * d, int((te - ts) * SR)))
    add_st(chord(chord_notes(*ch), (te - ts) + 1.0, 0.25, 0.8), ts, 0.16)

CUTS = [13.8, 14.5, 15.1, 15.65, 16.15, 16.6, 17.0, 17.35, 17.7, 18.0, 18.3, 18.6, 18.85, 19.1, 19.35, 19.6]
prog = [('D3', 'F3', 'A3', 'D4'), ('Bb2', 'F3', 'Bb3', 'D4'), ('F3', 'A3', 'C4', 'F4'), ('C3', 'G3', 'C4', 'E4')]
d = 1
for i in range(15):
    a, b = CUTS[i] + 0.04, CUTS[i + 1] - 0.04
    d = -d
    lvl = 0.55 + 0.35 * i / 14
    add(scrape(b - a, 1.0), a, 0.42 * lvl, np.linspace(0.45 * -d, 0.45 * d, int((b - a) * SR)))
    add(tabl(), CUTS[i], 0.9 * lvl)
    mid = (CUTS[i] + CUTS[i + 1]) / 2
    add(tar(), mid, 0.45 * lvl, -0.25)
    if i > 5:
        add(tar(), mid + (CUTS[i + 1] - CUTS[i]) * 0.25, 0.3 * lvl, 0.25)
    if i % 3 == 0:
        add(taiko(), CUTS[i], 0.5 * lvl)
# ostinato strings under the montage (8th notes on D, chord colour cycling)
ost_t = 13.8
k = 0
while ost_t < 19.55:
    span = 0.34 - 0.16 * (ost_t - 13.8) / 5.8
    notes = prog[int((ost_t - 13.8) / 1.45) % 4]
    add_st(chord([hz(notes[0]) * 2, hz(notes[2]) * 2], span * 0.9, 0.02, 0.08), ost_t, 0.075 + 0.06 * (ost_t - 13.8) / 5.8)
    ost_t += span
    k += 1
add_st(chord(chord_notes('D2', 'A2', 'D3', 'F3'), 5.9, 2.5, 0.05), 13.7, 0.2)
add(riser(2.4), 17.2, 0.3)

# the cut to silence
for hb in [20.2, 21.35, 22.5, 23.65]:
    add(heartbeat(), hb, 0.5)
add(taiko(), 22.1, 0.5)
add(scrape(1.4, 0.85, 0.8), 22.1, 0.68, np.linspace(-0.5, 0.5, int(1.4 * SR)))
add_st(chord(chord_notes('D3', 'A3'), 4.4, 2.0, 0.6), 19.6, 0.05)

# ---------------- act C: the shine ----------------
add(whoosh(1.6, 150, 2400), 24.0, 0.22)
add_st(chord(chord_notes('Bb2', 'F3', 'Bb3', 'D4'), 4.2, 1.6, 0.8, choir=True), 24.1, 0.3)
add_st(chord(chord_notes('Bb2', 'F3', 'D4'), 4.2, 1.8, 0.8), 24.1, 0.14)
add(shimmer(1.6, 55), 26.0, 0.2, np.linspace(-0.6, 0.6, int(1.6 * SR)))
add(bell(hz('F5'), 3.0), 26.5, 0.12, 0.2)
add_st(chord(chord_notes('F2', 'C3', 'F3', 'A3'), 3.4, 0.8, 1.2, choir=True), 27.6, 0.26)
add_st(chord(chord_notes('F3', 'A3', 'C4'), 3.0, 0.8, 1.0), 27.6, 0.12)
t = tt(2.8)
sing = (np.sin(2 * np.pi * 1318.5 * t + 0.4 * np.sin(2 * np.pi * 5 * t)) + 0.3 * np.sin(2 * np.pi * 2637 * t)) * np.sin(np.pi * t / 2.8) ** 2
add(sing, 30.4, 0.06, 0.15)
for hb in [31.0, 32.1]:
    add(heartbeat(), hb, 0.4)

# ---------------- act D: the mark ----------------
bt = 33.05
beat = 0.43
j = 0
while bt < 35.5:
    if j % 2 == 0:
        add(tabl(), bt, 0.85)
    else:
        add(tar(), bt, 0.5, 0.2 if j % 4 == 1 else -0.2)
    if j % 4 == 0:
        add(taiko(), bt, 0.55)
    bt += beat
    beat = max(0.17, beat * 0.9)
    j += 1
add(riser(2.5), 33.05, 0.34)
add_st(chord(chord_notes('D3', 'A3', 'D4', 'F4'), 2.6, 1.8, 0.05), 33.0, 0.2)
th = 2 * np.pi * 1.08 * np.array([ease(min(1, max(0, (x - 33.2) / 2.1))) for x in np.arange(0, 2.2, 1 / SR)[:int(2.2 * SR)] + 33.2]) - np.pi / 2
headx = np.cos(th) / (1 + np.sin(th) ** 2)
add(shimmer(2.2, 70, 3000, 10000), 33.2, 0.2, headx * 0.8)

# the mark lands
add(reverse_swell(0.35), 35.25, 0.35)
add(taiko(2.4), 35.6, 1.0)
add(boom(3.4, 95, 26, 1.6, 0.2), 35.6, 1.0)
cym = high(rng.standard_normal(int(2.5 * SR)), 3500) * np.exp(-tt(2.5) * 2.2)
add(norm(cym), 35.6, 0.2)
add(bell(hz('D3'), 5.5), 35.6, 0.55, -0.1)
add(bell(hz('D4'), 4.5), 35.6, 0.28, 0.15)
add_st(chord(chord_notes('D3', 'F#3', 'A3', 'D4'), 4.4, 0.25, 2.2, choir=True), 35.6, 0.34)
add_st(chord(chord_notes('D2', 'A2', 'D3', 'F#3', 'A3'), 4.4, 0.3, 2.2), 35.6, 0.24)
for t0 in [36.5, 37.1, 37.9]:
    add(shimmer(0.6, 30), t0, 0.08)

# ---------------- space + master ----------------
ir_t = tt(2.6)
irL = low(rng.standard_normal(len(ir_t)), 5500) * np.exp(-ir_t / 0.7)
irR = low(rng.standard_normal(len(ir_t)), 5500) * np.exp(-ir_t / 0.7)
irL, irR = irL / np.sum(np.abs(irL)) * 55, irR / np.sum(np.abs(irR)) * 55
mixL = high(L + 0.22 * fftconvolve(L, irL)[:N], 25)
mixR = high(R + 0.22 * fftconvolve(R, irR)[:N], 25)
peak = max(np.max(np.abs(mixL)), np.max(np.abs(mixR)))
mixL, mixR = mixL / peak, mixR / peak
drive = 1.8
mixL, mixR = np.tanh(mixL * drive) / np.tanh(drive), np.tanh(mixR * drive) / np.tanh(drive)
fade = np.clip((DUR - T) / 0.9, 0, 1) * np.clip(T / 0.05, 0, 1)
stereo = np.stack([mixL * fade, mixR * fade], axis=1) * 0.93
wavfile.write('score.wav', SR, (stereo * 32767).astype(np.int16))
print('score.wav', stereo.shape)
