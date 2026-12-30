#!/usr/bin/env python3
"""Add desktop landing pages from five MIT licensed libraries to data/. Run after build_catalog.py, which starts afresh.

  python3 tools/add_landing_pages.py <folder> <project dir>

<folder> holds:
  openlanding.page/   git clone https://github.com/Famanias/openlanding.page
  ln/                 git clone https://github.com/ln-dev7/landing-pages, plus ln.json (www/projects.js as JSON)
  landing-page-atlas/ git clone https://github.com/vezeqs/landing-page-atlas
  instalanding.ai/    git clone https://github.com/RayVelez27/instalanding.ai
  claude-directory/   git clone https://github.com/pulkitxm/claude-directory
  desk/               atlas-<folder>-<n>.png from tools/shoot_pages.mjs, and
                      olp-<slug>-<n>.jpg from tools/shoot_openlanding.mjs, and
                      insta-<slug>-<n>.jpg and cdir-<folder>-<n>.jpg from tools/shoot_static.mjs
"""
import html, json, re, shutil, sys, zlib
from datetime import datetime
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).parent))
from extract_screens import measure

src, proj = Path(sys.argv[1]), Path(sys.argv[2])
W = 1440
LIBS = {
    "openlanding": {"name": "OpenLandingPage", "url": "https://github.com/Famanias/openlanding.page", "author": "Famanias", "license": "MIT"},
    "lndev": {"name": "Shadcn Pages Free", "url": "https://github.com/ln-dev7/landing-pages", "author": "LN", "license": "MIT"},
    "atlas": {"name": "Landing Page Atlas", "url": "https://github.com/vezeqs/landing-page-atlas", "author": "vezeqs", "license": "MIT"},
    "insta": {"name": "InstaLanding.ai", "url": "https://github.com/RayVelez27/instalanding.ai", "author": "Ray Velez", "license": "MIT"},
    "cdir": {"name": "Claude Directory", "url": "https://github.com/pulkitxm/claude-directory", "author": "Pulkit", "license": "MIT"},
}
FOLDER = {"openlanding": "openlanding.page", "lndev": "ln", "atlas": "landing-page-atlas", "insta": "instalanding.ai", "cdir": "claude-directory"}
# About real products or real businesses, or the preview shows a backdrop or the author's own desktop
SKIP = {"noiseclub", "warpwander", "ctrlroom", "laalamosa", "axios", "tally", "synapxe", "xibalba"}
CATEGORY = {"ai": "AI", "saas": "SaaS", "commerce": "Store", "3d": "3D & immersive", "threejs": "3D & immersive", "gradient": "3D & immersive", "editorial": "Editorial", "marketing": "Marketing", "studio": "Studio & agency",
            "portfolio": "Portfolio", "app": "App", "deck": "SaaS", "hospitality": "Food & hospitality", "food": "Food & hospitality", "minimalistic": "Store", "brutalist": "Studio & agency",
            "interface": "SaaS", "luxury": "Luxury", "print": "Culture & events", "night": "Culture & events", "minimal": "Store", "industrial": "Store", "sport": "Sport & clubs", "civic": "Public services", "maritime": "Public services"}
STYLE = {"editorial": "Editorial", "3d": "3D", "threejs": "3D", "minimalistic": "Minimal", "minimal": "Minimal", "gradient": "Gradient", "glass": "Glass", "brutalist": "Brutalist", "luxury": "Luxury", "print": "Print",
         "industrial": "Industrial", "playful": "Playful", "immersive": "Immersive", "interface": "Technical"}
LN_CAT = {**dict.fromkeys("argot wren knot tally redline murmur nightshift".split(), "AI"), **dict.fromkeys("larder keel lapse tock hum folio plumb vesper tenth kudo mesa".split(), "SaaS"),
          **dict.fromkeys("sundaze crux".split(), "Sport & clubs"), **dict.fromkeys("oddpress offcut".split(), "Store"), "maree": "Food & hospitality", **dict.fromkeys("passeline ficelle aparte ecrin".split(), "App")}

