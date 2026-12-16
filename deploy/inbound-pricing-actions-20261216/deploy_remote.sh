#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/inbound-pricing-actions-20261216
STAGE=$OPS/stage
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
mkdir -p "$OPS"
exec 9>/opt/ops/inbound-pricing-actions-20261216/deploy.lock
flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }

RUNTIME=$(node -e "console.log(require('$STAGE/backend-manifest.json').runtimeName)")
BWP=$(node -e "console.log(require('$STAGE/frontend-manifest.json').newBwpName)")
[[ "$RUNTIME" =~ ^inboundPackage\.[a-f0-9]{24}\.runtime\.mjs$ ]]
[[ "$BWP" =~ ^BusinessWorkbenchPage-inbound-pricing-actions-20261216-[a-f0-9]{24}\.js$ ]]

verify_hashes() {
  node --input-type=module - "$STAGE" "$FRONT" "$PUBLIC" "$1" <<'JS'
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const [stage, front, pub, mode] = process.argv.slice(2);
const b = JSON.parse(fs.readFileSync(stage + '/backend-manifest.json', 'utf8'));
const f = JSON.parse(fs.readFileSync(stage + '/frontend-manifest.json', 'utf8'));
const h = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

assert.equal(h(front + '/dist/index.js'), mode === 'old' ? b.oldFrontSha256 : b.newFrontSha256, 'front/dist/index.js hash mismatch');
assert.equal(h(pub + '/index.html'), mode === 'new' ? f.newHtmlSha256 : f.oldHtmlSha256, 'public/index.html hash mismatch');
assert.equal(h(front + '/runtime/' + b.runtimeName), b.runtimeSha256, 'runtime hash mismatch');
assert.equal(h(pub + '/assets/' + f.newBwpName), f.newBwpSha256, 'BWP asset hash mismatch');

for (const [name, expected] of [
  ['front-index.js', b.newFrontSha256],
  ['admin-index.html', f.newHtmlSha256],
  [b.runtimeName, b.runtimeSha256],
  [f.newBwpName, f.newBwpSha256],
]) {
  assert.equal(h(path.join(stage, name)), expected, 'staged hash mismatch ' + name);
}
if (mode !== 'old') {
  const ps = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' })).filter(p => ['dianzi51', 'dianzi51-admin'].includes(p.name));
  assert(ps.length >= 6, 'Expected at least 6 pm2 cluster workers');
  assert(ps.every(p => p.pm2_env.status === 'online'), 'All PM2 workers must be online');
}
console.log('HASHES_VERIFIED', mode);
JS
}

echo "=== STEP 1: IDEMPOTENT DB MIGRATION (plannedSalePrice) ==="
node "$STAGE/migrate_db.mjs"

