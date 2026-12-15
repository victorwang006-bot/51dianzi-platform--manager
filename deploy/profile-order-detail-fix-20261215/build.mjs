import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { sha, parse, find, applyEdits, checkNewBindings } from '../orders-reliability-20261211/native_analysis.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = fs.existsSync(path.join(HERE, 'baseline', 'index.html'))
  ? path.join(HERE, 'baseline')
  : '/tmp/prod_live_v1';
const OUT = path.join(HERE, 'stage');

const EXPECTED_LIVE_V1 = {
  htmlSha: 'f212b477510e1a5a7156b94ad68b836a0caa7ef07b09568f8d94afbfb3f89865',
  profileUrl: '/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Profile-order-detail-20261215-7c2eb97d71d7b6b72819b5ca.js',
  profileSha: '7c2eb97d71d7b6b72819b5cabc45059d1896c18cd435bea4dc3344ea2ad15f31',
  workbenchUrl: '/assets/BusinessWorkbenchPage-profile-order-detail-20261215-89e2361ed793b27e1a117b57.js',
  workbenchSha: '89e2361ed793b27e1a117b571e0164853a128e71339c3e1911bc4bc2c4a58410',
};

function exactReplace(source, needle, replacement, label, expectedCount = 1) {
  let count = 0;
  let pos = 0;
  const edits = [];
  while ((pos = source.indexOf(needle, pos)) !== -1) {
    edits.push({ start: pos, end: pos + needle.length, text: replacement, label });
    count++;
    pos += needle.length;
  }
  assert.equal(count, expectedCount, `Expected ${expectedCount} match(es) for [${label}], got ${count}`);
  return edits;
}

function readVerified(file, expectedSha) {
  const full = path.join(BASE, file);
  const text = fs.readFileSync(full, 'utf8');
  assert.equal(sha(text), expectedSha, `Baseline SHA mismatch for ${file}`);
  return text;
}

const htmlBefore = readVerified('index.html', EXPECTED_LIVE_V1.htmlSha);
const profileBefore = readVerified('profile.js', EXPECTED_LIVE_V1.profileSha);
const workbenchBefore = readVerified('workbench.js', EXPECTED_LIVE_V1.workbenchSha);

// ============================================================================
// 1. Patch profile.js:
//    (a) Ignore history.replaceState events that do not change window.location.search
//        (prevents workbench.js top-level pageMemory init from resetting the performance tab back to profile)
//    (b) Wrap __LazyProfileOrderDetailModal with a local error boundary for resilient modal failure handling
// ============================================================================
const boundaryClassCode = `class __ProfileOrderDetailBoundary extends kt.Component{constructor(props){super(props);this.state={err:null};}static getDerivedStateFromError(err){return{err};}componentDidCatch(err){try{console.error("[ProfileOrderDetailModal]",err);}catch{}}render(){if(!this.state.err)return this.props.children;let msg=this.state.err&&this.state.err.message?String(this.state.err.message):"单据详情弹窗加载异常，请关闭后重试。";let c=this.props.onClose;return e("div",{className:"fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4",onClick:c,children:t("div",{role:"dialog","aria-modal":"true","aria-label":"单据详情异常",className:"w-full max-w-[440px] rounded-lg bg-white p-5 shadow-xl",onClick:ev=>ev.stopPropagation(),children:[e("div",{className:"text-[15px] font-semibold text-[#111827]",children:"单据详情暂无法显示"}),e("div",{className:"mt-3 text-[13px] leading-relaxed text-[#b42318]",children:msg}),e("div",{className:"mt-5 flex justify-end",children:e("button",{type:"button",onClick:c,className:"rounded-md border border-[#d1d5db] bg-white px-3 py-1.5 text-[13px] text-[#111827]",children:"关闭"})})]})});}}\n`;

const profileEdits = [
  ...exactReplace(
    profileBefore,
    'O=C(!0),[u,Ie]=d(()=>profileTabFromSearch(typeof window==="undefined"?"":window.location.search)),',
    'O=C(!0),__lastTabSearch=C(typeof window==="undefined"?"":window.location.search),[u,Ie]=d(()=>profileTabFromSearch(typeof window==="undefined"?"":window.location.search)),',
    'Track last window.location.search in Profile (At)',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'fe(()=>{const restore=()=>{if(b())Ie(profileTabFromSearch(window.location.search));};',
    'fe(()=>{const restore=()=>{const nextSearch=typeof window==="undefined"?"":window.location.search;if(nextSearch===__lastTabSearch.current)return;__lastTabSearch.current=nextSearch;if(b())Ie(profileTabFromSearch(nextSearch));};',
    'Ignore state-only replaceState events in Profile (At) tab restore listener',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'function __ProfileOrderDetailLoading({onClose:c}){',
    `${boundaryClassCode}function __ProfileOrderDetailLoading({onClose:c}){`,
    'Add __ProfileOrderDetailBoundary error boundary before __ProfileOrderDetailLoading',
    1,
  ),
  ...exactReplace(
    profileBefore,
    '__odSel&&e(kt.Suspense,{fallback:e(__ProfileOrderDetailLoading,{onClose:__closeOd}),children:e(__LazyProfileOrderDetailModal,{merchantId:__odSel.merchantId,target:__odSel.target,onClose:__closeOd})})',
    '__odSel&&e(__ProfileOrderDetailBoundary,{onClose:__closeOd,children:e(kt.Suspense,{fallback:e(__ProfileOrderDetailLoading,{onClose:__closeOd}),children:e(__LazyProfileOrderDetailModal,{merchantId:__odSel.merchantId,target:__odSel.target,onClose:__closeOd})})})',
    'Wrap __LazyProfileOrderDetailModal with __ProfileOrderDetailBoundary',
    1,
  ),
];

