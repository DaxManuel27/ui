import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { checkStyle, inspect, payload, script } from "../server/design.mjs";

const PORT = "4917", home = mkdtempSync(join(tmpdir(), "ous-")), base = `http://localhost:${PORT}`;
const catalog = JSON.parse(readFileSync(new URL("../data/catalog.json", import.meta.url)));
const [a, b] = catalog.clips.filter(c => c.screens.length > 1).slice(0, 2).map(c => `${c.code}-0`);
const t = (size, weight = 500) => ({ size, line: Math.round(size * 1.3), weight });
const style = {
  name: "Calm", sources: [a], summary: "s", principles: ["x", "y", "z"].map(rule => ({ rule, evidence: [a] })),
  colors: { background: "#FFFFFF", surface: "#F3F6F7", text: "#10242B", muted: "#4F646C", border: "#D9E2E5", primary: "#0B6E8A", onPrimary: "#FFFFFF", accent: "#FFC94A", onAccent: "#10242B" },
  type: { family: "Inter", styles: { display: t(40, 800), title: t(26, 700), heading: t(19, 700), body: t(16, 400), label: t(15, 600), caption: t(13), button: t(16, 700) } },
  spacing: { margin: 20, gap: 12, section: 28, card: 16 }, radius: { card: 20, button: 16, chip: 12, input: 14 }, depth: "ledge", button: { height: 52 },
};
const screens = [{ name: "Home", children: [{ type: "navBar", title: "Hi" }, { type: "stack", width: "fill", pad: [8, "margin"], children: [{ type: "text", text: "Hello", style: "title" }, { type: "button", label: "Go", variant: "primary" }] }] }];

let client;
const call = async (name, args = {}) => client.callTool({ name, arguments: args });
before(async () => {
  client = new Client({ name: "test", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["server/mcp.mjs"], cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, OPEN_UI_HOME: home, OPEN_UI_PORT: PORT } }));
});
after(async () => { await client.close(); rmSync(home, { recursive: true, force: true }); });

test("every catalogued screen has an image and measurements", () => {
  const m = JSON.parse(readFileSync(new URL("../data/measures.json", import.meta.url)));
  for (const c of catalog.clips) for (let i = 0; i < c.screens.length; i++) assert.ok(m[`${c.code}-${i}`], c.code);
  assert.ok(catalog.clips.every(c => c.screens.length > 0));
});

test("selection made in the browser reaches the agent, and the other way round", async () => {
  const put = await fetch(`${base}/api/selection`, { method: "PUT", body: JSON.stringify({ items: [{ id: a, note: "big button" }, { id: "nope" }, { id: a }], brief: { name: "Tidepool" } }) });
  assert.equal((await put.json()).items.length, 1);
  const got = (await call("get_selection")).content[0].text;
  assert.match(got, /big button/); assert.match(got, /Tidepool/);
  await call("select_screens", { items: [{ id: b }] });
  const s = await (await fetch(`${base}/api/selection`)).json();
  assert.deepEqual(s.items.map(i => i.id), [a, b]);
  assert.equal(s.brief.name, "Tidepool");
  assert.ok((await call("select_screens", { items: [{ id: "123-9" }], mode: "replace" })).isError);
});

test("learning returns images, measurements, notes and behaviour", async () => {
  const c = (await call("learn_from_selection")).content;
  assert.equal(c.filter(x => x.type === "image").length, 2);
  const txt = c.map(x => x.text || "").join("\n");
  for (const re of [/colours/, /big button/, /behaviour/, /save_style/]) assert.match(txt, re);
});

test("styles are checked before they are saved", async () => {
  assert.ok((await call("save_style", { ...style, colors: { ...style.colors, muted: "#DDDDDD" } })).isError);
  assert.ok((await call("save_style", { ...style, sources: ["1-1"] })).isError);
  assert.ok(!(await call("save_style", style)).isError);
  assert.deepEqual(checkStyle(style), []);
});

