import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { readFile } from "node:fs/promises";
import { initCommerce } from "../static/commerce.mjs";
import { UNLOCK_KEY } from "../static/unlock-sync.mjs";

const REFERENCE = "chatfold-" + "a".repeat(32);
const settle = () => new Promise((resolve) => setImmediate(resolve));
const NAMES = ["window", "document", "location", "history", "localStorage", "fetch"];

class Element extends EventTarget {
  hidden = false; disabled = false; open = false; value = ""; textContent = "";
  classes = new Set();
  classList = { toggle: (name, on) => { if (on) this.classes.add(name); else this.classes.delete(name); } };
  calls = [];
  querySelector() { return { href: "https://legacy.example/#restore-purchase" }; }
  scrollIntoView() { this.calls.push("scroll"); }
  focus() { this.calls.push("focus"); }
  click() { this.calls.push("click"); this.dispatchEvent(new Event("click")); }
}

// A minimal page: just enough browser for the real purchase controller.
async function page({ search = "", respond }) {
  const elements = new Map();
  const $ = (selector) => elements.get(selector) ?? elements.set(selector, new Element()).get(selector);
  $("#success-panel").hidden = true;
  const requests = [];
  const stored = new Map();
  const replaced = [];
  const document = Object.assign(new EventTarget(), { visibilityState: "visible", querySelector: $ });
  const window = new EventTarget();
  const globals = {
    window, document,
    location: { origin: "https://chatfold.example", hash: "", search },
    history: { replaceState: (_state, _title, url) => replaced.push(url) },
    localStorage: { setItem: (key, value) => stored.set(key, value) },
    fetch: async (url, options = {}) => {
      const action = new URL(url, "https://chatfold.example").searchParams.get("action");
      requests.push(action);
      const [status, data] = await respond(action, options.body && JSON.parse(options.body));
      return new Response(JSON.stringify(data), { status });
    },
  };
  for (const name of NAMES) Object.defineProperty(globalThis, name, { value: globals[name], configurable: true, writable: true });
  initCommerce(() => null);
  await settle();
  return { $, window, document, requests, stored, replaced };
}
const original = Object.fromEntries(NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
afterEach(() => {
  for (const name of NAMES) {
    if (original[name]) Object.defineProperty(globalThis, name, original[name]);
    else delete globalThis[name];
  }
});
const storageEvent = (key) => Object.assign(new Event("storage"), { key });

describe("tab that returns from payment", () => {
  const search = `?payment=return&reference=${REFERENCE}`;
  it("shows what was unlocked and the reference, and tells the other tab", async () => {
    const tab = await page({ search, respond: () => [200, { unlocked: true, reference: REFERENCE }] });
    assert.equal(tab.$("#success-panel").hidden, false);
    assert.equal(tab.$("#success-reference").textContent, REFERENCE);
    assert.deepEqual(tab.$("#success-panel").calls, ["focus", "scroll"]);
    assert.ok(tab.stored.has(UNLOCK_KEY));
    assert.match(tab.stored.get(UNLOCK_KEY), /^\d+$/);
    assert.deepEqual(tab.replaced, ["/"]);
    assert.ok(tab.$("#results").classes.has("unlocked"), "the results link stops quoting a price");
    tab.$("#success-load").click();
    assert.deepEqual(tab.$("#file-input").calls, ["click"]);
    tab.$("#success-restore").click();
    assert.equal(tab.$("#restore-purchase").open, true);
  });

  it("shows no success panel and opens restore when payment cannot be confirmed", async () => {
    const tab = await page({ search, respond: () => [403, { error: "Use Restore purchase." }] });
    assert.equal(tab.$("#success-panel").hidden, true);
    assert.equal(tab.$("#restore-purchase").open, true);
    assert.equal(tab.$("#purchase-message").textContent, "Use Restore purchase.");
    assert.equal(tab.stored.size, 0);
  });

  it("states the next step in plain words", async () => {
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    assert.ok(html.includes("Go back to your Chatfold tab, or open your chat file again here to make your keepsake."));
    for (const id of ["success-panel", "success-reference", "success-load", "success-restore"]) assert.ok(html.includes(`id="${id}"`), id);
  });
});

describe("tab left open with the chat", () => {
  const triggers = {
    focus: (tab) => tab.window.dispatchEvent(new Event("focus")),
    visibility: (tab) => tab.document.dispatchEvent(new Event("visibilitychange")),
    storage: (tab) => tab.window.dispatchEvent(storageEvent(UNLOCK_KEY)),
  };
  for (const [name, trigger] of Object.entries(triggers)) {
    it(`unlocks on ${name}`, async () => {
      let paid = false;
      const tab = await page({ respond: () => [200, { available: true, unlocked: paid }] });
      assert.equal(tab.$("#report-button").disabled, true);
      paid = true;
      trigger(tab);
      await settle();
      assert.equal(tab.$("#report-button").disabled, false);
      assert.equal(tab.$("#checkout-link").hidden, true);
      assert.match(tab.$("#purchase-message").textContent, /^Payment confirmed/);
      const count = tab.requests.length;
      trigger(tab);
      await settle();
      assert.equal(tab.requests.length, count, "an unlocked tab stops asking");
    });
  }

  it("ignores hidden tabs and unrelated storage keys", async () => {
    const tab = await page({ respond: () => [200, { available: true, unlocked: false }] });
    tab.document.visibilityState = "hidden";
    tab.document.dispatchEvent(new Event("visibilitychange"));
    tab.window.dispatchEvent(storageEvent("something-else"));
    await settle();
    assert.deepEqual(tab.requests, ["status"]);
  });

  it("checks once more when the unlock arrives during an older check", async () => {
    let release;
    let calls = 0;
    const tab = await page({
      respond: async () => {
        calls += 1;
        if (calls === 2) await new Promise((resolve) => { release = resolve; });
        return [200, { available: true, unlocked: calls > 2 }];
      },
    });
    tab.window.dispatchEvent(new Event("focus"));
    await settle();
    tab.window.dispatchEvent(storageEvent(UNLOCK_KEY));
    tab.document.dispatchEvent(new Event("visibilitychange"));
    release();
    await settle();
    await settle();
    assert.equal(tab.requests.length, 3);
    assert.equal(tab.$("#report-button").disabled, false);
  });
});
