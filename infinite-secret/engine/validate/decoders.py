"""Independent QR decoders used for validation.

Three unrelated implementations are used so that a frame is only accepted if
it is genuinely readable, not just readable by one lenient library:

* zxing-cpp      (port of ZXing, the engine behind many Android scanners)
* zbar           (classic C decoder used by many desktop/Linux tools)
* OpenCV         (QRCodeDetector, quirc-derived pipeline)
"""
from __future__ import annotations

import io

import numpy as np

try:
    import zxingcpp
except ImportError:  # pragma: no cover
    zxingcpp = None
try:
    from pyzbar import pyzbar
except Exception:  # pragma: no cover - needs libzbar0
    pyzbar = None
try:
    import cv2
except ImportError:  # pragma: no cover
    cv2 = None


def _gray(img) -> np.ndarray:
    a = np.asarray(img)
    if a.ndim == 3:
        a = (a[..., :3] @ np.array([0.299, 0.587, 0.114])).astype(np.uint8)
    return np.ascontiguousarray(a.astype(np.uint8))


def zxing(img) -> list[str]:
    if zxingcpp is None:
        return []
    res = zxingcpp.read_barcodes(_gray(img), formats=zxingcpp.BarcodeFormat.QRCode)
    return [r.text for r in res if r.valid]


def zbar(img) -> list[str]:
    if pyzbar is None:
        return []
    res = pyzbar.decode(_gray(img), symbols=[pyzbar.ZBarSymbol.QRCODE])
    out = []
    for r in res:
        try:
            out.append(r.data.decode('utf-8'))
        except UnicodeDecodeError:
            out.append(r.data.decode('latin-1'))
    return out


_cv_det = None


def opencv(img) -> list[str]:
    global _cv_det
    if cv2 is None:
        return []
    if _cv_det is None:
        _cv_det = cv2.QRCodeDetector()
    g = _gray(img)
    # OpenCV's detector is tuned for camera-sized inputs; very large frames are
    # downscaled to ~1200px on the long side first (as a phone preview would be).
    s = max(g.shape)
    if s > 1400:
        f = 1200 / s
        g = cv2.resize(g, (int(g.shape[1] * f), int(g.shape[0] * f)), interpolation=cv2.INTER_AREA)
    text, pts, _ = _cv_det.detectAndDecode(g)
    return [text] if text else []


DECODERS = {'zxing': zxing, 'zbar': zbar, 'opencv': opencv}


def decode_all(img, which=('zxing', 'zbar', 'opencv')) -> dict[str, list[str]]:
    return {name: DECODERS[name](img) for name in which}


def available() -> dict[str, bool]:
    return {'zxing': zxingcpp is not None, 'zbar': pyzbar is not None, 'opencv': cv2 is not None}


# ------------------------------------------------------------ perturbations
def perturb(img: np.ndarray, kind: str) -> np.ndarray:
    """Simulate how a viewer meets a frame: smaller screens, soft focus, compression."""
    from PIL import Image, ImageFilter
    im = Image.fromarray(_gray(img))
    if kind == 'none':
        return np.asarray(im)
    if kind.startswith('scale'):
        f = float(kind[5:])
        w, h = im.size
        return np.asarray(im.resize((max(1, int(w * f)), max(1, int(h * f))), Image.LANCZOS))
    if kind.startswith('blur'):
        return np.asarray(im.filter(ImageFilter.GaussianBlur(float(kind[4:]))))
    if kind.startswith('jpeg'):
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=int(kind[4:]))
        return np.asarray(Image.open(buf).convert('L'))
    if kind == 'phone':
        # a modest camera capture: downscale to ~900px, slight blur, JPEG 70
        w, h = im.size
        f = 900 / max(w, h)
        im = im.resize((int(w * f), int(h * f)), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.7))
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=70)
        return np.asarray(Image.open(buf).convert('L'))
    raise ValueError(kind)
