"""Bit-for-bit comparison of the project's QR encoder with python-qrcode.

python-qrcode has its own independent ISO tables, so this also cross-checks
engine/qr/tables.py (which was frozen from segno).
"""
import random
import sys
from pathlib import Path

import numpy as np
import qrcode
from qrcode.util import QRData, MODE_8BIT_BYTE

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine.qr import encoder as E  # noqa: E402


LEVELS = {'L': qrcode.constants.ERROR_CORRECT_L, 'M': qrcode.constants.ERROR_CORRECT_M,
          'Q': qrcode.constants.ERROR_CORRECT_Q, 'H': qrcode.constants.ERROR_CORRECT_H}


def reference_matrix(data: bytes, version: int, level: str, mask: int) -> np.ndarray:
    q = qrcode.QRCode(version=version, error_correction=LEVELS[level], mask_pattern=mask, border=0)
    q.add_data(QRData(data, mode=MODE_8BIT_BYTE))
    q.make(fit=False)
    return np.array(q.modules, dtype=bool)


def test_all_versions_levels():
    rng = random.Random(7)
    checked = 0
    for v in range(1, 41):
        for level in 'LMQH':
            cap_bytes = (E.layout(v, level).capacity_bits - 4 - E.count_bits('byte', v)) // 8
            n = rng.randint(1, max(1, min(cap_bytes, 120)))
            data = bytes(rng.randrange(256) for _ in range(n))
            mask = rng.randrange(8)
            ours = E.encode([E.Segment('byte', data)], v, level, mask).matrix
            ref = reference_matrix(data, v, level, mask)
            assert ours.shape == ref.shape, (v, level)
            assert (ours == ref).all(), f'mismatch v{v}-{level} mask{mask}'
            checked += 1
    return checked


def test_numeric_and_mixed_segments():
    for v in (5, 10, 15, 27):
        segs = [E.Segment('byte', b'https://example.org/x/#'), E.Segment('numeric', '0123456789' * 3)]
        ours = E.encode(segs, v, 'M', 3).matrix
        import zxingcpp
        img = np.kron(~ours, np.ones((6, 6), bool)).astype(np.uint8) * 255
        img = np.pad(img, 24, constant_values=255)
        res = zxingcpp.read_barcodes(img)
        assert res and res[0].text == 'https://example.org/x/#' + '0123456789' * 3, v


if __name__ == '__main__':
    n = test_all_versions_levels()
    test_numeric_and_mixed_segments()
    print(f'OK: {n} version/level/mask combinations identical to python-qrcode; mixed segments decode')
