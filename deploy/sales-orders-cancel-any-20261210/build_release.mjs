#!/usr/bin/env node
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import esbuild from "esbuild";

const REPO = "/home/ubuntu/51dianzi-platform--manager";
const FRONT_BASELINE = "/tmp/sales-cancel-fresh-baseline-20261210";
const BACK_BASELINE = "/tmp/sales-cancel-baseline-20261210";
const OUT = "/tmp/sales-cancel-any-release-20261210";
const DEPLOY_DIR = path.join(REPO, "deploy/sales-orders-cancel-any-20261210");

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
// 2. Patch live Admin BusinessWorkbenchPage bundle & admin-index.html
// ---------------------------------------------------------------------------
const oldBwpFilename =
  "BusinessWorkbenchPage-inbound-paid-inline-20261210-d38e4546d775eec349b43521.js";
const expectedOldBwpHash =
  "d38e4546d775eec349b435215f49d682f72ca90f861db354da5fcc7edbf1f65b";
const expectedOldHtmlHash =
  "6cc24597642545c57395e43e2a8a7dcd9617ef823a92532054581c86a6b420ff";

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
assert(nextBwp.includes("__sv2_slip_modal"), "Wide inbound slip picker modal missing!");
const decodeU = (s) =>
  s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const decodedRuntime = decodeU(salesRuntimeCode);
assert(
  decodedRuntime.includes("自动把已出货数量回补至原入库批次与库存台账"),
  "Shipped stock restore notice missing!",
);
assert(
  decodedRuntime.includes("请在线下安排对应退款"),
  "Paid refund notice missing!",
);
assert(
  !decodedRuntime.includes("已有收款或出货，不能取消订单"),
  "Old disabled cancel tooltip still present!",
);

const newBwpHash = sha256(nextBwp);
const newBwpFilename = `BusinessWorkbenchPage-sales-cancel-20261210-${newBwpHash.slice(0, 24)}.js`;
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
// ---------------------------------------------------------------------------
const oldCrmFile = "CrmCompanyStock.20261210c.0f6da97509632928.runtime.mjs";
const expectedOldCrmHash =
  "0f6da9750963292896f51896907d9c49c9d2efafaf222fe30173f413f139aa51";
const expectedOldFrontIdxHash =
  "f6b7efaa5c51c0525911df07750e1a756684255f50383aa5fa807a646a9c4287";

const liveCrmPath = path.join(BACK_BASELINE, `front-${oldCrmFile}`);
const liveCrm = fs.readFileSync(liveCrmPath, "utf8");
const liveCrmHash = sha256(liveCrm);
assert.equal(liveCrmHash, expectedOldCrmHash, "Backend baseline CrmCompanyStock hash mismatch");

let nextCrm = liveCrm;

// 3a. Allow orderSalesTaxMode to return null for cancelled orders (e.g. viewing cancelled 待核 company_stock order)
nextCrm = replaceExact(
  nextCrm,
  `function orderSalesTaxMode(order) {
  if (order.salesTaxMode === "tax_included" || order.salesTaxMode === "tax_excluded") return order.salesTaxMode;
  if (order.salesTaxMode == null && order.sourceType !== "company_stock") return null;
  throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u9500\\u552E\\u7A0E\\u52A1\\u53E3\\u5F84\\u672A\\u786E\\u8BA4\\uFF0C\\u987B\\u6838\\u5BF9\\u539F\\u59CB\\u8BC1\\u636E" });
}`,
  `function orderSalesTaxMode(order) {
  if (order.salesTaxMode === "tax_included" || order.salesTaxMode === "tax_excluded") return order.salesTaxMode;
  if (order.salesTaxMode == null && (order.sourceType !== "company_stock" || order.status === "cancelled")) return null;
  throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u9500\\u552E\\u7A0E\\u52A1\\u53E3\\u5F84\\u672A\\u786E\\u8BA4\\uFF0C\\u987B\\u6838\\u5BF9\\u539F\\u59CB\\u8BC1\\u636E" });
}`,
  1,
  "crm.orderSalesTaxMode.allowCancelled",
);

