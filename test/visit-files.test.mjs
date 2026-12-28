import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileStore } from "../_server/visit-files.mjs";

test("local visit store keeps concurrent events under the original keys", async () => {
  const root = await mkdtemp(join(tmpdir(), "chatfold-visits-"));
  process.env.CHATFOLD_VISITS_DIR = root;
  try {
    const keys = Array.from({ length: 25 }, () => `events/2026-12-28/${randomUUID()}`);
    await Promise.all(keys.map(key => fileStore.setJSON(key, { day: "2026-12-28", kind: "visit" })));
    assert.equal((await readdir(join(root, "events", "2026-12-28"))).length, 25);
    for (const key of keys) assert.deepEqual(await fileStore.getJSON(key), { day: "2026-12-28", kind: "visit" });
    await assert.rejects(fileStore.setJSON("../private", {}), /Invalid visit key/);
  } finally {
    delete process.env.CHATFOLD_VISITS_DIR;
    await rm(root, { recursive: true, force: true });
  }
});
