#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/inbound-members-modal-polish-20261216
STAGE=$OPS/stage
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
mkdir -p "$OPS"
exec 9>"$OPS/deploy.lock"
flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }

BWP=$(node -e "console.log(require('$STAGE/frontend-manifest.json').newBwpName)")
[[ "$BWP" =~ ^BusinessWorkbenchPage-inbound-members-modal-20261216-[a-f0-9]{24}\.js$ ]]

verify_hashes() {
  node --input-type=module - "$STAGE" "$PUBLIC" "$1" <<'JS'
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const [stage, pub, mode] = process.argv.slice(2);
const f = JSON.parse(fs.readFileSync(stage + '/frontend-manifest.json', 'utf8'));
const h = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

assert.equal(h(pub + '/index.html'), mode === 'new' ? f.newHtmlSha256 : f.oldHtmlSha256, 'public/index.html hash mismatch');
assert.equal(h(pub + '/assets/' + f.newBwpName), f.newBwpSha256, 'BWP asset hash mismatch');

for (const [name, expected] of [
  ['admin-index.html', f.newHtmlSha256],
  [f.newBwpName, f.newBwpSha256],
]) {
  assert.equal(h(path.join(stage, name)), expected, 'staged hash mismatch ' + name);
}
const ps = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' })).filter(p => ['dianzi51', 'dianzi51-admin'].includes(p.name));
assert(ps.length >= 6, 'Expected at least 6 pm2 cluster workers');
assert(ps.every(p => p.pm2_env.status === 'online'), 'All PM2 workers must be online');
console.log('FRONTEND_HASHES_VERIFIED', mode);
JS
}

echo "=== STEP 1: INSTALL IMMUTABLE BWP ASSET ==="
dst="$PUBLIC/assets/$BWP"
if [ -e "$dst" ]; then
  cmp -s "$STAGE/$BWP" "$dst"
else
  install -m 644 "$STAGE/$BWP" "$dst"
fi
verify_hashes old

echo "=== STEP 2: BACKUP LIVE HTML & REGISTER ROLLBACK ==="
BACKUP="$OPS/backup-$(date +%Y%m%d%H%M%S)"
mkdir -p "$BACKUP"
cp -p "$PUBLIC/index.html" "$BACKUP/admin-index.html"
cp -p "$STAGE/frontend-manifest.json" "$BACKUP/frontend-manifest.json"

cat > "$OPS/rollback.sh" <<ROLLBACK
#!/usr/bin/env bash
set -euo pipefail
install -m 644 "$BACKUP/admin-index.html" "$PUBLIC/index.html.rollback.tmp"
mv -f "$PUBLIC/index.html.rollback.tmp" "$PUBLIC/index.html"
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

echo "=== STEP 3: ATOMIC ADMIN HTML SWITCH & PUBLIC HASH CHECK ==="
INSTALLED=1
install -m 644 "$STAGE/admin-index.html" "$PUBLIC/index.html.deploy.tmp"
mv -f "$PUBLIC/index.html.deploy.tmp" "$PUBLIC/index.html"
verify_hashes new

curl --retry 3 --max-time 30 -fsS -A 'Mozilla/5.0' -o "$OPS/public-index.html" -w 'ADMIN_HTTP=%{http_code}\n' https://admin.51dianzi.com/
cmp -s "$OPS/public-index.html" "$STAGE/admin-index.html"
curl --retry 3 --max-time 30 -fsS -A 'Mozilla/5.0' -o "$OPS/public-bwp.js" -w 'BWP_HTTP=%{http_code}\n' "https://admin.51dianzi.com/assets/$BWP"
cmp -s "$OPS/public-bwp.js" "$STAGE/$BWP"

trap - ERR INT TERM
echo "INBOUND_MEMBERS_MODAL_POLISH_DEPLOY_SUCCESS"
