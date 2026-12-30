#!/usr/bin/env python3
"""Add many open-source Android apps from the F-Droid catalogue to data/. Run after add_open_apps.py; running it again replaces what it added.

  python3 tools/add_more_apps.py <folder> <project dir>

more_apps.json lists the apps: repository, commit, name, category, summary, licence, and the paths of their store screenshots.
<folder> holds one folder per repository, named owner__repo: the screenshots as 00.png, 01.png, ... and the licence as LICENSE.src.
Pictures that are blank, broken or repeated are left out.
"""
import hashlib, json, re, shutil, sys, zlib
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).parent))
from add_landing_pages import look
from add_open_apps import W, flat
from extract_screens import measure
from square_corners import fix

src, proj = Path(sys.argv[1]), Path(sys.argv[2])


def shoot(job):
    code, folder = job
    got, seen = [], []
    for f in sorted(folder.glob("[0-9][0-9].*")):
        try:
            im = flat(f)
            a = look(f)
        except Exception:
            continue
        r = im.height / im.width
        if im.width < 240 or not .4 < r < 2.7 or a.std(axis=(0, 1)).max() < 4 or any((np.abs(a - b).max(2) > 20).mean() < .02 for b in seen):
            continue
        seen.append(a)
        w = W if r > 1 else 780
        im = im.resize((w, round(w * r)), Image.LANCZOS)
        a = np.asarray(im).copy()
        if r > 1.6 and fix(a):
            im = Image.fromarray(a)
        im.save(proj / f"data/screens/{code}-{len(got)}.webp", quality=80, method=4)
        got.append((im.size, measure(a)))
    return code, got


def main():
    d = proj / "data"
    cat, measures = json.loads((d / "catalog.json").read_text()), json.loads((d / "measures.json").read_text())
    for c in cat["clips"]:
        if c.get("lib") == "fdroid":
            for i in range(len(c["screens"])):
                measures.pop(f"{c['code']}-{i}", None)
                (d / f"screens/{c['code']}-{i}.webp").unlink(missing_ok=True)
    gone = {c["app"] for c in cat["clips"] if c.get("lib") == "fdroid"}
    cat["clips"] = [c for c in cat["clips"] if c["app"] not in gone]
    cat["apps"] = [a for a in cat["apps"] if a["id"] not in gone]
    texts = d / "licenses/more-apps"
    shutil.rmtree(texts, ignore_errors=True)
    texts.mkdir(parents=True)
    todo = json.loads((Path(__file__).parent / "more_apps.json").read_text())
    for t in todo:
        t["code"] = "7%09d" % (zlib.crc32(t["repo"].lower().encode()) % 10**9)
        t["dir"] = src / t["repo"].lower().replace("/", "__")
    with Pool() as pool:
        done = dict(pool.imap_unordered(shoot, [(t["code"], t["dir"]) for t in todo], chunksize=4))
    ids, codes, notes, n, none = {a["id"] for a in cat["apps"]}, {c["code"] for c in cat["clips"]}, [], 0, []
    for t in todo:
        got, code = done[t["code"]], t["code"]
        if not got or code in codes:
            none.append(t["repo"])
            continue
        aid = "open-" + (re.sub(r"[^a-z0-9]+", "-", t["name"].lower()).strip("-") or code)
        aid += f"-{t['repo'].split('/')[0].lower()}" if aid in ids else ""
        ids.add(aid)
        codes.add(code)
        first, url = got[0][1], f"https://github.com/{t['repo']}"
        cat["apps"].append({"id": aid, "name": t["name"], "kind": "apps", "category": t["category"], "intro": t["about"], "store": url, "clips": 1, "screens": len(got),
                            "tint": first["accents"][0] if first["accents"] else first["palette"][0][0]})
        cat["clips"].append({"code": code, "app": aid, "title": f"{t['name']} screens", "desc": t["about"], "tags": {}, "date": "", "device": "android", "cover": 0, "lib": "fdroid", "license": t["license"],
                             "source": url, "screens": [[*s, 0, int(m["dark"])] for s, m in got]})
        for i, (_, m) in enumerate(got):
            measures[f"{code}-{i}"] = m
        n += len(got)
        lic = t["dir"] / "LICENSE.src"
        text = lic.read_text(errors="replace") if lic.exists() else ""
        f = f"{t['license']}-{hashlib.md5(' '.join(text.split()).encode()).hexdigest()[:8]}.txt" if len(text) > 200 else ""
        if f:
            (texts / f).write_text(text)
        notes.append(f"| {t['name'].replace('|', '/')} | {url} | {t['license']} | {f or 'see the repository'} |")
    (d / "licenses/more-apps.md").write_text("# Open-source apps from the F-Droid catalogue\n\nThe licence texts are in `more-apps/`.\n\n| App | Code | Licence | Text |\n| --- | --- | --- | --- |\n" + "\n".join(notes) + "\n")
    for k, v in (("catalog", cat), ("measures", measures)):
        (d / f"{k}.json").write_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")))
    print(len(notes), "apps,", n, "screens; nothing usable:", none)


if __name__ == "__main__":
    main()
