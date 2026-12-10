#!/usr/bin/env node
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import esbuild from "esbuild";

const REPO = "/home/ubuntu/51dianzi-platform--manager";
const FRONT_BASELINE = "/tmp/sales-compact-jump-release-20261210";
const BACK_BASELINE = "/tmp/sales-inbound-link-release-20261210";
const OUT = "/tmp/sales-slip-swap-release-20261210";
const DEPLOY_DIR = path.join(REPO, "deploy/sales-orders-slip-swap-20261210");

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
// 2. Patch live Release 3 BusinessWorkbenchPage bundle (preserving ?slipNo= jump)
// ---------------------------------------------------------------------------
const frontManifest = JSON.parse(
  fs.readFileSync(path.join(FRONT_BASELINE, "manifest.json"), "utf8"),
);
const oldBwpFilename = frontManifest.frontend.newBwpFilename;
const liveBwpPath = path.join(FRONT_BASELINE, oldBwpFilename);
const liveBwp = fs.readFileSync(liveBwpPath, "utf8");
const liveBwpHash = sha256(liveBwp);
assert.equal(liveBwpHash, frontManifest.frontend.newBwpHash, "Frontend baseline BWP hash mismatch");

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

// Verify critical features are present and unwanted labels are absent
assert(nextBwp.includes("__i2_readUrlSlipNo"), "Inbound ?slipNo= jump missing from BWP!");
assert(nextBwp.includes("__d51_procurement_inbound_get"), "Procurement inbound helper missing from BWP!");
assert(nextBwp.includes("__sv2_slip_modal"), "Wide inbound slip picker modal missing from BWP!");
assert(nextBwp.includes("__sv2_customer_ellipsis"), "Single-line customer ellipsis missing from BWP!");
assert(!salesRuntimeCode.includes("打包"), "Unwanted 打包 tag found in sales runtime!");
assert(!salesRuntimeCode.includes("混合"), "Unwanted 混合 tag found in sales runtime!");

const newBwpHash = sha256(nextBwp);
const newBwpFilename = `BusinessWorkbenchPage-sales-swap-20261210-${newBwpHash.slice(0, 24)}.js`;
const newBwpOutPath = path.join(OUT, newBwpFilename);
fs.writeFileSync(newBwpOutPath, nextBwp, "utf8");
checkEsmSyntax(newBwpOutPath);

const liveHtmlPath = path.join(FRONT_BASELINE, "admin-index.html");
const liveHtml = fs.readFileSync(liveHtmlPath, "utf8");
const liveHtmlHash = sha256(liveHtml);
assert.equal(liveHtmlHash, frontManifest.frontend.newHtmlHash, "Frontend baseline HTML hash mismatch");

const oldAssetUrl = `/assets/${oldBwpFilename}`;
const newAssetUrl = `/assets/${newBwpFilename}`;
assert(
  liveHtml.includes(oldAssetUrl),
  "live admin-index.html missing previous BWP asset URL",
);
const nextHtml = liveHtml.split(oldAssetUrl).join(newAssetUrl);
const newHtmlHash = sha256(nextHtml);
fs.writeFileSync(path.join(OUT, "admin-index.html"), nextHtml, "utf8");

// ---------------------------------------------------------------------------
// 3. Patch live Release 2 front CrmCompanyStock runtime & front-index.js
// ---------------------------------------------------------------------------
const backManifest = JSON.parse(
  fs.readFileSync(path.join(BACK_BASELINE, "manifest.json"), "utf8"),
);
const oldCrmFile = backManifest.frontBackend.crmStockFile;
const liveCrmPath = path.join(BACK_BASELINE, `front-${oldCrmFile}`);
const liveCrm = fs.readFileSync(liveCrmPath, "utf8");
const liveCrmHash = sha256(liveCrm);
assert.equal(liveCrmHash, backManifest.frontBackend.newCrmStockHash, "Backend baseline CrmCompanyStock hash mismatch");

