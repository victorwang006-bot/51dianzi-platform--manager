#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import esbuild from "esbuild";

const REPO = "/home/ubuntu/51dianzi-platform--manager";
const BASELINE = "/tmp/sales-opt-release-20261210";
const DEPLOY_DIR = path.join(REPO, "deploy/sales-orders-inbound-link-20261210");
const OUT = "/tmp/sales-inbound-link-release-20261210";
fs.mkdirSync(DEPLOY_DIR, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function replaceExact(source, search, replacement, expectedCount, label) {
  const parts = source.split(search);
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
// 1. Generate sales_v2.tsx deterministically from canonical repo files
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

const pageMarker = "function __sv2_Input(";
const pageBodyIdx = pageSrc.indexOf(pageMarker);
assert(pageBodyIdx > 0, "Cannot find __sv2_Input in BusinessSalesOrdersPage.tsx");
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

fs.writeFileSync(path.join(DEPLOY_DIR, "sales_v2.tsx"), salesV2Tsx);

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
fs.writeFileSync(path.join(DEPLOY_DIR, "sales_v2.runtime.js"), salesRuntimeCode);

execFileSync("node", ["--input-type=module", "--check"], {
  input: salesRuntimeCode,
  stdio: ["pipe", "pipe", "pipe"],
});

// ---------------------------------------------------------------------------
// 2. Patch live BusinessWorkbenchPage bundle surgically (replace __sv2_sales blocks)
// ---------------------------------------------------------------------------
const oldBwpFilename =
  "BusinessWorkbenchPage-sales-opt-20261210-e0c88284381766b86cb84f00.js";
const liveBwpPath = path.join(BASELINE, oldBwpFilename);
const liveBwp = fs.readFileSync(liveBwpPath, "utf8");
const liveBwpHash = sha256(liveBwp);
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

// Verify protected procurement inbound module is untouched
const procAnchor = "function __d51_procurement_inbound_get";
const pOldIdx = liveBwp.indexOf(procAnchor);
const pNewIdx = nextBwp.indexOf(procAnchor);
assert(pOldIdx > 0 && pNewIdx > 0, "Missing __d51_procurement_inbound_get");
assert.equal(
  liveBwp.slice(pOldIdx, pOldIdx + 5000),
  nextBwp.slice(pNewIdx, pNewIdx + 5000),
  "Procurement inbound module changed unexpectedly!",
);

const nextBwpHash = sha256(nextBwp);
const nextBwpFilename = `BusinessWorkbenchPage-sales-inbound-20261210-${nextBwpHash.slice(0, 24)}.js`;
const nextBwpOutPath = path.join(OUT, nextBwpFilename);
fs.writeFileSync(nextBwpOutPath, nextBwp);
checkEsmSyntax(nextBwpOutPath);

// Update admin-index.html importmap
const liveHtmlPath = path.join(BASELINE, "admin-index.html");
const liveHtml = fs.readFileSync(liveHtmlPath, "utf8");
const liveHtmlHash = sha256(liveHtml);
const oldAssetUrl = `/assets/${oldBwpFilename}`;
const newAssetUrl = `/assets/${nextBwpFilename}`;
assert(
  liveHtml.includes(oldAssetUrl),
  "live admin-index.html missing previous BWP asset URL",
);
const nextHtml = liveHtml.split(oldAssetUrl).join(newAssetUrl);
const nextHtmlHash = sha256(nextHtml);
fs.writeFileSync(path.join(OUT, "admin-index.html"), nextHtml);

// ---------------------------------------------------------------------------
// 3. Patch Admin BFF & Front Backend contracts + CrmCompanyStock runtime
// ---------------------------------------------------------------------------
const oldContractFile =
  "salesRevise.contracts.20261210.c3281c8cc6546a16.runtime.mjs";
const oldCrmStockFile =
  "CrmCompanyStock.20261210.a9c6a0ed7cca10e3.runtime.mjs";

function patchSalesReviseContract(src, label) {
  return replaceExact(
    src,
    "lines: __zodZ.array(__zodZ.object({ orderItemId: __rvId, orderedQty: __zodZ.number().int().positive().max(999999999), unitPrice: __rvPrice }).strict()).min(1).max(200),",
    "lines: __zodZ.array(__zodZ.object({ orderItemId: __rvId, orderedQty: __zodZ.number().int().positive().max(999999999), unitPrice: __rvPrice, inboundOrderId: __rvId.nullable().optional(), inboundSlipNo: __zodZ.string().trim().max(64).nullable().optional() }).strict()).min(1).max(200),",
    1,
    `${label}: lines inboundSlipNo`,
  );
}

// 3a. Admin BFF contract + admin-index.js
const liveAdminContract = fs.readFileSync(
  path.join(BASELINE, "admin-" + oldContractFile),
  "utf8",
);
const nextAdminContract = patchSalesReviseContract(
  liveAdminContract,
  "adminContract",
);
const nextAdminContractHash = sha256(nextAdminContract);
const nextAdminContractFile = `salesRevise.contracts.20261210b.${nextAdminContractHash.slice(0, 16)}.runtime.mjs`;
fs.writeFileSync(
  path.join(OUT, "admin-" + nextAdminContractFile),
  nextAdminContract,
);
checkEsmSyntax(path.join(OUT, "admin-" + nextAdminContractFile));

const liveAdminIndex = fs.readFileSync(
  path.join(BASELINE, "admin-index.js"),
  "utf8",
);
const liveAdminIndexHash = sha256(liveAdminIndex);
const nextAdminIndex = replaceExact(
  liveAdminIndex,
  `../runtime/${oldContractFile}`,
  `../runtime/${nextAdminContractFile}`,
  1,
  "admin-index.js contract import",
);
const nextAdminIndexHash = sha256(nextAdminIndex);
fs.writeFileSync(path.join(OUT, "admin-index.js"), nextAdminIndex);
checkEsmSyntax(path.join(OUT, "admin-index.js"));

// 3b. Front contract + CrmCompanyStock runtime + front-index.js
const liveFrontContract = fs.readFileSync(
  path.join(BASELINE, "front-" + oldContractFile),
  "utf8",
);
const nextFrontContract = patchSalesReviseContract(
  liveFrontContract,
  "frontContract",
);
const nextFrontContractHash = sha256(nextFrontContract);
const nextFrontContractFile = `salesRevise.contracts.20261210b.${nextFrontContractHash.slice(0, 16)}.runtime.mjs`;
fs.writeFileSync(
  path.join(OUT, "front-" + nextFrontContractFile),
  nextFrontContract,
);
checkEsmSyntax(path.join(OUT, "front-" + nextFrontContractFile));

const liveCrmStock = fs.readFileSync(
  path.join(BASELINE, "front-" + oldCrmStockFile),
  "utf8",
);
const liveCrmStockHash = sha256(liveCrmStock);
let nextCrmStock = liveCrmStock;

nextCrmStock = replaceExact(
  nextCrmStock,
  `./${oldContractFile}`,
  `./${nextFrontContractFile}`,
  1,
  "CrmCompanyStock contract import",
);

// orderItems: include inboundOrderId, inboundSlipNo
nextCrmStock = replaceExact(
  nextCrmStock,
  "async function orderItems(tx, scope, id) {\n    return rows(await tx.execute(sql`SELECT i.id, i.sourceDemandItemId, i.partNumber, i.brand, i.pkg, i.dc, i.qtyUnit,",
  "async function orderItems(tx, scope, id) {\n    return rows(await tx.execute(sql`SELECT i.id, i.sourceDemandItemId, i.inboundOrderId, i.inboundSlipNo, i.partNumber, i.brand, i.pkg, i.dc, i.qtyUnit,",
  1,
  "CrmCompanyStock orderItems select inbound columns",
);

// readFinancials: enrich allocations with inboundOrderId & inboundSlipNo
nextCrmStock = replaceExact(
  nextCrmStock,
  `    const displayAllocations = allocations.map((row) => ({
      ...row,
      id: Number(row.id),
      orderId: Number(row.orderId),
      orderItemId: Number(row.orderItemId),
      lotId: Number(row.lotId),
      qty: Number(row.qty),
      consumedQty: Number(row.consumedQty),
      releasedQty: Number(row.releasedQty),
      reservedQty: Number(row.qty) - Number(row.consumedQty) - Number(row.releasedQty),
      unitCost: null,
      costTaxMode: "server_only"
    }));`,
  `    const __allocLotIds = Array.from(new Set(allocations.map((row) => Number(row.lotId)))).filter((n) => n > 0);
    const __slipByLot = new Map();
    if (__allocLotIds.length) {
      const __lotRows = rows(await tx.execute(sql\`
        SELECT l.id AS lotId, l.inboundOrderId, io.slipNo
          FROM company_stock_lots l LEFT JOIN inbound_orders io ON io.id = l.inboundOrderId
         WHERE l.enterpriseId = \${scope.enterpriseId} AND l.id IN (\${sql.join(__allocLotIds.map((v) => sql\`\${v}\`), sql\`, \` )})
      \`));
      for (const lr of __lotRows) {
        __slipByLot.set(Number(lr.lotId), { inboundOrderId: Number(lr.inboundOrderId), inboundSlipNo: lr.slipNo ?? null });
      }
    }
    const displayAllocations = allocations.map((row) => {
      const __meta = __slipByLot.get(Number(row.lotId));
      return {
        ...row,
        id: Number(row.id),
        orderId: Number(row.orderId),
        orderItemId: Number(row.orderItemId),
        lotId: Number(row.lotId),
        inboundOrderId: __meta?.inboundOrderId ?? null,
        inboundSlipNo: __meta?.inboundSlipNo ?? null,
        qty: Number(row.qty),
        consumedQty: Number(row.consumedQty),
        releasedQty: Number(row.releasedQty),
        reservedQty: Number(row.qty) - Number(row.consumedQty) - Number(row.releasedQty),
        unitCost: null,
        costTaxMode: "server_only"
      };
    });`,
  1,
  "CrmCompanyStock readFinancials enrich allocations with inboundSlipNo",
);

// companyStockCandidates: search by partNumber OR io.slipNo OR brand + return inboundSlipNo + inboundMatches
nextCrmStock = replaceExact(
  nextCrmStock,
  `    const scoped = await stockScope(database, scope);
    const page = await deps.stock.listAvailableLotsPage(scoped, { keyword: input.keyword, page: input.page, pageSize: input.pageSize });
    const selectedItems = input.selectedLotIds?.length ? await deps.stock.getAvailableLotsByIdsInTx(database, scoped, input.selectedLotIds) : [];
    return { ...page, selectedItems };`,
  `    const scoped = await stockScope(database, scope);
    const __kw = String(input.keyword ?? "").trim();
    const __lit = __kw.replace(/[=%_]/g, (ch) => \`=\${ch}\`);
    const __lotConds = [
      sql\`l.enterpriseId = \${scoped.enterpriseId}\`,
      sql\`l.ownerUserId = \${scoped.ownerUserId}\`,
      sql\`l.verified = TRUE\`,
      sql\`l.frozen = FALSE\`,
      sql\`l.reversedAt IS NULL\`,
      sql\`l.remainingQty > l.reservedQty\`,
      sql\`l.reservedQty >= 0\`,
      sql\`l.remainingQty <= l.receivedQty\`,
      sql\`io.status = 'received'\`,
      sql\`io.userId = \${scoped.ownerUserId}\`,
      sql\`NOT EXISTS (SELECT 1 FROM inbound_ledger_effects e WHERE e.inboundOrderId = io.id AND e.reversedAt IS NOT NULL)\`
    ];
    if (__kw) {
      __lotConds.push(sql\`(l.partNumber LIKE \${\`%\${__lit}%\`} ESCAPE '=' OR io.slipNo LIKE \${\`%\${__lit}%\`} ESCAPE '=' OR l.brand LIKE \${\`%\${__lit}%\`} ESCAPE '=')\`);
    }
    const __lotWhere = sql.join(__lotConds, sql\` AND \`);
    const __total = Number(rows(await database.execute(sql\`SELECT COUNT(*) AS total FROM company_stock_lots l INNER JOIN inbound_orders io ON io.id = l.inboundOrderId WHERE \${__lotWhere}\`))[0]?.total ?? 0);
    const __items = rows(await database.execute(sql\`SELECT l.id AS lotId, l.inboundOrderId, io.slipNo AS inboundSlipNo,
      l.partNumber, l.brand, l.pkg, l.dc, l.lotNumber, l.location, (l.remainingQty - l.reservedQty) AS availableQty, l.version
      FROM company_stock_lots l INNER JOIN inbound_orders io ON io.id = l.inboundOrderId WHERE \${__lotWhere}
      ORDER BY \${__kw ? sql\`(io.slipNo LIKE \${\`\${__lit}%\`} ESCAPE '=' OR l.partNumber LIKE \${\`\${__lit}%\`} ESCAPE '=') DESC,\` : sql\`\`} l.id
      LIMIT \${input.pageSize} OFFSET \${(input.page - 1) * input.pageSize}\`));
    const selectedItems = input.selectedLotIds?.length ? await deps.stock.getAvailableLotsByIdsInTx(database, scoped, input.selectedLotIds) : [];
    const __inbConds = [
      sql\`io.userId = \${scoped.ownerUserId}\`,
      sql\`io.status = 'received'\`,
      sql\`NOT EXISTS (SELECT 1 FROM inbound_ledger_effects e WHERE e.inboundOrderId = io.id AND e.reversedAt IS NOT NULL)\`
    ];
    if (__kw) {
      __inbConds.push(sql\`(io.slipNo LIKE \${\`%\${__lit}%\`} ESCAPE '=' OR io.partNumber LIKE \${\`%\${__lit}%\`} ESCAPE '=' OR io.brand LIKE \${\`%\${__lit}%\`} ESCAPE '=')\`);
    }
    const inboundMatches = rows(await database.execute(sql\`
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
    }));
    return { items: __items, total: __total, page: input.page, pageSize: input.pageSize, bounded: false, selectedItems, inboundMatches };`,
  1,
  "CrmCompanyStock companyStockCandidates slipNo search + inboundMatches",
);

// createCompanyStock: store inboundOrderId & inboundSlipNo on crm_sales_order_items
nextCrmStock = replaceExact(
  nextCrmStock,
  `      const allocations = [];
      for (let index = 0; index < input.items.length; index++) {
        const item = input.items[index];
        const amount = amounts.lines[index];
        const insertedItem = header(await tx.execute(sql\`INSERT INTO crm_sales_order_items
          (enterpriseId, orderId, sourceDemandItemId, sortOrder, partNumber, brand, pkg, dc, qtyUnit, demandQty, orderedQty, unitPrice, lineAmount, deliveryRequirement, note, createdAt)
          VALUES (\${scope.enterpriseId}, \${orderId}, NULL, \${index + 1}, \${item.partNumber}, \${item.brand}, \${item.pkg}, \${item.dc}, \${item.qtyUnit}, NULL,
            \${item.qty}, \${amount.unitPrice}, \${amount.lineAmount}, \${item.deliveryRequirement}, \${item.note}, \${NOW})\`));`,
  `      const allocations = [];
      const __createLotIds = Array.from(new Set(input.items.flatMap((it) => it.allocations.map((a) => Number(a.lotId))))).filter((n) => n > 0);
      const __lotInboundMap = new Map();
      if (__createLotIds.length) {
        const __lm = rows(await tx.execute(sql\`
          SELECT l.id AS lotId, l.inboundOrderId, io.slipNo
            FROM company_stock_lots l LEFT JOIN inbound_orders io ON io.id = l.inboundOrderId
           WHERE l.enterpriseId = \${scope.enterpriseId} AND l.ownerUserId = \${scoped.ownerUserId}
             AND l.id IN (\${sql.join(__createLotIds.map((v) => sql\`\${v}\`), sql\`, \`)})
        \`));
        for (const r of __lm) __lotInboundMap.set(Number(r.lotId), { inboundOrderId: Number(r.inboundOrderId), slipNo: r.slipNo ?? null });
      }
      for (let index = 0; index < input.items.length; index++) {
        const item = input.items[index];
        const amount = amounts.lines[index];
        const __primaryInb = item.allocations.length ? __lotInboundMap.get(Number(item.allocations[0].lotId)) : void 0;
        const insertedItem = header(await tx.execute(sql\`INSERT INTO crm_sales_order_items
          (enterpriseId, orderId, sourceDemandItemId, inboundOrderId, inboundSlipNo, sortOrder, partNumber, brand, pkg, dc, qtyUnit, demandQty, orderedQty, unitPrice, lineAmount, deliveryRequirement, note, createdAt)
          VALUES (\${scope.enterpriseId}, \${orderId}, NULL, \${__primaryInb?.inboundOrderId ?? null}, \${__primaryInb?.slipNo ?? null}, \${index + 1}, \${item.partNumber}, \${item.brand}, \${item.pkg}, \${item.dc}, \${item.qtyUnit}, NULL,
            \${item.qty}, \${amount.unitPrice}, \${amount.lineAmount}, \${item.deliveryRequirement}, \${item.note}, \${NOW})\`));`,
  1,
  "CrmCompanyStock createCompanyStock persist inboundSlipNo",
);

// reviseSalesOrder2: allow linking & editing inboundOrderId / inboundSlipNo on every line
nextCrmStock = replaceExact(
  nextCrmStock,
  `      // lines
      let total = ZERO;
      const lineUpdates = [];
      for (const item of items) {
        const line = input.lines.find((row) => row.orderItemId === Number(item.id));
        const oldQty = Number(item.orderedQty);
        const unitScaled = decimalToScaled(line.unitPrice);
        const lineScaled = unitScaled * BigInt(line.orderedQty);
        total += lineScaled;
        const oldUnit = scaledToDecimal(decimalToScaled(String(item.unitPrice)));
        const nextUnit = scaledToDecimal(unitScaled);
        if (oldQty !== line.orderedQty) diff.push({ field: "qty", orderItemId: Number(item.id), partNumber: item.partNumber, before: oldQty, after: line.orderedQty });
        if (oldUnit !== nextUnit) diff.push({ field: "unitPrice", orderItemId: Number(item.id), partNumber: item.partNumber, before: oldUnit, after: nextUnit });
        lineUpdates.push({ item, qty: line.orderedQty, delta: line.orderedQty - oldQty, unitPrice: nextUnit, lineAmount: scaledToDecimal(lineScaled) });
      }`,
  `      // lines
      let total = ZERO;
      const lineUpdates = [];
      const __hasInboundEdits = input.lines.some((l) => l.inboundSlipNo !== void 0 || l.inboundOrderId !== void 0);
      let __ownerForInb = null;
      const __allocSlipByItem = new Map();
      if (__hasInboundEdits) {
        try {
          const __sc = await stockScope(tx, scope);
          __ownerForInb = __sc.ownerUserId;
          const __ar = rows(await tx.execute(sql\`
            SELECT r.orderItemId, l.inboundOrderId, io.slipNo
              FROM company_stock_reservations r
              INNER JOIN company_stock_lots l ON l.id = r.lotId
              LEFT JOIN inbound_orders io ON io.id = l.inboundOrderId
             WHERE r.enterpriseId = \${scope.enterpriseId} AND r.orderId = \${input.id}
             ORDER BY r.id ASC
          \`));
          for (const r of __ar) {
            if (!__allocSlipByItem.has(Number(r.orderItemId))) {
              __allocSlipByItem.set(Number(r.orderItemId), { inboundOrderId: Number(r.inboundOrderId), inboundSlipNo: r.slipNo ?? null });
            }
          }
        } catch {}
      }
      for (const item of items) {
        const line = input.lines.find((row) => row.orderItemId === Number(item.id));
        const oldQty = Number(item.orderedQty);
        const unitScaled = decimalToScaled(line.unitPrice);
        const lineScaled = unitScaled * BigInt(line.orderedQty);
        total += lineScaled;
        const oldUnit = scaledToDecimal(decimalToScaled(String(item.unitPrice)));
        const nextUnit = scaledToDecimal(unitScaled);
        if (oldQty !== line.orderedQty) diff.push({ field: "qty", orderItemId: Number(item.id), partNumber: item.partNumber, before: oldQty, after: line.orderedQty });
        if (oldUnit !== nextUnit) diff.push({ field: "unitPrice", orderItemId: Number(item.id), partNumber: item.partNumber, before: oldUnit, after: nextUnit });
        const __fb = __allocSlipByItem.get(Number(item.id));
        const __prevIoId = item.inboundOrderId != null ? Number(item.inboundOrderId) : (__fb?.inboundOrderId ?? null);
        const __prevSlip = String(item.inboundSlipNo ?? __fb?.inboundSlipNo ?? "").trim() || null;
        let __nextIoId = __prevIoId;
        let __nextSlip = __prevSlip;
        let __inbChanged = false;
        if (line.inboundSlipNo !== void 0 || line.inboundOrderId !== void 0) {
          const __trimmed = String(line.inboundSlipNo ?? "").trim();
          if (!__trimmed && line.inboundOrderId == null) {
            __nextIoId = null;
            __nextSlip = null;
          } else if (line.inboundOrderId != null && __ownerForInb != null) {
            const __m = rows(await tx.execute(sql\`SELECT id, slipNo FROM inbound_orders WHERE id = \${line.inboundOrderId} AND userId = \${__ownerForInb} LIMIT 1\`))[0];
            if (__m) { __nextIoId = Number(__m.id); __nextSlip = __trimmed || String(__m.slipNo); }
            else { __nextIoId = null; __nextSlip = __trimmed || null; }
          } else if (__trimmed && __ownerForInb != null) {
            const __m = rows(await tx.execute(sql\`SELECT id, slipNo FROM inbound_orders WHERE userId = \${__ownerForInb} AND slipNo = \${__trimmed} ORDER BY id DESC LIMIT 1\`))[0];
            __nextIoId = __m ? Number(__m.id) : null;
            __nextSlip = __m ? String(__m.slipNo) : __trimmed;
          } else {
            __nextIoId = null;
            __nextSlip = __trimmed || null;
          }
          if (__nextSlip !== __prevSlip || __nextIoId !== __prevIoId) {
            __inbChanged = true;
            diff.push({ field: "inboundSlipNo", orderItemId: Number(item.id), partNumber: item.partNumber, before: __prevSlip ?? "\\u672A\\u5173\\u8054", after: __nextSlip ?? "\\u672A\\u5173\\u8054" });
          }
        }
        lineUpdates.push({ item, qty: line.orderedQty, delta: line.orderedQty - oldQty, unitPrice: nextUnit, lineAmount: scaledToDecimal(lineScaled), inboundChanged: __inbChanged, inboundOrderId: __nextIoId, inboundSlipNo: __nextSlip });
      }`,
  1,
  "CrmCompanyStock reviseSalesOrder2 inboundSlipNo diff & resolution",
);

nextCrmStock = replaceExact(
  nextCrmStock,
  `      for (const row of lineUpdates) {
        await tx.execute(sql\`UPDATE crm_sales_order_items SET orderedQty = \${row.qty}, unitPrice = \${row.unitPrice}, lineAmount = \${row.lineAmount}
          WHERE enterpriseId = \${scope.enterpriseId} AND orderId = \${input.id} AND id = \${row.item.id}\`);
      }`,
  `      for (const row of lineUpdates) {
        if (row.inboundChanged) {
          await tx.execute(sql\`UPDATE crm_sales_order_items SET orderedQty = \${row.qty}, unitPrice = \${row.unitPrice}, lineAmount = \${row.lineAmount}, inboundOrderId = \${row.inboundOrderId}, inboundSlipNo = \${row.inboundSlipNo}
            WHERE enterpriseId = \${scope.enterpriseId} AND orderId = \${input.id} AND id = \${row.item.id}\`);
        } else {
          await tx.execute(sql\`UPDATE crm_sales_order_items SET orderedQty = \${row.qty}, unitPrice = \${row.unitPrice}, lineAmount = \${row.lineAmount}
            WHERE enterpriseId = \${scope.enterpriseId} AND orderId = \${input.id} AND id = \${row.item.id}\`);
        }
      }`,
  1,
  "CrmCompanyStock reviseSalesOrder2 update inbound columns",
);

nextCrmStock = replaceExact(
  nextCrmStock,
  `const labels = { customer: "\\u5BA2\\u6237", orderDate: "\\u4E0B\\u5355\\u65E5\\u671F", dueDate: "\\u7EA6\\u5B9A\\u4EA4\\u4ED8", salesTaxMode: "\\u9500\\u552E\\u53E3\\u5F84", qty: "\\u6570\\u91CF", unitPrice: "\\u5355\\u4EF7", shipmentDate: "\\u51FA\\u8D27\\u65F6\\u95F4", totalAmount: "\\u8BA2\\u5355\\u91D1\\u989D", expenses: "\\u9500\\u552E\\u8D39\\u7528", confirmationNote: "\\u786E\\u8BA4\\u8BF4\\u660E", reserved: "\\u9884\\u7559" };`,
  `const labels = { customer: "\\u5BA2\\u6237", orderDate: "\\u4E0B\\u5355\\u65E5\\u671F", dueDate: "\\u7EA6\\u5B9A\\u4EA4\\u4ED8", salesTaxMode: "\\u9500\\u552E\\u53E3\\u5F84", qty: "\\u6570\\u91CF", unitPrice: "\\u5355\\u4EF7", inboundSlipNo: "\\u5165\\u5E93\\u5355\\u53F7", shipmentDate: "\\u51FA\\u8D27\\u65F6\\u95F4", totalAmount: "\\u8BA2\\u5355\\u91D1\\u989D", expenses: "\\u9500\\u552E\\u8D39\\u7528", confirmationNote: "\\u786E\\u8BA4\\u8BF4\\u660E", reserved: "\\u9884\\u7559" };`,
  1,
  "CrmCompanyStock reviseSalesOrder2 audit label inboundSlipNo",
);

// listSalesOrders: allow keyword search by inboundSlipNo
nextCrmStock = replaceExact(
  nextCrmStock,
  "WHERE keyword_item.enterpriseId = o.enterpriseId AND keyword_item.orderId = o.id AND keyword_item.partNumber LIKE ${keyword}",
  "WHERE keyword_item.enterpriseId = o.enterpriseId AND keyword_item.orderId = o.id AND (keyword_item.partNumber LIKE ${keyword} OR keyword_item.inboundSlipNo LIKE ${keyword})",
  1,
  "CrmCompanyStock listSalesOrders keyword inboundSlipNo",
);

// getSalesOrder: select & return inboundOrderId, inboundSlipNo (with fallback from companyStockAllocations)
nextCrmStock = replaceExact(
  nextCrmStock,
  "    SELECT id, sourceDemandItemId, partNumber, brand, pkg, dc, qtyUnit, demandQty, orderedQty, unitPrice, lineAmount, deliveryRequirement, note,\n           COALESCE((SELECT SUM(si.qty) FROM crm_sales_order_shipment_items si WHERE si.enterpriseId = ${scope.enterpriseId} AND si.orderItemId = crm_sales_order_items.id), 0) AS shippedQty",
  "    SELECT id, sourceDemandItemId, inboundOrderId, inboundSlipNo, partNumber, brand, pkg, dc, qtyUnit, demandQty, orderedQty, unitPrice, lineAmount, deliveryRequirement, note,\n           COALESCE((SELECT SUM(si.qty) FROM crm_sales_order_shipment_items si WHERE si.enterpriseId = ${scope.enterpriseId} AND si.orderItemId = crm_sales_order_items.id), 0) AS shippedQty",
  1,
  "CrmCompanyStock getSalesOrder select inbound columns",
);

nextCrmStock = replaceExact(
  nextCrmStock,
  "items: items.map((item) => ({ ...item, id: Number(item.id), sourceDemandItemId: item.sourceDemandItemId == null ? null : Number(item.sourceDemandItemId), demandQty: item.demandQty == null ? null : Number(item.demandQty), orderedQty: Number(item.orderedQty), shippedQty: Number(item.shippedQty ?? 0), unitPrice: money(item.unitPrice), lineAmount: money(item.lineAmount) })),",
  `items: items.map((item) => {
      const __fb = (finance.companyStockAllocations || []).find((a) => Number(a.orderItemId) === Number(item.id) && a.inboundSlipNo);
      const __ioId = item.inboundOrderId ?? __fb?.inboundOrderId ?? null;
      const __slip = item.inboundSlipNo ?? __fb?.inboundSlipNo ?? null;
      return { ...item, id: Number(item.id), sourceDemandItemId: item.sourceDemandItemId == null ? null : Number(item.sourceDemandItemId), inboundOrderId: __ioId == null ? null : Number(__ioId), inboundSlipNo: __slip || null, demandQty: item.demandQty == null ? null : Number(item.demandQty), orderedQty: Number(item.orderedQty), shippedQty: Number(item.shippedQty ?? 0), unitPrice: money(item.unitPrice), lineAmount: money(item.lineAmount) };
    }),`,
  1,
  "CrmCompanyStock getSalesOrder map items inboundSlipNo",
);

const nextCrmStockHash = sha256(nextCrmStock);
const nextCrmStockFile = `CrmCompanyStock.20261210b.${nextCrmStockHash.slice(0, 16)}.runtime.mjs`;
fs.writeFileSync(path.join(OUT, "front-" + nextCrmStockFile), nextCrmStock);
checkEsmSyntax(path.join(OUT, "front-" + nextCrmStockFile));

const liveFrontIndex = fs.readFileSync(
  path.join(BASELINE, "front-index.js"),
  "utf8",
);
const liveFrontIndexHash = sha256(liveFrontIndex);
let nextFrontIndex = liveFrontIndex;
nextFrontIndex = replaceExact(
  nextFrontIndex,
  `../runtime/${oldContractFile}`,
  `../runtime/${nextFrontContractFile}`,
  1,
  "front-index.js contract import",
);
nextFrontIndex = replaceExact(
  nextFrontIndex,
  `../runtime/${oldCrmStockFile}`,
  `../runtime/${nextCrmStockFile}`,
  1,
  "front-index.js CrmCompanyStock import",
);
const nextFrontIndexHash = sha256(nextFrontIndex);
fs.writeFileSync(path.join(OUT, "front-index.js"), nextFrontIndex);
checkEsmSyntax(path.join(OUT, "front-index.js"));

const manifest = {
  scope: "sales-orders-inbound-link-20261210",
  builtAtUtc: new Date().toISOString(),
  frontend: {
    salesRuntimeHash,
    oldBwpFilename,
    oldBwpHash: liveBwpHash,
    newBwpFilename: nextBwpFilename,
    newBwpHash: nextBwpHash,
    oldHtmlHash: liveHtmlHash,
    newHtmlHash: nextHtmlHash,
  },
  adminBff: {
    oldContractFile,
    contractFile: nextAdminContractFile,
    contractHash: nextAdminContractHash,
    oldIndexHash: liveAdminIndexHash,
    newIndexHash: nextAdminIndexHash,
  },
  frontBackend: {
    oldContractFile,
    contractFile: nextFrontContractFile,
    contractHash: nextFrontContractHash,
    oldCrmStockFile,
    crmStockFile: nextCrmStockFile,
    oldCrmStockHash: liveCrmStockHash,
    newCrmStockHash: nextCrmStockHash,
    oldIndexHash: liveFrontIndexHash,
    newIndexHash: nextFrontIndexHash,
  },
};
fs.writeFileSync(
  path.join(OUT, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
console.log("ALL_ARTIFACTS_BUILT_AND_SYNTAX_VERIFIED");
console.log(JSON.stringify(manifest, null, 2));
