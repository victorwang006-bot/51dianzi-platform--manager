#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASELINE_HTML = "/tmp/candidate-customer-batch-select-20261208/after-admin.html";
const BASELINE_JS =
  "/tmp/PortalUsers-C6ATutza-composition-1da389a5b265348bf99efa4fe3eef869c62bc08301e8612e415844ae9bb68ea8.js";
const OUT_DIR = "/tmp/candidate-portal-users-topbar-20261208";

const OLD_ASSET_REL =
  "assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/PortalUsers-C6ATutza-composition-1da389a5b265348bf99efa4fe3eef869c62bc08301e8612e415844ae9bb68ea8.js";
const OLD_ASSET_URL = "/" + OLD_ASSET_REL;

function sha256(bufOrStr) {
  return crypto.createHash("sha256").update(bufOrStr).digest("hex");
}

function replaceExactOnce(src, from, to, label) {
  const first = src.indexOf(from);
  if (first < 0) throw new Error(`Anchor not found (${label})`);
  if (src.indexOf(from, first + 1) >= 0) throw new Error(`Anchor not unique (${label})`);
  const out = src.slice(0, first) + to + src.slice(first + from.length);
  const inv = out.indexOf(to);
  if (inv !== first || out.indexOf(to, inv + 1) >= 0) {
    throw new Error(`Inverse verify failed (${label})`);
  }
  const restored = out.slice(0, inv) + from + out.slice(inv + to.length);
  if (restored !== src) throw new Error(`Byte inverse mismatch (${label})`);
  return out;
}

const origJs = fs.readFileSync(BASELINE_JS, "utf8");
const origHtml = fs.readFileSync(BASELINE_HTML, "utf8");

let patchedJs = origJs;

// 1. Tighten summary label: 近7日登录用户 -> 近7日登录
patchedJs = replaceExactOnce(
  patchedJs,
  '{label:"近7日登录用户",value:a?.sevenDayActive??"—"}',
  '{label:"近7日登录",value:a?.sevenDayActive??"—"}',
  "summary-label-7d",
);

// 2. Replace bloated header + double-border stats + yellow ERP mismatch banner + separate search card
//    with one unified sleek topbar card + compact error banner + flush table card
const oldTopSection =
  's.jsxs("div",{"data-loc":"client/src/pages/PortalUsers.tsx:244",className:"space-y-4 p-4 sm:p-5","data-admin-list-page":"true",children:[s.jsxs("div",{"data-loc":"client/src/pages/PortalUsers.tsx:245",className:"flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between aui-page-header","data-admin-list-header":"true",children:[s.jsxs("div",{"data-loc":"client/src/pages/PortalUsers.tsx:246","data-admin-list-heading":"true",children:[s.jsx("h1",{"data-loc":"client/src/pages/PortalUsers.tsx:247",className:"text-2xl font-semibold tracking-tight aui-page-title",children:"用户管理"}),s.jsx("p",{"data-loc":"client/src/pages/PortalUsers.tsx:248",className:"mt-1 text-sm text-muted-foreground",children:"统计前台注册用户，并按后台权威开通状态区分普通用户与ERP用户。"})]}),s.jsxs(n,{"data-loc":"client/src/pages/PortalUsers.tsx:252","data-admin-list-actions":"true",variant:"outline",size:"sm",onClick:()=>void Promise.all([o.refetch(),b.refetch()]),disabled:W,children:[s.jsx(Ns,{"data-loc":"client/src/pages/PortalUsers.tsx:258",className:`mr-2 h-4 w-4 ${W?"animate-spin":""}`}),"刷新"]})]}),s.jsx("div",{"data-loc":"client/src/pages/PortalUsers.tsx:263","aria-label":"用户统计摘要",className:"flex flex-wrap items-center gap-x-7 gap-y-2 border-y py-2 text-sm",children:ns.map(e=>s.jsxs("div",{"data-loc":"client/src/pages/PortalUsers.tsx:268",className:"flex items-baseline gap-2 whitespace-nowrap",children:[s.jsx("span",{"data-loc":"client/src/pages/PortalUsers.tsx:269",className:"text-muted-foreground",children:e.label}),s.jsx("strong",{"data-loc":"client/src/pages/PortalUsers.tsx:270",className:"text-base font-semibold text-foreground",children:e.value}),e.detail&&s.jsx("span",{"data-loc":"client/src/pages/PortalUsers.tsx:271",className:"text-xs text-muted-foreground",children:e.detail})]},e.label))}),rs&&a?.erpBindingMismatch&&a.erpBindingMismatch.total>0&&s.jsxs("div",{"data-loc":"client/src/pages/PortalUsers.tsx:277",className:"flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900",role:"status",children:[s.jsx(ps,{"data-loc":"client/src/pages/PortalUsers.tsx:278",className:"mt-0.5 h-4 w-4 shrink-0"}),s.jsxs("span",{"data-loc":"client/src/pages/PortalUsers.tsx:279",children:["ERP权限与后台企业绑定存在 ",a.erpBindingMismatch.total," 项待核对： 后台有绑定但主站未开通 ",a.erpBindingMismatch.managerOnly," 项， 主站已开通但后台未绑定 ",a.erpBindingMismatch.platformOnly," 项。"]})]}),b.error&&s.jsx(L,{"data-loc":"client/src/pages/PortalUsers.tsx:288",children:s.jsxs(A,{"data-loc":"client/src/pages/PortalUsers.tsx:288",className:"p-3 text-sm text-destructive",children:["用户统计暂不可用：",b.error.message]})}),s.jsx(L,{"data-loc":"client/src/pages/PortalUsers.tsx:291",children:s.jsx(A,{"data-loc":"client/src/pages/PortalUsers.tsx:292",className:"p-3",children:s.jsxs("div",{"data-loc":"client/src/pages/PortalUsers.tsx:293",className:"flex flex-col gap-2 sm:flex-row",children:[s.jsx(Ps,{"data-loc":"client/src/pages/PortalUsers.tsx:294",value:z,onChange:e=>ls(e.target.value),onKeyDown:e=>e.key==="Enter"&&J(),placeholder:"用户名、姓名、手机号、邮箱或企业名称"}),s.jsxs(n,{"data-loc":"client/src/pages/PortalUsers.tsx:300",onClick:J,children:[s.jsx(Ds,{"data-loc":"client/src/pages/PortalUsers.tsx:300",className:"mr-2 h-4 w-4"}),"搜索"]})]})})}),s.jsx(L,{"data-loc":"client/src/pages/PortalUsers.tsx:305",';