# InstaLanding.ai: a lone button, and a page built around another site's buttons
INSTA_SKIP = {"canvas-fire-button", "buttonzilla-glass-console-page"}
INSTA_CAT = [(r"private equity|venture", "SaaS"), (r"food|dessert", "Food & hospitality"), (r"conferences|art events|creative-tech events|event and experience|galleries", "Culture & events"), (r"fitness|sports", "Sport & clubs"),
             (r"game stud|indie games", "Culture & events"), (r"skincare|apparel|consumer electronics|hardware and gadgets|hardware and audio|wearable launches", "Store"), (r"apartment|automotive|space and", "3D & immersive"),
             (r"product studios|architecture|portfolios|agencies", "Studio & agency"), (r"apps\b", "App"), (r"\bAI\b|LLM|agent|RAG", "AI"), (r"", "SaaS")]
INSTA_STYLE = {"editorial": "Editorial", "3d": "3D", "css-3d": "3D", "3d-css": "3D", "3d-canvas": "3D", "three-js": "3D", "three.js": "3D", "isometric": "3D", "low-poly": "3D", "minimal": "Minimal", "swiss": "Minimal",
               "mesh-gradient": "Gradient", "soft-gradients": "Gradient", "neon-gradient": "Gradient", "sunset-gradient": "Gradient", "spectrum-gradient": "Gradient", "iridescent": "Gradient", "glassmorphism": "Glass", "glass": "Glass",
               "liquid-glass": "Glass", "frosted": "Glass", "brutalist": "Brutalist", "neo-brutalist": "Brutalist", "luxury": "Luxury", "premium": "Luxury", "risograph": "Print", "halftone": "Print", "collage": "Print", "poster": "Print",
               "manga": "Print", "industrial": "Industrial", "hardware": "Industrial", "skeuomorphic": "Industrial", "playful": "Playful", "webgl": "Immersive", "scroll-story": "Immersive", "technical": "Technical", "monospace": "Technical",
               "hud": "Technical", "fui": "Technical", "terminal": "Technical"}
# Claude Directory ships grey and coloured blobs where photos were, so only the pages that hardly need any
CDIR = {**dict.fromkeys("aegis-console-h39 gridframe-precision-h74 lumen-launch-h44 paper-circuit-agentic-saas-h16 ember-quietude-h26".split(), "SaaS"),
        **dict.fromkeys("amber-foundry-h9 halcyon-mesh-h56 voltline-automation-h60 astral-veil-h6".split(), "AI"),
        **dict.fromkeys("axis-quotient-h30 gridwright-h48 lumen-vector-h92 spectral-orbit-novascale-h17".split(), "Studio & agency"),
        **dict.fromkeys("voltline-resume-h53 solstice-craft-studio-h41 voltframe-dev-h29 inkpress-atelier-h46 voltmark-engineer-terminal-h24".split(), "Portfolio"),
        **dict.fromkeys("orbital-frequency-summit-h22 archway-summit-h21".split(), "Culture & events")}
CDIR_BLOB = {"cdir-gridframe-precision-h74-1", "cdir-astral-veil-h6-4", "cdir-orbital-frequency-summit-h22-4"}


def fit(paths):
    """The sharpest of the previews that is shaped like a laptop window."""
    best = None
    for p in paths:
        try:
            w, h = Image.open(p).size
        except Exception:
            continue
        if 1.3 < w / h < 2.1 and (best is None or min(w, W) > best[0]):
            best = (min(w, W), p)
    return best and best[1]


