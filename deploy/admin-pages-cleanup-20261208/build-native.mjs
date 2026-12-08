#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASELINE_DIR = "/tmp/live-baseline-20261208-admin-cleanup";
const BWP_DIR = "/tmp/candidate-customer-batch-select-20261208/assets";
const OUT_DIR = "/tmp/candidate-admin-pages-cleanup-20261208";
const SUBDIR = "assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f";

function sha256(bufOrStr) {
  return crypto.createHash("sha256").update(bufOrStr).digest("hex");
}

function replaceExactOnce(src, from, to, label) {
  const first = src.indexOf(from);
  if (first < 0) throw new Error(`Anchor not found (${label})`);
  if (src.indexOf(from, first + 1) >= 0) throw new Error(`Anchor not unique (${label})`);
  const out = src.slice(0, first) + to + src.slice(first + from.length);
  if (to.length > 0) {
    const inv = out.indexOf(to);
    if (inv !== first || out.indexOf(to, inv + 1) >= 0) {
      throw new Error(`Inverse verify failed (${label})`);
    }
  }
  const restored = out.slice(0, first) + from + out.slice(first + to.length);
  if (restored !== src) throw new Error(`Byte inverse mismatch (${label})`);
  return out;
}

function replaceAllExact(src, from, to, expectedCount, label) {
  const parts = src.split(from);
  const count = parts.length - 1;
  if (count !== expectedCount) {
    throw new Error(`Expected ${expectedCount} occurrences for ${label}, got ${count}`);
  }
  return parts.join(to);
}

const cssBlocksToVerify = [];
function registerCss(name, css) {
  cssBlocksToVerify.push({ name, css });
  return JSON.stringify(css);
}

// 1. Orders.tsx
function patchOrders(src) {
  const css = `
.admin-workspace-shell__main:has(> .orders-list-page) { padding-top: 8px; }
.admin-workspace-shell__main:has(> .orders-list-page) > [data-admin-navigation="current-location"] { margin-bottom: 10px; }
.orders-list-page { display: flex; flex-direction: column; gap: 10px; padding: 0; min-width: 0; }
.orders-list-page > * { margin-block: 0 !important; min-width: 0; }
.orders-topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 18px; padding: 10px 14px; background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 10px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03); }
.orders-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 0; font-size: 13px; line-height: 1.4; min-width: 0; }
.orders-stat { display: inline-flex; align-items: baseline; gap: 6px; white-space: nowrap; padding-right: 16px; margin-right: 16px; border-right: 1px solid #e2e8f0; }
.orders-stat:last-child { padding-right: 0; margin-right: 0; border-right: 0; }
.orders-stat__label { color: #64748b; font-size: 13px; }
.orders-stat__value { color: #0f172a; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
.orders-stat__detail { color: #94a3b8; font-size: 12px; }
.orders-toolbar-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: 1 1 320px; justify-content: flex-end; min-width: 0; }
.orders-search-input { width: 260px; max-width: 100%; flex: 0 1 260px; height: 32px; font-size: 13px; }
.orders-btn { height: 32px; padding-inline: 12px; gap: 5px; flex-shrink: 0; }
.orders-status-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 10px; }
.orders-status-pill { display: inline-flex; align-items: center; gap: 5px; padding: 4px 11px; border-radius: 999px; border: 1px solid #e2e8f0; background: #fff; color: #475569; font-size: 12.5px; line-height: 1.3; cursor: pointer; transition: all 0.15s ease; }
.orders-status-pill:hover { border-color: #2563eb; color: #1d4ed8; }
.orders-status-pill--active { border-color: #2563eb; background: #eff6ff; color: #1d4ed8; font-weight: 500; }
.orders-status-pill__count { font-weight: 600; font-variant-numeric: tabular-nums; }
.orders-table-card { padding-block: 0 !important; gap: 0 !important; overflow: hidden; border-radius: 10px; }
@media (max-width: 900px) { .orders-toolbar-actions { justify-content: flex-start; flex-basis: 100%; } .orders-search-input { flex: 1 1 200px; width: auto; } }
`.trim();
  const cssLit = registerCss("Orders", css);

  const startMarker = 's.jsxs("div",{"data-admin-page-family":"platform-orders-list","data-loc":"client/src/pages/Orders.tsx:90",';
  const endMarker = 's.jsx(d,{"data-loc":"client/src/pages/Orders.tsx:140",children:s.jsx(i,{"data-loc":"client/src/pages/Orders.tsx:141",className:"p-0",';
  const sIdx = src.indexOf(startMarker);
  const eIdx = src.indexOf(endMarker);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) throw new Error("Orders slice anchors missing");
  const oldTop = src.slice(sIdx, eIdx + endMarker.length);

  const newTop =
    's.jsxs("div",{"data-admin-page-family":"platform-orders-list","data-loc":"client/src/pages/Orders.tsx:90",className:"orders-list-page","data-admin-list-page":"true",children:[' +
    's.jsx("h1",{className:"sr-only",children:"平台订单"}),' +
    's.jsxs("div",{className:"orders-topbar","data-admin-filterbar":"primary",children:[' +
      's.jsxs("div",{className:"orders-stats","aria-label":"订单统计摘要","data-admin-header-region":"summary",children:[' +
        's.jsxs("div",{className:"orders-stat",children:[s.jsx("span",{className:"orders-stat__label",children:"订单总数"}),s.jsx("strong",{className:"orders-stat__value",children:g?.totalOrders??"—"}),s.jsxs("span",{className:"orders-stat__detail",children:["今日 ",g?.todayOrders??"—"]})]}),' +
        's.jsxs("div",{className:"orders-stat",title:"含取消、退款订单；非实收金额",children:[s.jsx("span",{className:"orders-stat__label",children:"订单总额"}),s.jsx("strong",{className:"orders-stat__value",children:g?m(g.grossAmount):"—"})]}),' +
        's.jsxs("div",{className:"orders-stat",children:[s.jsx("span",{className:"orders-stat__label",children:"近7日订单"}),s.jsx("strong",{className:"orders-stat__value",children:g?.sevenDayOrders??"—"})]}),' +
        's.jsxs("div",{className:"orders-stat",children:[s.jsx("span",{className:"orders-stat__label",children:"交易用户"}),s.jsx("strong",{className:"orders-stat__value",children:g?.buyerCount??"—"}),s.jsxs("span",{className:"orders-stat__detail",children:["供应商 ",g?.sellerCount??"—"," 家"]})]})' +
      ']}),' +
      's.jsxs("div",{className:"orders-toolbar-actions",children:[' +
        's.jsx(Z,{className:"orders-search-input",value:t,onChange:e=>r(e.target.value),onKeyDown:e=>e.key==="Enter"&&I(),placeholder:"订单号、买家、供应商、收货人或手机号"}),' +
        's.jsxs(p,{size:"sm",className:"orders-btn",onClick:I,children:[s.jsx(ts,{className:"h-4 w-4"}),"搜索"]}),' +
        '(D||j!=="all")&&s.jsx(p,{size:"sm",variant:"ghost",className:"orders-btn",onClick:()=>{r(""),L(""),b("all"),l(1)},children:"重置筛选"}),' +
        's.jsxs(p,{size:"sm",variant:"outline",className:"orders-btn","data-admin-list-actions":"true",onClick:()=>void Promise.all([o.refetch(),N.refetch()]),disabled:T,children:[s.jsx(ss,{className:`h-4 w-4 ${T?"animate-spin":""}`}),"刷新"]})' +
      ']})' +
    ']}),' +
    's.jsxs("div",{className:"orders-status-bar","data-admin-header-region":"status",children:[' +
      's.jsx("button",{type:"button",className:`orders-status-pill ${j==="all"?"orders-status-pill--active":""}`,onClick:()=>{b("all"),l(1)},children:"全部状态"}),' +
      'Object.entries(S).map(([e,h])=>s.jsxs("button",{type:"button",className:`orders-status-pill ${j===e?"orders-status-pill--active":""}`,onClick:()=>{b(e),l(1)},children:[h.label," ",s.jsx("span",{className:"orders-status-pill__count",children:g?.statusCounts[e]??"—"})]},e)),' +
      'N.error&&s.jsxs("span",{className:"text-xs text-destructive",children:["统计暂不可用：",N.error.message]})' +
    ']}),' +
    's.jsx(d,{"data-loc":"client/src/pages/Orders.tsx:140",className:"orders-table-card py-0 gap-0 overflow-hidden",children:s.jsx(i,{"data-loc":"client/src/pages/Orders.tsx:141",className:"p-0",';

  let out = replaceExactOnce(src, oldTop, newTop, "Orders-topbar");
  out = replaceExactOnce(
    out,
    'children:"下一页"})]})]})]})})',
    `children:"下一页"})]})]}),s.jsx("style",{children:${cssLit}})]})})`,
    "Orders-style",
  );
  return out;
}