let nextCrm = liveCrm;

// 3a. Enrich inboundMatches with inboundDate, unitCostTaxIncluded, unitCostTaxExcluded, verified, LIMIT 50
nextCrm = replaceExact(
  nextCrm,
  `    const inboundMatches = rows(await database.execute(sql\`
      SELECT io.id AS inboundOrderId, io.slipNo, io.partNumber, COALESCE(io.brand, '') AS brand,
             COALESCE(io.packageType, '') AS pkg, COALESCE(io.prodYear, '') AS dc,
             l.id AS lotId, COALESCE(l.remainingQty - l.reservedQty, 0) AS availableQty
        FROM inbound_orders io
        LEFT JOIN company_stock_lots l ON l.inboundOrderId = io.id AND l.enterpriseId = \${scoped.enterpriseId} AND l.ownerUserId = \${scoped.ownerUserId} AND l.reversedAt IS NULL
       WHERE \${sql.join(__inbConds, sql\` AND \`)}
       ORDER BY \${__kw ? sql\`(io.slipNo LIKE \${\`\${__lit}%\`} ESCAPE '=' OR io.partNumber LIKE \${\`\${__lit}%\`} ESCAPE '=') DESC,\` : sql\`\`} io.id DESC
       LIMIT 30
    \`)).map((r) => ({
      inboundOrderId: Number(r.inboundOrderId),
      slipNo: String(r.slipNo ?? ""),
      partNumber: String(r.partNumber ?? ""),
      brand: String(r.brand ?? ""),
      pkg: String(r.pkg ?? ""),
      dc: String(r.dc ?? ""),
      lotId: r.lotId == null ? null : Number(r.lotId),
      availableQty: Math.max(0, Number(r.availableQty ?? 0))
    }));`,
  `    const inboundMatches = rows(await database.execute(sql\`
      SELECT io.id AS inboundOrderId, io.slipNo, io.partNumber, COALESCE(io.brand, '') AS brand,
             COALESCE(io.packageType, '') AS pkg, COALESCE(io.prodYear, '') AS dc,
             io.inboundDate, l.id AS lotId, COALESCE(l.remainingQty - l.reservedQty, 0) AS availableQty,
             COALESCE(l.unitCostTaxIncluded, io.unitCost) AS unitCostTaxIncluded,
             l.unitCostTaxExcluded AS unitCostTaxExcluded,
             l.verified, l.frozen
        FROM inbound_orders io
        LEFT JOIN company_stock_lots l ON l.inboundOrderId = io.id AND l.enterpriseId = \${scoped.enterpriseId} AND l.ownerUserId = \${scoped.ownerUserId} AND l.reversedAt IS NULL
       WHERE \${sql.join(__inbConds, sql\` AND \`)}
       ORDER BY \${__kw ? sql\`(io.slipNo LIKE \${\`\${__lit}%\`} ESCAPE '=' OR io.partNumber LIKE \${\`\${__lit}%\`} ESCAPE '=') DESC,\` : sql\`\`} io.id DESC
       LIMIT 50
    \`)).map((r) => {
      const d = r.inboundDate;
      const inboundDate = d instanceof Date
        ? \`\${d.getFullYear()}-\${String(d.getMonth() + 1).padStart(2, "0")}-\${String(d.getDate()).padStart(2, "0")}\`
        : String(d ?? "").slice(0, 10);
      return {
        inboundOrderId: Number(r.inboundOrderId),
        slipNo: String(r.slipNo ?? ""),
        partNumber: String(r.partNumber ?? ""),
        brand: String(r.brand ?? ""),
        pkg: String(r.pkg ?? ""),
        dc: String(r.dc ?? ""),
        inboundDate,
        lotId: r.lotId == null ? null : Number(r.lotId),
        availableQty: Math.max(0, Number(r.availableQty ?? 0)),
        unitCostTaxIncluded: r.unitCostTaxIncluded == null ? null : String(r.unitCostTaxIncluded),
        unitCostTaxExcluded: r.unitCostTaxExcluded == null ? null : String(r.unitCostTaxExcluded),
        verified: Boolean(r.lotId != null && r.verified && !r.frozen)
      };
    });`,
  1,
  "crm.inboundMatches.enrich",
);

