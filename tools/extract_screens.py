#!/usr/bin/env python3
"""Turn every Open UI recording into still screens.

  python3 tools/extract_screens.py <open-ui checkout> <out dir> [--shard i/n] [--only text]

Recordings show a phone on a light backdrop, and their posters are usually the
first (often blank) frame. This decodes each clip, crops to the phone's display,
keeps the frame at the end of every settled state, drops near-duplicates and
measures colour and layout. Needs ffmpeg, Pillow and numpy.
Writes <out>/screens/<code>-<n>.webp and one JSON file per clip in <out>/meta.
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image

SIZE, FPS, MAX_SCREENS = 1000, 4, 8


def display_box(frame):
    """Bounds of the phone display in a SIZE x SIZE frame, or None if there is no phone."""
    g = frame.mean(2)
    row = g[470:530].mean(0)
    if row[:60].min() < 225 or row[-60:].min() < 200:
        return None
    dark = np.where(row < 110)[0]
    if not len(dark):
        return None
    left, right = int(dark[0]), int(dark[-1])
    if abs((left + right) / 2 - 499) > 14 or not 330 < right - left < 680:
        return None
    w = right - left
    bezel = round(w * 0.036)
    col = g[:, 480:520].mean(1)
    d = np.where(col < 110)[0]
    # a close-up runs off the frame: its side bezel reaches the frame's edge
    side = g[:, left + 5:left + 12].mean(1)
    top = 0 if side[:8].mean() < 110 else int(d[0]) + bezel
    bottom = SIZE if side[-8:].mean() < 110 else int(d[-1]) - bezel + 1
    if bottom - top < 300:  # edges not found, so keep the full height
        top, bottom = 0, SIZE
    return left + bezel, top, right - bezel + 1, bottom


def decode(path):
    p = subprocess.run(["ffmpeg", "-v", "error", "-threads", "1", "-skip_frame", "noref", "-i", str(path),
                        "-vf", f"fps={FPS},scale={SIZE}:{SIZE}:force_original_aspect_ratio=decrease:flags=area,pad={SIZE}:{SIZE}:(ow-iw)/2:(oh-ih)/2:white",
                        "-t", "90", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True)
    n = len(p.stdout) // (SIZE * SIZE * 3)
    if not n:
        raise RuntimeError(p.stderr.decode()[-300:] or "no frames")
    return np.frombuffer(p.stdout[:n * SIZE * SIZE * 3], np.uint8).reshape(n, SIZE, SIZE, 3)


def thumb(img):
    return np.asarray(Image.fromarray(img).resize((60, 120), Image.BOX)).astype(np.int16)


def differs(a, b):
    return float((np.abs(a - b).max(2) > 24).mean())


def pick(thumbs):
    n = len(thumbs)
    if n == 1:
        return [0]
    motion = [differs(thumbs[i], thumbs[i + 1]) for i in range(n - 1)] + [0.0]
    # the last frame of each still stretch is the most complete version of that state
    ends = [i for i in range(n) if motion[i] > 0.02 and i and motion[i - 1] <= 0.02] + [n - 1]
    calm = sorted(range(n), key=lambda i: motion[i] + (motion[i - 1] if i else 0.5))[: max(2, n // 3)]
    rich = [float(np.abs(np.diff(t.mean(2), axis=0)).mean()) for t in thumbs]
    kept = []
    for i in sorted(set(ends), reverse=True) + calm:
        if rich[i] < 0.35:
            continue
        if all(differs(thumbs[i], thumbs[k]) > 0.12 for k in kept):
            kept.append(i)
        if len(kept) >= MAX_SCREENS:
            break
    return sorted(kept) or [int(np.argmax(rich))]


def hexof(c):
    return "#%02X%02X%02X" % tuple(int(x) for x in c)


def measure(img):
    small = np.asarray(Image.fromarray(img).resize((130, max(60, round(130 * img.shape[0] / img.shape[1]))), Image.NEAREST))
    body = small[round(len(small) * .06):]           # skip the status bar
    px = body.reshape(-1, 3)
    keys = (px // 20).astype(np.int32) @ np.array([1, 16, 256])
    uniq, inv, cnt = np.unique(keys, return_inverse=True, return_counts=True)
    cols = []
    for k in np.argsort(-cnt)[:40]:
        c = np.median(px[inv == k], 0)
        share = cnt[k] / len(px)
        for m in cols:
            if np.abs(np.array(m[0]) - c).max() < 26:
                m[1] += share
                break
        else:
            cols.append([c.tolist(), share])
    cols.sort(key=lambda m: -m[1])
    sat = lambda c: (max(c) - min(c)) / max(1, max(c))
    accents = [c for c in cols if sat(c[0]) > .45 and max(c[0]) > 110 and c[1] > .004][:4]
    gray = body.mean(2)
    bgline = np.median(gray, 1)
    ink = (np.abs(gray - bgline[:, None]) > 22).mean(1) > .015
    blocks, start = [], None
    for y, v in enumerate(list(ink) + [False]):
        if v and start is None:
            start = y
        elif not v and start is not None:
            if y - start > 1:
                blocks.append((start, y))
            start = None
    gaps = [b[0] - a[1] for a, b in zip(blocks, blocks[1:])]
    px_pt = 393 / 130
    return {
        "palette": [[hexof(c), round(s, 3)] for c, s in cols[:8]],
        "accents": [hexof(c) for c, _ in accents],
        "dark": bool(np.median(gray) < 90),
        "ink": round(float((np.abs(gray - bgline[:, None]) > 22).mean()), 3),
        "blocks": len(blocks),
        "gap": round(float(np.median(gaps)) * px_pt) if gaps else None,
    }


def run(rec, src, out):
    code = rec["reference_code"]
    meta = out / "meta" / f"{code}.json"
    if meta.exists():
        return
    vid = next(m["file"] for m in rec["media"] if m["file"].endswith(".mp4"))
    frames = decode(src / "library" / vid)
    box = display_box(frames[0]) or display_box(frames[-1])
    if box:
        x0, y0, x1, y1 = box
        crop = frames[:, y0:y1, x0:x1]
    else:  # full-bleed recording: trim the white padding added in decode()
        solid = np.where(frames[len(frames) // 2].min(2).min(1) < 250)[0]
        y0, y1 = (int(solid[0]), int(solid[-1]) + 1) if len(solid) else (0, SIZE)
        crop = frames[:, y0:y1]
    screens = []
    for n, i in enumerate(pick([thumb(f) for f in crop])):
        im = Image.fromarray(crop[i])
        w = 390 if box else 640
        im = im.resize((w, round(w * im.height / im.width)), Image.LANCZOS)
        im.save(out / "screens" / f"{code}-{n}.webp", quality=80, method=4)
        screens.append({"t": round(i / FPS, 2), "w": im.width, "h": im.height, **measure(crop[i])})
    meta.write_text(json.dumps({"code": code, "phone": bool(box), "screens": screens}))


def main():
    args = sys.argv[1:]
    src, out = Path(args[0]), Path(args[1])
    i, n = map(int, args[args.index("--shard") + 1].split("/")) if "--shard" in args else (0, 1)
    only = args[args.index("--only") + 1].lower() if "--only" in args else ""
    for d in ("screens", "meta"):
        (out / d).mkdir(parents=True, exist_ok=True)
    recs = [r for s in ("shots", "appsites", "motion") for r in json.loads((src / f"library/index/{s}.json").read_text())]
    recs = [r for r in recs if only in r["title"].lower()][i::n]
    for r in recs:
        try:
            run(r, src, out)
        except Exception as e:
            print(r["reference_code"], r["title"], repr(e)[:200], flush=True)


if __name__ == "__main__":
    main()