// 2. Materials.tsx
function patchMaterials(src) {
  const css = `
.admin-workspace-shell__main:has(> .materials-list-page) { padding-top: 8px; }
.admin-workspace-shell__main:has(> .materials-list-page) > [data-admin-navigation="current-location"] { margin-bottom: 10px; }
.materials-list-page { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.materials-topbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 14px; background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 10px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03); margin-bottom: 0 !important; }
.materials-search-group { display: flex; align-items: center; gap: 8px; flex: 1 1 260px; max-width: 380px; min-width: 0; }
.materials-search-input { height: 32px; font-size: 13px; flex: 1 1 auto; min-width: 0; }
.materials-btn { height: 32px; padding-inline: 12px; gap: 5px; flex-shrink: 0; }
.materials-create-btn { height: 32px; padding-inline: 12px; gap: 4px; margin-left: auto; flex-shrink: 0; }
@media (max-width: 768px) { .materials-search-group { max-width: none; flex-basis: 100%; } .materials-create-btn { margin-left: 0; } }
`.trim();
  const cssLit = registerCss("Materials", css);

  const startMarker = 'e.jsxs(ce,{"data-loc":"client/src/pages/Materials.tsx:654",children:[e.jsx(se,{"data-loc":"client/src/pages/Materials.tsx:655",';
  const endMarker = 'e.jsx(h,{"data-loc":"client/src/pages/Materials.tsx:695",value:"obsolete",children:"已停产"})]})]})]}),';
  const sIdx = src.indexOf(startMarker);
  const eIdx = src.indexOf(endMarker);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) throw new Error("Materials slice anchors missing");
  const oldTop = src.slice(sIdx, eIdx + endMarker.length);

  const newTop =
    'e.jsxs(ce,{"data-loc":"client/src/pages/Materials.tsx:654",children:[e.jsxs("div",{className:"materials-list-page",children:[' +
    'e.jsx("h1",{className:"sr-only",children:"物料数据库"}),' +
    'e.jsxs("div",{className:"materials-topbar aui-filterbar",children:[' +
      'e.jsxs("div",{className:"materials-search-group",children:[' +
        'e.jsx(u,{value:r,onChange:s=>w(s.target.value),onKeyDown:s=>s.key==="Enter"&&O(),placeholder:"搜索型号 / 名称 / 物料编号 / 品牌",className:"materials-search-input"}),' +
        'e.jsxs(g,{variant:"outline",size:"sm",className:"materials-btn",onClick:O,children:[e.jsx(_,{className:"h-4 w-4"}),"搜索"]})' +
      ']}),' +
      'e.jsxs(K,{value:M,onValueChange:s=>{b(s),n(1)},children:[e.jsx(R,{className:"w-full sm:w-36 h-8",children:e.jsx(L,{placeholder:"全部分类"})}),e.jsxs(B,{children:[e.jsx(h,{value:"all",children:"全部分类"}),(P??[]).map(s=>e.jsx(h,{value:s,children:s},s))]})]}),' +
      'e.jsxs(K,{value:c,onValueChange:s=>{f(s),n(1)},children:[e.jsx(R,{className:"w-full sm:w-36 h-8",children:e.jsx(L,{placeholder:"全部生命周期"})}),e.jsxs(B,{children:[e.jsx(h,{value:"all",children:"全部生命周期"}),e.jsx(h,{value:"active",children:"量产"}),e.jsx(h,{value:"nrnd",children:"不推荐新设计"}),e.jsx(h,{value:"eol",children:"停产通知"}),e.jsx(h,{value:"obsolete",children:"已停产"})]})]}),' +
      'e.jsxs(g,{size:"sm",className:"materials-create-btn",onClick:Y,children:[e.jsx(q,{className:"h-4 w-4"}),"新增物料"]})' +
    ']}),';

  let out = replaceExactOnce(src, oldTop, newTop, "Materials-topbar");
  out = replaceExactOnce(
    out,
    'message:"暂无物料数据，点击右上角新增物料"',
    'message:"暂无物料数据"',
    "Materials-empty",
  );
  out = replaceExactOnce(
    out,
    'e.jsxs("div",{"data-loc":"client/src/pages/Materials.tsx:707",className:"text-center space-y-1",children:[e.jsx("p",{"data-loc":"client/src/pages/Materials.tsx:708",className:"text-sm font-medium text-foreground",children:"输入型号 / 名称 / 物料编号 / 品牌进行搜索"}),e.jsx("p",{"data-loc":"client/src/pages/Materials.tsx:709",className:"text-xs text-muted-foreground",children:"或选择分类、生命周期筛选查看物料数据"})]})',
    'e.jsx("p",{className:"text-sm text-muted-foreground",children:"输入关键词或选择筛选条件查询物料"})',
    "Materials-initial-prompt",
  );
  out = replaceExactOnce(
    out,
    'children:"显示全部物料"})]})}),e.jsx(ye,{"data-loc":"client/src/pages/Materials.tsx:827"',
    `children:"显示全部物料"})]})}),e.jsx("style",{children:${cssLit}})]}),e.jsx(ye,{"data-loc":"client/src/pages/Materials.tsx:827"`,
    "Materials-close-wrapper-and-style",
  );
  return out;
}

