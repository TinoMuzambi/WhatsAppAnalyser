import { cp, mkdir, rm, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
// Tests build into their own temporary directory so they can run in parallel.
const out = process.env.CHATFOLD_BUILD_DIR ? resolve(process.env.CHATFOLD_BUILD_DIR) : `${root}dist`;
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
// Explicit allowlist: never copy _server, api, env files, tests, source, or documentation.
for (const name of ["index.html", "privacy.html", "terms.html", "404.html", "robots.txt", "sitemap.xml", "static", "manifest.json",
  "favicon.ico", "favicon.svg", "icon.svg", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) {
  await access(`${root}${name}`);
  await cp(`${root}${name}`, `${out}/${name}`, { recursive: true });
}
console.log("Built public assets in dist; paid report design is server-only.");
