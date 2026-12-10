#!/usr/bin/env bash
set -euo pipefail

OPS_DIR="/opt/ops/sales-orders-layout-inbound-parity-20261210"
STAGE="$OPS_DIR/staging"
BACKUP="$OPS_DIR/backup"

ADMIN_HTML="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html"
ADMIN_ASSETS="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets"
NEW_BWP="BusinessWorkbenchPage-sales-layout-20261210-5b0b9eea614030fbeefaa570.js"

echo "=== 1. VERIFY STAGED ARTIFACT & LIVE BASELINE HASHES ==="
node -e '
const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const stage = process.argv[1];
const adminHtml = process.argv[2];
const m = JSON.parse(fs.readFileSync(path.join(stage, "manifest.json"), "utf8"));
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

for (const [fp, expected] of [
  [path.join(stage, m.frontend.newBwpFilename), m.frontend.newBwpHash],
  [path.join(stage, "admin-index.html"), m.frontend.newHtmlHash],
]) {
  const actual = sha(fp);
  if (actual !== expected) throw new Error(`STAGED HASH MISMATCH ${fp}: ${actual} !== ${expected}`);
}
console.log("ALL_STAGED_HASHES_MATCH");

const liveHtmlActual = sha(adminHtml);
if (liveHtmlActual !== m.frontend.oldHtmlHash) {
  throw new Error(`LIVE ADMIN HTML DRIFT: ${liveHtmlActual} !== ${m.frontend.oldHtmlHash}`);
}
console.log("LIVE_BASELINE_HTML_HASH_MATCH");
' "$STAGE" "$ADMIN_HTML"

echo "=== 2. BACKUP CURRENT LIVE HTML & CREATE ROLLBACK.SH ==="
mkdir -p "$BACKUP"
cp -p "$ADMIN_HTML" "$BACKUP/admin-index.html"

cat > "$OPS_DIR/rollback.sh" <<'ROLLBACK_EOF'
#!/usr/bin/env bash
set -euo pipefail
OPS_DIR="/opt/ops/sales-orders-layout-inbound-parity-20261210"
BACKUP="$OPS_DIR/backup"
cp -p "$BACKUP/admin-index.html" /opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html.rollback
mv -f /opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html.rollback /opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html
echo "ROLLBACK_COMPLETE"
ROLLBACK_EOF
chmod +x "$OPS_DIR/rollback.sh"

echo "=== 3. ATOMIC INSTALL OF IMMUTABLE BWP & ADMIN HTML ==="
cp -f "$STAGE/$NEW_BWP" "$ADMIN_ASSETS/$NEW_BWP"
cp -f "$STAGE/admin-index.html" "${ADMIN_HTML}.new"
mv -f "${ADMIN_HTML}.new" "$ADMIN_HTML"

echo "=== 4. VERIFY PM2 STATUS & LIVE SHA-256 ==="
pm2 jlist | node -e '
const d = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
const target = d.filter(p => p.name === "dianzi51" || p.name === "dianzi51-admin");
console.log(JSON.stringify(target.map(p => ({ name: p.name, status: p.pm2_env.status, pid: p.pid, restarts: p.pm2_env.restart_time })), null, 2));
if (target.some(p => p.pm2_env.status !== "online")) {
  throw new Error("SOME_PM2_PROCESS_NOT_ONLINE");
}
'

echo "=== LIVE DEPLOYED SHA-256 ==="
sha256sum "$ADMIN_HTML" "$ADMIN_ASSETS/$NEW_BWP"

echo "=== LIVE HTTP HEALTH CHECK ==="
curl -fsS -o /dev/null -w "ADMIN_HTML_HTTP=%{http_code}\n" https://admin.51dianzi.com/
curl -fsS -o /dev/null -w "ADMIN_BWP_HTTP=%{http_code}\n" "https://admin.51dianzi.com/assets/$NEW_BWP"
ADMIN_BODY=$(curl -fsS https://admin.51dianzi.com/)
echo "$ADMIN_BODY" | grep -o "$NEW_BWP" | head -n 1

echo "DEPLOY_SUCCESS_ALL_VERIFIED"