// 3b. Pre-lock company stock scope before lockOrder when inbound slip edits are requested on unlinked order
nextCrm = replaceExact(
  nextCrm,
  `      const prelocked = await prelockOrderStockScope(tx, scope, input.id);
      const { access, customer, order } = await deps.lockOrder(tx, scope, input.id, void 0, { allowCompleted: true });`,
  `      let prelocked = await prelockOrderStockScope(tx, scope, input.id);
      const __wantsInboundEdits = input.lines.some((l) => l.inboundSlipNo !== void 0 || l.inboundOrderId !== void 0);
      if (!prelocked && __wantsInboundEdits) {
        try {
          const __scopedPre = await stockScope(tx, scope);
          await deps.stock.lockCompanyStockScopeInTx(tx, __scopedPre);
          prelocked = __scopedPre;
        } catch {}
      }
      const { access, customer, order } = await deps.lockOrder(tx, scope, input.id, void 0, { allowCompleted: true });`,
  1,
  "crm.revise.prelockForInboundSwap",
);

// 3c. Carry prevInboundOrderId, prevInboundSlipNo, stockSwapped on lineUpdates
nextCrm = replaceExact(
  nextCrm,
  `        lineUpdates.push({ item, qty: line.orderedQty, delta: line.orderedQty - oldQty, unitPrice: nextUnit, lineAmount: scaledToDecimal(lineScaled), inboundChanged: __inbChanged, inboundOrderId: __nextIoId, inboundSlipNo: __nextSlip });`,
  `        lineUpdates.push({ item, qty: line.orderedQty, delta: line.orderedQty - oldQty, unitPrice: nextUnit, lineAmount: scaledToDecimal(lineScaled), inboundChanged: __inbChanged, prevInboundOrderId: __prevIoId, prevInboundSlipNo: __prevSlip, inboundOrderId: __nextIoId, inboundSlipNo: __nextSlip, stockSwapped: false });`,
  1,
  "crm.revise.lineUpdatesMeta",
);

