#!/usr/bin/env node
/**
 * Surgical static-only patch builder for CustomerList Scheme A batch selection mode.
 *
 * Patches ONLY the two live BusinessWorkbenchPage bundles, creates a replacement
 * additive CSS stylesheet (preserving all CustomerTransferModal styles while fixing
 * 8-col default vs 9-col batch-mode geometry), and updates admin/dist/public/index.html.
 *
 * Zero backend changes. Zero database changes. Zero PM2 restarts required.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASELINE_DIR = "/tmp/live-baseline-20261208-selection";
const OUT_DIR = "/tmp/candidate-customer-batch-select-20261208";
const ASSETS_OUT = path.join(OUT_DIR, "assets");
fs.mkdirSync(ASSETS_OUT, { recursive: true });

const LIVE_HTML_FILE = path.join(BASELINE_DIR, "admin-index.html");
const LIVE_ASSET0_NAME = "BusinessWorkbenchPage-inv-clean-4b9f2c81f1198137ec4418f7.js";
const LIVE_ASSET1_NAME = "BusinessWorkbenchPage-inv-clean-09089b7e306b014853f34d03.js";
const LIVE_CSS_NAME = "customer-transfer-20261207-129f2929f6b62477418f7daa.css";

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function replaceExactOnce(source, from, to, label) {
  const first = source.indexOf(from);
  if (first === -1) {
    throw new Error(`[${label}] needle not found: ${from.slice(0, 140)}`);
  }
  const second = source.indexOf(from, first + from.length);
  if (second !== -1) {
    throw new Error(`[${label}] needle matched more than once (at ${first} and ${second})`);
  }
  return source.slice(0, first) + to + source.slice(first + from.length);
}

function applyHunksWithInverseCheck(original, hunks, label) {
  let cur = original;
  for (const [idx, h] of hunks.entries()) {
    cur = replaceExactOnce(cur, h.from, h.to, `${label}#${idx + 1}:${h.name}`);
  }
  // Exact inverse check: reversing every hunk in reverse order must recover original byte-for-byte
  let inv = cur;
  for (let i = hunks.length - 1; i >= 0; i--) {
    const h = hunks[i];
    inv = replaceExactOnce(inv, h.to, h.from, `${label}#INV-${i + 1}:${h.name}`);
  }
  if (inv !== original) {
    throw new Error(`[${label}] inverse verification failed!`);
  }
  return cur;
}

// ============================================================================
// 1. Patch ASSET0 (vt component)
// ============================================================================
const asset0Before = fs.readFileSync(path.join(BASELINE_DIR, "assets", LIVE_ASSET0_NAME), "utf8");
const asset0Hunks = [
  {
    name: "vt-state-batch-mode",
    from: `[__trSel,__setTrSel]=c.useState({}),[__trModal,__setTrModal]=c.useState(null);`,
    to: `[__trSel,__setTrSel]=c.useState({}),[__trModal,__setTrModal]=c.useState(null),[__trBatchMode,__setTrBatchMode]=c.useState(!1),__trAnchorRef=c.useRef(null),__trShiftRef=c.useRef(!1);`,
  },
  {
    name: "vt-batch-helpers-and-effects",
    from: `const __niDisplayed = __niPageRows;

return e.jsx(Zs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:380",children:e.jsxs(xa,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:381",className:"customer-list-page",`,
    to: `const __niDisplayed = __niPageRows;
const __trCanRow = row => !row.archivedAt && Boolean(row.canTransfer ?? (r.data?.canManageAll || row.assignedUserId === l.scope?.actorUserId));
const __trEligible = __niDisplayed.filter(__trCanRow);
const __trSelectedList = __trEligible.filter(row => Boolean(__trSel[row.id])).map(row => ({id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName}));
const __trAllSelected = __trEligible.length > 0 && __trSelectedList.length === __trEligible.length;
const __trSomeSelected = __trSelectedList.length > 0 && __trSelectedList.length < __trEligible.length;
const __trHasBatch = __trEligible.length > 0;
const __trExitBatch = () => { __setTrBatchMode(!1); __setTrSel({}); __trAnchorRef.current = null; };
const __trEnterBatch = () => { if (__trEligible.length === 0) return; __setTrBatchMode(!0); __setTrSel({}); __trAnchorRef.current = null; };
const __trToggleRow = (row, useShift) => {
  if (!__trCanRow(row)) return;
  __setTrSel(prev => {
    const next = { ...prev };
    const nextChecked = !prev[row.id];
    const anchorId = __trAnchorRef.current;
    if (useShift && anchorId !== null && anchorId !== row.id) {
      const sIdx = __niDisplayed.findIndex(x => x.id === anchorId);
      const eIdx = __niDisplayed.findIndex(x => x.id === row.id);
      if (sIdx !== -1 && eIdx !== -1) {
        const [from, to] = sIdx < eIdx ? [sIdx, eIdx] : [eIdx, sIdx];
        for (const item of __niDisplayed.slice(from, to + 1)) {
          if (!__trCanRow(item)) continue;
          if (nextChecked) next[item.id] = {id:item.id,name:item.name,grade:item.grade,version:item.version,assignedUserId:item.assignedUserId,assignedName:item.assignedName};
          else delete next[item.id];
        }
        return next;
      }
    }
    if (nextChecked) next[row.id] = {id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName};
    else delete next[row.id];
    return next;
  });
  __trAnchorRef.current = row.id;
};
const __trToggleAll = () => {
  if (__trAllSelected) { __setTrSel({}); }
  else {
    const next = {};
    for (const row of __trEligible) next[row.id] = {id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName};
    __setTrSel(next);
  }
  __trAnchorRef.current = null;
};
c.useEffect(() => { __setTrBatchMode(!1); __setTrSel({}); __trAnchorRef.current = null; }, [l.identityKey]);
c.useEffect(() => { __setTrSel({}); __trAnchorRef.current = null; }, [X, U, __apUnreadOnly]);
c.useEffect(() => { if (__trBatchMode && __niListReady && __trEligible.length === 0) { __setTrBatchMode(!1); __setTrSel({}); __trAnchorRef.current = null; } }, [__trBatchMode, __niListReady, __trEligible.length]);
c.useEffect(() => {
  if (!__trBatchMode) return;
  const onKey = ev => {
    if (ev.key !== "Escape") return;
    if (__trModal || w || i) return;
    ev.preventDefault();
    __setTrBatchMode(!1); __setTrSel({}); __trAnchorRef.current = null;
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}, [__trBatchMode, __trModal, w, i]);

return e.jsx(Zs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:380",children:e.jsxs(xa,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:381",className:"customer-list-page"+(__trBatchMode?" customer-list-page--batch":""),"data-batch-mode":__trBatchMode?"true":void 0,`,
  },
  {
    name: "vt-toolbar-batch-toggle",
    from: `e.jsx(te,{type:"button",variant:"outline",className:"customer-list-control customer-list-transfer-btn"+(Object.keys(__trSel).length>0?" customer-list-transfer-btn--active":""),disabled:!s||r.isPending||r.isError,onClick:()=>{const __list=Object.values(__trSel);if(__list.length===0){M.info("请先在列表左侧勾选要转移的客户，或直接点击客户行右侧的「转移」按钮");return}__setTrModal(__list)},children:Object.keys(__trSel).length>0?"转移负责人 ("+Object.keys(__trSel).length+")":"转移负责人"})`,
    to: `(__trHasBatch||__trBatchMode?e.jsx(te,{type:"button",variant:"outline","data-testid":"customer-batch-toggle-button","aria-pressed":__trBatchMode,className:"customer-list-control customer-list-batch-btn"+(__trBatchMode?" customer-list-batch-btn--active":""),disabled:!s||r.isPending||r.isError,onClick:()=>__trBatchMode?__trExitBatch():__trEnterBatch(),children:__trBatchMode?"退出批量":"批量操作"}):null)`,
  },
  {
    name: "vt-table-colgroup-thead",
    from: `Object.keys(__trSel).length>0?e.jsxs("div",{className:"customer-list-selection-bar",role:"region","aria-label":"批量选择操作栏",children:[e.jsxs("div",{className:"customer-list-selection-bar__info",children:[e.jsx("span",{className:"customer-list-selection-bar__count",children:"已选择 "+Object.keys(__trSel).length+" 个客户"}),e.jsx("button",{type:"button",className:"customer-list-selection-bar__clear",onClick:()=>__setTrSel({}),children:"清空选择"})]}),e.jsx("button",{type:"button",className:"customer-list-selection-bar__action",onClick:()=>__setTrModal(Object.values(__trSel)),children:"转移负责人 ("+Object.keys(__trSel).length+")"})]}):null,e.jsx("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:664",ref:V,className:"customer-list-table-scroll","data-page-memory-scroll":"customer-list-table",role:"region",tabIndex:0,"aria-label":"客户列表，可横向滚动查看全部列",children:e.jsxs(la,{style: { minWidth: "var(--customer-list-table-min-width, 1370px)" },"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:665",className:"admin-table-readable customer-list-table",containerClassName:"customer-list-table-inner","aria-label":"客户列表",children:[e.jsxs("colgroup",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:666",children:[e.jsx("col",{className:"customer-list-col-select"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:667",className:"customer-list-col-name"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:668",className:"customer-list-col-industry"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:669",className:"customer-list-col-contacts"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:670",className:"customer-list-col-stage"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:671",className:"customer-list-col-owner"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:672",className:"customer-list-col-supply"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:673",className:"customer-list-col-demand"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:674",className:"customer-list-col-actions"})]}),e.jsx(oa,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:676",children:e.jsxs(_s,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:677",className:"bg-slate-50 hover:bg-slate-50",children:[e.jsx(es,{className:"customer-list-select-column",children:(()=>{const __elig=__niDisplayed.filter(row=>!row.archivedAt&&Boolean(row.canTransfer??(r.data?.canManageAll||row.assignedUserId===l.scope?.actorUserId)));const __all=__elig.length>0&&__elig.every(row=>Boolean(__trSel[row.id]));return e.jsx("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"全选当前页可转移客户",disabled:__elig.length===0,checked:__all,onChange:ev=>{if(ev.target.checked){const __next={...__trSel};for(const row of __elig)__next[row.id]={id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName};__setTrSel(__next)}else{const __next={...__trSel};for(const row of __elig)delete __next[row.id];__setTrSel(__next)}}})})()}),`,
    to: `e.jsx("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:664",ref:V,className:"customer-list-table-scroll","data-page-memory-scroll":"customer-list-table",role:"region",tabIndex:0,"aria-label":"客户列表，可横向滚动查看全部列",children:e.jsxs(la,{"data-batch-mode":__trBatchMode?"true":void 0,style:{minWidth:__trBatchMode?"var(--customer-list-table-min-width-batch, 1370px)":"var(--customer-list-table-min-width, 1332px)"},"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:665",className:"admin-table-readable customer-list-table",containerClassName:"customer-list-table-inner","aria-label":"客户列表",children:[e.jsxs("colgroup",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:666",children:[__trBatchMode?e.jsx("col",{className:"customer-list-col-select"}):null,e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:667",className:"customer-list-col-name"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:668",className:"customer-list-col-industry"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:669",className:"customer-list-col-contacts"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:670",className:"customer-list-col-stage"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:671",className:"customer-list-col-owner"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:672",className:"customer-list-col-supply"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:673",className:"customer-list-col-demand"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:674",className:"customer-list-col-actions"})]}),e.jsx(oa,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:676",children:e.jsxs(_s,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:677",className:"bg-slate-50 hover:bg-slate-50",children:[__trBatchMode?e.jsx(es,{className:"customer-list-select-column",children:e.jsx("input",{ref:el=>{if(el)el.indeterminate=__trSomeSelected},type:"checkbox",className:"customer-list-checkbox","aria-label":"全选本页可转移客户",disabled:__trEligible.length===0,checked:__trAllSelected,onChange:()=>__trToggleAll()})}):null,`,
  },
  {
    name: "vt-row-select-and-name-guard",
    from: `return e.jsxs(_s,{"data-customer-unread":__niRows.getRow("customer:"+D.id).isNew?"true":void 0,"data-customer-selected":__rowChecked?"true":void 0,ref:__niRows.getRow("customer:"+D.id).ref,"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:707","data-page-memory-row":String(D.id),children:[e.jsx(Je,{className:"customer-list-select-column",children:e.jsx("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"选择客户："+(D.name||"未命名客户"),disabled:!__rowCanTr,title:__rowCanTr?"勾选用于批量转移负责人":"仅原负责人、本组组长或超级管理员可转移该客户",checked:__rowChecked,onChange:ev=>{__setTrSel(prev=>{const next={...prev};if(ev.target.checked)next[D.id]={id:D.id,name:D.name,grade:D.grade,version:D.version,assignedUserId:D.assignedUserId,assignedName:D.assignedName};else delete next[D.id];return next})}})}),e.jsxs(Je,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:708",children:[e.jsxs("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:709",className:"customer-list-name-line",children:[[e.jsx("button",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:710",type:"button",className:"customer-list-name min-w-0 truncate text-left font-medium hover:underline",title:D.name||"未命名客户",onClick:()=>t(\`/customers/\${D.id}\`),children:D.name?.trim()||"未命名客户"})`,
    to: `return e.jsxs(_s,{"data-customer-unread":__niRows.getRow("customer:"+D.id).isNew?"true":void 0,"data-batch-selectable":__trBatchMode&&__rowCanTr?"true":void 0,"data-customer-selected":__trBatchMode&&__rowChecked?"true":void 0,onClick:__trBatchMode&&__rowCanTr?ev=>{const tg=ev.target;if(tg&&tg.closest&&tg.closest("button, a, input, select, textarea, label, [role='button']"))return;__trToggleRow(D,ev.shiftKey)}:void 0,ref:__niRows.getRow("customer:"+D.id).ref,"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:707","data-page-memory-row":String(D.id),children:[__trBatchMode?e.jsx(Je,{className:"customer-list-select-column",children:e.jsx("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"选择客户："+(D.name||"未命名客户"),disabled:!__rowCanTr,title:__rowCanTr?"勾选以批量转移负责人（按住 Shift 可连选）":"仅原负责人、本组组长或超级管理员可转移该客户",checked:__rowChecked,onClick:ev=>{ev.stopPropagation();__trShiftRef.current=ev.shiftKey},onChange:()=>{const sh=__trShiftRef.current;__trShiftRef.current=!1;__trToggleRow(D,sh)}})}):null,e.jsxs(Je,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:708",children:[e.jsxs("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:709",className:"customer-list-name-line",children:[[e.jsx("button",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:710",type:"button",className:"customer-list-name min-w-0 truncate text-left font-medium hover:underline",title:__trBatchMode?(__rowCanTr?"点击勾选/取消勾选（按住 Shift 可连选）":"该客户当前不可批量转移"):(D.name||"未命名客户"),onClick:ev=>{if(__trBatchMode){ev.stopPropagation();if(__rowCanTr)__trToggleRow(D,ev.shiftKey);return}t(\`/customers/\${D.id}\`)},children:D.name?.trim()||"未命名客户"})`,
  },
  {
    name: "vt-floating-dock-and-auto-exit",
    from: `__trModal&&__trModal.length>0?e.jsx(__D51CustomerTransferModal20261207,{open:!0,onOpenChange:ev=>{if(!ev)__setTrModal(null)},customers:__trModal,targets:r.data?.transferTargets??r.data?.members??[],trpcClient:H,toastApi:M,onSuccess:async()=>{__setTrSel({});await a.customer.list.invalidate();void __niRows?.query?.refetch?.();void __niRows?.retrySummary?.();if(__apUnreadOnly)void __apUnreadCustomers?.retry?.()}}):null`,
    to: `__trBatchMode?e.jsxs("div",{className:"customer-list-batch-dock","data-testid":"customer-batch-dock",role:"region","aria-label":"批量操作栏",children:[e.jsxs("span",{className:"customer-list-batch-dock__summary","aria-live":"polite",children:["已选 ",e.jsx("b",{children:__trSelectedList.length})," 项"]}),e.jsx("span",{className:"customer-list-batch-dock__divider","aria-hidden":"true"}),e.jsx("button",{type:"button",className:"customer-list-batch-dock__link",disabled:__trEligible.length===0,onClick:__trToggleAll,children:__trAllSelected?"取消全选":"全选本页"}),__trSelectedList.length>0?e.jsx("button",{type:"button",className:"customer-list-batch-dock__link",onClick:()=>{__setTrSel({});__trAnchorRef.current=null},children:"清空"}):null,e.jsx("span",{className:"customer-list-batch-dock__divider","aria-hidden":"true"}),e.jsx("button",{type:"button","data-testid":"customer-batch-transfer-button",className:"customer-list-batch-dock__primary",disabled:__trSelectedList.length===0,onClick:()=>__setTrModal(__trSelectedList),children:__trSelectedList.length>0?"转移负责人 ("+__trSelectedList.length+")":"转移负责人"}),e.jsx("button",{type:"button",className:"customer-list-batch-dock__exit",title:"退出批量选择 (Esc)",onClick:__trExitBatch,children:"退出"})]}):null,__trModal&&__trModal.length>0?e.jsx(__D51CustomerTransferModal20261207,{open:!0,onOpenChange:ev=>{if(!ev)__setTrModal(null)},customers:__trModal,targets:r.data?.transferTargets??r.data?.members??[],trpcClient:H,toastApi:M,onSuccess:async()=>{__trExitBatch();await a.customer.list.invalidate();void __niRows?.query?.refetch?.();void __niRows?.retrySummary?.();if(__apUnreadOnly)void __apUnreadCustomers?.retry?.()}}):null`,
  },
];

const asset0After = applyHunksWithInverseCheck(asset0Before, asset0Hunks, "ASSET0_VT");
const asset0Hash = sha256(Buffer.from(asset0After, "utf8"));
const asset0OutName = `BusinessWorkbenchPage-batch-select-${asset0Hash.slice(0, 24)}.js`;
const asset0OutPath = path.join(ASSETS_OUT, asset0OutName);
fs.writeFileSync(asset0OutPath, asset0After, "utf8");
execFileSync("node", ["--check", asset0OutPath]);

// ============================================================================
// 2. Patch ASSET1 (Jw component)
// ============================================================================
const asset1Before = fs.readFileSync(path.join(BASELINE_DIR, "assets", LIVE_ASSET1_NAME), "utf8");
const asset1Hunks = [
  {
    name: "jw-state-batch-mode",
    from: `[__trSel,__setTrSel]=M({}),[__trModal,__setTrModal]=M(null);`,
    to: `[__trSel,__setTrSel]=M({}),[__trModal,__setTrModal]=M(null),[__trBatchMode,__setTrBatchMode]=M(!1),__trAnchorRef=b(null),__trShiftRef=b(!1);`,
  },
  {
    name: "jw-batch-helpers-and-effects",
    from: `const __niDisplayed = __niPageRows;

return t(ot,{children:n(yt,{className:"customer-list-page",`,
    to: `const __niDisplayed = __niPageRows;
const __trCanRow = row => !row.archivedAt && Boolean(row.canTransfer ?? (s.data?.canManageAll || row.assignedUserId === i.scope?.actorUserId));
const __trEligible = __niDisplayed.filter(__trCanRow);
const __trSelectedList = __trEligible.filter(row => Boolean(__trSel[row.id])).map(row => ({id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName}));
const __trAllSelected = __trEligible.length > 0 && __trSelectedList.length === __trEligible.length;
const __trSomeSelected = __trSelectedList.length > 0 && __trSelectedList.length < __trEligible.length;
const __trHasBatch = __trEligible.length > 0;
const __trExitBatch = () => { __setTrBatchMode(!1); __setTrSel({}); __trAnchorRef.current = null; };
const __trEnterBatch = () => { if (__trEligible.length === 0) return; __setTrBatchMode(!0); __setTrSel({}); __trAnchorRef.current = null; };
const __trToggleRow = (row, useShift) => {
  if (!__trCanRow(row)) return;
  __setTrSel(prev => {
    const next = { ...prev };
    const nextChecked = !prev[row.id];
    const anchorId = __trAnchorRef.current;
    if (useShift && anchorId !== null && anchorId !== row.id) {
      const sIdx = __niDisplayed.findIndex(x => x.id === anchorId);
      const eIdx = __niDisplayed.findIndex(x => x.id === row.id);
      if (sIdx !== -1 && eIdx !== -1) {
        const [from, to] = sIdx < eIdx ? [sIdx, eIdx] : [eIdx, sIdx];
        for (const item of __niDisplayed.slice(from, to + 1)) {
          if (!__trCanRow(item)) continue;
          if (nextChecked) next[item.id] = {id:item.id,name:item.name,grade:item.grade,version:item.version,assignedUserId:item.assignedUserId,assignedName:item.assignedName};
          else delete next[item.id];
        }
        return next;
      }
    }
    if (nextChecked) next[row.id] = {id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName};
    else delete next[row.id];
    return next;
  });
  __trAnchorRef.current = row.id;
};
const __trToggleAll = () => {
  if (__trAllSelected) { __setTrSel({}); }
  else {
    const next = {};
    for (const row of __trEligible) next[row.id] = {id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName};
    __setTrSel(next);
  }
  __trAnchorRef.current = null;
};
h(() => { __setTrBatchMode(!1); __setTrSel({}); __trAnchorRef.current = null; }, [i.identityKey]);
h(() => { __setTrSel({}); __trAnchorRef.current = null; }, [D, r, __apUnreadOnly]);
h(() => { if (__trBatchMode && __niListReady && __trEligible.length === 0) { __setTrBatchMode(!1); __setTrSel({}); __trAnchorRef.current = null; } }, [__trBatchMode, __niListReady, __trEligible.length]);
h(() => {
  if (!__trBatchMode) return;
  const onKey = ev => {
    if (ev.key !== "Escape") return;
    if (__trModal || Ut || v) return;
    ev.preventDefault();
    __setTrBatchMode(!1); __setTrSel({}); __trAnchorRef.current = null;
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}, [__trBatchMode, __trModal, Ut, v]);

return t(ot,{children:n(yt,{className:"customer-list-page"+(__trBatchMode?" customer-list-page--batch":""),"data-batch-mode":__trBatchMode?"true":void 0,`,
  },
  {
    name: "jw-toolbar-batch-toggle",
    from: `t(_,{type:"button",variant:"outline",className:"customer-list-control customer-list-transfer-btn"+(Object.keys(__trSel).length>0?" customer-list-transfer-btn--active":""),disabled:!l||s.isPending||s.isError,onClick:()=>{let __list=Object.values(__trSel);if(__list.length===0){Ee.info("\\u8BF7\\u5148\\u5728\\u5217\\u8868\\u5DE6\\u4FA7\\u52FE\\u9009\\u8981\\u8F6C\\u79FB\\u7684\\u5BA2\\u6237\\uFF0C\\u6216\\u76F4\\u63A5\\u70B9\\u51FB\\u5BA2\\u6237\\u884C\\u53F3\\u4FA7\\u7684\\u300C\\u8F6C\\u79FB\\u300D\\u6309\\u94AE");return}__setTrModal(__list)},children:Object.keys(__trSel).length>0?"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA ("+Object.keys(__trSel).length+")":"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA"})`,
    to: `(__trHasBatch||__trBatchMode?t(_,{type:"button",variant:"outline","data-testid":"customer-batch-toggle-button","aria-pressed":__trBatchMode,className:"customer-list-control customer-list-batch-btn"+(__trBatchMode?" customer-list-batch-btn--active":""),disabled:!l||s.isPending||s.isError,onClick:()=>__trBatchMode?__trExitBatch():__trEnterBatch(),children:__trBatchMode?"\\u9000\\u51FA\\u6279\\u91CF":"\\u6279\\u91CF\\u64CD\\u4F5C"}):null)`,
  },
  {
    name: "jw-table-colgroup-thead",
    from: `Object.keys(__trSel).length>0?n("div",{className:"customer-list-selection-bar",role:"region","aria-label":"\\u6279\\u91CF\\u9009\\u62E9\\u64CD\\u4F5C\\u680F",children:[n("div",{className:"customer-list-selection-bar__info",children:[t("span",{className:"customer-list-selection-bar__count",children:"\\u5DF2\\u9009\\u62E9 "+Object.keys(__trSel).length+" \\u4E2A\\u5BA2\\u6237"}),t("button",{type:"button",className:"customer-list-selection-bar__clear",onClick:()=>__setTrSel({}),children:"\\u6E05\\u7A7A\\u9009\\u62E9"})]}),t("button",{type:"button",className:"customer-list-selection-bar__action",onClick:()=>__setTrModal(Object.values(__trSel)),children:"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA ("+Object.keys(__trSel).length+")"})]}):null,t("div",{ref:ke,className:"customer-list-table-scroll","data-page-memory-scroll":"customer-list-table",role:"region",tabIndex:0,"aria-label":"\\u5BA2\\u6237\\u5217\\u8868\\uFF0C\\u53EF\\u6A2A\\u5411\\u6EDA\\u52A8\\u67E5\\u770B\\u5168\\u90E8\\u5217",children:n(ht,{style: { minWidth: "var(--customer-list-table-min-width, 1370px)" },className:"admin-table-readable customer-list-table",containerClassName:"customer-list-table-inner","aria-label":"\\u5BA2\\u6237\\u5217\\u8868",children:[n("colgroup",{children:[t("col",{className:"customer-list-col-select"}),t("col",{className:"customer-list-col-name"}),t("col",{className:"customer-list-col-industry"}),t("col",{className:"customer-list-col-contacts"}),t("col",{className:"customer-list-col-stage"}),t("col",{className:"customer-list-col-owner"}),t("col",{className:"customer-list-col-supply"}),t("col",{className:"customer-list-col-demand"}),t("col",{className:"customer-list-col-actions"})]}),t(Lt,{children:n(Ie,{className:"bg-slate-50 hover:bg-slate-50",children:[t(I,{className:"customer-list-select-column",children:(()=>{let __elig=__niDisplayed.filter(row=>!row.archivedAt&&Boolean(row.canTransfer??(s.data?.canManageAll||row.assignedUserId===i.scope?.actorUserId)));let __all=__elig.length>0&&__elig.every(row=>Boolean(__trSel[row.id]));return t("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"\\u5168\\u9009\\u5F53\\u524D\\u9875\\u53EF\\u8F6C\\u79FB\\u5BA2\\u6237",disabled:__elig.length===0,checked:__all,onChange:ev=>{if(ev.target.checked){let __next={...__trSel};for(let row of __elig)__next[row.id]={id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName};__setTrSel(__next)}else{let __next={...__trSel};for(let row of __elig)delete __next[row.id];__setTrSel(__next)}}})})()}),`,
    to: `t("div",{ref:ke,className:"customer-list-table-scroll","data-page-memory-scroll":"customer-list-table",role:"region",tabIndex:0,"aria-label":"\\u5BA2\\u6237\\u5217\\u8868\\uFF0C\\u53EF\\u6A2A\\u5411\\u6EDA\\u52A8\\u67E5\\u770B\\u5168\\u90E8\\u5217",children:n(ht,{"data-batch-mode":__trBatchMode?"true":void 0,style:{minWidth:__trBatchMode?"var(--customer-list-table-min-width-batch, 1370px)":"var(--customer-list-table-min-width, 1332px)"},className:"admin-table-readable customer-list-table",containerClassName:"customer-list-table-inner","aria-label":"\\u5BA2\\u6237\\u5217\\u8868",children:[n("colgroup",{children:[__trBatchMode?t("col",{className:"customer-list-col-select"}):null,t("col",{className:"customer-list-col-name"}),t("col",{className:"customer-list-col-industry"}),t("col",{className:"customer-list-col-contacts"}),t("col",{className:"customer-list-col-stage"}),t("col",{className:"customer-list-col-owner"}),t("col",{className:"customer-list-col-supply"}),t("col",{className:"customer-list-col-demand"}),t("col",{className:"customer-list-col-actions"})]}),t(Lt,{children:n(Ie,{className:"bg-slate-50 hover:bg-slate-50",children:[__trBatchMode?t(I,{className:"customer-list-select-column",children:t("input",{ref:el=>{if(el)el.indeterminate=__trSomeSelected},type:"checkbox",className:"customer-list-checkbox","aria-label":"\\u5168\\u9009\\u672C\\u9875\\u53EF\\u8F6C\\u79FB\\u5BA2\\u6237",disabled:__trEligible.length===0,checked:__trAllSelected,onChange:()=>__trToggleAll()})}):null,`,
  },
  {
    name: "jw-row-select-and-name-guard",
    from: `return n(Ie,{"data-customer-unread":__niRows.getRow("customer:"+e.id).isNew?"true":void 0,"data-customer-selected":__rowChecked?"true":void 0,ref:__niRows.getRow("customer:"+e.id).ref,"data-page-memory-row":String(e.id),children:[t(x,{className:"customer-list-select-column",children:t("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"\\u9009\\u62E9\\u5BA2\\u6237\\uFF1A"+(e.name||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"),disabled:!__rowCanTr,title:__rowCanTr?"\\u52FE\\u9009\\u7528\\u4E8E\\u6279\\u91CF\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA":"\\u4EC5\\u539F\\u8D1F\\u8D23\\u4EBA\\u3001\\u672C\\u7EC4\\u7EC4\\u957F\\u6216\\u8D85\\u7EA7\\u7BA1\\u7406\\u5458\\u53EF\\u8F6C\\u79FB\\u8BE5\\u5BA2\\u6237",checked:__rowChecked,onChange:ev=>{__setTrSel(prev=>{let next={...prev};if(ev.target.checked)next[e.id]={id:e.id,name:e.name,grade:e.grade,version:e.version,assignedUserId:e.assignedUserId,assignedName:e.assignedName};else delete next[e.id];return next})}})}),n(x,{children:[n("div",{className:"customer-list-name-line",children:[[t("button",{type:"button",className:"customer-list-name min-w-0 truncate text-left font-medium hover:underline",title:\`\\u6253\\u5F00\\u5BA2\\u6237\\u5DE5\\u4F5C\\u53F0\\uFF1A\${e.name||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"}\`,"aria-label":\`\\u6253\\u5F00\\u5BA2\\u6237\\u5DE5\\u4F5C\\u53F0\\uFF1A\${e.name||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"}\`,onClick:()=>m(me(e.id,"overview")),children:e.name?.trim()||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"})`,
    to: `return n(Ie,{"data-customer-unread":__niRows.getRow("customer:"+e.id).isNew?"true":void 0,"data-batch-selectable":__trBatchMode&&__rowCanTr?"true":void 0,"data-customer-selected":__trBatchMode&&__rowChecked?"true":void 0,onClick:__trBatchMode&&__rowCanTr?ev=>{const tg=ev.target;if(tg&&tg.closest&&tg.closest("button, a, input, select, textarea, label, [role='button']"))return;__trToggleRow(e,ev.shiftKey)}:void 0,ref:__niRows.getRow("customer:"+e.id).ref,"data-page-memory-row":String(e.id),children:[__trBatchMode?t(x,{className:"customer-list-select-column",children:t("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"\\u9009\\u62E9\\u5BA2\\u6237\\uFF1A"+(e.name||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"),disabled:!__rowCanTr,title:__rowCanTr?"\\u52FE\\u9009\\u4EE5\\u6279\\u91CF\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA\\uFF08\\u6309\\u4F4F Shift \\u53EF\\u8FDE\\u9009\\uFF09":"\\u4EC5\\u539F\\u8D1F\\u8D23\\u4EBA\\u3001\\u672C\\u7EC4\\u7EC4\\u957F\\u6216\\u8D85\\u7EA7\\u7BA1\\u7406\\u5458\\u53EF\\u8F6C\\u79FB\\u8BE5\\u5BA2\\u6237",checked:__rowChecked,onClick:ev=>{ev.stopPropagation();__trShiftRef.current=ev.shiftKey},onChange:()=>{const sh=__trShiftRef.current;__trShiftRef.current=!1;__trToggleRow(e,sh)}})}):null,n(x,{children:[n("div",{className:"customer-list-name-line",children:[[t("button",{type:"button",className:"customer-list-name min-w-0 truncate text-left font-medium hover:underline",title:__trBatchMode?(__rowCanTr?"\\u70B9\\u51FB\\u52FE\\u9009/\\u53D6\\u6D88\\u52FE\\u9009\\uFF08\\u6309\\u4F4F Shift \\u53EF\\u8FDE\\u9009\\uFF09":"\\u8BE5\\u5BA2\\u6237\\u5F53\\u524D\\u4E0D\\u53EF\\u6279\\u91CF\\u8F6C\\u79FB"):\`\\u6253\\u5F00\\u5BA2\\u6237\\u5DE5\\u4F5C\\u53F0\\uFF1A\${e.name||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"}\`,"aria-label":__trBatchMode?\`\\u52FE\\u9009\\u5BA2\\u6237\\uFF1A\${e.name||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"}\`:\`\\u6253\\u5F00\\u5BA2\\u6237\\u5DE5\\u4F5C\\u53F0\\uFF1A\${e.name||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"}\`,onClick:ev=>{if(__trBatchMode){ev.stopPropagation();if(__rowCanTr)__trToggleRow(e,ev.shiftKey);return}m(me(e.id,"overview"))},children:e.name?.trim()||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"})`,
  },
  {
    name: "jw-floating-dock-and-auto-exit",
    from: `__trModal&&__trModal.length>0?t(__D51CustomerTransferModal20261207,{open:!0,onOpenChange:ev=>{if(!ev)__setTrModal(null)},customers:__trModal,targets:s.data?.transferTargets??s.data?.members??[],trpcClient:Y,toastApi:Ee,onSuccess:async()=>{__setTrSel({});await y.customer.list.invalidate();void __niRows?.query?.refetch?.();void __niRows?.retrySummary?.();if(__apUnreadOnly)void __apUnreadCustomers?.retry?.()}}):null`,
    to: `__trBatchMode?n("div",{className:"customer-list-batch-dock","data-testid":"customer-batch-dock",role:"region","aria-label":"\\u6279\\u91CF\\u64CD\\u4F5C\\u680F",children:[n("span",{className:"customer-list-batch-dock__summary","aria-live":"polite",children:["\\u5DF2\\u9009 ",t("b",{children:__trSelectedList.length})," \\u9879"]}),t("span",{className:"customer-list-batch-dock__divider","aria-hidden":"true"}),t("button",{type:"button",className:"customer-list-batch-dock__link",disabled:__trEligible.length===0,onClick:__trToggleAll,children:__trAllSelected?"\\u53D6\\u6D88\\u5168\\u9009":"\\u5168\\u9009\\u672C\\u9875"}),__trSelectedList.length>0?t("button",{type:"button",className:"customer-list-batch-dock__link",onClick:()=>{__setTrSel({});__trAnchorRef.current=null},children:"\\u6E05\\u7A7A"}):null,t("span",{className:"customer-list-batch-dock__divider","aria-hidden":"true"}),t("button",{type:"button","data-testid":"customer-batch-transfer-button",className:"customer-list-batch-dock__primary",disabled:__trSelectedList.length===0,onClick:()=>__setTrModal(__trSelectedList),children:__trSelectedList.length>0?"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA ("+__trSelectedList.length+")":"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA"}),t("button",{type:"button",className:"customer-list-batch-dock__exit",title:"\\u9000\\u51FA\\u6279\\u91CF\\u9009\\u62E9 (Esc)",onClick:__trExitBatch,children:"\\u9000\\u51FA"})]}):null,__trModal&&__trModal.length>0?t(__D51CustomerTransferModal20261207,{open:!0,onOpenChange:ev=>{if(!ev)__setTrModal(null)},customers:__trModal,targets:s.data?.transferTargets??s.data?.members??[],trpcClient:Y,toastApi:Ee,onSuccess:async()=>{__trExitBatch();await y.customer.list.invalidate();void __niRows?.query?.refetch?.();void __niRows?.retrySummary?.();if(__apUnreadOnly)void __apUnreadCustomers?.retry?.()}}):null`,
  },
];

const asset1After = applyHunksWithInverseCheck(asset1Before, asset1Hunks, "ASSET1_JW");
const asset1Hash = sha256(Buffer.from(asset1After, "utf8"));
const asset1OutName = `BusinessWorkbenchPage-batch-select-${asset1Hash.slice(0, 24)}.js`;
const asset1OutPath = path.join(ASSETS_OUT, asset1OutName);
fs.writeFileSync(asset1OutPath, asset1After, "utf8");
execFileSync("node", ["--check", asset1OutPath]);

// ============================================================================
// 3. Build replacement additive CSS (keeps TransferModal CSS verbatim + dual 8/9-col CSS)
// ============================================================================
const liveCssBefore = fs.readFileSync(path.join(BASELINE_DIR, "assets", LIVE_CSS_NAME), "utf8");
const splitMarker = "/* Override legacy 8-column nth-child rules";
const splitIdx = liveCssBefore.indexOf(splitMarker);
if (splitIdx === -1) throw new Error("CSS split marker not found");
const modalCssPreserved = liveCssBefore.slice(0, splitIdx);

const schemeACss = `/* customer-batch-select-20261208: Scheme A explicit batch mode (8-col default / 9-col batch) */
.customer-list-page {
  --customer-list-demand-width: 128px;
  --customer-list-actions-width: 108px;
  --customer-list-table-min-width: 1332px;
  --customer-list-table-max-width: 1412px;
  --customer-list-table-min-width-batch: 1370px;
  --customer-list-table-max-width-batch: 1450px;
}
.customer-list-page.customer-list-page--batch {
  padding-bottom: 72px;
}
.customer-list-page .customer-list-table {
  min-width: var(--customer-list-table-min-width);
  max-width: var(--customer-list-table-max-width);
}
.customer-list-page .customer-list-table[data-batch-mode="true"] {
  min-width: var(--customer-list-table-min-width-batch);
  max-width: var(--customer-list-table-max-width-batch);
}

