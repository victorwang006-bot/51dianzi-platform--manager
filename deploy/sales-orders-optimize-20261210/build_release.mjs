#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import esbuild from "esbuild";

const REPO = "/home/ubuntu/51dianzi-platform--manager";
const BASELINE = "/tmp/live-baseline-20261210";
const DEPLOY_DIR = path.join(REPO, "deploy/sales-orders-optimize-20261210");
const OUT = "/tmp/sales-opt-release-20261210";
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

// Strip imports + `const trpc = typedTrpc as any;` from BusinessSalesOrdersPage.tsx
const pageMarker = "function __sv2_Input(";
const pageBodyIdx = pageSrc.indexOf(pageMarker);
assert(pageBodyIdx > 0, "Cannot find __sv2_Input in BusinessSalesOrdersPage.tsx");
let cleanPage = pageSrc.slice(pageBodyIdx);

// Replace host bindings with __sv2_-prefixed aliases so zero top-level collisions occur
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

// Inject <style>{__sv2_css}</style> into __sv2_Page root and __sv2_Editor dialog content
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

// Verify sales_v2.runtime.js parses cleanly as ESM
execFileSync("node", ["--input-type=module", "--check"], {
  input: salesRuntimeCode,
  stdio: ["pipe", "pipe", "pipe"],
});

// ---------------------------------------------------------------------------
// 2. Patch live BusinessWorkbenchPage bundle surgically
// ---------------------------------------------------------------------------
const liveBwpPath = path.join(
  BASELINE,
  "assets/BusinessWorkbenchPage-inbound-fix-0921daaa9928ff9857aa946f.js",
);
const liveBwp = fs.readFileSync(liveBwpPath, "utf8");
const liveBwpHash = sha256(liveBwp);
let nextBwp = liveBwp;

// 2a. Patch Ww (CustomerCreateForm): accept initialName + showSaveAndContinue + emit name in onSaved
nextBwp = replaceExact(
  nextBwp,
  "function Ww({onCollapse:s,onDiscarded:t,onSaved:n,onStateChange:a,onIdentityInvalidated:r,draftIdentity:l}){",
  "function Ww({onCollapse:s,onDiscarded:t,onSaved:n,onStateChange:a,onIdentityInvalidated:r,draftIdentity:l,initialName:__initName,showSaveAndContinue:__showCont=!0}){",
  1,
  "Ww signature",
);
nextBwp = replaceExact(
  nextBwp,
  'c.useEffect(()=>{!x||k.assignedUserId||be(xe=>xe.assignedUserId?xe:{...xe,assignedUserId:x})},[x,k.assignedUserId,be])',
  'c.useEffect(()=>{!x||k.assignedUserId||be(xe=>xe.assignedUserId?xe:{...xe,assignedUserId:x})},[x,k.assignedUserId,be]),c.useEffect(()=>{const xe=__initName?.trim();!xe||k.name.trim()||be(je=>je.name.trim()?je:{...je,name:xe})},[__initName,k.name,be])',
  1,
  "Ww initialName effect",
);
nextBwp = replaceExact(
  nextBwp,
  "P(),n({id:Number(Pe.id),mode:xe})",
  "P(),n({id:Number(Pe.id),name:k.name.trim(),mode:xe})",
  1,
  "Ww onSaved name",
);
nextBwp = replaceExact(
  nextBwp,
  'e.jsx(te,{"data-loc":"client/src/business/platform/client/src/components/customers/CustomerCreateForm.tsx:290",type:"button",size:"sm",variant:"outline",className:sd,disabled:Q,onClick:()=>void L("continue"),children:"保存并继续"})',
  '__showCont&&e.jsx(te,{"data-loc":"client/src/business/platform/client/src/components/customers/CustomerCreateForm.tsx:290",type:"button",size:"sm",variant:"outline",className:sd,disabled:Q,onClick:()=>void L("continue"),children:"保存并继续"})',
  1,
  "Ww showSaveAndContinue",
);

