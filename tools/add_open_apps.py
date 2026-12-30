#!/usr/bin/env python3
"""Add real screens of open-source phone apps to data/. Run after build_catalog.py; running it again replaces what it added.

  python3 tools/add_open_apps.py <folder of clones> <project dir>

The apps are listed in open_apps.json. <folder> holds one clone per repository, named owner__repo. The screens are the ones each
project publishes for its own store page, as they are: pictures with a caption or a drawn phone around them are not used.
"""
import fnmatch, json, re, shutil, subprocess, sys, zlib
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).parent))
from extract_screens import measure
from square_corners import fix
from add_landing_pages import distinct

src, proj = Path(sys.argv[1]), Path(sys.argv[2])
W, MOST = 390, 16
SPDX = [("Eclipse Public License - v 1.0", "EPL-1.0"), ("Eclipse Public License - v 2.0", "EPL-2.0"), ("BSD 3-Clause", "BSD-3-Clause"), ("AFFERO", "AGPL-3.0"), ("LESSER GENERAL", "LGPL-3.0"), ("GENERAL PUBLIC LICENSE Version 2", "GPL-2.0"), ("GENERAL PUBLIC LICENSE", "GPL-3.0"), ("Mozilla", "MPL-2.0"), ("Apache", "Apache-2.0"), ("Permission is hereby granted, free of charge", "MIT")]


def folder(repo):
    want = repo.replace("/", "__").lower()
    return next(p for p in src.iterdir() if p.name.lower() == want)


def licence(p):
    names = subprocess.run(["git", "-C", p, "ls-tree", "-r", "--name-only", "HEAD"], capture_output=True, text=True, check=True).stdout.split("\n")
    f = min((n for n in names if re.match(r"(LICENSES/)?(licen[sc]e|copying|apache-2)[^/]*$", n, re.I)), key=len)
    text = subprocess.run(["git", "-C", p, "show", f"HEAD:{f}"], capture_output=True, text=True, check=True).stdout
    if len(text) < 100:  # a link to the real file
        text = subprocess.run(["git", "-C", p, "show", f"HEAD:{text.strip()}"], capture_output=True, text=True, check=True).stdout
    flat = " ".join(text.split())[:1500]
    found = next((k for w, k in SPDX if w in flat), None)
    assert found, (p, f, flat[:200])
    return found, text


def natural(p):
    return [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", str(p).lower())]


def flat(path):
    im = Image.open(path)
    if im.mode != "RGB":
        im = im.convert("RGBA")
        im = im.crop(im.getchannel("A").point(lambda v: 255 * (v > 128)).getbbox())
        ground = Image.new("RGBA", im.size, "black")
        ground.alpha_composite(im)
        im = ground.convert("RGB")
    return im


def shoot(job):
    path, id_ = job
    im = flat(path)
    im = im.resize((W, round(W * im.height / im.width)), Image.LANCZOS)
    a = np.asarray(im).copy()
    if fix(a):
        im = Image.fromarray(a)
    im.save(proj / f"data/screens/{id_}.webp", quality=82, method=4)
    return id_, im.size, measure(a)


def shots(p, pattern):
    fs = [f for f in p.rglob("*") if f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") and ".git" not in f.parts]
    rel = lambda f: str(f.relative_to(p))
    if pattern:
        fs = [f for f in fs if fnmatch.fnmatch(rel(f), pattern)]
    else:
        fs = [f for f in fs if re.search(r"/(en-US|en)/.*phone-?screenshots/", "/" + rel(f), re.I)]
    fs = [f for f in fs if 1.6 < (lambda s: s[1] / s[0])(Image.open(f).size) < 2.4]
    return distinct(sorted(fs, key=natural))[:MOST]


def main():
    d = proj / "data"
    cat, measures = json.loads((d / "catalog.json").read_text()), json.loads((d / "measures.json").read_text())
    for c in cat["clips"]:
        if c.get("lib") == "openapps":
            for i in range(len(c["screens"])):
                measures.pop(f"{c['code']}-{i}", None)
                (d / f"screens/{c['code']}-{i}.webp").unlink(missing_ok=True)
    cat["clips"] = [c for c in cat["clips"] if c.get("lib") != "openapps"]
    cat["apps"] = [a for a in cat["apps"] if not a["id"].startswith("open-")]
    out = d / "licenses/apps"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    todo, jobs = [], []
    for device, apps in json.loads((Path(__file__).parent / "open_apps.json").read_text()).items():
        for repo, (name, category, about, *pattern) in apps.items():
            p = folder(repo)
            lic, text = licence(p)
            aid = "open-" + re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
            code = "8%09d" % (zlib.crc32(repo.lower().encode()) % 10**9)
            fs = shots(p, pattern[0] if pattern else None)
            assert len(fs) > 1, (repo, fs)
            (out / f"{aid[5:]}.txt").write_text(f"{name}, https://github.com/{repo}\n\n{text}")
            todo.append((device, repo, name, category, about, lic, aid, code, len(fs)))
            jobs += [(f, f"{code}-{n}") for n, f in enumerate(fs)]
    assert len({t[7] for t in todo} | {c["code"] for c in cat["clips"]}) == len(todo) + len(cat["clips"])
    with Pool() as pool:
        done = {i: (s, m) for i, s, m in pool.map(shoot, jobs, chunksize=4)}
    for device, repo, name, category, about, lic, aid, code, n in todo:
        got = [done[f"{code}-{i}"] for i in range(n)]
        first = got[0][1]
        cat["apps"].append({"id": aid, "name": name, "kind": "apps", "category": category, "intro": about, "store": f"https://github.com/{repo}", "clips": 1, "screens": n,
                            "tint": first["accents"][0] if first["accents"] else first["palette"][0][0]})
        cat["clips"].append({"code": code, "app": aid, "title": f"{name} screens", "desc": about, "tags": {}, "date": "", "device": device, "cover": 0, "lib": "openapps", "license": lic,
                             "source": f"https://github.com/{repo}", "screens": [[*s, 0, int(m["dark"])] for s, m in got]})
        for i, (_, m) in enumerate(got):
            measures[f"{code}-{i}"] = m
    for n, v in (("catalog", cat), ("measures", measures)):
        (d / f"{n}.json").write_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")))
    print(len(todo), "apps,", len(jobs), "screens", {t[5] for t in todo})


if __name__ == "__main__":
    main()