// 3. Reviews.tsx
function patchReviews(src) {
  const css = `
.admin-workspace-shell__main:has(> .reviews-list-page) { padding-top: 8px; }
.admin-workspace-shell__main:has(> .reviews-list-page) > [data-admin-navigation="current-location"] { margin-bottom: 10px; }
.reviews-list-page { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.reviews-list-page > * { margin-block: 0 !important; min-width: 0; }
.reviews-topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; padding: 10px 14px; background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 10px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03); }
.reviews-status-pills { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.reviews-status-pill { display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; border-radius: 999px; border: 1px solid #e2e8f0; background: #fff; color: #475569; font-size: 13px; line-height: 1.3; cursor: pointer; transition: all 0.15s ease; }
.reviews-status-pill:hover { border-color: #2563eb; color: #1d4ed8; }
.reviews-status-pill--active { border-color: #2563eb; background: #eff6ff; color: #1d4ed8; font-weight: 500; }
.reviews-status-pill__count { font-weight: 600; font-variant-numeric: tabular-nums; }
.reviews-toolbar-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: 1 1 320px; justify-content: flex-end; min-width: 0; }
.reviews-search-input { width: 240px; max-width: 100%; flex: 0 1 240px; height: 32px; font-size: 13px; }
.reviews-btn { height: 32px; padding-inline: 12px; gap: 5px; flex-shrink: 0; }
.reviews-total { font-size: 12.5px; color: #64748b; white-space: nowrap; }
.reviews-table-card { padding-block: 0 !important; gap: 0 !important; overflow: hidden; border-radius: 10px; }
@media (max-width: 900px) { .reviews-toolbar-actions { justify-content: flex-start; flex-basis: 100%; } .reviews-search-input { flex: 1 1 200px; width: auto; } }
`.trim();
  const cssLit = registerCss("Reviews", css);

  const startMarker = 'e.jsxs("div",{"data-loc":"client/src/pages/Reviews.tsx:146",className:"space-y-6","data-admin-list-page":"true",children:[';
  const endMarker = 'e.jsx(A,{"data-loc":"client/src/pages/Reviews.tsx:219",children:e.jsx(M,{"data-loc":"client/src/pages/Reviews.tsx:220",className:"p-0",';
  const sIdx = src.indexOf(startMarker);
  const eIdx = src.indexOf(endMarker);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) throw new Error("Reviews slice anchors missing");
  const oldTop = src.slice(sIdx, eIdx + endMarker.length);

  const newTop =
    'e.jsxs("div",{"data-loc":"client/src/pages/Reviews.tsx:146",className:"reviews-list-page","data-admin-list-page":"true",children:[' +
    'e.jsx("h1",{className:"sr-only",children:"评价管理"}),' +
    'e.jsxs("div",{className:"reviews-topbar",children:[' +
      'e.jsx("div",{className:"reviews-status-pills",role:"tablist","aria-label":"评价状态筛选",children:W.map(s=>{const X=r===s.key;return e.jsxs("button",{type:"button",role:"tab","aria-selected":X,onClick:()=>S(s.key),className:`reviews-status-pill ${X?"reviews-status-pill--active":""}`,children:[e.jsx("span",{children:s.label}),e.jsx("span",{className:"reviews-status-pill__count",children:s.value})]},s.key)})}),' +
      'e.jsxs("div",{className:"reviews-toolbar-actions",children:[' +
        'e.jsx(ee,{value:I,onChange:s=>_(s.target.value),onKeyDown:s=>s.key==="Enter"&&D(),placeholder:"搜索评价企业、被评企业或内容",className:"reviews-search-input"}),' +
        'e.jsxs(n,{size:"sm",variant:"outline",className:"reviews-btn",onClick:D,children:[e.jsx(re,{className:"h-4 w-4"}),"搜索"]}),' +
        '(N||r!=="all")&&e.jsx(n,{size:"sm",variant:"ghost",className:"reviews-btn",onClick:()=>{_(""),$(""),S("all")},children:"清除筛选"}),' +
        'e.jsxs("span",{className:"reviews-total",children:["共 ",L," 条"]}),' +
        'e.jsxs(n,{"data-admin-list-actions":"true",variant:"outline",size:"sm",className:"reviews-btn",onClick:q,disabled:U,children:[U?e.jsx(H,{className:"h-4 w-4 animate-spin"}):e.jsx(ne,{className:"h-4 w-4"}),"刷新"]})' +
      ']})' +
    ']}),' +
    'e.jsx(A,{"data-loc":"client/src/pages/Reviews.tsx:219",className:"reviews-table-card py-0 gap-0 overflow-hidden",children:e.jsx(M,{"data-loc":"client/src/pages/Reviews.tsx:220",className:"p-0",';

  let out = replaceExactOnce(src, oldTop, newTop, "Reviews-topbar");
  out = replaceExactOnce(
    out,
    'children:j.isPending?"处理中…":"确认隐藏"})]})]})})]})}function T',
    `children:j.isPending?"处理中…":"确认隐藏"})]})]})}),e.jsx("style",{children:${cssLit}})]})}function T`,
    "Reviews-style",
  );
  return out;
}

