#!/usr/bin/env bash
# Encrypted daily data and configuration backup. The private key stays on Agentbox.
set -euo pipefail
umask 077
app=chatfold
state="${PRODUCT_STATE_DIR:-/home/dev/.local/share/homelab/tinotech-$app}"
pubkey="${PRODUCT_BACKUP_PUBKEY:-/home/dev/.config/tinotech-steeper/backup-public.asc}"
max_minutes=$((34 * 24 * 60))

prune() {
  find "$1" -maxdepth 1 -type f \( -name "$app-*.tgz.gpg" -o -name "$app-*.tgz.gpg.sha256" \) -mmin +"$max_minutes" -delete
}

if [[ $# -eq 1 && $1 == pull ]]; then
  dest="${PRODUCT_PULL_DIR:-$HOME/.local/share/tinotech-$app/backups}"
  mkdir -p "$dest"
  exec 9>"$dest/.lock"
  flock -n 9 || { echo "A backup copy is already running." >&2; exit 1; }
  rsync -a --chmod=F600 --include="$app-*.tgz.gpg" --include="$app-*.tgz.gpg.sha256" --exclude='*' "${PRODUCT_PULL_SOURCE:-devbox:$state/backups/}" "$dest/"
  prune "$dest"
  newest="$(find "$dest" -maxdepth 1 -name "$app-*.tgz.gpg" -mmin -1560 | sort | tail -1)"
  [[ -n $newest ]] || { echo "No backup newer than 26 hours." >&2; exit 1; }
  for sum in "$dest"/"$app"-*.tgz.gpg.sha256; do
    [[ -e ${sum%.sha256} ]] || continue
    (cd "$dest" && sha256sum --quiet -c "$(basename "$sum")")
  done
  echo "Encrypted backup copy is current."
  exit 0
fi
[[ $# -eq 0 ]] || { echo "Usage: backup.sh [pull]" >&2; exit 64; }
[[ -d $state/data/visits && -r $state/production/app.env && -r $pubkey ]] ||
  { echo "Data, configuration or backup public key is missing." >&2; exit 1; }
backups="$state/backups"
mkdir -p "$backups"
exec 9>"$state/backup.lock"
flock -n 9 || { echo "A backup is already running." >&2; exit 1; }
prune "$backups"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$backups/$app-$stamp.tgz.gpg"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"; rm -f -- "$out.partial"' EXIT
mkdir -m 700 "$work/gnupg"
tar -C "$state" -cf - data/visits production/app.env |
  gzip -1 |
  gpg --homedir "$work/gnupg" --batch --quiet --trust-model always --recipient-file "$pubkey" --output "$out.partial" --encrypt
mv -- "$out.partial" "$out"
(cd "$backups" && sha256sum "$(basename "$out")" >"$(basename "$out").sha256")
echo "Encrypted backup written."