const profileRes = applyEdits(profileBefore, profileEdits);
const profileNext = profileRes.output;
parse(profileNext);
execFileSync(process.execPath, ['--input-type=module', '--check'], { input: profileNext });
const profileBinding = checkNewBindings(profileNext, profileEdits);
assert.equal(profileRes.restoredByteEqual, true, 'profile.js exactInverse');

// ============================================================================
// 2. Patch workbench.js:
//    (a) Fix capability keys in __podBody ("crm.sales_orders" & "inventory.inbound"/"inventory.read")
//    (b) Fix React Rules of Hooks in __podModal and __podBody + stable keys
//    (c) Use jsxs (Jt) for multi-child nodes in __podStatusDialog
//    (d) Wrap loading/error/denied states in Nr & Sr with __podStatusDialog when __podCtx is active
//    (e) Add resilient slipNo fallback in InboundOrderDetailModalById if direct getDocument(id) fails
// ============================================================================
const wbAst = parse(workbenchBefore);
const workbenchEdits = [
  // 2a. Resilient slipNo fallback in InboundOrderDetailModalById
  ...exactReplace(
    workbenchBefore,
    `        let targetId = Number.isInteger(inboundId) && inboundId > 0 ? inboundId : null;
        if (targetId == null) {
          const normalizedSlip = String(slipNo || "").trim();
          if (!normalizedSlip) {
            throw new Error("未提供有效的采购入库单号。");
          }
          const rows = await inboundUtils.listDocuments.fetch({ status: "all", search: normalizedSlip }, { staleTime: 0 });
          const hit = (Array.isArray(rows) ? rows : []).find(
            (r) => String(r?.slipNo || "").trim() === normalizedSlip ||
              documentMembers(r).some((m) => String(m?.slipNo || "").trim() === normalizedSlip)
          );
          if (!hit || !hit.id) {
            throw new Error("未找到采购入库单 " + normalizedSlip + "，或当前账号无权查看。");
          }
          targetId = hit.id;
        }
        const rawDoc = await inboundUtils.getDocument.fetch({ id: targetId }, { staleTime: 0 });`,
    `        const normalizedSlip = String(slipNo || "").trim();
        const resolveBySlip = async () => {
          if (!normalizedSlip) throw new Error("未提供有效的采购入库单号。");
          const rows = await inboundUtils.listDocuments.fetch({ status: "all", search: normalizedSlip }, { staleTime: 0 });
          const hit = (Array.isArray(rows) ? rows : []).find(
            (r) => String(r?.slipNo || "").trim() === normalizedSlip ||
              documentMembers(r).some((m) => String(m?.slipNo || "").trim() === normalizedSlip)
          );
          if (!hit || !hit.id) {
            throw new Error("未找到采购入库单 " + normalizedSlip + "，或当前账号无权查看。");
          }
          return hit.id;
        };
        let targetId = Number.isInteger(inboundId) && inboundId > 0 ? inboundId : null;
        let rawDoc = null;
        if (targetId != null) {
          try {
            rawDoc = await inboundUtils.getDocument.fetch({ id: targetId }, { staleTime: 0 });
          } catch (directErr) {
            if (!normalizedSlip) throw directErr;
            targetId = await resolveBySlip();
            rawDoc = await inboundUtils.getDocument.fetch({ id: targetId }, { staleTime: 0 });
          }
        } else {
          targetId = await resolveBySlip();
          rawDoc = await inboundUtils.getDocument.fetch({ id: targetId }, { staleTime: 0 });
        }`,
    'Add resilient slipNo lookup fallback in InboundOrderDetailModalById',
    1,
  ),
  // 2b. Modalized loading/error/denied states in Nr (BusinessWorkbenchDiscovery)
  ...exactReplace(
    workbenchBefore,
    'function Nr({merchantId:s,routeBase:r,receptionObserver:a=!1,session:p}){let d=ws(),',
    'function Nr({merchantId:s,routeBase:r,receptionObserver:a=!1,session:p}){let __pod=Vt(__podCtx),d=ws(),',
    'Read __podCtx inside BusinessWorkbenchDiscovery (Nr)',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'l.isLoading||l.isFetching&&!l.data?u(We,{label:"\\u6B63\\u5728\\u52A0\\u8F7D\\u5DE5\\u4F5C\\u533A\\u2026",testId:"business-discovery"}):l.isError?u(se,{title:"\\u65E0\\u6CD5\\u8BFB\\u53D6\\u6388\\u6743\\u5546\\u6237",detail:l.error.message||"\\u5F53\\u524D\\u6388\\u6743\\u5546\\u6237\\u6838\\u9A8C\\u672A\\u5B8C\\u6210\\uFF0C\\u8BF7\\u91CD\\u65B0\\u6838\\u9A8C\\u3002",retrying:l.isFetching,onRetry:R,retryTestId:"business-discovery-retry"}):N&&k!==Zt?u(se,{title:"\\u8BF7\\u6C42\\u7684\\u4E1A\\u52A1\\u5546\\u6237\\u4E0D\\u53EF\\u7528",detail:"\\u540E\\u53F0\\u4E1A\\u52A1\\u5DE5\\u4F5C\\u533A\\u4EC5\\u9650\\u667A\\u6377\\u5B98\\u65B9\\u5546\\u6237\\uFF1B\\u6307\\u5B9A\\u7684\\u5176\\u4ED6\\u5546\\u6237\\u4E0D\\u80FD\\u5728\\u6B64\\u5DE5\\u4F5C\\u533A\\u4E2D\\u6253\\u5F00\\u3002"}):b?u(Cr,{merchantId:b.id,routeBase:T,receptionObserver:a,scopeRevalidating:l.isFetching,session:p}):u(se,{title:"\\u672A\\u53D6\\u5F97\\u53EF\\u7528\\u6388\\u6743",detail:"\\u5F53\\u524D\\u672A\\u53D6\\u5F97\\u53EF\\u7528\\u6388\\u6743\\u5546\\u6237\\u3001\\u4E1A\\u52A1\\u7ED1\\u5B9A\\u6216\\u8BBF\\u95EE\\u8303\\u56F4\\uFF1B\\u7CFB\\u7EDF\\u4E0D\\u4F1A\\u6539\\u7528\\u8D1F\\u8D23\\u4EBA\\u3001\\u5176\\u4ED6\\u5546\\u6237\\u6216\\u9ED8\\u8BA4\\u5546\\u6237\\u3002",retrying:l.isFetching,onRetry:R,retryTestId:"business-discovery-retry"})}',
    'l.isLoading||l.isFetching&&!l.data?(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,loading:!0,title:"\\u6B63\\u5728\\u6838\\u9A8C\\u6388\\u6743\\u5546\\u6237\\u5E76\\u52A0\\u8F7D\\u5355\\u636E\\u8BE6\\u60C5\\u2026"}):u(We,{label:"\\u6B63\\u5728\\u52A0\\u8F7D\\u5DE5\\u4F5C\\u533A\\u2026",testId:"business-discovery"})):l.isError?(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,title:"\\u65E0\\u6CD5\\u8BFB\\u53D6\\u6388\\u6743\\u5546\\u6237",detail:l.error.message||"\\u5F53\\u524D\\u6388\\u6743\\u5546\\u6237\\u6838\\u9A8C\\u672A\\u5B8C\\u6210\\uFF0C\\u8BF7\\u91CD\\u65B0\\u6838\\u9A8C\\u3002",retrying:l.isFetching,onRetry:R}):u(se,{title:"\\u65E0\\u6CD5\\u8BFB\\u53D6\\u6388\\u6743\\u5546\\u6237",detail:l.error.message||"\\u5F53\\u524D\\u6388\\u6743\\u5546\\u6237\\u6838\\u9A8C\\u672A\\u5B8C\\u6210\\uFF0C\\u8BF7\\u91CD\\u65B0\\u6838\\u9A8C\\u3002",retrying:l.isFetching,onRetry:R,retryTestId:"business-discovery-retry"})):N&&k!==Zt?(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,title:"\\u8BF7\\u6C42\\u7684\\u4E1A\\u52A1\\u5546\\u6237\\u4E0D\\u53EF\\u7528",detail:"\\u540E\\u53F0\\u4E1A\\u52A1\\u5DE5\\u4F5C\\u533A\\u4EC5\\u9650\\u667A\\u6377\\u5B98\\u65B9\\u5546\\u6237\\uFF0C\\u5F53\\u524D\\u5546\\u6237\\u6682\\u4E0D\\u652F\\u6301\\u67E5\\u770B\\u5355\\u636E\\u8BE6\\u60C5\\u3002"}):u(se,{title:"\\u8BF7\\u6C42\\u7684\\u4E1A\\u52A1\\u5546\\u6237\\u4E0D\\u53EF\\u7528",detail:"\\u540E\\u53F0\\u4E1A\\u52A1\\u5DE5\\u4F5C\\u533A\\u4EC5\\u9650\\u667A\\u6377\\u5B98\\u65B9\\u5546\\u6237\\uFF1B\\u6307\\u5B9A\\u7684\\u5176\\u4ED6\\u5546\\u6237\\u4E0D\\u80FD\\u5728\\u6B64\\u5DE5\\u4F5C\\u533A\\u4E2D\\u6253\\u5F00\\u3002"})):b?u(Cr,{merchantId:b.id,routeBase:T,receptionObserver:a,scopeRevalidating:l.isFetching,session:p}):(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,title:"\\u672A\\u53D6\\u5F97\\u53EF\\u7528\\u6388\\u6743",detail:"\\u5F53\\u524D\\u672A\\u53D6\\u5F97\\u53EF\\u7528\\u6388\\u6743\\u5546\\u6237\\u3001\\u4E1A\\u52A1\\u7ED1\\u5B9A\\u6216\\u8BBF\\u95EE\\u8303\\u56F4\\uFF0C\\u65E0\\u6CD5\\u67E5\\u770B\\u5355\\u636E\\u8BE6\\u60C5\\u3002",retrying:l.isFetching,onRetry:R}):u(se,{title:"\\u672A\\u53D6\\u5F97\\u53EF\\u7528\\u6388\\u6743",detail:"\\u5F53\\u524D\\u672A\\u53D6\\u5F97\\u53EF\\u7528\\u6388\\u6743\\u5546\\u6237\\u3001\\u4E1A\\u52A1\\u7ED1\\u5B9A\\u6216\\u8BBF\\u95EE\\u8303\\u56F4\\uFF1B\\u7CFB\\u7EDF\\u4E0D\\u4F1A\\u6539\\u7528\\u8D1F\\u8D23\\u4EBA\\u3001\\u5176\\u4ED6\\u5546\\u6237\\u6216\\u9ED8\\u8BA4\\u5546\\u6237\\u3002",retrying:l.isFetching,onRetry:R,retryTestId:"business-discovery-retry"}))}',
    'Render modal status dialog in BusinessWorkbenchDiscovery (Nr) when __podCtx is active',
    1,
  ),
  // 2c. Modalized loading/denied states in Sr (BusinessWorkbenchContent)
  ...exactReplace(
    workbenchBefore,
    'function Sr({merchantId:s,routeBase:r,receptionObserver:a=!1}){let{session:p,retrySession:d}=hs();return p?p.denied?u(se,{title:p.denialKind==="session-invalid"?"\\u4E1A\\u52A1\\u8BBF\\u95EE\\u6388\\u6743\\u5DF2\\u5931\\u6548":"\\u4E1A\\u52A1\\u8BF7\\u6C42\\u5B89\\u5168\\u6838\\u9A8C\\u672A\\u901A\\u8FC7",detail:p.denialKind==="session-invalid"?"\\u670D\\u52A1\\u7AEF\\u5DF2\\u786E\\u8BA4\\u5F53\\u524D\\u767B\\u5F55\\u3001\\u5458\\u5DE5\\u7ED1\\u5B9A\\u6216\\u4F01\\u4E1A\\u6388\\u6743\\u5931\\u6548\\uFF0C\\u65E7\\u4E3B\\u4F53\\u6570\\u636E\\u5DF2\\u6E05\\u7406\\u3002\\u8BF7\\u91CD\\u65B0\\u6838\\u9A8C\\u3002":"\\u670D\\u52A1\\u7AEF\\u62D2\\u7EDD\\u4E86\\u5F53\\u524D\\u5B89\\u5168\\u6838\\u9A8C\\uFF0C\\u4F46\\u672A\\u63D0\\u4F9B\\u53EF\\u8BC6\\u522B\\u7684\\u5931\\u6548\\u5206\\u7C7B\\uFF1B\\u5DE5\\u4F5C\\u533A\\u5DF2\\u4FDD\\u5B88\\u5173\\u95ED\\u5E76\\u6E05\\u7406\\u65E7\\u6570\\u636E\\uFF0C\\u8BF7\\u91CD\\u65B0\\u6838\\u9A8C\\u3002",onRetry:d}):u(wr,{session:p,merchantId:s,routeBase:r,receptionObserver:a},p.adminAccountId):u(We,{label:"\\u6B63\\u5728\\u52A0\\u8F7D\\u5DE5\\u4F5C\\u533A\\u2026",testId:"business-session"})}',
    'function Sr({merchantId:s,routeBase:r,receptionObserver:a=!1}){let __pod=Vt(__podCtx),{session:p,retrySession:d}=hs();return p?p.denied?(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,title:p.denialKind==="session-invalid"?"\\u4E1A\\u52A1\\u8BBF\\u95EE\\u6388\\u6743\\u5DF2\\u5931\\u6548":"\\u4E1A\\u52A1\\u8BF7\\u6C42\\u5B89\\u5168\\u6838\\u9A8C\\u672A\\u901A\\u8FC7",detail:p.denialKind==="session-invalid"?"\\u670D\\u52A1\\u7AEF\\u5DF2\\u786E\\u8BA4\\u5F53\\u524D\\u767B\\u5F55\\u3001\\u5458\\u5DE5\\u7ED1\\u5B9A\\u6216\\u4F01\\u4E1A\\u6388\\u6743\\u5931\\u6548\\uFF0C\\u8BF7\\u91CD\\u65B0\\u6838\\u9A8C\\u3002":"\\u670D\\u52A1\\u7AEF\\u62D2\\u7EDD\\u4E86\\u5F53\\u524D\\u5B89\\u5168\\u6838\\u9A8C\\uFF0C\\u8BF7\\u91CD\\u65B0\\u6838\\u9A8C\\u3002",onRetry:d}):u(se,{title:p.denialKind==="session-invalid"?"\\u4E1A\\u52A1\\u8BBF\\u95EE\\u6388\\u6743\\u5DF2\\u5931\\u6548":"\\u4E1A\\u52A1\\u8BF7\\u6C42\\u5B89\\u5168\\u6838\\u9A8C\\u672A\\u901A\\u8FC7",detail:p.denialKind==="session-invalid"?"\\u670D\\u52A1\\u7AEF\\u5DF2\\u786E\\u8BA4\\u5F53\\u524D\\u767B\\u5F55\\u3001\\u5458\\u5DE5\\u7ED1\\u5B9A\\u6216\\u4F01\\u4E1A\\u6388\\u6743\\u5931\\u6548\\uFF0C\\u65E7\\u4E3B\\u4F53\\u6570\\u636E\\u5DF2\\u6E05\\u7406\\u3002\\u8BF7\\u91CD\\u65B0\\u6838\\u9A8C\\u3002":"\\u670D\\u52A1\\u7AEF\\u62D2\\u7EDD\\u4E86\\u5F53\\u524D\\u5B89\\u5168\\u6838\\u9A8C\\uFF0C\\u4F46\\u672A\\u63D0\\u4F9B\\u53EF\\u8BC6\\u522B\\u7684\\u5931\\u6548\\u5206\\u7C7B\\uFF1B\\u5DE5\\u4F5C\\u533A\\u5DF2\\u4FDD\\u5B88\\u5173\\u95ED\\u5E76\\u6E05\\u7406\\u65E7\\u6570\\u636E\\uFF0C\\u8BF7\\u91CD\\u65B0\\u6838\\u9A8C\\u3002",onRetry:d})):u(wr,{session:p,merchantId:s,routeBase:r,receptionObserver:a},p.adminAccountId):(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,loading:!0,title:"\\u6B63\\u5728\\u6838\\u9A8C\\u4E1A\\u52A1\\u4F1A\\u8BDD\\u2026"}):u(We,{label:"\\u6B63\\u5728\\u52A0\\u8F7D\\u5DE5\\u4F5C\\u533A\\u2026",testId:"business-session"}))}',
    'Render modal status dialog in BusinessWorkbenchContent (Sr) when __podCtx is active',
    1,
  ),
  // 2d. Fix __podStatusDialog (Jt for multi-child), __podBody (real capability keys + hook order + keys), __podModal (hook order)
  ...exactReplace(
    workbenchBefore,
    `function __podStatusDialog({target:s,title:r,detail:a,loading:p=!1,retrying:d=!1,onRetry:l,onClose:f}){
  let N=s?.kind==="procurement"?"入库单详情":"业务销售订单详情",k=s?.kind==="procurement"?s?.slipNo:s?.orderNumber;
  __live.React.useEffect(()=>{let onKey=ev=>{if(ev.key==="Escape")f();};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey);},[f]);
  return u("div",{className:"fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4",onClick:f,children:u("div",{role:"dialog","aria-modal":"true","aria-label":N,className:"w-full max-w-[460px] rounded-lg bg-white p-5 shadow-xl",onClick:ev=>ev.stopPropagation(),children:[
    u("div",{className:"flex items-center justify-between gap-3",children:[u("h3",{className:"text-[16px] font-semibold text-[#111827]",children:N}),k?u("span",{className:"text-[12px] text-[#6b7280]",children:k}):null]}),
    u("div",{className:"mt-4 text-[14px] font-medium text-[#111827]",children:r}),
    a?u("p",{className:"mt-2 text-[13px] leading-relaxed text-[#4b5563]",children:a}):null,
    u("div",{className:"mt-5 flex justify-end gap-2",children:[
      l?u("button",{type:"button",disabled:d,onClick:l,className:"rounded-md border border-[#d1d5db] bg-white px-3 py-1.5 text-[13px] text-[#111827] hover:bg-[#f9fafb] disabled:opacity-50",children:d?"重试中…":"重试"}):null,
      u("button",{type:"button",onClick:f,className:"rounded-md border border-[#d1d5db] bg-white px-3 py-1.5 text-[13px] text-[#111827] hover:bg-[#f9fafb]",children:"关闭"})
    ]})
  ]})});
}
function __podBody({workbenchCapabilities:s,detailModal:r}){
  let [a,p]=__live.React.useState(r.target);
  __live.React.useEffect(()=>{p(r.target);},[r.target]);
  if(a.kind==="sales"){
    if(!mo(s,"sales.orders"))return u(__podStatusDialog,{target:a,onClose:r.onClose,title:"当前账号无业务销售订单查看权限",detail:"您的员工账号暂无“业务销售订单”查看权限，请联系管理员核对业务工作台权限配置。"});
    let d=bt(()=>({id:a.id,action:"view"}),[a.id]);
    return u(__live.BusinessSalesOrderDetailModal,{session:d,enabled:!0,writeReady:!1,readOnlyView:!0,onInspectInbound:slip=>{let norm=String(slip||"").trim();if(norm)p({kind:"procurement",slipNo:norm});},onClose:r.onClose,onChanged:()=>{}});
  }
  if(!mo(s,"inbound.manage"))return u(__podStatusDialog,{target:a,onClose:r.onClose,title:"当前账号无采购入库单查看权限",detail:"您的员工账号暂无“采购入库”查看权限，请联系管理员核对业务工作台权限配置。"});
  return u(__live.InboundOrderDetailModalById,{inboundId:a.id,slipNo:a.slipNo,onClose:r.onClose});
}
function __podModal({merchantId:s,target:r,onClose:a}){
  if(!r||!Number.isInteger(s)||s<=0)return null;
  let p=bt(()=>({target:r,onClose:a}),[r,a]);
  return u(__podCtx.Provider,{value:p,children:u(Sr,{merchantId:s})});
}`,
    `function __podStatusDialog({target:s,title:r,detail:a,loading:p=!1,retrying:d=!1,onRetry:l,onClose:f}){
  let N=s?.kind==="procurement"?"入库单详情":"业务销售订单详情",k=s?.kind==="procurement"?s?.slipNo:s?.orderNumber;
  __live.React.useEffect(()=>{let onKey=ev=>{if(ev.key==="Escape")f();};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey);},[f]);
  return u("div",{className:"fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4",onClick:f,children:Jt("div",{role:"dialog","aria-modal":"true","aria-label":N,className:"w-full max-w-[460px] rounded-lg bg-white p-5 shadow-xl",onClick:ev=>ev.stopPropagation(),children:[
    Jt("div",{className:"flex items-center justify-between gap-3",children:[u("h3",{className:"text-[16px] font-semibold text-[#111827]",children:N}),k?u("span",{className:"text-[12px] text-[#6b7280]",children:k}):null]}),
    u("div",{className:"mt-4 text-[14px] font-medium text-[#111827]",children:r}),
    a?u("p",{className:"mt-2 text-[13px] leading-relaxed text-[#4b5563]",children:a}):null,
    Jt("div",{className:"mt-5 flex justify-end gap-2",children:[
      l?u("button",{type:"button",disabled:d,onClick:l,className:"rounded-md border border-[#d1d5db] bg-white px-3 py-1.5 text-[13px] text-[#111827] hover:bg-[#f9fafb] disabled:opacity-50",children:d?"重试中…":"重试"}):null,
      u("button",{type:"button",onClick:f,className:"rounded-md border border-[#d1d5db] bg-white px-3 py-1.5 text-[13px] text-[#111827] hover:bg-[#f9fafb]",children:"关闭"})
    ]})
  ]})});
}
function __podBody({workbenchCapabilities:s,detailModal:r}){
  let [a,p]=__live.React.useState(r.target);
  __live.React.useEffect(()=>{p(r.target);},[r.target]);
  let d=bt(()=>({id:a.kind==="sales"?a.id:void 0,action:"view"}),[a.kind,a.id]);
  if(a.kind==="sales"){
    if(!mo(s,"crm.sales_orders"))return u(__podStatusDialog,{target:a,onClose:r.onClose,title:"当前账号无业务销售订单查看权限",detail:"您的员工账号暂无“业务销售订单”查看权限，请联系管理员核对业务工作台权限配置。"});
    return u(__live.BusinessSalesOrderDetailModal,{session:d,enabled:!0,writeReady:!1,readOnlyView:!0,onInspectInbound:slip=>{let norm=String(slip||"").trim();if(norm)p({kind:"procurement",slipNo:norm});},onClose:r.onClose,onChanged:()=>{}},String(a.id??""));
  }
  if(!mo(s,"inventory.inbound")&&!mo(s,"inventory.read"))return u(__podStatusDialog,{target:a,onClose:r.onClose,title:"当前账号无采购入库单查看权限",detail:"您的员工账号暂无“采购入库”查看权限，请联系管理员核对业务工作台权限配置。"});
  return u(__live.InboundOrderDetailModalById,{inboundId:a.id,slipNo:a.slipNo,onClose:r.onClose},String(a.id??a.slipNo??""));
}
function __podModal({merchantId:s,target:r,onClose:a}){
  let p=bt(()=>({target:r,onClose:a}),[r,a]);
  if(!r||!Number.isInteger(s)||s<=0)return null;
  return u(__podCtx.Provider,{value:p,children:u(Sr,{merchantId:s})});
}`,
    'Fix __podStatusDialog jsxs usage, __podBody capability keys & hook order, and __podModal hook order',
    1,
  ),
];