// 4. ExceptionLogs.tsx
function patchExceptionLogs(src) {
  const css = `
.admin-workspace-shell__main:has(> .exclog-list-page) { padding-top: 8px; }
.admin-workspace-shell__main:has(> .exclog-list-page) > [data-admin-navigation="current-location"] { margin-bottom: 10px; }
.exclog-list-page { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.exclog-list-page > * { margin-block: 0 !important; min-width: 0; }
.exclog-topbar { display: flex; flex-direction: column; gap: 10px; padding: 10px 14px; background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 10px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03); }
.exclog-summary-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 0; padding-bottom: 8px; border-bottom: 1px solid #f1f5f9; font-size: 13px; }
.exclog-summary-tag { font-size: 12px; font-weight: 500; color: #64748b; background: #f1f5f9; padding: 2px 8px; border-radius: 999px; margin-right: 14px; white-space: nowrap; }
.exclog-stat { display: inline-flex; align-items: baseline; gap: 6px; white-space: nowrap; padding-right: 16px; margin-right: 16px; border-right: 1px solid #e2e8f0; }
.exclog-stat:last-child { padding-right: 0; margin-right: 0; border-right: 0; }
.exclog-stat__label { color: #64748b; font-size: 13px; }
.exclog-stat__value { color: #0f172a; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
.exclog-filter-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.exclog-search-input { width: 220px; max-width: 100%; flex: 0 1 220px; height: 32px; font-size: 13px; }
.exclog-select { height: 32px; border-radius: 6px; border: 1px solid #e2e8f0; background: #fff; padding: 0 10px; font-size: 13px; color: #334155; }
.exclog-btn { height: 32px; padding-inline: 12px; gap: 5px; flex-shrink: 0; }
.exclog-filter-right { display: flex; align-items: center; gap: 10px; margin-left: auto; }
.exclog-total { font-size: 12.5px; color: #64748b; white-space: nowrap; }
.exclog-attack-card { padding-block: 0 !important; gap: 0 !important; border-radius: 10px; }
.exclog-table-card { padding-block: 0 !important; gap: 0 !important; overflow: hidden; border-radius: 10px; }
@media (max-width: 768px) { .exclog-search-input { flex: 1 1 180px; width: auto; } .exclog-filter-right { margin-left: 0; } }
`.trim();
  const cssLit = registerCss("ExceptionLogs", css);

  const startMarker = 'e.jsxs("div",{"data-admin-header-family":"exception-logs-inline-heading","data-loc":"client/src/pages/ExceptionLogs.tsx:137",';
  const endMarker = 'm?.topIps&&m.topIps.length>0&&e.jsx(b,{"data-admin-header-region":"attack-sources","data-loc":"client/src/pages/ExceptionLogs.tsx:184",className:"border-red-100 bg-red-50/40",children:e.jsxs(j,{"data-loc":"client/src/pages/ExceptionLogs.tsx:185",className:"p-4",';
  const sIdx = src.indexOf(startMarker);
  const eIdx = src.indexOf(endMarker);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) throw new Error("ExceptionLogs slice anchors missing");
  const oldTop = src.slice(sIdx, eIdx + endMarker.length);

  const newTop =
    'e.jsxs("div",{"data-admin-header-family":"exception-logs-inline-heading","data-loc":"client/src/pages/ExceptionLogs.tsx:137",className:"exclog-list-page","data-admin-list-page":"true",children:[' +
    'e.jsx("h1",{className:"sr-only","data-admin-list-title":"true",children:"异常日志"}),' +
    'e.jsxs("div",{className:"exclog-topbar","data-admin-header-region":"filters",children:[' +
      'e.jsxs("div",{className:"exclog-summary-strip","data-admin-header-region":"summary","aria-label":"近24小时异常统计",children:[' +
        'e.jsx("span",{className:"exclog-summary-tag",children:"近 24 小时"}),' +
        'z.map(s=>e.jsxs("div",{className:"exclog-stat",children:[e.jsx("span",{className:"exclog-stat__label",children:s.label}),e.jsx("strong",{className:`exclog-stat__value ${s.value>0&&s.danger?"text-red-600":""}`,children:s.value})]},s.key))' +
      ']}),' +
      'e.jsxs("div",{className:"exclog-filter-row",children:[' +
        'e.jsx(Y,{value:S,onChange:s=>k(s.target.value),onKeyDown:s=>s.key==="Enter"&&B(),placeholder:"搜索摘要 / 路径 / IP",className:"exclog-search-input"}),' +
        'e.jsxs(u,{size:"sm",variant:"outline",className:"exclog-btn",onClick:B,children:[e.jsx(X,{className:"h-4 w-4"}),"搜索"]}),' +
        'e.jsx("select",{value:n,onChange:s=>{p(s.target.value),x()},className:"exclog-select",children:ce.map(s=>e.jsx("option",{value:s.value,children:s.label},s.value))}),' +
        'e.jsx("select",{value:E,onChange:s=>{v(Number(s.target.value)),x()},className:"exclog-select",children:le.map(s=>e.jsx("option",{value:s.value,children:s.label},s.value))}),' +
        'g&&e.jsxs(C,{variant:"outline",className:"gap-1 border-red-200 bg-red-50 text-red-700",children:["IP: ",e.jsx("span",{className:"font-mono",children:g}),e.jsx("button",{type:"button",onClick:()=>{f(""),x()},className:"ml-0.5",children:e.jsx(Z,{className:"h-3 w-3"})})]}),' +
        'K&&e.jsx(u,{size:"sm",variant:"ghost",className:"exclog-btn",onClick:D,children:"清除筛选"}),' +
        'e.jsxs("div",{className:"exclog-filter-right",children:[' +
          'e.jsxs("span",{className:"exclog-total",children:["共 ",I," 条"]}),' +
          'e.jsxs(u,{"data-admin-list-actions":"true",variant:"outline",size:"sm",className:"exclog-btn",onClick:()=>{r.refetch(),y.refetch()},disabled:R,children:[R?e.jsx(M,{className:"h-4 w-4 animate-spin"}):e.jsx(V,{className:"h-4 w-4"}),"刷新"]})' +
        ']})' +
      ']})' +
    ']}),' +
    'm?.topIps&&m.topIps.length>0&&e.jsx(b,{"data-admin-header-region":"attack-sources","data-loc":"client/src/pages/ExceptionLogs.tsx:184",className:"exclog-attack-card py-0 gap-0 border-red-100 bg-red-50/40",children:e.jsxs(j,{"data-loc":"client/src/pages/ExceptionLogs.tsx:185",className:"px-3.5 py-2.5",';

  let out = replaceExactOnce(src, oldTop, newTop, "ExceptionLogs-topbar");
  out = replaceExactOnce(
    out,
    'e.jsx(b,{"data-loc":"client/src/pages/ExceptionLogs.tsx:288",children:e.jsx(j,{"data-loc":"client/src/pages/ExceptionLogs.tsx:289",className:"p-0",',
    'e.jsx(b,{"data-loc":"client/src/pages/ExceptionLogs.tsx:288",className:"exclog-table-card py-0 gap-0 overflow-hidden",children:e.jsx(j,{"data-loc":"client/src/pages/ExceptionLogs.tsx:289",className:"p-0",',
    "ExceptionLogs-table-card",
  );
  out = replaceExactOnce(
    out,
    'children:e.jsx(se,{"data-loc":"client/src/pages/ExceptionLogs.tsx:410",className:"h-4 w-4"})})]})]})})}function l',
    `children:e.jsx(se,{"data-loc":"client/src/pages/ExceptionLogs.tsx:410",className:"h-4 w-4"})})]}),e.jsx("style",{children:${cssLit}})]})})}function l`,
    "ExceptionLogs-style",
  );
  return out;
}