/* Default 8-column mode: col 6 = supply, col 7 = demand (sticky), col 8 = actions (sticky) */
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) :is(th, td).customer-list-supply-column,
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) :is(th, td):nth-child(6) {
  width: 232px;
  min-width: 232px;
  max-width: none;
  position: static;
  right: auto;
  background: transparent;
  box-shadow: none;
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
}
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) :is(th, td).customer-list-demand-column,
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) :is(th, td):nth-child(7) {
  box-sizing: border-box;
  width: var(--customer-list-demand-width);
  min-width: var(--customer-list-demand-width);
  max-width: var(--customer-list-demand-width);
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;
  position: sticky;
  right: var(--customer-list-actions-width);
  z-index: 2;
  background: #ffffff;
  box-shadow: -1px 0 0 #e2e8f0;
}
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) thead :is(th, td).customer-list-demand-column,
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) thead :is(th, td):nth-child(7) {
  background: #f8fafc;
  z-index: 3;
}
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) :is(th, td).customer-list-actions-column,
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) :is(th, td):nth-child(8) {
  box-sizing: border-box;
  width: var(--customer-list-actions-width);
  min-width: var(--customer-list-actions-width);
  max-width: var(--customer-list-actions-width);
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;
  position: sticky;
  right: 0;
  z-index: 2;
  background: #ffffff;
}
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) thead :is(th, td).customer-list-actions-column,
.customer-list-page .customer-list-table:not([data-batch-mode="true"]) thead :is(th, td):nth-child(8) {
  background: #f8fafc;
  z-index: 3;
}
@container customer-list-scroll (width < 1332px) {
  .customer-list-page .customer-list-table:not([data-batch-mode="true"]) :is(th, td):is(.customer-list-demand-column, .customer-list-actions-column, :nth-child(7), :nth-child(8)) {
    position: static;
    right: auto;
    z-index: auto;
    box-shadow: none;
  }
}

