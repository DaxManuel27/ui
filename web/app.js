// Open UI Studio browser. Served by server/web.mjs it shares the selection with
// the MCP server. Hosted elsewhere (HOSTED) it keeps the selection in this
// browser and hands it over as text.
const $ = s => document.querySelector(s);
const HOSTED = !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "style") for (const [p, x] of Object.entries(v)) e.style.setProperty(p, x);
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
};
// Icons: Lucide (ISC), see server/figma/icons.LICENSE
const ICONS = {"search": "<path d='m21 21-4.34-4.34'/><circle cx='11' cy='11' r='8'/>", "bookmark": "<path d='M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z'/>", "sun": "<circle cx='12' cy='12' r='4'/><path d='M12 2v2'/><path d='M12 20v2'/><path d='m4.93 4.93 1.41 1.41'/><path d='m17.66 17.66 1.41 1.41'/><path d='M2 12h2'/><path d='M20 12h2'/><path d='m6.34 17.66-1.41 1.41'/><path d='m19.07 4.93-1.41 1.41'/>", "moon": "<path d='M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401'/>", "x": "<path d='M18 6 6 18'/><path d='m6 6 12 12'/>", "chevron-down": "<path d='m6 9 6 6 6-6'/>", "chevron-left": "<path d='m15 18-6-6 6-6'/>", "chevron-right": "<path d='m9 18 6-6-6-6'/>", "arrow-left": "<path d='m12 19-7-7 7-7'/><path d='M19 12H5'/>", "arrow-right": "<path d='M5 12h14'/><path d='m12 5 7 7-7 7'/>", "check": "<path d='M20 6 9 17l-5-5'/>"};
const ico = n => { const i = h("i", { "aria-hidden": "true" }); i.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[n]}</svg>`; return i; };
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;

const DEVICES = [["iphone", "iPhone"], ["android", "Android"], ["watch", "Apple Watch"], ["web", "Mobile Web"], ["desktop", "Desktop"], ["", "Brand Motion"]];
const GROUPS = [["cat", "Categories"], ["Patterns", "Patterns"], ["Elements", "UI Elements"], ["Gestures", "Gestures"], ["Style", "Style"]];
const NOUN = { iphone: "app", android: "app", watch: "app", web: "site", desktop: "page", "": "brand" };
const SORTS = [["most", "Most Screens"], ["top", "Featured"], ["latest", "Latest"], ["az", "A–Z"]];
const DULL = new Set(["Button", "Text", "Icon", "Illustration", "Logo", "Intro"]); // true of nearly every screen

let clips, appById, clipByCode, libraries = {}, sheets = null;
let lib = new Map(); // device -> [{ app, clips, screens, latest }]
let docsOpen = false, device = "iphone", filters = {}, query = "", sort = "most", app = null, mode = "screens", open = false;
let sel = { items: [], brief: {} };

/* ---------- pictures ---------- */
const seen = new IntersectionObserver(es => {
  for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); paint(e.target); }
}, { rootMargin: "700px 300px", scrollMargin: "0px 300px" });
function paint(el) {
  const id = el.dataset.id, s = el.style;
  if (!sheets) { s.backgroundImage = `url("data/screens/${id}.webp")`; return; }
  const [n, x, y, w, ht] = sheets.at[id], [W, H] = sheets.size[n];
  s.backgroundImage = `url("sheets/${n}.webp")`;
  s.backgroundSize = `${W / w * 100}% ${H / ht * 100}%`;
  s.backgroundPosition = `${W > w ? x / (W - w) * 100 : 0}% ${H > ht ? y / (H - ht) * 100 : 0}%`;
}
function pic(id, now) {
  const [code, n] = id.split("-"), c = clipByCode.get(code), [w, ht] = c.screens[n];
  const shape = c.device === "watch" ? " watch" : c.device === "desktop" ? " desk" : w > ht * .9 ? " land" : ht / w < 1.9 ? " short" : "";
  const e = h("span", { class: `img${shape}`, "data-id": id, style: { "aspect-ratio": `${w}/${ht}` } });
  now ? paint(e) : seen.observe(e);
  return e;
}

/* ---------- saved screens ---------- */
const picked = id => sel.items.some(i => i.id === id);
let saving;
function save() {
  if (HOSTED) { try { localStorage.setItem("open-ui-selection", JSON.stringify(sel)); } catch {} return; }
  clearTimeout(saving);
  saving = setTimeout(async () => {
    saving = null;
    try {
      const r = await fetch("api/selection", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(sel) });
      if (!r.ok) throw 0;
    } catch { toast("Not saved. Is Open UI Studio still running?"); }
  }, 250);
}
async function loadSel() {
  try {
    sel = HOSTED ? JSON.parse(localStorage.getItem("open-ui-selection")) || sel : await (await fetch("api/selection")).json();
  } catch {}
  sel.items = (sel.items || []).filter(i => { const [c, n] = String(i.id).split("-"); return clipByCode.get(c)?.screens[n]; });
  sel.brief ||= {};
  marks();
}
function marks() {
  $("#count").textContent = sel.items.length;
  $("#count").hidden = !sel.items.length;
  $("#openTray").setAttribute("aria-label", `Saved screens: ${sel.items.length}`);
  for (const e of document.querySelectorAll(".shot[data-shot]")) {
    const y = picked(e.dataset.shot), b = e.querySelector(".save");
    e.classList.toggle("on", y);
    b.setAttribute("aria-pressed", y);
    b.lastChild.textContent = y ? "Saved" : "Save";
  }
}
function toggle(id) {
  if (picked(id)) sel.items = sel.items.filter(i => i.id !== id);
  else if (sel.items.length >= 60) return toast("60 screens is the limit. Remove one first.");
  else sel.items.push({ id, note: "" });
  save(); marks();
}
let toastT;
function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2600); }

/* ---------- pieces ---------- */
const idsOf = list => list.flatMap(c => c.screens.map((_, n) => `${c.code}-${n}`));
const who = (a, sub, props) => h("button", { class: "who", type: "button", onclick: () => go(a.id), ...props }, h("b", {}, a.name), h("small", {}, sub));
/** Mobbin-style app card: a reel of the app's screens with its name underneath. */
function card(e) {
  const a = e.app, whole = c => { const [w, t] = c.screens[c.cover]; return c.device === "iphone" && t / w < 1.9 ? 1 : 0; }, // whole phones before close-ups
    ids = device === "desktop" ? idsOf(e.clips).slice(0, 8) : [...e.clips].sort((x, y) => whole(x) - whole(y)).slice(0, 8).map(c => `${c.code}-${c.cover}`);
  const reel = h("div", { class: "reel", onclick: () => go(a.id) }, ids.map(id => h("div", { class: "slide" }, pic(id))));
  const at = () => Math.round(reel.scrollLeft / reel.clientWidth);
  const turn = d => h("button", { class: `turn ${d < 0 ? "l" : "r"}`, type: "button", disabled: d < 0, "aria-label": `${d < 0 ? "Previous" : "Next"} ${a.name} screen`, onclick: () => reel.scrollTo({ left: (at() + d) * reel.clientWidth, behavior: "smooth" }) }, ico(d < 0 ? "chevron-left" : "chevron-right"));
  const l = turn(-1), r = turn(1), dots = h("div", { class: "dots" }, ids.map((_, i) => h("span", { class: i ? null : "now" })));
  reel.addEventListener("scroll", () => { const n = at(); l.disabled = !n; r.disabled = n >= ids.length - 1; [...dots.children].forEach((x, i) => x.classList.toggle("now", i === n)); }, { passive: true });
  return h("article", { class: `card${device === "desktop" ? " desk" : ""}`, "data-app": a.id }, reel, ids.length > 1 ? [l, r, dots] : null, who(a, [a.category, plural(e.screens, "screen")].filter(Boolean).join(" · ")));
}
function shot(id, seq, withApp) {
  const [code, n] = id.split("-"), c = clipByCode.get(code), a = appById.get(c.app), y = picked(id);
  return h("div", { class: `shot${y ? " on" : ""}${{ watch: " watch", desktop: " desk", "": " motion" }[c.device] || ""}`, "data-shot": id },
    h("button", { class: "tile", type: "button", "aria-label": `${c.title}, screen ${+n + 1} of ${c.screens.length}`, onclick: () => view(id, seq()) }, pic(id)),
    h("button", { class: "save", type: "button", "aria-pressed": String(y), "aria-label": `Save ${c.title}, screen ${+n + 1}`, onclick: () => toggle(id) }, y ? "Saved" : "Save"),
    withApp ? h("button", { class: "cap", type: "button", onclick: () => go(a.id) }, h("span", {}, a.name)) : null);
}
function flow(c, seq, withApp) {
  const a = appById.get(c.app), ids = idsOf([c]);
  return h("section", { class: "flow" },
    h("div", { class: "t" }, h("div", {}, h("h3", {}, c.title), h("p", {}, withApp ? [h("button", { type: "button", onclick: () => go(a.id) }, a.name), " · "] : null, [plural(ids.length, "screen"), ...c.tagList.slice(0, 4)].join(" · "))),
      HOSTED || !c.video ? null : h("button", { class: "pill", type: "button", onclick: () => view(ids[0], seq(), true) }, "Play")),
    h("div", { class: "set scroll" }, ids.map(id => shot(id, seq))));
}
/** Append items a page at a time as the end of the list comes into view. */
let pager, shown = 0;
function paged(root, list, make, size, first = size) {
  pager?.disconnect();
  shown = 0;
  const end = h("div", { class: "more" });
  root.append(end);
  const more = n => { end.before(...list.slice(shown, shown += n).map(make)); if (shown >= list.length) { pager.disconnect(); end.remove(); } };
  pager = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { more(size); if (shown < list.length) { pager.unobserve(end); pager.observe(end); } } }, { rootMargin: "1400px" });
  more(first);
  if (shown < list.length) pager.observe(end);
}

/* ---------- finding ---------- */
const words = s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const active = () => Object.entries(filters).filter(([, v]) => v);
const fits = (c, f = filters) => Object.entries(f).every(([g, v]) => !v || (g === "cat" ? appById.get(c.app).category === v : (c.tags[g] || []).includes(v)));
function find() {
  const q = words(query), out = [];
  for (const c of clips) {
    if (c.device !== device || !fits(c)) continue;
    let score = 0;
    if (q.every(w => { const s = c.hay.reduce((t, x, i) => t + (x.includes(w) ? [4, 3, 2, 1][i] : 0), 0); score += s; return s; })) out.push([score, c]);
  }
  return out.sort((x, y) => y[0] - x[0]).map(x => x[1]);
}
const ORDER = { top: () => 0, most: (a, b) => b.screens - a.screens, latest: (a, b) => b.latest.localeCompare(a.latest), az: (a, b) => a.app.name.localeCompare(b.app.name) };
const list = () => (lib.get(device) || []).filter(e => !filters.cat || e.app.category === filters.cat).sort((a, b) => ORDER[sort](a, b) || (sort === "top" ? 0 : a.app.name.localeCompare(b.app.name)));
/** Values of one filter with how many recordings each would leave. */
function counts(g) {
  const n = new Map(), rest = { ...filters, [g]: "" };
  for (const c of clips) if (c.device === device && fits(c, rest)) for (const v of g === "cat" ? [appById.get(c.app).category] : c.tags[g] || []) if (v) n.set(v, (n.get(v) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
}
function menu(g, anchor) {
  const m = $("#menu"), all = counts(g), box = h("div", {});
  const draw = (q = "") => box.replaceChildren(...all.filter(([v]) => v.toLowerCase().includes(q.toLowerCase())).map(([v, n]) => h("button", { type: "button", "aria-pressed": String(filters[g] === v), onclick: () => { m.hidePopover(); setFilter(g, filters[g] === v ? "" : v); } }, filters[g] === v ? ico("check") : null, v, h("small", {}, n))));
  draw();
  m.replaceChildren(...(all.length > 10 ? [h("input", { type: "text", "aria-label": "Find a filter", placeholder: "Find…", oninput: e => draw(e.target.value) })] : []), box);
  m.showPopover();
  const r = anchor.getBoundingClientRect();
  m.style.left = `${Math.max(12, Math.min(r.left, innerWidth - m.offsetWidth - 12))}px`;
  m.style.top = `${Math.max(12, Math.min(r.bottom + 8, innerHeight - m.offsetHeight - 12))}px`;
}
function setFilter(g, v) {
  filters[g] = v;
  if (app) { if (v) { filters = { [g]: v }; } location.hash = device || "motion"; }
  else render();
}
function clear() { query = ""; filters = {}; open = false; $("#q").value = ""; render(); }

/* ---------- views ---------- */
const press = (rows, now, set, cls) => h("div", { class: cls, role: "group" }, rows.map(([v, l, n]) => h("button", { type: "button", "aria-pressed": String(v === now), onclick: () => set(v) }, l, n == null ? null : h("small", {}, n.toLocaleString()))));
const deviceTabs = (rows, set) => { const e = press(rows, device, set, "seg"); e.setAttribute("aria-label", "Device"); return e; };
function setDevice(d) { docsOpen = false; filters = {}; device = d; location.hash = d || "motion"; if (!app) render(); }
const hasDates = () => (lib.get(device) || []).some(e => e.latest);
function lists() {
  const cols = GROUPS.map(([g, label]) => {
    const top = counts(g).filter(([v]) => !DULL.has(v)).slice(0, 6);
    return top.length > 1 ? h("div", {}, h("button", { type: "button", "aria-haspopup": "true", onclick: e => menu(g, e.currentTarget) }, label, ico("chevron-right")),
      h("ul", {}, top.map(([v]) => h("li", {}, h("button", { type: "button", onclick: () => setFilter(g, v) }, v))))) : null;
  }).filter(Boolean);
  return cols.length > 1 ? h("section", { class: "lists", "aria-label": "Browse by" }, cols) : h("div", { style: { height: "20px" } });
}
function pills() {
  return GROUPS.filter(([g]) => filters[g] || counts(g).length > 1).map(([g, label]) => filters[g]
    ? h("button", { class: "pill set", type: "button", "aria-label": `Remove ${filters[g]}`, onclick: () => setFilter(g, "") }, filters[g], ico("x"))
    : h("button", { class: "pill", type: "button", "aria-haspopup": "true", onclick: e => menu(g, e.currentTarget) }, label, ico("chevron-down")));
}
let back = null;
function render(from) {
  const main = $("#main"), narrowed = query || active().some(([g]) => g !== "cat");
  pager?.disconnect();
  main.replaceChildren();
  // a landing page is one flow, and most of them are one picture, so neither view of it says more
  if (device === "desktop") { mode = "screens"; if (sort === "most") sort = "top"; }
  else if (sort === "top" || sort === "latest" && !hasDates()) sort = "most";
  for (const b of $("#libs").children) b.setAttribute("aria-pressed", String(b.value === (docsOpen ? "docs" : device ? "iphone" : "motion")));
  $("#q").placeholder = device ? device === "web" ? "Search mobile websites" : device === "desktop" ? "Search landing pages" : `Search ${DEVICES.find(d => d[0] === device)[1]} screens` : "Search brand motion";
  if (docsOpen) { docs(main); return scrollTo(0, 0); }
  if (app) return appPage(main);
  const bar = h("div", { class: "bar" }), devs = device ? [deviceTabs(DEVICES.filter(d => d[0]), setDevice), h("hr")] : [];
  if (!narrowed && !filters.cat) main.append(lists());
  main.append(bar);
  if (!narrowed) {
    const l = list();
    bar.append(...devs, ...(filters.cat || open ? pills() : [press(SORTS.filter(s => s[0] === "latest" ? hasDates() : s[0] !== (device === "desktop" ? "most" : "top")), sort, v => { sort = v; render(); }, "tabs")]),
      h("div", { class: "end" }, h("span", { class: "count" }, plural(l.length, NOUN[device])),
        filters.cat ? null : h("button", { class: "pill plain", type: "button", "aria-expanded": String(open), onclick: () => { open = !open; render({ y: scrollY, n: shown }); } }, open ? "Close" : "Filter")));
    const box = h("div", { class: `apps${device === "desktop" ? " desk" : ""}` });
    main.append(box);
    paged(box, l, card, 12, from?.n);
  } else {
    const hits = find(), ids = idsOf(hits), seq = () => ids;
    bar.append(...devs, ...pills(), h("div", { class: "end" }, h("span", { class: "count" }, mode === "flows" ? plural(hits.length, "flow") : plural(ids.length, "screen")), device === "desktop" ? null : press([["screens", "Screens"], ["flows", "Flows"]], mode, v => { mode = v; render(); }, "seg")));
    const named = query ? list().filter(e => e.app.name.toLowerCase().includes(query.toLowerCase())).slice(0, 6) : [];
    if (named.length) main.append(h("div", { class: "found scroll" }, named.map(e => h("button", { class: "pill", type: "button", onclick: () => go(e.app.id) }, e.app.name))));
    if (!hits.length) main.append(h("p", { class: "empty" }, "Nothing fits. Try one word, such as “onboarding”, or ", h("button", { type: "button", onclick: clear }, "clear everything"), "."));
    else results(main, hits, ids, true, from?.n);
  }
  bar.scrollLeft = (bar.querySelector(".seg [aria-pressed=true]")?.offsetLeft || 0) - innerWidth / 2;
  scrollTo(0, from?.y || 0);
}
function results(main, hits, ids, withApp, n) {
  const seq = () => ids;
  if (mode === "flows") { const box = h("div", {}); main.append(box); return paged(box, hits, c => flow(c, seq, withApp), 8, n); }
  const box = h("div", { class: `grid${device === "desktop" ? " desk" : ""}` });
  main.append(box);
  paged(box, ids, id => shot(id, seq, withApp), 30, n);
}
const credit = c => { const l = libraries[c.lib] || { name: appById.get(c.app).name, url: c.source, author: "its open-source contributors", license: c.license }; return h("a", { href: l.url, target: "_blank", rel: "noopener" }, `${l.name} by ${l.author}, ${l.license} licence`); };
function appPage(main) {
  const a = appById.get(app), has = DEVICES.filter(([d]) => clips.some(c => c.app === app && c.device === d));
  const hits = clips.filter(c => c.app === app && c.device === device), ids = idsOf(hits), l = list();
  const one = hits.every(c => c.lib); // still pictures from a library: one flow, no recordings
  const fact = (k, v) => v ? h("div", {}, h("dt", {}, k), h("dd", {}, v)) : null;
  const step = d => { const i = l.findIndex(e => e.app === a); go(l[(i + d + l.length) % l.length].app.id); };
  main.append(h("section", { class: "app" }, h("h1", {}, a.name), a.intro ? h("p", {}, a.intro) : null,
    h("dl", {}, fact("Device", has.map(d => d[1]).join(", ")), fact("Category", a.category), fact("Screens", ids.length.toLocaleString()), one ? fact("From", credit(hits[0])) : [fact("Flows", hits.length.toLocaleString()), fact("Rights", "Belongs to its owner, for reference only")]),
    h("div", { class: "acts" }, h("button", { class: "pill", type: "button", onclick: () => { location.hash = device || "motion"; } }, `All ${NOUN[device][0].toUpperCase()}${NOUN[device].slice(1)}s`),
      h("button", { class: "pill", type: "button", onclick: () => step(-1) }, "Previous"), h("button", { class: "pill", type: "button", onclick: () => step(1) }, "Next"),
      /^https:\/\//.test(a.store) && a.store !== hits[0]?.source ? h("a", { class: "pill", href: a.store, target: "_blank", rel: "noopener" }, /apple\.com/.test(a.store) ? "App Store" : a.kind === "landing" ? "Live Page" : "Website") : null,
      h("button", { class: "pill", type: "button", onclick: () => clip(`Use Open UI Studio. Learn from ${a.name} and design this for my app in Figma: `, "Copied. Paste it into Claude and say what to design.") }, "Copy Prompt for Claude"),
      hits[0]?.source ? h("a", { class: "pill", href: hits[0].source, target: "_blank", rel: "noopener" }, "Code") : null)));
  const bar = h("div", { class: "bar" }, has.length > 1 ? [deviceTabs(has, d => { device = d; render(); }), h("hr")] : null,
    press(one ? [["screens", "Screens", ids.length]] : [["screens", "Screens", ids.length], ["flows", "Flows", hits.length]], mode, v => { mode = v; const y = Math.min(scrollY, bar.offsetTop - parseInt(getComputedStyle(bar).top)); render(); scrollTo(0, y); }, "tabs"));
  main.append(bar);
  results(main, hits, ids);
  scrollTo(0, 0);
}
function go(id) {
  if (!app) back = { y: scrollY, n: shown, device, mode };
  location.hash = id;
}
function route() {
  const id = decodeURIComponent(location.hash.slice(1)), a = appById.get(id), was = app;
  app = a ? id : null;
  docsOpen = id === "docs";
  if (a) { if (!clips.some(c => c.app === id && c.device === device)) device = clips.find(c => c.app === id).device; if (!was) mode = "screens"; }
  else if (id === "motion") device = "";
  else if (DEVICES.some(d => d[0] && d[0] === id)) device = id;
  document.title = docsOpen ? "Docs, Open UI Studio" : a ? `${a.name} screens, Open UI Studio` : "Open UI Studio";
  const from = !a && was && back?.device === device ? back : null;
  if (from) mode = from.mode;
  render(from);
}

/* ---------- viewer ---------- */
let at = null, seqNow = [];
function view(id, seq, play) {
  at = id; seqNow = seq;
  const d = $("#viewer");
  drawViewer(play);
  if (!d.open) d.showModal();
}
function drawViewer(play) {
  const [code, n] = at.split("-"), c = clipByCode.get(code), a = appById.get(c.app), i = seqNow.indexOf(at), y = picked(at), d = $("#viewer");
  const big = pic(at, true);
  big.classList.add("big");
  const gh = `https://github.com/21ar/open-ui/blob/main/library/${(c.video || "").split("/").map(encodeURIComponent).join("/")}`;
  const move = k => h("button", { class: `nav ${k < 0 ? "prev" : "next"}`, type: "button", "aria-label": k < 0 ? "Previous screen" : "Next screen", disabled: !seqNow[i + k], onclick: () => walk(k) }, ico(k < 0 ? "arrow-left" : "arrow-right"));
  d.replaceChildren(
    h("div", { class: "vhead" }, who(a, a.category || DEVICES.find(x => x[0] === c.device)[1], { onclick: () => { d.close(); if (app !== a.id) go(a.id); } }),
      !c.video ? h("a", { class: "pill play", href: a.store, target: "_blank", rel: "noopener", "aria-label": a.store === c.source ? "Open the code" : "Open the live page" }, a.store === c.source ? "Code" : "Live Page")
        : HOSTED ? h("a", { class: "pill play", href: gh, target: "_blank", rel: "noopener", "aria-label": "Watch the recording on GitHub" }, "Recording")
        : h("button", { class: "pill play", type: "button", onclick: () => drawViewer(!play) }, play ? "Stop" : "Play Recording"),
      h("button", { class: "pill solid", id: "vPick", type: "button", "aria-pressed": String(y), onclick: () => { toggle(at); drawViewer(play); $("#vPick").focus(); } }, y ? "Saved" : "Save"),
      h("button", { class: "round", type: "button", "aria-label": "Close", onclick: () => d.close() }, ico("x"))),
    h("div", { class: "stage" }, play ? h("video", { src: `video/${code}`, controls: true, autoplay: true, loop: true, muted: true, playsinline: true, onerror: () => { drawViewer(); toast("The recording could not be loaded from GitHub."); } }) : [big, move(-1), move(1)]),
    h("div", { class: "info" },
      h("h2", { id: "vTitle" }, c.title),
      h("h3", {}, c.device === "desktop" ? "Down the page" : c.lib ? "Screens" : "Screens in this flow"),
      h("div", { class: "thumbs scroll" }, c.screens.map((_, k) => h("button", { type: "button", "aria-label": `Screen ${k + 1}`, "aria-current": String(k === +n), onclick: () => { at = `${code}-${k}`; drawViewer(); } }, pic(`${code}-${k}`, true)))),
      c.desc ? [h("h3", {}, c.lib ? "About" : "What happens"), h("p", { style: { margin: "0", color: "var(--ink)" } }, c.desc)] : null,
      Object.entries(c.tags).flatMap(([k, v]) => [h("h3", {}, k === "Elements" ? "UI Elements" : k), h("div", { class: "tagset" }, v.map(t => GROUPS.some(g => g[0] === k)
        ? h("button", { class: "pill", type: "button", onclick: () => { d.close(); query = ""; $("#q").value = ""; device = c.device; filters = {}; setFilter(k, t); } }, t) : h("span", { class: "pill" }, t)))]),
      c.lib ? [h("h3", {}, "From"), h("p", { style: { margin: "0", color: "var(--ink)" } }, credit(c), ". ", h("a", { href: c.source, target: "_blank", rel: "noopener" }, "See the code"))] : null,
      h("h3", {}, "Screen id"), h("p", { class: "sid", style: { margin: "0" } }, at)));
}
function walk(k) { const i = seqNow.indexOf(at) + k; if (seqNow[i]) { at = seqNow[i]; drawViewer(); } }

