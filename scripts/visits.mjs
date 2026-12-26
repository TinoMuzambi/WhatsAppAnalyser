// Operator report: NETLIFY_AUTH_TOKEN=... NETLIFY_SITE_ID=... node scripts/visits.mjs [days]
// Reads the counted events through the Netlify API. Never prints either value.
import { pathToFileURL } from "node:url";
import { KINDS, STORE } from "../_server/visits.mjs";

export async function readEvents(store, since = "") {
  const { blobs } = await store.list({ prefix: "events/" });
  const keys = blobs.map(({ key }) => key).filter(key => key.split("/")[1] >= since);
  const events = [];
  for (let start = 0; start < keys.length; start += 20) {
    events.push(...await Promise.all(keys.slice(start, start + 20).map(key => store.get(key, { type: "json" }))));
  }
  return events.filter(Boolean);
}

export function dailyTable(events) {
  if (!events.length) return "No events recorded.";
  const rows = new Map();
  for (const { day, source, kind } of events) {
    const id = `${day} ${source}`;
    const row = rows.get(id) ?? { day, source, ...Object.fromEntries(KINDS.map(name => [name, 0])) };
    if (KINDS.includes(kind)) row[kind] += 1;
    rows.set(id, row);
  }
  const sorted = [...rows.values()].sort((a, b) => b.day.localeCompare(a.day) || b.visit - a.visit || a.source.localeCompare(b.source));
  const total = { day: "Total", source: "", ...Object.fromEntries(KINDS.map(name => [name, sorted.reduce((sum, row) => sum + row[name], 0)])) };
  const columns = ["day", "source", ...KINDS];
  const table = [Object.fromEntries(columns.map(name => [name, name])), ...sorted, total];
  const widths = columns.map(name => Math.max(...table.map(row => String(row[name]).length)));
  return table.map(row => columns.map((name, index) =>
    index < 2 ? String(row[name]).padEnd(widths[index]) : String(row[name]).padStart(widths[index])).join("  ")).join("\n");
}

async function main() {
  const { NETLIFY_AUTH_TOKEN: token, NETLIFY_SITE_ID: siteID } = process.env;
  if (!token || !siteID) throw new Error("Set NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID in the environment.");
  const days = Number(process.argv[2] || 30);
  if (!Number.isInteger(days) || days < 1) throw new Error("Give the number of days as a whole number.");
  const since = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(Date.now() - (days - 1) * 86400000);
  const { getStore } = await import("@netlify/blobs");
  let events;
  try { events = await readEvents(getStore({ name: STORE, siteID, token }), since); }
  catch { throw new Error("Netlify did not return the events. Check the site ID and token access."); }
  console.log(dailyTable(events));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
