import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sha, parse, applyEdits, checkNewBindings } from '../orders-reliability-20261211/native_analysis.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = '/home/ubuntu/work/profile-payroll-20261215/baseline';
const OUT = path.join(HERE, 'stage');

const EXPECTED = {
  htmlSha: '8ffb3d105a4befd62ec81f065e78da7668130d4c83696bae7555da28a6456e0a',
  profileUrl: '/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Profile-order-detail-fix-20261215-ec44f2f55a33b6e529f59506.js',
  profileSha: 'ec44f2f55a33b6e529f5950695d5d91e9b251abe92992fd3fa645c388738f8ca',
  profileCssAnchor: '<link rel="stylesheet" href="/assets/profile-order-detail-20261215-49bd1f1084215c06f2011fde.css">',
  adminIndexSha: '42f8f0ec73be46f882ee1358622cb81d11b07f858b22ab510e81d70563b9a37e',
  liveFinanceRuntime: 'finance-equity-payroll-procurement-policy-20261214-bc20ff2a9817acc5deaf754c.mjs',
  liveFinanceRuntimeSha: 'bc20ff2a9817acc5deaf754cbfacfba3f462f77ddb2382750ff8ba810533ee3a',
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

const htmlBefore = readVerified('index.html', EXPECTED.htmlSha);
const profileBefore = readVerified('profile.js', EXPECTED.profileSha);

// ============================================================================
// 1. Frontend CSS: 6-column payroll KPI strip matching bottom .pc-kpi-strip
// ============================================================================
const payrollCss = [
  '.personal-center .pc-kpi-badge-linked{padding:1px 6px;border-radius:4px;background:#ecfdf5;color:#15803d;border:1px solid #bbf7d0;font-size:10px;font-weight:500;white-space:nowrap;}',
  '.personal-center .pc-kpi-strip.pc-kpi-strip--payroll{grid-template-columns:repeat(6,minmax(0,1fr));}',
  '.personal-center .pc-kpi-strip--payroll-empty{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 12px;padding:10px 14px;}',
  '.personal-center .pc-kpi-value-btn{display:inline-flex;align-items:baseline;gap:4px;padding:0;border:0;background:transparent;font:inherit;cursor:pointer;text-align:left;max-width:100%;}',
  '.personal-center .pc-kpi-value-btn:hover{text-decoration:underline;}',
  '.personal-center .pc-kpi-value-btn:focus-visible,.personal-center .pc-payroll-mask-btn:focus-visible{outline:2px solid #185fa5;outline-offset:2px;}',
  '.personal-center .pc-payroll-mask-btn{display:inline-flex;align-items:center;justify-content:center;height:18px;padding:0 6px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;color:#64748b;font-size:10px;font-weight:500;line-height:1;cursor:pointer;white-space:nowrap;}',
  '.personal-center .pc-payroll-mask-btn:hover{border-color:#185fa5;color:#185fa5;}',
  '@media (max-width:1024px){.personal-center .pc-kpi-strip.pc-kpi-strip--payroll{grid-template-columns:repeat(3,minmax(0,1fr));}.personal-center .pc-kpi-strip--payroll .pc-kpi-cell:nth-child(4){border-left:0;}.personal-center .pc-kpi-strip--payroll .pc-kpi-cell:nth-child(n+4){border-top:1px solid #f1f5f9;}}',
  '@media (max-width:767px){.personal-center .pc-kpi-strip.pc-kpi-strip--payroll{grid-template-columns:repeat(2,minmax(0,1fr));}.personal-center .pc-kpi-strip--payroll .pc-kpi-cell:nth-child(4){border-left:1px solid #f1f5f9;}.personal-center .pc-kpi-strip--payroll .pc-kpi-cell:nth-child(odd){border-left:0;}.personal-center .pc-kpi-strip--payroll .pc-kpi-cell:nth-child(n+3){border-top:1px solid #f1f5f9;}}',
  '',
].join('\n');

const newCssHash = sha(payrollCss).slice(0, 24);
const newCssUrl = `/assets/profile-payroll-20261215-${newCssHash}.css`;

// ============================================================================
// 2. Frontend JS: Add __ProfilePayrollStrip inside __PERSONAL_BUSINESS_EXPORTS
//    Visually 100% consistent with bottom .pc-kpi-strip
// ============================================================================
const payrollStripCode = `
const __PAYROLL_STATUS_LABELS={draft:"\\u8349\\u7a3f",review:"\\u5f85\\u590d\\u6838",confirmed:"\\u5df2\\u786e\\u8ba4"};
const __PAYROLL_OTHER_KIND_LABELS={reimbursement:"\\u62a5\\u9500",bonus:"\\u5956\\u91d1",extra:"\\u989d\\u5916\\u5de5\\u8d44"};
function __fmtPayrollYuan(cents,masked,negative){
  if(masked)return "\\u00a5****";
  let absYuan=(Math.abs(Number(cents)||0)/100).toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
  if(cents<0||(negative&&cents>0))return "-\\u00a5"+absYuan;
  return "\\u00a5"+absYuan;
}
function __isNativePayrollUser(user){
  return user?.hasNativeAdminAccount===!0&&user.role==="admin"&&Number.isSafeInteger(user.id)&&(user.id??0)>0;
}
function __parsePayrollYear(month){
  if(!/^\\d{4}-\\d{2}$/.test(month))return null;
  let y=Number(month.slice(0,4));
  return Number.isSafeInteger(y)&&y>=2000&&y<=2100?y:null;
}
function __ProfilePayrollStrip({month:m,refreshRev:rv,prefix:pf,isCurrent:ic}){
  let auth=__profileLive.useAuth();
  let nativeUser=__isNativePayrollUser(auth?.user);
  let actorId=nativeUser?auth.user.id:void 0;
  let year=__parsePayrollYear(m);
  let finClient=Te.useUtils().client.financeEquity;
  let qc=Be();
  let qPrefix=U(()=>[...pf,"payroll-mine"],[pf]);
  let liveRef=j(!0);
  let [masked,setMasked]=q(!1);
  let [modalKind,setModalKind]=q(null);
  let selToken=String(year??"x")+":"+String(rv);
  let selRef=j(selToken);
  selRef.current=selToken;
  Ne(()=>(liveRef.current=!0,()=>{liveRef.current=!1,qc.cancelQueries({queryKey:qPrefix}),qc.removeQueries({queryKey:qPrefix})}),[qPrefix,qc]);
  Ne(()=>{setModalKind(null)},[m]);
  Ne(()=>{
    if(!modalKind)return;
    let onKey=ev=>{if(ev.key==="Escape")setModalKind(null)};
    window.addEventListener("keydown",onKey);
    return ()=>window.removeEventListener("keydown",onKey);
  },[modalKind]);
  let canQuery=nativeUser&&Number.isSafeInteger(actorId)&&year!==null&&typeof finClient?.myPayroll?.query==="function";
  let pq=oe({
    queryKey:[...qPrefix,year,rv],
    enabled:canQuery,
    isCurrent:()=>liveRef.current&&ic()&&selRef.current===selToken,
    read:async sig=>{
      let res=await finClient.myPayroll.query({year},{signal:sig});
      if(res.year!==year||res.actorId!==actorId)throw new Error("\\u4e2a\\u4eba\\u5de5\\u8d44\\u4e3b\\u4f53\\u6216\\u5e74\\u5ea6\\u4e0d\\u5339\\u914d");
      return res;
    }
  });
  if(!nativeUser||year===null||typeof finClient?.myPayroll?.query!=="function")return null;
  let loading=pq.isFetching||pq.isPending;
  let rec=!loading&&!pq.isError?(pq.data?.records?.find(it=>it.period===m)??null):null;
  if(pq.isError){
    return t("div",{className:"pc-kpi-strip pc-kpi-strip--payroll-empty",role:"region","aria-label":"\\u5f53\\u6708\\u5de5\\u8d44\\u60c5\\u51b5",children:[
      e("span",{className:"pc-kpi-label",children:"\\u672c\\u6708\\u5de5\\u8d44\\uff08"+m+"\\uff09\\u52a0\\u8f7d\\u5931\\u8d25\\uff0c\\u4e0d\\u5f71\\u54cd\\u4e0b\\u65b9\\u4e1a\\u7ee9\\u67e5\\u770b\\u3002"}),
      e("button",{type:"button",className:"pc-payroll-mask-btn",onClick:()=>{pq.refetch()},children:"\\u91cd\\u8bd5"})
    ]});
  }
  if(!loading&&!rec){
    return t("div",{className:"pc-kpi-strip pc-kpi-strip--payroll-empty",role:"region","aria-label":"\\u5f53\\u6708\\u5de5\\u8d44\\u60c5\\u51b5",children:[
      e("span",{className:"pc-kpi-label",children:"\\u672c\\u6708\\u5de5\\u8d44\\uff08"+m+"\\uff09\\uff1a\\u8d22\\u52a1\\u6682\\u672a\\u5f55\\u5165\\u672c\\u4eba\\u6709\\u6548\\u5de5\\u8d44\\u8bb0\\u5f55"}),
      e("span",{className:"pc-kpi-sub",children:"\\u540c\\u6b65\\u81ea\\u8d22\\u52a1\\u4e2d\\u5fc3 \\u00b7 \\u5de5\\u8d44\\u8bb0\\u5f55\\uff08\\u4ec5\\u672c\\u4eba\\u53ea\\u8bfb\\uff09"})
    ]});
  }
  let statusText=rec?(__PAYROLL_STATUS_LABELS[rec.status]||rec.status):"\\u8bfb\\u53d6\\u4e2d";
  let hasCommSrc=Boolean(rec&&rec.commissionLinked&&Array.isArray(rec.commissionSources)&&rec.commissionSources.length>0);
  let hasOther=Boolean(rec&&Array.isArray(rec.otherItems)&&rec.otherItems.length>0);
  return t(w,{children:[
    t("div",{className:"pc-kpi-strip pc-kpi-strip--payroll",role:"region","aria-label":"\\u5f53\\u6708\\u5de5\\u8d44\\u60c5\\u51b5",children:[
      t("div",{className:"pc-kpi-cell",children:[
        e("span",{className:"pc-kpi-label",children:"\\u56fa\\u5b9a\\u5de5\\u8d44"}),
        e("strong",{className:"pc-kpi-value",children:rec?__fmtPayrollYuan(rec.fixedCents,masked,!1):"\\u2026"}),
        e("small",{className:"pc-kpi-sub",children:rec?m+" \\u00b7 "+statusText:"\\u8bfb\\u53d6\\u4e2d"})
      ]}),
      t("div",{className:"pc-kpi-cell",children:[
        t("div",{className:"pc-kpi-head",children:[
          e("span",{className:"pc-kpi-label",children:"\\u63d0\\u6210"}),
          rec&&e("span",{className:rec.commissionLinked?"pc-kpi-badge-linked":"pc-kpi-badge-pending",children:rec.commissionLinked?"\\u5df2\\u5173\\u8054":"\\u5f85\\u6838\\u5bf9"})
        ]}),
        hasCommSrc&&rec
          ?e("button",{type:"button",className:"pc-kpi-value pc-kpi-value--primary pc-kpi-value-btn",onClick:()=>setModalKind("commission"),title:"\\u70b9\\u51fb\\u53ea\\u8bfb\\u67e5\\u770b\\u5df2\\u5173\\u8054\\u7684\\u63d0\\u6210\\u6765\\u6e90\\u8ba2\\u5355",children:__fmtPayrollYuan(rec.commissionCents,masked,!1)})
          :e("strong",{className:"pc-kpi-value"+(rec&&rec.commissionCents>0?" pc-kpi-value--primary":""),children:rec?__fmtPayrollYuan(rec.commissionCents,masked,!1):"\\u2026"}),
        e("small",{className:"pc-kpi-sub",children:!rec?"\\u8bfb\\u53d6\\u4e2d":hasCommSrc?rec.commissionSources.length+" \\u7b14\\u5173\\u8054 \\u00b7 \\u67e5\\u770b\\u6765\\u6e90":rec.commissionLinked?"\\u5df2\\u5173\\u8054":"\\u5f85\\u8d22\\u52a1\\u6838\\u5bf9"})
      ]}),
      t("div",{className:"pc-kpi-cell",children:[
        e("span",{className:"pc-kpi-label",children:"\\u4e2a\\u4eba\\u793e\\u4fdd"}),
        e("strong",{className:"pc-kpi-value",children:rec?__fmtPayrollYuan(rec.personalSocialInsuranceCents,masked,!0):"\\u2026"}),
        e("small",{className:"pc-kpi-sub",children:rec?"\\u4e2a\\u4eba\\u627f\\u62c5":"\\u8bfb\\u53d6\\u4e2d"})
      ]}),
      t("div",{className:"pc-kpi-cell",children:[
        e("span",{className:"pc-kpi-label",children:"\\u4e2a\\u4eba\\u6263\\u6b3e"}),
        e("strong",{className:"pc-kpi-value",children:rec?__fmtPayrollYuan(rec.personalDeductionsCents,masked,!0):"\\u2026"}),
        e("small",{className:"pc-kpi-sub",children:!rec?"\\u8bfb\\u53d6\\u4e2d":rec.taxCents>0?"\\u53e6\\u542b\\u5386\\u53f2\\u4e2a\\u7a0e "+__fmtPayrollYuan(rec.taxCents,masked,!1):"\\u6263\\u6b3e\\u9879"})
      ]}),
      t("div",{className:"pc-kpi-cell",children:[
        e("span",{className:"pc-kpi-label",children:"\\u5176\\u4ed6"}),
        hasOther&&rec
          ?e("button",{type:"button",className:"pc-kpi-value pc-kpi-value--primary pc-kpi-value-btn",onClick:()=>setModalKind("other"),title:"\\u70b9\\u51fb\\u53ea\\u8bfb\\u67e5\\u770b\\u5176\\u4ed6\\u9879\\u660e\\u7ec6",children:__fmtPayrollYuan(rec.otherTotalCents,masked,!1)})
          :e("strong",{className:"pc-kpi-value",children:rec?__fmtPayrollYuan(rec.otherTotalCents,masked,!1):"\\u2026"}),
        e("small",{className:"pc-kpi-sub",children:!rec?"\\u8bfb\\u53d6\\u4e2d":hasOther?rec.otherItems.length+" \\u9879 \\u00b7 \\u67e5\\u770b\\u660e\\u7ec6":"\\u65e0\\u5176\\u4ed6\\u9879"})
      ]}),
      t("div",{className:"pc-kpi-cell pc-kpi-cell--help",children:[
        t("div",{className:"pc-kpi-head",children:[
          e("span",{className:"pc-kpi-label",children:"\\u5b9e\\u53d1\\u5de5\\u8d44"}),
          rec&&e("button",{type:"button",className:"pc-payroll-mask-btn","aria-pressed":masked,onClick:()=>setMasked(v=>!v),title:masked?"\\u663e\\u793a\\u5de5\\u8d44\\u91d1\\u989d":"\\u9690\\u85cf\\u5de5\\u8d44\\u91d1\\u989d",children:masked?"\\u663e\\u793a":"\\u9690\\u85cf"})
        ]}),
        e("strong",{className:"pc-kpi-value pc-kpi-value--primary",children:rec?__fmtPayrollYuan(rec.netCents,masked,!1):"\\u2026"}),
        e("small",{className:"pc-kpi-sub",children:rec?"\\u8d22\\u52a1\\u5de5\\u8d44\\u8bb0\\u5f55 \\u00b7 "+statusText:"\\u8bfb\\u53d6\\u4e2d"})
      ]})
    ]}),
    modalKind&&rec&&e("div",{className:"fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4",onClick:()=>setModalKind(null),children:t("div",{role:"dialog","aria-modal":"true","aria-label":modalKind==="commission"?"\\u5de5\\u8d44\\u63d0\\u6210\\u6765\\u6e90\\u660e\\u7ec6":"\\u5de5\\u8d44\\u5176\\u4ed6\\u9879\\u660e\\u7ec6",className:"w-full max-w-[520px] rounded-lg border border-[#e2e8f0] bg-white shadow-xl overflow-hidden",onClick:ev=>ev.stopPropagation(),children:[
      t("div",{className:"flex items-center justify-between border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-3",children:[
        e("div",{className:"text-[14px] font-semibold text-[#0f172a]",children:modalKind==="commission"?m+" \\u5de5\\u8d44\\u63d0\\u6210\\u6765\\u6e90\\uff08\\u53ea\\u8bfb\\uff09":m+" \\u5de5\\u8d44\\u300c\\u5176\\u4ed6\\u300d\\u660e\\u7ec6\\uff08\\u53ea\\u8bfb\\uff09"}),
        e("button",{type:"button",className:"px-1.5 text-[18px] leading-none text-[#64748b] hover:text-[#0f172a]","aria-label":"\\u5173\\u95ed",onClick:()=>setModalKind(null),children:"\\u00d7"})
      ]}),
      e("div",{className:"p-4",children:modalKind==="commission"
        ?t("table",{className:"w-full border-collapse text-[12px]",children:[
          e("thead",{children:t("tr",{className:"border-b border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]",children:[
            e("th",{className:"px-2.5 py-2 text-left font-medium",children:"\\u5173\\u8054\\u5355\\u53f7"}),
            e("th",{className:"px-2.5 py-2 text-left font-medium",children:"\\u7c7b\\u578b"}),
            e("th",{className:"px-2.5 py-2 text-right font-medium",children:"\\u8ba1\\u5165\\u63d0\\u6210"})
          ]})}),
          e("tbody",{children:rec.commissionSources.map(src=>t("tr",{className:"border-b border-[#f1f5f9]",children:[
            e("td",{className:"px-2.5 py-2 font-medium text-[#185fa5]",children:src.orderNo}),
            e("td",{className:"px-2.5 py-2 text-[#475569]",children:src.kind==="sales"?"\\u9500\\u552e\\u8ba2\\u5355":"\\u91c7\\u8d2d\\u5165\\u5e93"}),
            e("td",{className:"px-2.5 py-2 text-right font-medium tabular-nums text-[#1e293b]",children:__fmtPayrollYuan(src.amountCents,!1,!1)})
          ]},src.key))}),
          e("tfoot",{children:t("tr",{className:"border-t border-[#e2e8f0] bg-[#f8fafc] font-semibold",children:[
            e("td",{colSpan:2,className:"px-2.5 py-2 text-[#0f172a]",children:"\\u5408\\u8ba1\\uff08\\u5df2\\u5173\\u8054\\uff09"}),
            e("td",{className:"px-2.5 py-2 text-right tabular-nums text-[#185fa5]",children:__fmtPayrollYuan(rec.commissionCents,!1,!1)})
          ]})})
        ]})
        :t("table",{className:"w-full border-collapse text-[12px]",children:[
          e("thead",{children:t("tr",{className:"border-b border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]",children:[
            e("th",{className:"px-2.5 py-2 text-left font-medium",children:"\\u7c7b\\u522b"}),
            e("th",{className:"px-2.5 py-2 text-left font-medium",children:"\\u9879\\u76ee\\u8bf4\\u660e"}),
            e("th",{className:"px-2.5 py-2 text-right font-medium",children:"\\u91d1\\u989d"})
          ]})}),
          e("tbody",{children:rec.otherItems.map(it=>t("tr",{className:"border-b border-[#f1f5f9]",children:[
            e("td",{className:"px-2.5 py-2 text-[#475569]",children:__PAYROLL_OTHER_KIND_LABELS[it.kind]||it.kind}),
            e("td",{className:"px-2.5 py-2 text-[#1e293b]",children:it.label}),
            e("td",{className:"px-2.5 py-2 text-right font-medium tabular-nums text-[#1e293b]",children:__fmtPayrollYuan(it.amountCents,!1,!1)})
          ]},it.id))}),
          e("tfoot",{children:t("tr",{className:"border-t border-[#e2e8f0] bg-[#f8fafc] font-semibold",children:[
            e("td",{colSpan:2,className:"px-2.5 py-2 text-[#0f172a]",children:"\\u5176\\u4ed6\\u5408\\u8ba1"}),
            e("td",{className:"px-2.5 py-2 text-right tabular-nums text-[#185fa5]",children:__fmtPayrollYuan(rec.otherTotalCents,!1,!1)})
          ]})})
        ]})
      }),
      e("div",{className:"flex justify-end border-t border-[#f1f5f9] px-4 py-2.5",children:e("button",{type:"button",className:"rounded-md border border-[#cbd5e1] bg-white px-3 py-1 text-[12px] text-[#334155] hover:bg-[#f8fafc]",onClick:()=>setModalKind(null),children:"\\u5173\\u95ed"})})
    ]})})
  ]});
}
`;

const profileEdits = [
  ...exactReplace(
    profileBefore,
    'function Re({prefix:n,isCurrent:s}){',
    `${payrollStripCode}function Re({prefix:n,isCurrent:s}){`,
    'Insert __ProfilePayrollStrip component before ProfileBusinessPanel (Re)',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'e("span",{className:"pc-v2-tz-hint",children:"北京时间 · 人民币原口径"})]})]}),R.isFetching?e(Se,{label:"授权公司"}):',
    'e("span",{className:"pc-v2-tz-hint",children:"北京时间 · 人民币原口径"})]})]}),e(__ProfilePayrollStrip,{month:i.month,refreshRev:i.groupRevision,prefix:u,isCurrent:v}),R.isFetching?e(Se,{label:"授权公司"}):',
    'Mount __ProfilePayrollStrip between filterbar and KPI strip',
    1,
  ),
];

const profileRes = applyEdits(profileBefore, profileEdits);
const profileNext = profileRes.output;
parse(profileNext);
execFileSync(process.execPath, ['--input-type=module', '--check'], { input: profileNext });
const profileBinding = checkNewBindings(profileNext, profileEdits);
assert.equal(profileRes.restoredByteEqual, true, 'profile.js exactInverse');
assert.deepEqual(profileBinding.unboundIdentifiers, [], `Unbound identifiers: ${profileBinding.unboundIdentifiers}`);

const newProfileHash = sha(profileNext).slice(0, 24);
const newProfileUrl = `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Profile-payroll-20261215-${newProfileHash}.js`;

// ============================================================================
// 3. Patch index.html: update Profile JS URL + append payroll CSS link
// ============================================================================
const realHtmlEdits = exactReplace(
  htmlBefore,
  EXPECTED.profileUrl,
  newProfileUrl,
  'Rewrite Profile JS URL in index.html',
  9,
);
const occ = realHtmlEdits.length;
realHtmlEdits.push(
  ...exactReplace(
    htmlBefore,
    EXPECTED.profileCssAnchor,
    `${EXPECTED.profileCssAnchor}\n    <link rel="stylesheet" href="${newCssUrl}">`,
    'Append profile-payroll-20261215 CSS link',
    1,
  ),
);

const htmlRes = applyEdits(htmlBefore, realHtmlEdits);
const htmlNext = htmlRes.output;
assert.equal(htmlRes.restoredByteEqual, true, 'index.html exactInverse');

// ============================================================================
// 4. Backend surgical patch spec for live finance runtime .mjs on ECS
// ============================================================================
const financeMyPayrollFn = `function financeMyPayroll(state, actorId) {
  const safe = validateFinanceYear(state);
  const yearPrefix = \`\${safe.year}-\`;
  const records = safe.entries
    .filter((e) => e.data.kind === "payroll" && e.data.beneficiaryId === actorId && !e.supersededBy && e.data.period.startsWith(yearPrefix))
    .map((e) => {
      const grossCents = e.data.grossCents ?? 0;
      const commissionCents = e.data.commissionCents ?? 0;
      const taxCents = e.data.taxCents ?? 0;
      const personalSocialInsuranceCents = e.data.personalSocialInsuranceCents ?? 0;
      const personalDeductionsCents = e.data.personalDeductionsCents ?? 0;
      const rawOther = Array.isArray(e.data.payrollOtherItems) ? e.data.payrollOtherItems : [];
      let reimbursement = 0n;
      let taxableOther = 0n;
      const otherItems = rawOther.map((item) => {
        if (item.kind === "reimbursement") reimbursement += BigInt(item.amountCents);
        else taxableOther += BigInt(item.amountCents);
        return { id: item.id, kind: item.kind, label: item.label, amountCents: item.amountCents };
      });
      const rawFixed = BigInt(grossCents) - BigInt(commissionCents) - taxableOther;
      const fixedCents = money(rawFixed > 0n ? rawFixed : 0n);
      const otherTotalCents = money(reimbursement + taxableOther);
      const netCents = money(
        BigInt(grossCents) +
          reimbursement -
          BigInt(taxCents) -
          BigInt(personalSocialInsuranceCents) -
          BigInt(personalDeductionsCents)
      );
      const commissionLinked = Array.isArray(e.data.payrollCommissionSources);
      const commissionSources = commissionLinked
        ? e.data.payrollCommissionSources.map((src) => ({
            key: src.key,
            kind: src.kind,
            orderNo: src.orderNo,
            amountCents: src.amountCents,
          }))
        : [];
      return {
        id: e.id,
        period: e.data.period,
        status: e.workflow.status,
        fixedCents,
        grossCents,
        commissionCents,
        commissionLinked,
        commissionSources,
        personalSocialInsuranceCents,
        personalDeductionsCents,
        taxCents,
        otherTotalCents,
        otherItems,
        netCents,
      };
    })
    .sort((a, b) => a.period.localeCompare(b.period));
  return { year: safe.year, actorId, records };
}
`;

// Syntax check the backend function standalone
execFileSync(process.execPath, ['--input-type=module', '--check'], { input: financeMyPayrollFn });

const backendPatchSpec = {
  expectedAdminIndexSha: EXPECTED.adminIndexSha,
  oldRuntimeName: EXPECTED.liveFinanceRuntime,
  oldRuntimeSha: EXPECTED.liveFinanceRuntimeSha,
  runtimeEdits: [
    {
      label: 'Insert financeMyPayroll before financeMine',
      needle: 'function financeMine(state, actorId) {',
      replacement: `${financeMyPayrollFn}function financeMine(state, actorId) {`,
    },
    {
      label: 'Add service.myPayroll after service.mine',
      needle: 'async mine(proof2, year) {\n      financeYearSchema.parse(year);\n      return transact(async (tx) => {\n        await loadYear(tx, 0, false);\n        const actor = await lockActor(tx, proof2);\n        const row = await loadYear(tx, year, false);\n        return financeMine(stateFromRow(row, year), actor.id);\n      });\n    },',
      replacement: 'async mine(proof2, year) {\n      financeYearSchema.parse(year);\n      return transact(async (tx) => {\n        await loadYear(tx, 0, false);\n        const actor = await lockActor(tx, proof2);\n        const row = await loadYear(tx, year, false);\n        return financeMine(stateFromRow(row, year), actor.id);\n      });\n    },\n    async myPayroll(proof2, year) {\n      financeYearSchema.parse(year);\n      return transact(async (tx) => {\n        await loadYear(tx, 0, false);\n        const actor = await lockActor(tx, proof2);\n        const row = await loadYear(tx, year, false);\n        return financeMyPayroll(stateFromRow(row, year), actor.id);\n      });\n    },',
    },
    {
      label: 'Add router.myPayroll after router.mine',
      needle: 'mine: procedure.input(financeEquityQuerySchema).query(({ ctx, input }) => service.mine(proof(ctx), input.year)),',
      replacement: 'mine: procedure.input(financeEquityQuerySchema).query(({ ctx, input }) => service.mine(proof(ctx), input.year)),\n    myPayroll: procedure.input(financeEquityQuerySchema).query(({ ctx, input }) => service.myPayroll(proof(ctx), input.year)),',
    },
  ],
};

// Write stage outputs
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'profile.js'), profileNext);
fs.writeFileSync(path.join(OUT, 'profile-payroll.css'), payrollCss);
fs.writeFileSync(path.join(OUT, 'index.html'), htmlNext);
fs.writeFileSync(path.join(OUT, 'backend-patch.json'), JSON.stringify(backendPatchSpec, null, 2));

