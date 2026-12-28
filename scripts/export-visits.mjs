#!/usr/bin/env node
// Copy every Netlify visit key to a private local directory before DNS cutover.
// Usage: node scripts/export-visits.mjs <site-id> <destination>
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { getStore } from "@netlify/blobs";

const [siteID, output, prefixes = "events"] = process.argv.slice(2);
if (!siteID || !output || !/^[a-f0-9-]{36}$/.test(siteID)) throw new Error("Give the site ID and a private destination.");
const requested = prefixes.split(",");
if (requested.some(prefix => !["events", "pending"].includes(prefix))) throw new Error("Unknown prefix.");
const configPath = process.env.NETLIFY_CONFIG || "/home/agent/.config/netlify/config.json";
const config = process.env.NETLIFY_AUTH_TOKEN ? null : JSON.parse(await readFile(configPath, "utf8"));
const token = process.env.NETLIFY_AUTH_TOKEN || Object.values(config?.users || {})[0]?.auth?.token;
if (!token) throw new Error("Netlify access is missing.");
const store = getStore({ name: "visits", siteID, token });
const root = resolve(output);
const manifest = { siteID, exportedAt: new Date().toISOString(), counts: {}, digest: {} };
for (const prefix of requested) {
  const blobs = (await store.list({ prefix: `${prefix}/` })).blobs;
  let count = 0;
  const hashes = [];
  for (const { key } of blobs) {
    if (!new RegExp(`^${prefix}/[a-z0-9/-]+$`).test(key)) throw new Error("Unexpected Netlify key.");
    const value = await store.get(key, { type: "text" });
    if (value === null) throw new Error("A key changed during export. Repeat the export.");
    JSON.parse(value);
    const path = join(root, `${key}.json`);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, value, { flag: "wx", mode: 0o600 });
    await rename(temporary, path);
    const copied = await readFile(path, "utf8");
    if (copied !== value) throw new Error("Export verification failed.");
    hashes.push(`${key}\0${createHash("sha256").update(value).digest("hex")}`);
    count++;
  }
  manifest.counts[prefix] = count;
  manifest.digest[prefix] = createHash("sha256").update(hashes.sort().join("\n")).digest("hex");
  console.log(prefix, count, manifest.digest[prefix]);
}
await writeFile(join(root, "export-manifest.json"), JSON.stringify(manifest, null, 2), { mode: 0o600 });
