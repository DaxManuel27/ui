// The contract between the model and Figma: the learned-style schema, the screen
// language, and the compiler that turns both into something Figma can run.
import { readFileSync } from "node:fs";
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "use #RRGGBB");
const type = z.object({ size: z.number().min(9).max(160), line: z.number().min(9).max(180), weight: z.number().min(100).max(900), tracking: z.number().min(-10).max(20).optional().describe("percent") });
export const TEXT_STYLES = ["display", "title", "heading", "body", "label", "caption", "button"];
export const styleShape = {
  name: z.string().min(1).max(60).describe("Short name for this style, e.g. 'Playful learning'"),
  sources: z.array(z.string()).min(1).describe("Screen ids this was learned from, e.g. 1601675989-2"),
  summary: z.string().describe("Two or three sentences on what makes these screens work"),
  principles: z.array(z.object({
    rule: z.string().describe("A rule specific enough to follow or break, e.g. 'One full-width action, pinned 34pt from the bottom'"),
    evidence: z.array(z.string()).min(1).describe("Ids of the screens that show it"),
  })).min(3).max(14),
  colors: z.object({
    background: hex, surface: hex.describe("cards, fields, chips"), text: hex, muted: hex.describe("secondary text"), border: hex,
    primary: hex, onPrimary: hex.describe("text on primary"), accent: hex, onAccent: hex,
    success: hex.optional(), danger: hex.optional(),
  }).describe("The user's own brand colours in the roles the references give colour. Never a reference app's brand colour unless asked."),
  type: z.object({ family: z.string().describe("A font available in Figma. Use the brief's font if there is one"), styles: z.object(Object.fromEntries(TEXT_STYLES.map(k => [k, type]))) }),
  spacing: z.object({ margin: z.number(), gap: z.number().describe("between related items"), section: z.number().describe("between groups"), card: z.number().describe("card padding") }),
  radius: z.object({ card: z.number(), button: z.number(), chip: z.number(), input: z.number() }),
  depth: z.enum(["flat", "border", "shadow", "ledge"]).describe("How surfaces lift. ledge = thick bottom edge, as on chunky game-like buttons"),
  button: z.object({ height: z.number().min(36).max(72) }),
  motion: z.array(z.string()).optional().describe("Motion worth keeping, from the recordings"),
  avoid: z.array(z.string()).optional(),
};
export const Style = z.object(styleShape);

const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [.2126, .7152, .0722][i], 0);
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
/** Contrast failures in a style, worded so the model can fix them. */
export function checkStyle(s) {
  const c = s.colors, out = [];
  for (const [fg, bg, min] of [["text", "background", 4.5], ["text", "surface", 4.5], ["muted", "background", 4.5], ["muted", "surface", 4.5], ["onPrimary", "primary", 4.5], ["onAccent", "accent", 4.5], ["primary", "background", 3]]) {
    const r = contrast(c[fg], c[bg]);
    if (r < min) out.push(`${fg} ${c[fg]} on ${bg} ${c[bg]} is ${r.toFixed(2)}:1, needs ${min}:1`);
  }
  return out;
}

export const LANGUAGE = `Each screen is { name, background?, statusColor?, children: [node] } on a 393 x 852 iPhone frame, with the status bar and home indicator added for you. With device "desktop" it is a landing page 1440 wide and as tall as its content: use siteHeader, sections, then siteFooter.
Colours are style tokens (background surface text muted border primary onPrimary accent onAccent success danger) or #RRGGBB. gap and pad take numbers or space tokens (margin gap section card). radius takes a number or card/button/chip/input. width/height: a number, "fill" or omitted to hug. Text styles: ${TEXT_STYLES.join(" ")}. Icons are Lucide names.
Nodes (every node is { type, ... }; opacity works on all):
 stack    dir: row|column, gap, pad: n | [v,h] | [t,r,b,l], align: start|center|end, justify: start|center|end|between, fill, radius, stroke, strokeWidth, width, height, children
 card     a surface stack, full width by default; same options, children
 text     text, style, color, align: left|center|right, width
 button   label, variant: primary|secondary|ghost, width
 icon     icon, size, color
 badge    icon or text, fill, color, size, radius   (icon on a coloured shape)
 chip     label, icon, selected
 input    label, value, placeholder, icon, focused
 progress value 0-1, height, color, track, width
 ring     value 0-1, size, thickness, label, caption, color
 bars     values, labels, active (index), height, color
 listRow  title, subtitle, icon | initials, iconFill, iconColor, value, trailing (icon), toggle (bool)
 stat     value, label, icon, color, fill
 navBar   title, left, right (icons)
 tabBar   items: [{icon,label}], active
 toggle   on      section  a full-width band of a page; same options as stack. Side padding is 120 on desktop
 grid     columns 1-6, gap, children (equal widths; short last rows stay aligned)
 image    label (what the picture should show), height, width, fill, color, radius. A space for the user's own picture
 siteHeader brand, links: [text], action (button label), fill, color
 siteFooter brand, about, columns: [{title, links: [text]}], note, fill, color
 divider      spacer size (omit size to push what follows to the bottom)
 svg      svg (original artwork only, with width, height and viewBox), width, name
Put body content in one stack with width "fill" and pad [n,"margin"]; give it height "fill" when it holds a growing spacer.
On desktop: save a separate style with larger type (display 64-120, body 17-20) and wider spacing. Buttons hug their label. Give long headlines and paragraphs a width (640-900) so lines stay readable. Two-column heroes are a row stack of two width "fill" stacks. Do not use growing spacers in a column.`;

