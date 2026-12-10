#!/usr/bin/env node
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import esbuild from "esbuild";

const REPO = "/home/ubuntu/51dianzi-platform--manager";
const FRONT_BASELINE = "/tmp/sales-stable-sort-baseline-20261210";
const BACK_BASELINE = "/tmp/sales-cancel-any-release-20261210";
const OUT = "/tmp/sales-stable-sort-release-20261210";
const DEPLOY_DIR = path.join(REPO, "deploy/sales-orders-stable-sort-20261210");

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

// ---------------------------------------------------------------------------
// 1. Compile updated BusinessSalesOrdersPage runtime from canonical sources
//    Inject CSS once into document.head before first paint to eliminate FOUC
// ---------------------------------------------------------------------------
const moneySrc = fs.readFileSync(
  path.join(
    REPO,
    "client/src/business/platform/client/src/lib/businessSalesOrderMoney.ts",
  ),
  "utf8",
);
const pageSrc = fs.readFileSync(
  path.join(
    REPO,
    "client/src/business/platform/client/src/pages/BusinessSalesOrdersPage.tsx",
  ),
  "utf8",
);
const cssSrc = fs.readFileSync(
  path.join(
    REPO,
    "client/src/business/platform/client/src/pages/BusinessSalesOrdersPage.css",
  ),
  "utf8",
);

const cleanMoney = moneySrc.replace(/^export /gm, "");
const pageMarker = "function __sv2_inboundHref(";
const pageBodyIdx = pageSrc.indexOf(pageMarker);
assert(
  pageBodyIdx > 0,
  "Cannot find __sv2_inboundHref in BusinessSalesOrdersPage.tsx",
);
let cleanPage = pageSrc.slice(pageBodyIdx);