def pages():
    root = src / "openlanding.page"
    ts = (root / "src/app/(index)/data/templates.ts").read_text().replace("{ slug:", "{\n slug:").replace("{slug:", "{\n slug:")
    parts = re.split(r'\n *"?slug"?: "([^"]+)",\s', ts)
    for slug, body in zip(parts[1::2], parts[2::2]):
        body = body[:2500].split("promptMarkdown")[0]
        one = lambda k: json.loads('"%s"' % (re.search(r"\b" + k + r'"?:\s*"((?:[^"\\]|\\.)*)"', body) or ["", ""])[1])
        cats = re.findall(r'"([^"]+)"', (re.search(r'\bcategories"?:\s*\[([^\]]*)\]', body) or ["", ""])[1]) or [one("category")]
        if slug in SKIP or one("category") == "hero-background":
            continue
        pub = root / "public"
        yield {"lib": "openlanding", "slug": slug, "name": one("title"), "cat": CATEGORY[one("category")], "topic": one("industry"), "styles": [STYLE[c] for c in cats if c in STYLE], "desc": one("description"), "date": one("createdAt"),
               "live": f"https://www.openlanding.page/templates/{slug}", "code": f"{LIBS['openlanding']['url']}/tree/master/src/app/({slug})",
               "shots": [fit([pub / f"gallery/{slug}.webp", pub / one("previewImage").lstrip("/"), pub / f"templates/{slug}/preview-1600.webp"]),
                         *sorted((src / "desk").glob(f"olp-{slug}-[0-9].jpg"))]}
    for p in json.loads((src / "ln.json").read_text()):
        yield {"lib": "lndev", "slug": p["slug"], "name": p["name"], "cat": LN_CAT.get(p["slug"], "3D & immersive"), "topic": p["category"], "styles": [STYLE[p["group"]]], "desc": f"{p['short']} {p['description']}", "date": "",
               "live": p["url"], "code": f"{LIBS['lndev']['url']}/tree/master/landing-pages/{p['slug']}", "shots": [src / "ln/www" / p["image"].split("?")[0]]}
    root = src / "landing-page-atlas"
    for folder, name, cat, tags in re.findall(r'folder: "([^"]+)", title: "([^"]+)", cat: "([^"]+)", tags: "([^"]+)"', (root / "script.js").read_text()):
        about = re.search(r'name="description" content="([^"]*)"', (root / f"designs/{folder}/index.html").read_text())
        yield {"lib": "atlas", "slug": folder, "name": html.unescape(name), "cat": CATEGORY[cat], "topic": html.unescape(tags.split(" · ")[1]), "styles": [STYLE[cat]] if cat in STYLE else [], "desc": html.unescape(about[1]) if about else "", "date": "",
               "live": f"https://vezeqs.github.io/landing-page-atlas/designs/{folder}/", "code": f"{LIBS['atlas']['url']}/tree/main/designs/{folder}",
               "shots": sorted((src / "desk").glob(f"atlas-{folder}-*.png"), key=lambda f: int(f.stem.rsplit("-", 1)[1]))}
    root, num = src / "instalanding.ai", lambda f: int(f.stem.rsplit("-", 1)[1])
    for p in json.loads((root / "index.json").read_text())["pages"]:
        slug = p["slug"]
        if slug in INSTA_SKIP:
            continue
        yield {"lib": "insta", "slug": slug, "name": re.sub(r"( Landing)?( Page)?( V2)?$", "", p["title"]), "cat": next(c for k, c in INSTA_CAT if re.search(k, p["bestFor"][0])), "topic": p["bestFor"][0][0].upper() + p["bestFor"][0][1:],
               "styles": list(dict.fromkeys(INSTA_STYLE[t] for t in p["style"] if t in INSTA_STYLE)), "desc": p["description"].rstrip(".") + ".", "date": datetime.strptime(p["added"], "%b %d, %Y").strftime("%Y-%m-%d"),
               "live": p["liveDemo"], "code": f"{LIBS['insta']['url']}/tree/main/pages/{slug}", "shots": sorted((src / "desk").glob(f"insta-{slug}-[0-9].jpg"), key=num)}
    root = src / "claude-directory"
    for slug, cat in CDIR.items():
        d = next(root.glob(f"*/{slug}"))
        name, about = (root / d / "README.md").read_text().split("\n")[0].lstrip("# ").split(" : ")
        code = f"{LIBS['cdir']['url']}/tree/main/{d.parent.name}/{slug}"
        yield {"lib": "cdir", "slug": slug, "name": name, "cat": cat, "topic": re.sub(r" Landing Page$", "", about), "styles": [], "desc": f"{about}.", "date": "", "live": code, "code": code,
               "shots": sorted((f for f in (src / "desk").glob(f"cdir-{slug}-[0-9].jpg") if f.stem not in CDIR_BLOB), key=num)}


def look(path):
    im = Image.open(path).convert("RGB")
    return np.asarray(im.resize((72, 45), Image.BILINEAR)).astype(int)


def distinct(paths):
    """Drop a picture that is nearly empty or nearly the same as one before it: pinned sections hold still while the page scrolls."""
    kept, seen = [], []
    for p in paths:
        a = look(p)
        if kept and (a.std(axis=(0, 1)).max() < 6 or any((np.abs(a - b).max(2) > 24).mean() < .06 for b in seen)):
            continue
        kept.append(p)
        seen.append(a)
    return kept