const icons = JSON.parse(readFileSync(new URL("./figma/icons.json", import.meta.url), "utf8"));
const iconPaths = n => icons[n].map(([t, a]) => `<${t} ${Object.entries(a).filter(([k]) => k !== "key").map(([k, v]) => `${k}="${v}"`).join(" ")}/>`).join("");
const near = n => Object.keys(icons).filter(k => n.split("-").some(w => w.length > 2 && k.split("-").includes(w))).slice(0, 6);

const COLORS = ["background", "surface", "text", "muted", "border", "primary", "onPrimary", "accent", "onAccent", "success", "danger", "none"];
const num = v => typeof v === "number" && Number.isFinite(v);
const space = v => num(v) || ["margin", "gap", "section", "card"].includes(v);
const is = {
  color: v => COLORS.includes(v) || /^#[0-9a-fA-F]{6}$/.test(v), icon: v => Object.hasOwn(icons, v), str: v => typeof v === "string" || num(v), num, space,
  pad: v => space(v) || (Array.isArray(v) && [2, 4].includes(v.length) && v.every(space)),
  radius: v => num(v) || ["card", "button", "chip", "input"].includes(v), size: v => num(v) || v === "fill",
  unit: v => num(v) && v >= 0 && v <= 1, bool: v => typeof v === "boolean", style: v => TEXT_STYLES.includes(v),
  variant: v => ["primary", "secondary", "ghost"].includes(v), dir: v => ["row", "column"].includes(v),
  align: v => ["start", "center", "end"].includes(v), justify: v => ["start", "center", "end", "between"].includes(v), textAlign: v => ["left", "center", "right"].includes(v),
  nums: v => Array.isArray(v) && v.length > 0 && v.every(num), strs: v => Array.isArray(v) && v.every(is.str), nodes: Array.isArray,
  cols: v => is.int(v) && v >= 1 && v <= 6, int: v => Number.isInteger(v), columns: v => Array.isArray(v) && v.length <= 5 && v.every(c => is.str(c?.title) && is.strs(c?.links)),
  items: v => Array.isArray(v) && v.length > 0 && v.every(i => is.str(i?.label)), svg: v => typeof v === "string" && /^\s*<svg[\s>]/.test(v) && !/<(script|image|foreignObject)|href=/i.test(v),
};
const box = { dir: "dir", gap: "space", pad: "pad", align: "align", justify: "justify", fill: "color", radius: "radius", stroke: "color", strokeWidth: "num", width: "size", height: "size", children: "nodes" };
// "!" marks a required property
const NODES = {
  stack: box, card: box,
  text: { text: "str!", style: "style", color: "color", align: "textAlign", width: "size" },
  button: { label: "str!", variant: "variant", width: "size" },
  icon: { icon: "icon!", size: "num", color: "color" },
  badge: { icon: "icon", text: "str", fill: "color", color: "color", size: "num", radius: "radius" },
  chip: { label: "str!", icon: "icon", selected: "bool" },
  input: { label: "str", value: "str", placeholder: "str", icon: "icon", focused: "bool" },
  progress: { value: "unit!", height: "num", color: "color", track: "color", width: "size" },
  ring: { value: "unit!", size: "num", thickness: "num", label: "str", labelStyle: "style", labelColor: "color", caption: "str", color: "color", track: "color" },
  bars: { values: "nums!", labels: "strs", active: "num", height: "num", color: "color" },
  listRow: { title: "str!", subtitle: "str", icon: "icon", initials: "str", iconFill: "color", iconColor: "color", iconRadius: "radius", value: "str", valueColor: "color", trailing: "icon", toggle: "bool" },
  stat: { value: "str!", label: "str!", icon: "icon", color: "color", fill: "color" },
  navBar: { title: "str", left: "icon", right: "icon" }, tabBar: { items: "items!", active: "num" },
  section: box, grid: { columns: "cols", gap: "space", children: "nodes!" }, image: { label: "str!", width: "size", height: "size", fill: "color", color: "color", radius: "radius" },
  siteHeader: { brand: "str!", links: "strs", action: "str", fill: "color", color: "color" }, siteFooter: { brand: "str!", about: "str", columns: "columns", note: "str", fill: "color", color: "color" },
  toggle: { on: "bool" }, divider: {}, spacer: { size: "num" }, svg: { svg: "svg!", width: "num" },
};

