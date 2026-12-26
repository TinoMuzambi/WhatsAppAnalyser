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
const PAGES = ["index.html", "privacy.html", "terms.html"];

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
    for (const icon of JSON.parse(await read("manifest.json")).icons) referred.add(icon.src.slice(1));
    for (const path of referred) assert.ok(files.has(path), path);
  });
});
