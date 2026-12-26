import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFile(`${root}${path}`, "utf8");
const pngSize = async (path) => {
  const bytes = await readFile(`${root}${path}`);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};
const PAGES = ["index.html", "privacy.html", "terms.html", "404.html"];

describe("brand assets", () => {
  it("ships the Chatfold icon set at the declared sizes", async () => {
    assert.deepEqual(await pngSize("apple-touch-icon.png"), [180, 180]);
    assert.deepEqual(await pngSize("static/chatfold-social.png"), [1200, 630]);
    const manifest = JSON.parse(await read("manifest.json"));
    assert.deepEqual(manifest.icons.map(({ purpose }) => purpose), ["any", "any", "maskable"]);
    for (const icon of manifest.icons) {
      const [width, height] = await pngSize(icon.src.slice(1));
      assert.equal(`${width}x${height}`, icon.sizes, icon.src);
    }
  });

  it("uses the mark and icons on every page and has no old icon files", async () => {
    for (const page of PAGES) {
      const html = await read(page);
      for (const href of ["/favicon.ico", "/favicon.svg", "/apple-touch-icon.png"]) assert.ok(html.includes(`href="${href}"`), `${page} ${href}`);
      assert.match(html, /<img src="\/icon\.svg" width="36" height="36" alt="">/, page);
      assert.ok(!html.includes(">CF</span>"), page);
    }
    const files = [...(await readdir(root)), ...(await readdir(`${root}static`))];
    assert.deepEqual(files.filter((name) => /^(android-icon|apple-icon|ms-icon|favicon-)/.test(name)), []);
  });
});

describe("public build", () => {
  let files;
  let out;
  after(() => rm(out, { recursive: true, force: true }));
  before(async () => {
    out = await mkdtemp(`${tmpdir()}/chatfold-build-`);
    const build = spawnSync(process.execPath, [`${root}scripts/build.mjs`], {
      encoding: "utf8", env: { ...process.env, CHATFOLD_BUILD_DIR: out },
    });
    assert.equal(build.status, 0, build.stderr);
    files = new Set(await readdir(out, { recursive: true }));
  });

  it("publishes every local file the pages and manifest refer to", async () => {
    const referred = new Set();
    for (const page of PAGES) {
      for (const [, path] of (await read(page)).matchAll(/(?:href|src)="\/([^"#?]+)/g)) referred.add(path);
    }
    for (const file of await readdir(`${root}static`)) {
      if (!file.endsWith(".mjs")) continue;
      for (const [, module] of (await read(`static/${file}`)).matchAll(/from "\.\/([^"]+)"/g)) referred.add(`static/${module}`);
    }
    for (const icon of JSON.parse(await read("manifest.json")).icons) referred.add(icon.src.slice(1));
    for (const path of [...referred, ...PAGES, "robots.txt", "sitemap.xml"]) assert.ok(files.has(path), path);
  });
});

describe("keepsake previews", () => {
  it("shows both designs and both pages, sized, lazy and labelled as fictional", async () => {
    const html = await read("index.html");
    const images = [...html.matchAll(/<img src="\/static\/previews\/([a-z-]+-[12])\.webp"([^>]*)>/g)];
    assert.deepEqual(images.map(([, name]) => name), ["correspondence-1", "correspondence-2", "after-hours-1", "after-hours-2"]);
    for (const [, name, attributes] of images) {
      assert.match(attributes, /width="794" height="1123" loading="lazy"/, name);
      assert.match(attributes, /alt="[^"]{20,}"/, name);
      const bytes = await readFile(`${root}static/previews/${name}.webp`);
      assert.equal(bytes.subarray(8, 12).toString(), "WEBP", name);
      assert.ok(bytes.length < 150 * 1024, `${name} is ${bytes.length} bytes`);
    }
    assert.ok(html.includes("Preview with fictional sample data"));
  });
});

describe("seller identity and help", () => {
  const booking = "https://tinotech.zohobookings.com/5018431000000047005/#/5018431000000047005";
  it("names the seller and gives contact, booking, privacy, PAIA and terms on every page", async () => {
    for (const page of PAGES) {
      const html = await read(page);
      for (const text of [
        "Made in Cape Town by tinotech", "Not affiliated with WhatsApp or Meta",
        "Sold by tinotech (pty) ltd, registration 2012/053894/07, Cape Town", 'href="mailto:info@tinotech.co.za"',
        'href="https://www.tinotech.co.za/privacy"', 'href="https://www.tinotech.co.za/paia"', 'href="/terms.html"',
      ]) assert.ok(html.includes(text), `${page}: ${text}`);
      const calls = [...html.matchAll(/<a href="(https:\/\/tinotech\.zohobookings\.com[^"]*)"([^>]*)>/g)];
      assert.ok(calls.length, page);
      for (const [, href, attributes] of calls) {
        assert.equal(href, booking);
        assert.equal(attributes, ' target="_blank" rel="noopener noreferrer"');
      }
      assert.doesNotMatch(html, /muzambi|github\.com|\bVAT\b/i, page);
      assert.ok(!html.includes("T" + "inotech"), page);
    }
  });
  it("offers support beside the buy form and on the success panel", async () => {
    const html = await read("index.html");
    for (const [start, end] of [['id="purchase-form"', "</form>"], ['id="success-panel"', "</section>"]]) {
      const block = html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
      assert.match(block, /Questions\? Email <a href="mailto:info@tinotech\.co\.za">info@tinotech\.co\.za<\/a> or <a [^>]+>book a call<\/a>\./, start);
    }
  });
});

describe("not found page and search files", () => {
  it("offers a way home and uses root-relative assets so it works at any depth", async () => {
    const html = await read("404.html");
    assert.match(html, /<a class="primary-button" href="\/">/);
    for (const [, path] of html.matchAll(/(?:href|src)="([^"]+)"/g)) assert.match(path, /^(\/|https:\/\/|mailto:)/, path);
    assert.doesNotMatch(html, /<style| style=|<script(?![^>]*\bsrc=)/);
  });
  it("points crawlers at a sitemap listing only indexable pages", async () => {
    assert.match(await read("robots.txt"), /^Sitemap: https:\/\/chatfold\.tinotech\.co\.za\/sitemap\.xml$/m);
    const listed = [...(await read("sitemap.xml")).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
    assert.deepEqual(listed, ["https://chatfold.tinotech.co.za/"]);
    assert.doesNotMatch(await read("index.html"), /noindex/);
  });
});

describe("phone layout", () => {
  it("links from the results straight to the offer", async () => {
    const html = await read("index.html");
    const results = html.slice(html.indexOf('id="results"'), html.indexOf('id="keepsake"'));
    assert.equal(results.match(/<a class="keepsake-link" href="#keepsake"><strong>Make this a keepsake<\/strong>/g)?.length, 2);
    assert.ok(results.indexOf("keepsake-link") < results.indexOf('class="detail-grid"'), "one sits before the long lists");
  });
  it("keeps sample, footer and terms targets at least 44px and compacts the statistics", async () => {
    const css = await read("static/css/style.css");
    assert.match(css, /\.text-button\{min-height:2\.75rem/);
    assert.match(css, /footer nav a\{display:inline-flex;align-items:center;min-height:2\.75rem\}/);
    assert.match(css, /\.small-copy a,[^{]*\{padding-block:\.9rem\}/);
    assert.match(css, /@media\(max-width:560px\)\{[\s\S]*\.stat-grid\{grid-template-columns:repeat\(3,1fr\)\}/);
  });
});