echo "=== STEP 2: INSTALL IMMUTABLE RUNTIME & BWP ASSETS ==="
for pair in "$STAGE/$RUNTIME:$FRONT/runtime/$RUNTIME" "$STAGE/$BWP:$PUBLIC/assets/$BWP"; do
  src=${pair%%:*}
  dst=${pair#*:}
  if [ -e "$dst" ]; then
    cmp -s "$src" "$dst"
  else
    install -m 644 "$src" "$dst"
  fi
done
verify_hashes old

echo "=== STEP 3: BACKUP LIVE FILES & REGISTER ROLLBACK ==="
BACKUP="$OPS/backup-$(date +%Y%m%d%H%M%S)"
mkdir -p "$BACKUP"
cp -p "$FRONT/dist/index.js" "$BACKUP/front-index.js"
cp -p "$PUBLIC/index.html" "$BACKUP/admin-index.html"
cp -p "$STAGE/backend-manifest.json" "$BACKUP/backend-manifest.json"
cp -p "$STAGE/frontend-manifest.json" "$BACKUP/frontend-manifest.json"

cat > "$OPS/rollback.sh" <<ROLLBACK
#!/usr/bin/env bash
set -euo pipefail
install -m 644 "$BACKUP/admin-index.html" "$PUBLIC/index.html.rollback.tmp"
mv -f "$PUBLIC/index.html.rollback.tmp" "$PUBLIC/index.html"
install -m 644 "$BACKUP/front-index.js" "$FRONT/dist/index.js.rollback.tmp"
mv -f "$FRONT/dist/index.js.rollback.tmp" "$FRONT/dist/index.js"
pm2 reload dianzi51
echo ROLLBACK_COMPLETE
ROLLBACK
chmod 700 "$OPS/rollback.sh"

INSTALLED=0
rollback_error() {
  rc=$1
  trap - ERR INT TERM
  if [ "$INSTALLED" = 1 ]; then
    echo DEPLOY_FAILED_ROLLING_BACK
    "$OPS/rollback.sh" || true
  fi
  exit "$rc"
}
trap 'rollback_error $?' ERR
trap 'rollback_error 130' INT
trap 'rollback_error 143' TERM

echo "=== STEP 4: ATOMIC BACKEND SWAP & PM2 RELOAD ==="
INSTALLED=1
install -m 644 "$STAGE/front-index.js" "$FRONT/dist/index.js.deploy.tmp"
mv -f "$FRONT/dist/index.js.deploy.tmp" "$FRONT/dist/index.js"
pm2 reload dianzi51
sleep 2
verify_hashes backend

echo "=== STEP 5: BACKEND LIVE HEALTH & AUTH GUARD ==="
curl --retry 4 --retry-all-errors --retry-delay 2 --max-time 20 -A 'Mozilla/5.0' -fsS -o "$OPS/front-auth-health.json" -w 'FRONT_AUTH_HTTP=%{http_code}\n' https://51dianzi.com/api/trpc/auth.me
node -e "const r=require('$OPS/front-auth-health.json'); if(!r.result || r.error) throw Error('FRONT_API_HEALTH_FAILED');"
node --input-type=module <<'JS'
for (const [origin, p] of [
  ['https://51dianzi.com', '/api/trpc/inbound.updateDetails'],
  ['https://admin.51dianzi.com', '/api/business-trpc/inbound.updateDetails'],
  ['https://admin.51dianzi.com', '/api/business-trpc/inbound.cancel'],
]) {
  const r = await fetch(origin + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, Referer: origin + '/', 'Sec-Fetch-Site': 'same-origin', 'x-business-merchant-id': '51', 'User-Agent': 'Mozilla/5.0' },
    body: JSON.stringify({ json: {} }),
    signal: AbortSignal.timeout(20000),
  });
  if (![401, 403].includes(r.status)) throw Error('ANONYMOUS_WRITE_NOT_REJECTED ' + p + ' ' + r.status);
  console.log('ANONYMOUS_WRITE_REJECTED', p, r.status);
}
JS

echo "=== STEP 6: ATOMIC ADMIN HTML SWITCH & PUBLIC HASH CHECK ==="
install -m 644 "$STAGE/admin-index.html" "$PUBLIC/index.html.deploy.tmp"
mv -f "$PUBLIC/index.html.deploy.tmp" "$PUBLIC/index.html"
verify_hashes new

curl --retry 3 --max-time 30 -fsS -A 'Mozilla/5.0' -o "$OPS/public-index.html" -w 'ADMIN_HTTP=%{http_code}\n' https://admin.51dianzi.com/
cmp -s "$OPS/public-index.html" "$STAGE/admin-index.html"
curl --retry 3 --max-time 30 -fsS -A 'Mozilla/5.0' -o "$OPS/public-bwp.js" -w 'BWP_HTTP=%{http_code}\n' "https://admin.51dianzi.com/assets/$BWP"
cmp -s "$OPS/public-bwp.js" "$STAGE/$BWP"

trap - ERR INT TERM
echo "INBOUND_PRICING_ACTIONS_DEPLOY_SUCCESS"