// 3b. Add cancelRestoreOrderStock helper inside createCrmCompanyStockSalesOrderService
nextCrm = replaceExact(
  nextCrm,
  `  async function releaseOrder(tx, scope, orderId) {
    return deps.stock.releaseOrderReservationsInTx(tx, await stockScope(tx, scope), { orderId });
  }`,
  `  async function releaseOrder(tx, scope, orderId) {
    return deps.stock.releaseOrderReservationsInTx(tx, await stockScope(tx, scope), { orderId });
  }
  async function cancelRestoreOrderStock(tx, scope, orderId) {
    const scoped = await stockScope(tx, scope);
    const resRows = rows(await tx.execute(sql\`SELECT id, lotId, qty, consumedQty, releasedQty, version FROM company_stock_reservations
      WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${orderId}
      ORDER BY lotId, id FOR UPDATE\`));
    const consRows = rows(await tx.execute(sql\`SELECT id, shipmentId, outboundOrderId, lotId, qty FROM company_stock_consumptions
      WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${orderId}
      ORDER BY id FOR UPDATE\`));
    if (!resRows.length && !consRows.length) {
      return { releasedQty: 0, restoredQty: 0, reversedOutboundCount: 0, lots: [] };
    }
    const lotIds = Array.from(new Set([
      ...resRows.map((r) => Number(r.lotId)),
      ...consRows.map((c) => Number(c.lotId))
    ])).sort((a, b) => a - b);
    const previewParts = lotIds.length
      ? rows(await tx.execute(sql\`SELECT DISTINCT partNumber FROM company_stock_lots
          WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId}
            AND id IN (\${sql.join(lotIds.map((idv) => sql\`\${idv}\`), sql\`, \`)})\`))
      : [];
    const sortedParts = Array.from(new Set(previewParts.map((p) => p.partNumber)))
      .sort((a, b) => Buffer.compare(Buffer.from(String(a), "utf8"), Buffer.from(String(b), "utf8")));
    for (const part of sortedParts) {
      await tx.execute(sql\`SELECT partNumber FROM stock_ledger WHERE userId = \${scoped.ownerUserId} AND BINARY partNumber = BINARY \${part} LIMIT 1 FOR UPDATE\`);
    }
    const lockedLots = lotIds.length
      ? rows(await tx.execute(sql\`SELECT * FROM company_stock_lots
          WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId}
            AND id IN (\${sql.join(lotIds.map((idv) => sql\`\${idv}\`), sql\`, \`)}) ORDER BY id FOR UPDATE\`))
      : [];
    const lotById = new Map(lockedLots.map((l) => [Number(l.id), l]));
    const releaseByLot = new Map();
    const resConsByLot = new Map();
    let releasedQty = 0;
    for (const r of resRows) {
      const lid = Number(r.lotId);
      const actRes = Math.max(0, Number(r.qty) - Number(r.consumedQty) - Number(r.releasedQty));
      const cons = Math.max(0, Number(r.consumedQty));
      if (actRes > 0) {
        releaseByLot.set(lid, (releaseByLot.get(lid) ?? 0) + actRes);
        releasedQty += actRes;
      }
      if (cons > 0) {
        resConsByLot.set(lid, (resConsByLot.get(lid) ?? 0) + cons);
      }
    }
    const consByLot = new Map();
    const outboundIds = new Set();
    for (const c of consRows) {
      const lid = Number(c.lotId);
      const q = Math.max(0, Number(c.qty));
      if (q > 0) consByLot.set(lid, (consByLot.get(lid) ?? 0) + q);
      if (c.outboundOrderId != null && Number(c.outboundOrderId) > 0) outboundIds.add(Number(c.outboundOrderId));
    }
    const restoreConsByLot = new Map();
    for (const lid of lotIds) {
      const fromCons = consByLot.get(lid) ?? 0;
      const fromRes = resConsByLot.get(lid) ?? 0;
      const qty = fromCons > 0 ? fromCons : fromRes;
      if (qty > 0) restoreConsByLot.set(lid, qty);
    }
    let restoredQty = 0;
    const ledgerDeltaByPart = new Map();
    const lotAudit = [];
    for (const lid of lotIds) {
      const rel = releaseByLot.get(lid) ?? 0;
      const cons = restoreConsByLot.get(lid) ?? 0;
      if (rel === 0 && cons === 0) continue;
      const lot = lotById.get(lid);
      if (!lot) throw new TRPCError({ code: "CONFLICT", message: "\\u5173\\u8054\\u5E93\\u5B58\\u6279\\u6B21\\u4E0D\\u5B58\\u5728\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u91CD\\u8BD5" });
      const up = header(await tx.execute(sql\`UPDATE company_stock_lots
        SET remainingQty = remainingQty + \${cons}, reservedQty = reservedQty - \${rel}, version = version + 1
        WHERE id = \${lid} AND enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId}
          AND reservedQty >= \${rel} AND remainingQty + \${cons} <= receivedQty\`));
      if (Number(up.affectedRows) !== 1) {
        throw new TRPCError({ code: "CONFLICT", message: "\\u539F\\u5165\\u5E93\\u6279\\u6B21\\u5E93\\u5B58\\u56DE\\u8865\\u5931\\u8D25\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u6838\\u5BF9" });
      }
      restoredQty += cons;
      if (cons > 0) {
        ledgerDeltaByPart.set(lot.partNumber, (ledgerDeltaByPart.get(lot.partNumber) ?? 0) + cons);
      }
      lotAudit.push({ lotId: lid, partNumber: lot.partNumber, releasedQty: rel, restoredQty: cons });
    }
    for (const r of resRows) {
      const needsUpdate = Number(r.consumedQty) > 0 || Number(r.qty) - Number(r.consumedQty) - Number(r.releasedQty) > 0;
      if (!needsUpdate) continue;
      await tx.execute(sql\`UPDATE company_stock_reservations
        SET consumedQty = 0, releasedQty = qty, version = version + 1
        WHERE id = \${r.id} AND enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId}\`);
    }
    if (consRows.length > 0) {
      await tx.execute(sql\`DELETE FROM company_stock_consumptions
        WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${orderId}\`);
    }
    const outboundIdList = Array.from(outboundIds).sort((a, b) => a - b);
    if (outboundIdList.length > 0) {
      await tx.execute(sql\`DELETE FROM outbound_orders
        WHERE userId = \${scoped.ownerUserId} AND id IN (\${sql.join(outboundIdList.map((idv) => sql\`\${idv}\`), sql\`, \`)})\`);
    }
    await tx.execute(sql\`DELETE FROM company_stock_shipment_keys
      WHERE enterpriseId = \${scope.enterpriseId} AND ownerUserId = \${scoped.ownerUserId} AND orderId = \${orderId}\`);
    for (const [part, delta] of Array.from(ledgerDeltaByPart.entries())) {
      if (delta > 0) {
        await tx.execute(sql\`UPDATE stock_ledger
          SET currentQty = currentQty + \${delta}, totalQtyOut = GREATEST(0, totalQtyOut - \${delta}), movementVersion = movementVersion + 1
          WHERE userId = \${scoped.ownerUserId} AND BINARY partNumber = BINARY \${part}\`);
      }
    }
    return { releasedQty, restoredQty, reversedOutboundCount: outboundIdList.length, lots: lotAudit };
  }`,
  1,
  "crm.cancelRestoreOrderStock",
);

