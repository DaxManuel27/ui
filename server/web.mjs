#!/usr/bin/env node
// Local web app: the browser, the selection it shares with the MCP server, and
// the job queue the Figma plugin reads. Listens on this machine only.
import http from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { DATA, PORT, ROOT, clipByCode, getJob, getSelection, setJob, setSelection } from "./store.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webp": "image/webp", ".svg": "image/svg+xml" };
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const RAW = "https://raw.githubusercontent.com/21ar/open-ui/main/library/";

function send(res, code, body, headers = {}) {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}
function serveFile(req, res, base, rel, cache) {
  const path = normalize(join(base, rel));
  let st;
  try { if (path.startsWith(base + sep)) st = statSync(path); } catch {}
  if (!st?.isFile()) return send(res, 404, { error: "not found" });
  const tag = `"${st.size}-${Math.round(st.mtimeMs)}"`;
  const head = { "content-type": TYPES[extname(path)] || "application/octet-stream", "cache-control": cache, etag: tag };
  if (req.headers["if-none-match"] === tag) return res.writeHead(304, head).end();
  res.writeHead(200, { ...head, "content-length": st.size });
  createReadStream(path).pipe(res);
}
async function body(req) {
  let s = "";
  for await (const c of req) if ((s += c).length > 1e6) throw new Error("too large");
  return JSON.parse(s || "{}");
}
// Recordings are 4.8 GB, so they stay on GitHub. GitHub labels them as plain
// bytes, which browsers will not play, so they pass through here.
async function video(req, res, code) {
  const clip = clipByCode.get(code);
  if (!clip?.video) return send(res, 404, { error: "not found" });
  const stop = new AbortController();
  res.on("close", () => stop.abort());
  const r = await fetch(RAW + clip.video.split("/").map(encodeURIComponent).join("/"), { headers: req.headers.range ? { range: req.headers.range } : {}, signal: stop.signal });
  const head = { "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "max-age=86400" };
  for (const h of ["content-length", "content-range"]) if (r.headers.get(h)) head[h] = r.headers.get(h);
  res.writeHead(r.status, head);
  if (!r.body) return res.end();
  Readable.fromWeb(r.body).on("error", () => res.destroy()).pipe(res);
}

async function handle(req, res) {
  if (!HOSTS.has(req.headers.host)) return send(res, 403, { error: "local use only" });
  const { pathname } = new URL(req.url, "http://localhost");
  const path = decodeURIComponent(pathname);
  if (path.startsWith("/api/figma/")) { // the plugin's window has the origin "null"
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" };
    if (req.method === "OPTIONS") return send(res, 204, "", cors);
    const job = getJob();
    if (path === "/api/figma/runtime.js") return serveFile(req, res, join(ROOT, "server"), "figma/runtime.js", "no-cache");
    if (path === "/api/figma/next") return send(res, 200, job?.status === "waiting" ? job : { status: "idle" }, cors);
    if (path === "/api/figma/done" && req.method === "POST") {
      const b = await body(req);
      if (job && b.id === job.id) setJob({ ...job, status: b.error ? "failed" : "done", error: b.error, result: b.result, payload: undefined });
      return send(res, 200, { ok: true }, cors);
    }
    return send(res, 404, { error: "not found" });
  }
  if (path === "/api/selection") {
    if (req.method === "GET") return send(res, 200, getSelection());
    const o = req.headers.origin;
    if (req.method !== "PUT" || (o && !HOSTS.has(o.replace("http://", "")))) return send(res, 403, { error: "refused" });
    return send(res, 200, setSelection(await body(req)));
  }
  if (path === "/api/info") return send(res, 200, { server: join(ROOT, "server", "mcp.mjs"), plugin: join(ROOT, "figma-plugin", "manifest.json") });
  if (path.startsWith("/video/")) return video(req, res, path.slice(7));
  if (path.startsWith("/data/")) return serveFile(req, res, DATA, path.slice(6), path.endsWith(".json") ? "no-cache" : "max-age=604800");
  return serveFile(req, res, join(ROOT, "web"), path === "/" ? "index.html" : path.slice(1), "no-cache");
}

export function startWeb() {
  return new Promise((ok, fail) => {
    const s = http.createServer((q, r) => handle(q, r).catch(e => { if (!r.headersSent) send(r, 500, { error: String(e.message || e) }); else r.destroy(); }));
    s.once("error", fail);
    s.listen(PORT, "127.0.0.1", () => ok(s));
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startWeb().then(() => console.log(`Open UI Studio: http://localhost:${PORT}`), e => {
    console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is in use. Open UI Studio may already be running at http://localhost:${PORT}, or set OPEN_UI_PORT.` : e);
    process.exit(1);
  });
}