// 5. Analytics.tsx
function patchAnalytics(src) {
  const css = `
.admin-workspace-shell__main:has(> .analytics-list-page) { padding-top: 8px; }
.admin-workspace-shell__main:has(> .analytics-list-page) > [data-admin-navigation="current-location"] { margin-bottom: 10px; }
.analytics-list-page { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.analytics-topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
`.trim();
  const cssLit = registerCss("Analytics", css);

  const startMarker = 'k.jsxs("div",{"data-loc":"client/src/pages/Analytics.tsx:129",className:"space-y-5","data-admin-list-page":"true",children:[';
  const endMarker = 'i.isLoading?k.jsx(Tt,{"data-loc":"client/src/pages/Analytics.tsx:163",';
  const sIdx = src.indexOf(startMarker);
  const eIdx = src.indexOf(endMarker);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) throw new Error("Analytics slice anchors missing");
  const oldTop = src.slice(sIdx, eIdx);

  const newTop =
    'k.jsxs("div",{"data-loc":"client/src/pages/Analytics.tsx:129",className:"analytics-list-page","data-admin-list-page":"true",children:[' +
    'k.jsx("h1",{className:"sr-only",children:"运营数据"}),' +
    'k.jsxs("div",{className:"analytics-topbar",children:[' +
      'k.jsx("div",{className:"inline-flex rounded-lg border bg-white p-1",children:[["web","网站"],["miniapp","小程序"],["users","用户"]].map(([l,h])=>k.jsx(Ya,{size:"sm",variant:r===l?"default":"ghost",onClick:()=>n(l),children:h},l))}),' +
      'k.jsxs("div",{className:"flex items-center gap-2","data-admin-list-actions":"true",children:[[7,30,90].map(l=>k.jsxs(Ya,{size:"sm",variant:e===l?"default":"outline",onClick:()=>t(l),children:["近",l,"天"]},l)),k.jsx(Ya,{size:"icon",variant:"outline","aria-label":"刷新",onClick:()=>i.refetch(),children:k.jsx(ww,{className:`h-4 w-4 ${i.isFetching?"animate-spin":""}`})})]})' +
    ']}),';

  let out = replaceExactOnce(src, oldTop, newTop, "Analytics-topbar");
  out = replaceExactOnce(
    out,
    'k.jsx(Tt,{"data-loc":"client/src/pages/Analytics.tsx:201",className:"border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 shadow-none",children:"小程序打开量从1.12.15开发版开始累计，不追溯此前历史。"}),',
    "",
    "Analytics-remove-miniapp-banner",
  );
  out = replaceExactOnce(
    out,
    'k.jsx(Tt,{"data-loc":"client/src/pages/Analytics.tsx:216",className:"border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 shadow-none",children:"注册数据来自完整用户表；登录账号按最近一次真实登录时间统计，可追溯历史。"}),',
    "",
    "Analytics-remove-users-banner",
  );
  out = replaceExactOnce(
    out,
    '天；注册与最后登录时间不受访问明细保留期限影响。"]})]}):null]})})}export{ND as default};',
    `天；注册与最后登录时间不受访问明细保留期限影响。"]})]}):null,k.jsx("style",{children:${cssLit}})]})})}export{ND as default};`,
    "Analytics-style",
  );
  return out;
}