test("bad screens are refused with a path; good ones reach the plugin", async () => {
  const bad = await call("design_in_figma", { app: "Tidepool", style: "Calm", screens: [{ name: "Home", children: [{ type: "icon", icon: "swimmer-person" }, { type: "blob" }, { type: "text", text: "x", size: 3 }] }] });
  assert.ok(bad.isError);
  for (const re of [/children\[0\]\.icon/, /unknown type "blob"/, /children\[2\]\.size/]) assert.match(bad.content[0].text, re);
  await call("design_in_figma", { app: "Tidepool", style: "Calm", screens });
  const job = await (await fetch(`${base}/api/figma/next`)).json();
  assert.equal(job.status, "waiting");
  await fetch(`${base}/api/figma/done`, { method: "POST", body: JSON.stringify({ id: job.id, result: { screens: [] } }) });
  assert.match((await call("figma_status")).content[0].text, /"done"/);
  assert.equal((await (await fetch(`${base}/api/figma/next`)).json()).status, "idle");
});

test("script output parses and fits use_figma", async () => {
  const code = (await call("design_in_figma", { app: "Tidepool", style: "Calm", screens, via: "script" })).content[1].text;
  assert.ok(code.length < 50000, String(code.length));
  new (Object.getPrototypeOf(async () => {}).constructor)("figma", code);
});