const newTopSection =
  's.jsxs("div",{"data-loc":"client/src/pages/PortalUsers.tsx:244",className:"portal-user-page space-y-3","data-admin-list-page":"true",children:[s.jsxs("div",{className:"portal-user-topbar",children:[s.jsx("div",{"aria-label":"用户统计摘要",className:"portal-user-stats",children:ns.map(e=>s.jsxs("div",{className:"portal-user-stat",children:[s.jsx("span",{className:"portal-user-stat__label",children:e.label}),s.jsx("strong",{className:"portal-user-stat__value",children:e.value}),e.detail&&s.jsx("span",{className:"portal-user-stat__detail",children:`(${e.detail})`})]},e.label))}),s.jsxs("div",{className:"portal-user-toolbar-actions",children:[s.jsx(Ps,{className:"portal-user-search-input",value:z,onChange:e=>ls(e.target.value),onKeyDown:e=>e.key==="Enter"&&J(),placeholder:"用户名、姓名、手机号、邮箱或企业名称"}),s.jsxs(n,{size:"sm",className:"portal-user-search-btn",onClick:J,children:[s.jsx(Ds,{className:"h-4 w-4"}),"搜索"]}),s.jsxs(n,{variant:"outline",size:"sm",className:"portal-user-refresh-btn",onClick:()=>void Promise.all([o.refetch(),b.refetch()]),disabled:W,title:"刷新列表与统计",children:[s.jsx(Ns,{className:`h-4 w-4 ${W?"animate-spin":""}`}),"刷新"]})]})]}),b.error&&s.jsxs("div",{className:"portal-user-error-banner text-sm text-destructive",role:"alert",children:["用户统计暂不可用：",b.error.message]}),s.jsx(L,{"data-loc":"client/src/pages/PortalUsers.tsx:305",className:"portal-user-table-card",';

patchedJs = replaceExactOnce(patchedJs, oldTopSection, newTopSection, "topbar-and-remove-redundant");