// 6. Admins.tsx
function patchAdmins(src) {
  return replaceExactOnce(
    src,
    's.jsx(ps,{"data-loc":"client/src/pages/Admins.tsx:401",title:"用户管理",description:"普通用户创建后自动生成销售身份并默认绑定本人；可追加其他普通用户形成主管范围"}),',
    's.jsx("h1",{className:"sr-only",children:"用户管理"}),',
    "Admins-remove-page-header",
  );
}

// 7. Organization.tsx
function patchOrganization(src) {
  const css = `
.org-unified-topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; margin-bottom: 12px; }
.org-unified-topbar > .org-domain-tabs { margin: 0 !important; flex-shrink: 0; }
.org-unified-topbar > .org-toolbar { margin: 0 !important; padding: 0 !important; border: 0 !important; background: transparent !important; box-shadow: none !important; flex: 1 1 auto; justify-content: flex-end; }
`.trim();
  const cssLit = registerCss("Organization", css);

  const startMarker = 'e.jsx(ue,{"data-loc":"client/src/pages/Organization.tsx:703",title:ne}),';
  const endMarker = 'children:"刷新"})]})]}),';
  const sIdx = src.indexOf(startMarker);
  const eIdx = src.indexOf(endMarker, sIdx);
  if (sIdx < 0 || eIdx < 0) throw new Error("Organization slice anchors missing");
  const inner = src.slice(sIdx + startMarker.length, eIdx + endMarker.length - 1); // excludes trailing comma
  const oldBlock = src.slice(sIdx, eIdx + endMarker.length);
  const newBlock =
    'e.jsx("h1",{className:"sr-only",children:ne}),' +
    `e.jsxs("div",{className:"org-unified-topbar",children:[${inner}]}),` +
    `e.jsx("style",{children:${cssLit}}),`;
  return replaceExactOnce(src, oldBlock, newBlock, "Organization-unified-topbar");
}

// 8. Merchants.tsx
function patchMerchants(src) {
  return replaceExactOnce(
    src,
    'e.jsx(me,{"data-loc":"client/src/pages/Merchants.tsx:300",children:e.jsx(ue,{"data-loc":"client/src/pages/Merchants.tsx:301",className:"p-0",',
    'e.jsx(me,{"data-loc":"client/src/pages/Merchants.tsx:300",className:"py-0 gap-0 overflow-hidden",children:e.jsx(ue,{"data-loc":"client/src/pages/Merchants.tsx:301",className:"p-0",',
    "Merchants-table-card-padding",
  );
}