const patchOps = {
  profileOps: profileEdits.map(x => ({ start: x.start, end: x.end, text: x.text, label: x.label })),
  htmlOps: realHtmlEdits.map(x => ({ start: x.start, end: x.end, text: x.text, label: x.label })),
  payrollCss,
  backendPatchSpec,
};
fs.writeFileSync(path.join(OUT, 'patch_ops.json'), JSON.stringify(patchOps, null, 2));

const manifest = {
  scope: 'profile-payroll-20261215',
  builtAt: new Date().toISOString(),
  oldHtmlSha256: sha(htmlBefore),
  newHtmlSha256: sha(htmlNext),
  htmlProfileUrlRewrites: occ,
  frontendAssets: [
    {
      name: 'profile.js',
      oldUrl: EXPECTED.profileUrl,
      oldSha256: EXPECTED.profileSha,
      newUrl: newProfileUrl,
      newSha256: sha(profileNext),
      bytes: Buffer.byteLength(profileNext, 'utf8'),
    },
    {
      name: 'profile-payroll.css',
      oldUrl: null,
      oldSha256: null,
      newUrl: newCssUrl,
      newSha256: sha(payrollCss),
      bytes: Buffer.byteLength(payrollCss, 'utf8'),
    },
  ],
  backend: {
    expectedAdminIndexSha: EXPECTED.adminIndexSha,
    oldRuntimeName: EXPECTED.liveFinanceRuntime,
    oldRuntimeSha: EXPECTED.liveFinanceRuntimeSha,
    noDatabaseMigration: true,
    noBusinessDataWrites: true,
    selfIsolatedReadOnly: true,
  },
  proofs: {
    profileExactInverse: profileRes.restoredByteEqual,
    htmlExactInverse: htmlRes.restoredByteEqual,
    unboundIdentifiers: profileBinding.unboundIdentifiers,
  },
};
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(HERE, 'manifest.json'), JSON.stringify(manifest, null, 2));

console.log('BUILD_PASS', JSON.stringify({
  newProfileUrl,
  newProfileSha: sha(profileNext).slice(0, 16),
  newCssUrl,
  newHtmlSha: sha(htmlNext).slice(0, 16),
  htmlProfileUrlRewrites: occ,
  unboundIdentifiers: profileBinding.unboundIdentifiers,
}, null, 2));
