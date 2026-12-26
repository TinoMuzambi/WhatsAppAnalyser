import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createHitHandler, createRecorder, visitEvent } from "../_server/visits.mjs";
import { createNetlifyHandler } from "../_server/netlify-adapter.mjs";
import { createOrder, config, pendingCookie } from "../_server/billing.mjs";
import { currentSource, normaliseSource, SOURCE_KEY } from "../static/source.mjs";
import { countVisit, referrerDomain } from "../static/visit.mjs";
import { dailyTable, readEvents } from "../scripts/visits.mjs";

const ORIGIN = "https://chatfold.tinotech.co.za";
const memoryStore = () => {
  const blobs = new Map();
  return {
    blobs,
    setJSON: async (key, value) => blobs.set(key, structuredClone(value)),
    list: async ({ prefix }) => ({ blobs: [...blobs.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) }),
    get: async (key) => blobs.get(key),
  };
};
const hitRequest = (body, { origin = ORIGIN, method = "POST", headers = {} } = {}) => new Request(`${ORIGIN}/api/hit`, {
  method, headers: { origin, "content-type": "application/json", "user-agent": "synthetic-agent", "x-nf-client-connection-ip": "203.0.113.9", cookie: "private=1", ...headers },
  ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
});

describe("normalisation", () => {
  it("accepts only short lowercase source labels", () => {
    assert.equal(normaliseSource("  Reddit-ZA "), "reddit-za");
    assert.equal(normaliseSource("x".repeat(32)), "x".repeat(32));
    for (const value of ["x".repeat(33), "a b", "me@example.com", "../x", "<script>", 7]) assert.equal(normaliseSource(value), "other", String(value));
    for (const value of [null, undefined, ""]) assert.equal(normaliseSource(value), "direct");
  });
  it("dates events in Johannesburg and keeps only known pages and bare domains", () => {
    const late = new Date("2026-12-31T22:30:00Z");
    assert.deepEqual(visitEvent({ kind: "visit", path: "/index.html", source: "News", referrer: "WWW.Example.co.za" }, late),
      { day: "2027-01-01", path: "/", kind: "visit", source: "news", referrer: "www.example.co.za" });
    const odd = visitEvent({ kind: "visit", path: "/someone@example.com", referrer: "https://example.com/private?q=1" }, late);
    assert.equal(odd.path, "other");
    assert.equal(odd.referrer, "");
    assert.throws(() => visitEvent({ kind: "purchase" }));
  });
  it("takes only the domain of another site as referrer", () => {
    assert.equal(referrerDomain("https://news.example/a/b?secret=1", "chatfold.tinotech.co.za"), "news.example");
    assert.equal(referrerDomain(`${ORIGIN}/terms.html`, "chatfold.tinotech.co.za"), "");
    assert.equal(referrerDomain("", "chatfold.tinotech.co.za"), "");
  });
});

describe("browser counting", () => {
  const NAMES = ["location", "sessionStorage", "document", "fetch"];
  const original = Object.fromEntries(NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  afterEach(() => {
    for (const name of NAMES) {
      if (original[name]) Object.defineProperty(globalThis, name, original[name]);
      else delete globalThis[name];
    }
  });
  const browser = (search, stored = new Map()) => {
    const sent = [];
    const globals = {
      location: { search, pathname: "/", hostname: "chatfold.tinotech.co.za" },
      sessionStorage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
      document: { referrer: "https://search.example/results?q=private" },
      fetch: async (url, options) => { sent.push({ url, ...options }); },
    };
    for (const name of NAMES) Object.defineProperty(globalThis, name, { value: globals[name], configurable: true, writable: true });
    return { sent, stored };
  };

  it("remembers utm_source or ref for the tab and sends nothing but the four fields", () => {
    const first = browser("?utm_source=TikTok");
    countVisit();
    assert.equal(first.stored.get(SOURCE_KEY), "tiktok");
    assert.equal(first.sent[0].url, "/api/hit");
    assert.equal(first.sent[0].credentials, "omit");
    assert.deepEqual(JSON.parse(first.sent[0].body), { kind: "visit", path: "/", source: "tiktok", referrer: "search.example" });
    browser("", first.stored);
    assert.equal(currentSource(), "tiktok");
    browser("?ref=friend", first.stored);
    assert.equal(currentSource(), "friend");
  });
  it("does not count the return from checkout as a visit", () => {
    const tab = browser("?payment=return&reference=chatfold-x", new Map([[SOURCE_KEY, "tiktok"]]));
    countVisit();
    assert.equal(tab.sent.length, 0);
    assert.equal(tab.stored.get(SOURCE_KEY), "tiktok");
  });
});

describe("/api/hit", () => {
  it("stores one blob per visit with exactly the published fields", async () => {
    const store = memoryStore();
    const hit = createHitHandler({ record: createRecorder({ store: async () => store }) });
    const body = { kind: "visit", path: "/", source: "news", referrer: "news.example" };
    assert.equal((await hit(hitRequest(body))).status, 204);
    assert.equal((await hit(hitRequest(body))).status, 204);
    assert.equal(store.blobs.size, 2);
    for (const [key, value] of store.blobs) {
      assert.match(key, /^events\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}$/);
      assert.deepEqual(Object.keys(value), ["day", "path", "kind", "source", "referrer"]);
      assert.ok(!/203\.0\.113|synthetic-agent|private/.test(JSON.stringify(value)));
    }
  });
  it("refuses other origins, methods, kinds, extra fields and large bodies", async () => {
    const records = [];
    const hit = createHitHandler({ record: async (event) => records.push(event) });
    const visit = { kind: "visit", path: "/" };
    for (const [request, status] of [
      [hitRequest(visit, { method: "GET" }), 405],
      [hitRequest(visit, { origin: "https://evil.example" }), 403],
      [hitRequest(visit, { headers: { "sec-fetch-site": "cross-site" } }), 403],
      [hitRequest(visit, { headers: { "content-type": "text/plain" } }), 415],
      [hitRequest({ ...visit, source: "x".repeat(600) }), 413],
      [hitRequest("not json"), 400],
      [hitRequest("null"), 400],
      [hitRequest({ ...visit, kind: "unlocked" }), 400],
      [hitRequest({ ...visit, chat: "private words" }), 400],
    ]) assert.equal((await hit(request)).status, status);
    assert.equal(records.length, 0);
  });
  it("answers normally when the store is down or slow", async (t) => {
    t.mock.method(console, "warn", () => {});
    for (const store of [async () => { throw new Error("down"); }, async () => ({ setJSON: () => new Promise(() => {}) })]) {
      const hit = createHitHandler({ record: createRecorder({ store, timeout: 20 }) });
      assert.equal((await hit(hitRequest({ kind: "visit", path: "/" }))).status, 204);
    }
  });
  it("is rate limited at the edge", async () => {
    const { config: routing } = await import("../netlify/functions/hit.mjs");
    assert.equal(routing.path, "/api/hit");
    assert.deepEqual(routing.rateLimit, { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] });
  });
});

