#!/usr/bin/env node
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import esbuild from "esbuild";

const REPO = "/home/ubuntu/51dianzi-platform--manager";
const BASELINE_DIR = "/tmp/sales-layout-baseline-20261210";
const OUT = "/tmp/sales-layout-inbound-parity-20261210";
const DEPLOY_DIR = path.join(
  REPO,
  "deploy/sales-orders-layout-inbound-parity-20261210",
);

const OLD_BWP_FILENAME =
  "BusinessWorkbenchPage-inbound-fix-20261210-e6c594335e78b9f3392aab11.js";
const EXPECTED_OLD_BWP_HASH =
  "e6c594335e78b9f3392aab11dd73a897b362ed1cba52d4d7757fa0247b563292";
const EXPECTED_OLD_HTML_HASH =
  "18042d1d9fb24208a75a51d09f6fc3137d8dcaec016e31d7a28f03c8c1e7339c";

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

cleanPage = replaceExact(
  cleanPage,
  '<div className="__sv2_scope" ref={root}>',
  '<div className="__sv2_scope" ref={root}>\n      <style>{__sv2_css}</style>',
  1,
  "inject __sv2_css in Page",
);
cleanPage = replaceExact(
  cleanPage,
  'aria-describedby="__sv2_desc"\n      >',
  'aria-describedby="__sv2_desc"\n      >\n        <style>{__sv2_css}</style>',
  1,
  "inject __sv2_css in Editor",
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
// 2. Patch live BusinessWorkbenchPage bundle (preserving inbound-cleanup-void-sold)
// ---------------------------------------------------------------------------
const liveBwpPath = path.join(BASELINE_DIR, OLD_BWP_FILENAME);
const liveBwp = fs.readFileSync(liveBwpPath, "utf8");
const liveBwpHash = sha256(liveBwp);
assert.equal(liveBwpHash, EXPECTED_OLD_BWP_HASH, "Baseline BWP hash mismatch");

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

// Verify critical features are preserved and new layout classes exist
assert(
  nextBwp.includes("__i2_readUrlSlipNo"),
  "Inbound ?slipNo= jump missing from BWP!",
);
assert(
  nextBwp.includes("__d51_procurement_inbound_get"),
  "Procurement inbound helper missing from BWP!",
);
assert(
  nextBwp.includes("__sv2_slip_modal"),
  "Wide inbound slip picker modal missing from BWP!",
);
assert(
  nextBwp.includes("__sv2_status_row"),
  "No-wrap status row missing from sales runtime!",
);
assert(
  nextBwp.includes("__sv2_amount_val"),
  "Aligned amount class missing from sales runtime!",
);
assert(
  !salesRuntimeCode.includes("人民币（含税）"),
  "Old verbose 人民币（含税） still found in sales runtime!",
);

const newBwpHash = sha256(nextBwp);
const newBwpFilename = `BusinessWorkbenchPage-sales-layout-20261210-${newBwpHash.slice(0, 24)}.js`;
const newBwpOutPath = path.join(OUT, newBwpFilename);
fs.writeFileSync(newBwpOutPath, nextBwp, "utf8");
checkEsmSyntax(newBwpOutPath);

// ---------------------------------------------------------------------------
// 3. Patch admin-index.html
// ---------------------------------------------------------------------------
const liveHtmlPath = path.join(BASELINE_DIR, "admin-index.html");
const liveHtml = fs.readFileSync(liveHtmlPath, "utf8");
const liveHtmlHash = sha256(liveHtml);
assert.equal(liveHtmlHash, EXPECTED_OLD_HTML_HASH, "Baseline HTML hash mismatch");

const oldAssetUrl = `/assets/${OLD_BWP_FILENAME}`;
const newAssetUrl = `/assets/${newBwpFilename}`;
assert(
  liveHtml.includes(oldAssetUrl),
  "live admin-index.html missing previous BWP asset URL",
);
const nextHtml = liveHtml.split(oldAssetUrl).join(newAssetUrl);
const newHtmlHash = sha256(nextHtml);
fs.writeFileSync(path.join(OUT, "admin-index.html"), nextHtml, "utf8");

// ---------------------------------------------------------------------------
// 4. Write manifest.json & deploy_remote.sh
// ---------------------------------------------------------------------------
const manifest = {
  scope: "sales-orders-layout-inbound-parity-20261210",
  builtAtUtc: new Date().toISOString(),
  frontend: {
    salesRuntimeHash,
    oldBwpFilename: OLD_BWP_FILENAME,
    oldBwpHash: liveBwpHash,
    newBwpFilename,
    newBwpHash,
    oldHtmlHash: liveHtmlHash,
    newHtmlHash,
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

const deployRemoteSh = `#!/usr/bin/env bash
set -euo pipefail

OPS_DIR="/opt/ops/sales-orders-layout-inbound-parity-20261210"
STAGE="$OPS_DIR/staging"
BACKUP="$OPS_DIR/backup"

ADMIN_HTML="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html"
ADMIN_ASSETS="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets"
NEW_BWP="${newBwpFilename}"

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
  if (actual !== expected) throw new Error(\`STAGED HASH MISMATCH \${fp}: \${actual} !== \${expected}\`);
}
console.log("ALL_STAGED_HASHES_MATCH");

const liveHtmlActual = sha(adminHtml);
if (liveHtmlActual !== m.frontend.oldHtmlHash) {
  throw new Error(\`LIVE ADMIN HTML DRIFT: \${liveHtmlActual} !== \${m.frontend.oldHtmlHash}\`);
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
cp -f "$STAGE/admin-index.html" "\${ADMIN_HTML}.new"
mv -f "\${ADMIN_HTML}.new" "$ADMIN_HTML"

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
curl -fsS -o /dev/null -w "ADMIN_HTML_HTTP=%{http_code}\\n" https://admin.51dianzi.com/
curl -fsS -o /dev/null -w "ADMIN_BWP_HTTP=%{http_code}\\n" "https://admin.51dianzi.com/assets/$NEW_BWP"
ADMIN_BODY=$(curl -fsS https://admin.51dianzi.com/)
echo "$ADMIN_BODY" | grep -o "$NEW_BWP" | head -n 1

echo "DEPLOY_SUCCESS_ALL_VERIFIED"
`;

fs.writeFileSync(path.join(OUT, "deploy_remote.sh"), deployRemoteSh, {
  mode: 0o755,
});
fs.writeFileSync(path.join(DEPLOY_DIR, "deploy_remote.sh"), deployRemoteSh, {
  mode: 0o755,
});

console.log(JSON.stringify(manifest, null, 2));
console.log("BUILD_RELEASE_OK");