/* Batch 9-column mode: col 1 = select (38px), col 6 = owner (96px), col 7 = supply (232px), col 8 = demand (sticky), col 9 = actions (sticky) */
.customer-list-page .customer-list-col-select { width: 38px; }
.customer-list-page .customer-list-table[data-batch-mode="true"] :is(th, td).customer-list-select-column {
  width: 38px;
  min-width: 38px;
  max-width: 38px;
  padding-left: 10px;
  padding-right: 4px;
  text-align: center;
  vertical-align: middle;
}
.customer-list-page .customer-list-table[data-batch-mode="true"] :is(th, td):nth-child(6) {
  width: 96px;
  min-width: 96px;
  max-width: none;
  position: static;
  right: auto;
  background: transparent;
  box-shadow: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.customer-list-page .customer-list-table[data-batch-mode="true"] :is(th, td):nth-child(7),
.customer-list-page .customer-list-table[data-batch-mode="true"] :is(th, td).customer-list-supply-column {
  width: 232px;
  min-width: 232px;
  max-width: none;
  position: static;
  right: auto;
  background: transparent;
  box-shadow: none;
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
}
.customer-list-page .customer-list-table[data-batch-mode="true"] :is(th, td):nth-child(8),
.customer-list-page .customer-list-table[data-batch-mode="true"] :is(th, td).customer-list-demand-column {
  box-sizing: border-box;
  width: var(--customer-list-demand-width);
  min-width: var(--customer-list-demand-width);
  max-width: var(--customer-list-demand-width);
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;
  position: sticky;
  right: var(--customer-list-actions-width);
  z-index: 2;
  background: #ffffff;
  box-shadow: -1px 0 0 #e2e8f0;
}
.customer-list-page .customer-list-table[data-batch-mode="true"] thead :is(th, td):nth-child(8),
.customer-list-page .customer-list-table[data-batch-mode="true"] thead :is(th, td).customer-list-demand-column {
  background: #f8fafc;
  z-index: 3;
}
.customer-list-page .customer-list-table[data-batch-mode="true"] :is(th, td):nth-child(9),
.customer-list-page .customer-list-table[data-batch-mode="true"] :is(th, td).customer-list-actions-column {
  box-sizing: border-box;
  width: var(--customer-list-actions-width);
  min-width: var(--customer-list-actions-width);
  max-width: var(--customer-list-actions-width);
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;
  position: sticky;
  right: 0;
  z-index: 2;
  background: #ffffff;
}
.customer-list-page .customer-list-table[data-batch-mode="true"] thead :is(th, td):nth-child(9),
.customer-list-page .customer-list-table[data-batch-mode="true"] thead :is(th, td).customer-list-actions-column {
  background: #f8fafc;
  z-index: 3;
}
@container customer-list-scroll (width < 1370px) {
  .customer-list-page .customer-list-table[data-batch-mode="true"] :is(th, td):is(.customer-list-demand-column, .customer-list-actions-column, :nth-child(8), :nth-child(9)) {
    position: static;
    right: auto;
    z-index: auto;
    box-shadow: none;
  }
}

.customer-list-page .customer-list-checkbox {
  width: 15px;
  height: 15px;
  margin: 0;
  vertical-align: middle;
  accent-color: #185fa5;
  cursor: pointer;
}
.customer-list-page .customer-list-checkbox:disabled {
  cursor: not-allowed;
  opacity: 0.35;
}
.customer-list-page .customer-list-table tbody tr[data-batch-selectable="true"] {
  cursor: pointer;
}
.customer-list-page .customer-list-table[data-batch-mode="true"] .customer-list-name {
  text-decoration: none;
}
.customer-list-page .customer-list-table tbody tr[data-customer-selected="true"] > td,
.customer-list-page .customer-list-table tbody tr[data-customer-selected="true"] :is(.customer-list-demand-column, .customer-list-actions-column) {
  background: #eff6ff;
}
.customer-list-page .customer-list-table tbody tr:hover :is(.customer-list-demand-column, .customer-list-actions-column) {
  background: #f8fafc;
}
.customer-list-page .customer-list-table tbody tr[data-customer-selected="true"]:hover > td,
.customer-list-page .customer-list-table tbody tr[data-customer-selected="true"]:hover :is(.customer-list-demand-column, .customer-list-actions-column) {
  background: #e3f0ff;
}

.customer-list-page .customer-list-toolbar-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
}
.customer-list-page .customer-list-batch-btn {
  border-color: #cbd5e1;
  background: #ffffff;
  color: #334155;
  box-shadow: none;
}
.customer-list-page .customer-list-batch-btn:hover:not(:disabled) {
  background: #f8fafc;
  color: #0f172a;
}
.customer-list-page .customer-list-batch-btn--active {
  border-color: #185fa5;
  background: #e8f1fb;
  color: #185fa5;
}
.customer-list-page .customer-list-batch-btn--active:hover:not(:disabled) {
  background: #dbeafe;
  color: #0c447c;
}

