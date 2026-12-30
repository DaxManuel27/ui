#!/usr/bin/env node
// MCP server: gives an agent the user's selection, records what it learns from
// it, and compiles its screens for Figma. Also starts the web app.
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { LANGUAGE, Style, checkStyle, payload, script, styleShape } from "./design.mjs";
import { PORT, appScreens, apps, clips, findApps, getJob, getSelection, getStyles, measure, resolve, saveStyle, screenFile, search, setJob, setSelection } from "./store.mjs";
import { startWeb } from "./web.mjs";

const url = `http://localhost:${PORT}`;
const say = v => ({ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 1) });
const picture = s => [say(`${s.id} · ${s.app.name} · ${s.clip.title} · ${s.clip.lib ? `screen ${s.n + 1}` : `${s.t}s`}`), { type: "image", mimeType: "image/webp", data: readFileSync(screenFile(s.id)).toString("base64") }];
const fail = m => ({ isError: true, content: [say(m)] });
const reply = (...c) => ({ content: c.flat() });
const pick = refs => {
  const bad = refs.filter(r => !resolve(r).length);
  return { screens: [...new Map(refs.flatMap(resolve).map(s => [s.id, s])).values()], bad };
};
const clipInfo = c => ({ recording: c.code, app: resolve(c.code)[0]?.app.name, title: c.title, screens: c.screens.map((_, i) => `${c.code}-${i}`), tags: c.tags, description: c.desc });

const server = new McpServer({ name: "open-ui-studio", version: "1.0.0" }, {
  instructions: `Design the user's own app in Figma from real app screens, picked by them or taken from an app they name.
When they name an app ("like Duolingo", "inspired by Headspace"), start with learn_from_app: nothing has to be saved in the browser first. Then save_style -> design_in_figma.
When they picked screens, the order is: get_selection (what they picked and what they are building) -> learn_from_selection (study the images) -> save_style (record what you learned) -> design_in_figma (send screens). If nothing is selected, send them to ${url}, or find screens with search_screens and offer to select them.
Learn structure, hierarchy, spacing, depth and behaviour. Do not copy a reference's logo, mascot, illustrations, wording or brand colours into the user's app.`,
});
const RO = { readOnlyHint: true, openWorldHint: false };
const LOCAL = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

server.registerTool("search_screens", {
  title: "Search app screens", annotations: RO,
  description: `Search ${clips.length} recordings and landing pages, ${apps.filter(a => a.kind === "apps").length} apps among them, by what is on screen: "paywall", "onboarding progress", "bottom sheet". For landing pages, set device to desktop and search by subject or look: "coffee", "luxury", "AI agent". Returns screen ids; look at them with view_screens.`,
  inputSchema: { query: z.string().default(""), app: z.string().optional().describe("Exact app name"), tags: z.array(z.string()).optional().describe("All must match, e.g. Onboarding, Bottom Sheet, Carousel"), device: z.enum(["iphone", "android", "watch", "web", "desktop"]).optional().describe("web is websites opened on a phone, desktop is landing pages at laptop size, android is open-source Android apps, found by app name, category or purpose. The library has no iPad screens"), kind: z.enum(["apps", "sites", "landing", "motion"]).default("apps"), limit: z.number().int().min(1).max(50).default(12) },
}, async a => { const r = search(a); return reply(say({ total: r.total, results: r.clips.map(clipInfo) })); });

server.registerTool("list_apps", {
  title: "List apps", annotations: RO, description: "List the apps in the library with how many screens each has.",
  inputSchema: { category: z.string().optional(), kind: z.enum(["apps", "sites", "landing", "motion"]).default("apps") },
}, async ({ category, kind }) => reply(say(apps.filter(a => a.kind === kind && (!category || a.category.toLowerCase() === category.toLowerCase())).map(a => `${a.name} (${a.category || "no category"}, ${a.screens} screens)`).join("\n") || "No apps match.")));

