#!/usr/bin/env node
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import esbuild from "esbuild";

const REPO = "/home/ubuntu/51dianzi-platform--manager";
const BASELINE = "/tmp/sales-inbound-link-release-20261210";
const OUT = "/tmp/sales-compact-jump-release-20261210";
const DEPLOY_DIR = path.join(REPO, "deploy/sales-orders-compact-jump-20261210");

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
// 2. Patch live BusinessWorkbenchPage bundle (Sales V2 + Inbound ?slipNo= jump)
// ---------------------------------------------------------------------------
const baseManifest = JSON.parse(
  fs.readFileSync(path.join(BASELINE, "manifest.json"), "utf8"),
);
const oldBwpFilename = baseManifest.frontend.newBwpFilename;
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

// Surgical InboundManagement ?slipNo= URL query support (filter + auto-open detail + cleanup on reset)
nextBwp = replaceExact(
  nextBwp,
  `buyerDefaultInitialized = (0, d.useRef)(!1),
                [filterInput, setFilterInput] = (0, d.useState)(ur()),
                [filters, setFilters] = (0, d.useState)(ur()),`,
  `buyerDefaultInitialized = (0, d.useRef)(!1),
                __i2_readUrlSlipNo = () => {
                  try {
                    return typeof window !== "undefined"
                      ? (new URLSearchParams(window.location.search).get("slipNo") || "").trim()
                      : "";
                  } catch {
                    return "";
                  }
                },
                __i2_initSlipNo = __i2_readUrlSlipNo(),
                __i2_autoOpenedSlipRef = (0, d.useRef)(null),
                [filterInput, setFilterInput] = (0, d.useState)(() => ({
                  ...ur(),
                  ...(__i2_initSlipNo ? { slipNo: __i2_initSlipNo } : {}),
                })),
                [filters, setFilters] = (0, d.useState)(() => ({
                  ...ur(),
                  ...(__i2_initSlipNo ? { slipNo: __i2_initSlipNo } : {}),
                })),`,
  1,
  "inbound.urlSlipNo.init",
);

nextBwp = replaceExact(
  nextBwp,
  `safePage = Math.min(page, totalPages),
                pageRows = list.slice((safePage - 1) * sr, safePage * sr),`,
  `safePage = Math.min(page, totalPages),
                pageRows = list.slice((safePage - 1) * sr, safePage * sr);
              (0, d.useEffect)(() => {
                const slip = __i2_readUrlSlipNo();
                if (!slip || __i2_autoOpenedSlipRef.current === slip || !list.length) return;
                const matched = list.find((row) => row.slipNo === slip);
                if (matched) {
                  __i2_autoOpenedSlipRef.current = slip;
                  setDetailRow(matched);
                }
              }, [list]);
              const `,
  1,
  "inbound.urlSlipNo.autoOpen",
);

nextBwp = replaceExact(
  nextBwp,
  `resetFilters = () => {
                  (setFilterInput(ur()),
                    setFilters(ur()),
                    setShowAdvancedFilters(!1),
                    setPage(1));
                },`,
  `resetFilters = () => {
                  (setFilterInput(ur()),
                    setFilters(ur()),
                    setShowAdvancedFilters(!1),
                    setPage(1));
                  try {
                    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("slipNo")) {
                      const u = new URL(window.location.href);
                      u.searchParams.delete("slipNo");
                      window.history.replaceState({}, "", u.pathname + u.search + u.hash);
                    }
                  } catch {}
                },`,
  1,
  "inbound.urlSlipNo.reset",
);

const nextBwpHash = sha256(nextBwp);
const nextBwpFilename = `BusinessWorkbenchPage-sales-compact-20261210-${nextBwpHash.slice(0, 24)}.js`;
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

const manifest = {
  scope: "sales-orders-compact-jump-20261210",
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
};
fs.writeFileSync(
  path.join(OUT, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
console.log("ALL_FRONTEND_ARTIFACTS_BUILT_AND_SYNTAX_VERIFIED");
console.log(JSON.stringify(manifest, null, 2));