const workbenchRes = applyEdits(workbenchBefore, workbenchEdits);
const workbenchNext = workbenchRes.output;
parse(workbenchNext);
execFileSync(process.execPath, ['--input-type=module', '--check'], { input: workbenchNext });
const workbenchBinding = checkNewBindings(workbenchNext, workbenchEdits);
assert.equal(workbenchRes.restoredByteEqual, true, 'workbench.js exactInverse');

// Verify protected functions in workbench.js remain byte-identical
const isProtected = (n) =>
  ts.isFunctionDeclaration(n) &&
  n.name &&
  (n.name.text.startsWith('__i2') ||
    ['BusinessSalesOrdersPage', '__sv2_localFinance', '__sv2_orderProfit'].includes(n.name.text));
const protectedBefore = find(wbAst, isProtected).map((n) => ({ name: n.name.text, hash: sha(n.getText(wbAst)) }));
const wbNextAst = parse(workbenchNext);
const protectedAfter = find(wbNextAst, isProtected).map((n) => ({ name: n.name.text, hash: sha(n.getText(wbNextAst)) }));
assert.deepEqual(protectedAfter, protectedBefore, 'Protected functions in workbench.js must remain byte-identical');

// ============================================================================
// 3. Compute new content-addressed URLs and update index.html importmap
// ============================================================================
const newProfileUrl = '/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Profile-order-detail-fix-20261215-' + sha(profileNext).slice(0, 24) + '.js';
const newWorkbenchUrl = '/assets/BusinessWorkbenchPage-profile-order-detail-fix-20261215-' + sha(workbenchNext).slice(0, 24) + '.js';

