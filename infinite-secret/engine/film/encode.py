"""Encode the rendered frames and soundtrack into the film masters.

    python -m engine.film.encode            # 2160p60 master + 1080p60 web version

H.264 (CRF 14 for 2160p, CRF 20 for 1080p; tested down to CRF 22 on the
densest second with every frame still decoding) keeps the module edges crisp enough that the
QR in every frame survives compression; validate_film.py checks this by
decoding every frame of the encoded files, not just the PNGs.
"""
import argparse
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def run(cmd):
    print(' '.join(cmd))
    subprocess.run(cmd, check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--frames', default=str(ROOT / 'out/frames'))
    ap.add_argument('--audio', default=str(ROOT / 'out/soundtrack.wav'))
    ap.add_argument('--out', default=str(ROOT / 'out/film'))
    ap.add_argument('--only', default='', help='2160, 1080 or share')
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    src = ['-framerate', '60', '-i', f'{a.frames}/f%04d.png', '-i', a.audio]
    common = ['-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', '-pix_fmt', 'yuv420p',
              '-c:v', 'libx264', '-profile:v', 'high', '-x264-params', 'keyint=60:min-keyint=60:aq-mode=0']
    if a.only in ('', '2160'):
        run(['ffmpeg', '-y', '-loglevel', 'error', *src, *common, '-preset', 'slow', '-crf', '14',
             str(out / 'the-infinite-secret-2160p60.mp4')])
    if a.only in ('', '1080'):
        run(['ffmpeg', '-y', '-loglevel', 'error', *src, '-vf', 'scale=1920:1080:flags=lanczos', *common, '-preset', 'slow',
             '-crf', '20', str(out / 'the-infinite-secret-1080p60.mp4')])
    if a.only in ('', 'share'):
        # the lightest version that still decodes on every frame (validated): for sharing
        run(['ffmpeg', '-y', '-loglevel', 'error', *src, '-vf', 'scale=1920:1080:flags=lanczos', *common, '-preset', 'slow',
             '-crf', '23', str(out / 'the-infinite-secret-1080p60-share.mp4')])


if __name__ == '__main__':
    main()