server.registerTool("view_screens", {
  title: "View screens", annotations: RO, description: "See screens as images. Pass screen ids, or a recording code for all of its screens. Up to 12 at a time.",
  inputSchema: { ids: z.array(z.string()).min(1).max(12) },
}, async ({ ids }) => {
  const { screens, bad } = pick(ids);
  if (!screens.length) return fail(`No such screens: ${bad.join(", ")}`);
  return reply(screens.slice(0, 12).flatMap(picture), bad.length ? [say(`Not found: ${bad.join(", ")}`)] : [], screens.length > 12 ? [say(`Not shown: ${screens.slice(12).map(s => s.id).join(", ")}`)] : []);
});

server.registerTool("get_selection", {
  title: "Get the user's selection", annotations: RO, description: "The screens the user picked in the browser, their notes on each, and the brief for the app they are building.", inputSchema: {},
}, async () => {
  const s = getSelection();
  if (!s.items.length) return reply(say(`Nothing is selected yet. The user can pick screens at ${url}, or you can use search_screens and select_screens.`));
  return reply(say({ brief: s.brief, items: s.items.map(i => { const [x] = resolve(i.id); return { id: i.id, app: x.app.name, title: x.clip.title, note: i.note || undefined }; }) }));
});

server.registerTool("select_screens", {
  title: "Change the selection", annotations: LOCAL, description: "Set the selection and brief when the user names screens in chat or pastes ids. Notes are what the user likes about a screen, in their words. The browser shows the change.",
  inputSchema: {
    items: z.array(z.object({ id: z.string(), note: z.string().optional() })).optional(), mode: z.enum(["add", "replace"]).default("add"),
    brief: z.object({ name: z.string(), about: z.string(), color: z.string(), font: z.string(), screens: z.string() }).partial().optional().describe("Only the fields given are changed"),
  },
}, async ({ items = [], mode, brief }) => {
  const { bad } = pick(items.map(i => i.id));
  if (bad.length) return fail(`No such screens: ${bad.join(", ")}. Nothing was changed.`);
  const now = getSelection(), merged = new Map((mode === "add" || !items.length ? now.items : []).map(i => [i.id, i]));
  for (const i of items) for (const s of resolve(i.id)) merged.set(s.id, { id: s.id, note: i.note ?? merged.get(s.id)?.note });
  const out = setSelection({ items: [...merged.values()], brief: { ...now.brief, ...brief } });
  return reply(say(`${out.items.length} screens selected: ${out.items.map(i => i.id).join(", ")}`));
});

const KINDS = ["apps", "sites", "landing", "motion"];
/** Screens as images with their measurements, then what to work out from them. */
function study(screens, { notes = new Map(), offset = 0, brief, next = `Call again with offset ${offset + 12} before saving.` }) {
  const page = screens.slice(offset, offset + 12), out = [];
  for (const s of page) {
    const m = measure(s.id);
    out.push(...picture(s), say({ note: notes.get(s.id) || undefined, measured: { colours: m.palette.map(([h, n]) => `${h} ${Math.round(n * 100)}%`).join(", "), accents: m.accents, theme: m.dark ? "dark" : "light", inkCoverage: m.ink, verticalBlocks: m.blocks, medianGapPt: m.gap } }));
  }
  for (const c of new Set(page.map(s => s.clip))) out.push(say({ recording: c.code, behaviour: c.desc, tags: c.tags }));
  const more = screens.length > offset + 12;
  out.push(say(`${more ? `Showing ${offset + 1} to ${offset + page.length} of ${screens.length}. ${next}\n\n` : ""}What to work out from these ${screens.length} screens:
1. What do they share? Look at where the main action sits, how many things compete on a screen, how a heading relates to what follows, how groups are separated, and how surfaces lift off the ground.
2. How is colour rationed? Note the share of ground, surface and accent, and what the accent is saved for.
3. What does the user's note single out? Notes outrank your own reading.
4. Where do they disagree? Pick the side that suits the user's app and say so in the summary.
Measurements come from pixels. Gaps are rough, so trust the image when they disagree.
${page.some(s => s.clip.device === "desktop") ? "Some of these are laptop landing pages. If the user wants a landing page, save a style for it with its own name and pass device \"desktop\" to design_in_figma. If they want phone screens, take the hierarchy, colour, type pairing and rhythm, and rework wide layouts for one column.\n" : ""}${page.some(s => s.clip.device === "android") ? "Some of these are Android apps. design_in_figma draws iPhone screens, so take the hierarchy, spacing and colour, and use iPhone navigation and controls.\n" : ""}Then call save_style. Every principle needs the ids of screens that show it. Take the roles colour plays here, and fill them with the user's own brand colour.
Brief: ${JSON.stringify(brief)}`));
  return out;
}