// 3d. Atomic inbound slip stock swap (restore old lot + deduct new lot + sync reservations/consumptions/stock_ledger)
nextCrm = replaceExact(
  nextCrm,
  `      // stock reservations follow quantity changes
      if (lineUpdates.some((row) => row.delta !== 0) && usesStock) {
        const scoped = await stockScope(tx, scope);
        const allocations = rows(await tx.execute(sql\`SELECT id, orderItemId, lotId, qty, consumedQty, releasedQty, version FROM company_stock_reservations
          WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${input.id} ORDER BY lotId, orderItemId FOR UPDATE\`));
        for (const row of lineUpdates) {
          if (!row.delta) continue;`,
  `      // inbound slip swap: atomically restore old lot stock & deduct new lot stock
      let __allocatedFlagSql = sql\`\`;
      let __setAllocatedOne = false;
      if (lineUpdates.some((row) => row.inboundChanged) && __ownerForInb != null) {
        const scoped = await stockScope(tx, scope);
        for (const row of lineUpdates) {
          if (!row.inboundChanged) continue;
          const oldRes = rows(await tx.execute(sql\`SELECT id, lotId, qty, consumedQty, releasedQty, version FROM company_stock_reservations
            WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${input.id} AND orderItemId = \${row.item.id}
            ORDER BY lotId FOR UPDATE\`));
          const oldCons = rows(await tx.execute(sql\`SELECT id, shipmentId, outboundOrderId, lotId, qty FROM company_stock_consumptions
            WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${input.id} AND orderItemId = \${row.item.id}
            ORDER BY id FOR UPDATE\`));
          const targetLotPreview = row.inboundOrderId != null
            ? rows(await tx.execute(sql\`SELECT id, partNumber FROM company_stock_lots
                WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND inboundOrderId = \${row.inboundOrderId} AND reversedAt IS NULL LIMIT 1\`))[0]
            : null;
          if (targetLotPreview && oldRes.length === 1 && Number(oldRes[0].lotId) === Number(targetLotPreview.id)) {
            continue;
          }
          if (!oldRes.length && !targetLotPreview) {
            continue;
          }
          const lotIdsToLock = Array.from(new Set([
            ...oldRes.map((r) => Number(r.lotId)),
            ...(targetLotPreview ? [Number(targetLotPreview.id)] : [])
          ])).sort((a, b) => a - b);
          const previewParts = lotIdsToLock.length
            ? rows(await tx.execute(sql\`SELECT DISTINCT partNumber FROM company_stock_lots
                WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId}
                  AND id IN (\${sql.join(lotIdsToLock.map((idv) => sql\`\${idv}\`), sql\`, \`)})\`))
            : [];
          const sortedParts = Array.from(new Set(previewParts.map((p) => p.partNumber))).sort((a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8")));
          for (const part of sortedParts) {
            await tx.execute(sql\`SELECT partNumber FROM stock_ledger WHERE userId = \${scoped.ownerUserId} AND BINARY partNumber = BINARY \${part} LIMIT 1 FOR UPDATE\`);
          }
          const lockedLots = lotIdsToLock.length
            ? rows(await tx.execute(sql\`SELECT * FROM company_stock_lots
                WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId}
                  AND id IN (\${sql.join(lotIdsToLock.map((idv) => sql\`\${idv}\`), sql\`, \`)}) ORDER BY id FOR UPDATE\`))
            : [];
          const lotById = new Map(lockedLots.map((l) => [Number(l.id), l]));
          const ledgerDeltaByPart = new Map();
          let restoredTotal = 0;
          let oldConsumedTotal = 0;
          const restoredByLot = new Map();
          for (const r of oldRes) {
            const actRes = Math.max(0, Number(r.qty) - Number(r.consumedQty) - Number(r.releasedQty));
            const cons = Number(r.consumedQty);
            oldConsumedTotal += cons;
            restoredTotal += actRes + cons;
            const prev = restoredByLot.get(Number(r.lotId)) ?? { cons: 0, actRes: 0 };
            restoredByLot.set(Number(r.lotId), { cons: prev.cons + cons, actRes: prev.actRes + actRes });
          }
          let needConsumed = 0;
          let needReserved = 0;
          let targetLot = null;
          if (targetLotPreview) {
            targetLot = lotById.get(Number(targetLotPreview.id));
            if (!targetLot || !targetLot.verified || targetLot.frozen || targetLot.reversedAt) {
              throw new TRPCError({ code: "CONFLICT", message: \`\u5165\u5E93\u5355 \${row.inboundSlipNo ?? ""} \u5BF9\u5E94\u6279\u6B21\u5C1A\u672A\u6838\u5BF9\u6216\u5DF2\u51BB\u7ED3\uFF0C\u4E0D\u53EF\u6263\u51CF\u5E93\u5B58\` });
            }
            if (oldRes.length > 0) {
              needConsumed = Math.min(row.qty, oldConsumedTotal);
              needReserved = Math.max(0, row.qty - needConsumed);
            } else {
              const shipped = Math.min(row.qty, Math.max(0, Number(row.item.shippedQty ?? 0)));
              needConsumed = shipped;
              needReserved = Math.max(0, row.qty - shipped);
            }
            const sameLotRestore = restoredByLot.get(Number(targetLot.id));
            const effectiveAvail = (Number(targetLot.remainingQty) - Number(targetLot.reservedQty)) + (sameLotRestore ? sameLotRestore.cons + sameLotRestore.actRes : 0);
            if (effectiveAvail < needConsumed + needReserved) {
              throw new TRPCError({ code: "CONFLICT", message: \`\u5165\u5E93\u5355 \${row.inboundSlipNo ?? ""} \u53EF\u7528\u5E93\u5B58\u4E0D\u8DB3\uFF08\u5F53\u524D\u4F59 \${effectiveAvail}\uFF0C\u9700\u6263\u51CF \${needConsumed + needReserved}\uFF09\` });
            }
          }
          for (const [lotId, rel] of Array.from(restoredByLot.entries())) {
            if (rel.cons === 0 && rel.actRes === 0) continue;
            const oldLot = lotById.get(lotId);
            if (!oldLot) throw new TRPCError({ code: "CONFLICT", message: "\u539F\u5173\u8054\u6279\u6B21\u4E0D\u5B58\u5728\uFF0C\u8BF7\u5237\u65B0\u91CD\u8BD5" });
            const upOld = header(await tx.execute(sql\`UPDATE company_stock_lots
              SET remainingQty = remainingQty + \${rel.cons}, reservedQty = reservedQty - \${rel.actRes}, version = version + 1
              WHERE id = \${lotId} AND enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId}
                AND reservedQty >= \${rel.actRes} AND remainingQty + \${rel.cons} <= receivedQty\`));
            if (Number(upOld.affectedRows) !== 1) throw new TRPCError({ code: "CONFLICT", message: "\u539F\u5165\u5E93\u6279\u6B21\u5E93\u5B58\u56DE\u8865\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u91CD\u8BD5" });
            if (rel.cons > 0) {
              ledgerDeltaByPart.set(oldLot.partNumber, (ledgerDeltaByPart.get(oldLot.partNumber) ?? 0) + rel.cons);
            }
          }
          if (oldRes.length > 0) {
            await tx.execute(sql\`DELETE FROM company_stock_reservations
              WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${input.id} AND orderItemId = \${row.item.id}\`);
          }
          let deductedTotal = 0;
          if (targetLot) {
            deductedTotal = needConsumed + needReserved;
            const upNew = header(await tx.execute(sql\`UPDATE company_stock_lots
              SET remainingQty = remainingQty - \${needConsumed}, reservedQty = reservedQty + \${needReserved}, version = version + 1
              WHERE id = \${targetLot.id} AND enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId}
                AND verified = TRUE AND frozen = FALSE AND reversedAt IS NULL AND remainingQty - reservedQty >= \${deductedTotal}\`));
            if (Number(upNew.affectedRows) !== 1) {
              throw new TRPCError({ code: "CONFLICT", message: \`\u5165\u5E93\u5355 \${row.inboundSlipNo ?? ""} \u5E93\u5B58\u521A\u521A\u53D1\u751F\u53D8\u5316\u6216\u53EF\u7528\u4E0D\u8DB3\uFF0C\u8BF7\u5237\u65B0\u91CD\u8BD5\` });
            }
            await tx.execute(sql\`INSERT INTO company_stock_reservations
              (enterpriseId, ownerUserId, orderId, orderItemId, lotId, qty, consumedQty, releasedQty, version, createdByUserId, createdAt)
              VALUES (\${scope.enterpriseId}, \${scoped.ownerUserId}, \${input.id}, \${row.item.id}, \${targetLot.id}, \${row.qty}, \${needConsumed}, 0, 1, \${scope.actorUserId}, \${NOW})\`);
            if (oldCons.length > 0) {
              const groupedCons = new Map();
              for (const c of oldCons) {
                const key = \`\${c.shipmentId ?? "null"}:\${c.outboundOrderId}\`;
                const g = groupedCons.get(key);
                if (!g) groupedCons.set(key, { keepId: Number(c.id), totalQty: Number(c.qty), dropIds: [] });
                else { g.totalQty += Number(c.qty); g.dropIds.push(Number(c.id)); }
              }
              for (const g of Array.from(groupedCons.values())) {
                if (g.dropIds.length > 0) {
                  await tx.execute(sql\`DELETE FROM company_stock_consumptions
                    WHERE enterpriseId = \${scope.enterpriseId} AND id IN (\${sql.join(g.dropIds.map((idv) => sql\`\${idv}\`), sql\`, \`)})\`);
                }
                await tx.execute(sql\`UPDATE company_stock_consumptions
                  SET lotId = \${targetLot.id},
                      qty = \${g.totalQty},
                      unitCostTaxIncluded = \${targetLot.unitCostTaxIncluded},
                      unitCostTaxExcluded = \${targetLot.unitCostTaxExcluded},
                      unitCostBasis = \${targetLot.unitCostBasis},
                      taxRate = \${targetLot.taxRate}
                  WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND id = \${g.keepId}\`);
              }
            }
            if (needConsumed > 0) {
              ledgerDeltaByPart.set(targetLot.partNumber, (ledgerDeltaByPart.get(targetLot.partNumber) ?? 0) - needConsumed);
            }
            __allocatedFlagSql = sql\`, companyStockAllocated = 1\`;
            __setAllocatedOne = true;
          } else if (oldCons.length > 0) {
            await tx.execute(sql\`DELETE FROM company_stock_consumptions
              WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId}
                AND orderId = \${input.id} AND orderItemId = \${row.item.id}\`);
          }
          for (const [part, delta] of Array.from(ledgerDeltaByPart.entries())) {
            if (delta > 0) {
              await tx.execute(sql\`UPDATE stock_ledger SET currentQty = currentQty + \${delta}, totalQtyOut = GREATEST(0, totalQtyOut - \${delta}), movementVersion = movementVersion + 1
                WHERE userId = \${scoped.ownerUserId} AND BINARY partNumber = BINARY \${part}\`);
            } else if (delta < 0) {
              const need = -delta;
              const ul = header(await tx.execute(sql\`UPDATE stock_ledger SET currentQty = currentQty - \${need}, totalQtyOut = totalQtyOut + \${need}, movementVersion = movementVersion + 1
                WHERE userId = \${scoped.ownerUserId} AND BINARY partNumber = BINARY \${part} AND currentQty >= \${need}\`));
              if (Number(ul.affectedRows) !== 1) throw new TRPCError({ code: "CONFLICT", message: \`\${part} \u578B\u53F7\u8D26\u53EF\u51FA\u5E93\u5B58\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u5B8C\u6210\u5207\u6362\` });
            }
          }
          row.stockSwapped = true;
          if (restoredTotal > 0 || deductedTotal > 0) {
            const slipDiff = diff.find((d) => d.field === "inboundSlipNo" && d.orderItemId === Number(row.item.id));
            const noteParts = [];
            if (restoredTotal > 0 && row.prevInboundSlipNo) noteParts.push(\`\u56DE\u8865\${row.prevInboundSlipNo} +\${restoredTotal}\`);
            if (deductedTotal > 0 && row.inboundSlipNo) noteParts.push(\`\u6263\u51CF\${row.inboundSlipNo} -\${deductedTotal}\`);
            if (slipDiff && noteParts.length) {
              slipDiff.after = \`\${slipDiff.after}\uFF08\${noteParts.join("\uFF0C")}\uFF09\`;
            }
          }
        }
        if (!__setAllocatedOne) {
          const remainCount = rows(await tx.execute(sql\`SELECT COUNT(*) AS c FROM company_stock_reservations
            WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${input.id}\`))[0];
          if (Number(remainCount?.c ?? 0) === 0 && Boolean(order.companyStockAllocated)) {
            __allocatedFlagSql = sql\`, companyStockAllocated = 0\`;
          }
        }
      }
      // stock reservations follow quantity changes
      if (lineUpdates.some((row) => row.delta !== 0 && !row.stockSwapped) && usesStock) {
        const scoped = await stockScope(tx, scope);
        const allocations = rows(await tx.execute(sql\`SELECT id, orderItemId, lotId, qty, consumedQty, releasedQty, version FROM company_stock_reservations
          WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${input.id} ORDER BY lotId, orderItemId FOR UPDATE\`));
        for (const row of lineUpdates) {
          if (!row.delta || row.stockSwapped) continue;`,
  1,
  "crm.revise.stockSwap",
);

