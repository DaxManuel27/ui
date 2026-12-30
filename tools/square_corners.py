#!/usr/bin/env python3
"""Continue phone screens into the black corners that a recording leaves outside the display's rounded edge.

  python3 tools/square_corners.py <project dir>      (once, after build_catalog.py)
"""
import json, sys
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image


def ring(n, r):
    """How far each pixel of a corner is outside a rounded edge of radius r. Positive is outside."""
    y, x = np.mgrid[:n, :n]
    return np.where((x < r) & (y < r), np.hypot(r - x - .5, r - y - .5) - r, -np.minimum(x, y) - 1.0)


SIZE = 90
RINGS = {r: ring(SIZE, r) for r in range(36, 76, 2)}
BANDS = {r: ((d > 2) & (d < 7), (d < -3) & (d > -7), d > 0) for r, d in RINGS.items()}


def fix(a):
    """Phone recordings keep the bezel outside the display's rounded corners. Continue the screen into them."""
    done = 0
    if min(a.shape[:2]) < SIZE * 2:
        return 0
    for v in (a, a[:, ::-1], a[::-1], a[::-1, ::-1]):
        m = v[:SIZE, :SIZE].max(2).astype(int)
        best = max(RINGS, key=lambda r: np.median(m[BANDS[r][1]]) - m[BANDS[r][0]].mean() - (m[BANDS[r][0]] > 70).mean() * 200)
        out, inn, beyond = BANDS[best]
        step = np.median(m[inn]) - np.median(m[out])
        if (m[out] < 70).mean() < .85 or step < 14 and m[:6, :6].max() < 90:
            continue  # no bezel here, or the screen is as dark as the bezel
        for y in range(best):
            if RINGS[best][y, 0] > -3.5:
                k = int((RINGS[best][y, :best] > -3.5).sum()) + max(0, 16 - 2 * y)  # with the soft edge, and the edge flattens slowly near the sides
                v[y, :k] = v[max(y, 5), k + 1]
        v[:3, :best + 60] = v[5, :best + 60]  # what is left of the bezel along both sides
        v[:best + 60, :3] = v[:best + 60, 4:5]
        done += 1
    return done


def one(p):
    a = np.asarray(Image.open(p).convert("RGB")).copy()
    n = fix(a)
    if n:
        Image.fromarray(a).save(p, quality=82, method=4)
    return bool(n)


if __name__ == "__main__":
    d = Path(sys.argv[1]) / "data"
    clips = json.loads((d / "catalog.json").read_text())["clips"]
    ps = [d / f"screens/{c['code']}-{n}.webp" for c in clips if c["device"] == "iphone" and not c.get("lib") for n in range(len(c["screens"]))]
    with Pool() as pool:
        print(sum(pool.map(one, ps, chunksize=20)), "of", len(ps), "screens")