test("landing pages have their own parts and reach the script as desktop", async () => {
  const page = [{ name: "Landing", children: [{ type: "siteHeader", brand: "Tidepool", links: ["How it works"], action: "Get the app" },
    { type: "section", children: [{ type: "grid", columns: 3, children: [{ type: "card", children: [{ type: "image", label: "Pool at dawn", height: 200 }] }] }] },
    { type: "siteFooter", brand: "Tidepool", columns: [{ title: "Company", links: ["About"] }] }] }];
  const r = await call("design_in_figma", { app: "Tidepool", style: "Calm", screens: page, device: "desktop", via: "script" });
  assert.match(r.content[1].text, /"device":"desktop","uses":\["primary"\]/);
  assert.match(r.content[1].text, /"image":"/);
  assert.match(inspect([{ name: "L", children: [{ type: "grid", columns: 9, children: [] }] }]).errors[0], /columns/);
});

test("svg artwork cannot carry scripts or remote images", () => {
  const e = s => inspect([{ name: "S", children: [{ type: "svg", svg: s }] }]).errors.length;
  assert.equal(e('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>'), 0);
  assert.equal(e('<svg><image href="http://x"/></svg>'), 1);
});

test("the web app stays local", async () => {
  const get = (path, headers = {}) => new Promise(ok => http.get({ port: PORT, host: "127.0.0.1", path, headers }, r => { r.resume(); ok(r.statusCode); }));
  assert.equal(await get("/", { host: "evil.example" }), 403);
  assert.equal(await get("/data/..%2f..%2fpackage.json", { host: `localhost:${PORT}` }), 404);
  assert.equal((await fetch(`${base}/api/selection`, { method: "PUT", headers: { origin: "https://evil.example" }, body: "{}" })).status, 403);
});

test("the plugin carries the current builder", () => {
  const f = p => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.ok(f("figma-plugin/code.js").includes(f("server/figma/runtime.js")));
});

test("landing pages are on the desktop device, credited and licensed", async () => {
  const cat = JSON.parse(readFileSync(new URL("../data/catalog.json", import.meta.url)));
  const pages = cat.clips.filter(c => c.device === "desktop");
  assert.ok(pages.length > 350);
  for (const c of pages) {
    if (c.lib !== "sites") assert.ok(cat.libraries[c.lib] && c.source.startsWith(cat.libraries[c.lib].url), c.title);
    assert.match(c.code, /^\d+$/);
  }
  const more = new Set(pages.filter(c => c.license).map(c => c.lib));
  for (const l of Object.keys(cat.libraries).filter(l => !more.has(l))) assert.match(readFileSync(new URL(`../data/licenses/${l}.txt`, import.meta.url), "utf8"), /MIT License/);
});

test("every added app and website names an open licence whose text is kept", () => {
  const read = p => readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"), cat = JSON.parse(read("catalog.json"));
  for (const [folder, mine, least] of [["more-apps", c => c.lib === "fdroid", 900], ["more-sites", c => c.device === "desktop" && c.license, 750]]) {
    const own = cat.clips.filter(mine), rows = read(`licenses/${folder}.md`).split("\n").filter(l => /^\| .*https:/.test(l)).map(l => l.split(" | "));
    const text = new Map(rows.map(r => [r.find(x => x.startsWith("https://")), r.at(-1).replace(" |", "")]));
    assert.ok(own.length >= least);
    for (const c of own) {
      assert.match(c.license, /^(MIT|Apache|GPL|AGPL|LGPL|BSD|MPL|ISC|CC0|CC-BY|Unlicense|EUPL|WTFPL|Zlib|0BSD|EPL|NCSA|Artistic|Beerware|CECILL|OSL|X11)/i, c.title);
      assert.ok(text.get(c.source), c.title);
    }
    const bare = [...text.values()].filter(f => f === "see the repository").length; // the catalogue names the licence, the repository has no file for it
    assert.ok(bare < 20);
    for (const f of new Set(text.values())) if (f !== "see the repository") assert.ok(read(`licenses/${folder}/${f}`).length > 100, f);
  }
});

test("open-source apps are on phones, licensed, and found by the agent", async () => {
  const cat = JSON.parse(readFileSync(new URL("../data/catalog.json", import.meta.url)));
  const own = cat.clips.filter(c => c.lib === "openapps");
  assert.ok(own.length > 45 && own.some(c => c.device === "android"));
  for (const c of own) {
    assert.ok(["android", "iphone"].includes(c.device) && c.screens.length > 1, c.title);
    assert.ok(c.license && c.source.startsWith("https://github.com/"), c.title);
    assert.ok(readFileSync(new URL(`../data/licenses/apps/${c.app.slice(5)}.txt`, import.meta.url), "utf8").length > 500, c.title);
  }
  const found = JSON.parse((await call("search_screens", { query: "weather", device: "android" })).content[0].text);
  assert.ok(found.total > 0);
  const seen = await call("learn_from_selection", { ids: [found.results[0].screens[0]] });
  assert.ok(seen.content.some(x => x.type === "image"));
  assert.match(seen.content.at(-1).text, /Android apps/);
});

test("naming an app is enough to learn from it", async () => {
  const text = r => r.content.map(x => x.text || "").join("\n");
  const one = await call("learn_from_app", { apps: ["duolingo"], focus: "streak" });
  assert.equal(one.content.filter(x => x.type === "image").length, 12);
  assert.match(text(one), /Duolingo/); assert.match(text(one), /save_style/); assert.match(text(one), /streak/i);
  const two = await call("learn_from_app", { apps: ["Duolingo", "airbnb"] });
  for (const n of ["Duolingo", "Airbnb"]) assert.ok(two.content.filter(x => x.text?.includes(` · ${n} · `)).length >= 4, n);
  const no = await call("learn_from_app", { apps: ["zzqx app"] });
  assert.ok(no.isError); assert.match(text(no), /not in the library/);
  const many = await call("learn_from_app", { apps: ["goog"] });
  assert.ok(many.isError); assert.match(text(many), /could be: /);
});

test("the docs page names every tool and nothing else", async () => {
  const src = readFileSync(new URL("../web/app.js", import.meta.url), "utf8"), list = src.slice(src.indexOf("const TOOLS = ["), src.indexOf("function docs("));
  assert.deepEqual([...list.matchAll(/^ {2}\["(\w+)"/gm)].map(m => m[1]).sort(), (await client.listTools()).tools.map(t => t.name).sort());
  assert.match((await (await fetch(`${base}/api/info`)).json()).server, /server\/mcp\.mjs$/);
});