const noIcon = (path, v) => `${path}: no Lucide icon "${v}"${near(String(v)).length ? `. Close: ${near(String(v)).join(", ")}` : ""}`;

/** Check screens and collect what they use. Errors carry a path such as "Home > children[2]". */
export function inspect(screens) {
  const errors = [], used = new Set(["signal", "wifi", "battery-full"]), uses = new Set();
  const useIcon = i => used.add(i);
  const walk = (n, path, depth) => {
    if (depth > 24) return errors.push(`${path}: nested too deeply`);
    const spec = n && Object.hasOwn(NODES, n.type) ? NODES[n.type] : null;
    if (!spec) return errors.push(`${path}: unknown type ${JSON.stringify(n?.type)}. Types: ${Object.keys(NODES).join(", ")}`);
    if (n.opacity != null && !is.unit(n.opacity)) errors.push(`${path}.opacity: use 0 to 1`);
    for (const k of Object.keys(n)) if (!["type", "name", "opacity"].includes(k) && !Object.hasOwn(spec, k)) errors.push(`${path}.${k}: not a property of ${n.type} (${Object.keys(spec).join(", ") || "none"})`);
    for (const [k, rule] of Object.entries(spec)) {
      const kind = rule.replace("!", ""), v = n[k];
      if (v == null) { if (rule.endsWith("!")) errors.push(`${path}.${k}: required`); continue; }
      if (!is[kind](v)) errors.push(kind === "icon" ? noIcon(`${path}.${k}`, v) : `${path}.${k}: ${JSON.stringify(v)?.slice(0, 80)} is not a valid ${kind}`);
      else if (kind === "icon") useIcon(v);
      else if (kind === "items") v.forEach((i, j) => (is.icon(i.icon) ? useIcon(i.icon) : errors.push(noIcon(`${path}.items[${j}].icon`, i.icon))));
    }
    if (n.type === "button") uses.add(n.variant || "primary");
    if (n.type === "siteHeader" && n.action) uses.add("primary");
    if (n.type === "image") used.add("image");
    if (Array.isArray(n.children)) n.children.forEach((c, i) => walk(c, `${path}.children[${i}]`, depth + 1));
  };
  for (const s of screens) {
    for (const k of ["background", "statusColor"]) if (s[k] != null && !is.color(s[k])) errors.push(`${s.name}.${k}: not a colour`);
    s.children.forEach((c, i) => walk(c, `${s.name} > children[${i}]`, 0));
  }
  return { errors, icons: [...used], uses: [...uses] };
}

const darken = h => "#" + [1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * .78).toString(16).padStart(2, "0")).join("").toUpperCase();
export function payload(app, style, screens, device = "iphone") {
  const { errors, icons: list, uses } = inspect(screens);
  if (errors.length) throw new Error(errors.slice(0, 20).join("\n"));
  return {
    app, device, uses, screens, icons: Object.fromEntries(list.map(i => [i, iconPaths(i)])),
    style: { colors: { success: "#1F9D55", danger: "#D92D20", ...style.colors, primaryEdge: darken(style.colors.primary) }, type: style.type, spacing: style.spacing, radius: style.radius, depth: style.depth, button: style.button },
  };
}
/** One self-contained use_figma script. The builder is minified because an agent has to repeat it. */
export const script = p => `${readFileSync(new URL("./figma/runtime.min.js", import.meta.url), "utf8").trim()}\nreturn await buildInFigma(figma, ${JSON.stringify(p)});`;