const mapMatch = htmlBefore.match(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/);
assert(mapMatch, 'importmap script block required in index.html');
const oldMap = JSON.parse(mapMatch[1]);
const newMap = structuredClone(oldMap);

const jsRewrites = [
  { name: 'profile', oldUrl: EXPECTED_LIVE_V1.profileUrl, newUrl: newProfileUrl, before: profileBefore, next: profileNext },
  { name: 'workbench', oldUrl: EXPECTED_LIVE_V1.workbenchUrl, newUrl: newWorkbenchUrl, before: workbenchBefore, next: workbenchNext },
];

const rewriteCounts = {};
for (const item of jsRewrites) {
  let count = 0;
  for (const table of [newMap.imports, ...Object.values(newMap.scopes || {})]) {
    for (const [k, v] of Object.entries(table)) {
      if (v === item.oldUrl) {
        table[k] = item.newUrl;
        count++;
      }
    }
  }
  assert(count > 0, `Expected at least one importmap reference to ${item.oldUrl}`);
  if (oldMap.scopes?.[item.oldUrl]) {
    newMap.scopes[item.newUrl] = structuredClone(oldMap.scopes[item.oldUrl]);
    for (const [k, v] of Object.entries(newMap.scopes[item.newUrl])) {
      for (const other of jsRewrites) {
        if (v === other.oldUrl) newMap.scopes[item.newUrl][k] = other.newUrl;
      }
    }
  }
  rewriteCounts[item.name] = count;
}

