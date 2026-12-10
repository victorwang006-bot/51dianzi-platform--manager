#!/usr/bin/env node
/**
 * Release: inbound-inline-paid-summary-20261210
 * Strictly builds on top of live sales-orders-layout-inbound-parity-20261210 baseline:
 *   - Removes standalone `.inbound-statistics` white card above tabs on /workbench/inbound
 *   - Adds live filtered paid summary (`filteredPaidSummary`) computed via BigInt cents from `list`
 *   - Places compact right-aligned `当前已付 ¥xxx` button + breakdown popover inline on the status tabs row
 *   - Leaves BusinessSalesOrdersPage and front/dist/index.js 100% untouched
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const BASELINE_DIR = process.env.R6_BASELINE_DIR || "/tmp/r6-live-baseline";
const OUT_DIR = process.env.R6_OUT_DIR || "/tmp/inbound-inline-paid-summary-20261210";
const RELEASE_DIR = path.dirname(new URL(import.meta.url).pathname);

const EXPECTED_BASE_BWP_NAME = "BusinessWorkbenchPage-sales-layout-20261210-5b0b9eea614030fbeefaa570.js";
const EXPECTED_BASE_BWP_SHA = "5b0b9eea614030fbeefaa570164e7a8c8accde3d589007329e05c0284b97fe66";
const EXPECTED_BASE_HTML_SHA = "8dbe3228495518427e49a820e6375a2cc36c6ff3f2466763860f523db0b509d1";

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function replaceExactOnce(src, needle, replacement, label) {
  const parts = src.split(needle);
  if (parts.length !== 2) {
    throw new Error(`Anchor [${label}] expected 1 occurrence, found ${parts.length - 1}`);
  }
  return parts[0] + replacement + parts[1];
}

const baseBwpPath = path.join(BASELINE_DIR, "assets", EXPECTED_BASE_BWP_NAME);
const baseHtmlPath = path.join(BASELINE_DIR, "index.html");

const baseBwpBuf = fs.readFileSync(baseBwpPath);
const baseHtmlBuf = fs.readFileSync(baseHtmlPath);

const actualBwpSha = sha256(baseBwpBuf);
const actualHtmlSha = sha256(baseHtmlBuf);
if (actualBwpSha !== EXPECTED_BASE_BWP_SHA) {
  throw new Error(`Baseline BWP SHA mismatch: expected ${EXPECTED_BASE_BWP_SHA}, got ${actualBwpSha}`);
}
if (actualHtmlSha !== EXPECTED_BASE_HTML_SHA) {
  throw new Error(`Baseline index.html SHA mismatch: expected ${EXPECTED_BASE_HTML_SHA}, got ${actualHtmlSha}`);
}

let bwp = baseBwpBuf.toString("utf8");

// 1. Append high-specificity inline tab-bar + right-aligned paid summary CSS to __i2_LIST_CSS
const cssNeedle =
  ".inbound-management-page .inbound-statistics>div:empty{display:none}@media(max-width:900px){.inbound-management-page .i2-list-tabs{gap:10px;margin-right:0}}";
const cssAddition =
  ".inbound-management-page .inbound-statistics>div:empty{display:none}" +
  ".aui-page.erp-ui.inbound-management-page .inbound-toolbar-filters>.i2-list-tabs{display:flex!important;align-items:center!important;justify-content:space-between!important;flex-wrap:wrap!important;gap:4px 12px!important;margin:8px 0 0!important;padding:0!important;border-bottom:1px solid #e5e7eb!important}" +
  ".aui-page.erp-ui.inbound-management-page .i2-list-tabs .i2-list-tab-group{display:flex;align-items:center;gap:6px;flex-wrap:wrap}" +
  ".aui-page.erp-ui.inbound-management-page .i2-list-tabs .i2-tabs-paid-wrap{position:relative;margin-left:auto;display:inline-flex;align-items:center;flex-shrink:0}" +
  ".aui-page.erp-ui.inbound-management-page .inbound-toolbar .i2-list-tabs .i2-tabs-paid-wrap>button.i2-tabs-paid-btn{display:inline-flex!important;align-items:baseline!important;gap:6px!important;height:auto!important;min-height:0!important;padding:6px 8px!important;margin:0!important;border:0!important;border-bottom:0!important;border-radius:6px!important;background:transparent!important;box-shadow:none!important;cursor:pointer;line-height:1.4!important;font-size:13px!important;color:#64748b!important;transition:background-color .15s ease}" +
  ".aui-page.erp-ui.inbound-management-page .inbound-toolbar .i2-list-tabs .i2-tabs-paid-wrap>button.i2-tabs-paid-btn:hover{background:#f1f5f9!important}" +
  ".aui-page.erp-ui.inbound-management-page .i2-tabs-paid-wrap>button.i2-tabs-paid-btn>span{font-size:13px!important;font-weight:400!important;color:#64748b!important}" +
  ".aui-page.erp-ui.inbound-management-page .i2-tabs-paid-wrap>button.i2-tabs-paid-btn>strong{font-size:15px!important;font-weight:600!important;color:#185fa5!important;font-variant-numeric:tabular-nums}" +
  ".aui-page.erp-ui.inbound-management-page .i2-tabs-paid-wrap>.i2-tabs-paid-popover{position:absolute!important;top:calc(100% + 6px)!important;right:0!important;left:auto!important;z-index:40;min-width:224px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;box-shadow:0 10px 25px -5px rgba(15,23,42,.12),0 4px 10px -4px rgba(15,23,42,.08);padding:10px 12px;font-size:12px;color:#334155}" +
  ".aui-page.erp-ui.inbound-management-page .i2-tabs-paid-popover>div{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:4px 0}" +
  ".aui-page.erp-ui.inbound-management-page .i2-tabs-paid-popover>div.i2-paid-pop-divider{margin-top:4px;padding-top:6px;border-top:1px solid #f1f5f9;color:#64748b}" +
  ".aui-page.erp-ui.inbound-management-page .i2-tabs-paid-popover strong{font-weight:600;color:#1e293b;font-variant-numeric:tabular-nums}" +
  "@media(max-width:900px){.inbound-management-page .i2-list-tabs{gap:10px;margin-right:0}}";
bwp = replaceExactOnce(bwp, cssNeedle, cssAddition, "i2-list-css");

// 2. Add filteredPaidSummary right after `list = rows,`
const listNeedle = `                list = rows,
                totalPages = Math.max(1, Math.ceil(list.length / sr)),`;
const listReplacement = `                list = rows,
                filteredPaidSummary = (0, d.useMemo)(() => {
                  let totalCents = 0n, inTransitCents = 0n, receivedCents = 0n, cancelledCents = 0n;
                  for (const row of list) {
                    const cents = __i2_scaled(row?.paidAmount ?? "0", 2) ?? 0n;
                    totalCents += cents;
                    if (row.status === "in_transit") inTransitCents += cents;
                    else if (row.status === "received") receivedCents += cents;
                    else if (row.status === "cancelled") cancelledCents += cents;
                  }
                  return { totalCents, inTransitCents, receivedCents, cancelledCents, orderCount: list.length };
                }, [list]),
                totalPages = Math.max(1, Math.ceil(list.length / sr)),`;
bwp = replaceExactOnce(bwp, listNeedle, listReplacement, "filtered-paid-summary");

// 3. Replace `.i2-list-tabs` to include left tab group + right-aligned `当前已付` button & breakdown popover
const tabsNeedle = `                                e("div", { className:"i2-list-tabs", role:"tablist", "aria-label":"入库状态", children:[
                                  ["all","全部"],["in_transit","在途"],["received","已入库"],["cancelled","已作废"],["sold","已售"]
                                ].map(([status,label]) => e("button", {
                                  type:"button",role:"tab",key:status,
                                  "aria-selected": (filters.status || "all") === status,
                                  className: (filters.status || "all") === status ? "on" : "",
                                  onClick:() => { setFilterInput(value => ({...value,status})); setFilters(value => ({...value,status})); setPage(1); setSelectedIds(new Set()); },
                                  children:label + (__i2AllRowsQuery.data ? " " + __i2AllRowsQuery.data.filter(row => status === "all" ? true : status === "sold" ? (row.status !== "cancelled" && Number(row.linkedSalesOrderCount || 0) > 0) : row.status === status).length : "")
                                })) }),`;
const tabsReplacement = `                                r("div", { className:"i2-list-tabs", children:[
                                  e("div", { className:"i2-list-tab-group", role:"tablist", "aria-label":"入库状态", children:[
                                    ["all","全部"],["in_transit","在途"],["received","已入库"],["cancelled","已作废"],["sold","已售"]
                                  ].map(([status,label]) => e("button", {
                                    type:"button",role:"tab",key:status,
                                    "aria-selected": (filters.status || "all") === status,
                                    className: (filters.status || "all") === status ? "on" : "",
                                    onClick:() => { setFilterInput(value => ({...value,status})); setFilters(value => ({...value,status})); setPage(1); setSelectedIds(new Set()); },
                                    children:label + (__i2AllRowsQuery.data ? " " + __i2AllRowsQuery.data.filter(row => status === "all" ? true : status === "sold" ? (row.status !== "cancelled" && Number(row.linkedSalesOrderCount || 0) > 0) : row.status === status).length : "")
                                  })) }),
                                  r("div", { ref: paymentOverviewWrapRef, className:"i2-tabs-paid-wrap", children:[
                                    r("button", {
                                      ref: paymentOverviewTriggerRef,
                                      type: "button",
                                      className: "i2-tabs-paid-btn",
                                      "aria-haspopup": "dialog",
                                      "aria-controls": "inbound-payment-overview",
                                      "aria-expanded": paymentOverviewOpen,
                                      onClick: () => setPaymentOverviewOpen((value) => !value),
                                      children: [
                                        e("span", { children: "当前已付" }),
                                        e("strong", { children: isLoading ? "—" : __i2_money(filteredPaidSummary.totalCents) }),
                                      ],
                                    }),
                                    paymentOverviewOpen && r("div", {
                                      ref: paymentOverviewPopoverRef,
                                      id: "inbound-payment-overview",
                                      className: "inbound-overview-popover i2-tabs-paid-popover",
                                      role: "dialog",
                                      "aria-label": "当前筛选已付款项明细",
                                      tabIndex: -1,
                                      children: [
                                        r("div", { children: [e("span", { children: "当前筛选" }), e("strong", { children: \`\${filteredPaidSummary.orderCount} 单\` })] }),
                                        r("div", { children: [e("span", { children: "在途已付" }), e("strong", { children: __i2_money(filteredPaidSummary.inTransitCents) })] }),
                                        r("div", { children: [e("span", { children: "已入库已付" }), e("strong", { children: __i2_money(filteredPaidSummary.receivedCents) })] }),
                                        filteredPaidSummary.cancelledCents > 0n && r("div", { children: [e("span", { children: "作废待退款" }), e("strong", { children: __i2_money(filteredPaidSummary.cancelledCents) })] }),
                                        r("div", { className: "i2-paid-pop-divider", children: [e("span", { children: "全库累计已付" }), e("strong", { children: overview ? \`¥\${re(overview.totalPaidAmount)}\` : "—" })] }),
                                      ],
                                    }),
                                  ] }),
                                ] }),`;
bwp = replaceExactOnce(bwp, tabsNeedle, tabsReplacement, "i2-list-tabs-inline-paid");

// 4. Remove standalone `.inbound-statistics` card block completely
const statsStart = `                    r("div", {
                      className: "inbound-statistics",
                      "aria-label": "\\u91C7\\u8D2D\\u7EDF\\u8BA1",`;
const statsEnd = `                        e("style", { children: ".inbound-management-page .inbound-statistics::after{content:none!important;display:none!important}" }),
                      ],
                    }),`;
const idxStart = bwp.indexOf(statsStart);
if (idxStart < 0) throw new Error("Anchor [inbound-statistics start] not found");
const idxEnd = bwp.indexOf(statsEnd, idxStart);
if (idxEnd < 0) throw new Error("Anchor [inbound-statistics end] not found");
const statsSlice = bwp.slice(idxStart, idxEnd + statsEnd.length);
if (statsSlice.length > 6000) {
  throw new Error(`Unexpectedly large inbound-statistics block: ${statsSlice.length} bytes`);
}
bwp = bwp.slice(0, idxStart) + bwp.slice(idxEnd + statsEnd.length);

// Compute output hash and filename
const newBwpBuf = Buffer.from(bwp, "utf8");
const newBwpSha = sha256(newBwpBuf);
const newBwpName = `BusinessWorkbenchPage-inbound-paid-inline-20261210-${newBwpSha.slice(0, 24)}.js`;

let html = baseHtmlBuf.toString("utf8");
const htmlCount = html.split(EXPECTED_BASE_BWP_NAME).length - 1;
if (htmlCount !== 68) {
  throw new Error(`Expected 68 occurrences of ${EXPECTED_BASE_BWP_NAME} in index.html, found ${htmlCount}`);
}
html = html.replaceAll(EXPECTED_BASE_BWP_NAME, newBwpName);
const newHtmlBuf = Buffer.from(html, "utf8");
const newHtmlSha = sha256(newHtmlBuf);

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, newBwpName), newBwpBuf);
fs.writeFileSync(path.join(OUT_DIR, "admin-index.html"), newHtmlBuf);

const manifest = {
  releaseId: "inbound-inline-paid-summary-20261210",
  builtAt: new Date().toISOString(),
  baseline: {
    adminHtmlSha256: EXPECTED_BASE_HTML_SHA,
    adminBwpFile: EXPECTED_BASE_BWP_NAME,
    adminBwpSha256: EXPECTED_BASE_BWP_SHA,
  },
  artifacts: {
    adminBwpFile: newBwpName,
    adminBwpSha256: newBwpSha,
    adminBwpBytes: newBwpBuf.length,
    adminHtmlSha256: newHtmlSha,
    adminHtmlBytes: newHtmlBuf.length,
  },
};

fs.writeFileSync(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
fs.writeFileSync(path.join(RELEASE_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

console.log("BUILD_OK:", JSON.stringify(manifest, null, 2));
