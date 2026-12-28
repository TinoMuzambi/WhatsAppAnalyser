#!/usr/bin/env bash
# Decrypt into a private temporary folder on Agentbox and validate the snapshot.
set -euo pipefail
umask 077
app=chatfold
dir="${PRODUCT_PULL_DIR:-$HOME/.local/share/tinotech-$app/backups}"
if [[ $# -eq 0 ]]; then
  file="$(find "$dir" -maxdepth 1 -name "$app-*.tgz.gpg" | sort | tail -1)"
else
  file="$1"
fi
[[ -f $file ]] || { echo "No backup file found." >&2; exit 1; }
(cd "$(dirname "$file")" && sha256sum --quiet -c "$(basename "$file").sha256")
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
gpg --batch --quiet --decrypt "$file" | tar -xz -C "$work"
node - "$work" "$dir/.restore-event-floor" "$app" <<'JS'
const fs = require("node:fs");
const path = require("node:path");
const [root, floorFile, app] = process.argv.slice(2);
const data = path.join(root, "data/visits");
const env = fs.readFileSync(path.join(root, "production/app.env"), "utf8");
const required = app === "chasekit"
  ? ["CHASEKIT_UNLOCK_SECRET", "TINOTECH_PAYMENTS_TOKEN", "CHASEKIT_PRICE_ZAR"]
  : ["CHATFOLD_UNLOCK_SECRET", "TINOTECH_PAYMENTS_TOKEN", "CHATFOLD_TEMPLATE_GZIP_BASE64"];
for (const key of required) {
  if (!env.split("\n").some(line => line.startsWith(key + "="))) throw new Error("Backup configuration is incomplete.");
}
let events = 0;
const eventDir = path.join(data, "events");
if (fs.existsSync(eventDir)) {
  for (const day of fs.readdirSync(eventDir)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Unexpected event day.");
    for (const file of fs.readdirSync(path.join(eventDir, day))) {
      if (!/^[0-9a-f-]{36}\.json$/.test(file)) throw new Error("Unexpected event key.");
      const event = JSON.parse(fs.readFileSync(path.join(eventDir, day, file)));
      if (event.day !== day || !["visit", "checkout_started", "unlocked"].includes(event.kind)) throw new Error("Invalid event.");
      events++;
    }
  }
}
let pending = 0;
const pendingDir = path.join(data, "pending");
if (fs.existsSync(pendingDir)) for (const file of fs.readdirSync(pendingDir)) {
  if (!/^[0-9a-f]{64}\.json$/.test(file)) throw new Error("Unexpected pending key.");
  const entry = JSON.parse(fs.readFileSync(path.join(pendingDir, file)));
  if (typeof entry.source !== "string") throw new Error("Invalid pending entry.");
  pending++;
}
const floor = fs.existsSync(floorFile) ? Number(fs.readFileSync(floorFile, "utf8")) : 0;
if (!Number.isSafeInteger(floor) || events < floor) throw new Error("Backup lost previously verified visit events.");
fs.writeFileSync(floorFile + ".tmp", String(events) + "\n", { mode: 0o600 });
fs.renameSync(floorFile + ".tmp", floorFile);
console.log("Restore test passed: events", events, "pending", pending);
JS