server.registerTool("learn_from_app", {
  title: "Learn from an app by name", annotations: RO,
  description: "Use a named app, website or landing page as inspiration: \"make it feel like Duolingo\", \"mix Headspace and Linear\". Returns 12 screens that show its range, measured colours and spacing, and how it moves. Nothing has to be selected first. Then call save_style with what you learned.",
  inputSchema: {
    apps: z.array(z.string().min(1)).min(1).max(4).describe("Names as the user said them"), focus: z.string().default("").describe("What to look at, e.g. onboarding, paywall, progress. Leave empty for the whole app"),
    offset: z.number().int().min(0).default(0).describe("For more screens of the same apps"),
  },
}, async ({ apps: names, focus, offset }) => {
  const found = [], said = [];
  for (const n of names) {
    const hits = findApps(n);
    if (!hits.length) said.push(`"${n}" is not in the library. Try search_screens with what it is for, and offer the user the closest apps.`);
    else if (hits.length > 1 && hits.some(a => a.name.toLowerCase() !== hits[0].name.toLowerCase())) said.push(`"${n}" could be: ${hits.slice(0, 12).map(a => a.name).join(", ")}. Call again with one of these names.`);
    else found.push(hits.sort((x, y) => KINDS.indexOf(x.kind) - KINDS.indexOf(y.kind))[0]); // the app itself, rather than its website or brand film
  }
  if (!found.length) return fail(said.join("\n"));
  const sets = found.map(a => ({ a, ...appScreens(a.id, focus) })), mixed = [];
  for (let i = 0; sets.some(s => s.screens[i]); i++) for (const s of sets) if (s.screens[i]) mixed.push(s.screens[i]);
  if (offset >= mixed.length) return fail(`There are only ${mixed.length} screens.`);
  for (const s of sets) {
    said.push(`${s.a.name}: ${s.a.intro || s.a.category}`);
    if (!s.matched) said.push(`Nothing in ${s.a.name} matches "${focus}", so these are its screens in general. Say so to the user.`);
  }
  return reply(say(said.join("\n")), study(mixed, { offset, brief: getSelection().brief, next: `12 are enough for a style. For more, call again with offset ${offset + 12}.` }));
});

server.registerTool("learn_from_selection", {
  title: "Learn from the selection", annotations: RO,
  description: "Study the selected screens: every image, measured colours and spacing, how each one moves, and the user's notes. Then call save_style with what you learned.",
  inputSchema: { ids: z.array(z.string()).optional().describe("Study these instead of the selection"), offset: z.number().int().min(0).default(0) },
}, async ({ ids, offset }) => {
  const sel = getSelection(), notes = new Map(sel.items.map(i => [i.id, i.note]));
  const { screens, bad } = pick(ids?.length ? ids : sel.items.map(i => i.id));
  if (!screens.length) return fail(bad.length ? `No such screens: ${bad.join(", ")}` : `Nothing is selected. The user can pick screens at ${url}.`);
  return reply(study(screens, { notes, offset, brief: sel.brief }));
});

server.registerTool("save_style", {
  title: "Save what was learned", annotations: LOCAL,
  description: "Record the style learned from the selection as principles and tokens. Checked for text contrast. Saving under an existing name replaces it.",
  inputSchema: styleShape,
}, async a => {
  const { bad } = pick([...a.sources, ...a.principles.flatMap(p => p.evidence)]);
  if (bad.length) return fail(`These ids are not in the library: ${[...new Set(bad)].join(", ")}. Not saved.`);
  const low = checkStyle(a);
  if (low.length) return fail(`Not saved. Fix these contrast failures:\n${low.join("\n")}`);
  const { name, ...style } = a;
  saveStyle(name, style);
  return reply(say(`Saved "${name}". Next, call design_in_figma with style "${name}".`));
});

