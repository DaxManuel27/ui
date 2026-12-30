#!/usr/bin/env python3
"""Join the Open UI index with the extracted screens into data/catalog.json and data/measures.json.

  python3 tools/build_catalog.py <open-ui checkout> <extract dir> <project dir>
"""
import json, re, shutil, sys
from collections import defaultdict
from pathlib import Path
from PIL import Image

src, ext, proj = map(Path, sys.argv[1:4])
SECTIONS = {"shots": "apps", "appsites": "sites", "motion": "motion"}
load = lambda n: json.loads((src / "library/index" / f"{n}.json").read_text())


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "app"


def device(kind, r):
    """Open UI covers iPhone, Apple Watch and websites opened on a phone. Brand motion has no device."""
    if kind != "apps":
        return "web" if kind == "sites" else ""
    return "watch" if r["fields"].get("is it a Watch?") is True else "iphone"


def tint(path):
    """The colour an app icon is remembered by: its most common saturated colour, else its ground."""
    im = Image.open(path).convert("RGBA").resize((64, 64))
    bg = Image.new("RGBA", im.size, "white")
    bg.alpha_composite(im)
    px = [p[:3] for p in bg.getdata()]
    groups = defaultdict(list)
    for p in px:
        groups[tuple(c // 28 for c in p)].append(p)
    ranked = sorted(groups.values(), key=len, reverse=True)
    mean = lambda g: tuple(round(sum(c[i] for c in g) / len(g)) for i in range(3))
    for g in ranked[:10]:
        c = mean(g)
        if (max(c) - min(c)) / max(1, max(c)) > .35 and max(c) > 70 and len(g) > 120:
            return "#%02X%02X%02X" % c
    return "#%02X%02X%02X" % mean(ranked[0])


icons = {a["app"]: a for a in load("apps")}
(proj / "data/icons").mkdir(parents=True, exist_ok=True)
shutil.rmtree(proj / "data/screens", ignore_errors=True)  # rebuilt below from the extract
(proj / "data/screens").mkdir(parents=True)
apps, clips, measures = {}, [], {}
unquote = lambda v: (v or "").strip('"')
for section, kind in SECTIONS.items():
    for r in load(section):
        m = ext / "meta" / f"{r['reference_code']}.json"
        if not m.exists():
            continue
        meta = json.loads(m.read_text())
        # drop frames caught mid-transition with nothing on them but the status bar
        kept = [i for i, x in enumerate(meta["screens"]) if x["ink"] >= .006] or [0]
        meta["screens"] = [meta["screens"][i] for i in kept]
        for n, i in enumerate(kept):
            shutil.copyfile(ext / "screens" / f"{r['reference_code']}-{i}.webp", proj / "data/screens" / f"{r['reference_code']}-{n}.webp")
        key = f"{kind}:{r['app']}"
        if key not in apps:
            a = icons.get(r["app"])
            entry = {"id": f"{kind}-{slug(r['app'])}", "name": r["app"], "kind": kind,
                     "category": (a or {}).get("Category") or r.get("Category") or "",
                     "intro": (a or {}).get("fields", {}).get("Intro", ""),
                     "store": unquote((a or {}).get("fields", {}).get("App Store Link")), "clips": 0, "screens": 0}
            while any(x["id"] == entry["id"] for x in apps.values()):
                entry["id"] += "-2"
            if a and a["media"]:
                f = src / "library" / a["media"][0]["file"]
                Image.open(f).convert("RGBA").resize((128, 128), Image.LANCZOS).save(proj / "data/icons" / f"{entry['id']}.webp", quality=86)
                entry["icon"] = True
                entry["tint"] = tint(f)
            apps[key] = entry
        app = apps[key]
        g = r.get("interaction_groups") or {}
        code = r["reference_code"]
        clips.append({
            "code": code, "app": app["id"], "title": r["title"],
            "desc": r["fields"].get("Long Description") or r["fields"].get("Meta Description") or "",
            "tags": {k: g[k] for k in ("Patterns", "Elements", "Gestures", "Effects") if g.get(k)} or ({"Patterns": r["motion_tags"]} if r.get("motion_tags") else {}),
            "video": next(x["file"] for x in r["media"] if x["file"].endswith(".mp4")),
            "date": (r["fields"].get("Upload Date") or "")[:10],
            "phone": meta["phone"],
            "device": device(kind, r),
            # the fullest frame stands for the recording on app cards
            "cover": max(range(len(meta["screens"])), key=lambda i: min(meta["screens"][i]["ink"], .2)),
            "screens": [[s["w"], s["h"], s["t"], int(s["dark"])] for s in meta["screens"]],
        })
        app["clips"] += 1
        app["screens"] += len(meta["screens"])
        for i, s in enumerate(meta["screens"]):
            measures[f"{code}-{i}"] = {k: s[k] for k in ("palette", "accents", "dark", "ink", "blocks", "gap")}
for a in apps.values():
    if "tint" not in a:
        own = [measures[f"{c['code']}-{i}"] for c in clips if c["app"] == a["id"] for i in range(len(c["screens"]))]
        acc = [x for m in own for x in m["accents"]]
        a["tint"] = max(set(acc), key=acc.count) if acc else own[0]["palette"][0][0]
order = sorted(apps.values(), key=lambda a: (-a["screens"], a["name"].lower()))
dump = lambda p, v: (proj / "data" / p).write_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")))
dump("catalog.json", {"source": "https://github.com/21ar/open-ui", "apps": order, "clips": clips})
dump("measures.json", measures)
print(len(order), "apps,", len(clips), "clips,", len(measures), "screens")