// 2b. Patch SalesCustomerPicker (`go`) in BOTH __cs_crm_sN_get and __cs_crm_GB_get
nextBwp = replaceExact(
  nextBwp,
  "function go({onSelect:e,enabled:r,customerSearch:n,onCustomerSearchChange:s}){",
  "function go({onSelect:e,enabled:r,customerSearch:n,onCustomerSearchChange:s,onQuickCreate:__qc}){",
  2,
  "SalesCustomerPicker go signature",
);
nextBwp = replaceExact(
  nextBwp,
  'V("button",{type:"button",className:"crm-btn",disabled:!b.trim()||!P||!$||!re,onClick:Y,children:"\\u641C\\u7D22"})',
  'V("button",{type:"button",className:"crm-btn",disabled:!b.trim()||!P||!$||!re,onClick:Y,children:"\\u641C\\u7D22"}),__qc?V("button",{type:"button",className:"crm-btn",disabled:!r,onClick:()=>__qc(b.trim()),children:"\\u5F55\\u5165"}):null',
  2,
  "SalesCustomerPicker toolbar quick-create button",
);
nextBwp = replaceExact(
  nextBwp,
  'V("tr",{children:V("td",{colSpan:3,children:"\\u5F53\\u524D\\u8303\\u56F4\\u65E0\\u5339\\u914D\\u5BA2\\u6237"})})',
  'V("tr",{children:Ue("td",{colSpan:3,children:["\\u5F53\\u524D\\u8303\\u56F4\\u65E0\\u5339\\u914D\\u5BA2\\u6237",__qc?[" ",V("button",{type:"button",className:"crm-btn",disabled:!r,onClick:()=>__qc((l||b).trim()),children:"\\u5F55\\u5165\\u5BA2\\u6237"})]:null]})})',
  2,
  "SalesCustomerPicker empty-state quick-create button",
);

// 2c. Replace BOTH /* __sv2_sales_BEGIN ... */ ... /* __sv2_sales_END */ blocks
const sv2BlockRe = /\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g;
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
const nextBwpFilename = `BusinessWorkbenchPage-sales-opt-20261210-${nextBwpHash.slice(0, 24)}.js`;
const nextBwpOutPath = path.join(OUT, nextBwpFilename);
fs.writeFileSync(nextBwpOutPath, nextBwp);
checkEsmSyntax(nextBwpOutPath);

// 2d. Update admin-index.html importmap
const liveHtmlPath = path.join(BASELINE, "admin-index.html");
const liveHtml = fs.readFileSync(liveHtmlPath, "utf8");
const liveHtmlHash = sha256(liveHtml);
const oldAssetUrl = "/assets/BusinessWorkbenchPage-inbound-fix-0921daaa9928ff9857aa946f.js";
const newAssetUrl = `/assets/${nextBwpFilename}`;
assert(liveHtml.includes(oldAssetUrl), "live admin-index.html missing old BWP asset URL");
const nextHtml = liveHtml.split(oldAssetUrl).join(newAssetUrl);
const nextHtmlHash = sha256(nextHtml);
fs.writeFileSync(path.join(OUT, "admin-index.html"), nextHtml);

