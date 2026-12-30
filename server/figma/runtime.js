// Builds screens in Figma from a payload made by design.mjs. Runs unchanged in
// the Figma plugin and inside a use_figma script, so it takes `figma` as an argument.
async function buildInFigma(figma, P) {
  // phone and laptop versions of one app keep their own tokens, text styles and buttons
  const S = P.style, D = P.device === "desktop", K = D ? " desktop" : "", made = [], warn = [];
  const rgb = h => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255 });

  // fonts: closest available weight of the requested family, else Inter
  const all = (await figma.listAvailableFontsAsync()).map(f => f.fontName);
  const W = { thin: 100, extralight: 200, light: 300, regular: 400, book: 400, medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, heavy: 800, black: 900 };
  let family = S.type.family, faces = all.filter(f => f.family === family);
  if (!faces.length) { warn.push(`Font "${family}" is not available in Figma, so Inter was used.`); family = "Inter"; faces = all.filter(f => f.family === "Inter"); }
  const face = w => faces.map(f => [Math.abs((W[f.style.toLowerCase().replace(/[\s-]/g, "")] || 9999) - w), f]).sort((a, b) => a[0] - b[0])[0][1];

  // variables
  const cols = await figma.variables.getLocalVariableCollectionsAsync();
  const name = `${P.app}${K} tokens`;
  let col = cols.find(c => c.name === name);
  if (!col) col = figma.variables.createVariableCollection(name);
  const mode = col.modes[0].modeId, have = {};
  for (const id of col.variableIds) { const v = await figma.variables.getVariableByIdAsync(id); if (v) have[v.name] = v; }
  const V = {};
  const token = (key, type, value, scopes) => {
    const v = have[key] || figma.variables.createVariable(key, col, type);
    v.scopes = scopes; v.setValueForMode(mode, value); return (V[key] = v);
  };
  for (const [k, h] of Object.entries(S.colors)) token("color/" + k, "COLOR", rgb(h), ["ALL_FILLS", "STROKE_COLOR"]);
  for (const [k, n] of Object.entries(S.radius)) token("radius/" + k, "FLOAT", n, ["CORNER_RADIUS"]);
  for (const [k, n] of Object.entries(S.spacing)) token("space/" + k, "FLOAT", n, ["GAP"]);
  const paint = c => {
    if (!c || c === "none") return [];
    const v = V["color/" + c];
    const p = { type: "SOLID", color: rgb(v ? S.colors[c] : c) };
    return [v ? figma.variables.setBoundVariableForPaint(p, "color", v) : p];
  };

  // text styles
  const styleOf = new Map(), T = {}, old = await figma.getLocalTextStylesAsync();
  for (const [k, t] of Object.entries(S.type.styles)) {
    const f = face(t.weight); await figma.loadFontAsync(f);
    const n = `${P.app}${K}/${k}`;
    const s = old.find(x => x.name === n) || figma.createTextStyle();
    s.name = n; s.fontName = f; s.fontSize = t.size;
    s.lineHeight = { unit: "PIXELS", value: t.line };
    s.letterSpacing = { unit: "PERCENT", value: t.tracking || 0 };
    T[k] = s;
  }

  const frame = (dir, o = {}) => {
    const f = figma.createFrame();
    f.layoutMode = dir === "row" ? "HORIZONTAL" : "VERTICAL";
    f.primaryAxisSizingMode = f.counterAxisSizingMode = "AUTO";
    f.fills = paint(o.fill); f.name = o.name || dir; f.clipsContent = false;
    return f;
  };
  const num = (n, prop, val, kind) => {
    const v = typeof val === "string" ? V[`${kind}/${val}`] : null;
    const value = typeof val === "string" ? (kind === "radius" ? S.radius : S.spacing)[val] : val;
    for (const p of [].concat(prop)) { n[p] = value || 0; if (v) n.setBoundVariable(p, v); }
  };
  const round = (n, r) => num(n, ["topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius"], r, "radius");
  const pad = (n, p) => {
    if (p == null) return;
    const a = Array.isArray(p) ? (p.length === 4 ? p : [p[0], p[1], p[0], p[1]]) : [p, p, p, p];
    ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"].forEach((k, i) => num(n, k, a[i], "space"));
  };
  const depth = n => {
    if (S.depth === "border") { n.strokes = paint("border"); n.strokeWeight = 1; }
    if (S.depth === "ledge") { n.strokes = paint("border"); n.strokeWeight = 2; n.strokeBottomWeight = 4; }
    if (S.depth === "shadow") n.effects = [{ type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: .08 }, offset: { x: 0, y: 4 }, radius: 16, spread: 0, visible: true, blendMode: "NORMAL" }];
  };
  const text = (str, style, color, align) => {
    const t = figma.createText(); t.fontName = T[style].fontName; t.characters = String(str);
    t.fills = paint(color || "text"); t.name = String(str).slice(0, 40);
    if (align) t.textAlignHorizontal = align.toUpperCase();
    styleOf.set(t.id, T[style].id); return t;
  };
  const icon = (n, size, color) => {
    const f = figma.createNodeFromSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P.icons[n]}</svg>`); f.name = "icon/" + n; f.fills = [];
    f.resize(size, size);
    for (const v of f.findAll(x => "strokes" in x && x.strokes.length)) v.strokes = paint(color || "text");
    return f;
  };
  // add a child, then size it: FILL is only legal once it sits in an auto-layout parent
  const add = async (parent, n, w, h) => {
    parent.appendChild(n);
    if (n.type === "TEXT") {
      await n.setTextStyleIdAsync(styleOf.get(n.id));
      if (w === "fill") { n.layoutSizingHorizontal = "FILL"; n.textAutoResize = "HEIGHT"; }
      if (typeof w === "number") { n.textAutoResize = "HEIGHT"; n.resize(w, n.height); }
      return n;
    }
    if (typeof w === "number" || typeof h === "number") n.resize(typeof w === "number" ? w : Math.max(1, n.width), typeof h === "number" ? h : Math.max(1, n.height));
    const auto = n.layoutMode && n.layoutMode !== "NONE";
    if (w === "fill") n.layoutSizingHorizontal = "FILL"; else if (typeof w !== "number" && auto && typeof h === "number") n.layoutSizingHorizontal = "HUG";
    if (h === "fill") n.layoutSizingVertical = "FILL"; else if (typeof h !== "number" && auto && typeof w === "number") n.layoutSizingVertical = "HUG";
    return n;
  };
  const center = f => { f.primaryAxisAlignItems = f.counterAxisAlignItems = "CENTER"; return f; };

  // page + components
  const pageName = P.app;
  let page = figma.root.children.find(p => p.name === pageName);
  if (!page) {
    const first = figma.root.children[0];
    if (figma.root.children.length === 1 && first.id === figma.currentPage.id && !first.children.length) { page = first; page.name = pageName; }
    else { page = figma.createPage(); page.name = pageName; }
  }
  await figma.setCurrentPageAsync(page);
  let right = page.children.reduce((m, n) => Math.max(m, n.x + n.width), -80);

  const B = {
    primary: ["primary", "onPrimary"], secondary: ["surface", "text"], ghost: ["none", "primary"],
  };
  const comps = {};
  for (const [k, [bg, fg]] of Object.entries(B)) {
    const n = `Button${K}/${k}`;
    let c = page.findOne(x => x.type === "COMPONENT" && x.name === n);
    if (!c && P.uses.includes(k)) {
      c = figma.createComponent(); c.name = n;
      c.layoutMode = "HORIZONTAL"; center(c); c.itemSpacing = 8; c.fills = paint(bg);
      c.resize(240, S.button.height); c.primaryAxisSizingMode = c.counterAxisSizingMode = "FIXED";
      pad(c, [0, 20]); round(c, "button");
      if (k === "secondary") depth(c);
      if (k === "primary" && S.depth === "ledge") c.effects = [{ type: "DROP_SHADOW", color: { ...rgb(S.colors.primaryEdge), a: 1 }, offset: { x: 0, y: 4 }, radius: 0, spread: 0, visible: true, blendMode: "NORMAL" }];
      await add(c, text("Button", "button", fg));
      const prop = c.addComponentProperty("Label", "TEXT", "Button");
      c.children[0].componentPropertyReferences = { characters: prop };
      page.appendChild(c); c.x = right + 80; c.y = -160 - Object.keys(B).indexOf(k) * 80 - (D ? 280 : 0); made.push(c.id);
    }
    comps[k] = c;
  }

  const build = {
    async stack(n, parent) {
      const f = frame(n.dir, { fill: n.fill, name: n.name || (n.type === "card" ? "Card" : n.dir === "row" ? "Row" : "Stack") });
      num(f, "itemSpacing", n.gap || 0, "space"); pad(f, n.pad); if (n.radius != null) round(f, n.radius);
      f.counterAxisAlignItems = { start: "MIN", center: "CENTER", end: "MAX" }[n.align || (n.dir === "row" ? "center" : "start")];
      f.primaryAxisAlignItems = { start: "MIN", center: "CENTER", end: "MAX", between: "SPACE_BETWEEN" }[n.justify || "start"];
      if (n.type === "card") depth(f);
      if (n.stroke) { f.strokes = paint(n.stroke); f.strokeWeight = n.strokeWidth || 1; }
      await add(parent, f, n.width, n.height);
      for (const c of n.children || []) await render(c, f);
      return f;
    },
    card(n, p) { return build.stack({ dir: "column", fill: "surface", radius: "card", pad: "card", gap: "gap", width: "fill", ...n }, p); },
    async text(n, p) { return add(p, text(n.text, n.style || "body", n.color, n.align), n.width || (p.layoutMode === "VERTICAL" && p.layoutSizingHorizontal !== "HUG" ? "fill" : undefined)); },
    async button(n, p) {
      const v = n.variant || "primary", i = comps[v].createInstance();
      i.setProperties({ [Object.keys(i.componentProperties).find(k => k.startsWith("Label"))]: n.label });
      i.name = n.label; await add(p, i, n.width || (D ? undefined : "fill"));
      if (!n.width && D) i.layoutSizingHorizontal = "HUG";
      return i;
    },
    async icon(n, p) { return add(p, icon(n.icon, n.size || 24, n.color)); },
    async badge(n, p) { // icon or initials on a coloured shape
      const f = center(frame("row", { fill: n.fill || "primary", name: "Badge" })), s = n.size || 44;
      round(f, n.radius == null ? s / 2 : n.radius); await add(p, f, s, s);
      await add(f, n.icon ? icon(n.icon, Math.round(s * .5), n.color || "onPrimary") : text(n.text || "", "label", n.color || "onPrimary"));
      return f;
    },
    async chip(n, p) {
      const f = center(frame("row", { fill: n.selected ? "primary" : "surface", name: "Chip" })), c = n.selected ? "onPrimary" : "text";
      f.itemSpacing = 6; pad(f, [8, 14]); round(f, "chip"); depth(f); if (n.selected && f.strokes.length) f.strokes = paint(S.depth === "ledge" ? "primaryEdge" : "primary"); await add(p, f);
      if (n.icon) await add(f, icon(n.icon, 16, c));
      await add(f, text(n.label, "label", c)); return f;
    },
    async input(n, p) {
      const w = await build.stack({ dir: "column", gap: 6, width: "fill", name: n.label || "Input" }, p);
      if (n.label) await add(w, text(n.label, "label"), "fill");
      const f = frame("row", { fill: "surface", name: "Field" }); f.counterAxisAlignItems = "CENTER"; f.itemSpacing = 10;
      pad(f, [0, 16]); round(f, "input"); f.strokes = paint(n.focused ? "primary" : "border"); f.strokeWeight = n.focused ? 2 : 1;
      await add(w, f, "fill", Math.max(48, S.button.height));
      if (n.icon) await add(f, icon(n.icon, 20, "muted"));
      await add(f, text(n.value || n.placeholder || "", "body", n.value ? "text" : "muted"), "fill"); return w;
    },
    async progress(n, p) {
      const h = n.height || 12, w = n.width || 200, f = figma.createFrame();
      f.name = "Progress"; f.fills = paint(n.track || "border"); f.cornerRadius = h / 2; f.clipsContent = true;
      f.resize(w === "fill" ? 200 : w, h);
      const b = figma.createRectangle(); b.name = "Value"; b.fills = paint(n.color || "primary"); b.cornerRadius = h / 2;
      f.appendChild(b); b.resize(Math.max(h, f.width * n.value), h);
      b.constraints = { horizontal: "SCALE", vertical: "CENTER" };
      return add(p, f, n.width || "fill", h);
    },
    async ring(n, p) {
      const s = n.size || 120, t = n.thickness || Math.round(s * .1), f = figma.createFrame();
      f.name = "Ring"; f.fills = []; f.resize(s, s);
      const arc = (end, c) => { const e = figma.createEllipse(); e.resize(s, s); e.fills = paint(c); e.arcData = { startingAngle: -Math.PI / 2, endingAngle: -Math.PI / 2 + Math.PI * 2 * end, innerRadius: 1 - 2 * t / s }; f.appendChild(e); };
      arc(1, n.track || "border"); arc(Math.min(.9999, Math.max(.001, n.value)), n.color || "primary");
      if (n.label) {
        const c = center(frame("column", { name: "Label" })); f.appendChild(c);
        await add(c, text(n.label, n.labelStyle || "title", n.labelColor, "center"));
        if (n.caption) await add(c, text(n.caption, "caption", "muted", "center"));
        c.x = (s - c.width) / 2; c.y = (s - c.height) / 2; c.constraints = { horizontal: "CENTER", vertical: "CENTER" };
      }
      return add(p, f);
    },
    async bars(n, p) {
      const h = n.height || 120, max = Math.max(...n.values, 1e-9), r = await build.stack({ dir: "row", gap: 8, align: "end", width: "fill", name: "Bar chart" }, p);
      for (let i = 0; i < n.values.length; i++) {
        const c = await build.stack({ dir: "column", gap: 6, align: "center", width: "fill", name: (n.labels || [])[i] || "Bar" }, r);
        const b = figma.createFrame(); b.name = "Bar"; b.fills = paint(n.active == null || n.active === i ? n.color || "primary" : "border"); b.cornerRadius = Math.min(8, S.radius.chip);
        await add(c, b, "fill", Math.max(4, Math.round(h * n.values[i] / max)));
        if (n.labels) await add(c, text(n.labels[i], "caption", n.active === i ? "text" : "muted", "center"));
      }
      return r;
    },
    async listRow(n, p) {
      const r = await build.stack({ dir: "row", gap: 12, pad: [10, 0], width: "fill", name: n.title }, p);
      if (n.icon || n.initials) await build.badge({ icon: n.icon, text: n.initials, fill: n.iconFill || "surface", color: n.iconColor || "text", radius: n.iconRadius, size: 44 }, r);
      const m = await build.stack({ dir: "column", gap: 2, width: "fill", name: "Text" }, r);
      await add(m, text(n.title, "label"), "fill"); if (n.subtitle) await add(m, text(n.subtitle, "caption", "muted"), "fill");
      if (n.value) await add(r, text(n.value, "label", n.valueColor));
      if (n.trailing) await add(r, icon(n.trailing, 20, "muted"));
      if (n.toggle != null) await build.toggle({ on: n.toggle }, r);
      return r;
    },
    async stat(n, p) {
      const c = await build.card({ gap: 4, pad: 14, name: n.label, ...(n.fill ? { fill: n.fill } : {}) }, p);
      if (n.icon) await add(c, icon(n.icon, 20, n.color || "primary"));
      await add(c, text(n.value, "title", n.fill ? n.color : "text"), "fill"); await add(c, text(n.label, "caption", n.fill ? n.color : "muted"), "fill"); return c;
    },
    async toggle(n, p) {
      const f = figma.createFrame(); f.name = "Toggle"; f.resize(51, 31); f.cornerRadius = 16; f.fills = paint(n.on ? "primary" : "border");
      const k = figma.createEllipse(); k.resize(27, 27); k.x = n.on ? 22 : 2; k.y = 2; k.fills = paint("#FFFFFF"); f.appendChild(k); return add(p, f);
    },
    async navBar(n, p) {
      const r = await build.stack({ dir: "row", gap: 12, pad: [8, "margin"], width: "fill", height: 48, justify: "between", name: "Navigation bar" }, p);
      const side = async i => i ? add(r, icon(i, 24)) : add(r, Object.assign(figma.createFrame(), { name: "Balance", fills: [] }), 24, 24);
      await side(n.left); if (n.title) await add(r, text(n.title, "label", "text", "center"), "fill"); await side(n.right); return r;
    },
    async tabBar(n, p) {
      const r = await build.stack({ dir: "row", pad: [8, 8, 4, 8], width: "fill", fill: "background", name: "Tab bar" }, p);
      r.strokes = paint("border"); r.strokeWeight = 0; r.strokeTopWeight = 1;
      for (let i = 0; i < n.items.length; i++) {
        const on = i === (n.active || 0), c = await build.stack({ dir: "column", gap: 4, pad: [4, 0], align: "center", width: "fill", name: n.items[i].label }, r);
        await add(c, icon(n.items[i].icon, 24, on ? "primary" : "muted")); await add(c, text(n.items[i].label, "caption", on ? "primary" : "muted", "center"));
      }
      return r;
    },
    // web page parts
    section(n, p) { return build.stack({ dir: "column", width: "fill", gap: "section", pad: D ? [96, 120] : ["section", "margin"], name: "Section", ...n }, p); },
    async grid(n, p) {
      const g = await build.stack({ dir: "column", width: "fill", gap: n.gap == null ? 24 : n.gap, name: n.name || "Grid" }, p), k = n.columns || 3;
      for (let i = 0; i < n.children.length; i += k) {
        const r = await build.stack({ dir: "row", align: "start", width: "fill", gap: n.gap == null ? 24 : n.gap, name: "Row" }, g);
        for (let j = i; j < i + k; j++) {
          const c = n.children[j];
          if (!c) { await build.spacer({}, r); continue; }
          const x = await render(c, r);
          if (x.type !== "TEXT") x.layoutSizingHorizontal = "FILL";
        }
        // cards in one row share the tallest card's height
        const cards = r.children.filter((_, j) => (n.children[i + j] || {}).type === "card");
        if (cards.length > 1) for (const x of cards) x.layoutSizingVertical = "FILL";
      }
      return g;
    },
    async image(n, p) { // a labelled space for the user's own picture
      const f = center(frame("column", { fill: n.fill || "surface", name: n.label })); f.itemSpacing = 8; f.clipsContent = true;
      round(f, n.radius == null ? "card" : n.radius); await add(p, f, n.width || "fill", n.height || 320);
      await add(f, icon("image", 28, n.color || "muted")); await add(f, text(n.label, "caption", n.color || "muted", "center")); return f;
    },
    async siteHeader(n, p) {
      const r = await build.stack({ dir: "row", gap: 32, pad: D ? [20, 120] : [12, "margin"], width: "fill", justify: "between", fill: n.fill, name: "Header" }, p);
      await add(r, text(n.brand, "heading", n.color));
      if (n.links && D) { const l = await build.stack({ dir: "row", gap: 32, name: "Links" }, r); for (const t of n.links) await add(l, text(t, "label", n.color)); }
      if (n.action) await build.button({ label: n.action }, r);
      return r;
    },
    async siteFooter(n, p) {
      const f = await build.section({ fill: n.fill || "surface", pad: D ? [64, 120] : undefined, name: "Footer" }, p);
      const t = await build.stack({ dir: D ? "row" : "column", align: "start", gap: 48, width: "fill", name: "Top" }, f);
      const b = await build.stack({ dir: "column", gap: 8, width: "fill", name: "Brand" }, t);
      await add(b, text(n.brand, "heading", n.color), "fill"); if (n.about) await add(b, text(n.about, "body", n.color || "muted"), D ? 320 : "fill");
      for (const c of n.columns || []) {
        const l = await build.stack({ dir: "column", gap: 12, width: D ? 180 : "fill", name: c.title }, t);
        await add(l, text(c.title, "label", n.color), "fill"); for (const x of c.links) await add(l, text(x, "body", n.color || "muted"), "fill");
      }
      if (n.note) await add(f, text(n.note, "caption", n.color || "muted"), "fill");
      return f;
    },
    async divider(n, p) { const f = figma.createFrame(); f.name = "Divider"; f.fills = paint("border"); return add(p, f, "fill", 1); },
    async spacer(n, p) { const f = figma.createFrame(); f.name = "Spacer"; f.fills = []; return n.size ? add(p, f, 1, n.size) : add(p, f, p.layoutMode === "VERTICAL" ? 1 : "fill", p.layoutMode === "VERTICAL" ? "fill" : 1); },
    async svg(n, p) { const f = figma.createNodeFromSvg(n.svg); f.name = n.name || "Illustration"; f.fills = []; if (n.width) f.rescale(n.width / f.width); return add(p, f); },
  };
  const render = async (n, p) => { const r = await build[n.type](n, p); if (n.opacity != null) r.opacity = n.opacity; return r; };

  const out = [];
  for (const s of P.screens) {
    const f = frame("column", { fill: s.background || "background", name: s.name });
    if (D) { // a page is as tall as its content, and at least one laptop window
      f.resize(1440, 900); f.counterAxisSizingMode = "FIXED"; f.primaryAxisSizingMode = "AUTO"; f.minHeight = 900; f.clipsContent = true;
      page.appendChild(f); f.x = right + 80; f.y = 0;
      for (const c of s.children) await render(c, f);
      right = f.x + f.width; made.push(f.id); out.push({ name: s.name, id: f.id, height: Math.round(f.height) });
      continue;
    }
    f.resize(393, 852); f.primaryAxisSizingMode = f.counterAxisSizingMode = "FIXED"; f.clipsContent = true;
    page.appendChild(f); f.x = right + 80; f.y = 0;
    const bar = await build.stack({ dir: "row", pad: [18, 28, 10, 36], width: "fill", height: 54, justify: "between", name: "Status bar" }, f);
    await add(bar, text("9:41", "label", s.statusColor));
    const g = await build.stack({ dir: "row", gap: 6, name: "Levels" }, bar);
    for (const i of ["signal", "wifi", "battery-full"]) await add(g, icon(i, 18, s.statusColor));
    for (const c of s.children) await render(c, f);
    const home = await build.stack({ dir: "row", width: "fill", height: 30, justify: "center", name: "Home indicator" }, f);
    const line = figma.createRectangle(); line.name = "Indicator"; line.cornerRadius = 3; line.fills = paint(s.statusColor || "text"); await add(home, line, 139, 5);
    // a screen whose content needs more than one phone height grows; a growing child cannot tell us, so add it up
    const need = c => c.layoutSizingVertical !== "FILL" ? c.height : c.layoutMode === "VERTICAL" ? c.paddingTop + c.paddingBottom + c.itemSpacing * (c.children.length - 1) + c.children.reduce((s, x) => s + need(x), 0) : 0;
    const tall = f.children.reduce((s, c) => s + need(c), 0);
    if (tall > 852) { f.resize(393, Math.ceil(tall)); warn.push(`"${s.name}" is ${Math.ceil(tall)} tall, so it scrolls on a 852 phone.`); }
    right = f.x + f.width; made.push(f.id); out.push({ name: s.name, id: f.id, height: Math.round(f.height) });
  }
  return { screens: out, createdNodeIds: made, font: family, warnings: warn };
}
