#!/usr/bin/env node
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const REPO = "/home/ubuntu/51dianzi-platform--manager";
const BASELINE = "/tmp/sales-slip-swap-release-20261210";
const OUT = "/tmp/inbound-cleanup-void-sold-20261210";
const DEPLOY_DIR = path.join(REPO, "deploy/inbound-cleanup-void-sold-20261210");

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(DEPLOY_DIR, { recursive: true });

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function replaceExact(src, needle, replacement, expectedCount, label) {
  const parts = src.split(needle);
  assert.equal(
    parts.length - 1,
    expectedCount,
    `[${label}] expected ${expectedCount} matches, got ${parts.length - 1}`,
  );
  return parts.join(replacement);
}

function checkEsmSyntax(filePath) {
  execFileSync("node", ["--input-type=module", "--check"], {
    input: fs.readFileSync(filePath),
    stdio: ["pipe", "pipe", "pipe"],
  });
}

const baseManifest = JSON.parse(
  fs.readFileSync(path.join(BASELINE, "manifest.json"), "utf8"),
);

// ---------------------------------------------------------------------------
// 1. Patch Frontend BusinessWorkbenchPage & admin-index.html
// ---------------------------------------------------------------------------
const oldBwpFilename = baseManifest.frontend.newBwpFilename;
const liveBwp = fs.readFileSync(path.join(BASELINE, oldBwpFilename), "utf8");
const liveBwpHash = sha256(liveBwp);
assert.equal(liveBwpHash, baseManifest.frontend.newBwpHash, "Baseline BWP hash mismatch");

let nextBwp = liveBwp;

// 1a. Remove 作废待退款 / 付款未登记 / 库存总价值 / 点击金额查看明细 from inbound-statistics
nextBwp = replaceExact(
  nextBwp,
  `                        r("div", { className: "inbound-overview-stat", "data-inbound-stat": "cancelled-refund", children: [ e("span", { children: "\\u4F5C\\u5E9F\\u5F85\\u9000\\u6B3E" }), e("strong", { children: overview ? \`\\xA5\${re(overview.cancelledPaidAmount)}\` : "\\u2014" }) ] }),
                        r("div", { className: "inbound-overview-stat", "data-inbound-stat": "untracked", children: [ e("span", { children: "\\u4ED8\\u6B3E\\u672A\\u767B\\u8BB0" }), r("strong", { children: overview ? [String(overview.untrackedCount ?? 0), e("small", { children: " \\u5355" })] : "\\u2014" }) ] }),
                        r("button", {
                          type: "button",
                          className: "inbound-overview-button",
                          title:
                            overview?.inventoryScopeAvailable === !1
                              ? "\\u5F53\\u524D\\u91C7\\u8D2D\\u8303\\u56F4\\u4E0D\\u63D0\\u4F9B\\u5E93\\u5B58\\u4F30\\u503C"
                              : "\\u67E5\\u770B\\u5F53\\u524D\\u53EF\\u7528\\u5E93\\u5B58",
                          onClick: () => navigate("/inventory"),
                          children: [
                            e("span", {
                              children: "\\u5E93\\u5B58\\u603B\\u4EF7\\u503C",
                            }),
                            e("strong", {
                              children:
                                overview &&
                                overview.inventoryScopeAvailable !== !1
                                  ? \`\${overview.totalInventoryValueComplete ? "" : "\\u7EA6 "}\\xA5\${re(overview.totalInventoryValue)}\`
                                  : "\\u2014",
                            }),
                          ],
                        }),`,
  `                        e("style", { children: ".inbound-management-page .inbound-statistics::after{content:none!important;display:none!important}" }),`,
  1,
  "inbound.overview.cleanup",
);