// 9. BusinessWorkbenchPage (CompanyInfo + EnterpriseMembersPanel)
function patchBusinessWorkbench(src, tag) {
  let out = replaceExactOnce(
    src,
    'e.jsxs("div",{"data-loc":"client/src/business/platform/client/src/pages/CompanyInfo.tsx:58",children:[e.jsx("h1",{"data-loc":"client/src/business/platform/client/src/pages/CompanyInfo.tsx:59",className:"admin-page-title company-info-title font-semibold",children:"企业信息"}),e.jsx("p",{"data-loc":"client/src/business/platform/client/src/pages/CompanyInfo.tsx:62",className:"mt-1 text-xs text-muted-foreground",children:"维护企业认证资料、评论、自提点和公司展示图。"})]}),e.jsxs("section",{"data-loc":"client/src/business/platform/client/src/pages/CompanyInfo.tsx:66",className:"mt-4 overflow-hidden rounded-lg border bg-white"',
    'e.jsx("h1",{className:"sr-only",children:"企业信息"}),e.jsxs("section",{"data-loc":"client/src/business/platform/client/src/pages/CompanyInfo.tsx:66",className:"overflow-hidden rounded-lg border bg-white"',
    `${tag}-CompanyInfo-header`,
  );
  out = replaceExactOnce(
    out,
    'className:"flex flex-wrap items-center justify-between gap-3 border-b border-[#edf1f5] px-5 py-4",children:[e.jsxs("div",{"data-loc":"client/src/business/platform/client/src/components/EnterpriseMembersPanel.tsx:537",children:[e.jsx("h2",{"data-loc":"client/src/business/platform/client/src/components/EnterpriseMembersPanel.tsx:537",id:"members-management-title",className:"text-[15px] font-semibold text-[#233548]",children:"企业成员"}),e.jsx("p",{"data-loc":"client/src/business/platform/client/src/components/EnterpriseMembersPanel.tsx:537",className:"mt-1 text-[12px] text-[#7a8998]",children:"在“管理”中调整权限、业务范围或成员状态。"})]}),',
    'className:"flex flex-wrap items-center justify-between gap-3 border-b border-[#edf1f5] px-5 py-3",children:[e.jsx("h2",{"data-loc":"client/src/business/platform/client/src/components/EnterpriseMembersPanel.tsx:537",id:"members-management-title",className:"text-[15px] font-semibold text-[#233548]",children:"企业成员"}),',
    `${tag}-EnterpriseMembers-subcopy`,
  );
  out = replaceExactOnce(
    out,
    'className:"border-b border-[#edf1f5] px-5 py-4",children:[e.jsx("h2",{"data-loc":"client/src/business/platform/client/src/components/EnterpriseMembersPanel.tsx:555",id:"user-records-title",className:"text-[15px] font-semibold text-[#233548]",children:"操作记录"}),e.jsx("p",{"data-loc":"client/src/business/platform/client/src/components/EnterpriseMembersPanel.tsx:555",className:"mt-1 text-[12px] text-[#7a8998]",children:"保留邀请、授权和成员变更历史；待确认邀请可直接撤销。"})]}),',
    'className:"border-b border-[#edf1f5] px-5 py-3",children:e.jsx("h2",{"data-loc":"client/src/business/platform/client/src/components/EnterpriseMembersPanel.tsx:555",id:"user-records-title",className:"text-[15px] font-semibold text-[#233548]",children:"操作记录"})}),',
    `${tag}-EnterpriseRecords-subcopy`,
  );
  return out;
}