def shoot(job):
    path, id_ = job
    im = Image.open(path).convert("RGB")
    if im.width > W:
        im = im.resize((W, round(W * im.height / im.width)), Image.LANCZOS)
    im.save(proj / f"data/screens/{id_}.webp", quality=80, method=4)
    m = measure(np.asarray(im))
    m["gap"] = m["gap"] and round(m["gap"] * W / 393)  # measure() counts in phone points
    return id_, im.size, m


def main():
    d = proj / "data"
    cat, measures = json.loads((d / "catalog.json").read_text()), json.loads((d / "measures.json").read_text())
    for c in cat["clips"]:
        if c["device"] == "desktop":
            for i in range(len(c["screens"])):
                measures.pop(f"{c['code']}-{i}", None)
                (d / f"screens/{c['code']}-{i}.webp").unlink(missing_ok=True)
    cat["apps"] = [a for a in cat["apps"] if a["kind"] != "landing"]
    cat["clips"] = [c for c in cat["clips"] if c["device"] != "desktop"]
    todo = []
    for p in pages():
        assert p["shots"] and all(p["shots"]), p["slug"]
        p["id"] = "9%010d" % zlib.crc32(f"{p['lib']}/{p['slug']}".encode())  # stays the same when the library grows
        todo.append(p)
    todo.sort(key=lambda p: p["lib"] != "insta")  # this order is the Featured order
    assert len({p["id"] for p in todo} | {c["code"] for c in cat["clips"]}) == len(todo) + len(cat["clips"])
    with Pool() as pool:
        for p, kept in zip(todo, pool.map(distinct, [p["shots"] for p in todo], chunksize=4)):
            p["shots"] = kept
        jobs = [(s, f"{p['id']}-{n}") for p in todo for n, s in enumerate(p["shots"])]
        done = {i: (size, m) for i, size, m in pool.map(shoot, jobs, chunksize=4)}
    apps, clips, taken = [], [], set()
    for p in todo:
        size = [done[f"{p['id']}-{n}"] for n in range(len(p["shots"]))]
        aid = "landing-" + (re.sub(r"[^a-z0-9]+", "-", p["slug"].lower()).strip("-"))
        aid += f"-{p['lib']}" if aid in taken else ""
        taken.add(aid)
        first = size[0][1]
        apps.append({"id": aid, "name": p["name"], "kind": "landing", "category": p["cat"], "intro": p["desc"], "store": p["live"], "clips": 1, "screens": len(size),
                     "tint": first["accents"][0] if first["accents"] else first["palette"][0][0]})
        clips.append({"code": p["id"], "app": aid, "title": f"{p['name']} landing page", "desc": p["desc"], "tags": {"Style": p["styles"], "Topic": [p["topic"]]} if p["styles"] else {"Topic": [p["topic"]]},
                      "date": p["date"], "device": "desktop", "cover": 0, "lib": p["lib"], "source": p["code"], "screens": [[*s, 0, int(m["dark"])] for s, m in size]})
        for n, (_, m) in enumerate(size):
            measures[f"{p['id']}-{n}"] = m
    cat["libraries"] = LIBS
    cat["apps"] += apps
    cat["clips"] += clips
    (d / "licenses").mkdir(exist_ok=True)
    for k, f in FOLDER.items():
        shutil.copyfile(src / f / "LICENSE", d / "licenses" / f"{k}.txt")
    shutil.copyfile(src / "claude-directory/THIRD_PARTY_NOTICES.md", d / "licenses/cdir-notices.md")
    notes = [f"- {p['title']}: {c['label']}, {c['href']}. {c['note']}" for p in json.loads((src / "instalanding.ai/index.json").read_text())["pages"] for c in p["credits"]]
    (d / "licenses/insta-credits.md").write_text("# Credits given by the InstaLanding.ai pages\n\n" + "\n".join(notes) + "\n")
    for f in (src / "ln/landing-pages").glob("*/PHOTO-CREDITS.md"):
        shutil.copyfile(f, d / "licenses" / f"lndev-{f.parent.name}-photos.md")
    for n, v in (("catalog", cat), ("measures", measures)):
        (d / f"{n}.json").write_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")))
    print(len(apps), "landing pages,", len(jobs), "screens")


if __name__ == "__main__":
    main()
