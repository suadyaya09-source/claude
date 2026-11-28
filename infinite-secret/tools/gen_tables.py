"""One-time generator for engine/qr/tables.py (kept for provenance).

Reads the ISO/IEC 18004 block tables as transcribed in `segno` (BSD-3-Clause)
and freezes them as plain Python data. The engine itself never imports segno;
the test-suite uses segno only as an independent reference encoder.
"""
import segno.consts as c
from pathlib import Path

LEVELS = {'L': c.ERROR_LEVEL_L, 'M': c.ERROR_LEVEL_M, 'Q': c.ERROR_LEVEL_Q, 'H': c.ERROR_LEVEL_H}


def main():
    out = ['"""QR Code Model 2 tables (ISO/IEC 18004:2015, Table 9 and Annex E).', '',
           'Frozen from the ISO tables as transcribed in `segno` (BSD-3-Clause,',
           '(c) Lars Heuer) by tools/gen_tables.py. The test-suite re-checks every',
           'version/level combination bit-for-bit against python-qrcode, which carries',
           'its own independent copy of the ISO tables.', '"""', '',
           '# EC_BLOCKS[version][level] = ((num_blocks, total_per_block, data_per_block), ...)',
           'EC_BLOCKS = {']
    for v in range(1, 41):
        parts = [f"'{n}': {tuple((e.num_blocks, e.num_total, e.num_data) for e in c.ECC[v][lv])!r}"
                 for n, lv in LEVELS.items()]
        out.append(f"    {v}: {{{', '.join(parts)}}},")
    out += ['}', '', '# ALIGNMENT_POS[version] = centre coordinates of alignment patterns',
            'ALIGNMENT_POS = {1: (),']
    out += [f"    {v}: {tuple(c.ALIGNMENT_POS[v - 2])!r}," for v in range(2, 41)]
    rem = {v: (7 if 2 <= v <= 6 else 3 if (14 <= v <= 20 or 28 <= v <= 34) else 4 if 21 <= v <= 27 else 0)
           for v in range(1, 41)}
    out += ['}', '', '# Remainder bits after the final codeword (Table 1)', f'REMAINDER_BITS = {rem!r}', '']
    Path(__file__).resolve().parents[1].joinpath('engine/qr/tables.py').write_text('\n'.join(out))


if __name__ == '__main__':
    main()
