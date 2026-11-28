"""Image-guided QR optimisation that never relies on error correction.

Principle (after Russ Cox's "QArt codes", 2012):

Reed-Solomon over GF(256) is linear over GF(2) when each byte is viewed as a
bit-vector, and the data mask is an XOR. Therefore every module of a QR symbol
is an *affine* function of the data bits. If part of the data is free -- here a
numeric segment that follows the URL inside its fragment ("...#123456...") --
we can solve for those free bits so that a chosen set of modules takes the
values an image asks for. The symbol stays a perfectly valid, zero-error QR
code: decoders read the true URL with the full error-correction budget left
intact for cameras, screens and video compression.

The solver works per Reed-Solomon block (free bits of one block only affect
that block's codewords), processes modules in image-importance order and
keeps a module as a constraint only if it is linearly independent of the
constraints already accepted (greedy GF(2) Gaussian elimination). After
solving, the *real* encoder re-encodes the resulting payload and the result is
checked against the model, so the encoder -- not the model -- is authoritative.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache

import numpy as np

from . import encoder as E

_POP = np.array([bin(i).count('1') & 1 for i in range(256)], dtype=np.uint8)


@dataclass
class Plan:
    url: str              # the destination, already ending in '#'
    version: int
    level: str
    n_groups: int         # 3-digit numeric groups available for art
    free_bits: np.ndarray  # global data-bit indices that are free
    group_start: int      # data-bit index of the first numeric group


def make_plan(url: str, version: int, level: str) -> Plan:
    if '#' in url:
        raise ValueError('destination URL must not already contain a fragment')
    url = url + '#'
    lay = E.layout(version, level)
    head = E.segments_bit_length([E.Segment('byte', url.encode())], version)
    num_head = 4 + E.count_bits('numeric', version)
    avail = lay.capacity_bits - head - num_head
    groups = max(0, avail // 10)
    groups = min(groups, ((1 << E.count_bits('numeric', version)) - 1) // 3)
    start = head + num_head
    free = np.array([start + 10 * g + k for g in range(groups) for k in range(1, 10)], dtype=np.int64)
    return Plan(url, version, level, groups, free, start)


def digits_from_bits(bits: np.ndarray, plan: Plan) -> str:
    out = []
    for g in range(plan.n_groups):
        seg = bits[plan.group_start + 10 * g: plan.group_start + 10 * g + 10]
        val = int(''.join('1' if b else '0' for b in seg), 2)
        assert val < 1000
        out.append(f'{val:03d}')
    return ''.join(out)


def segments_for(plan: Plan, digits: str):
    segs = [E.Segment('byte', plan.url.encode())]
    if digits:
        segs.append(E.Segment('numeric', digits))
    return segs


@lru_cache(maxsize=None)
def ec_unit_response(d: int, e: int) -> np.ndarray:
    """bool [8d, 8e]: EC bits produced by each single data bit of a (d, e) block."""
    out = np.zeros((8 * d, 8 * e), dtype=bool)
    for j in range(d):
        base = [0] * d
        for k in range(8):
            base[j] = 1 << (7 - k)
            out[8 * j + k] = np.unpackbits(np.array(E.rs_remainder(base, e), dtype=np.uint8)).astype(bool)
    return out


@dataclass
class BlockMap:
    data_offset: int          # global data-bit index of this block's first bit
    d: int
    e: int
    stream_index: np.ndarray  # int [8(d+e)] stream bit index of block codeword bit r


@lru_cache(maxsize=None)
def block_maps(version: int, level: str) -> tuple:
    lay = E.layout(version, level)
    src = lay.codeword_bit_of_stream
    blk = src // 8 // 4096
    ci = (src // 8) % 4096
    bit = src % 8
    maps, off = [], 0
    for b, (d, e) in enumerate(lay.blocks):
        idx = np.zeros(8 * (d + e), dtype=np.int64)
        sel = np.flatnonzero(blk == b)
        idx[ci[sel] * 8 + bit[sel]] = sel
        maps.append(BlockMap(off, d, e, idx))
        off += 8 * d
    return tuple(maps)


@dataclass
class ArtQR:
    qr: E.QR
    payload: str
    controlled: np.ndarray     # bool [N,N]: modules set by the optimiser to the target
    fixed: np.ndarray          # bool [N,N]: data modules pinned by the URL bytes
    agreement: float           # fraction of data modules equal to the target
    stats: dict = field(default_factory=dict)


def _eliminate_block(R: np.ndarray, rhs: np.ndarray, order: np.ndarray):
    """Greedy GF(2) elimination of rows R[order] (bool [rows, cols]).

    Returns (solution bits over cols, accepted row indices)."""
    n_rows, n_cols = R.shape
    if n_cols == 0:
        return np.zeros(0, np.uint8), np.zeros(0, np.int64)
    A = np.packbits(R[order], axis=1)
    b = rhs[order].astype(np.uint8)
    pivots = []
    for i in range(n_rows):
        row = A[i]
        nz = np.flatnonzero(row)
        if nz.size == 0:
            continue
        byte = int(nz[0])
        v = int(row[byte])
        bit = 8 - v.bit_length()          # MSB-first within the byte
        col = byte * 8 + bit
        pivots.append((i, col))
        rest = A[i + 1:, byte]
        hit = np.flatnonzero((rest >> (7 - bit)) & 1) + i + 1
        if hit.size:
            A[hit] ^= row
            b[hit] ^= b[i]
        if len(pivots) == n_cols:
            break
    x = np.zeros(n_cols, np.uint8)
    xp = np.zeros(A.shape[1], np.uint8)
    for i, col in reversed(pivots):
        s = int(_POP[A[i] & xp].sum()) & 1
        val = b[i] ^ s
        if val:
            x[col] = 1
            xp[col // 8] |= 1 << (7 - col % 8)
    return x, np.array([order[i] for i, _ in pivots], dtype=np.int64)


def optimise(url: str, target_dark: np.ndarray, weight: np.ndarray, version: int,
             level: str = 'M', mask: int = 2) -> ArtQR:
    """Solve for the free digits so that high-weight modules match `target_dark`."""
    lay = E.layout(version, level)
    plan = make_plan(url, version, level)
    N = lay.size
    if target_dark.shape != (N, N):
        raise ValueError(f'target must be {N}x{N}')

    # base symbol: every free bit zero ("000" groups)
    base_digits = '000' * plan.n_groups
    base_data = E.data_codewords(segments_for(plan, base_digits), version, level)
    base_bits_data = np.unpackbits(np.array(base_data, np.uint8)).astype(bool)
    base_stream = E.stream_to_bits(E.codeword_stream(base_data, version, level))

    rows_pos = lay.placement  # stream bit s sits at placement[s]
    mg = E.mask_grid(mask, N)
    data_bits = base_bits_data.copy()
    free_set = np.zeros(lay.capacity_bits, bool)
    free_set[plan.free_bits] = True
    controlled = np.zeros((N, N), bool)
    fixed = np.zeros((N, N), bool)

    for bm in block_maps(version, level):
        nb = 8 * bm.d
        local_free = np.flatnonzero(free_set[bm.data_offset:bm.data_offset + nb])
        pos = rows_pos[bm.stream_index]                     # [8(d+e), 2]
        r, c = pos[:, 0], pos[:, 1]
        want_stream = target_dark[r, c] ^ mg[r, c]           # stream bit needed for target
        rhs = want_stream ^ base_stream[bm.stream_index]
        R = np.zeros((8 * (bm.d + bm.e), local_free.size), bool)
        R[local_free, np.arange(local_free.size)] = True     # data bits map to themselves
        R[nb:, :] = ec_unit_response(bm.d, bm.e)[local_free].T
        # importance order; deterministic positional jitter keeps ties stable over frames
        w = weight[r, c].astype(np.float64)
        jitter = ((r * 7919 + c * 104729) % 997) / 997.0 * 1e-6
        order = np.argsort(-(w + jitter), kind='stable')
        order = order[w[order] > 0]
        x, accepted = _eliminate_block(R, rhs, order)
        data_bits[bm.data_offset + local_free] = x.astype(bool)
        controlled[r[accepted], c[accepted]] = True
        pinned = ~R.any(axis=1)
        fixed[r[pinned], c[pinned]] = True

    digits = digits_from_bits(data_bits, plan)
    qr = E.encode(segments_for(plan, digits), version, level, mask)
    m = qr.matrix
    data_mod = ~lay.is_function
    mismatched_controls = int((controlled & (m != target_dark)).sum())
    if mismatched_controls:
        raise AssertionError(f'{mismatched_controls} controlled modules disagree after re-encoding')
    agree = float(((m == target_dark) & data_mod).sum() / data_mod.sum())
    return ArtQR(qr, plan.url + digits, controlled, fixed & data_mod, agree,
                 {'free_bits': int(plan.free_bits.size), 'controlled': int(controlled.sum()),
                  'data_modules': int(data_mod.sum()), 'groups': plan.n_groups})


def ec_art_overrides(art: ArtQR, target_dark: np.ndarray, weight: np.ndarray, budget: float) -> np.ndarray:
    """Error-correction-aware artistic flips.

    Returns bool [N,N] of modules whose *rendered* value may follow the image
    instead of the data. Flips are grouped per codeword (an 8-bit symbol costs one
    RS symbol error however many of its bits flip) and limited per block to
    `budget` x the block's correction capacity floor(e/2). With budget=0 nothing
    is flipped. Every result must still pass the decoder validation."""
    out = np.zeros_like(target_dark)
    if budget <= 0:
        return out
    lay = E.layout(art.qr.version, art.qr.level)
    m = art.qr.matrix
    for bm in block_maps(art.qr.version, art.qr.level):
        allow = int(budget * (bm.e // 2))
        if allow <= 0:
            continue
        pos = lay.placement[bm.stream_index]
        r, c = pos[:, 0], pos[:, 1]
        mis = (m[r, c] != target_dark[r, c]) * weight[r, c]
        score = mis.reshape(-1, 8).sum(axis=1)
        best = np.argsort(-score)[:allow]
        for cw in best:
            if score[cw] <= 0:
                continue
            rr, cc = r[cw * 8:(cw + 1) * 8], c[cw * 8:(cw + 1) * 8]
            sel = m[rr, cc] != target_dark[rr, cc]
            out[rr[sel], cc[sel]] = True
    return out
