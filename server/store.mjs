// The library (read only) and the user's own state: selection, app brief, learned styles.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DATA = join(ROOT, "data");
export const PORT = Number(process.env.OPEN_UI_PORT || 4823);
export const HOME = process.env.OPEN_UI_HOME || join(homedir(), ".open-ui-studio");
const read = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : d);

const catalog = read(join(DATA, "catalog.json"));
if (!catalog) throw new Error("data/catalog.json is missing. Run tools/build_catalog.py first.");
export const apps = catalog.apps;
export const clips = catalog.clips;
export const appById = new Map(apps.map(a => [a.id, a]));
export const clipByCode = new Map(clips.map(c => [c.code, c]));
let measures;
export const measure = id => (measures ??= read(join(DATA, "measures.json"), {}))[id];

/** "1601675989-2" -> that screen; "1601675989" -> every screen of the recording. */
export function resolve(ref) {
  const [code, n] = String(ref).trim().split("-");
  const clip = clipByCode.get(code);
  if (!clip) return [];
  const all = clip.screens.map((s, i) => ({ id: `${code}-${i}`, clip, app: appById.get(clip.app), n: i, w: s[0], h: s[1], t: s[2] }));
  return n === undefined ? all : all.filter(s => s.n === Number(n));
}
export const screenFile = id => join(DATA, "screens", `${id}.webp`);

const words = s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Ranked recordings: every query word must match somewhere; title and tag hits count most. */
export function search({ query = "", app = "", tags = [], kind = "", device = "", limit = 20 }) {
  const q = words(query), want = tags.map(t => t.toLowerCase());
  const hits = [];
  for (const c of clips) {
    const a = appById.get(c.app);
    if (device ? c.device !== device : kind && a.kind !== kind) continue;
    if (app && a.name.toLowerCase() !== app.toLowerCase() && a.id !== app) continue;
    const t = Object.values(c.tags).flat().map(x => x.toLowerCase());
    if (!want.every(w => t.includes(w))) continue;
    const title = c.title.toLowerCase(), tag = t.join(" "), meta = `${a.name} ${a.category}`.toLowerCase(), desc = c.desc.toLowerCase();
    let score = 0;
    const ok = q.every(w => {
      const s = (title.includes(w) ? 4 : 0) + (tag.includes(w) ? 3 : 0) + (meta.includes(w) ? 2 : 0) + (desc.includes(w) ? 1 : 0);
      score += s;
      return s > 0;
    });
    if (ok) hits.push([score, c]);
  }
  hits.sort((x, y) => y[0] - x[0]);
  return { total: hits.length, clips: hits.slice(0, limit).map(h => h[1]) };
}

/** Apps, sites and pages by name: an exact name wins, then names that start with it, then names that contain it. */
export function findApps(name) {
  const plain = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""), q = plain(name), all = apps.map(a => [a, plain(a.name)]);
  if (!q) return [];
  for (const fits of [n => n === q, n => n.startsWith(q), n => n.includes(q)]) {
    const hits = all.filter(([, n]) => fits(n)).map(([a]) => a);
    if (hits.length) return hits;
  }
  return [];
}
/** One app's screens, best match for the focus first, taking one from each recording in turn so the set shows its range. */
export function appScreens(id, focus = "") {
  const q = words(focus), mine = clips.filter(c => c.app === id).map(c => {
    const hay = [c.title, Object.values(c.tags).flat().join(" "), c.desc].map(s => s.toLowerCase());
    return [q.reduce((n, w) => n + hay.reduce((t, s, i) => t + (s.includes(w) ? 3 - i : 0), 0), 0), c];
  }).sort((a, b) => b[0] - a[0]);
  const hit = mine.filter(m => m[0]), rows = (hit.length ? hit : mine).map(([, c]) => {
    const all = resolve(c.code), last = c.lib ? 0 : c.cover;
    return [all[last], ...all.filter(s => s.n !== last)];
  });
  const out = [];
  for (let i = 0; rows.some(r => r[i]); i++) for (const r of rows) if (r[i]) out.push(r[i]);
  return { screens: out, matched: !q.length || hit.length > 0 };
}

const file = n => join(HOME, `${n}.json`);
function write(n, v) {
  mkdirSync(HOME, { recursive: true });
  const tmp = `${file(n)}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(v, null, 2));
  renameSync(tmp, file(n)); // the web app and the MCP server may run as two processes
}
const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
export const getSelection = () => read(file("selection"), { items: [], brief: {} });
export function setSelection(v) {
  const seen = new Set();
  const items = (Array.isArray(v?.items) ? v.items : [])
    .map(i => ({ id: text(i?.id, 40), note: text(i?.note, 500) }))
    .filter(i => /^\d+-\d+$/.test(i.id) && resolve(i.id).length && !seen.has(i.id) && seen.add(i.id))
    .slice(0, 60);
  const b = v?.brief || {};
  const brief = Object.fromEntries(["name", "about", "color", "font", "screens"].map(k => [k, text(b[k], 2000)]));
  const out = { items, brief, updated: new Date().toISOString() };
  write("selection", out);
  return out;
}
export const getStyles = () => read(file("styles"), {});
export function saveStyle(name, style) { write("styles", { ...getStyles(), [name]: { ...style, saved: new Date().toISOString() } }); }
export const getJob = () => read(file("figma-job"), null);
export const setJob = j => write("figma-job", j);