// 1b. Add "已售" ("sold") tab right after "已作废"
nextBwp = replaceExact(
  nextBwp,
  `                                e("div", { className:"i2-list-tabs", role:"tablist", "aria-label":"入库状态", children:[
                                  ["all","全部"],["in_transit","在途"],["received","已入库"],["cancelled","已作废"]
                                ].map(([status,label]) => e("button", {
                                  type:"button",role:"tab",key:status,
                                  "aria-selected": (filters.status || "all") === status,
                                  className: (filters.status || "all") === status ? "on" : "",
                                  onClick:() => { setFilterInput(value => ({...value,status})); setFilters(value => ({...value,status})); setPage(1); setSelectedIds(new Set()); },
                                  children:label + (__i2AllRowsQuery.data ? " " + __i2AllRowsQuery.data.filter(row => status === "all" || row.status === status).length : "")
                                })) }),`,
  `                                e("div", { className:"i2-list-tabs", role:"tablist", "aria-label":"入库状态", children:[
                                  ["all","全部"],["in_transit","在途"],["received","已入库"],["cancelled","已作废"],["sold","已售"]
                                ].map(([status,label]) => e("button", {
                                  type:"button",role:"tab",key:status,
                                  "aria-selected": (filters.status || "all") === status,
                                  className: (filters.status || "all") === status ? "on" : "",
                                  onClick:() => { setFilterInput(value => ({...value,status})); setFilters(value => ({...value,status})); setPage(1); setSelectedIds(new Set()); },
                                  children:label + (__i2AllRowsQuery.data ? " " + __i2AllRowsQuery.data.filter(row => status === "all" ? true : status === "sold" ? (row.status !== "cancelled" && Number(row.linkedSalesOrderCount || 0) > 0) : row.status === status).length : "")
                                })) }),`,
  1,
  "inbound.tabs.addSold",
);

// 1c. Refresh all-rows tab counts immediately after voiding an inbound order
nextBwp = replaceExact(
  nextBwp,
  `                      setEditingRow(null),
                      refetch(),
                      inboundUtils.overview.invalidate());
                  },
                  onError: (error) => {
                    (p.error(error.message),
                      error.message.includes(
                        "\\u4ED8\\u6B3E\\u8BB0\\u5F55\\u5DF2\\u53D8\\u5316",
                      ) &&`,
  `                      setEditingRow(null),
                      refetch(),
                      inboundUtils.list.invalidate(),
                      inboundUtils.overview.invalidate());
                  },
                  onError: (error) => {
                    (p.error(error.message),
                      error.message.includes(
                        "\\u4ED8\\u6B3E\\u8BB0\\u5F55\\u5DF2\\u53D8\\u5316",
                      ) &&`,
  1,
  "inbound.cancel.invalidateList",
);

// Sanity checks: previous releases preserved
assert(nextBwp.includes("__sv2_slip_modal"), "Release 4 wide slip picker missing!");
assert(nextBwp.includes("__i2_readUrlSlipNo"), "Release 3 inbound ?slipNo= jump missing!");
assert(nextBwp.includes('["sold","已售"]'), "Sold tab missing!");
assert(!nextBwp.includes('"cancelled-refund"'), "cancelled-refund stat still present!");
assert(!nextBwp.includes('"data-inbound-stat": "untracked"'), "untracked stat still present!");

const newBwpHash = sha256(nextBwp);
const newBwpFilename = `BusinessWorkbenchPage-inbound-fix-20261210-${newBwpHash.slice(0, 24)}.js`;
const newBwpOutPath = path.join(OUT, newBwpFilename);
fs.writeFileSync(newBwpOutPath, nextBwp, "utf8");
checkEsmSyntax(newBwpOutPath);

const liveHtml = fs.readFileSync(path.join(BASELINE, "admin-index.html"), "utf8");
const liveHtmlHash = sha256(liveHtml);
assert.equal(liveHtmlHash, baseManifest.frontend.newHtmlHash, "Baseline HTML hash mismatch");

const oldAssetUrl = `/assets/${oldBwpFilename}`;
const newAssetUrl = `/assets/${newBwpFilename}`;
assert(liveHtml.includes(oldAssetUrl), "live admin-index.html missing previous BWP URL");
const nextHtml = liveHtml.split(oldAssetUrl).join(newAssetUrl);
const newHtmlHash = sha256(nextHtml);
fs.writeFileSync(path.join(OUT, "admin-index.html"), nextHtml, "utf8");

// ---------------------------------------------------------------------------
// 2. Patch Backend front-index.js (legacy super_admin void + sold filter)
// ---------------------------------------------------------------------------
const liveFrontIdxBuf = fs.readFileSync(path.join(BASELINE, "front-index.js"));
const liveFrontIdxHash = sha256(liveFrontIdxBuf);
assert.equal(liveFrontIdxHash, baseManifest.frontBackend.newIndexHash, "Baseline front-index.js hash mismatch");

