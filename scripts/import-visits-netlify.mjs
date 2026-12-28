#!/usr/bin/env node
// Rollback only: put locally recorded events back under their original keys.
// Usage: node scripts/import-visits-netlify.mjs <site-id> <local-visits-dir>
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { getStore } from "@netlify/blobs";

const [siteID, root] = process.argv.slice(2);
if (!siteID || !root || !/^[a-f0-9-]{36}$/.test(siteID)) throw new Error("Give the site ID and local visits directory.");
const configPath = process.env.NETLIFY_CONFIG || "/home/agent/.config/netlify/config.json";
const config = process.env.NETLIFY_AUTH_TOKEN ? null : JSON.parse(await readFile(configPath, "utf8"));
const token = process.env.NETLIFY_AUTH_TOKEN || Object.values(config?.users || {})[0]?.auth?.token;
if (!token) throw new Error("Netlify access is missing.");
const store = getStore({ name: "visits", siteID, token });
let copied = 0;
let present = 0;
for (const day of await readdir(join(root, "events")).catch(error => {
  if (error.code === "ENOENT") return [];
  throw error;
})) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Unexpected event day.");
  for (const file of await readdir(join(root, "events", day))) {
    if (!/^[0-9a-f-]{36}\.json$/.test(file)) throw new Error("Unexpected event key.");
    const key = `events/${day}/${file.slice(0, -5)}`;
    const value = await readFile(join(root, "events", day, file), "utf8");
    JSON.parse(value);
    const previous = await store.get(key, { type: "text" });
    if (previous === value) { present++; continue; }
    if (previous !== null) throw new Error("A Netlify event differs from the local event.");
    await store.set(key, value);
    if (await store.get(key, { type: "text" }) !== value) throw new Error("Netlify import verification failed.");
    copied++;
  }
}
console.log("events copied", copied, "already present", present);