// ---------------------------------------------------------------------------
// 3. Build Admin BFF & Upstream Front runtime modules + patched dist/index.js
// ---------------------------------------------------------------------------
function patchSalesReviseContract(src, label) {
  let out = src;
  out = replaceExact(
    out,
    'dueDate: __zodZ.string().trim().regex(/^\\d{4}-\\d{2}-\\d{2}$/).nullable().optional(),',
    'orderDate: __zodZ.string().trim().regex(/^\\d{4}-\\d{2}-\\d{2}$/).optional(),\n  dueDate: __zodZ.string().trim().regex(/^\\d{4}-\\d{2}-\\d{2}$/).nullable().optional(),',
    1,
    `${label}: orderDate`,
  );
  if (out.includes('confirmationNote: __zodZ.string().trim().min(1,')) {
    out = out.replace(
      /confirmationNote: __zodZ\.string\(\)\.trim\(\)\.min\(1,[^)]+\)\.max\(500\),/,
      'confirmationNote: __zodZ.string().trim().max(500).default(""),',
    );
  }
  out = replaceExact(
    out,
    'expenses: __zodZ.array(__zodZ.object({ title: __zodZ.string().trim().min(1).max(64), amount: __rvPrice, note: __zodZ.string().trim().max(500).optional() }).strict()).max(30)',
    'expenses: __zodZ.array(__zodZ.object({ title: __zodZ.string().trim().min(1).max(64), amount: __rvPrice, note: __zodZ.string().trim().max(500).optional() }).strict()).max(30),\n  shipmentDates: __zodZ.array(__zodZ.object({ shipmentId: __rvId, shippedAt: __zodZ.string().trim().regex(/^\\d{4}-\\d{2}-\\d{2}$/) }).strict()).max(50).optional()',
    1,
    `${label}: shipmentDates`,
  );
  return out;
}

// 3a. Admin BFF contract + admin/dist/index.js
const liveAdminContract = fs.readFileSync(
  path.join(BASELINE, "runtime/admin-salesRevise.contracts.mjs"),
  "utf8",
);
const nextAdminContract = patchSalesReviseContract(liveAdminContract, "adminContract");
const nextAdminContractHash = sha256(nextAdminContract);
const nextAdminContractFile = `salesRevise.contracts.20261210.${nextAdminContractHash.slice(0, 16)}.runtime.mjs`;
fs.writeFileSync(path.join(OUT, "admin-" + nextAdminContractFile), nextAdminContract);
checkEsmSyntax(path.join(OUT, "admin-" + nextAdminContractFile));

const liveAdminIndex = fs.readFileSync(
  path.join(BASELINE, "server/admin-index.js"),
  "utf8",
);
const liveAdminIndexHash = sha256(liveAdminIndex);
const nextAdminIndex = replaceExact(
  liveAdminIndex,
  '../runtime/salesRevise.contracts.0b01da4023db8b7d894528f49ecd8b41f2d0d81305401909ee01ee1b15d3e7d5.runtime.mjs',
  `../runtime/${nextAdminContractFile}`,
  1,
  "admin-index.js import",
);
const nextAdminIndexHash = sha256(nextAdminIndex);
fs.writeFileSync(path.join(OUT, "admin-index.js"), nextAdminIndex);
checkEsmSyntax(path.join(OUT, "admin-index.js"));

// 3b. Front contract + CrmCompanyStock runtime + front/dist/index.js
const liveFrontContract = fs.readFileSync(
  path.join(BASELINE, "runtime/front-salesRevise.contracts.mjs"),
  "utf8",
);
const nextFrontContract = patchSalesReviseContract(liveFrontContract, "frontContract");
const nextFrontContractHash = sha256(nextFrontContract);
const nextFrontContractFile = `salesRevise.contracts.20261210.${nextFrontContractHash.slice(0, 16)}.runtime.mjs`;
fs.writeFileSync(path.join(OUT, "front-" + nextFrontContractFile), nextFrontContract);
checkEsmSyntax(path.join(OUT, "front-" + nextFrontContractFile));

const liveCrmStock = fs.readFileSync(
  path.join(BASELINE, "runtime/front-CrmCompanyStock.mjs"),
  "utf8",
);
const liveCrmStockHash = sha256(liveCrmStock);
let nextCrmStock = liveCrmStock;