let nextFrontIdx = liveFrontIdxBuf.toString("utf8");

// 2a. Fix lockInboundProcurementOrder for legacy unowned orders when actor is active enterprise super_admin
nextFrontIdx = replaceExact(
  nextFrontIdx,
  `async function lockInboundProcurementOrder(executor, access, id) {
  const result = rows(await executor.execute(sql\`SELECT io.id FROM inbound_orders io WHERE io.id = \${id} AND \${inboundProcurementWhere(access)} LIMIT 1 FOR UPDATE\`));
  if (result.length !== 1) throw missing();
  const owners = rows(await executor.execute(sql\`SELECT buyerUserId, teamId, enterpriseId, ownerUserId, staffTeamId, buyerAdminUserId FROM inbound_procurement_owners WHERE inboundOrderId = \${id} FOR UPDATE\`));
  if (owners.length !== 1) throw missing();`,
  `async function lockInboundProcurementOrder(executor, access, id) {
  const result = rows(await executor.execute(sql\`SELECT io.id FROM inbound_orders io WHERE io.id = \${id} AND \${inboundProcurementWhere(access)} LIMIT 1 FOR UPDATE\`));
  if (result.length !== 1) throw missing();
  const owners = rows(await executor.execute(sql\`SELECT buyerUserId, teamId, enterpriseId, ownerUserId, staffTeamId, buyerAdminUserId FROM inbound_procurement_owners WHERE inboundOrderId = \${id} FOR UPDATE\`));
  if (owners.length === 0 && access.canReadLegacy) {
    const legacyAdmin = rows(await executor.execute(sql\`SELECT legacy_em.id FROM enterprise_members legacy_em
      INNER JOIN enterprises legacy_e ON legacy_e.id = legacy_em.enterpriseId
      WHERE legacy_em.enterpriseId = \${access.enterpriseId} AND legacy_em.userId = \${access.actorUserId}
        AND legacy_em.status = 'active' AND legacy_em.role = 'super_admin'
        AND legacy_e.superAdminUserId = legacy_em.userId AND legacy_e.crmDataOwnerUserId = \${access.ownerUserId}
      LIMIT 1 FOR UPDATE\`));
    if (legacyAdmin.length !== 1) throw missing();
    const checkedLegacy = rows(await executor.execute(sql\`SELECT io.id FROM inbound_orders io WHERE io.id = \${id} AND \${inboundProcurementWhere(access)} LIMIT 1 FOR UPDATE\`));
    if (checkedLegacy.length !== 1) throw missing();
    return { buyerUserId: null };
  }
  if (owners.length !== 1) throw missing();`,
  1,
  "front.lockInboundProcurementOrder.legacySuperAdmin",
);

// 2b. Add "sold" to inboundListStatusSchema
nextFrontIdx = replaceExact(
  nextFrontIdx,
  `inboundListStatusSchema = z27.enum(["all", "in_transit", "received", "cancelled"]);`,
  `inboundListStatusSchema = z27.enum(["all", "in_transit", "received", "cancelled", "sold"]);`,
  1,
  "front.inboundListStatusSchema.addSold",
);