// 3. Inject self-contained scoped CSS into PortalUsers <style> block
const styleCssPrefix = `
        .admin-workspace-shell__main:has(> .portal-user-page) {
          padding-top: 8px;
        }
        .admin-workspace-shell__main:has(> .portal-user-page) > [data-admin-navigation="current-location"] {
          margin-bottom: 10px;
        }
        .portal-user-page {
          display: flex;
          flex-direction: column;
          gap: 10px;
          padding: 0;
          min-width: 0;
        }
        .portal-user-page > * {
          margin-block: 0 !important;
          min-width: 0;
        }
        .portal-user-topbar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px 20px;
          padding: 10px 14px;
          background: #ffffff;
          border: 1px solid var(--border, #e2e8f0);
          border-radius: 10px;
          box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
        }
        .portal-user-stats {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px 0;
          font-size: 13px;
          line-height: 1.4;
          min-width: 0;
        }
        .portal-user-stat {
          display: inline-flex;
          align-items: baseline;
          gap: 6px;
          white-space: nowrap;
          padding-right: 16px;
          margin-right: 16px;
          border-right: 1px solid #e2e8f0;
        }
        .portal-user-stat:last-child {
          padding-right: 0;
          margin-right: 0;
          border-right: 0;
        }
        .portal-user-stat__label {
          color: #64748b;
          font-size: 13px;
        }
        .portal-user-stat__value {
          color: #0f172a;
          font-size: 15px;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
        }
        .portal-user-stat__detail {
          color: #64748b;
          font-size: 12px;
        }
        .portal-user-toolbar-actions {
          display: flex;
          align-items: center;
          gap: 8px;
          flex: 1 1 360px;
          max-width: 460px;
          margin-left: auto;
          min-width: 0;
        }
        .portal-user-search-input {
          height: 34px;
          min-width: 0;
          flex: 1 1 200px;
          font-size: 13px;
        }
        .portal-user-search-btn,
        .portal-user-refresh-btn {
          height: 34px;
          flex-shrink: 0;
          gap: 5px;
          padding-inline: 12px;
        }
        .portal-user-error-banner {
          padding: 8px 12px;
          border-radius: 8px;
          border: 1px solid rgba(220, 38, 38, 0.25);
          background: #fef2f2;
        }
        .portal-user-table-card {
          padding-block: 0;
          gap: 0;
          overflow: hidden;
        }
        @media (max-width: 1120px) {
          .portal-user-toolbar-actions {
            flex-basis: 100%;
            max-width: 100%;
            margin-left: 0;
          }
        }
        @media (max-width: 900px) {`;

patchedJs = replaceExactOnce(
  patchedJs,
  "\n        @media (max-width: 900px) {",
  styleCssPrefix,
  "portal-user-style-block",
);

const newJsSha = sha256(patchedJs);
const newAssetRel = `assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/PortalUsers-topbar-clean-${newJsSha.slice(0, 24)}.js`;
const newAssetUrl = "/" + newAssetRel;

// Replace all occurrences in index.html
const occurrences = origHtml.split(OLD_ASSET_URL).length - 1;
if (occurrences !== 6) {
  throw new Error(`Expected 6 occurrences of PortalUsers asset in index.html, found ${occurrences}`);
}
const patchedHtml = origHtml.split(OLD_ASSET_URL).join(newAssetUrl);
if (patchedHtml.split(newAssetUrl).join(OLD_ASSET_URL) !== origHtml) {
  throw new Error("HTML inverse verification failed");
}

// Verify importmap JSON validity
const imapMatch = patchedHtml.match(/<script type="importmap">([\s\S]*?)<\/script>/);
if (!imapMatch) throw new Error("Missing importmap script");
JSON.parse(imapMatch[1]);

// Write candidate outputs
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(path.dirname(path.join(OUT_DIR, newAssetRel)), { recursive: true });
const outJsPath = path.join(OUT_DIR, newAssetRel);
const outHtmlPath = path.join(OUT_DIR, "after-admin.html");
fs.writeFileSync(outJsPath, patchedJs, "utf8");
fs.writeFileSync(outHtmlPath, patchedHtml, "utf8");

// Syntax check ESM bundle with node --check (using .mjs temp symlink/copy so node parses as ESM)
const tmpMjs = path.join(OUT_DIR, "_syntax_check.mjs");
fs.writeFileSync(tmpMjs, patchedJs, "utf8");
execFileSync(process.execPath, ["--check", tmpMjs], { stdio: "pipe" });
fs.unlinkSync(tmpMjs);

const manifest = {
  scope: "portal-users-topbar-20261208",
  builtAtUtc: new Date().toISOString(),
  htmlTarget: "/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html",
  htmlBefore: sha256(origHtml),
  htmlAfter: sha256(patchedHtml),
  replacedReferences: {
    portalUsers: {
      from: OLD_ASSET_URL,
      to: newAssetUrl,
      count: occurrences,
    },
  },
  assets: [
    {
      relative: newAssetRel,
      sha256: newJsSha,
      bytes: Buffer.byteLength(patchedJs, "utf8"),
      baseAsset: OLD_ASSET_REL,
    },
  ],
};

fs.writeFileSync(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ status: "BUILD_OK", manifest }, null, 2));