// 3e. Persist companyStockAllocated change in bump()
nextCrm = replaceExact(
  nextCrm,
  `        dueDate = \${nextDue}, confirmationNote = \${input.confirmationNote}, customerId = \${Number(nextCustomer.id)}, customerName = \${nextCustomer.name}\${createdAtSql}\`, { allowCompleted: true });`,
  `        dueDate = \${nextDue}, confirmationNote = \${input.confirmationNote}, customerId = \${Number(nextCustomer.id)}, customerName = \${nextCustomer.name}\${createdAtSql}\${__allocatedFlagSql}\`, { allowCompleted: true });`,
  1,
  "crm.revise.bumpAllocatedFlag",
);

const newCrmHash = sha256(nextCrm);
const newCrmFile = `CrmCompanyStock.20261210c.${newCrmHash.slice(0, 16)}.runtime.mjs`;
const newCrmOutPath = path.join(OUT, `front-${newCrmFile}`);
fs.writeFileSync(newCrmOutPath, nextCrm, "utf8");
checkEsmSyntax(newCrmOutPath);

// Patch front-index.js to import new CrmCompanyStock runtime
const liveFrontIdxPath = path.join(BACK_BASELINE, "front-index.js");
const liveFrontIdxBuf = fs.readFileSync(liveFrontIdxPath);
const liveFrontIdxHash = sha256(liveFrontIdxBuf);
assert.equal(liveFrontIdxHash, backManifest.frontBackend.newIndexHash, "Backend baseline front-index.js hash mismatch");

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
  scope: "sales-orders-slip-swap-20261210",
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