describe("server-side checkout and unlock counting", () => {
  const env = { NODE_ENV: "production", PAYSTACK_SECRET_KEY: "sk_live_" + "t".repeat(32), CHATFOLD_UNLOCK_SECRET: "s".repeat(48), CHATFOLD_APP_URL: ORIGIN, CHATFOLD_TEMPLATE_HTML: "<!doctype html><title>{{title}}</title>" };
  const post = (action, body, cookie) => new Request(`${ORIGIN}/api/commerce?action=${action}`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const reply = (data) => new Response(JSON.stringify({ status: true, data }), { status: 200 });

  it("carries the source from checkout to unlock without sending it to Paystack", async () => {
    const events = [];
    let sent;
    const fetcher = async (url, options) => {
      if (url.endsWith("/transaction/initialize")) {
        sent = JSON.parse(options.body);
        return reply({ authorization_url: "https://checkout.paystack.com/test", reference: sent.reference });
      }
      return reply(url.includes("/transaction/verify/")
        ? { id: 9, reference: sent.reference, amount: 7900, currency: "ZAR", status: "success", domain: "live", customer: { email: sent.email }, metadata: sent.metadata }
        : []);
    };
    const handle = createNetlifyHandler({ env, fetcher, record: async (event) => events.push(event) });
    const checkout = await handle(post("checkout", { email: "buyer@example.com", source: "Reddit" }));
    assert.equal(checkout.status, 200);
    assert.ok(!JSON.stringify(sent).includes("reddit"));
    const cookie = checkout.headers.getSetCookie()[0].split(";")[0];
    assert.equal((await handle(post("verify", { reference: sent.reference }, cookie))).status, 200);
    assert.deepEqual(events, [
      { kind: "checkout_started", path: "/", source: "reddit" },
      { kind: "unlocked", path: "/", source: "reddit" },
    ]);
    assert.ok(!JSON.stringify(events).includes("buyer@"));
  });
  it("counts nothing for refused requests or restores, and a counting failure never blocks a sale", async () => {
    const events = [];
    const order = createOrder("buyer@example.com", config(env));
    const fetcher = async (url) => reply(url.includes("/transaction/verify/")
      ? { id: 9, reference: order.reference, amount: 7900, currency: "ZAR", status: "success", domain: "live", customer: { email: order.email }, metadata: { order } } : []);
    const counting = createNetlifyHandler({ env, fetcher, record: async (event) => events.push(event) });
    assert.equal((await counting(post("checkout", {}))).status, 400);
    assert.equal((await counting(post("restore", { email: order.email, reference: order.reference }))).status, 200);
    assert.equal(events.length, 0);
    const broken = createNetlifyHandler({ env, fetcher, record: async () => { throw new Error("store down"); } });
    const cookie = pendingCookie(order, config(env)).split(";")[0];
    assert.equal((await broken(post("verify", { reference: order.reference }, cookie))).status, 200);
  });
});

describe("operator report", () => {
  it("prints daily totals by source and kind", async () => {
    const store = memoryStore();
    const add = (dayName, source, kind) => store.setJSON(`events/${dayName}/${Math.random()}`, { day: dayName, source, kind });
    await add("2026-12-25", "direct", "visit");
    await add("2026-12-26", "reddit", "visit");
    await add("2026-12-26", "reddit", "visit");
    await add("2026-12-26", "reddit", "unlocked");
    await add("2026-12-26", "direct", "checkout_started");
    assert.equal(dailyTable(await readEvents(store)).replace(/ +/g, " "), [
      "day source visit checkout_started unlocked",
      "2026-12-26 reddit 2 0 1",
      "2026-12-26 direct 0 1 0",
      "2026-12-25 direct 1 0 0",
      "Total 3 1 1",
    ].join("\n"));
    assert.equal((await readEvents(store, "2026-12-26")).length, 4);
    assert.equal(dailyTable([]), "No events recorded.");
  });
});
