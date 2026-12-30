#!/usr/bin/env python3
"""Add more openly licensed websites to data/. Run after add_landing_pages.py; running it again replaces what it added.

  python3 tools/add_more_sites.py <folder of screenshots> <project dir>

more_sites.json lists the sites: name, category, repository, folder, licence and screenshots. The screenshots are 1440 x 900, taken from each
repository's own files with tools/shoot_sites.mjs. Pictures that are blank or repeated are left out.
"""
import hashlib, json, re, shutil, sys, zlib
from multiprocessing import Pool
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from add_landing_pages import distinct, look, shoot

src, proj = Path(sys.argv[1]), Path(sys.argv[2])


def main():
    d = proj / "data"
    cat, measures = json.loads((d / "catalog.json").read_text()), json.loads((d / "measures.json").read_text())
    listed = json.loads((Path(__file__).parent / "more_sites.json").read_text())
    libs, todo = listed["libraries"], listed["sites"]
    mine = set(libs) | {"sites"}
    for c in cat["clips"]:
        if c.get("lib") in mine:
            for i in range(len(c["screens"])):
                measures.pop(f"{c['code']}-{i}", None)
                (d / f"screens/{c['code']}-{i}.webp").unlink(missing_ok=True)
    gone = {c["app"] for c in cat["clips"] if c.get("lib") in mine}
    cat["clips"], cat["apps"] = [c for c in cat["clips"] if c["app"] not in gone], [a for a in cat["apps"] if a["id"] not in gone]
    for t in todo:
        t["code"] = "6%09d" % (zlib.crc32(t["id"].encode()) % 10**9)
    with Pool() as pool:
        for t, kept in zip(todo, pool.map(distinct, [[src / f"{t['id']}-{n}.jpg" for n in t["shots"]] for t in todo], chunksize=4)):
            t["kept"] = kept
        jobs = [(f, f"{t['code']}-{n}") for t in todo for n, f in enumerate(t["kept"])]
        done = {i: (s, m) for i, s, m in pool.map(shoot, jobs, chunksize=4)}
    texts = d / "licenses/more-sites"
    shutil.rmtree(texts, ignore_errors=True)
    texts.mkdir(parents=True)
    ids, codes, notes = {a["id"] for a in cat["apps"]}, {c["code"] for c in cat["clips"]}, []
    for t in todo:
        got = [done[f"{t['code']}-{n}"] for n in range(len(t["kept"]))]
        assert got and t["code"] not in codes, t["id"]
        codes.add(t["code"])
        slug = aid = "landing-" + (re.sub(r"[^a-z0-9]+", "-", t["name"].lower()).strip("-") or t["code"])
        for n in range(2, 99):
            if aid not in ids:
                break
            aid = f"{slug}-{n}"
        ids.add(aid)
        url, first = f"https://github.com/{t['repo']}" + (f"/tree/HEAD/{t['path']}" if t["path"] else ""), got[0][1]
        cat["apps"].append({"id": aid, "name": t["name"], "kind": "landing", "category": t["category"], "intro": t["about"], "store": t["live"] or url, "clips": 1, "screens": len(got),
                            "tint": first["accents"][0] if first["accents"] else first["palette"][0][0]})
        cat["clips"].append({"code": t["code"], "app": aid, "title": f"{t['name']} website", "desc": t["about"], "tags": {"Style": t["styles"]} if t["styles"] else {}, "date": "", "device": "desktop", "cover": 0, "lib": t["lib"],
                             "license": t["license"], "source": url, "screens": [[*s, 0, int(m["dark"])] for s, m in got]})
        for i, (_, m) in enumerate(got):
            measures[f"{t['code']}-{i}"] = m
        text = t["licenseText"]
        f = f"{t['license']}-{hashlib.md5(' '.join(text.split()).encode()).hexdigest()[:8]}.txt"
        (texts / f).write_text(text)
        notes.append(f"| {t['name'].replace('|', '/')} | {url} | {t['license']} | {f} |")
    cat["libraries"].update(libs)
    (d / "licenses/more-sites.md").write_text("# Openly licensed websites\n\nThe licence texts are in `more-sites/`.\n\n| Site | Code | Licence | Text |\n| --- | --- | --- | --- |\n" + "\n".join(notes) + "\n")
    for k, v in (("catalog", cat), ("measures", measures)):
        (d / f"{k}.json").write_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")))
    print(len(notes), "sites,", len(jobs), "screens")


if __name__ == "__main__":
    main()
