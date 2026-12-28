#!/usr/bin/env bash
# Exit nonzero for the existing automation monitor to alert. Print no buyer data.
set -euo pipefail
umask 077
app=chatfold
port=4219
state="/home/dev/.local/share/homelab/tinotech-$app"
container="tinotech-$app-web"
host="$app.tinotech.co.za"
problems=0
bad() { echo "Needs a look: $1"; problems=$((problems + 1)); }
ok() { echo "OK: $1"; }

status="$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$container" 2>/dev/null || true)"
if [[ $status == "running healthy" ]]; then ok "the app is running and healthy."; else bad "the app is not healthy."; fi
local_body="$(curl -fsS --max-time 10 "http://192.168.10.207:$port/api/health" 2>/dev/null || true)"
if [[ -n $local_body ]] && node -e 'const x=JSON.parse(process.argv[1]);process.exit(x.ok&&x.paymentMode==="live"?0:1)' "$local_body"; then
  ok "the local payment configuration is ready."
else bad "the local payment configuration is not ready."; fi

if [[ ${CHATFOLD_PUBLIC_CHECK:-0} == 1 ]]; then
  public_body="$(curl -fsS --max-time 15 "https://$host/api/health" 2>/dev/null || true)"
  if [[ -n $public_body ]] && node -e 'const x=JSON.parse(process.argv[1]);process.exit(x.ok&&x.paymentMode==="live"?0:1)' "$public_body"; then
    ok "the public address is healthy."
  else bad "the public address is not healthy."; fi
else ok "the public address check is waiting for DNS cutover."; fi

if node --env-file="$state/production/app.env" -e '
  fetch("https://www.tinotech.co.za/api/payments/paystack/health", {
    headers: { Authorization: "Bearer " + process.env.TINOTECH_PAYMENTS_TOKEN },
    signal: AbortSignal.timeout(10000)
  }).then(r => r.json()).then(x => process.exit(x.status && x.data?.mode === "live" && x.data?.product === "chatfold-keepsake-v1" ? 0 : 1)).catch(() => process.exit(1));
' >/dev/null 2>&1; then ok "the payment gateway accepts the product token."; else bad "the payment gateway check failed."; fi

if [[ -d $state/data/visits ]]; then
  events="$(find "$state/data/visits/events" -type f -name '*.json' 2>/dev/null | wc -l)"
  floorfile="$state/event-floor"
  floor=0
  [[ -r $floorfile ]] && read -r floor <"$floorfile"
  if ((events >= floor)); then printf '%s\n' "$events" >"$floorfile.tmp" && mv -- "$floorfile.tmp" "$floorfile"; ok "visit records are present ($events)."
  else bad "the visit count fell below its verified floor."; fi
  used="$(df -P "$state/data/visits" | awk 'NR==2 {sub("%","",$5); print $5}')"
  if ((used < 85)); then ok "the data disk has room."; else bad "the data disk is nearly full."; fi
else bad "the visit data folder is missing."; fi

newest="$(find "$state/backups" -maxdepth 1 -name "$app-*.tgz.gpg" -mmin -1560 | sort | tail -1 2>/dev/null || true)"
if [[ -n $newest ]]; then ok "the encrypted backup is current."; else bad "the encrypted backup is missing or old."; fi
if ((problems)); then echo "$problems item(s) need attention."; exit 1; fi
echo "All checks passed."
