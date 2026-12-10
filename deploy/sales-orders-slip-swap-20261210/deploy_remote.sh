#!/usr/bin/env bash
set -euo pipefail

OPS_DIR="/opt/ops/sales-orders-slip-swap-20261210"
STAGE="$OPS_DIR/staging"
BACKUP="$OPS_DIR/backup"

ADMIN_HTML="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html"
ADMIN_ASSETS="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets"
FRONT_DIST="/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js"
FRONT_RUNTIME="/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/runtime"

NEW_BWP="BusinessWorkbenchPage-sales-swap-20261210-628a008d4eac88d14f71d424.js"
NEW_CRM="CrmCompanyStock.20261210c.0f6da97509632928.runtime.mjs"

echo "=== 1. VERIFY STAGED ARTIFACT & LIVE BASELINE HASHES ==="
node -e '
const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const stage = process.argv[1];
const adminHtml = process.argv[2];
const frontDist = process.argv[3];
const m = JSON.parse(fs.readFileSync(path.join(stage, "manifest.json"), "utf8"));
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

const stagedChecks = [
  [path.join(stage, m.frontend.newBwpFilename), m.frontend.newBwpHash],
  [path.join(stage, "admin-index.html"), m.frontend.newHtmlHash],
  [path.join(stage, "front-" + m.frontBackend.newCrmFile), m.frontBackend.newCrmHash],
  [path.join(stage, "front-index.js"), m.frontBackend.newIndexHash],
];
for (const [fp, expected] of stagedChecks) {
  const actual = sha(fp);
  if (actual !== expected) throw new Error(`STAGED HASH MISMATCH ${fp}: ${actual} !== ${expected}`);
}
console.log("ALL_4_STAGED_HASHES_MATCH");

const liveHtmlActual = sha(adminHtml);
if (liveHtmlActual !== m.frontend.oldHtmlHash) {
  throw new Error(`LIVE ADMIN HTML DRIFT: ${liveHtmlActual} !== ${m.frontend.oldHtmlHash}`);
}
const liveFrontActual = sha(frontDist);
if (liveFrontActual !== m.frontBackend.oldIndexHash) {
  throw new Error(`LIVE FRONT DIST DRIFT: ${liveFrontActual} !== ${m.frontBackend.oldIndexHash}`);
}
console.log("ALL_LIVE_BASELINE_HASHES_MATCH");
' "$STAGE" "$ADMIN_HTML" "$FRONT_DIST"

echo "=== 2. BACKUP CURRENT LIVE FILES & CREATE ROLLBACK.SH ==="
mkdir -p "$BACKUP"
cp -p "$ADMIN_HTML" "$BACKUP/admin-index.html"
cp -p "$FRONT_DIST" "$BACKUP/front-index.js"

cat > "$OPS_DIR/rollback.sh" <<'ROLLBACK_EOF'
#!/usr/bin/env bash
set -euo pipefail
OPS_DIR="/opt/ops/sales-orders-slip-swap-20261210"
BACKUP="$OPS_DIR/backup"
cp -p "$BACKUP/front-index.js" /opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js.rollback
mv -f /opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js.rollback /opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js
cp -p "$BACKUP/admin-index.html" /opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html.rollback
mv -f /opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html.rollback /opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html
pm2 reload dianzi51
echo "ROLLBACK_COMPLETE"
ROLLBACK_EOF
chmod +x "$OPS_DIR/rollback.sh"

echo "=== 3. ATOMIC INSTALL OF IMMUTABLE MODULES & ENTRYPOINTS ==="
cp -f "$STAGE/$NEW_BWP" "$ADMIN_ASSETS/$NEW_BWP"
cp -f "$STAGE/front-$NEW_CRM" "$FRONT_RUNTIME/$NEW_CRM"

cp -f "$STAGE/front-index.js" "${FRONT_DIST}.new"
mv -f "${FRONT_DIST}.new" "$FRONT_DIST"

cp -f "$STAGE/admin-index.html" "${ADMIN_HTML}.new"
mv -f "${ADMIN_HTML}.new" "$ADMIN_HTML"

echo "=== 4. PM2 ZERO-DOWNTIME RELOAD ==="
pm2 reload dianzi51
sleep 3

echo "=== 5. VERIFY PM2 STATUS & LIVE SHA-256 ==="
pm2 jlist | node -e '
const d = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
const target = d.filter(p => p.name === "dianzi51" || p.name === "dianzi51-admin");
console.log(JSON.stringify(target.map(p => ({ name: p.name, status: p.pm2_env.status, pid: p.pid, restarts: p.pm2_env.restart_time })), null, 2));
if (target.some(p => p.pm2_env.status !== "online")) {
  throw new Error("SOME_PM2_PROCESS_NOT_ONLINE");
}
'

echo "=== LIVE DEPLOYED SHA-256 ==="
sha256sum \
  "$ADMIN_HTML" \
  "$ADMIN_ASSETS/$NEW_BWP" \
  "$FRONT_RUNTIME/$NEW_CRM" \
  "$FRONT_DIST"

echo "=== LIVE HTTP HEALTH CHECK ==="
curl -fsS -o /dev/null -w "ADMIN_HTML_HTTP=%{http_code}\n" https://admin.51dianzi.com/
curl -fsS -o /dev/null -w "ADMIN_BWP_HTTP=%{http_code}\n" "https://admin.51dianzi.com/assets/$NEW_BWP"
curl -fsS -o /dev/null -w "FRONT_HOME_HTTP=%{http_code}\n" https://51dianzi.com/
ADMIN_BODY=$(curl -fsS https://admin.51dianzi.com/)
echo "$ADMIN_BODY" | grep -o "$NEW_BWP" | head -n 1

echo "=== RECENT PM2 ERROR LOG TAIL (LAST 8 LINES) ==="
pm2 logs dianzi51 --err --nostream --lines 8 || true

echo "DEPLOY_SUCCESS_ALL_VERIFIED"