/* ---------- docs ---------- */
async function clip(text, done) { try { await navigator.clipboard.writeText(text); toast(done); } catch { toast("Your browser blocked copying."); } }
const ASKS = [
  ["Name an app", "Use Open UI Studio. Take inspiration from Duolingo and design a home screen for my app in Figma. It is called Tidepool and it logs swims."],
  ["Mix a few apps", "Use Open UI Studio. Mix the calm of Headspace with the cards in Airbnb, and design an onboarding for my app."],
  ["Look at one thing", "Use Open UI Studio. Learn from how Duolingo handles streaks, then design a streak screen for my app."],
  ["Search first", "Use Open UI Studio. Show me five good paywalls and tell me what they share."],
  ["Use your saved screens", "Use Open UI Studio. Design my app from my selection."],
  ["Make a landing page", "Use Open UI Studio. Find dark AI landing pages, learn from the best three, and design a laptop landing page for my app."],
];
const TOOLS = [
  ["learn_from_app", "Studies an app you name, or up to four together. You can ask it to focus on one part, such as onboarding."],
  ["search_screens", "Finds screens by what is on them, by app or by device."],
  ["list_apps", "Lists the apps, sites or landing pages in the library."],
  ["view_screens", "Shows Claude the screens as pictures."],
  ["get_selection", "Reads the screens you saved here, your notes and your app details."],
  ["select_screens", "Saves screens for you from the chat, and fills in your app details."],
  ["learn_from_selection", "Studies your saved screens."],
  ["save_style", "Keeps what Claude learned as a named style. It refuses text that is hard to read."],
  ["get_style", "Reads a saved style, or lists them."],
  ["design_in_figma", "Draws editable screens or landing pages in Figma from a style."],
  ["figma_status", "Says if the Figma plugin has drawn them yet."],
];
function docs(main) {
  const paths = [], code = (label, make) => {
    const pre = h("pre", { class: "scroll", tabindex: "0", "aria-label": label }), draw = p => { pre.textContent = make(p); };
    draw("/path/to/open-ui-studio/server/mcp.mjs"); paths.push(draw);
    return h("div", { class: "code" }, h("div", {}, h("b", {}, label), h("button", { class: "pill", type: "button", "aria-label": `Copy: ${label}`, onclick: () => clip(pre.textContent, "Copied.") }, "Copy")), pre);
  };
  const part = (id, title, ...kids) => h("section", { "aria-labelledby": `d-${id}` }, h("h2", { id: `d-${id}` }, title), ...kids), p = (...t) => h("p", {}, ...t), steps = (...l) => h("ol", {}, l.map(t => h("li", {}, t)));
  const jump = h("nav", { class: "jump", "aria-label": "On this page" }, [["connect", "Connect"], ["ask", "Ask"], ["figma", "Figma"], ["tools", "Tools"], ["help", "Help"]].map(([id, l]) => h("button", { class: "pill", type: "button", onclick: () => $(`#d-${id}`).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }) }, l)));
  main.append(h("article", { class: "docs" },
    h("h1", {}, "Use it with Claude"),
    p("Open UI Studio has an MCP server, which is a set of tools Claude can use. Name any app in this library and Claude studies its real screens, then designs your own app in Figma with what it learned."), jump,
    part("connect", "Connect it to Claude", p(HOSTED ? "Do this once, on the computer that has the Open UI Studio folder. Change the path to your own." : "Do this once. The path below is already right for this computer."),
      code("Claude Code: run this in Terminal", s => `claude mcp add --scope user open-ui-studio -- node "${s}"`),
      code("Claude desktop app: Settings > Developer > Edit Config", s => JSON.stringify({ mcpServers: { "open-ui-studio": { command: "node", args: [s] } } }, null, 2)),
      p("If your config file already has mcpServers, add only the open-ui-studio part inside it. Then quit Claude and open it again. In Claude Code, type /mcp to see that it is connected.")),
    part("ask", "Ask in your own words", p("You don’t have to save anything first. Say what to learn from and what to design."),
      h("div", { class: "asks" }, ASKS.map(([t, s]) => h("div", {}, h("h3", {}, t), p(s), h("button", { class: "pill", type: "button", "aria-label": `Copy: ${t}`, onclick: () => clip(s, "Copied. Paste it into Claude.") }, "Copy"))))),
    part("figma", "Get the design into Figma", p("There are two ways. Claude can use either one."),
      h("h3", {}, "The Open UI Studio plugin"), steps("In the Figma desktop app, choose Plugins > Development > Import plugin from manifest.", ["Pick ", h("code", { id: "dPlugin" }, "figma-plugin/manifest.json"), " in the Open UI Studio folder. You do this once."], "Open a file and run Plugins > Development > Open UI Studio. It draws what Claude sends."),
      h("h3", {}, "Figma’s own MCP server"), p("If Claude is already connected to Figma, ask it to use Figma’s MCP server instead of the plugin.")),
    part("tools", "The tools", p("Claude picks these by itself. You never have to type their names."), h("dl", {}, TOOLS.map(([n, d]) => h("div", {}, h("dt", {}, h("code", {}, n)), h("dd", {}, d))))),
    part("help", "If something is wrong",
      h("h3", {}, "Claude doesn’t see the tools"), p("Quit Claude fully and open it again. Check that Node 20 or newer is installed and that the path is right."),
      h("h3", {}, "Claude can’t find an app"), p("Search for it here first. If it isn’t in the library, describe the kind of app and Claude will look for close ones."),
      h("h3", {}, "Nothing appears in Figma"), p("Keep the plugin window open in the file you want the screens in."),
      h("h3", {}, "What stays private"), p("The server runs on your computer. Your saved screens and styles are kept in a folder named .open-ui-studio in your home folder."))));
  if (!HOSTED) fetch("api/info").then(r => r.json()).then(i => { for (const d of paths) d(i.server); const e = $("#dPlugin"); if (e) e.textContent = i.plugin; }).catch(() => {});
}