// 2c. Add linkedSalesOrderCount and status === "sold" handling to inbound.list
nextFrontIdx = replaceExact(
  nextFrontIdx,
  `    if (input?.slipNo) conditions.push(sql44\`io.slipNo LIKE \${\`%\${input.slipNo}%\`}\`);
    if (input?.status && input.status !== "all") conditions.push(sql44\`io.status = \${input.status}\`);
    const effectiveDate = input?.status === "in_transit" ? sql44\`io.inboundDate\` : sql44\`COALESCE(io.actualInboundDate, io.inboundDate)\`;
    if (input?.dateFrom) conditions.push(sql44\`\${effectiveDate} >= \${input.dateFrom}\`);
    if (input?.dateTo) conditions.push(sql44\`\${effectiveDate} <= \${input.dateTo}\`);
    const result = await db.execute(sql44\`
      SELECT io.*, ipo.buyerUserId, ipo.teamId, ipo.recordedByUserId,
             (SELECT COALESCE(SUM(pe.amount), 0)
                FROM inbound_payment_entries pe
               WHERE pe.inboundOrderId = io.id AND pe.ownerUserId = io.userId AND pe.voidedAt IS NULL) AS paidAmount,
             (SELECT COUNT(*)
                FROM inbound_payment_entries pe
               WHERE pe.inboundOrderId = io.id AND pe.ownerUserId = io.userId
                 AND pe.voidedAt IS NOT NULL AND pe.voidReason LIKE '\u7EBF\u4E0B\u9000\u6B3E\uFF1A%') AS refundedPaymentCount
      FROM inbound_orders io
      LEFT JOIN inbound_procurement_owners ipo ON ipo.inboundOrderId = io.id AND ipo.enterpriseId = \${access.enterpriseId} AND ipo.ownerUserId = io.userId
      WHERE \${sql44.join(conditions, sql44\` AND \`)}
      ORDER BY io.createdAt DESC
    \`);
    const rows15 = result[0].map(withInboundPaymentSummary);
    return input?.paymentCategory ? rows15.filter((row) => row.paymentCategory === input.paymentCategory) : rows15;`,
  `    if (input?.slipNo) conditions.push(sql44\`io.slipNo LIKE \${\`%\${input.slipNo}%\`}\`);
    if (input?.status === "sold") conditions.push(sql44\`io.status <> 'cancelled'\`);
    else if (input?.status && input.status !== "all") conditions.push(sql44\`io.status = \${input.status}\`);
    const effectiveDate = input?.status === "in_transit" ? sql44\`io.inboundDate\` : sql44\`COALESCE(io.actualInboundDate, io.inboundDate)\`;
    if (input?.dateFrom) conditions.push(sql44\`\${effectiveDate} >= \${input.dateFrom}\`);
    if (input?.dateTo) conditions.push(sql44\`\${effectiveDate} <= \${input.dateTo}\`);
    const result = await db.execute(sql44\`
      SELECT io.*, ipo.buyerUserId, ipo.teamId, ipo.recordedByUserId,
             (SELECT COALESCE(SUM(pe.amount), 0)
                FROM inbound_payment_entries pe
               WHERE pe.inboundOrderId = io.id AND pe.ownerUserId = io.userId AND pe.voidedAt IS NULL) AS paidAmount,
             (SELECT COUNT(*)
                FROM inbound_payment_entries pe
               WHERE pe.inboundOrderId = io.id AND pe.ownerUserId = io.userId
                 AND pe.voidedAt IS NOT NULL AND pe.voidReason LIKE '\u7EBF\u4E0B\u9000\u6B3E\uFF1A%') AS refundedPaymentCount,
             (SELECT COUNT(DISTINCT so.id)
                FROM crm_sales_orders so
               WHERE so.enterpriseId = \${access.enterpriseId}
                 AND so.status <> 'cancelled'
                 AND (
                   EXISTS (
                     SELECT 1 FROM crm_sales_order_items si
                      WHERE si.enterpriseId = so.enterpriseId AND si.orderId = so.id
                        AND (si.inboundOrderId = io.id OR (si.inboundSlipNo IS NOT NULL AND si.inboundSlipNo = io.slipNo))
                   )
                   OR EXISTS (
                     SELECT 1 FROM company_stock_reservations r
                      INNER JOIN company_stock_lots l ON l.id = r.lotId AND l.enterpriseId = r.enterpriseId
                      WHERE r.enterpriseId = so.enterpriseId AND r.orderId = so.id
                        AND l.inboundOrderId = io.id AND r.qty > r.releasedQty
                   )
                 )) AS linkedSalesOrderCount
      FROM inbound_orders io
      LEFT JOIN inbound_procurement_owners ipo ON ipo.inboundOrderId = io.id AND ipo.enterpriseId = \${access.enterpriseId} AND ipo.ownerUserId = io.userId
      WHERE \${sql44.join(conditions, sql44\` AND \`)}
      ORDER BY io.createdAt DESC
    \`);
    const allRows15 = result[0].map((r) => ({ ...withInboundPaymentSummary(r), linkedSalesOrderCount: Number(r.linkedSalesOrderCount ?? 0) }));
    const rows15 = input?.status === "sold" ? allRows15.filter((row) => row.linkedSalesOrderCount > 0) : allRows15;
    return input?.paymentCategory ? rows15.filter((row) => row.paymentCategory === input.paymentCategory) : rows15;`,
  1,
  "front.inbound.list.soldFilter",
);