nextCrmStock = replaceExact(
  nextCrmStock,
  './salesRevise.contracts.674fe2071f883022e470d771e0ce4c664a71484b225417fc0ed1187b690732cd.runtime.mjs',
  `./${nextFrontContractFile}`,
  1,
  "CrmCompanyStock contract import",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `  async function bump(tx, scope, id, version, extra = sql\`\`) {
    const result2 = header(await tx.execute(sql\`UPDATE crm_sales_orders SET version = version + 1, updatedAt = \${NOW} \${extra}
      WHERE enterpriseId = \${scope.enterpriseId} AND id = \${id} AND status = 'confirmed' AND version = \${version}\`));
    if (Number(result2.affectedRows) !== 1) throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u5DF2\\u66F4\\u65B0\\uFF0C\\u8BF7\\u5237\\u65B0\\u91CD\\u8BD5" });
  }`,
  `  async function bump(tx, scope, id, version, extra = sql\`\`, options) {
    const statusFilter = options?.allowCompleted ? sql\`status IN ('confirmed', 'completed', 'complete')\` : sql\`status = 'confirmed'\`;
    const result2 = header(await tx.execute(sql\`UPDATE crm_sales_orders SET version = version + 1, updatedAt = \${NOW} \${extra}
      WHERE enterpriseId = \${scope.enterpriseId} AND id = \${id} AND \${statusFilter} AND version = \${version}\`));
    if (Number(result2.affectedRows) !== 1) throw new TRPCError({ code: "CONFLICT", message: "\\u8BA2\\u5355\\u5DF2\\u66F4\\u65B0\\uFF0C\\u8BF7\\u5237\\u65B0\\u91CD\\u8BD5" });
  }`,
  1,
  "CrmCompanyStock bump allowCompleted",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `async function lockConfirmedOrder(tx, scope, orderId, version) {`,
  `async function lockConfirmedOrder(tx, scope, orderId, version, options) {`,
  1,
  "CrmCompanyStock lockConfirmedOrder signature",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `  if (order.status !== "confirmed") throw new TRPCError({ code: "CONFLICT", message: "\\u4EC5\\u5F85\\u4EA4\\u4ED8\\u8BA2\\u5355\\u53EF\\u767B\\u8BB0\\u6536\\u6B3E\\u6216\\u51FA\\u8D27" });`,
  `  const __allowedStatuses = options?.allowCompleted ? ["confirmed", "completed", "complete"] : ["confirmed"];
  if (!__allowedStatuses.includes(String(order.status))) throw new TRPCError({ code: "CONFLICT", message: options?.allowCompleted ? "\\u5DF2\\u53D6\\u6D88\\u8BA2\\u5355\\u4E0D\\u53EF\\u4FEE\\u6539" : "\\u4EC5\\u5F85\\u4EA4\\u4ED8\\u8BA2\\u5355\\u53EF\\u767B\\u8BB0\\u6536\\u6B3E\\u6216\\u51FA\\u8D27" });`,
  1,
  "CrmCompanyStock lockConfirmedOrder allowCompleted",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `      const prelocked = await prelockOrderStockScope(tx, scope, input.id);
      const { access, customer, order } = await deps.lockOrder(tx, scope, input.id);`,
  `      const prelocked = await prelockOrderStockScope(tx, scope, input.id);
      const { access, customer, order } = await deps.lockOrder(tx, scope, input.id, void 0, { allowCompleted: true });`,
  1,
  "reviseSalesOrder2 lockOrder allowCompleted",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `      if (input.customerId !== void 0 && input.customerId !== Number(order.customerId)) {
        if (order.sourceType !== "company_stock") throw new TRPCError({ code: "CONFLICT", message: "\\u9700\\u6C42\\u8F6C\\u5355\\u7684\\u8BA2\\u5355\\u4E0D\\u80FD\\u66F4\\u6362\\u5BA2\\u6237" });
        if (paidAllScaled > ZERO || shippedTotal > 0) throw new TRPCError({ code: "CONFLICT", message: "\\u5DF2\\u6709\\u6536\\u6B3E\\u6216\\u51FA\\u8D27\\u7684\\u8BA2\\u5355\\u4E0D\\u80FD\\u66F4\\u6362\\u5BA2\\u6237" });
        nextCustomer = await deps.accessibleCustomer(tx, scope, access.canManageAll, input.customerId, true);`,
  `      if (input.customerId !== void 0 && input.customerId !== Number(order.customerId)) {
        nextCustomer = await deps.accessibleCustomer(tx, scope, access.canManageAll, input.customerId, true);`,
  1,
  "reviseSalesOrder2 unlock customer change",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `        const oldQty = Number(item.orderedQty), shipped = Number(item.shippedQty ?? 0);
        if (line.orderedQty < shipped) throw new TRPCError({ code: "CONFLICT", message: \`\${item.partNumber} \\u6570\\u91CF\\u4E0D\\u80FD\\u5C11\\u4E8E\\u5DF2\\u51FA\\u8D27 \${shipped}\` });`,
  `        const oldQty = Number(item.orderedQty);`,
  1,
  "reviseSalesOrder2 unlock qty below shipped",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `      if (total < paidAllScaled) throw new TRPCError({ code: "CONFLICT", message: \`\\u8BA2\\u5355\\u91D1\\u989D\\u4E0D\\u80FD\\u4F4E\\u4E8E\\u5DF2\\u6536\\u6B3E \\u00A5\${scaledToDecimal(paidAllScaled)}\` });`,
  `      void paidAllScaled; void shippedTotal;`,
  1,
  "reviseSalesOrder2 unlock total below paid",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `          if (!mine.length) throw new TRPCError({ code: "CONFLICT", message: \`\${row.item.partNumber} \\u7F3A\\u5C11\\u516C\\u53F8\\u6279\\u6B21\\u9884\\u7559\\uFF0C\\u4E0D\\u80FD\\u8C03\\u6574\\u6570\\u91CF\` });`,
  `          if (!mine.length) continue;`,
  1,
  "reviseSalesOrder2 allow qty edit without reservation",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `            if (left > 0) throw new TRPCError({ code: "CONFLICT", message: \`\${row.item.partNumber} \\u53EF\\u91CA\\u653E\\u9884\\u7559\\u4E0D\\u8DB3\` });`,
  `            /* release up to active unconsumed qty cleanly */`,
  1,
  "reviseSalesOrder2 graceful reservation release",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `      if (dateKey(order.dueDate) !== nextDue) diff.push({ field: "dueDate", before: dateKey(order.dueDate), after: nextDue });
      if (String(order.confirmationNote ?? "") !== input.confirmationNote) diff.push({ field: "confirmationNote", before: order.confirmationNote ?? "", after: input.confirmationNote });
      if (!diff.length) throw new TRPCError({ code: "BAD_REQUEST", message: "\\u6CA1\\u6709\\u9700\\u8981\\u4FDD\\u5B58\\u7684\\u4FEE\\u6539" });
      await bump(tx, scope, input.id, input.version, sql\`, totalAmount = \${totalAmount}, salesExpenses = \${expenseAmount}, salesTaxMode = \${nextMode},
        dueDate = \${nextDue}, confirmationNote = \${input.confirmationNote}, customerId = \${Number(nextCustomer.id)}, customerName = \${nextCustomer.name}\`);`,
  `      const replaceDateKeepingTime = (original, nextDate) => {
        let timePart = "00:00:00";
        if (original instanceof Date) {
          const p = (n) => String(n).padStart(2, "0");
          timePart = \`\${p(original.getHours())}:\${p(original.getMinutes())}:\${p(original.getSeconds())}\`;
        } else if (typeof original === "string") {
          const m = original.match(/[T ](\\d{2}:\\d{2}:\\d{2})/);
          if (m) timePart = m[1];
        }
        return \`\${nextDate} \${timePart}\`;
      };
      if (dateKey(order.dueDate) !== nextDue) diff.push({ field: "dueDate", before: dateKey(order.dueDate), after: nextDue });
      let createdAtSql = sql\`\`;
      const prevOrderDate = dateKey(order.createdAt);
      if (input.orderDate && input.orderDate !== prevOrderDate) {
        createdAtSql = sql\`, createdAt = \${replaceDateKeepingTime(order.createdAt, input.orderDate)}\`;
        diff.push({ field: "orderDate", before: prevOrderDate, after: input.orderDate });
      }
      if (input.shipmentDates?.length) {
        const existingShipments = rows(await tx.execute(sql\`SELECT id, createdAt FROM crm_sales_order_shipments WHERE enterpriseId = \${scope.enterpriseId} AND orderId = \${input.id} ORDER BY id ASC\`));
        const byId = new Map(existingShipments.map((s) => [Number(s.id), s]));
        for (const sd of input.shipmentDates) {
          const match = byId.get(sd.shipmentId);
          if (!match) continue;
          const prevShipDate = dateKey(match.createdAt);
          if (prevShipDate !== sd.shippedAt) {
            await tx.execute(sql\`UPDATE crm_sales_order_shipments SET createdAt = \${replaceDateKeepingTime(match.createdAt, sd.shippedAt)} WHERE enterpriseId = \${scope.enterpriseId} AND orderId = \${input.id} AND id = \${sd.shipmentId}\`);
            diff.push({ field: "shipmentDate", shipmentId: sd.shipmentId, before: prevShipDate, after: sd.shippedAt });
          }
        }
      }
      if (String(order.confirmationNote ?? "") !== input.confirmationNote) diff.push({ field: "confirmationNote", before: order.confirmationNote ?? "", after: input.confirmationNote });
      if (!diff.length) throw new TRPCError({ code: "BAD_REQUEST", message: "\\u6CA1\\u6709\\u9700\\u8981\\u4FDD\\u5B58\\u7684\\u4FEE\\u6539" });
      await bump(tx, scope, input.id, input.version, sql\`, totalAmount = \${totalAmount}, salesExpenses = \${expenseAmount}, salesTaxMode = \${nextMode},
        dueDate = \${nextDue}, confirmationNote = \${input.confirmationNote}, customerId = \${Number(nextCustomer.id)}, customerName = \${nextCustomer.name}\${createdAtSql}\`, { allowCompleted: true });`,
  1,
  "reviseSalesOrder2 orderDate + shipmentDates + bump allowCompleted",
);
nextCrmStock = replaceExact(
  nextCrmStock,
  `      const labels = { customer: "\\u5BA2\\u6237", salesTaxMode: "\\u542B\\u7A0E\\u53E3\\u5F84", qty: "\\u6570\\u91CF", unitPrice: "\\u5355\\u4EF7", totalAmount: "\\u8BA2\\u5355\\u91D1\\u989D", expenses: "\\u9500\\u552E\\u8D39\\u7528", dueDate: "\\u4EA4\\u4ED8\\u65E5\\u671F", confirmationNote: "\\u786E\\u8BA4\\u8BF4\\u660E", reserved: "\\u9884\\u7559" };
      const summary = diff.filter((d) => d.field !== "reserved" && d.field !== "confirmationNote").map((d) => \`\${d.partNumber ? d.partNumber + " " : ""}\${labels[d.field]} \${d.before ?? "\\u2014"}\\u2192\${d.after ?? "\\u2014"}\`).join("\\uFF1B");
      await deps.insertAudit(tx, {
        ...scope,
        customerId: Number(nextCustomer.id),
        orderId: input.id,
        action: "revised",
        note: \`\\u4FEE\\u6539\\u539F\\u56E0\\uFF1A\${input.reason}\${summary ? "\\uFF1B" + summary : ""}\`.slice(0, 500),`,
  `      const labels = { customer: "\\u5BA2\\u6237", orderDate: "\\u4E0B\\u5355\\u65E5\\u671F", dueDate: "\\u7EA6\\u5B9A\\u4EA4\\u4ED8", salesTaxMode: "\\u9500\\u552E\\u53E3\\u5F84", qty: "\\u6570\\u91CF", unitPrice: "\\u5355\\u4EF7", shipmentDate: "\\u51FA\\u8D27\\u65F6\\u95F4", totalAmount: "\\u8BA2\\u5355\\u91D1\\u989D", expenses: "\\u9500\\u552E\\u8D39\\u7528", confirmationNote: "\\u786E\\u8BA4\\u8BF4\\u660E", reserved: "\\u9884\\u7559" };
      const taxLabel = (v) => v === "tax_included" ? "\\u542B\\u7A0E" : v === "tax_excluded" ? "\\u672A\\u7A0E" : "\\u2014";
      const hasLineDiff = diff.some((d) => d.field === "qty" || d.field === "unitPrice");
      const summary = diff
        .filter((d) => d.field !== "reserved" && !(hasLineDiff && d.field === "totalAmount"))
        .map((d) => {
          const b = d.field === "salesTaxMode" ? taxLabel(d.before) : (d.before ?? "\\u2014");
          const a = d.field === "salesTaxMode" ? taxLabel(d.after) : (d.after ?? "\\u2014");
          return \`\${d.partNumber ? d.partNumber + " " : ""}\${labels[d.field] ?? d.field}\\uFF1A\${b} \\u2192 \${a}\`;
        })
        .join("\\uFF1B");
      await deps.insertAudit(tx, {
        ...scope,
        customerId: Number(nextCustomer.id),
        orderId: input.id,
        action: "revised",
        note: \`\${summary ? summary + "\\uFF1B" : ""}\\u539F\\u56E0\\uFF1A\${input.reason}\`.slice(0, 500),`,
  1,
  "reviseSalesOrder2 concise audit summary",
);