/* ---------- saved tray ---------- */
const FIELDS = [["name", "App name", "Tidepool"], ["about", "What it does and who it is for", "Swimmers log pool sessions and keep a weekly habit"], ["color", "Brand colour", "#0B6E8A"], ["font", "Font", "DM Sans"], ["screens", "Screens to design", "Today, log a swim, weekly recap"]];
function drawTray() {
  const field = ([k, label, ph]) => h("label", { class: "f" }, label, h(k === "about" || k === "screens" ? "textarea" : "input", { id: `b-${k}`, rows: 2, placeholder: ph, oninput: e => { sel.brief[k] = e.target.value; save(); } }));
  const t = $("#tray");
  t.replaceChildren(
    h("button", { class: "round close", type: "button", "aria-label": "Close", onclick: () => t.close() }, ico("x")),
    h("h2", { id: "tTitle" }, plural(sel.items.length, "saved screen")),
    h("p", {}, sel.items.length ? "Say what you like about each one. Your notes steer what gets learned." : "Save the screens you want your app to learn from. Five to ten works well."),
    ...sel.items.map(i => {
      const c = clipByCode.get(i.id.split("-")[0]);
      const note = h("textarea", { rows: 2, id: `n-${i.id}`, "aria-label": `What you like about ${c.title}`, placeholder: "What do you like here?", oninput: e => { i.note = e.target.value; save(); } });
      note.value = i.note || "";
      return h("div", { class: "item" }, h("button", { type: "button", "aria-label": `View ${c.title}`, onclick: () => { t.close(); view(i.id, sel.items.map(x => x.id)); } }, pic(i.id, true)),
        h("div", {}, h("b", {}, c.title), note), h("button", { class: "round", type: "button", "aria-label": `Remove ${c.title}`, onclick: () => { toggle(i.id); drawTray(); } }, ico("x")));
    }),
    h("h3", {}, "Your app"), h("p", {}, "What these screens will be redesigned for."),
    field(FIELDS[0]), field(FIELDS[1]), h("div", { class: "two" }, field(FIELDS[2]), field(FIELDS[3])), field(FIELDS[4]),
    h("div", { class: "foot" }, h("button", { class: "pill solid", type: "button", disabled: !sel.items.length, onclick: copy }, "Copy Request for Claude"),
      h("p", {}, HOSTED ? "Paste it into Claude with the Open UI Studio MCP server connected." : "Your saved screens are already shared with the MCP server. You can also just ask Claude to design from it.")));
  for (const [k] of FIELDS) $(`#b-${k}`).value = sel.brief[k] || "";
}
async function copy() {
  const b = sel.brief;
  const msg = ["Use Open UI Studio to design my app in Figma from the screens I picked.", "",
    HOSTED ? "First call select_screens with mode \"replace\", these items and this brief." : "They are in my selection.", "Screens:",
    ...sel.items.map(i => `- ${i.id} (${appById.get(clipByCode.get(i.id.split("-")[0]).app).name})${i.note ? `: ${i.note}` : ""}`), "", "Brief:",
    ...FIELDS.filter(([k]) => b[k]).map(([k, l]) => `- ${l} (${k}): ${b[k]}`), "",
    "Then learn from the selection, save the style, and design the screens in Figma. Tell me which principles came from which screens."].join("\n");
  clip(msg, "Copied. Paste it into Claude.");
}