server.registerTool("get_style", {
  title: "Get a learned style", annotations: RO, description: "Read a saved style, or list them all when no name is given.", inputSchema: { name: z.string().optional() },
}, async ({ name }) => {
  const all = getStyles();
  if (!name) return reply(say(Object.entries(all).map(([n, s]) => `${n}: ${s.summary}`).join("\n") || "No styles saved yet."));
  return Object.hasOwn(all, name) ? reply(say({ name, ...all[name] })) : fail(`No style called "${name}". Saved: ${Object.keys(all).join(", ") || "none"}`);
});

server.registerTool("design_in_figma", {
  title: "Design screens in Figma", annotations: LOCAL,
  description: `Build editable iPhone screens or laptop landing pages in Figma for the user's app from a saved style: auto layout, colour and radius variables, text styles and button components.
via "plugin" queues them for the Open UI Studio plugin, which draws them in whichever file it is open in. via "script" returns code for the official Figma MCP server: pass it unchanged to use_figma.

${LANGUAGE}`,
  inputSchema: {
    app: z.string().min(1).max(60).describe("The user's app name. Names the Figma page, variables and text styles"), style: z.string().describe("Name of a saved style"),
    screens: z.array(z.object({ name: z.string().min(1), background: z.string().optional(), statusColor: z.string().optional(), children: z.array(z.looseObject({ type: z.string() })).min(1) })).min(1).max(8),
    device: z.enum(["iphone", "desktop"]).default("iphone").describe("desktop draws landing pages 1440 wide. One device per call"),
    via: z.enum(["plugin", "script"]).default("plugin"),
  },
}, async ({ app, style, screens, device, via }) => {
  const all = getStyles();
  if (!Object.hasOwn(all, style)) return fail(`No style called "${style}". Saved: ${Object.keys(all).join(", ") || "none, call save_style first"}`);
  const saved = Style.omit({ name: true }).safeParse(all[style]);
  if (!saved.success) return fail(`The saved style "${style}" is damaged. Save it again.`);
  let p;
  try { p = payload(app, saved.data, screens, device); } catch (e) { return fail(`Nothing was sent. Fix these:\n${e.message}`); }
  if (via === "script") {
    const code = script(p);
    if (code.length > 50000) return fail(`This script is ${code.length} characters and use_figma takes 50000. Send fewer screens per call; they land side by side on the same page.`);
    return reply(say("Pass the next block unchanged as `code` to the Figma MCP server's use_figma, with the target fileKey. Load Figma's own use_figma guidance first."), say(code));
  }
  const job = { id: `${Date.now()}`, status: "waiting", app, screens: screens.map(s => s.name), payload: p };
  setJob(job);
  return reply(say(`Queued ${screens.length} screens as job ${job.id}. They are drawn once the Open UI Studio plugin is open in a Figma file (Plugins > Development > Open UI Studio). Check with figma_status.`));
});

server.registerTool("figma_status", { title: "Check the Figma job", annotations: RO, description: "Whether the plugin has drawn the last queued screens.", inputSchema: {} },
  async () => { const j = getJob(); if (!j) return reply(say("Nothing has been queued.")); const { payload: _, ...rest } = j; return reply(say(rest)); });

server.registerPrompt("design-my-app", { title: "Design my app from my selection", description: "Learn from the selected screens and design your app in Figma", argsSchema: { screens: z.string().optional().describe("Which screens to design") } },
  ({ screens }) => ({ messages: [{ role: "user", content: { type: "text", text: `Use Open UI Studio. Read my selection, study the screens, save the style you learn, and design ${screens || "the screens in my brief"} for my app in Figma. Tell me which principles you took from which screens.` } }] }));

server.registerPrompt("inspired-by", { title: "Take inspiration from an app", description: "Learn from an app you name and design yours in Figma", argsSchema: { app: z.string().describe("An app in the library, such as Duolingo"), design: z.string().describe("What to design, and for which app") } },
  ({ app, design }) => ({ messages: [{ role: "user", content: { type: "text", text: `Use Open UI Studio. Learn from ${app}, save the style, and design this in Figma: ${design}. Tell me which principles you took from which screens.` } }] }));

// One web app is enough: when another session already runs it, share that one.
await startWeb().catch(e => console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is in use, so this session shares the web app already there.` : e));
await server.connect(new StdioServerTransport());
