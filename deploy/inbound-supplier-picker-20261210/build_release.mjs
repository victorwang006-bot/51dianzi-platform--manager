#!/usr/bin/env node
/**
 * Release: inbound-supplier-picker-20261210
 * Strictly builds on top of live sales-stable-20261210 baseline:
 *   - Exposes Dialog / DialogContent / DialogHeader / DialogTitle / CustomerCreateForm (`Ww`) on `__piLive`
 *   - Replaces free-text `供应商名称 *` input in `InboundOrderEditor` (`__i2_Dialog`) with system supplier selector
 *     using the exact same `trpc.customer.context` + `trpc.customer.list` (`salesOrderPicker`) contract as BusinessSalesOrdersPage
 *   - Supports inline quick-create（「录入供应商」）using the same homepage `CustomerCreateForm` inside Radix Dialog
 *   - Auto-fills `供应商联系人` & `联系方式` when selecting or creating a supplier
 *   - Leaves BusinessSalesOrdersPage and front/dist/index.js 100% byte-identical
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const BASELINE_DIR = process.env.R8_BASELINE_DIR || "/tmp/r8-live-baseline";
const OUT_DIR = process.env.R8_OUT_DIR || "/tmp/inbound-supplier-picker-20261210";
const RELEASE_DIR = path.dirname(new URL(import.meta.url).pathname);

const EXPECTED_BASE_BWP_NAME = "BusinessWorkbenchPage-sales-stable-20261210-2262811580502e2caf43e3fc.js";
const EXPECTED_BASE_BWP_SHA = "2262811580502e2caf43e3fcca497c1e450415cff9933de29042c18b81d9a4cd";
const EXPECTED_BASE_HTML_SHA = "c91cac5c5bb450e85e7a151ae9f2973372494fdf407560826c30ccc6dc6f4071";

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

const baseBwpBuf = fs.readFileSync(path.join(BASELINE_DIR, EXPECTED_BASE_BWP_NAME));
const baseHtmlBuf = fs.readFileSync(path.join(BASELINE_DIR, "admin-index.html"));

if (sha256(baseBwpBuf) !== EXPECTED_BASE_BWP_SHA) {
  throw new Error(`Baseline BWP SHA mismatch: got ${sha256(baseBwpBuf)}`);
}
if (sha256(baseHtmlBuf) !== EXPECTED_BASE_HTML_SHA) {
  throw new Error(`Baseline HTML SHA mismatch: got ${sha256(baseHtmlBuf)}`);
}

let bwp = baseBwpBuf.toString("utf8");

// 1. Expose Radix Dialog primitives and CustomerCreateForm (`Ww`) on `__piLive`
bwp = replaceExactOnce(
  bwp,
  `    const __piLive = {
      React: c,
      jsx: e,
      bridge_0_trpc: H,`,
  `    const __piLive = {
      React: c,
      jsx: e,
      bridge_0_trpc: H,
      uiDialog: et,
      uiDialogContent: st,
      uiDialogHeader: $t,
      uiDialogTitle: tt,
      CustomerCreateForm: Ww,`,
  "pilive-expose-dialog-and-create-form",
);

// 2. Append `.i2-supplier-*` CSS into `.inb2` CSS string
const SUPPLIER_CSS = `.inb2 .i2-supplier-trigger{display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;user-select:none}.inb2 .i2-supplier-trigger.is-disabled{background:#f8fafc;color:#64748b;cursor:not-allowed}.inb2 .i2-supplier-val{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#1e293b}.inb2 .i2-supplier-placeholder{color:#94a3b8}.inb2 .i2-supplier-action{flex-shrink:0;font-size:12px;font-weight:500;color:#185fa5}.inb2 .i2-supplier-picker{margin-top:10px;padding:10px;border:1px solid #dbe4f0;border-radius:8px;background:#f8fafc}.inb2 .i2-supplier-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:8px}.inb2 .i2-supplier-range{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#475569}.inb2 .i2-supplier-range select{height:32px;min-width:104px;font-size:12px}.inb2 .i2-supplier-search{flex:1 1 200px;height:32px;font-size:12px}.inb2 .i2-supplier-table-wrap{max-height:220px;overflow:auto;background:#fff;border:1px solid #e2e8f0;border-radius:6px}.inb2 .i2-supplier-table{width:100%;border-collapse:collapse;font-size:12px}.inb2 .i2-supplier-table th,.inb2 .i2-supplier-table td{padding:7px 10px;border-bottom:1px solid #f1f5f9;text-align:left;vertical-align:middle}.inb2 .i2-supplier-table th{background:#f8fafc;color:#475569;font-weight:600}.inb2 .i2-supplier-sub{font-size:11px;color:#64748b;margin-top:2px}.inb2 .i2-supplier-muted{color:#64748b}.inb2 .i2-supplier-pager{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:8px;font-size:12px;color:#475569}.i2-supplier-create-head{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid #e2e8f0;background:#fff}.i2-supplier-create-head .i2-x{width:28px;height:28px;border:0;border-radius:6px;background:transparent;color:#475569;font-size:20px;line-height:1;cursor:pointer}.i2-supplier-create-head .i2-x:hover{background:#f1f5f9;color:#0f172a}.i2-supplier-create-body{padding:12px 16px 16px;overflow-y:auto;flex:1 1 auto;background:#f8fafc}`;

bwp = replaceExactOnce(
  bwp,
  `.inb2 .i2-items .i2-input{height:36px!important;min-height:36px!important}\\n";`,
  `.inb2 .i2-items .i2-input{height:36px!important;min-height:36px!important}\\n${SUPPLIER_CSS}\\n";`,
  "i2-supplier-css",
);

// 3. Inject `__i2_SupplierPicker` helper component right before `function __i2_Dialog(props)`
const SUPPLIER_PICKER_FN = `function __i2_SupplierPicker(props) {
  const [draft, setDraft] = d.useState("");
  const [keyword, setKeyword] = d.useState("");
  const [range, setRange] = d.useState("current_team");
  const [page, setPage] = d.useState(1);
  const context = Ue.customer.context.useQuery(void 0, {
    enabled: props.enabled,
    staleTime: 0,
    retry: false,
    refetchOnMount: "always"
  });
  const contextReady = props.enabled && context.isSuccess && !context.isFetching && !context.isError && !context.isPlaceholderData && context.isFetchedAfterMount !== false;
  const defaults = context.data?.salesOrderPicker;
  const rangeAllowed = range !== "enterprise" || context.data?.canReadEnterprise === true;
  const searchReady = Boolean(contextReady && defaults && rangeAllowed && keyword && draft.trim() === keyword);
  const query = Ue.customer.list.useQuery({
    keyword,
    scope: "mine",
    salesOrderPicker: range,
    archived: false,
    due: "all",
    page,
    pageSize: 10,
    expectedActorUserId: context.data?.actorUserId
  }, {
    enabled: props.enabled && searchReady,
    staleTime: 0,
    retry: false,
    placeholderData: void 0,
    refetchOnMount: "always"
  });
  const rows = searchReady && query.isSuccess && !query.isFetching && !query.isError && !query.isPlaceholderData && query.isFetchedAfterMount !== false ? query.data?.items ?? [] : [];
  const search = () => {
    const term = draft.trim();
    if (!term || !contextReady || !defaults || !rangeAllowed) return;
    if (term === keyword && page === 1) void query.refetch();
    setKeyword(term);
    setPage(1);
  };
  const switchRange = next => {
    if (next === "enterprise" && !context.data?.canReadEnterprise) return;
    setRange(next);
    setDraft("");
    setKeyword("");
    setPage(1);
  };
  const defaultLabel = defaults?.scope === "team" ? defaults.teamName || "当前团队" : "本人";
  return d.createElement("div", { className: "i2-supplier-picker" },
    d.createElement("div", { className: "i2-supplier-toolbar" },
      d.createElement("label", { className: "i2-supplier-range" },
        d.createElement("span", null, "范围"),
        d.createElement("select", {
          className: "crm-input",
          "aria-label": "供应商搜索范围",
          value: range,
          disabled: !contextReady || !defaults,
          onChange: ev => switchRange(ev.target.value === "enterprise" ? "enterprise" : "current_team")
        },
          d.createElement("option", { value: "current_team" }, defaultLabel),
          context.data?.canReadEnterprise && d.createElement("option", { value: "enterprise" }, "全企业")
        )
      ),
      d.createElement("input", {
        className: "crm-input i2-supplier-search",
        "aria-label": "搜索系统供应商",
        placeholder: "输入供应商名称、联系人或电话后搜索",
        value: draft,
        onChange: ev => setDraft(ev.target.value),
        onKeyDown: ev => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            search();
          }
        }
      }),
      d.createElement("button", {
        type: "button",
        className: "crm-btn",
        disabled: !draft.trim() || !contextReady || !defaults || !rangeAllowed,
        onClick: search
      }, "搜索"),
      d.createElement("button", {
        type: "button",
        className: "crm-btn",
        disabled: !props.enabled,
        onClick: () => props.onQuickCreate(draft.trim())
      }, "录入"),
      d.createElement("button", {
        type: "button",
        className: "crm-btn",
        onClick: props.onClose
      }, "收起")
    ),
    d.createElement("div", { className: "i2-supplier-table-wrap" },
      d.createElement("table", { className: "i2-supplier-table", "aria-label": "系统供应商列表" },
        d.createElement("thead", null,
          d.createElement("tr", null,
            d.createElement("th", null, "供应商名称"),
            d.createElement("th", null, "联系人 / 联系方式"),
            d.createElement("th", null, "负责人 / 团队"),
            d.createElement("th", null, "操作")
          )
        ),
        d.createElement("tbody", null,
          context.isError || (searchReady && query.isError)
            ? d.createElement("tr", null, d.createElement("td", { colSpan: 4, role: "alert" },
                (context.error?.message || query.error?.message || "供应商读取失败") + " ",
                d.createElement("button", {
                  type: "button",
                  className: "crm-btn",
                  onClick: () => { if (context.isError) void context.refetch(); else if (searchReady) void query.refetch(); }
                }, "重试")
              ))
            : context.isFetching || (searchReady && query.isFetching)
              ? d.createElement("tr", null, d.createElement("td", { colSpan: 4 }, "正在检索供应商…"))
              : contextReady && !defaults
                ? d.createElement("tr", null, d.createElement("td", { colSpan: 4, role: "alert" }, "供应商范围暂不可用，请刷新重试。"))
                : !searchReady
                  ? d.createElement("tr", null, d.createElement("td", { colSpan: 4, className: "i2-supplier-muted" }, "输入关键词搜索系统内供应商，或点击右上角“录入”新增"))
                  : !rows.length
                    ? d.createElement("tr", null, d.createElement("td", { colSpan: 4 },
                        d.createElement("span", null, "当前范围无匹配供应商"),
                        d.createElement("button", {
                          type: "button",
                          className: "crm-btn",
                          style: { marginLeft: 10 },
                          onClick: () => props.onQuickCreate(keyword || draft.trim())
                        }, "录入" + (keyword ? "“" + keyword + "”" : "供应商"))
                      ))
                    : rows.map(item => d.createElement("tr", { key: item.id },
                        d.createElement("td", null, item.name),
                        d.createElement("td", null,
                          item.contactName || "—",
                          item.phone ? d.createElement("div", { className: "i2-supplier-sub" }, item.phone) : null
                        ),
                        d.createElement("td", null,
                          item.assignedName || "—",
                          d.createElement("div", { className: "i2-supplier-sub" }, item.pickerProvenance?.teamName || "—")
                        ),
                        d.createElement("td", null,
                          d.createElement("button", {
                            type: "button",
                            className: "crm-btn",
                            disabled: Boolean(item.archivedAt),
                            onClick: () => { if (searchReady && !item.archivedAt) props.onSelect(item); }
                          }, "选择")
                        )
                      ))
        )
      )
    ),
    d.createElement("div", { className: "i2-supplier-pager" },
      d.createElement("button", {
        type: "button",
        className: "crm-btn",
        disabled: !searchReady || page <= 1 || query.isFetching,
        onClick: () => setPage(p => p - 1)
      }, "上一页"),
      d.createElement("span", null, page),
      d.createElement("button", {
        type: "button",
        className: "crm-btn",
        disabled: !searchReady || page * 10 >= (query.data?.total ?? 0) || query.isFetching,
        onClick: () => setPage(p => p + 1)
      }, "下一页")
    )
  );
}
`;

bwp = replaceExactOnce(
  bwp,
  `function __i2_Dialog(props) {`,
  `${SUPPLIER_PICKER_FN}function __i2_Dialog(props) {`,
  "inject-supplier-picker-fn",
);

// 4. Add supplierPickerOpen / supplierCreateOpen / supplierCreateSeed states inside __i2_Dialog
bwp = replaceExactOnce(
  bwp,
  `  const [historyOpen, setHistoryOpen] = d.useState(false);`,
  `  const [historyOpen, setHistoryOpen] = d.useState(false);
  const [supplierPickerOpen, setSupplierPickerOpen] = d.useState(false);
  const [supplierCreateOpen, setSupplierCreateOpen] = d.useState(false);
  const [supplierCreateSeed, setSupplierCreateSeed] = d.useState("");`,
  "i2-supplier-states",
);

// 5. Update validation error wording for supplier selection
bwp = replaceExactOnce(
  bwp,
  `    if (!form.supplierName.trim()) return fail('请输入供应商名称。');`,
  `    if (!form.supplierName.trim()) return fail('请从系统中选择或录入供应商。');`,
  "i2-validate-supplier-msg",
);

// 6. Keep outer Escape handler from closing inbound modal while supplierCreateOpen Dialog is open
bwp = replaceExactOnce(
  bwp,
  `  d.useEffect(() => {
    const key = ev => {
      if (ev.key === 'Escape') {
        if (confirmOpen) setConfirmOpen(false);else if (historyOpen) setHistoryOpen(false);else close();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [busy, confirmOpen, historyOpen, uncertain]);`,
  `  d.useEffect(() => {
    const key = ev => {
      if (ev.key === 'Escape') {
        if (supplierCreateOpen) return;
        if (confirmOpen) setConfirmOpen(false);else if (historyOpen) setHistoryOpen(false);else close();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [busy, confirmOpen, historyOpen, supplierCreateOpen, uncertain]);`,
  "i2-escape-guard-supplier-create",
);

// 7. Replace `供应商名称 *` free-text input with system selector trigger + inline picker panel inside `供应商与单据` card
bwp = replaceExactOnce(
  bwp,
  `  }, d.createElement("main", null, card('供应商与单据', d.createElement("div", {
    "className": "i2-fields"
  }, h('supplierName', '供应商名称', {
    required: true,
    maxLength: 128,
    disabled: locked
  }),`,
  `  }, d.createElement("main", null, card('供应商与单据', d.createElement(d.Fragment, null, d.createElement("div", {
    "className": "i2-fields"
  }, d.createElement("div", {
    "className": "i2-field"
  }, d.createElement("span", null, "供应商名称", d.createElement("em", null, "*")), d.createElement("div", {
    "className": "crm-input i2-input i2-supplier-trigger" + (locked ? " is-disabled" : ""),
    "role": "button",
    "tabIndex": locked ? -1 : 0,
    "aria-label": "选择供应商",
    "title": form.supplierName || "请从系统中选择供应商",
    "onClick": () => { if (!locked) setSupplierPickerOpen(v => !v); },
    "onKeyDown": ev => { if (!locked && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); setSupplierPickerOpen(v => !v); } }
  }, d.createElement("span", {
    "className": form.supplierName ? "i2-supplier-val" : "i2-supplier-placeholder"
  }, form.supplierName || "请选择供应商"), !locked && d.createElement("span", {
    "className": "i2-supplier-action"
  }, form.supplierName ? "更换" : "选择"))),`,
  "i2-supplier-trigger",
);

bwp = replaceExactOnce(
  bwp,
  `  }), !editing && buyerError && d.createElement("p", {
    "className": "i2-error"
  }, buyerError, d.createElement("button", {
    "onClick": props.retryBuyers
  }, "\\u91CD\\u65B0\\u83B7\\u53D6")))), card('采购物料',`,
  `  }), !editing && buyerError && d.createElement("p", {
    "className": "i2-error"
  }, buyerError, d.createElement("button", {
    "onClick": props.retryBuyers
  }, "\\u91CD\\u65B0\\u83B7\\u53D6"))), supplierPickerOpen && !locked && d.createElement(__i2_SupplierPicker, {
    enabled: props.enabled && !locked,
    onClose: () => setSupplierPickerOpen(false),
    onQuickCreate: kw => {
      setSupplierCreateSeed(kw);
      setSupplierCreateOpen(true);
    },
    onSelect: item => {
      setForm(f => ({
        ...f,
        supplierName: item.name || "",
        supplierContact: item.contactName || "",
        supplierPhone: item.phone || ""
      }));
      setSupplierPickerOpen(false);
    }
  }))), card('采购物料',`,
  "i2-supplier-picker-mount",
);

// 8. Mount Radix Dialog wrapping homepage `CustomerCreateForm` (`__piLive.CustomerCreateForm`) at end of `__i2_Dialog`
bwp = replaceExactOnce(
  bwp,
  `histQuery.data?.events?.length === 0 && d.createElement("p", null, "\\u6682\\u65E0\\u4FEE\\u6539\\u8BB0\\u5F55"))));
}`,
  `histQuery.data?.events?.length === 0 && d.createElement("p", null, "\\u6682\\u65E0\\u4FEE\\u6539\\u8BB0\\u5F55"))),
  supplierCreateOpen && __piLive.uiDialog && __piLive.CustomerCreateForm ? d.createElement(__piLive.uiDialog, {
    open: true,
    onOpenChange: v => { if (!v) setSupplierCreateOpen(false); }
  }, d.createElement(__piLive.uiDialogContent, {
    className: "i2-supplier-create-modal w-[min(960px,95vw)] !max-w-[960px] max-h-[90vh] p-0 overflow-hidden flex flex-col gap-0",
    showCloseButton: false,
    onPointerDownOutside: ev => ev.preventDefault()
  },
    d.createElement("div", { className: "i2-supplier-create-head" },
      d.createElement(__piLive.uiDialogHeader, null,
        d.createElement(__piLive.uiDialogTitle, null, "录入供应商")
      ),
      d.createElement("button", {
        type: "button",
        "aria-label": "关闭录入供应商弹窗",
        className: "i2-x",
        onClick: () => setSupplierCreateOpen(false)
      }, "×")
    ),
    d.createElement("div", { className: "i2-supplier-create-body" },
      d.createElement(__piLive.CustomerCreateForm, {
        initialName: supplierCreateSeed,
        showSaveAndContinue: false,
        onCollapse: () => setSupplierCreateOpen(false),
        onDiscarded: () => setSupplierCreateOpen(false),
        onStateChange: () => {},
        onSaved: ({ id, name }) => {
          const nextName = (name || supplierCreateSeed || "").trim();
          setForm(f => ({
            ...f,
            supplierName: nextName || f.supplierName
          }));
          setSupplierCreateOpen(false);
          setSupplierPickerOpen(false);
          setSupplierCreateSeed("");
          void utils.customer?.list?.invalidate?.();
          if (id && utils.customer?.get?.fetch) {
            void utils.customer.get.fetch({ id }).then(detail => {
              const c = detail?.customer;
              if (!c) return;
              setForm(f => ({
                ...f,
                supplierContact: c.contactName || f.supplierContact,
                supplierPhone: c.phone || f.supplierPhone
              }));
            }).catch(() => {});
          }
        }
      })
    )
  )) : null));
}`,
  "i2-supplier-create-dialog-mount",
);

const newBwpBuf = Buffer.from(bwp, "utf8");
const newBwpSha = sha256(newBwpBuf);
const newBwpName = `BusinessWorkbenchPage-inbound-supplier-20261210-${newBwpSha.slice(0, 24)}.js`;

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
  releaseId: "inbound-supplier-picker-20261210",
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