cleanPage = cleanPage
  .replace(/export function BusinessSalesOrdersPage\b/, "function __sv2_Page")
  .replace(/export function __sv2_Editor\b/, "function __sv2_Editor")
  .replace(/\bReact\./g, "__sv2_React.")
  .replace(/\btrpc\./g, "__sv2_trpc.")
  .replace(/\buseAuth\(/g, "__sv2_useAuth(")
  .replace(/\buseCompanyStockScope\(/g, "__sv2_useScope(")
  .replace(/<SalesCustomerPicker\b/g, "<__sv2_Customer")
  .replace(/<CustomerCreateForm\b/g, "<__sv2_CustomerCreateForm")
  .replace(/<CompanyStockShipmentForm\b/g, "<__sv2_StockDelivery")
  .replace(/<Button\b/g, "<__sv2_ButtonComp")
  .replace(/<\/Button>/g, "</__sv2_ButtonComp>")
  .replace(/<Dialog\b/g, "<__sv2_Dialog")
  .replace(/<\/Dialog>/g, "</__sv2_Dialog>")
  .replace(/<DialogContent\b/g, "<__sv2_Content")
  .replace(/<\/DialogContent>/g, "</__sv2_Content>")
  .replace(/<DialogHeader\b/g, "<__sv2_Header")
  .replace(/<\/DialogHeader>/g, "</__sv2_Header>")
  .replace(/<DialogTitle\b/g, "<__sv2_Title")
  .replace(/<\/DialogTitle>/g, "</__sv2_Title>");

// Ensure CSS is attached to document.head synchronously on render without mounting/unmounting <style> in JSX
cleanPage = replaceExact(
  cleanPage,
  "function __sv2_Page({ ready, state, embedded }: any) {",
  "function __sv2_Page({ ready, state, embedded }: any) {\n  __sv2_ensureCss();",
  1,
  "ensureCss in Page",
);
cleanPage = replaceExact(
  cleanPage,
  "function __sv2_Editor({ session, enabled, embedded, onClose, onChanged }: any) {",
  "function __sv2_Editor({ session, enabled, embedded, onClose, onChanged }: any) {\n  __sv2_ensureCss();",
  1,
  "ensureCss in Editor",
);

const salesV2Tsx = `/* global p, a, c, J, sr, or, ir, cr, cn, nt, be, cs, ea, tn, Ww */
// Auto-generated from canonical businessSalesOrderMoney.ts + BusinessSalesOrdersPage.tsx + BusinessSalesOrdersPage.css
function __sv2_h(type: any, props: any, ...children: any[]) {
  const { key, ...rest } = props || {};
  return (children.length > 1 ? c : a)(
    type,
    {
      ...rest,
      ...(children.length
        ? { children: children.length === 1 ? children[0] : children }
        : {}),
    },
    key,
  );
}
const __sv2_Fragment = p.Fragment;
const __sv2_React = p,
  __sv2_trpc = nt,
  __sv2_useAuth = ea,
  __sv2_useScope = be,
  __sv2_ButtonComp = J,
  __sv2_Dialog = sr,
  __sv2_Content = or,
  __sv2_Header = ir,
  __sv2_Title = cr,
  __sv2_Customer = cn,
  __sv2_CustomerCreateForm = Ww,
  __sv2_StockDelivery = tn;

${cleanMoney}

${cleanPage}

const __sv2_css = ${JSON.stringify(cssSrc)};
function __sv2_ensureCss() {
  if (typeof document === "undefined") return;
  let el = document.getElementById("__sv2_sales_css");
  if (!el) {
    el = document.createElement("style");
    el.id = "__sv2_sales_css";
    el.textContent = __sv2_css;
    document.head.appendChild(el);
  } else if (el.textContent !== __sv2_css) {
    el.textContent = __sv2_css;
  }
}
__sv2_ensureCss();
`;

const compiled = esbuild.transformSync(salesV2Tsx, {
  loader: "tsx",
  jsx: "transform",
  jsxFactory: "__sv2_h",
  jsxFragment: "__sv2_Fragment",
  target: "es2022",
  legalComments: "none",
  minify: false,
});
const salesRuntimeCode =
  "/* global p,a,c,J,sr,or,ir,cr,cn,nt,be,cs,ea,tn,Ww */\n" + compiled.code;
const salesRuntimeHash = sha256(salesRuntimeCode);

execFileSync("node", ["--input-type=module", "--check"], {
  input: salesRuntimeCode,
  stdio: ["pipe", "pipe", "pipe"],
});

// ---------------------------------------------------------------------------
// 2. Patch live Admin BusinessWorkbenchPage bundle & admin-index.html
// ---------------------------------------------------------------------------
const oldBwpFilename =
  "BusinessWorkbenchPage-inbound-bulk-20261210-0b41c2680b5bfffc9b04e31a.js";
const expectedOldBwpHash =
  "0b41c2680b5bfffc9b04e31a43a135dd715a571f573d9a872363d9840732a8d8";
const expectedOldHtmlHash =
  "c49b6427609e6553bb51c4bb379223aed2cb7538e87e905a400909e0ef377148";

const liveBwpPath = path.join(FRONT_BASELINE, oldBwpFilename);
const liveBwp = fs.readFileSync(liveBwpPath, "utf8");
const liveBwpHash = sha256(liveBwp);
assert.equal(liveBwpHash, expectedOldBwpHash, "Frontend baseline BWP hash mismatch");

let nextBwp = liveBwp;
const sv2BlockRe =
  /\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g;
const sv2Matches = nextBwp.match(sv2BlockRe) || [];
assert.equal(
  sv2Matches.length,
  2,
  `Expected 2 __sv2_sales blocks, found ${sv2Matches.length}`,
);
const newSv2Block = `/* __sv2_sales_BEGIN ${salesRuntimeHash} */\n${salesRuntimeCode}\n/* __sv2_sales_END */`;
nextBwp = nextBwp.replace(sv2BlockRe, () => newSv2Block);

assert(nextBwp.includes("__i2_readUrlSlipNo"), "Inbound ?slipNo= jump missing!");
assert(nextBwp.includes("__sv2_ensureCss"), "__sv2_ensureCss missing!");
assert(nextBwp.includes("placeholderData"), "placeholderData missing!");

const newBwpHash = sha256(nextBwp);
const newBwpFilename = `BusinessWorkbenchPage-sales-stable-20261210-${newBwpHash.slice(0, 24)}.js`;
const newBwpOutPath = path.join(OUT, newBwpFilename);
fs.writeFileSync(newBwpOutPath, nextBwp, "utf8");
checkEsmSyntax(newBwpOutPath);

const liveHtmlPath = path.join(FRONT_BASELINE, "admin-index.html");
const liveHtml = fs.readFileSync(liveHtmlPath, "utf8");
const liveHtmlHash = sha256(liveHtml);
assert.equal(liveHtmlHash, expectedOldHtmlHash, "Frontend baseline HTML hash mismatch");

const oldAssetUrl = `/assets/${oldBwpFilename}`;
const newAssetUrl = `/assets/${newBwpFilename}`;
assert(liveHtml.includes(oldAssetUrl), "admin-index.html missing previous BWP URL");
const nextHtml = liveHtml.split(oldAssetUrl).join(newAssetUrl);
const newHtmlHash = sha256(nextHtml);
fs.writeFileSync(path.join(OUT, "admin-index.html"), nextHtml, "utf8");

// ---------------------------------------------------------------------------
// 3. Patch live Front CrmCompanyStock runtime & front-index.js
//    - Sort listSalesOrders by o.createdAt DESC, o.id DESC (earliest at bottom)
//    - Batch-enrich items + companyStockAllocations + profitBreakdown in listSalesOrders
// ---------------------------------------------------------------------------
const oldCrmFile = "CrmCompanyStock.20261210d.7743e5e36e6c028d.runtime.mjs";
const expectedOldCrmHash =
  "7743e5e36e6c028d6f5e55d1decab794ecdd07cc5eedba39eca6c222e9a21ce6";
const expectedOldFrontIdxHash =
  "25950772c3ea580de9996ed15ea7599ea29e41142cc668e1227816f450ad3a6a";

const liveCrmPath = path.join(BACK_BASELINE, `front-${oldCrmFile}`);
const liveCrm = fs.readFileSync(liveCrmPath, "utf8");
const liveCrmHash = sha256(liveCrm);
assert.equal(liveCrmHash, expectedOldCrmHash, "Backend baseline CrmCompanyStock hash mismatch");

let nextCrm = liveCrm;

nextCrm = replaceExact(
  nextCrm,
  `      FROM crm_sales_orders o LEFT JOIN users creator ON creator.id = o.createdByUserId
      INNER JOIN crm_customers c ON c.enterpriseId = o.enterpriseId AND c.id = o.customerId
     WHERE \${where}
     ORDER BY o.updatedAt DESC, o.id DESC
     LIMIT \${input.pageSize} OFFSET \${(input.page - 1) * input.pageSize}
  \`));
  return {
    items: rows3.map((row) => ({ ...mapSummary(row), itemCount: Number(row.itemCount ?? 0) })),
    total: Number(count?.total ?? 0),
    page: input.page,
    pageSize: input.pageSize
  };`,
  `      FROM crm_sales_orders o LEFT JOIN users creator ON creator.id = o.createdByUserId
      INNER JOIN crm_customers c ON c.enterpriseId = o.enterpriseId AND c.id = o.customerId
     WHERE \${where}
     ORDER BY o.createdAt DESC, o.id DESC
     LIMIT \${input.pageSize} OFFSET \${(input.page - 1) * input.pageSize}
  \`));
  const orderIds = rows3.map((row) => Number(row.id));
  const itemsByOrder = new Map();
  if (orderIds.length > 0) {
    const allItems = resultRows(await db.execute(sql\`
      SELECT id, orderId, sourceDemandItemId, inboundOrderId, inboundSlipNo, partNumber, brand, pkg, dc, qtyUnit, demandQty, orderedQty, unitPrice, lineAmount, deliveryRequirement, note
        FROM crm_sales_order_items
       WHERE enterpriseId = \${scope.enterpriseId} AND orderId IN (\${sql.join(orderIds.map((idv) => sql\`\${idv}\`), sql\`, \`)})
       ORDER BY orderId ASC, sortOrder ASC, id ASC
    \`));
    for (const item of allItems) {
      const oid = Number(item.orderId);
      const bucket = itemsByOrder.get(oid);
      if (bucket) bucket.push(item);
      else itemsByOrder.set(oid, [item]);
    }
  }
  const enrichedItems = await Promise.all(rows3.map(async (row) => {
    const rowItems = itemsByOrder.get(Number(row.id)) ?? [];
    let finance = null;
    try {
      const safeTaxMode = row.salesTaxMode === "tax_included" || row.salesTaxMode === "tax_excluded" ? row.salesTaxMode : null;
      const fallbackFinance = calculateCrmCompanyProfit({
        salesAmount: money(row.totalAmount),
        salesTaxMode: safeTaxMode,
        expenseAmount: money(row.salesExpenses),
        paidAmount: money(row.paidAmount),
        monthlyAmount: money(row.monthlyAmount),
        costsComplete: false,
        costs: [],
        cancelled: row.status === "cancelled"
      });
      finance = row.sourceType === "company_stock" || Boolean(row.companyStockAllocated) || row.salesExpenses !== void 0
        ? await crmCompanyStockSalesOrderService.readFinancials(db, scope, row, rowItems, money(row.paidAmount), money(row.monthlyAmount))
        : { ...fallbackFinance, companyStockAllocations: [], salesExpenseHistory: [] };
    } catch {
      finance = { profitBreakdown: null, commissionPreview: null, companyStockAllocations: [] };
    }
    const allocs = finance.companyStockAllocations || [];
    const mappedItems = rowItems.map((item) => {
      const __fb = allocs.find((a) => Number(a.orderItemId) === Number(item.id) && a.inboundSlipNo);
      const __ioId = item.inboundOrderId ?? __fb?.inboundOrderId ?? null;
      const __slip = item.inboundSlipNo ?? __fb?.inboundSlipNo ?? null;
      return {
        id: Number(item.id),
        inboundOrderId: __ioId == null ? null : Number(__ioId),
        inboundSlipNo: __slip || null,
        partNumber: item.partNumber,
        brand: item.brand,
        pkg: item.pkg,
        dc: item.dc,
        qtyUnit: item.qtyUnit,
        orderedQty: Number(item.orderedQty),
        unitPrice: money(item.unitPrice),
        lineAmount: money(item.lineAmount)
      };
    });
    return {
      ...mapSummary(row),
      itemCount: Number(row.itemCount ?? mappedItems.length),
      items: mappedItems,
      companyStockAllocations: allocs,
      profitBreakdown: finance.profitBreakdown ?? null,
      commissionPreview: finance.commissionPreview ?? null
    };
  }));
  return {
    items: enrichedItems,
    total: Number(count?.total ?? 0),
    page: input.page,
    pageSize: input.pageSize
  };`,
  1,
  "crm.listSalesOrders.createdAtDescAndBatchEnrich",
);

const newCrmHash = sha256(nextCrm);
const newCrmFile = `CrmCompanyStock.20261210e.${newCrmHash.slice(0, 16)}.runtime.mjs`;
const newCrmOutPath = path.join(OUT, `front-${newCrmFile}`);
fs.writeFileSync(newCrmOutPath, nextCrm, "utf8");
checkEsmSyntax(newCrmOutPath);

// Patch front-index.js to import new CrmCompanyStock runtime
const liveFrontIdxPath = path.join(BACK_BASELINE, "front-index.js");
const liveFrontIdxBuf = fs.readFileSync(liveFrontIdxPath);
const liveFrontIdxHash = sha256(liveFrontIdxBuf);
assert.equal(liveFrontIdxHash, expectedOldFrontIdxHash, "Backend baseline front-index.js hash mismatch");

const liveFrontIdx = liveFrontIdxBuf.toString("utf8");
const nextFrontIdx = replaceExact(
  liveFrontIdx,
  `../runtime/${oldCrmFile}`,
  `../runtime/${newCrmFile}`,
  1,
  "front-index.js CrmCompanyStock import",
);
const newFrontIdxHash = sha256(nextFrontIdx);
const newFrontIdxOutPath = path.join(OUT, "front-index.js");
fs.writeFileSync(newFrontIdxOutPath, nextFrontIdx, "utf8");
checkEsmSyntax(newFrontIdxOutPath);

// ---------------------------------------------------------------------------
// 4. Write manifest.json and atomic ECS deploy_remote.sh
// ---------------------------------------------------------------------------
const manifest = {
  scope: "sales-orders-stable-sort-20261210",
  builtAtUtc: new Date().toISOString(),
  frontend: {
    salesRuntimeHash,
    oldBwpFilename,
    oldBwpHash: liveBwpHash,
    newBwpFilename,
    newBwpHash,
    oldHtmlHash: liveHtmlHash,
    newHtmlHash,
  },
  frontBackend: {
    oldCrmFile,
    oldCrmHash: liveCrmHash,
    newCrmFile,
    newCrmHash,
    oldIndexHash: liveFrontIdxHash,
    newIndexHash: newFrontIdxHash,
  },
};

fs.writeFileSync(
  path.join(OUT, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
  "utf8",
);
fs.writeFileSync(
  path.join(DEPLOY_DIR, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
  "utf8",
);

const deployScript = `#!/usr/bin/env bash
set -euo pipefail

OPS_DIR="/opt/ops/sales-orders-stable-sort-20261210"
STAGE="$OPS_DIR/staging"
BACKUP="$OPS_DIR/backup"

ADMIN_HTML="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html"
ADMIN_ASSETS="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets"
FRONT_DIST="/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js"
FRONT_RUNTIME="/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/runtime"

NEW_BWP="${newBwpFilename}"
NEW_CRM="${newCrmFile}"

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
  if (actual !== expected) throw new Error(\`STAGED HASH MISMATCH \${fp}: \${actual} !== \${expected}\`);
}
console.log("ALL_4_STAGED_HASHES_MATCH");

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
OPS_DIR="/opt/ops/sales-orders-stable-sort-20261210"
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

cp -f "$STAGE/front-index.js" "\${FRONT_DIST}.new"
mv -f "\${FRONT_DIST}.new" "$FRONT_DIST"

cp -f "$STAGE/admin-index.html" "\${ADMIN_HTML}.new"
mv -f "\${ADMIN_HTML}.new" "$ADMIN_HTML"

echo "=== 4. RELOAD FRONT BACKEND (pm2 reload dianzi51) ==="
pm2 reload dianzi51
sleep 2

echo "=== 5. POST-DEPLOY VERIFICATION ==="
node -e '
const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const checks = [
  [process.argv[2], m.frontend.newHtmlHash, "LIVE_ADMIN_HTML"],
  [path.join(process.argv[3], m.frontend.newBwpFilename), m.frontend.newBwpHash, "LIVE_ADMIN_BWP"],
  [process.argv[4], m.frontBackend.newIndexHash, "LIVE_FRONT_INDEX"],
  [path.join(process.argv[5], m.frontBackend.newCrmFile), m.frontBackend.newCrmHash, "LIVE_FRONT_CRM"],
];
for (const [fp, expected, label] of checks) {
  const actual = sha(fp);
  if (actual !== expected) throw new Error(\`POST-DEPLOY MISMATCH \${label}: \${actual} !== \${expected}\`);
  console.log(\`\${label}_OK=\${actual}\`);
}
' "$STAGE/manifest.json" "$ADMIN_HTML" "$ADMIN_ASSETS" "$FRONT_DIST" "$FRONT_RUNTIME"

pm2 status dianzi51 dianzi51-admin
echo "DEPLOY_SUCCESS"
`;

fs.writeFileSync(path.join(OUT, "deploy_remote.sh"), deployScript, { mode: 0o755 });
fs.writeFileSync(path.join(DEPLOY_DIR, "deploy_remote.sh"), deployScript, { mode: 0o755 });

console.log(JSON.stringify(manifest, null, 2));
