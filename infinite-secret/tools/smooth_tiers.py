"""Temporal smoothing of robustness tiers.

A frame that needed a safer rendering tier should not sit between frames
rendered in the artistic tier: alternating looks would read as flicker. This
spreads every tier escalation over a window of neighbouring frames (so changes
happen as rare, deliberate blocks), writes <frames>/tier_overrides.json and
prints the frames that must be re-rendered. Run render + smooth until it
reports nothing to do.
"""
import json
import sys
from pathlib import Path

frames_dir = Path(sys.argv[1] if len(sys.argv) > 1 else 'out/frames')
window = int(sys.argv[2]) if len(sys.argv) > 2 else 10
# native need of a frame = the tier it reached on its own; a tier that merely
# equals a forced minimum says nothing about the frame itself.
latest, q_need, o_need = {}, {}, {}
for line in (frames_dir / 'frames.jsonl').read_text().splitlines():
    r = json.loads(line)
    i = r['frame']
    latest[i] = r
    qm, om = r.get('qr_min', 0), r.get('outer_min', 0)
    if r['qr_tier'] > qm or qm == 0:
        q_need[i] = r['qr_tier'] if qm == 0 else max(q_need.get(i, 0), r['qr_tier'])
    if r['outer_tier'] > om or om == 0:
        o_need[i] = r['outer_tier'] if om == 0 else max(o_need.get(i, 0), r['outer_tier'])
n = max(latest) + 1
q = [q_need.get(i, 0) for i in range(n)]
o = [o_need.get(i, 0) for i in range(n)]
q_now = [latest[i]['qr_tier'] for i in range(n)]
o_now = [latest[i]['outer_tier'] for i in range(n)]
over_file = frames_dir / 'tier_overrides.json'
over = {int(k): v for k, v in json.loads(over_file.read_text()).items()} if over_file.exists() else {}
todo = []
for i in range(n):
    lo, hi = max(0, i - window), min(n, i + window + 1)
    qs, os_ = max(q[lo:hi]), max(o[lo:hi])
    if qs > q_now[i] or os_ > o_now[i]:
        cur = over.get(i, [0, 0])
        over[i] = [max(cur[0], qs), max(cur[1], os_)]
        todo.append(i)
over_file.write_text(json.dumps({str(k): v for k, v in sorted(over.items())}))
print(','.join(map(str, todo)) if todo else '')
print(f'{len(todo)} frames to re-render', file=sys.stderr)