const nextCrmStockHash = sha256(nextCrmStock);
const nextCrmStockFile = `CrmCompanyStock.20261210.${nextCrmStockHash.slice(0, 16)}.runtime.mjs`;
fs.writeFileSync(path.join(OUT, "front-" + nextCrmStockFile), nextCrmStock);
checkEsmSyntax(path.join(OUT, "front-" + nextCrmStockFile));

const liveFrontIndex = fs.readFileSync(
  path.join(BASELINE, "server/front-index.js"),
  "utf8",
);
const liveFrontIndexHash = sha256(liveFrontIndex);
let nextFrontIndex = liveFrontIndex;
nextFrontIndex = replaceExact(
  nextFrontIndex,
  '../runtime/salesRevise.contracts.674fe2071f883022e470d771e0ce4c664a71484b225417fc0ed1187b690732cd.runtime.mjs',
  `../runtime/${nextFrontContractFile}`,
  1,
  "front-index.js contract import",
);
nextFrontIndex = replaceExact(
  nextFrontIndex,
  '../runtime/CrmCompanyStock.45115cda1f6e3fc320803e4550be97abdc8f5fb994e420971bfbe9b63563cf50.runtime.mjs',
  `../runtime/${nextCrmStockFile}`,
  1,
  "front-index.js CrmCompanyStock import",
);
const nextFrontIndexHash = sha256(nextFrontIndex);
fs.writeFileSync(path.join(OUT, "front-index.js"), nextFrontIndex);
checkEsmSyntax(path.join(OUT, "front-index.js"));

const manifest = {
  scope: "sales-orders-optimize-20261210",
  builtAtUtc: new Date().toISOString(),
  frontend: {
    salesRuntimeHash,
    oldBwpFilename: "BusinessWorkbenchPage-inbound-fix-0921daaa9928ff9857aa946f.js",
    oldBwpHash: liveBwpHash,
    newBwpFilename: nextBwpFilename,
    newBwpHash: nextBwpHash,
    oldHtmlHash: liveHtmlHash,
    newHtmlHash: nextHtmlHash,
  },
  adminBff: {
    contractFile: nextAdminContractFile,
    contractHash: nextAdminContractHash,
    oldIndexHash: liveAdminIndexHash,
    newIndexHash: nextAdminIndexHash,
  },
  frontBackend: {
    contractFile: nextFrontContractFile,
    contractHash: nextFrontContractHash,
    crmStockFile: nextCrmStockFile,
    oldCrmStockHash: liveCrmStockHash,
    newCrmStockHash: nextCrmStockHash,
    oldIndexHash: liveFrontIndexHash,
    newIndexHash: nextFrontIndexHash,
  },
};
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("ALL_ARTIFACTS_BUILT_AND_SYNTAX_VERIFIED");
console.log(JSON.stringify(manifest, null, 2));