/* ---------- start ---------- */
async function start() {
  for (const i of document.querySelectorAll("[data-i]")) i.replaceWith(ico(i.dataset.i));
  const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === "dark" : matchMedia("(prefers-color-scheme:dark)").matches; };
  const sun = () => { const [s, m] = $("#theme").children; s.hidden = !dark(); m.hidden = dark(); };
  sun();
  matchMedia("(prefers-color-scheme:dark)").addEventListener("change", sun);
  new MutationObserver(sun).observe(document.documentElement, { attributeFilter: ["data-theme"] });
  $("#theme").addEventListener("click", () => { const t = dark() ? "light" : "dark"; document.documentElement.dataset.theme = t; try { localStorage.setItem("open-ui-theme", t); } catch {} });
  let c;
  try {
    [c, sheets] = await Promise.all([fetch("data/catalog.json").then(r => { if (!r.ok) throw 0; return r.json(); }), HOSTED ? fetch("sheets/index.json").then(r => r.status === 404 ? null : r.json()) : null]);
  } catch { $("#boot").textContent = "The library could not be loaded. Reload the page to try again."; return; }
  clips = c.clips; libraries = c.libraries || {};
  appById = new Map(c.apps.map(a => [a.id, a])); clipByCode = new Map(clips.map(x => [x.code, x]));
  const by = new Map();
  for (const x of clips) {
    const a = appById.get(x.app), key = `${x.device}:${x.app}`;
    x.tagList = Object.values(x.tags).flat();
    x.hay = [x.title, x.tagList.join(" "), `${a.name} ${a.category}`, x.desc].map(v => v.toLowerCase());
    if (!by.has(key)) { const e = { app: a, clips: [], screens: 0, latest: "" }; by.set(key, e); if (!lib.has(x.device)) lib.set(x.device, []); lib.get(x.device).push(e); }
    const e = by.get(key);
    e.clips.push(x); e.screens += x.screens.length; if (x.date > e.latest) e.latest = x.date;
  }
  $("#libs").append(...[["iphone", "Apps"], ["motion", "Brand Motion"], ["docs", "Docs"]].map(([v, l]) => h("button", { type: "button", value: v, onclick: () => { if (v === "docs") { location.hash = v; return; } query = ""; $("#q").value = ""; setDevice(v === "motion" ? "" : v); } }, v === "motion" ? [h("span", {}, "Brand "), "Motion"] : l)));
  await loadSel();
  let t;
  $("#q").addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => { query = e.target.value.trim(); if (app || docsOpen) { app = null; docsOpen = false; history.replaceState(null, "", `#${device || "motion"}`); } render(); }, 160); });
  $("#home").addEventListener("click", () => { query = ""; $("#q").value = ""; open = false; setDevice("iphone"); });
  $("#openTray").addEventListener("click", () => { drawTray(); $("#tray").showModal(); });
  for (const d of document.querySelectorAll("dialog")) { d.addEventListener("click", e => { if (e.target === d) d.close(); }); d.addEventListener("close", () => { if (d.id === "viewer") d.replaceChildren(); }); }
  addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const typing = /INPUT|TEXTAREA|VIDEO/.test(e.target.tagName);
    if ($("#viewer").open) {
      if (typing) return;
      if (e.key === "ArrowRight") walk(1); else if (e.key === "ArrowLeft") walk(-1); else if (e.key === "s") { toggle(at); drawViewer(); } else return;
      e.preventDefault();
    } else if (e.key === "/" && !typing && !$("#tray").open) { e.preventDefault(); $("#q").focus(); }
  });
  addEventListener("hashchange", route);
  if (!HOSTED) addEventListener("focus", () => { if (!saving && !$("#tray").open) loadSel(); });
  route();
}
start();
