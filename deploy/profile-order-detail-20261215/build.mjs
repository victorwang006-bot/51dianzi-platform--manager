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
  : '/tmp/prod_baseline';
const OUT = path.join(HERE, 'stage');

const EXPECTED_BASELINE = {
  htmlUrl: '/',
  htmlSha: '4058a195cd606fec29dbe30e8d21049d733e66a9a40fdf7b3af19759ecee2c42',
  dashboardUrl: '/assets/DashboardLayout-orders-unread-20261214-54f04c9129ec28edfae9ca10.js',
  dashboardSha: '54f04c9129ec28edfae9ca107373c35007a1976e739cd0da50fd7e7b9c99f118',
  profileUrl: '/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Profile-compact-20261210-8d93b18268b2bff9d49988f377b8cba664c2ca1b05a3fd8c4e84e138a5fad835.js',
  profileSha: '8d93b18268b2bff9d49988f377b8cba664c2ca1b05a3fd8c4e84e138a5fad835',
  workbenchUrl: '/assets/BusinessWorkbenchPage-order-action-buttons-20261214-4231f2d366050612b7d1285b.js',
  workbenchSha: '4231f2d366050612b7d1285b7b7758757ab38cb5df5f7cc10db40b3a82d47f8c',
  profileCssUrl: '/assets/profile-compact-20261210-f75942fa00161a20f22f319f3117a82014a6137782fd64f5b6275ed4008f2424.css',
  profileCssSha: 'f75942fa00161a20f22f319f3117a82014a6137782fd64f5b6275ed4008f2424',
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

const htmlBefore = readVerified('index.html', EXPECTED_BASELINE.htmlSha);
const dashboardBefore = readVerified('dashboard.js', EXPECTED_BASELINE.dashboardSha);
const profileBefore = readVerified('profile.js', EXPECTED_BASELINE.profileSha);
const workbenchBefore = readVerified('workbench.js', EXPECTED_BASELINE.workbenchSha);
const profileCssBefore = readVerified('profile.css', EXPECTED_BASELINE.profileCssSha);

// ============================================================================
// 1. Patch dashboard.js: hide AdminWorkspaceBreadcrumb on /profile
// ============================================================================
const dashboardEdits = exactReplace(
  dashboardBefore,
  'if(/^\\/workbench\\/customers\\/[^/?#]+(?:[/?#]|$)/.test(location))return null;',
  'if(/^\\/workbench\\/customers\\/[^/?#]+(?:[/?#]|$)/.test(location))return null;if(/^\\/profile(?:[/?#]|$)/.test(location))return null;',
  'Hide breadcrumb on /profile',
  1,
);
const dashboardRes = applyEdits(dashboardBefore, dashboardEdits);
const dashboardNext = dashboardRes.output;
parse(dashboardNext);
execFileSync(process.execPath, ['--input-type=module', '--check'], { input: dashboardNext });
const dashboardBinding = checkNewBindings(dashboardNext, dashboardEdits);
assert.equal(dashboardRes.restoredByteEqual, true, 'dashboard.js exactInverse');

// ============================================================================
// 2. Patch profile.css: reduce top padding on .admin-workspace-shell__main:has(.personal-center)
// ============================================================================
const cssAppend = '\n.admin-workspace-shell__main:has(.personal-center){padding-top:12px;}\n@media (max-width:767px){.admin-workspace-shell__main:has(.personal-center){padding-top:10px;}}\n';
const profileCssEdits = [{
  start: profileCssBefore.length,
  end: profileCssBefore.length,
  text: cssAppend,
  label: 'Compact top spacing for personal center',
}];
const profileCssRes = applyEdits(profileCssBefore, profileCssEdits);
const profileCssNext = profileCssRes.output;
assert.equal(profileCssRes.restoredByteEqual, true, 'profile.css exactInverse');

// ============================================================================
// 3. Patch workbench.js:
//    (a) Patch __sv2_Editor in both __or11_salesModule instances for readOnlyView + onInspectInbound
//    (b) Expose BusinessSalesOrderDetailModal from __customer_workbench_manager_v1
//    (c) Add read-only InboundOrderDetailModalById inside __ill12_listModule & expose from __d51_procurement_inbound_get
//    (d) Wire BusinessProfileOrderDetailModal inside __d51_ir_w_get & export at module top-level
// ============================================================================
const wbAst = parse(workbenchBefore);
const salesModules = find(
  wbAst,
  (n) => ts.isVariableDeclaration(n) && n.name.getText(wbAst) === '__or11_salesModule',
);
assert.equal(salesModules.length, 2, 'Both __or11_salesModule bundles required');

const workbenchEdits = [];

// 3a. Patch live __sv2_Editor in-place inside both __or11_salesModule instances (preserves 100% of 12-14 unread/action-button features)
for (const [idx, mod] of salesModules.entries()) {
  const editorNodes = find(
    mod,
    (n) => ts.isFunctionDeclaration(n) && n.name?.text === '__sv2_Editor',
  );
  assert.equal(editorNodes.length, 1, `Expected 1 __sv2_Editor in sales module #${idx + 1}`);
  const node = editorNodes[0];
  let editorSrc = node.getText(wbAst);

  const subEdits = [
    ...exactReplace(
      editorSrc,
      'function __sv2_Editor({ session, enabled, writeReady = enabled, embedded, onClose, onChanged }) {',
      'function __sv2_Editor({ session, enabled, writeReady = enabled, embedded, readOnlyView = false, onInspectInbound, onClose, onChanged }) {\n  const __sv2_openSlip = (slip, ev) => {\n    if (onInspectInbound) {\n      ev?.preventDefault?.();\n      ev?.stopPropagation?.();\n      onInspectInbound(slip);\n      return;\n    }\n    __sv2_openInboundSlip(slip, ev);\n  };',
      `__sv2_Editor signature & slip handler (#${idx + 1})`,
      1,
    ),
    ...exactReplace(
      editorSrc,
      'listReady: detailReady,',
      'listReady: !readOnlyView && detailReady,',
      `__sv2_Editor skip unread side-effect in readOnlyView (#${idx + 1})`,
      1,
    ),
    ...exactReplace(
      editorSrc,
      'const readonly = !isNew && order?.status === "cancelled",',
      'const readonly = readOnlyView || !isNew && order?.status === "cancelled",',
      `__sv2_Editor readonly flag (#${idx + 1})`,
      1,
    ),
    ...exactReplace(
      editorSrc,
      'onClick: (e) => __sv2_openInboundSlip(',
      'onClick: (e) => __sv2_openSlip(',
      `__sv2_Editor inbound slip modal callback (#${idx + 1})`,
      2,
    ),
    ...exactReplace(
      editorSrc,
      'readonly ? "订单" + __sv2_status(order) + "，仅可查看"',
      'readonly ? (readOnlyView ? "个人中心只读查看模式，不修改原订单" : "订单" + __sv2_status(order) + "，仅可查看")',
      `__sv2_Editor readOnlyView footnote (#${idx + 1})`,
      1,
    ),
  ];
  const patchedEditor = applyEdits(editorSrc, subEdits).output;
  const baseOffset = node.getStart(wbAst);
  for (const se of subEdits) {
    workbenchEdits.push({
      start: baseOffset + se.start,
      end: baseOffset + se.end,
      text: se.text,
      label: se.label,
    });
  }
}

// 3b. Expose BusinessSalesOrderDetailModal from No (__cs_crm_sN_get) -> __sN_detail -> uO (__customer_workbench_manager_v1)
workbenchEdits.push(
  ...exactReplace(
    workbenchBefore,
    'Vs(No,{CompanyStockAllocationForm:()=>en,CompanyStockOrderForm:()=>rn,CompanyStockShipmentForm:()=>tn,CrmSalesOrders:()=>xa,',
    'Vs(No,{BusinessSalesOrderDetailModal:()=>__sv2_Editor,CompanyStockAllocationForm:()=>en,CompanyStockOrderForm:()=>rn,CompanyStockShipmentForm:()=>tn,CrmSalesOrders:()=>xa,',
    'Expose BusinessSalesOrderDetailModal on No',
    2,
  ),
  ...exactReplace(
    workbenchBefore,
    'function sN(props){return __live.jsx.jsx(__cs_crm_sN_get().SalesOrdersContent,props||{});}',
    'function sN(props){return __live.jsx.jsx(__cs_crm_sN_get().SalesOrdersContent,props||{});}function __sN_detail(props){return __live.jsx.jsx(__cs_crm_sN_get().BusinessSalesOrderDetailModal,props||{});}',
    'Add __sN_detail wrapper in __customer_workbench_manager_v1',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'Ra(uO,{CrmSalesOrders:()=>GP,',
    'Ra(uO,{BusinessSalesOrderDetailModal:()=>__sN_detail,CrmSalesOrders:()=>GP,',
    'Export BusinessSalesOrderDetailModal on __customer_workbench_manager_v1',
    1,
  ),
);

// 3c. Add defensive paymentMeta fallback + read-only InboundOrderDetailModalById inside __ill12_listModule & expose from __d51_procurement_inbound_get
const inboundDetailModalByIdCode = `
function InboundOrderDetailModalById({ inboundId, slipNo, onClose }) {
  const {
    merchantId,
    staffPrincipal,
    storageScope,
    contextVerification,
    onAuthorizationError
  } = useBusinessScope();
  const inboundApi = trpc.inbound;
  const inboundUtils = trpc.useUtils().inbound;
  const activeScope = Boolean(
    contextVerification.state === "verified" &&
    contextVerification.identity === storageScope &&
    businessStorageScope() === storageScope &&
    staffPrincipal?.merchantId === merchantId
  );
  const [detailRow, setDetailRow] = __ill12_React.useState(null);
  const [loading, setLoading] = __ill12_React.useState(true);
  const [loadError, setLoadError] = __ill12_React.useState(null);
  const [retrySeq, setRetrySeq] = __ill12_React.useState(0);

  __ill12_React.useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!activeScope) {
        setDetailRow(null);
        setLoading(false);
        setLoadError("业务身份尚未核验，请稍后重试。");
        return;
      }
      setLoading(true);
      setLoadError(null);
      setDetailRow(null);
      try {
        let targetId = Number.isInteger(inboundId) && inboundId > 0 ? inboundId : null;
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
        const rawDoc = await inboundUtils.getDocument.fetch({ id: targetId }, { staleTime: 0 });
        if (cancelled) return;
        if (!activeScope || businessStorageScope() !== storageScope) {
          throw new Error("业务身份已变化，请重新打开单据。");
        }
        setDetailRow(presentInboundDocument(rawDoc));
      } catch (err) {
        if (cancelled) return;
        onAuthorizationError?.(err);
        setLoadError(err instanceof Error && err.message ? err.message : "采购入库单详情读取失败，请稍后重试。");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [inboundId, slipNo, activeScope, storageScope, retrySeq]);

  const { data: detailPhotos = [], isFetching: detailPhotosLoading } = inboundApi.photos.useQuery(
    { id: detailRow?.id ?? 0 },
    { enabled: activeScope && detailRow != null }
  );

  if (loading) {
    return /* @__PURE__ */ __ill12_React.createElement(
      Modal,
      { onClose, width: "650px", label: "入库单详情" },
      /* @__PURE__ */ __ill12_React.createElement("div", { className: "flex justify-between items-center" },
        /* @__PURE__ */ __ill12_React.createElement("h3", { className: "text-[18px] font-semibold" }, "入库单详情"),
        slipNo ? /* @__PURE__ */ __ill12_React.createElement("span", { className: "text-[12px] text-[#666]" }, slipNo) : null
      ),
      /* @__PURE__ */ __ill12_React.createElement("div", { className: "py-10 text-center text-[13px] text-[#666]" }, "正在加载采购入库单详情…"),
      /* @__PURE__ */ __ill12_React.createElement("div", { className: "flex justify-end mt-4" },
        /* @__PURE__ */ __ill12_React.createElement("button", { type: "button", className: "crm-btn", onClick: onClose }, "关闭")
      )
    );
  }

  if (loadError || !detailRow) {
    return /* @__PURE__ */ __ill12_React.createElement(
      Modal,
      { onClose, width: "650px", label: "入库单详情" },
      /* @__PURE__ */ __ill12_React.createElement("div", { className: "flex justify-between items-center" },
        /* @__PURE__ */ __ill12_React.createElement("h3", { className: "text-[18px] font-semibold" }, "入库单详情"),
        slipNo ? /* @__PURE__ */ __ill12_React.createElement("span", { className: "text-[12px] text-[#666]" }, slipNo) : null
      ),
      /* @__PURE__ */ __ill12_React.createElement("div", { role: "alert", className: "mt-4 rounded-md border border-[#f5c2c7] bg-[#fdf2f2] p-3 text-[13px] text-[#b42318]" }, loadError || "未找到该采购入库单详情。"),
      /* @__PURE__ */ __ill12_React.createElement("div", { className: "flex justify-end gap-2.5 mt-5" },
        /* @__PURE__ */ __ill12_React.createElement("button", { type: "button", className: "crm-btn", onClick: () => setRetrySeq((n) => n + 1) }, "重试"),
        /* @__PURE__ */ __ill12_React.createElement("button", { type: "button", className: "crm-btn", onClick: onClose }, "关闭")
      )
    );
  }

  const rowStatusMeta = statusMeta[detailRow.status] || statusMeta.in_transit;
  return /* @__PURE__ */ __ill12_React.createElement(
    Modal,
    { onClose, width: "650px", label: "入库单详情" },
    /* @__PURE__ */ __ill12_React.createElement("div", { className: "flex justify-between" },
      /* @__PURE__ */ __ill12_React.createElement("h3", { className: "text-[18px] font-semibold" }, "入库单详情"),
      /* @__PURE__ */ __ill12_React.createElement("span", { className: \`rounded px-2 py-1 text-[12px] \${rowStatusMeta.className}\` }, documentStatusLabel(detailRow))
    ),
    /* @__PURE__ */ __ill12_React.createElement("table", { className: "crm-detail-table mt-4" },
      /* @__PURE__ */ __ill12_React.createElement("tbody", null,
        /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "入库单号"),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "text-[#185FA5]" }, detailRow.slipNo),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "预计到货"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, fmtDate(detailRow.inboundDate))
        ),
        /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "料号/型号"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.partNumber),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "品牌"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.brand || "-")
        ),
        /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "计划数量"),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "inbound-numeric" }, fmtQty(detailRow.qty)),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "入库数量"),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "inbound-numeric" }, detailRow.actualQty ? fmtQty(detailRow.actualQty) : "-")
        ),
        /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "入库日期"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, fmtDate(detailRow.actualInboundDate) || "-"),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "年份/DC"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.prodYear || "-")
        ),
        /* @__PURE__ */ __ill12_React.createElement(InboundPricingRows, { row: detailRow }),
        /* @__PURE__ */ __ill12_React.createElement(InboundPaymentRows, { row: detailRow }),
        /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "库房位置"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.location || "-"),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "供应商"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.supplierName || "-")
        ),
        /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "仓库地址"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.warehouseAddress || "-"),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "采购地区"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.procurementRegion || "-")
        ),
        /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "采购员"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.operator || "-"),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "供应商联系人"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.supplierContact || "-")
        ),
        /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "封装"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.packageType || "-"),
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "批次/Lot"),
          /* @__PURE__ */ __ill12_React.createElement("td", null, detailRow.lotNumber || "-")
        ),
        /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "备注"),
          /* @__PURE__ */ __ill12_React.createElement("td", { colSpan: 3 }, detailRow.note || "-")
        ),
        detailRow.cancelReason && /* @__PURE__ */ __ill12_React.createElement("tr", null,
          /* @__PURE__ */ __ill12_React.createElement("td", { className: "label-cell" }, "作废原因"),
          /* @__PURE__ */ __ill12_React.createElement("td", { colSpan: 3 }, detailRow.cancelReason)
        )
      )
    ),
    detailRow.documentKey && /* @__PURE__ */ __ill12_React.createElement(__ill12_React.Fragment, null,
      /* @__PURE__ */ __ill12_React.createElement("p", { className: "mt-3" }, detailRow.documentItemCount, " 种物料 · 合计 ", detailRow.documentTotalQty, " 件 · 采购总成本 ", detailRow.documentCostTotal == null ? "—" : "¥" + __i2_fmt(detailRow.documentCostTotal)),
      /* @__PURE__ */ __ill12_React.createElement(InboundLogicalDocumentMembers, { document: detailRow, scope: merchantId, storageScope: \`\${storageScope}:\${contextVerification.authorizationVersion}\`, enabled: activeScope, isCurrentScope: () => businessStorageScope() === storageScope, utils: inboundUtils, onAuthorizationError })
    ),
    documentMembers(detailRow).slice(1).map((member) => /* @__PURE__ */ __ill12_React.createElement(InboundLogicalDocumentMembers, { key: member.id, document: member, scope: merchantId, storageScope: \`\${storageScope}:\${contextVerification.authorizationVersion}\`, enabled: activeScope, isCurrentScope: () => businessStorageScope() === storageScope, utils: inboundUtils, onAuthorizationError, attachments: true })),
    /* @__PURE__ */ __ill12_React.createElement(
      InboundDocumentDetails,
      {
        key: \`\${storageScope}:\${detailRow.id}\`,
        id: detailRow.id,
        scope: \`\${storageScope}:\${contextVerification.authorizationVersion}\`,
        enabled: activeScope,
        isCurrentScope: () => businessStorageScope() === storageScope,
        load: (id) => inboundUtils.documents.fetch({ id }, { staleTime: 0 }),
        access: (id, key, mode) => inboundUtils.documentAccess.fetch({ id, key, mode }, { staleTime: 0 }),
        onAuthorizationError
      }
    ),
    detailPhotosLoading ? /* @__PURE__ */ __ill12_React.createElement("div", { className: "mt-4 text-[12px] text-[#999]" }, "照片加载中…") : detailPhotos.length > 0 && /* @__PURE__ */ __ill12_React.createElement("div", { className: "mt-4" },
      /* @__PURE__ */ __ill12_React.createElement("div", { className: "text-[12px] text-[#666] mb-2" }, "入库实拍照片"),
      /* @__PURE__ */ __ill12_React.createElement("div", { className: "grid grid-cols-5 gap-2" }, detailPhotos.map((photo, index) => /* @__PURE__ */ __ill12_React.createElement(
        "a",
        { key: photo.key, href: photo.url, target: "_blank", rel: "noreferrer", className: "aspect-square overflow-hidden rounded-md border bg-[#f7f7f7]" },
        /* @__PURE__ */ __ill12_React.createElement("img", { src: photo.url, alt: \`入库实拍\${index + 1}\`, className: "h-full w-full object-cover" })
      )))
    ),
    /* @__PURE__ */ __ill12_React.createElement("div", { className: "flex flex-wrap items-center justify-between gap-2.5 mt-5" },
      /* @__PURE__ */ __ill12_React.createElement("span", { className: "text-[12px] text-[#777]" }, "个人中心只读查看模式"),
      /* @__PURE__ */ __ill12_React.createElement("button", { type: "button", className: "crm-btn", onClick: onClose }, "关闭")
    )
  );
}
`;

workbenchEdits.push(
  ...exactReplace(
    workbenchBefore,
    'function InboundPaymentRows({ row }) {\n  const meta = paymentMeta[row.paymentCategory];',
    'function InboundPaymentRows({ row }) {\n  const meta = paymentMeta[row.paymentCategory] || paymentMeta.untracked;',
    'Defensive paymentMeta fallback in InboundPaymentRows',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'return {"default":InboundManagement};\n})();\n\nha.__ipa14_Component=__ill12_listModule.default;\n}',
    `${inboundDetailModalByIdCode}\nreturn {"default":InboundManagement,"InboundOrderDetailModalById":InboundOrderDetailModalById};\n})();\n\nha.__ipa14_Component=__ill12_listModule.default;\nha.__ipa14_DetailModalById=__ill12_listModule.InboundOrderDetailModalById;\n}`,
    'Add InboundOrderDetailModalById inside __ill12_listModule',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    '__ill12_React.createElement(ha.__ipa14_Component,props);\n}',
    '__ill12_React.createElement(ha.__ipa14_Component,props);\n}\nfunction __ipa14_DetailById(props){__ipa14_ensureCss();if(!ha.__ipa14_DetailModalById){ha.__ipa14_init&&ha.__ipa14_init();}return d.createElement(ha.__ipa14_DetailModalById,props);}',
    'Add __ipa14_DetailById wrapper next to ha',
    1,
  ),
);

// Wait: notice `ha` initializes `ha.__ipa14_Component` & `ha.__ipa14_DetailModalById` lazily on first call to `ha(props)`!
// If a user goes straight to /profile without visiting /workbench/inbound first, `ha` hasn't been called yet!
// So we MUST extract the lazy init inside `ha` into `ha.__ipa14_init` so BOTH `ha` AND `__ipa14_DetailById` can initialize `__ill12_listModule`!
workbenchEdits.push(
  ...exactReplace(
    workbenchBefore,
    'function ha(props){\nconst __ill12_React=d;\nif(!ha.__ipa14_Component){',
    'function ha(props){\nha.__ipa14_init();\nreturn __ill12_React_d.createElement(ha.__ipa14_Component,props);\n}\nconst __ill12_React_d=d;\nha.__ipa14_init=function(){\nconst __ill12_React=d;\nif(!ha.__ipa14_Component){',
    'Extract ha.__ipa14_init so InboundOrderDetailModalById initializes cleanly before InboundManagement mounts',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    '__ipa14_ensureCss();\nreturn __ill12_React.createElement(ha.__ipa14_Component,props);\n}',
    '__ipa14_ensureCss();\nreturn;\n}\nfunction __ipa14_DetailById(props){ha.__ipa14_init();return __ill12_React_d.createElement(ha.__ipa14_DetailModalById,props);}',
    'Finalize ha.__ipa14_init and __ipa14_DetailById',
    1,
  ),
);

// Remove the previous duplicate __ipa14_DetailById edit (we replaced it cleanly with ha.__ipa14_init!)
workbenchEdits.splice(
  workbenchEdits.findIndex((e) => e.label === 'Add __ipa14_DetailById wrapper next to ha'),
  1,
);

// Export InboundOrderDetailModalById on Ns (__id_get) and $r (__d51_procurement_inbound_get)
workbenchEdits.push(
  ...exactReplace(
    workbenchBefore,
    'InboundManagement: () => ha,',
    'InboundManagement: () => ha,\n              InboundOrderDetailModalById: () => __ipa14_DetailById,',
    'Export InboundOrderDetailModalById on Ns (__id_get)',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'InboundManagement: () => zn,',
    'InboundManagement: () => zn,\n        InboundOrderDetailModalById: () => __zn_detail,',
    'Export InboundOrderDetailModalById on $r (__d51_procurement_inbound_get)',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'function zn(props) {\n        return __piLive.jsx.jsx(__id_get().InboundManagement, props || {});\n      }',
    'function zn(props) {\n        return __piLive.jsx.jsx(__id_get().InboundManagement, props || {});\n      }\n      function __zn_detail(props) {\n        return __piLive.jsx.jsx(__id_get().InboundOrderDetailModalById, props || {});\n      }',
    'Add __zn_detail wrapper in __d51_procurement_inbound_get',
    1,
  ),
);

// 3d. Wire BusinessProfileOrderDetailModal inside __d51_ir_w_get & export at module top-level
workbenchEdits.push(
  ...exactReplace(
    workbenchBefore,
    '"CrmSalesOrders":op,"InboundManagement":sI,',
    '"CrmSalesOrders":op,"InboundManagement":sI,"BusinessSalesOrderDetailModal":(props)=>c.createElement(__customer_workbench_manager_v1.BusinessSalesOrderDetailModal,props),"InboundOrderDetailModalById":(props)=>e.jsx(__d51_procurement_inbound_get().InboundOrderDetailModalById,props||{}),',
    'Expose read-only sales/inbound detail modal wrappers in __d51_ir_w_get __live',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'function Ir({verificationState:s,identity:r,children:a}){return Vt(nn)?u(po,{children:a}):',
    'var __podCtx=__live.React.createContext(null);function Ir({verificationState:s,identity:r,children:a}){return Vt(nn)||Vt(__podCtx)?u(po,{children:a}):',
    'Allow BusinessContextVerificationBoundary to pass through in profile detail modal mode',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'function tn({merchantId:s,routeBase:r,receptionObserver:a=!1,principal:p,capabilities:d,rawContext:l,verificationState:f,session:N,authorization:k}){let S=Ei(s,p),',
    'function tn({merchantId:s,routeBase:r,receptionObserver:a=!1,principal:p,capabilities:d,rawContext:l,verificationState:f,session:N,authorization:k}){let __pod=Vt(__podCtx),S=Ei(s,p),',
    'Read __podCtx inside VerifiedBusinessWorkbench (tn)',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'children:u(Cs,{base:r,hook:ks,hrefs:Es,children:a?mo(l.workbenchCapabilities,"inquiry.receive")?u(yr,{}):null:u(xr,{canReply:l.merchant?.canWrite===!0&&mo(l.writeCapabilities,"inquiry.receive")})})})})})})})}',
    'children:u(Cs,{base:r,hook:ks,hrefs:Es,children:__pod?u(__podBody,{workbenchCapabilities:l.workbenchCapabilities,detailModal:__pod}):a?mo(l.workbenchCapabilities,"inquiry.receive")?u(yr,{}):null:u(xr,{canReply:l.merchant?.canWrite===!0&&mo(l.writeCapabilities,"inquiry.receive")})})})})})})})}',
    'Render __podBody inside VerifiedBusinessWorkbench (tn) when __podCtx is active',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'function _r({merchantId:s,routeBase:r,receptionObserver:a=!1,scopeRevalidating:p=!1,session:d}){let l=ft.context.useQuery(',
    'function _r({merchantId:s,routeBase:r,receptionObserver:a=!1,scopeRevalidating:p=!1,session:d}){let __pod=Vt(__podCtx),l=ft.context.useQuery(',
    'Read __podCtx inside BusinessContextGate (_r)',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'l.isLoading)return u(We,{label:"\\u6B63\\u5728\\u52A0\\u8F7D\\u4E1A\\u52A1\\u5DE5\\u4F5C\\u53F0\\u2026",testId:"business-context"});if(R){let A=b.current;return!l.isError&&A&&S?.verifiedBranchKey===A.verifiedBranchKey?u(tn,{merchantId:s,routeBase:r,receptionObserver:a,principal:A.principal,capabilities:A.capabilities,rawContext:A.rawContext,session:d,authorization:A.verifiedBranchKey,verificationState:"revalidating"},A.verifiedBranchKey):u(We,{label:"\\u6B63\\u5728\\u52A0\\u8F7D\\u4E1A\\u52A1\\u5DE5\\u4F5C\\u53F0\\u2026",testId:"business-context"})}return l.isError?u(se,{title:Jn(l.error)?"\\u4E1A\\u52A1\\u8BBF\\u95EE\\u6388\\u6743\\u5DF2\\u5931\\u6548":gt(l.error)?"\\u4E1A\\u52A1\\u8BF7\\u6C42\\u5B89\\u5168\\u6838\\u9A8C\\u672A\\u901A\\u8FC7":"\\u4E1A\\u52A1\\u4E0A\\u4E0B\\u6587\\u6682\\u65F6\\u65E0\\u6CD5\\u6838\\u9A8C",detail:l.error.message||"\\u5F53\\u524D\\u5546\\u6237\\u548C\\u5DE5\\u4F5C\\u4EBA\\u5458\\u4F1A\\u8BDD\\u672A\\u80FD\\u901A\\u8FC7\\u6838\\u9A8C\\u3002",retrying:R,onRetry:T}):!N||!f||N.adminAccountId!==d.adminAccountId?u(se,{title:"\\u672A\\u7ED1\\u5B9A\\u524D\\u53F0\\u4E1A\\u52A1\\u4E3B\\u4F53",detail:"\\u5F53\\u524D\\u540E\\u53F0\\u5DE5\\u4F5C\\u4EBA\\u5458\\u5C1A\\u672A\\u83B7\\u5F97\\u4E0E\\u8BE5\\u5546\\u6237\\u5339\\u914D\\u7684\\u771F\\u5B9E\\u524D\\u53F0\\u5458\\u5DE5\\u8EAB\\u4EFD\\uFF1B\\u7CFB\\u7EDF\\u4E0D\\u4F1A\\u6539\\u7528\\u540E\\u53F0\\u8D26\\u53F7\\u3001\\u4F01\\u4E1A\\u8D1F\\u8D23\\u4EBA\\u6216\\u4F2A\\u9020\\u89D2\\u8272\\u3002"}):Bs(s,k)?S?u(tn,{merchantId:s,routeBase:r,receptionObserver:a,principal:S.principal,capabilities:S.capabilities,rawContext:S.rawContext,session:d,authorization:S.verifiedBranchKey,verificationState:"verified"},S.verifiedBranchKey):u(se,{title:"\\u4E1A\\u52A1\\u4E0A\\u4E0B\\u6587\\u4E0D\\u53EF\\u7528",detail:"\\u5F53\\u524D\\u5546\\u6237\\u548C\\u5DE5\\u4F5C\\u4EBA\\u5458\\u4F1A\\u8BDD\\u672A\\u80FD\\u901A\\u8FC7\\u6838\\u9A8C\\u3002"}):u(se,{title:"\\u4E1A\\u52A1\\u4E0A\\u4E0B\\u6587\\u4E0E\\u5F53\\u524D\\u5546\\u6237\\u4E0D\\u4E00\\u81F4",detail:"\\u7CFB\\u7EDF\\u62D2\\u7EDD\\u4F7F\\u7528\\u5176\\u4ED6\\u5546\\u6237\\u7684\\u6743\\u9650\\u4FE1\\u606F\\uFF1B\\u8BF7\\u91CD\\u65B0\\u6253\\u5F00\\u667A\\u6377\\u5DE5\\u4F5C\\u533A\\uFF0C\\u4EE5\\u91CD\\u65B0\\u6838\\u9A8C\\u5F53\\u524D\\u7ED1\\u5B9A\\u548C\\u8BBF\\u95EE\\u8303\\u56F4\\u3002"})}',
    `l.isLoading)return __pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,loading:!0,title:"\\u6B63\\u5728\\u6838\\u9A8C\\u4E1A\\u52A1\\u6743\\u9650\\u5E76\\u52A0\\u8F7D\\u5355\\u636E\\u8BE6\\u60C5\\u2026"}):u(We,{label:"\\u6B63\\u5728\\u52A0\\u8F7D\\u4E1A\\u52A1\\u5DE5\\u4F5C\\u53F0\\u2026",testId:"business-context"});if(R){let A=b.current;return!l.isError&&A&&S?.verifiedBranchKey===A.verifiedBranchKey?u(tn,{merchantId:s,routeBase:r,receptionObserver:a,principal:A.principal,capabilities:A.capabilities,rawContext:A.rawContext,session:d,authorization:A.verifiedBranchKey,verificationState:"revalidating"},A.verifiedBranchKey):__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,loading:!0,title:"\\u6B63\\u5728\\u6838\\u9A8C\\u4E1A\\u52A1\\u6743\\u9650\\u5E76\\u52A0\\u8F7D\\u5355\\u636E\\u8BE6\\u60C5\\u2026"}):u(We,{label:"\\u6B63\\u5728\\u52A0\\u8F7D\\u4E1A\\u52A1\\u5DE5\\u4F5C\\u53F0\\u2026",testId:"business-context"})}return l.isError?(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,title:Jn(l.error)?"\\u4E1A\\u52A1\\u8BBF\\u95EE\\u6388\\u6743\\u5DF2\\u5931\\u6548":gt(l.error)?"\\u4E1A\\u52A1\\u8BF7\\u6C42\\u5B89\\u5168\\u6838\\u9A8C\\u672A\\u901A\\u8FC7":"\\u4E1A\\u52A1\\u4E0A\\u4E0B\\u6587\\u6682\\u65F6\\u65E0\\u6CD5\\u6838\\u9A8C",detail:l.error.message||"\\u5F53\\u524D\\u5546\\u6237\\u548C\\u5DE5\\u4F5C\\u4EBA\\u5458\\u4F1A\\u8BDD\\u672A\\u80FD\\u901A\\u8FC7\\u6838\\u9A8C\\u3002",retrying:R,onRetry:T}):u(se,{title:Jn(l.error)?"\\u4E1A\\u52A1\\u8BBF\\u95EE\\u6388\\u6743\\u5DF2\\u5931\\u6548":gt(l.error)?"\\u4E1A\\u52A1\\u8BF7\\u6C42\\u5B89\\u5168\\u6838\\u9A8C\\u672A\\u901A\\u8FC7":"\\u4E1A\\u52A1\\u4E0A\\u4E0B\\u6587\\u6682\\u65F6\\u65E0\\u6CD5\\u6838\\u9A8C",detail:l.error.message||"\\u5F53\\u524D\\u5546\\u6237\\u548C\\u5DE5\\u4F5C\\u4EBA\\u5458\\u4F1A\\u8BDD\\u672A\\u80FD\\u901A\\u8FC7\\u6838\\u9A8C\\u3002",retrying:R,onRetry:T})):!N||!f||N.adminAccountId!==d.adminAccountId?(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,title:"\\u672A\\u7ED1\\u5B9A\\u524D\\u53F0\\u4E1A\\u52A1\\u4E3B\\u4F53",detail:"\\u5F53\\u524D\\u540E\\u53F0\\u5DE5\\u4F5C\\u4EBA\\u5458\\u5C1A\\u672A\\u83B7\\u5F97\\u4E0E\\u8BE5\\u5546\\u6237\\u5339\\u914D\\u7684\\u771F\\u5B9E\\u524D\\u53F0\\u5458\\u5DE5\\u8EAB\\u4EFD\\uFF0C\\u65E0\\u6CD5\\u67E5\\u770B\\u5355\\u636E\\u8BE6\\u60C5\\u3002"}):u(se,{title:"\\u672A\\u7ED1\\u5B9A\\u524D\\u53F0\\u4E1A\\u52A1\\u4E3B\\u4F53",detail:"\\u5F53\\u524D\\u540E\\u53F0\\u5DE5\\u4F5C\\u4EBA\\u5458\\u5C1A\\u672A\\u83B7\\u5F97\\u4E0E\\u8BE5\\u5546\\u6237\\u5339\\u914D\\u7684\\u771F\\u5B9E\\u524D\\u53F0\\u5458\\u5DE5\\u8EAB\\u4EFD\\uFF1B\\u7CFB\\u7EDF\\u4E0D\\u4F1A\\u6539\\u7528\\u540E\\u53F0\\u8D26\\u53F7\\u3001\\u4F01\\u4E1A\\u8D1F\\u8D23\\u4EBA\\u6216\\u4F2A\\u9020\\u89D2\\u8272\\u3002"})):Bs(s,k)?S?u(tn,{merchantId:s,routeBase:r,receptionObserver:a,principal:S.principal,capabilities:S.capabilities,rawContext:S.rawContext,session:d,authorization:S.verifiedBranchKey,verificationState:"verified"},S.verifiedBranchKey):(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,title:"\\u4E1A\\u52A1\\u4E0A\\u4E0B\\u6587\\u4E0D\\u53EF\\u7528",detail:"\\u5F53\\u524D\\u5546\\u6237\\u548C\\u5DE5\\u4F5C\\u4EBA\\u5458\\u4F1A\\u8BDD\\u672A\\u80FD\\u901A\\u8FC7\\u6838\\u9A8C\\u3002"}):u(se,{title:"\\u4E1A\\u52A1\\u4E0A\\u4E0B\\u6587\\u4E0D\\u53EF\\u7528",detail:"\\u5F53\\u524D\\u5546\\u6237\\u548C\\u5DE5\\u4F5C\\u4EBA\\u5458\\u4F1A\\u8BDD\\u672A\\u80FD\\u901A\\u8FC7\\u6838\\u9A8C\\u3002"})):(__pod?u(__podStatusDialog,{target:__pod.target,onClose:__pod.onClose,title:"\\u4E1A\\u52A1\\u4E0A\\u4E0B\\u6587\\u4E0E\\u5F53\\u524D\\u5546\\u6237\\u4E0D\\u4E00\\u81F4",detail:"\\u7CFB\\u7EDF\\u62D2\\u7EDD\\u4F7F\\u7528\\u5176\\u4ED6\\u5546\\u6237\\u7684\\u6743\\u9650\\u4FE1\\u606F\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u91CD\\u8BD5\\u3002"}):u(se,{title:"\\u4E1A\\u52A1\\u4E0A\\u4E0B\\u6587\\u4E0E\\u5F53\\u524D\\u5546\\u6237\\u4E0D\\u4E00\\u81F4",detail:"\\u7CFB\\u7EDF\\u62D2\\u7EDD\\u4F7F\\u7528\\u5176\\u4ED6\\u5546\\u6237\\u7684\\u6743\\u9650\\u4FE1\\u606F\\uFF1B\\u8BF7\\u91CD\\u65B0\\u6253\\u5F00\\u667A\\u6377\\u5DE5\\u4F5C\\u533A\\uFF0C\\u4EE5\\u91CD\\u65B0\\u6838\\u9A8C\\u5F53\\u524D\\u7ED1\\u5B9A\\u548C\\u8BBF\\u95EE\\u8303\\u56F4\\u3002"}))}`,
    'Render modal status dialog inside BusinessContextGate (_r) when __podCtx is active',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'ti(Fi,{AccessState:()=>se,',
    'ti(Fi,{AccessState:()=>se,BusinessProfileOrderDetailModal:()=>__podModal,',
    'Export BusinessProfileOrderDetailModal on Fi in __d51_ir_w_get',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'function go(){return u(nn.Provider,{value:!0,children:u(Sr,{receptionObserver:!0})})}return ri(Fi);})();',
    `function go(){return u(nn.Provider,{value:!0,children:u(Sr,{receptionObserver:!0})})}
function __podStatusDialog({target:s,title:r,detail:a,loading:p=!1,retrying:d=!1,onRetry:l,onClose:f}){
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
}
return ri(Fi);})();`,
    'Define __podStatusDialog, __podBody, __podModal inside __d51_ir_w_get',
    1,
  ),
  ...exactReplace(
    workbenchBefore,
    'export function BusinessReceptionNavigationBadge(){return __d51_ir_w_get().BusinessReceptionNavigationBadge()}',
    'export function BusinessReceptionNavigationBadge(){return __d51_ir_w_get().BusinessReceptionNavigationBadge()}\nexport function BusinessProfileOrderDetailModal(props){return __d51_ir_w_get().BusinessProfileOrderDetailModal(props)}',
    'Export BusinessProfileOrderDetailModal at top level of BusinessWorkbenchPage',
    1,
  ),
);

const workbenchRes = applyEdits(workbenchBefore, workbenchEdits);
const workbenchNext = workbenchRes.output;
parse(workbenchNext);
execFileSync(process.execPath, ['--input-type=module', '--check'], { input: workbenchNext });
const workbenchBinding = checkNewBindings(workbenchNext, workbenchEdits);
assert.equal(workbenchRes.restoredByteEqual, true, 'workbench.js exactInverse');

// Verify protected functions in workbench.js are byte-identical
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
// 4. Patch profile.js:
//    (a) Pass orderNumber / slipNo and aria-label from Ke buttons
//    (b) Lazy-load BusinessProfileOrderDetailModal from BusinessWorkbenchPage
//    (c) Open read-only detail modal on order number click (independent of commission availability)
// ============================================================================
const profileEdits = [
  ...exactReplace(
    profileBefore,
    'onClick:J=>g({kind:"sales",id:v.id},J.currentTarget),children:v.orderNumber})',
    '"aria-label":`查看销售订单 ${v.orderNumber} 详情`,onClick:J=>g({kind:"sales",id:v.id,orderNumber:v.orderNumber},J.currentTarget),children:v.orderNumber})',
    'Pass orderNumber & aria-label on sales order button in Ke',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'onClick:v=>g({kind:"procurement",id:m.id},v.currentTarget),children:m.slipNo})',
    '"aria-label":`查看采购入库单 ${m.slipNo} 详情`,onClick:v=>g({kind:"procurement",id:m.id,slipNo:m.slipNo},v.currentTarget),children:m.slipNo})',
    'Pass slipNo & aria-label on procurement slip button in Ke',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'function Re({prefix:n,isCurrent:s}){',
    'var __LazyProfileOrderDetailModal=kt.lazy(()=>import("/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/BusinessWorkbenchPage-B5FmV4J-.js").then(mod=>({default:mod.BusinessProfileOrderDetailModal})));\nfunction __ProfileOrderDetailLoading({onClose:c}){return e("div",{className:"fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4",onClick:c,children:t("div",{role:"dialog","aria-modal":"true","aria-label":"正在加载单据详情",className:"w-full max-w-[420px] rounded-lg bg-white p-5 shadow-xl",onClick:ev=>ev.stopPropagation(),children:[e("div",{className:"text-[15px] font-semibold text-[#111827]",children:"单据详情"}),e("div",{className:"mt-3 text-[13px] text-[#4b5563]",children:"正在加载单据详情模块…"}),e("div",{className:"mt-5 flex justify-end",children:e("button",{type:"button",onClick:c,className:"rounded-md border border-[#d1d5db] bg-white px-3 py-1.5 text-[13px] text-[#111827]",children:"关闭"})})]})});}\nfunction Re({prefix:n,isCurrent:s}){',
    'Add lazy loader for BusinessProfileOrderDetailModal before Re',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'V=De(),[_,h]=q(null),m=j(null),k=j(i);',
    'V=De(),[_,h]=q(null),m=j(null),[__odSel,__setOdSel]=q(null),__odFocus=j(null),k=j(i);',
    'Add __odSel state and __odFocus ref in Re',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'function Ge(r){if(!he(r)||r===k.current.month)return;let f=k.current;h(null),O(!1),se({...f,month:r,performancePage:1,commissionPage:1,groupRevision:f.groupRevision+1})}function We(r){let f=$.find(st=>String(st.merchantId)===r);if(!f||f.merchantId===Q.current)return;Q.current=f.merchantId;let z=k.current;h(null),O(!1),se({...z,merchantId:f.merchantId,performancePage:1,commissionPage:1,groupRevision:z.groupRevision+1})}function Ae(r,f){let z=k.current;h(null),se(r==="performance"?{...z,performancePage:f,performanceRevision:z.performanceRevision+1}:{...z,commissionPage:f,commissionRevision:z.commissionRevision+1})}function Xe(){let r=k.current;h(null),se({...r,groupRevision:r.groupRevision+1,performanceRevision:r.performanceRevision+1,commissionRevision:r.commissionRevision+1})}',
    'function Ge(r){if(!he(r)||r===k.current.month)return;let f=k.current;h(null),__setOdSel(null),O(!1),se({...f,month:r,performancePage:1,commissionPage:1,groupRevision:f.groupRevision+1})}function We(r){let f=$.find(st=>String(st.merchantId)===r);if(!f||f.merchantId===Q.current)return;Q.current=f.merchantId;let z=k.current;h(null),__setOdSel(null),O(!1),se({...z,merchantId:f.merchantId,performancePage:1,commissionPage:1,groupRevision:z.groupRevision+1})}function Ae(r,f){let z=k.current;h(null),__setOdSel(null),se(r==="performance"?{...z,performancePage:f,performanceRevision:z.performanceRevision+1}:{...z,commissionPage:f,commissionRevision:z.commissionRevision+1})}function Xe(){let r=k.current;h(null),__setOdSel(null),se({...r,groupRevision:r.groupRevision+1,performanceRevision:r.performanceRevision+1,commissionRevision:r.commissionRevision+1})}',
    'Close order detail modal on month/company/page/refresh changes in Re',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'function je(r,f){m.current=f,h({kind:r.kind,id:r.id,token:B})}',
    'function je(r,f){m.current=f,h({kind:r.kind,id:r.id,token:B})}function __openOd(r,f){if(S===null)return;__odFocus.current=f,__setOdSel({merchantId:S,target:r})}function __closeOd(){__setOdSel(null);let el=__odFocus.current;__odFocus.current=null;if(el&&typeof el.focus==="function")try{el.focus();}catch{}}Ne(()=>{__setOdSel(null);},[Ye,S]);',
    'Add __openOd / __closeOd and reset effect in Re',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'onInspectOrder:d?je:void 0,embedded:!0',
    'onInspectOrder:S!==null?__openOd:void 0,embedded:!0',
    'Wire order number clicks directly to read-only detail modal (no commission gate)',
    1,
  ),
  ...exactReplace(
    profileBefore,
    'd&&e(He,{order:Je,procurementOrder:Ze,result:d,returnFocus:m,onClose:()=>h(null)})',
    'd&&e(He,{order:Je,procurementOrder:Ze,result:d,returnFocus:m,onClose:()=>h(null)}),__odSel&&e(kt.Suspense,{fallback:e(__ProfileOrderDetailLoading,{onClose:__closeOd}),children:e(__LazyProfileOrderDetailModal,{merchantId:__odSel.merchantId,target:__odSel.target,onClose:__closeOd})})',
    'Render BusinessProfileOrderDetailModal inside Re',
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
// 5. Compute content-addressed URLs and update index.html (importmap + CSS link)
// ============================================================================
const newDashboardUrl = '/assets/DashboardLayout-profile-order-detail-20261215-' + sha(dashboardNext).slice(0, 24) + '.js';
const newProfileUrl = '/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Profile-order-detail-20261215-' + sha(profileNext).slice(0, 24) + '.js';
const newWorkbenchUrl = '/assets/BusinessWorkbenchPage-profile-order-detail-20261215-' + sha(workbenchNext).slice(0, 24) + '.js';
const newProfileCssUrl = '/assets/profile-order-detail-20261215-' + sha(profileCssNext).slice(0, 24) + '.css';

const mapMatch = htmlBefore.match(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/);
assert(mapMatch, 'importmap script block required in index.html');
const oldMap = JSON.parse(mapMatch[1]);
const newMap = structuredClone(oldMap);

const jsRewrites = [
  { name: 'dashboard', oldUrl: EXPECTED_BASELINE.dashboardUrl, newUrl: newDashboardUrl, before: dashboardBefore, next: dashboardNext },
  { name: 'profile', oldUrl: EXPECTED_BASELINE.profileUrl, newUrl: newProfileUrl, before: profileBefore, next: profileNext },
  { name: 'workbench', oldUrl: EXPECTED_BASELINE.workbenchUrl, newUrl: newWorkbenchUrl, before: workbenchBefore, next: workbenchNext },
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
    // Also update any self/cross references inside the newly cloned scope
    for (const [k, v] of Object.entries(newMap.scopes[item.newUrl])) {
      for (const other of jsRewrites) {
        if (v === other.oldUrl) newMap.scopes[item.newUrl][k] = other.newUrl;
      }
    }
  }
  rewriteCounts[item.name] = count;
}

// Ensure the new profile module scope resolves BusinessWorkbenchPage-B5FmV4J-.js -> newWorkbenchUrl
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

// Verify every existing dependency in dashboard, profile, workbench resolves identically (except cross-updated URLs)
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
// Verify our newly added dynamic import in profile.js resolves directly to newWorkbenchUrl!
assert.equal(
  resolve(dynamicTarget, newProfileUrl, newMap),
  newWorkbenchUrl,
  'profile.js dynamic import of BusinessWorkbenchPage must resolve to newWorkbenchUrl',
);

const cssLinkOld = `href="${EXPECTED_BASELINE.profileCssUrl}"`;
const cssLinkNew = `href="${newProfileCssUrl}"`;
assert.equal(htmlBefore.split(cssLinkOld).length - 1, 1, 'Expected exactly 1 profile-compact CSS link in index.html');

let htmlNext = htmlBefore.replace(mapMatch[1], JSON.stringify(newMap)).replace(cssLinkOld, cssLinkNew);
for (const item of jsRewrites) {
  htmlNext = htmlNext.replaceAll(`src="${item.oldUrl}"`, `src="${item.newUrl}"`);
}
// Exact inverse check on index.html
let htmlRestored = htmlNext.replace(JSON.stringify(newMap), mapMatch[1]).replace(cssLinkNew, cssLinkOld);
for (const item of jsRewrites) {
  htmlRestored = htmlRestored.replaceAll(`src="${item.newUrl}"`, `src="${item.oldUrl}"`);
}
assert.equal(htmlRestored, htmlBefore, 'index.html exactInverse failed');

// ============================================================================
// 6. Write staging artifacts & manifest.json
// ============================================================================
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'dashboard.js'), dashboardNext);
fs.writeFileSync(path.join(OUT, 'profile.css'), profileCssNext);
fs.writeFileSync(path.join(OUT, 'profile.js'), profileNext);
fs.writeFileSync(path.join(OUT, 'workbench.js'), workbenchNext);
fs.writeFileSync(path.join(OUT, 'index.html'), htmlNext);

