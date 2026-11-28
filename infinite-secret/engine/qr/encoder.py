"""A from-scratch, standard-compliant QR Code Model 2 encoder (ISO/IEC 18004).

Written for this project so that every stage that the artistic optimiser needs
to reason about is explicit and inspectable:

* segment bit-streams (numeric / alphanumeric / byte),
* Reed-Solomon error correction over GF(256) (primitive polynomial 0x11D),
* block splitting and interleaving,
* function patterns, format and version information,
* the zig-zag codeword placement order,
* the eight data masks and the standard penalty score.

The matrix convention throughout the engine is ``m[row, col]`` with ``True`` /
``1`` meaning a *dark* module. Quiet zone is not part of the matrix.
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Iterable, Sequence

import numpy as np

from .tables import ALIGNMENT_POS, EC_BLOCKS, REMAINDER_BITS

LEVEL_BITS = {'L': 0b01, 'M': 0b00, 'Q': 0b11, 'H': 0b10}
ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'

# ----------------------------------------------------------------- GF(256)
GF_EXP = np.zeros(512, dtype=np.int32)
GF_LOG = np.zeros(256, dtype=np.int32)
_x = 1
for _i in range(255):
    GF_EXP[_i] = _x
    GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    GF_EXP[_i] = GF_EXP[_i - 255]


def gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return int(GF_EXP[GF_LOG[a] + GF_LOG[b]])


@lru_cache(maxsize=None)
def rs_generator(degree: int) -> tuple[int, ...]:
    """Coefficients (highest power first, monic term dropped) of prod (x - a^i)."""
    poly = [1]
    for i in range(degree):
        nxt = [0] * (len(poly) + 1)
        for j, c in enumerate(poly):
            nxt[j] ^= c
            nxt[j + 1] ^= gf_mul(c, int(GF_EXP[i]))
        poly = nxt
    return tuple(poly[1:])


def rs_remainder(data: Sequence[int], degree: int) -> list[int]:
    gen = rs_generator(degree)
    rem = [0] * degree
    for b in data:
        factor = b ^ rem[0]
        rem = rem[1:] + [0]
        if factor:
            lf = int(GF_LOG[factor])
            for i, g in enumerate(gen):
                if g:
                    rem[i] ^= int(GF_EXP[lf + GF_LOG[g]])
    return rem


# ----------------------------------------------------------------- segments
@dataclass(frozen=True)
class Segment:
    mode: str           # 'numeric' | 'alnum' | 'byte'
    data: bytes | str

    def char_count(self) -> int:
        return len(self.data)


def count_bits(mode: str, version: int) -> int:
    tier = 0 if version <= 9 else 1 if version <= 26 else 2
    return {'numeric': (10, 12, 14), 'alnum': (9, 11, 13), 'byte': (8, 16, 16)}[mode][tier]


MODE_INDICATOR = {'numeric': 0b0001, 'alnum': 0b0010, 'byte': 0b0100}


class BitWriter:
    def __init__(self) -> None:
        self.bits: list[int] = []

    def put(self, value: int, length: int) -> None:
        for i in range(length - 1, -1, -1):
            self.bits.append((value >> i) & 1)

    def __len__(self) -> int:
        return len(self.bits)


def segment_bits(seg: Segment, version: int, w: BitWriter) -> None:
    w.put(MODE_INDICATOR[seg.mode], 4)
    w.put(seg.char_count(), count_bits(seg.mode, version))
    if seg.mode == 'numeric':
        s = str(seg.data)
        for i in range(0, len(s), 3):
            chunk = s[i:i + 3]
            w.put(int(chunk), {3: 10, 2: 7, 1: 4}[len(chunk)])
    elif seg.mode == 'alnum':
        s = str(seg.data)
        for i in range(0, len(s) - 1, 2):
            w.put(ALNUM.index(s[i]) * 45 + ALNUM.index(s[i + 1]), 11)
        if len(s) % 2:
            w.put(ALNUM.index(s[-1]), 6)
    else:
        for b in bytes(seg.data):
            w.put(b, 8)


def segments_bit_length(segs: Iterable[Segment], version: int) -> int:
    w = BitWriter()
    for s in segs:
        segment_bits(s, version, w)
    return len(w)


# ----------------------------------------------------------------- layout
@dataclass
class Layout:
    version: int
    level: str
    size: int
    blocks: list[tuple[int, int]]      # per block: (data_codewords, ec_codewords)
    data_codewords: int
    total_codewords: int
    is_function: np.ndarray            # bool [size,size]
    function_dark: np.ndarray          # bool [size,size] (format area left light)
    placement: np.ndarray              # int [n_positions, 2] (row, col) zig-zag order
    codeword_bit_of_stream: np.ndarray  # int [total*8] -> (block, index, bit) packed
    kind: np.ndarray                   # uint8 [size,size] module role, see KIND_*

    @property
    def capacity_bits(self) -> int:
        return self.data_codewords * 8


KIND_DATA, KIND_FINDER, KIND_SEPARATOR, KIND_TIMING, KIND_ALIGN, KIND_FORMAT, KIND_VERSION, KIND_DARK = range(8)


def _place_finder(dark, func, kind, r0, c0, size):
    for dr in range(-1, 8):
        for dc in range(-1, 8):
            r, c = r0 + dr, c0 + dc
            if 0 <= r < size and 0 <= c < size:
                func[r, c] = True
                inside = 0 <= dr <= 6 and 0 <= dc <= 6
                if inside:
                    ring = max(abs(dr - 3), abs(dc - 3))
                    dark[r, c] = ring != 2
                    kind[r, c] = KIND_FINDER
                else:
                    dark[r, c] = False
                    kind[r, c] = KIND_SEPARATOR


@lru_cache(maxsize=None)
def layout(version: int, level: str) -> Layout:
    if not 1 <= version <= 40:
        raise ValueError('version must be 1..40')
    size = 17 + 4 * version
    dark = np.zeros((size, size), bool)
    func = np.zeros((size, size), bool)
    kind = np.zeros((size, size), np.uint8)

    for r0, c0 in ((0, 0), (0, size - 7), (size - 7, 0)):
        _place_finder(dark, func, kind, r0, c0, size)
    for i in range(8, size - 8):  # timing
        for (r, c) in ((6, i), (i, 6)):
            func[r, c] = True
            dark[r, c] = i % 2 == 0
            kind[r, c] = KIND_TIMING
    pos = ALIGNMENT_POS[version]
    for r in pos:
        for c in pos:
            if (r, c) in ((6, 6), (6, pos[-1]), (pos[-1], 6)):
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    func[r + dr, c + dc] = True
                    dark[r + dr, c + dc] = max(abs(dr), abs(dc)) != 1
                    kind[r + dr, c + dc] = KIND_ALIGN
    # format information areas (values are written per mask), then the dark module
    for (r, c) in format_positions(size):
        func[r, c] = True
        dark[r, c] = False
        kind[r, c] = KIND_FORMAT
    func[size - 8, 8] = True
    dark[size - 8, 8] = True
    kind[size - 8, 8] = KIND_DARK
    if version >= 7:
        for i in range(18):
            a, b = size - 11 + i % 3, i // 3
            func[b, a] = func[a, b] = True
            kind[b, a] = kind[a, b] = KIND_VERSION

    # zig-zag placement order
    order = []
    right = size - 1
    while right >= 1:
        if right == 6:
            right = 5
        upward = ((right + 1) & 2) == 0
        for vert in range(size):
            row = size - 1 - vert if upward else vert
            for j in range(2):
                col = right - j
                if not func[row, col]:
                    order.append((row, col))
        right -= 2
    placement = np.array(order, dtype=np.int32)

    blocks = []
    for n, total, data in EC_BLOCKS[version][level]:
        blocks += [(data, total - data)] * n
    data_cw = sum(b[0] for b in blocks)
    total_cw = sum(b[0] + b[1] for b in blocks)
    assert len(order) == total_cw * 8 + REMAINDER_BITS[version], (len(order), total_cw, version)

    # stream bit -> (block, codeword index within block incl. EC, bit) packed as one int
    stream_src = []
    max_d = max(b[0] for b in blocks)
    for i in range(max_d):
        for bi, (d, e) in enumerate(blocks):
            if i < d:
                stream_src.append((bi, i))
    max_e = max(b[1] for b in blocks)
    for i in range(max_e):
        for bi, (d, e) in enumerate(blocks):
            stream_src.append((bi, d + i))
    src = np.array([(bi * 4096 + ci) * 8 + k for bi, ci in stream_src for k in range(8)], dtype=np.int64)

    return Layout(version, level, size, blocks, data_cw, total_cw, func, dark, placement, src, kind)


@lru_cache(maxsize=None)
def format_positions(size: int) -> frozenset:
    pos = set()
    for i in range(6):
        pos.add((i, 8))
    pos |= {(7, 8), (8, 8), (8, 7)}
    for i in range(9, 15):
        pos.add((8, 14 - i))
    for i in range(8):
        pos.add((8, size - 1 - i))
    for i in range(8, 15):
        pos.add((size - 15 + i, 8))
    return frozenset(pos)


def format_bits(level: str, mask: int) -> int:
    data = LEVEL_BITS[level] << 3 | mask
    rem = data
    for _ in range(10):
        rem = (rem << 1) ^ ((rem >> 9) * 0x537)
    return ((data << 10) | (rem & 0x3FF)) ^ 0x5412


def version_bits(version: int) -> int:
    rem = version
    for _ in range(12):
        rem = (rem << 1) ^ ((rem >> 11) * 0x1F25)
    return version << 12 | (rem & 0xFFF)


def write_format(m: np.ndarray, level: str, mask: int) -> None:
    size = m.shape[0]
    bits = format_bits(level, mask)
    b = lambda i: bool((bits >> i) & 1)
    for i in range(6):
        m[i, 8] = b(i)
    m[7, 8] = b(6)
    m[8, 8] = b(7)
    m[8, 7] = b(8)
    for i in range(9, 15):
        m[8, 14 - i] = b(i)
    for i in range(8):
        m[8, size - 1 - i] = b(i)
    for i in range(8, 15):
        m[size - 15 + i, 8] = b(i)
    m[size - 8, 8] = True


def write_version(m: np.ndarray, version: int) -> None:
    if version < 7:
        return
    size = m.shape[0]
    bits = version_bits(version)
    for i in range(18):
        bit = bool((bits >> i) & 1)
        a, b = size - 11 + i % 3, i // 3
        m[b, a] = bit
        m[a, b] = bit


# ----------------------------------------------------------------- masks
def mask_grid(mask: int, size: int) -> np.ndarray:
    y, x = np.mgrid[0:size, 0:size]  # y=row, x=col
    if mask == 0:
        g = (x + y) % 2 == 0
    elif mask == 1:
        g = y % 2 == 0
    elif mask == 2:
        g = x % 3 == 0
    elif mask == 3:
        g = (x + y) % 3 == 0
    elif mask == 4:
        g = (x // 3 + y // 2) % 2 == 0
    elif mask == 5:
        g = (x * y) % 2 + (x * y) % 3 == 0
    elif mask == 6:
        g = ((x * y) % 2 + (x * y) % 3) % 2 == 0
    elif mask == 7:
        g = ((x + y) % 2 + (x * y) % 3) % 2 == 0
    else:
        raise ValueError(mask)
    return g


def penalty(m: np.ndarray) -> int:
    """Standard penalty score N1..N4 (used for automatic mask choice)."""
    size = m.shape[0]
    score = 0
    for mat in (m, m.T):
        for row in mat:
            run, prev = 0, None
            for v in row:
                if v == prev:
                    run += 1
                else:
                    if run >= 5:
                        score += run - 2
                    run, prev = 1, v
            if run >= 5:
                score += run - 2
    blocks = m[:-1, :-1] & m[1:, :-1] & m[:-1, 1:] & m[1:, 1:]
    blocks |= ~m[:-1, :-1] & ~m[1:, :-1] & ~m[:-1, 1:] & ~m[1:, 1:]
    score += 3 * int(blocks.sum())
    pat1 = np.array([1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], bool)
    pat2 = pat1[::-1]
    for mat in (m, m.T):
        for row in mat:
            padded = np.concatenate([np.zeros(4, bool), row, np.zeros(4, bool)])
            for i in range(len(padded) - 10):
                w = padded[i:i + 11]
                if (w == pat1).all() or (w == pat2).all():
                    score += 40
    dark = int(m.sum())
    total = size * size
    k = abs(dark * 20 - total * 10) // total
    score += 10 * k
    return score


# ----------------------------------------------------------------- encoding
def data_codewords(segs: Sequence[Segment], version: int, level: str) -> list[int]:
    lay = layout(version, level)
    w = BitWriter()
    for s in segs:
        segment_bits(s, version, w)
    cap = lay.capacity_bits
    if len(w) > cap:
        raise ValueError(f'data ({len(w)} bits) exceeds capacity ({cap} bits) of {version}-{level}')
    w.put(0, min(4, cap - len(w)))
    w.put(0, (-len(w)) % 8)
    pads = (0xEC, 0x11)
    i = 0
    while len(w) < cap:
        w.put(pads[i % 2], 8)
        i += 1
    bits = w.bits
    return [int(''.join(map(str, bits[i:i + 8])), 2) for i in range(0, cap, 8)]


def codeword_stream(data: Sequence[int], version: int, level: str) -> list[int]:
    lay = layout(version, level)
    blocks, k = [], 0
    for d, e in lay.blocks:
        chunk = list(data[k:k + d])
        k += d
        blocks.append((chunk, rs_remainder(chunk, e)))
    out = []
    for i in range(max(len(b[0]) for b in blocks)):
        for d, _ in blocks:
            if i < len(d):
                out.append(d[i])
    for i in range(max(len(b[1]) for b in blocks)):
        for _, e in blocks:
            out.append(e[i])
    return out


def stream_to_bits(stream: Sequence[int]) -> np.ndarray:
    return np.unpackbits(np.array(stream, dtype=np.uint8)).astype(bool)


def build_matrix(stream_bits: np.ndarray, version: int, level: str, mask: int) -> np.ndarray:
    lay = layout(version, level)
    m = lay.function_dark.copy()
    vals = np.zeros(len(lay.placement), bool)
    vals[:len(stream_bits)] = stream_bits
    rows, cols = lay.placement[:, 0], lay.placement[:, 1]
    mg = mask_grid(mask, lay.size)
    m[rows, cols] = vals ^ mg[rows, cols]
    write_format(m, level, mask)
    write_version(m, version)
    return m


@dataclass
class QR:
    version: int
    level: str
    mask: int
    matrix: np.ndarray
    segments: tuple

    @property
    def size(self) -> int:
        return self.matrix.shape[0]

    def text(self) -> str:
        out = []
        for s in self.segments:
            out.append(s.data.decode('latin-1') if isinstance(s.data, bytes) else s.data)
        return ''.join(out)


def encode(segs: Sequence[Segment], version: int, level: str = 'M', mask: int | None = None) -> QR:
    stream = codeword_stream(data_codewords(segs, version, level), version, level)
    bits = stream_to_bits(stream)
    if mask is None:
        best = None
        for mk in range(8):
            m = build_matrix(bits, version, level, mk)
            p = penalty(m)
            if best is None or p < best[0]:
                best = (p, mk, m)
        _, mask, m = best
    else:
        m = build_matrix(bits, version, level, mask)
    return QR(version, level, mask, m, tuple(segs))


def encode_text(text: str, version: int | None = None, level: str = 'M', mask: int | None = None) -> QR:
    data = text.encode('utf-8')
    seg = Segment('byte', data)
    if version is None:
        for v in range(1, 41):
            if segments_bit_length([seg], v) <= layout(v, level).capacity_bits:
                version = v
                break
        else:
            raise ValueError('text too long')
    return encode([seg], version, level, mask)