// 3c. Export cancelRestoreOrderStock on crmCompanyStockSalesOrderService
nextCrm = replaceExact(
  nextCrm,
  `    readPaymentFinancialSnapshots,
    releaseOrder,
    stockScope,`,
  `    readPaymentFinancialSnapshots,
    releaseOrder,
    cancelRestoreOrderStock,
    stockScope,`,
  1,
  "crm.export.cancelRestoreOrderStock",
);

// 3d. Update cancelSalesOrder to allow cancelling paid, shipped, completed, and salesTaxMode=null orders
nextCrm = replaceExact(
  nextCrm,
  `    assertOrderStockPrelocked(order, prelocked);
    orderSalesTaxMode(order);
    if (order.status === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u5DF2\\u53D6\\u6D88\\uFF0C\\u8BF7\\u5237\\u65B0\\u9875\\u9762" });
    if (Number(order.version) !== input.version) throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u5DF2\\u88AB\\u5176\\u4ED6\\u4EBA\\u66F4\\u65B0\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u91CD\\u8BD5" });
    const paid = resultRows(await tx.execute(sql\`
      SELECT
        COALESCE((SELECT SUM(amount) FROM crm_sales_order_payments WHERE enterpriseId = \${scope.enterpriseId} AND orderId = \${input.id}), 0) AS paid,
        COALESCE((SELECT SUM(qty) FROM crm_sales_order_shipment_items WHERE enterpriseId = \${scope.enterpriseId} AND orderId = \${input.id}), 0) AS shipped
    \`))[0];
    if (decimalToScaled2(money(paid?.paid)) > BigInt(0) || Number(paid?.shipped ?? 0) > 0) {
      throw new TRPCError({ code: "CONFLICT", message: "\\u5DF2\\u6536\\u6B3E\\u6216\\u5DF2\\u51FA\\u8D27\\u7684\\u8BA2\\u5355\\u4E0D\\u80FD\\u76F4\\u63A5\\u53D6\\u6D88" });
    }
    if (order.sourceType === "company_stock" || Boolean(order.companyStockAllocated)) {
      await crmCompanyStockSalesOrderService.releaseOrder(tx, scope, input.id);
    }
    const updated = resultHeader(await tx.execute(sql\`
      UPDATE crm_sales_orders
         SET status = 'cancelled', cancelledByUserId = \${scope.actorUserId}, cancelledAt = \${CRM_NOW}, cancelledReason = \${input.reason.trim()},
             version = version + 1, updatedAt = \${CRM_NOW}
       WHERE enterpriseId = \${scope.enterpriseId} AND id = \${input.id} AND status = 'confirmed' AND version = \${input.version}
    \`));
    if (Number(updated.affectedRows ?? 0) !== 1) throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u5DF2\\u88AB\\u5176\\u4ED6\\u4EBA\\u66F4\\u65B0\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u91CD\\u8BD5" });
    await insertAudit(tx, {
      enterpriseId: scope.enterpriseId,
      customerId: Number(customer.id),
      orderId: input.id,
      actorUserId: scope.actorUserId,
      action: "cancelled",
      note: input.reason.trim(),
      policyVersion: order.profitPolicyVersion ?? SALES_COMMISSION_POLICY?.version ?? null,
      financialSnapshot: {
        schemaVersion: 1,
        before: { status: order.status, salesAmount: money(order.totalAmount), expenseAmount: money(order.salesExpenses) },
        after: { status: "cancelled", earnedAmount: "0.00" },
        recordedPaymentAmount: money(paid?.paid),
        shippedQty: Number(paid?.shipped ?? 0)
      }
    });
    return { id: input.id, version: input.version + 1, status: "cancelled" };`,
  `    assertOrderStockPrelocked(order, prelocked);
    if (order.status === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u5DF2\\u53D6\\u6D88\\uFF0C\\u8BF7\\u5237\\u65B0\\u9875\\u9762" });
    if (Number(order.version) !== input.version) throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u5DF2\\u88AB\\u5176\\u4ED6\\u4EBA\\u66F4\\u65B0\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u91CD\\u8BD5" });
    const paid = resultRows(await tx.execute(sql\`
      SELECT
        COALESCE((SELECT SUM(amount) FROM crm_sales_order_payments WHERE enterpriseId = \${scope.enterpriseId} AND orderId = \${input.id}), 0) AS paid,
        COALESCE((SELECT SUM(qty) FROM crm_sales_order_shipment_items WHERE enterpriseId = \${scope.enterpriseId} AND orderId = \${input.id}), 0) AS shipped
    \`))[0];
    let stockRestore = { releasedQty: 0, restoredQty: 0, reversedOutboundCount: 0, lots: [] };
    if (order.sourceType === "company_stock" || Boolean(order.companyStockAllocated)) {
      stockRestore = await crmCompanyStockSalesOrderService.cancelRestoreOrderStock(tx, scope, input.id);
    }
    const updated = resultHeader(await tx.execute(sql\`
      UPDATE crm_sales_orders
         SET status = 'cancelled', cancelledByUserId = \${scope.actorUserId}, cancelledAt = \${CRM_NOW}, cancelledReason = \${input.reason.trim()},
             version = version + 1, updatedAt = \${CRM_NOW}
       WHERE enterpriseId = \${scope.enterpriseId} AND id = \${input.id} AND status <> 'cancelled' AND version = \${input.version}
    \`));
    if (Number(updated.affectedRows ?? 0) !== 1) throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u5DF2\\u88AB\\u5176\\u4ED6\\u4EBA\\u66F4\\u65B0\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u91CD\\u8BD5" });
    const paidStr = money(paid?.paid);
    const paidScaled = decimalToScaled2(paidStr);
    const auditParts = [input.reason.trim()];
    if (stockRestore.restoredQty > 0) auditParts.push(\`\\u5DF2\\u56DE\\u8865\\u51FA\\u8D27\\u5E93\\u5B58 \${stockRestore.restoredQty}\`);
    if (stockRestore.releasedQty > 0) auditParts.push(\`\\u5DF2\\u91CA\\u653E\\u9884\\u7559 \${stockRestore.releasedQty}\`);
    if (paidScaled > BigInt(0)) auditParts.push(\`\\u5386\\u53F2\\u5DF2\\u6536\\u6B3E \\xA5\${paidStr}\\uFF08\\u9700\\u7EBF\\u4E0B\\u6838\\u5BF9\\u9000\\u6B3E\\uFF09\`);
    await insertAudit(tx, {
      enterpriseId: scope.enterpriseId,
      customerId: Number(customer.id),
      orderId: input.id,
      actorUserId: scope.actorUserId,
      action: "cancelled",
      note: auditParts.join("\\uFF1B").slice(0, 500),
      policyVersion: order.profitPolicyVersion ?? SALES_COMMISSION_POLICY?.version ?? null,
      financialSnapshot: {
        schemaVersion: 1,
        before: { status: order.status, salesAmount: money(order.totalAmount), expenseAmount: money(order.salesExpenses) },
        after: { status: "cancelled", earnedAmount: "0.00" },
        recordedPaymentAmount: paidStr,
        shippedQty: Number(paid?.shipped ?? 0),
        stockRestore
      }
    });
    return { id: input.id, version: input.version + 1, status: "cancelled", restoredQty: stockRestore.restoredQty, releasedQty: stockRestore.releasedQty };`,
  1,
  "crm.cancelSalesOrder.allowPaidAndShipped",
);

const newCrmHash = sha256(nextCrm);
const newCrmFile = `CrmCompanyStock.20261210d.${newCrmHash.slice(0, 16)}.runtime.mjs`;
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
  scope: "sales-orders-cancel-any-20261210",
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

OPS_DIR="/opt/ops/sales-orders-cancel-any-20261210"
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
OPS_DIR="/opt/ops/sales-orders-cancel-any-20261210"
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