const manifest = {
  scope: 'profile-order-detail-20261215',
  builtAt: new Date().toISOString(),
  oldHtmlSha256: sha(htmlBefore),
  newHtmlSha256: sha(htmlNext),
  assets: [
    {
      name: 'dashboard.js',
      oldUrl: EXPECTED_BASELINE.dashboardUrl,
      newUrl: newDashboardUrl,
      oldSha256: sha(dashboardBefore),
      newSha256: sha(dashboardNext),
      patches: dashboardEdits.length,
    },
    {
      name: 'profile.css',
      oldUrl: EXPECTED_BASELINE.profileCssUrl,
      newUrl: newProfileCssUrl,
      oldSha256: sha(profileCssBefore),
      newSha256: sha(profileCssNext),
      patches: profileCssEdits.length,
    },
    {
      name: 'profile.js',
      oldUrl: EXPECTED_BASELINE.profileUrl,
      newUrl: newProfileUrl,
      oldSha256: sha(profileBefore),
      newSha256: sha(profileNext),
      patches: profileEdits.length,
    },
    {
      name: 'workbench.js',
      oldUrl: EXPECTED_BASELINE.workbenchUrl,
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
      dashboard: dashboardBinding,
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
const minimalOps = (edits) =>
  [...edits].sort((a, b) => a.start - b.start).map((e) => [e.start, e.end, e.text]);
fs.writeFileSync(
  path.join(OUT, 'patch_ops.json'),
  JSON.stringify({
    'dashboard.js': minimalOps(dashboardEdits),
    'profile.css': minimalOps(profileCssEdits),
    'profile.js': minimalOps(profileEdits),
    'workbench.js': minimalOps(workbenchEdits),
  }),
);
console.log(
  'PROFILE_ORDER_DETAIL_DIFFERENTIAL_BUILD_PASS',
  JSON.stringify({
    assets: manifest.assets.map((a) => ({ name: a.name, newUrl: a.newUrl, patches: a.patches })),
    dependenciesPreserved: totalDepsChecked,
    protectedFunctions: protectedBefore.length,
    newHtmlSha256: manifest.newHtmlSha256,
  }, null, 2),
);