.customer-list-page .customer-list-scope-chip {
  display: inline-flex;
  align-items: center;
  height: 36px;
  padding: 0 10px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #f8fafc;
  color: #334155;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}
.customer-list-page .customer-list-scope-chip:hover {
  background: #f1f5f9;
  color: #0f172a;
}
.customer-list-page .customer-list-scope-group {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}
.customer-list-page .customer-list-scope-divider {
  display: inline-block;
  width: 1px;
  height: 20px;
  background: #e2e8f0;
  flex-shrink: 0;
}

/* Floating bottom batch action dock */
.customer-list-page .customer-list-batch-dock {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  z-index: 50;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  max-width: calc(100vw - 32px);
  padding: 8px 14px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  background: #ffffff;
  box-shadow: 0 12px 32px -8px rgba(15, 23, 42, 0.22), 0 4px 10px -2px rgba(15, 23, 42, 0.08);
  font-size: var(--admin-content-font-body, 12px);
  color: #1e293b;
  white-space: nowrap;
}
.customer-list-page .customer-list-batch-dock__summary {
  font-size: 13px;
  color: #334155;
}
.customer-list-page .customer-list-batch-dock__summary b {
  color: #185fa5;
  font-weight: 600;
}
.customer-list-page .customer-list-batch-dock__divider {
  width: 1px;
  height: 16px;
  background: #e2e8f0;
  flex-shrink: 0;
}
.customer-list-page .customer-list-batch-dock__link {
  border: 0;
  background: transparent;
  padding: 2px 4px;
  font-size: 12px;
  color: #475569;
  cursor: pointer;
}
.customer-list-page .customer-list-batch-dock__link:hover:not(:disabled) {
  color: #185fa5;
  text-decoration: underline;
}
.customer-list-page .customer-list-batch-dock__link:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.customer-list-page .customer-list-batch-dock__primary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid #185fa5;
  border-radius: 6px;
  background: #185fa5;
  color: #ffffff;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.customer-list-page .customer-list-batch-dock__primary:hover:not(:disabled) {
  background: #0c447c;
  border-color: #0c447c;
}
.customer-list-page .customer-list-batch-dock__primary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.customer-list-page .customer-list-batch-dock__exit {
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 0 10px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #ffffff;
  color: #475569;
  font-size: 12px;
  cursor: pointer;
}
.customer-list-page .customer-list-batch-dock__exit:hover {
  background: #f8fafc;
  color: #0f172a;
}
`;

const newCssContent = modalCssPreserved + schemeACss;
const newCssHash = sha256(Buffer.from(newCssContent, "utf8"));
const newCssName = `customer-batch-select-20261208-${newCssHash.slice(0, 24)}.css`;
const newCssOutPath = path.join(ASSETS_OUT, newCssName);
fs.writeFileSync(newCssOutPath, newCssContent, "utf8");

// ============================================================================
// 4. Patch admin/dist/public/index.html
// ============================================================================
const htmlBefore = fs.readFileSync(LIVE_HTML_FILE, "utf8");
const oldAsset0Url = `/assets/${LIVE_ASSET0_NAME}`;
const newAsset0Url = `/assets/${asset0OutName}`;
const oldAsset1Url = `/assets/${LIVE_ASSET1_NAME}`;
const newAsset1Url = `/assets/${asset1OutName}`;
const oldCssUrl = `/assets/${LIVE_CSS_NAME}`;
const newCssUrl = `/assets/${newCssName}`;

const c0 = htmlBefore.split(oldAsset0Url).length - 1;
const c1 = htmlBefore.split(oldAsset1Url).length - 1;
const cCss = htmlBefore.split(oldCssUrl).length - 1;
if (c0 < 1 || c1 < 1 || cCss !== 1) {
  throw new Error(`Unexpected HTML reference counts: asset0=${c0}, asset1=${c1}, css=${cCss}`);
}

const htmlAfter = htmlBefore
  .split(oldAsset0Url).join(newAsset0Url)
  .split(oldAsset1Url).join(newAsset1Url)
  .split(oldCssUrl).join(newCssUrl);

// Inverse verification of HTML
const htmlInverse = htmlAfter
  .split(newAsset0Url).join(oldAsset0Url)
  .split(newAsset1Url).join(oldAsset1Url)
  .split(newCssUrl).join(oldCssUrl);
if (htmlInverse !== htmlBefore) {
  throw new Error("HTML inverse verification failed");
}

// Verify importmap JSON validity
const imMatch = htmlAfter.match(/<script type="importmap">([\s\S]*?)<\/script>/);
if (!imMatch) throw new Error("importmap script not found");
JSON.parse(imMatch[1]);

const htmlOutPath = path.join(OUT_DIR, "after-admin.html");
fs.writeFileSync(htmlOutPath, htmlAfter, "utf8");

const manifest = {
  scope: "customer-batch-select-20261208",
  builtAtUtc: new Date().toISOString(),
  htmlTarget: "/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html",
  htmlBefore: sha256(Buffer.from(htmlBefore, "utf8")),
  htmlAfter: sha256(Buffer.from(htmlAfter, "utf8")),
  replacedReferences: {
    asset0: { from: oldAsset0Url, to: newAsset0Url, count: c0 },
    asset1: { from: oldAsset1Url, to: newAsset1Url, count: c1 },
    css: { from: oldCssUrl, to: newCssUrl, count: cCss },
  },
  assets: [
    {
      relative: `assets/${asset0OutName}`,
      sha256: asset0Hash,
      bytes: Buffer.byteLength(asset0After, "utf8"),
      baseAsset: LIVE_ASSET0_NAME,
    },
    {
      relative: `assets/${asset1OutName}`,
      sha256: asset1Hash,
      bytes: Buffer.byteLength(asset1After, "utf8"),
      baseAsset: LIVE_ASSET1_NAME,
    },
    {
      relative: `assets/${newCssName}`,
      sha256: newCssHash,
      bytes: Buffer.byteLength(newCssContent, "utf8"),
      baseAsset: LIVE_CSS_NAME,
    },
  ],
};

fs.writeFileSync(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ status: "BUILD_OK", manifest }, null, 2));
