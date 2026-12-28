import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

function pathFor(key) {
  const root = process.env.CHATFOLD_VISITS_DIR;
  if (!root) throw new Error("CHATFOLD_VISITS_DIR is required");
  if (!/^events\/[0-9]{4}-[0-9]{2}-[0-9]{2}\/[0-9a-f-]{36}$/.test(key)) throw new Error("Invalid visit key");
  return join(root, `${key}.json`);
}

export const fileStore = {
  async setJSON(key, value) {
    const path = pathFor(key);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(value), { flag: "wx", mode: 0o600 });
      await rename(temporary, path);
    } finally { await rm(temporary, { force: true }); }
  },
  async getJSON(key) {
    try { return JSON.parse(await readFile(pathFor(key), "utf8")); }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
  },
};