const dynamicTarget = '/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/BusinessWorkbenchPage-B5FmV4J-.js';
newMap.scopes = newMap.scopes || {};
newMap.scopes[newProfileUrl] = newMap.scopes[newProfileUrl] || {};
newMap.scopes[newProfileUrl][dynamicTarget] = newWorkbenchUrl;

const resolve = (spec, from, m) => {
  const key = /^[./]/.test(spec) ? new URL(spec, 'https://admin.51dianzi.com' + from).pathname : spec;
  const scopes = Object.keys(m.scopes || {})
    .filter((x) => from.startsWith(x))
    .sort((a, b) => b.length - a.length)
    .map((x) => m.scopes[x]);
  for (const table of [...scopes, m.imports]) {
    if (Object.hasOwn(table, key)) return table[key];
    if (Object.hasOwn(table, spec)) return table[spec];
  }
  return key;
};

const updatedOldToNew = new Map(jsRewrites.map((x) => [x.oldUrl, x.newUrl]));
let totalDepsChecked = 0;
for (const item of jsRewrites) {
  const beforeAst = parse(item.before);
  for (const n of find(
    beforeAst,
    (node) =>
      ts.isImportDeclaration(node) ||
      (ts.isExportDeclaration(node) && node.moduleSpecifier) ||
      (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword),
  )) {
    const spec = n.moduleSpecifier || n.arguments?.[0];
    if (spec && ts.isStringLiteral(spec)) {
      const oldResolved = resolve(spec.text, item.oldUrl, oldMap);
      const expectedNewResolved = updatedOldToNew.get(oldResolved) || oldResolved;
      const actualNewResolved = resolve(spec.text, item.newUrl, newMap);
      assert.equal(actualNewResolved, expectedNewResolved, `Dependency mismatch in ${item.name}: ${spec.text}`);
      totalDepsChecked++;
    }
  }
}
assert.equal(
  resolve(dynamicTarget, newProfileUrl, newMap),
  newWorkbenchUrl,
  'profile.js dynamic import of BusinessWorkbenchPage must resolve to newWorkbenchUrl',
);

