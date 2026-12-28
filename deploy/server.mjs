import { createServer } from "node:http";
import { access, constants, readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { createNetlifyHandler } from "../_server/netlify-adapter.mjs";
import { createHitHandler, createRecorder } from "../_server/visits.mjs";
import { fileStore } from "../_server/visit-files.mjs";
import { config } from "../_server/billing.mjs";
import { reportTemplate } from "../_server/report-template.mjs";

const root = resolve(new URL("../dist", import.meta.url).pathname);
const port = Number(process.env.PORT || 4219);
const origin = process.env.CHATFOLD_APP_URL;
if (!origin || new URL(origin).origin !== origin) throw new Error("CHATFOLD_APP_URL must be an origin");
const headers = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url))).headers[0].headers;
const types = { ".html":"text/html; charset=utf-8", ".mjs":"application/javascript", ".js":"application/javascript", ".css":"text/css", ".json":"application/json", ".png":"image/png", ".webp":"image/webp", ".txt":"text/plain", ".xml":"application/xml", ".ico":"image/x-icon", ".svg":"image/svg+xml", ".ttf":"font/ttf" };
const record = createRecorder({ store: async () => fileStore });
const commerce = createNetlifyHandler({ record });
const hit = createHitHandler({ record });

async function body(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("oversized");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

createServer(async (req, res) => {
  for (const { key, value } of headers) res.setHeader(key, value);
  res.setHeader("Cache-Control", "no-store");
  const url = new URL(req.url || "/", origin);
  if (url.pathname === "/api/health") {
    try {
      const cfg = config(process.env);
      reportTemplate(process.env);
      await access(process.env.CHATFOLD_VISITS_DIR, constants.R_OK | constants.W_OK);
      const ready = cfg.mode === "live";
      res.statusCode = ready ? 200 : 503;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: ready, product: "chatfold", paymentMode: cfg.mode }));
    } catch {
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, product: "chatfold" }));
    }
    return;
  }
  if (req.headers.host !== new URL(origin).host) { res.statusCode = 421; res.end(); return; }
  if (url.pathname === "/api/commerce" || url.pathname === "/api/hit") {
    try {
      const request = new Request(url, { method: req.method, headers: req.headers, ...(req.method === "POST" ? { body: await body(req, url.pathname === "/api/hit" ? 512 : 2048) } : {}) });
      const response = await (url.pathname === "/api/hit" ? hit(request) : commerce(request));
      res.statusCode = response.status;
      response.headers.forEach((value, key) => { if (key !== "set-cookie") res.setHeader(key, value); });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) res.setHeader("Set-Cookie", cookies);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch { res.statusCode = 413; res.end(); }
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") { res.statusCode = 405; res.end(); return; }
  let path;
  try {
    const name = decodeURIComponent(url.pathname);
    path = resolve(root, `.${name === "/" ? "/index.html" : name === "/privacy" || name === "/terms" ? `${name}.html` : name}`);
  } catch { res.statusCode = 400; res.end(); return; }
  if (!path.startsWith(root + sep)) { res.statusCode = 404; res.end(); return; }
  try {
    const contents = await readFile(path);
    res.setHeader("Content-Type", types[extname(path)] || "application/octet-stream");
    res.end(req.method === "HEAD" ? undefined : contents);
  } catch { res.statusCode = 404; res.end(await readFile(resolve(root, "404.html"))); }
}).listen(port, "0.0.0.0");
