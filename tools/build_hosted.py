#!/usr/bin/env python3
"""Pack the web app for static hosting: screens become sprite sheets so thousands
of images fit in a few hundred files.  python3 tools/build_hosted.py <project dir> <out dir>"""
import json, shutil, sys
from multiprocessing import Pool
from pathlib import Path
from PIL import Image

proj, out = Path(sys.argv[1]), Path(sys.argv[2])
W, ROW, COLS = 280, 8, 8


def sheet(job):
    n, items, size = job
    im = Image.new("RGB", size, "#888")
    for id_, x, y, w, h in items:
        im.paste(Image.open(proj / "data/screens" / f"{id_}.webp").convert("RGB").resize((w, h), Image.LANCZOS), (x, y))
    im.save(out / "sheets" / f"{n}.webp", quality=62, method=4)


def main():
    shutil.rmtree(out, ignore_errors=True)
    (out / "sheets").mkdir(parents=True)
    (out / "data").mkdir()
    cat = json.loads((proj / "data/catalog.json").read_text())
    by = {}
    for c in cat["clips"]:
        by.setdefault(c["app"], []).append(c)
    jobs, at, size = [], {}, {}
    items, x, y, rowh, col = [], 0, 0, 0, 0

    def close():
        nonlocal items, x, y, rowh, col
        if items:
            n = len(jobs)
            s = (max(i[1] + i[3] for i in items), max(i[2] + i[4] for i in items))
            jobs.append((n, items, s))
            size[n] = s
            for id_, *r in items:
                at[id_] = [n, *r]
        items, x, y, rowh, col = [], 0, 0, 0, 0

    for a in cat["apps"]:
        for c in by[a["id"]]:
            for i, s in enumerate(c["screens"]):
                w = W if s[1] >= s[0] else 640 if c["device"] == "desktop" else W * 3 // 2
                h = round(w * s[1] / s[0])
                if x + w > W * ROW:
                    x, y, rowh, col = 0, y + rowh, 0, col + 1
                if col >= COLS:
                    close()
                items.append((f"{c['code']}-{i}", x, y, w, h))
                x += w
                rowh = max(rowh, h)
    close()
    with Pool() as p:
        p.map(sheet, jobs, chunksize=2)
    (out / "sheets/index.json").write_text(json.dumps({"at": at, "size": [size[i] for i in range(len(jobs))]}, separators=(",", ":")))
    for f in ("index.html", "app.js", "style.css"):
        shutil.copyfile(proj / "web" / f, out / f)
    shutil.copyfile(proj / "data/catalog.json", out / "data/catalog.json")
    print(len(jobs), "sheets", round(sum(f.stat().st_size for f in out.rglob("*") if f.is_file()) / 1e6), "MB")


if __name__ == "__main__":
    main()