const newFrontIdxHash = sha256(nextFrontIdx);
const newFrontIdxOutPath = path.join(OUT, "front-index.js");
fs.writeFileSync(newFrontIdxOutPath, nextFrontIdx, "utf8");
checkEsmSyntax(newFrontIdxOutPath);

// ---------------------------------------------------------------------------
// 3. Write manifest.json & atomic deploy_remote.sh
// ---------------------------------------------------------------------------
const manifest = {
  scope: "inbound-cleanup-void-sold-20261210",
  builtAtUtc: new Date().toISOString(),
  frontend: {
    oldBwpFilename,
    oldBwpHash: liveBwpHash,
    newBwpFilename,
    newBwpHash,
    oldHtmlHash: liveHtmlHash,
    newHtmlHash,
  },
  frontBackend: {
    oldIndexHash: liveFrontIdxHash,
    newIndexHash: newFrontIdxHash,
  },
};

fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
fs.writeFileSync(path.join(DEPLOY_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

const deployScript = `#!/usr/bin/env bash
set -euo pipefail

OPS_DIR="/opt/ops/inbound-cleanup-void-sold-20261210"
STAGE="$OPS_DIR/staging"
BACKUP="$OPS_DIR/backup"

ADMIN_HTML="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html"
ADMIN_ASSETS="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets"
FRONT_DIST="/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js"

NEW_BWP="${newBwpFilename}"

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
  [path.join(stage, "front-index.js"), m.frontBackend.newIndexHash],
];
for (const [fp, expected] of stagedChecks) {
  const actual = sha(fp);
  if (actual !== expected) throw new Error(\`STAGED HASH MISMATCH \${fp}: \${actual} !== \${expected}\`);
}
console.log("ALL_3_STAGED_HASHES_MATCH");

const liveHtmlActual = sha(adminHtml);
if (liveHtmlActual !== m.frontend.oldHtmlHash) {
  throw new Error(\`LIVE ADMIN HTML DRIFT: \${liveHtmlActual} !== \${m.frontend.oldHtmlHash}\`);
}
const liveFrontActual = sha(frontDist);
if (liveFrontActual !== m.frontBackend.oldIndexHash) {
  throw new Error(\`LIVE FRONT DIST DRIFT: \${liveFrontActual} !== \${m.frontBackend.oldIndexHash}\`);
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
OPS_DIR="/opt/ops/inbound-cleanup-void-sold-20261210"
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
cp -f "$STAGE/front-index.js" "\${FRONT_DIST}.new"
mv -f "\${FRONT_DIST}.new" "$FRONT_DIST"
cp -f "$STAGE/admin-index.html" "\${ADMIN_HTML}.new"
mv -f "\${ADMIN_HTML}.new" "$ADMIN_HTML"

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
sha256sum "$ADMIN_HTML" "$ADMIN_ASSETS/$NEW_BWP" "$FRONT_DIST"

echo "=== LIVE HTTP HEALTH CHECK ==="
curl -fsS -o /dev/null -w "ADMIN_HTML_HTTP=%{http_code}\\n" https://admin.51dianzi.com/
curl -fsS -o /dev/null -w "ADMIN_BWP_HTTP=%{http_code}\\n" "https://admin.51dianzi.com/assets/$NEW_BWP"
curl -fsS -o /dev/null -w "FRONT_HOME_HTTP=%{http_code}\\n" https://51dianzi.com/
curl -fsS https://admin.51dianzi.com/ | grep -c "$NEW_BWP"

echo "DEPLOY_SUCCESS_ALL_VERIFIED"
`;

fs.writeFileSync(path.join(OUT, "deploy_remote.sh"), deployScript, { encoding: "utf8", mode: 0o755 });
fs.writeFileSync(path.join(DEPLOY_DIR, "deploy_remote.sh"), deployScript, { encoding: "utf8", mode: 0o755 });

console.log("BUILD_OK");
console.log(JSON.stringify(manifest, null, 2));