let htmlNext = htmlBefore.replace(mapMatch[1], JSON.stringify(newMap));
for (const item of jsRewrites) {
  htmlNext = htmlNext.replaceAll(`src="${item.oldUrl}"`, `src="${item.newUrl}"`);
}
let htmlRestored = htmlNext.replace(JSON.stringify(newMap), mapMatch[1]);
for (const item of jsRewrites) {
  htmlRestored = htmlRestored.replaceAll(`src="${item.newUrl}"`, `src="${item.oldUrl}"`);
}
assert.equal(htmlRestored, htmlBefore, 'index.html exactInverse failed');

// ============================================================================
// 4. Write staging artifacts, manifest.json & minimal patch_ops.json
// ============================================================================
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'profile.js'), profileNext);
fs.writeFileSync(path.join(OUT, 'workbench.js'), workbenchNext);
fs.writeFileSync(path.join(OUT, 'index.html'), htmlNext);

const manifest = {
  scope: 'profile-order-detail-fix-20261215',
  builtAt: new Date().toISOString(),
  oldHtmlSha256: sha(htmlBefore),
  newHtmlSha256: sha(htmlNext),
  assets: [
    {
      name: 'profile.js',
      oldUrl: EXPECTED_LIVE_V1.profileUrl,
      newUrl: newProfileUrl,
      oldSha256: sha(profileBefore),
      newSha256: sha(profileNext),
      patches: profileEdits.length,
    },
    {
      name: 'workbench.js',
      oldUrl: EXPECTED_LIVE_V1.workbenchUrl,
      newUrl: newWorkbenchUrl,
      oldSha256: sha(workbenchBefore),
      newSha256: sha(workbenchNext),
      patches: workbenchEdits.length,
    },
  ],
  importmapRewrites: rewriteCounts,
  proofs: {
    exactInverse: true,
    allOutsideSlotsByteIdentical: true,
    protectedFunctions: protectedBefore,
    bindings: {
      profile: profileBinding,
      workbench: workbenchBinding,
    },
    dependenciesPreserved: totalDepsChecked,
    dynamicWorkbenchImportVerified: true,
    onlyStaticAssetAndHtml: true,
    noBusinessWrites: true,
    noDatabaseMigration: true,
    noApiChanges: true,
    noProcessReload: true,
  },
};

fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(HERE, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const minimalOps = (edits) =>
  [...edits].sort((a, b) => a.start - b.start).map((e) => [e.start, e.end, e.text]);
fs.writeFileSync(
  path.join(OUT, 'patch_ops.json'),
  JSON.stringify({
    'profile.js': minimalOps(profileEdits),
    'workbench.js': minimalOps(workbenchEdits),
  }),
);

console.log(
  'PROFILE_ORDER_DETAIL_FIX_BUILD_PASS',
  JSON.stringify({
    assets: manifest.assets.map((a) => ({ name: a.name, newUrl: a.newUrl, patches: a.patches })),
    dependenciesPreserved: totalDepsChecked,
    protectedFunctions: protectedBefore.length,
    newHtmlSha256: manifest.newHtmlSha256,
    patchOpsBytes: fs.statSync(path.join(OUT, 'patch_ops.json')).size,
  }, null, 2),
);
