// Privacy-friendly counting: one small record per event, holding only the day,
// page, kind, source label and referring domain. No cookie, IP address, user
// agent, identifier, chat content or statistic is ever stored.
import { randomUUID } from "node:crypto";
import { normaliseSource } from "../static/source.mjs";

export const STORE = "visits";
export const KINDS = ["visit", "checkout_started", "unlocked"];
const PATHS = new Map([["/", "/"], ["/index.html", "/"], ["/privacy", "/privacy"], ["/privacy.html", "/privacy"],
  ["/terms", "/terms"], ["/terms.html", "/terms"]]);
const DOMAIN = /^(?=.{4,100}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const LIMIT = 512;
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit" });

export function visitEvent({ kind, path, source, referrer } = {}, now = new Date()) {
  if (!KINDS.includes(kind)) throw new Error("Unknown event.");
  const domain = typeof referrer === "string" ? referrer.toLowerCase() : "";
  return { day: day.format(now), path: PATHS.get(path) ?? "other", kind, source: normaliseSource(source), referrer: DOMAIN.test(domain) ? domain : "" };
}

export async function blobStore() {
  const { getStore } = await import("@netlify/blobs");
  return getStore(STORE);
}

// One blob per event, so concurrent events never overwrite each other. A slow
// or failing store is abandoned: counting must not delay or break a purchase.
export function createRecorder({ store = blobStore, timeout = 1500 } = {}) {
  return async function record(input) {
    const event = visitEvent(input);
    let timer;
    try {
      await Promise.race([
        (async () => (await store()).setJSON(`events/${event.day}/${randomUUID()}`, event))(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), timeout); }),
      ]);
    } catch {
      console.warn("A visit event was not counted.");
    } finally {
      clearTimeout(timer);
    }
  };
}

async function smallText(request) {
  if (Number(request.headers.get("content-length")) > LIMIT || !request.body) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > LIMIT) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// Browsers may only report page visits; checkouts and unlocks are recorded by
// the commerce function after it has done the work.
export function createHitHandler({ record = createRecorder() } = {}) {
  return async function hit(request) {
    const reply = (status, headers = {}) => new Response(null, { status, headers: { "Cache-Control": "no-store", ...headers } });
    if (request.method !== "POST") return reply(405, { Allow: "POST" });
    if (request.headers.get("origin") !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site") return reply(403);
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return reply(415);
    const text = await smallText(request);
    if (text === null) return reply(413);
    let body;
    try { body = JSON.parse(text); } catch { return reply(400); }
    if (!body || body.kind !== "visit" || Object.keys(body).some(key => !["kind", "path", "source", "referrer"].includes(key))) return reply(400);
    await record(body);
    return reply(204);
  };
}