const JOBS = [
  {
    name: "Orders",
    oldRel: `${SUBDIR}/Orders-new-information-355a474a561e630b.js`,
    srcPath: path.join(BASELINE_DIR, `${SUBDIR}/Orders-new-information-355a474a561e630b.js`),
    outDirRel: SUBDIR,
    prefix: "Orders-cleanup-",
    expectedRefs: 19,
    fn: patchOrders,
  },
  {
    name: "Materials",
    oldRel: `${SUBDIR}/Materials-LZk-BqLV-composition-ef4bed4b523bf88c79ed6e6b74b5bb33c1f396168c352ee7755dd5d57c89b4dd.js`,
    srcPath: path.join(BASELINE_DIR, `${SUBDIR}/Materials-LZk-BqLV-composition-ef4bed4b523bf88c79ed6e6b74b5bb33c1f396168c352ee7755dd5d57c89b4dd.js`),
    outDirRel: SUBDIR,
    prefix: "Materials-cleanup-",
    expectedRefs: 6,
    fn: patchMaterials,
  },
  {
    name: "Reviews",
    oldRel: `${SUBDIR}/Reviews-BmcUxzFU-composition-2c68b52011b4b0427f699c4aaa0c98e29f2add0873c2d92a6936278959564f8f.js`,
    srcPath: path.join(BASELINE_DIR, `${SUBDIR}/Reviews-BmcUxzFU-composition-2c68b52011b4b0427f699c4aaa0c98e29f2add0873c2d92a6936278959564f8f.js`),
    outDirRel: SUBDIR,
    prefix: "Reviews-cleanup-",
    expectedRefs: 6,
    fn: patchReviews,
  },
  {
    name: "ExceptionLogs",
    oldRel: `${SUBDIR}/ExceptionLogs-admin-header-8198e273e0d2-composition-ecaa95afb62cd7cdb3790794b89e28cf1f35fcdc6aa5fb50fdc706cc308de3d0.js`,
    srcPath: path.join(BASELINE_DIR, `${SUBDIR}/ExceptionLogs-admin-header-8198e273e0d2-composition-ecaa95afb62cd7cdb3790794b89e28cf1f35fcdc6aa5fb50fdc706cc308de3d0.js`),
    outDirRel: SUBDIR,
    prefix: "ExceptionLogs-cleanup-",
    expectedRefs: 16,
    fn: patchExceptionLogs,
  },
  {
    name: "Analytics",
    oldRel: `${SUBDIR}/Analytics-sIcKW5Kg-composition-a04f3f397520e01f9251b10de28b56d4fac771cbbd1635b5bd669f8492ee8134.js`,
    srcPath: path.join(BASELINE_DIR, `${SUBDIR}/Analytics-sIcKW5Kg-composition-a04f3f397520e01f9251b10de28b56d4fac771cbbd1635b5bd669f8492ee8134.js`),
    outDirRel: SUBDIR,
    prefix: "Analytics-cleanup-",
    expectedRefs: 6,
    fn: patchAnalytics,
  },
  {
    name: "Admins",
    oldRel: `${SUBDIR}/Admins-CJrmDzB1.js`,
    srcPath: path.join(BASELINE_DIR, `${SUBDIR}/Admins-CJrmDzB1.js`),
    outDirRel: SUBDIR,
    prefix: "Admins-cleanup-",
    expectedRefs: 10,
    fn: patchAdmins,
  },
  {
    name: "Organization",
    oldRel: `${SUBDIR}/Organization-DbNipmlr.js`,
    srcPath: path.join(BASELINE_DIR, `${SUBDIR}/Organization-DbNipmlr.js`),
    outDirRel: SUBDIR,
    prefix: "Organization-cleanup-",
    expectedRefs: 10,
    fn: patchOrganization,
  },
  {
    name: "Merchants",
    oldRel: `${SUBDIR}/Merchants-DmqmW2BQ-composition-446d3b3a8a98b300bed9893de6a79904fd2c7d6b3dd060d8c4df2b047ca38611-compact-4d276f53074f5efff22683c25a2f339ebf786b4515dfe56cbed5ef931357b487.js`,
    srcPath: path.join(BASELINE_DIR, `${SUBDIR}/Merchants-DmqmW2BQ-composition-446d3b3a8a98b300bed9893de6a79904fd2c7d6b3dd060d8c4df2b047ca38611-compact-4d276f53074f5efff22683c25a2f339ebf786b4515dfe56cbed5ef931357b487.js`),
    outDirRel: SUBDIR,
    prefix: "Merchants-cleanup-",
    expectedRefs: 7,
    fn: patchMerchants,
  },
  {
    name: "BusinessWorkbenchPage-A",
    oldRel: "assets/BusinessWorkbenchPage-batch-select-88688c7074d250b67228218a.js",
    srcPath: path.join(BWP_DIR, "BusinessWorkbenchPage-batch-select-88688c7074d250b67228218a.js"),
    outDirRel: "assets",
    prefix: "BusinessWorkbenchPage-cleanup-",
    expectedRefs: 68,
    fn: s => patchBusinessWorkbench(s, "BWP-A"),
  },
  {
    name: "BusinessWorkbenchPage-B",
    oldRel: "assets/BusinessWorkbenchPage-batch-select-8c032219f6f7897f96d4b653.js",
    srcPath: path.join(BWP_DIR, "BusinessWorkbenchPage-batch-select-8c032219f6f7897f96d4b653.js"),
    outDirRel: "assets",
    prefix: "BusinessWorkbenchPage-cleanup-",
    expectedRefs: 38,
    fn: s => patchBusinessWorkbench(s, "BWP-B"),
  },
];

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const origHtmlPath = path.join(BASELINE_DIR, "index.html");
const origHtml = fs.readFileSync(origHtmlPath, "utf8");
let patchedHtml = origHtml;

const manifestAssets = [];

for (const job of JOBS) {
  const origJs = fs.readFileSync(job.srcPath, "utf8");
  const patchedJs = job.fn(origJs);
  const hash24 = sha256(patchedJs).slice(0, 24);
  const newRel = `${job.outDirRel}/${job.prefix}${hash24}.js`;
  const outPath = path.join(OUT_DIR, newRel);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, patchedJs, "utf8");

  // Syntax check every single generated ESM chunk (supports top-level await)
  execFileSync("node", ["--input-type=module", "--check"], {
    input: patchedJs,
    stdio: ["pipe", "inherit", "inherit"],
  });

  // Update importmap refs in index.html
  patchedHtml = replaceAllExact(
    patchedHtml,
    "/" + job.oldRel,
    "/" + newRel,
    job.expectedRefs,
    `html-${job.name}`,
  );

  manifestAssets.push({
    name: job.name,
    oldRel: job.oldRel,
    newRel,
    url: "/" + newRel,
    bytes: Buffer.byteLength(patchedJs, "utf8"),
    sha256: sha256(patchedJs),
    refsReplaced: job.expectedRefs,
  });
}

// Validate every embedded CSS block with PostCSS
const { default: postcss } = await import("postcss");
for (const item of cssBlocksToVerify) {
  postcss.parse(item.css);
}

// Validate importmap JSON inside patched index.html
const mapMatch = patchedHtml.match(/<script type="importmap">([\s\S]*?)<\/script>/);
if (!mapMatch) throw new Error("importmap missing in patched index.html");
JSON.parse(mapMatch[1]);

const outHtmlPath = path.join(OUT_DIR, "index.html");
fs.writeFileSync(outHtmlPath, patchedHtml, "utf8");

const manifest = {
  releaseId: "20261208-admin-pages-cleanup",
  baselineHtmlSha256: sha256(origHtml),
  baselineHtmlBytes: Buffer.byteLength(origHtml, "utf8"),
  afterHtmlSha256: sha256(patchedHtml),
  afterHtmlBytes: Buffer.byteLength(patchedHtml, "utf8"),
  cssBlocksValidated: cssBlocksToVerify.map(b => b.name),
  assets: manifestAssets,
};

fs.writeFileSync(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
console.log(JSON.stringify(manifest, null, 2));