OPS_DIR="/opt/ops/sales-orders-slip-swap-20261210"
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
sha256sum \\
  "$ADMIN_HTML" \\
  "$ADMIN_ASSETS/$NEW_BWP" \\
  "$FRONT_RUNTIME/$NEW_CRM" \\
  "$FRONT_DIST"

echo "=== LIVE HTTP HEALTH CHECK ==="
curl -fsS -o /dev/null -w "ADMIN_HTML_HTTP=%{http_code}\\n" https://admin.51dianzi.com/
curl -fsS -o /dev/null -w "ADMIN_BWP_HTTP=%{http_code}\\n" "https://admin.51dianzi.com/assets/$NEW_BWP"
curl -fsS -o /dev/null -w "FRONT_HOME_HTTP=%{http_code}\\n" https://51dianzi.com/
ADMIN_BODY=$(curl -fsS https://admin.51dianzi.com/)
echo "$ADMIN_BODY" | grep -o "$NEW_BWP" | head -n 1

echo "=== RECENT PM2 ERROR LOG TAIL (LAST 8 LINES) ==="
pm2 logs dianzi51 --err --nostream --lines 8 || true

echo "DEPLOY_SUCCESS_ALL_VERIFIED"
`;

fs.writeFileSync(path.join(OUT, "deploy_remote.sh"), deployScript, {
  encoding: "utf8",
  mode: 0o755,
});
fs.writeFileSync(path.join(DEPLOY_DIR, "deploy_remote.sh"), deployScript, {
  encoding: "utf8",
  mode: 0o755,
});

console.log("BUILD_OK");
console.log(JSON.stringify(manifest, null, 2));
