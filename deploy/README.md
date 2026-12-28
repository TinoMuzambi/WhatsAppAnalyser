# Chatfold on Devbox

The customer address stays `https://chatfold.tinotech.co.za`. The Netlify site
`chatfold-tinotech.netlify.app` stays published as the DNS rollback target.
The payment gateway stays at
`https://www.tinotech.co.za/api/payments/paystack`. No Netlify release is
needed for this move.

Build the reviewed commit with `deploy/Dockerfile`. The image includes only
public assets and server code. Install `deploy/compose.yaml` under
`/opt/tinotech-chatfold` on Devbox, with an immutable `CHATFOLD_IMAGE` in
`image.env`. The private `production/app.env` and `data/visits` live under
`/home/dev/.local/share/homelab/tinotech-chatfold`. Keep the September 2026
unlock signing secret and product-scoped gateway token unchanged. Load the
original private keepsake design as a server-only environment value. The price
is R79. Do not put any of these values in Git or command output.

## Visits and cutover

The old Netlify Blobs `visits` store contains `events/` keys.
`scripts/export-visits.mjs` copies them with the original keys and verifies
every copied value. Run it with the known Netlify site ID and a private
directory outside any checkout. Copy its `events/` directory to Devbox with
`rsync -a --ignore-existing`. Repeat the export and copy immediately before
the DNS switch and during propagation. Compare source counts and sampled JSON
values with Devbox. Keep the source export as a backup.

Do not switch DNS until the image, payment configuration, free in-browser
analysis, unpaid checkout redirect to Paystack, TLS certificate, backup and
isolated restore test pass. The checkout must quote R79 and the callback must
remain `/?payment=return`. Verify the public host through Traefik with a
forced DNS resolve before changing the CNAME. The public DNS record is DNS
only.

The old CNAME target is `chatfold-tinotech.netlify.app`. Rollback restores
that exact target, leaves Netlify and the legacy Vercel receipt verifier
untouched, and runs `scripts/import-visits-netlify.mjs` to reconcile events
written on Devbox. Keep both stores until all traffic follows the final DNS
target. The importer never replaces a different existing event.

## Operations

`deploy/backup.sh` encrypts visits and the private environment file daily
with the existing public backup key. `deploy/backup.sh pull` copies ciphertext
to Agentbox. `deploy/restore-test.sh` decrypts in an isolated temporary
directory and checks the content and nondecreasing event count. The private
key stays on Agentbox. `deploy/daily-check.sh` checks container health, the
local payment configuration, the gateway token, visits, disk and backup age.
Set `CHATFOLD_PUBLIC_CHECK=1` on its timer only after DNS cutover.
