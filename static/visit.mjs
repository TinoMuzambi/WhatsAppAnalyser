// First-party page count. It sends the page, the source label and the referring
// site's domain. It never reads or sends chat content or statistics.
import { currentSource } from "./source.mjs";

export function referrerDomain(referrer, ownHost) {
  try {
    const { hostname } = new URL(referrer);
    return hostname === ownHost ? "" : hostname;
  } catch {
    return "";
  }
}

export function countVisit() {
  const source = currentSource();
  // Coming back from checkout is the same visit, not a new one.
  if (new URLSearchParams(location.search).get("payment") === "return") return;
  fetch("/api/hit", {
    method: "POST", keepalive: true, credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "visit", path: location.pathname, source, referrer: referrerDomain(document.referrer, location.hostname) }),
  }).catch(() => { /* Counting must never affect the page. */ });
}

if (typeof document !== "undefined") countVisit();
