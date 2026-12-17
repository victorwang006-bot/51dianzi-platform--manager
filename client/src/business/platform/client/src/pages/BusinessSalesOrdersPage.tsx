import { SalesPackageRecovery } from "../components/SalesPackageRecovery";
import * as React from "react";
import { trpc as typedTrpc } from "../../../../api/business-trpc";
import { useAuth } from "../../../../api/business-auth";
import { useCompanyStockScope } from "../components/companyStock/useCompanyStockSession";
import { businessStorageScope, useBusinessScope } from "../../../../BusinessScope";
import { useAdminNewInformationContextRows } from "../../../../../lib/adminNewInformation";
import { AdminNewInformationRowBadge } from "../../../../../components/admin/AdminNewInformationBadge";
import { SalesCustomerPicker } from "../components/companyStock/SalesCustomerPicker";
import { CustomerCreateForm } from "../components/customers/CustomerCreateForm";
import { CompanyStockShipmentForm } from "../components/companyStock/CompanyStockShipmentForm";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  __sv2_SCALE,
  __sv2_PRICE,
  __sv2_micro,
  __sv2_div,
  __sv2_text,
  __sv2_money,
  __sv2_trim,
  __sv2_id,
  __sv2_date,
  __sv2_today,
  __sv2_paid,
  __sv2_due,
  __sv2_complete,
  __sv2_status,
  __sv2_known,
  __sv2_error,
  __sv2_receiptKey,
  __sv2_receipt,
  __sv2_createDraft,
  __sv2_definite,
  __sv2_form,
  __sv2_new,
  __sv2_totals,
  __sv2_localFinance,
  __sv2_orderProfit,
  __sv2_payload,
  __sv2_editPreview,
  __sv2_validate,
  __sv2_diffs,
} from "../lib/businessSalesOrderMoney";
import "./BusinessSalesOrdersPage.css";
// 与采购页面的动态接口方式一致，保留线上新增 revise 和扩展响应。
const trpc = typedTrpc as any;
function __sv2_inboundHref(slipNo: string) {
  return "/workbench/inbound?slipNo=" + encodeURIComponent(String(slipNo ?? "").trim());
}
function __sv2_openInboundSlip(slipNo: string, e?: any) {
  const slip = String(slipNo ?? "").trim();
  if (!slip || typeof window === "undefined") return;
  if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1)) {
    return;
  }
  if (e?.preventDefault) e.preventDefault();
  if (e?.stopPropagation) e.stopPropagation();
  const target = __sv2_inboundHref(slip);
  window.history.pushState({}, "", target);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
function __sv2_Input({ label, value, onChange, ...rest }: any) {
  return (
    <input
      className="crm-input"
      aria-label={label}
      value={value ?? ""}
      onChange={(e: any) => onChange(e.target.value)}
      {...rest}
    />
  );
}
function __sv2_Button({
  children,
  primary = false,
  danger = false,
  ...props
}: any) {
  return (
    <Button
      type="button"
      variant="outline"
      className={
        "__sv2_btn " +
        (primary ? "__sv2_primary " : "") +
        (danger ? "__sv2_danger" : "")
      }
      {...props}
    >
      {children}
    </Button>
  );
}
function __sv2_Finance({ finance, totals, estimated }: any) {
  return (
    <section className="aui-data-panel __sv2_card __sv2_profit_card">
      <div className="__sv2_heading">
        <strong>{finance ? "订单利润" : "销售汇总"}</strong>
        {estimated && finance ? <span className="__sv2_estimated">预估</span> : null}
      </div>
      <div className="__sv2_kv">
        <span>销售额</span>
        <b>{__sv2_money(totals.sales)}</b>
      </div>
      {finance ? (
        <>
          <div className="__sv2_kv">
            <span>采购成本</span>
            <b>{__sv2_money(finance.cost)}</b>
          </div>
          {finance.goods != null && finance.procFee != null ? (
            <small className="__sv2_sub">
              货款 {__sv2_money(finance.goods)} + 采购费用{" "}
              {__sv2_money(finance.procFee)}
            </small>
          ) : null}
          <div className="__sv2_kv">
            <span>差价</span>
            <b>{__sv2_money(finance.margin)}</b>
          </div>
          <div className="__sv2_kv">
            <span>税扣</span>
            <b>{__sv2_money(-finance.tax)}</b>
          </div>
          <div className="__sv2_gross">
            <span>毛利</span>
            <b className={finance.gross < 0n ? "__sv2_red" : ""}>
              {__sv2_money(finance.gross)}
            </b>
          </div>
        </>
      ) : null}
      <div className="__sv2_kv">
        <span>销售费用</span>
        <b>{totals.expense === null ? "—" : __sv2_money(-totals.expense)}</b>
      </div>
      {finance ? (
        <>
          <div className="__sv2_net">
            <span>费用后利润</span>
            <b className={finance.net < 0n ? "__sv2_red" : ""}>
              {__sv2_money(finance.net)}
            </b>
          </div>
        </>
      ) : null}
    </section>
  );
}
function __sv2_Expenses({ rows, total, onChange, disabled }: any) {
  return (
    <section className="crm-order-section __sv2_expenses">
      <div className="__sv2_heading">
        <strong>销售费用</strong>
        <span className="__sv2_expense_summary">费用总额 <b>{__sv2_money(total)}</b></span>
      </div>
      <div className="__sv2_tw">
        <table className="__sv2_table __sv2_exp">
          <thead>
            <tr>
              <th>项目</th>
              <th className="__sv2_n">金额（元）</th>
              <th>备注</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((e: any, k: any) => (
                <tr key={k}>
                  <td>
                    <__sv2_Input
                      label={"费用第" + (k + 1) + "行项目"}
                      list="__sv2_exp_names"
                      maxLength={64}
                      value={e.title}
                      disabled={disabled}
                      onChange={(v: any) =>
                        onChange(
                          rows.map((x: any, j: any) =>
                            j === k ? { ...x, title: v } : x,
                          ),
                        )
                      }
                      placeholder="选择或输入"
                    />
                  </td>
                  <td className="__sv2_n">
                    <__sv2_Input
                      label={"费用第" + (k + 1) + "行金额"}
                      inputMode="decimal"
                      value={e.amount}
                      disabled={disabled}
                      onChange={(v: any) =>
                        onChange(
                          rows.map((x: any, j: any) =>
                            j === k ? { ...x, amount: v } : x,
                          ),
                        )
                      }
                      placeholder="0.00"
                    />
                  </td>
                  <td>
                    <__sv2_Input
                      label={"费用第" + (k + 1) + "行备注"}
                      maxLength={500}
                      value={e.note}
                      disabled={disabled}
                      onChange={(v: any) =>
                        onChange(
                          rows.map((x: any, j: any) =>
                            j === k ? { ...x, note: v } : x,
                          ),
                        )
                      }
                      placeholder="付款对象、发票"
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="__sv2_link"
                      disabled={disabled}
                      onClick={() =>
                        onChange(rows.filter((_: any, j: any) => j !== k))
                      }
                    >
                      删除
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} className="__sv2_muted">
                  暂无销售费用
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <datalist id="__sv2_exp_names">
        {["开票税点", "运费", "客户返点", "中介佣金", "招待费", "其他"].map(
          (t: any) => (
            <option key={t} value={t} />
          ),
        )}
      </datalist>
      {!disabled ? (
        <__sv2_Button
          disabled={rows.length >= 30}
          onClick={() =>
            onChange([...rows, { title: "", amount: "", note: "" }])
          }
        >
          ＋ 添加费用
        </__sv2_Button>
      ) : null}
    </section>
  );
}
function __sv2_parseAuditNote(note: any) {
  const text = String(note ?? "").trim();
  if (!text) return { items: [] as string[], reason: "" };
  const parts = text
    .split(/\n|；/)
    .map((s) => s.trim())
    .filter(Boolean);
  const items: string[] = [];
  let reason = "";
  parts.forEach((p) => {
    if (/^原因[：:]/.test(p)) reason = p.replace(/^原因[：:]\s*/, "");
    else items.push(p);
  });
  return { items, reason };
}
const __sv2_cache = new Map();
// UI-only retention: never upgrade the shared scope's write readiness.
function __sv2_bindingCurrent(businessScope: any, auth: any) {
  return businessScope.contextVerification.identity === businessScope.storageScope &&
    businessStorageScope() === businessScope.storageScope &&
    businessScope.staffPrincipal.status === "ready" &&
    businessScope.staffPrincipal.frontendUserId === businessScope.frontUser.id &&
    !auth.loading && auth.isAuthenticated &&
    auth.user?.id === businessScope.frontUser.id && !auth.user?.loginDisabled;
}
function __sv2_matchingDetail(details: any, row: any) {
  const detail = details[row.id];
  return detail?.id === row.id && detail.customerId === row.customerId &&
    detail.version === row.version ? detail : row;
}
function __sv2_InformationRetry({ rows, refs, ready }: any) {
  const failed = rows.query.isError || refs.some((id: string) => rows.getRow(id).markError);
  if (!failed) return null;
  return <div role="alert" className="__sv2_alert __sv2_info_error">
    <span>新信息确认失败，请重试。</span>
    <__sv2_Button disabled={!ready || rows.query.isFetching}
      onClick={() => rows.retryDisplayed()}>重试</__sv2_Button>
  </div>;
}
export function BusinessSalesOrdersPage({ ready, state, embedded }: any) {
  const identity = useCompanyStockScope(),
    auth = useAuth(),
    businessScope = useBusinessScope(),
    utils = trpc.useUtils(),
    [keyword, setKeyword] = React.useState<any>(""),
    [search, setSearch] = React.useState<any>(""),
    [tab, setTab] = React.useState<any>("all"),
    [page, setPage] = React.useState<any>(1),
    [session, setSession] = React.useState<any>(null),
    [details, setDetails] = React.useState<any>({}),
    [notice, setNotice] = React.useState<any>("");
  const bindingCurrent = __sv2_bindingCurrent(businessScope, auth),
    enabled = ready && identity.ready && bindingCurrent && embedded?.canRead !== false,
    writeReady = enabled && (!embedded || (embedded.canWrite === true && !embedded.readOnly)),
    displayKey = JSON.stringify([identity.identityKey, embedded?.customer.id,
      embedded?.contextIdentityKey, embedded?.canRead, businessScope.merchantId]),
    list = trpc.crmSalesOrder.list.useQuery(
      {
        keyword: search,
        page,
        pageSize: 20,
        ...(embedded ? { customerId: embedded.customer.id } : {}),
      },
      {
        enabled,
        retry: false,
        staleTime: 15000,
        placeholderData: (prev: any) => prev,
      },
    );
  const successfulList = React.useRef<any>({ key: displayKey, data: undefined });
  if (successfulList.current.key !== displayKey || !ready || !bindingCurrent ||
      embedded?.canRead === false || list.isError || list.isPlaceholderData) {
    successfulList.current = { key: displayKey, data: undefined,
      blockedData: list.data, blockedAt: list.dataUpdatedAt };
  }
  const listReady = enabled && list.isSuccess && !list.isError && !list.isFetching &&
    !list.isPlaceholderData && list.isFetchedAfterMount !== false &&
    (successfulList.current.blockedData !== list.data ||
      successfulList.current.blockedAt !== list.dataUpdatedAt);
  if (listReady) successfulList.current.data = list.data;
  const displayData = (enabled || businessScope.contextVerification.state === "revalidating") &&
      successfulList.current.key === displayKey ? successfulList.current.data : undefined,
    initialPending = !displayData,
    rows = displayData?.items ?? [],
    epoch = rows.map((x: any) => x.id + ":" + x.version).join(","),
    root = React.useRef<any>(null),
    scope = displayKey;
  const rowsRef = React.useRef<any>(rows);
  rowsRef.current = rows;
  React.useEffect(() => {
    setDetails({});
    setSession(null);
  }, [scope]);
  React.useEffect(() => {
    if (enabled && successfulList.current.blockedData &&
        successfulList.current.blockedData === list.data &&
        successfulList.current.blockedAt === list.dataUpdatedAt) list.refetch();
  }, [scope, enabled]);
  React.useEffect(() => {
    if (ready && identity.ready) {
      const receipt = __sv2_receipt(identity.storageScope),
        recovery = __sv2_createDraft(identity.storageScope);
      if (receipt) {
        setNotice(
          receipt.expenses?.length
            ? "订单已创建，但销售费用未保存，请打开订单补录。"
            : "订单已创建，请核对创建结果。",
        );
        setSession({
          id: receipt.id,
          key: scope + ":" + receipt.id,
          initialExpenses: receipt.expenses,
          recovery: receipt.pending,
        });
      } else if (recovery) {
        setNotice("新建保存结果待确认，请重试原请求核验，不能重复创建。");
        setSession({ new: true, key: recovery.payload.requestId, recovery });
      }
    }
  }, [ready, identity.ready, identity.storageScope, scope]);
  React.useEffect(() => {
    if (!enabled || !rows.length) return;
    const missingDetail = rows.some((r: any) => !Array.isArray(r.items));
    if (!missingDetail) return;
    let alive = true,
      active = 0;
    const queue: any[] = [],
      queued = new Set(),
      observer = new IntersectionObserver(
        (entries: any) => {
          entries.forEach((e: any) => {
            if (e.isIntersecting) enqueue(Number(e.target.dataset.orderId));
          });
        },
        { rootMargin: "0px" },
      );
    const pump = () => {
      while (alive && active < 3 && queue.length) {
        const row = queue.shift(),
          key = scope + ":" + row.id + ":" + row.version,
          cached = __sv2_cache.get(key);
        if (cached && Date.now() - cached.at < 60000) {
          setDetails((v: any) => ({ ...v, [row.id]: cached.data }));
          continue;
        }
        active++;
        utils.crmSalesOrder.get
          .fetch(
            { id: row.id, ...(embedded ? { customerId: row.customerId } : {}) },
            { staleTime: 0 },
          )
          .then((data: any) => {
            if (
              !alive ||
              data.id !== row.id ||
              data.customerId !== row.customerId ||
              data.version !== row.version
            )
              return;
            __sv2_cache.set(key, { at: Date.now(), data });
            if (__sv2_cache.size > 100)
              __sv2_cache.delete(__sv2_cache.keys().next().value);
            setDetails((v: any) => ({ ...v, [row.id]: data }));
          })
          .catch(() => {})
          .finally(() => {
            active--;
            pump();
          });
      }
    };
    function enqueue(id: any) {
      if (queued.has(id)) return;
      const row = rowsRef.current.find((x: any) => x.id === id);
      if (!row || Array.isArray(row.items)) return;
      queued.add(id);
      queue.push(row);
      pump();
    }
    root.current
      ?.querySelectorAll("[data-order-id]")
      .forEach((el: any) => observer.observe(el));
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [scope, enabled, epoch, tab]);
  const completed = (o: any) => __sv2_complete(o),
    filtered = rows.filter(
      (o: any) =>
        tab === "all" ||
        (tab === "cancelled" && o.status === "cancelled") ||
        (tab === "completed" && completed(o)) ||
        (tab === "payment" &&
          o.status !== "cancelled" &&
          !completed(o) &&
          __sv2_due(o) > 0n) ||
        (tab === "shipment" &&
          o.status !== "cancelled" &&
          !completed(o) &&
          o.shippedQty < o.orderedQty),
    ),
    tabCounts: Record<string, number> = {
      all: rows.length,
      payment: rows.filter(
        (o: any) =>
          o.status !== "cancelled" && !completed(o) && __sv2_due(o) > 0n,
      ).length,
      shipment: rows.filter(
        (o: any) =>
          o.status !== "cancelled" &&
          !completed(o) &&
          o.shippedQty < o.orderedQty,
      ).length,
      completed: rows.filter((o: any) => completed(o)).length,
      cancelled: rows.filter((o: any) => o.status === "cancelled").length,
    },
    informationRefs = filtered.map((o: any) => `crm-sales:${o.id}`),
    newInformationRows = useAdminNewInformationContextRows({ module: "sales",
      refs: informationRefs, scope: String(businessScope.merchantId), listReady,
      expectedAccountKey: businessScope.staffPrincipal.adminAccountId });
  let sales = 0n,
    due = 0n;
  filtered.forEach((o: any) => {
    if (tab === "cancelled" || o.status !== "cancelled") {
      sales += __sv2_micro(o.totalAmount);
    }
    if (o.status !== "cancelled") due += __sv2_due(o);
  });
  const refresh = () => {
    list.refetch();
  };
  return (
    <div className="__sv2_scope" ref={root}>
      <div className="aui-data-panel __sv2_toolbar">
        <__sv2_Input
          label="订单搜索"
          value={keyword}
          maxLength={128}
          onChange={setKeyword}
          placeholder="订单号、入库单号、客户、型号"
          onKeyDown={(e: any) => {
            if (e.key === "Enter") {
              setSearch(keyword.trim());
              setPage(1);
            }
          }}
        />
        <__sv2_Button
          onClick={() => {
            setSearch(keyword.trim());
            setPage(1);
          }}
        >
          筛选
        </__sv2_Button>
        <__sv2_Button onClick={refresh}>刷新</__sv2_Button>
        <div className="__sv2_summary">
          <div>
            <span>订单金额</span>
            <b>{initialPending ? "—" : __sv2_money(sales)}</b>
          </div>
          <div>
            <span>待收款</span>
            <b>{initialPending ? "—" : __sv2_money(due)}</b>
          </div>
        </div>
        <__sv2_Button
          primary
          disabled={!writeReady}
          onClick={() => setSession({ new: true, key: __sv2_id() })}
        >
          新建业务订单
        </__sv2_Button>
      </div>
      <div className="__sv2_tabs" role="tablist">
        {[
          ["all", "全部"],
          ["payment", "待收款"],
          ["shipment", "待出货"],
          ["completed", "已完成"],
          ["cancelled", "已取消"],
        ].map(([id, title]: any) => (
          <button
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "on" : ""}
            key={id}
            onClick={() => setTab(id)}
          >
            <span>{title}</span>
            <span className="__sv2_tab_count">{tabCounts[id]}</span>
          </button>
        ))}
      </div>
      {list.isError ? (
        <div role="alert" className="__sv2_alert">
          {__sv2_error(list.error)}
        </div>
      ) : null}
      <__sv2_InformationRetry rows={newInformationRows} refs={informationRefs} ready={listReady} />
      <div className="__sv2_listwrap">
        <table className="crm-sales-orders-table admin-table-readable __sv2_list">
          <thead>
            <tr>
              {[
                ["订单号 / 日期", ""],
                ["客户", ""],
                ["料号 / 入库单号", ""],
                ["数量 / 单价", "__sv2_n"],
                ["订单金额", "__sv2_n"],
                ["收款", ""],
                ["出货", ""],
                ["负责人", ""],
                ["操作", "__sv2_actions"],
              ].map(([t, cls]: any) => (
                <th key={t} className={cls || undefined}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((o: any) => {
              const d = __sv2_matchingDetail(details, o),
                  i = d.items?.[0],
                  firstSlip =
                    i?.inboundSlipNo ||
                    (d.companyStockAllocations ?? []).find(
                      (x: any) => x.orderItemId === i?.id && x.inboundSlipNo,
                    )?.inboundSlipNo ||
                    "",
                  open = (action: any) =>
                    setSession({ id: o.id, key: scope + ":" + o.id, action }),
                  cancel = o.status === "cancelled",
                ro = cancel || completed(o),
                dueAmt = __sv2_due(o),
                paidAmt = __sv2_paid(o),
                qtyText = Number(o.orderedQty ?? 0).toLocaleString("en-US"),
                taxShort =
                  o.salesTaxMode === "tax_included"
                    ? "含税"
                    : o.salesTaxMode === "tax_excluded"
                      ? "未税"
                      : "",
                unitPriceSub =
                  d.items?.length === 1
                    ? __sv2_money(i.price ?? i.unitPrice, 4) +
                      (taxShort ? " " + taxShort : "")
                    : d.items?.length > 1
                      ? "多价" + (taxShort ? " " + taxShort : "")
                      : taxShort || "—",
                hasExpenses = __sv2_micro(o.salesExpenses ?? "0") > 0n;
              return (
                <tr
                  data-order-id={o.id}
                  key={o.id}
                  ref={newInformationRows.getRow(`crm-sales:${o.id}`).ref}
                  className={cancel ? "__sv2_row_cancelled" : undefined}
                >
                  <td>
                    <button
                      type="button"
                      className="crm-sales-orders-order-link __sv2_order"
                      onClick={() => open("edit")}
                    >
                      {o.orderNumber}
                    </button>
                    <AdminNewInformationRowBadge isNew={newInformationRows.getRow(`crm-sales:${o.id}`).isNew} />
                    <small className="__sv2_subline">
                      {__sv2_date(o.createdAt)}
                    </small>
                  </td>
                  <td>
                    <div
                      className="__sv2_customer_ellipsis"
                      title={o.customerName}
                    >
                      {o.customerName}
                    </div>
                    {o.sourceType !== "company_stock" && o.demandNo ? (
                      <small className="__sv2_subline">{o.demandNo}</small>
                    ) : null}
                  </td>
                  <td>
                    <div
                      className="__sv2_part_primary"
                      title={i?.partNumber ?? ""}
                    >
                      {i?.partNumber ?? (Array.isArray(d.items) ? "—" : "正在读取…")}
                      {d.items?.length > 1
                        ? " +" + (d.items.length - 1) + "项"
                        : ""}
                    </div>
                    {firstSlip ? (
                      <small className="__sv2_subline">
                        <a
                          href={__sv2_inboundHref(firstSlip)}
                          className="__sv2_slip_link"
                          onClick={(e: any) =>
                            __sv2_openInboundSlip(firstSlip, e)
                          }
                          title={"查看入库单 " + firstSlip}
                        >
                          {firstSlip}
                        </a>
                      </small>
                    ) : null}
                  </td>
                  <td className="__sv2_n">
                    <div className="__sv2_qty_val">{qtyText}</div>
                    <small className="__sv2_subline">{unitPriceSub}</small>
                  </td>
                  <td className="__sv2_n">
                    <div className="__sv2_amount_val">
                      {__sv2_money(o.totalAmount)}
                    </div>
                    {hasExpenses ? (
                      <small className="__sv2_subline">
                        含费用 {__sv2_money(o.salesExpenses)}
                      </small>
                    ) : !taxShort ? (
                      <small className="__sv2_subline __sv2_amber">
                        税口径待核
                      </small>
                    ) : null}
                  </td>
                  <td className="__sv2_status_cell">
                    <div className="__sv2_status_row">
                      <span
                        className={
                          "__sv2_dot " +
                          (dueAmt === 0n
                            ? "__sv2_dot_green"
                            : paidAmt > 0n
                              ? "__sv2_dot_amber"
                              : "__sv2_dot_muted")
                        }
                        aria-hidden="true"
                      >
                        ●
                      </span>
                      <span className="__sv2_status_text">
                        {o.paymentStatus === "monthly"
                          ? "月结登记"
                          : dueAmt === 0n
                            ? "已收款"
                            : paidAmt > 0n
                              ? "部分收款"
                              : "未收款"}
                      </span>
                    </div>
                    {!cancel && dueAmt > 0n ? (
                      <small className="__sv2_subline __sv2_nowrap">
                        待收 {__sv2_money(dueAmt)}
                      </small>
                    ) : cancel && paidAmt > 0n ? (
                      <small className="__sv2_subline __sv2_nowrap">
                        需线下退款
                      </small>
                    ) : null}
                  </td>
                  <td className="__sv2_status_cell">
                    <div className="__sv2_status_row">
                      <span
                        className={
                          "__sv2_dot " +
                          (o.shippedQty >= o.orderedQty
                            ? "__sv2_dot_green"
                            : o.shippedQty > 0
                              ? "__sv2_dot_amber"
                              : "__sv2_dot_muted")
                        }
                        aria-hidden="true"
                      >
                        ●
                      </span>
                      <span className="__sv2_status_text">
                        {o.shipmentStatus === "shipped"
                          ? "已出货"
                          : o.shippedQty > 0
                            ? "部分出货"
                            : "未出货"}
                      </span>
                    </div>
                    {!cancel && o.shippedQty > 0 && o.shippedQty < o.orderedQty ? (
                      <small className="__sv2_subline __sv2_nowrap">
                        {Number(o.shippedQty).toLocaleString("en-US")}/
                        {qtyText}
                      </small>
                    ) : cancel && o.shippedQty > 0 ? (
                      <small className="__sv2_subline __sv2_nowrap">
                        已回补库存
                      </small>
                    ) : null}
                  </td>
                  <td>
                    <div
                      className="__sv2_owner_cell"
                      title={o.responsibleName || o.createdByName || ""}
                    >
                      {o.responsibleName || o.createdByName || "—"}
                    </div>
                  </td>
                  <td className="__sv2_actions">
                    <button type="button" onClick={() => open("edit")}>
                      {cancel ? "查看" : "编辑"}
                    </button>
                    {!ro ? (
                      <>
                        <button type="button" disabled={!writeReady} onClick={() => open("payment")}>
                          收款
                        </button>
                        <button type="button" disabled={!writeReady} onClick={() => open("shipment")}>
                          出货
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              );
            })}
            {initialPending ? (
              <tr>
                <td colSpan={9} className="__sv2_empty">
                  正在读取订单…
                </td>
              </tr>
            ) : !filtered.length && !list.isFetching ? (
              <tr>
                <td colSpan={9} className="__sv2_empty">
                  当前页暂无符合此页签的订单
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="aui-pagination __sv2_pagination">
        <span>
          共 {displayData?.total ?? 0} 条 · 当前页 {filtered.length} 条
        </span>
        <div>
          <__sv2_Button
            disabled={page <= 1 || list.isFetching}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </__sv2_Button>
          <span>
            第 {page} / {Math.max(1, Math.ceil((displayData?.total ?? 0) / 20))}{" "}
            页
          </span>
          <__sv2_Button
            disabled={page * 20 >= (displayData?.total ?? 0) || list.isFetching}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </__sv2_Button>
        </div>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {session ? (
        <__sv2_Editor
          key={scope + session.key}
          session={session}
          enabled={enabled}
          writeReady={writeReady}
          embedded={embedded}
          onClose={() => setSession(null)}
          onChanged={(msg: any) => {
            setNotice(msg);
            refresh();
            embedded?.onOrderChanged?.();
          }}
        />
      ) : null}
    </div>
  );
}
export function __sv2_Editor({
  session,
  enabled,
  writeReady = enabled,
  readOnlyView = false,
  onInspectInbound,
  embedded,
  onClose,
  onChanged,
}: any) {
  const identity = useCompanyStockScope(),
    auth = useAuth(),
    businessScope = useBusinessScope(),
    utils = trpc.useUtils(),
    [orderId, setOrderId] = React.useState<any>(session.id ?? null),
    [order, setOrder] = React.useState<any>(null),
    [form, setForm] = React.useState<any>(
      () =>
        session.recovery?.frozen ??
        __sv2_new(auth.user?.name ?? auth.user?.username),
    ),
    [error, setError] = React.useState<any>(""),
    [review, setReview] = React.useState<any>(false),
    [reason, setReason] = React.useState<any>(""),
    [history, setHistory] = React.useState<any>(false),
    [picker, setPicker] = React.useState<any>(null),
    [customerPicker, setCustomerPicker] = React.useState<any>(false),
    [customerCreateOpen, setCustomerCreateOpen] = React.useState<any>(false),
    [customerCreateSeed, setCustomerCreateSeed] = React.useState<any>(""),
    [lotSearch, setLotSearch] = React.useState<any>(""),
    [lotKeyword, setLotKeyword] = React.useState<any>(""),
    [lotPage, setLotPage] = React.useState<any>(1),
    [slipPickerIdx, setSlipPickerIdx] = React.useState<any>(null),
    [slipQuery, setSlipQuery] = React.useState<any>(""),
    [slipFilterMode, setSlipFilterMode] = React.useState<"same_part" | "all">(
      "same_part",
    ),
    [slipDraftPick, setSlipDraftPick] = React.useState<any>(null),
    [pending, setPending] = React.useState<any>(session.recovery ?? null),
    [busy, setBusy] = React.useState<any>(false),
    [payOpen, setPayOpen] = React.useState<any>(session.action === "payment"),
    [shipOpen, setShipOpen] = React.useState<any>(
      session.action === "shipment",
    ),
    [pay, setPay] = React.useState<any>({
      method: "bank",
      amount: "",
      date: __sv2_today(),
      note: "",
    }),
    [ship, setShip] = React.useState<any>({
      method: "pickup",
      company: "",
      number: "",
      qty: {},
    }),
    [cancelOpen, setCancelOpen] = React.useState<any>(false),
    [cancelReason, setCancelReason] = React.useState<any>(""),
    [previewInput, setPreviewInput] = React.useState<any>(null),
    [demandSearch, setDemandSearch] = React.useState<any>("");
  const [createId] = React.useState<any>(
      () => session.recovery?.payload.requestId ?? __sv2_id(),
    ),
    [expenseId] = React.useState<any>(__sv2_id),
    reviseId = React.useRef<any>(__sv2_id()),
    registrationIntent = React.useRef<"payment" | "shipment" | null>(
      session.recovery?.afterSave ?? null,
    ),
    guard = React.useRef<any>({
      alive: true,
      enabled,
      identity: identity.identityKey,
    }),
    running = React.useRef<any>(false),
    runningContext = React.useRef<any>(null),
    startIdentity = React.useRef<any>(identity.identityKey);
  const writeContext = JSON.stringify([identity.identityKey, identity.storageScope,
    businessScope.contextVerification.authorizationVersion, enabled, writeReady,
    __sv2_bindingCurrent(businessScope, auth), embedded?.customer.id,
    embedded?.canRead, embedded?.canWrite, embedded?.readOnly]);
  if (guard.current.context !== writeContext) {
    guard.current.context = writeContext;
    guard.current.generation = (guard.current.generation ?? 0) + 1;
  }
  guard.current.enabled = enabled && writeReady && __sv2_bindingCurrent(businessScope, auth);
  guard.current.identity = identity.identityKey;
  React.useEffect(
    () => () => {
      guard.current.alive = false;
    },
    [],
  );
  const writable = () =>
    guard.current.alive &&
    guard.current.enabled &&
    guard.current.identity === startIdentity.current &&
    (!running.current || runningContext.current === guard.current.generation);
  const isNew = !orderId,
    read = trpc.crmSalesOrder.get.useQuery(
      {
        id: orderId ?? 1,
        ...(embedded ? { customerId: embedded.customer.id } : {}),
      },
      {
        enabled: enabled && !!orderId,
        retry: false,
        staleTime: 0,
        refetchOnMount: "always",
        placeholderData: undefined,
      },
    ),
    create = trpc.crmSalesOrder.createCompanyStock.useMutation({
      retry: false,
    }),
    createDemand = trpc.crmSalesOrder.create.useMutation({ retry: false }),
    revise = trpc.crmSalesOrder.revise.useMutation({ retry: false }),
    payment = trpc.crmSalesOrder.recordPayment.useMutation({ retry: false }),
    shipment = trpc.crmSalesOrder.shipCompanyStock.useMutation({
      retry: false,
    }),
    cancel = trpc.crmSalesOrder.cancel.useMutation({ retry: false }),
    allocate = trpc.crmSalesOrder.allocateCompanyStock.useMutation({
      retry: false,
    });
  const currentIdentity = identity.identityKey === startIdentity.current &&
    __sv2_bindingCurrent(businessScope, auth) && embedded?.canRead !== false,
    detailReady = enabled && currentIdentity && !!order && read.isSuccess &&
      !read.isError && !read.isFetching && !read.isPlaceholderData &&
      read.isFetchedAfterMount !== false && read.data?.id === orderId &&
      order.id === orderId && order.version === read.data.version &&
      order.customerId === read.data.customerId &&
      (!embedded || order.customerId === embedded.customer.id),
    detailRefs = order ? [`crm-sales:${order.id}`] : [],
    newInformationRows = useAdminNewInformationContextRows({ module: "sales",
      refs: detailRefs, scope: String(businessScope.merchantId), listReady: detailReady,
      retainUnreadWhileVisible: false,
      expectedAccountKey: businessScope.staffPrincipal.adminAccountId });
  guard.current.enabled = guard.current.enabled && !read.isError && !read.isPlaceholderData;
  React.useEffect(() => {
    if (
      enabled &&
      currentIdentity &&
      read.isSuccess &&
      !read.isError && !read.isPlaceholderData && read.isFetchedAfterMount !== false &&
      !read.isFetching &&
      read.data?.id === orderId &&
      (!embedded || read.data.customerId === embedded.customer.id) &&
      !order
    ) {
      setOrder(read.data);
      setForm({
        ...__sv2_form(read.data),
        ...(session.initialExpenses
          ? { expenses: session.initialExpenses }
          : {}),
      });
      if (session.initialExpenses?.length)
        setError("订单已创建，但销售费用未保存，请补录。不会再次创建订单。");
      setPay((v: any) => ({
        ...v,
        amount: __sv2_trim(__sv2_text(__sv2_due(read.data))),
      }));
      if (session.action === "shipment") setShip((v: any) => ({ ...v,
        qty: Object.fromEntries((read.data.companyStockAllocations ?? [])
          .filter((x: any) => x.reservedQty > 0)
          .map((x: any) => [x.id, String(x.reservedQty)])) }));
    }
  }, [read.data, read.isFetching, read.isError, read.isPlaceholderData, orderId, enabled, currentIdentity, order]);
  const readonly = !isNew && (readOnlyView || order?.status === "cancelled"),
    locked = busy || !!pending || !enabled || !writeReady || !currentIdentity || read.isError || readonly,
    customerLocked = false,
    totals = __sv2_totals(form),
    diffs = order ? __sv2_diffs(order, form) : [],
    errors = __sv2_validate(form, order),
    change = (patch: any) => {
      if (!locked) {
        setForm((v: any) => ({ ...v, ...patch }));
        setError("");
        setReview(false);
      }
    },
    changeLine = (k: any, patch: any) =>
      change({
        lines: form.lines.map((l: any, j: any) =>
          j === k ? { ...l, ...patch } : l,
        ),
      });
  const lots = trpc.crmSalesOrder.companyStockCandidates.useQuery(
    {
      customerId: form.customerId ?? 1,
      keyword:
        slipPickerIdx !== null
          ? slipQuery.trim() ||
            (slipFilterMode === "same_part"
              ? String(form.lines[slipPickerIdx]?.partNumber ?? "")
              : "")
          : lotKeyword,
      page: lotPage,
      pageSize: 20,
      ...(!isNew && order?.companyStockAllocations?.length
        ? {
            selectedLotIds: Array.from(
              new Set(order.companyStockAllocations.map((x: any) => x.lotId)),
            ),
          }
        : {}),
    },
    {
      enabled:
        enabled &&
        !!form.customerId &&
        (form.source === "company_stock" || shipOpen || slipPickerIdx !== null) &&
        !readonly,
      retry: false,
      staleTime: 10000,
      placeholderData: undefined,
    },
  );
  const demands = trpc.crmSalesOrder.candidates.useQuery(
    {
      customerId: form.customerId ?? 1,
      keyword: demandSearch,
      page: 1,
      pageSize: 10,
    },
    {
      enabled:
        enabled && isNew && form.source === "demand" && !!form.customerId,
      retry: false,
      staleTime: 0,
      placeholderData: undefined,
    },
  );
  const signature = JSON.stringify([
    form.lines.map((l: any) => [l.qty, l.price, l.allocations]),
    form.salesTaxMode,
    form.customerId,
    form.confirmationNote,
    form.dueDate,
  ]);
  React.useEffect(() => {
    setPreviewInput(null);
    if (
      !enabled ||
      form.source !== "company_stock" ||
      !form.customerId ||
      !form.lines.length
    )
      return;
    const timer = setTimeout(() => {
      try {
        let payload = isNew
          ? __sv2_payload(
              form,
              createId,
            )
          : __sv2_editPreview(order, form);
        if (
          !payload ||
          form.lines.some(
            (l: any) => !/^[1-9]\d*$/.test(l.qty) || !__sv2_PRICE.test(l.price),
          )
        )
          return;
        setPreviewInput(payload);
      } catch {}
    }, 450);
    return () => clearTimeout(timer);
  }, [signature, isNew, order, enabled]);
  const preview = trpc.crmSalesOrder.previewCompanyStock.useQuery(
    previewInput ?? {
      customerId: form.customerId ?? 1,
      items: [],
      salesTaxMode: "tax_included",
      dueDate: null,
      confirmationNote: "",
      customerConfirmed: false,
    },
    {
      enabled: enabled && !!previewInput && !readonly,
      retry: false,
      staleTime: 10000,
      placeholderData: undefined,
    },
  );
  const sameQty =
      order &&
      form.lines.every((l: any) => Number(l.qty) === l.orderedQty) &&
      form.salesTaxMode === order.salesTaxMode,
    financeBase =
      !isNew && sameQty && !(order?.profitBreakdown?.packageRecovery && diffs.length)
        ? order
        : previewInput &&
            preview.isSuccess &&
            !preview.isFetching &&
            !preview.isError
          ? preview.data
          : null,
    finance =
      readonly && order
        ? __sv2_localFinance(order, form)
        : __sv2_localFinance(financeBase, form),
    estimated = isNew || diffs.length > 0;
  const savedDetail = (data: any, id: number, result?: any) => {
    if (data?.id !== id || !Number.isSafeInteger(data?.version) ||
        (result?.id != null && result.id !== id) ||
        (result?.version != null && result.version !== data.version) ||
        (embedded && data.customerId !== embedded.customer.id)) {
      throw { data: { code: "CONFLICT" }, message: "订单详情与保存结果不一致，请重新读取后核对。" };
    }
    return data;
  };
  const openRegistration = (kind: "payment" | "shipment", data: any, saved = false) => {
    if (!writable() || !data || data.status === "cancelled") return;
    if (!saved && (kind === "payment" ? payOpen : shipOpen)) return;
    // Use the fetched save result, never the order from the initiating render.
    if (kind === "payment") {
      payRequest.current = null;
      setPay({ method: "bank", amount: __sv2_trim(__sv2_text(__sv2_due(data))),
        date: __sv2_today(), note: "" });
      setPayOpen(true);
    } else {
      shipRequest.current = null;
      setShip({ method: "pickup", company: "", number: "",
        qty: Object.fromEntries((data.companyStockAllocations ?? [])
          .filter((x: any) => x.reservedQty > 0)
          .map((x: any) => [x.id, String(x.reservedQty)])) });
      setShipOpen(true);
    }
  };
  const refresh = async (id = orderId, result?: any) => {
    const data = await utils.crmSalesOrder.get.fetch(
      {
        id,
        ...(embedded ? { customerId: embedded.customer.id } : {}),
      },
      { staleTime: 0 },
    );
    savedDetail(data, id, result);
    utils.crmSalesOrder.companyStockCandidates?.invalidate?.();
    if (writable()) {
      setOrder(data);
      setForm(__sv2_form(data));
      reviseId.current = __sv2_id();
      setReason("");
      setReview(false);
      setPending(null);
      setPay((v: any) => ({
        ...v,
        amount: __sv2_trim(__sv2_text(__sv2_due(data))),
      }));
    }
    return data;
  };
  const finish = async (result: any, operation: any) => {
    if (!writable()) return null;
    const { frozen, afterSave } = operation;
    const id = result.id;
    __sv2_receipt(identity.storageScope, { id, expenses: frozen.expenses,
      pending: operation });
    __sv2_createDraft(identity.storageScope, null);
    setOrderId(id);
    const data = await utils.crmSalesOrder.get.fetch({ id }, { staleTime: 0 });
    if (!writable()) return null;
    savedDetail(data, id, result);
    setOrder(data);
    setForm(__sv2_form(data));
    if (frozen.expenses.length) {
      const expenseOperation = {
        kind: "revise", afterSave, created: true,
        frozen: { ...__sv2_form(data), expenses: frozen.expenses },
        payload: {
          id,
          version: data.version,
          requestId: expenseId,
          reason: "新建订单补录销售费用",
          confirmationNote: frozen.confirmationNote.trim(),
          dueDate: frozen.dueDate || null,
          lines: data.items.map((i: any) => ({
            orderItemId: i.id,
            orderedQty: i.orderedQty,
            unitPrice: i.unitPrice,
          })),
          expenses: frozen.expenses.map((e: any) => ({
            title: e.title.trim(),
            amount: e.amount.trim(),
            note: e.note.trim(),
          })),
        },
      };
      setPending(expenseOperation);
      __sv2_receipt(identity.storageScope, { id, expenses: frozen.expenses,
        pending: expenseOperation });
      try {
        const expenseResult = await revise.mutateAsync(expenseOperation.payload);
        if (!writable()) return null;
        const fresh = await utils.crmSalesOrder.get.fetch(
          { id },
          { staleTime: 0 },
        );
        savedDetail(fresh, id, expenseResult);
        if (writable()) {
          setOrder(fresh);
          setForm(__sv2_form(fresh));
          setError("订单已创建，销售费用已保存。");
          __sv2_receipt(identity.storageScope, null);
          setPending(null);
          return fresh;
        }
      } catch (err: any) {
        if (writable()) {
          setForm({ ...__sv2_form(data), expenses: frozen.expenses });
          if (__sv2_definite(err)) {
            setPending(null);
            registrationIntent.current = null;
            __sv2_receipt(identity.storageScope, { id, expenses: frozen.expenses });
          }
          setError(
            "订单已创建，费用未保存，请补录：" + __sv2_error(err),
          );
        }
      }
      return null;
    } else {
      setError("订单已创建。");
      __sv2_receipt(identity.storageScope, null);
    }
    setPending(null);
    return data;
  };
  const submit = async (afterSave = registrationIntent.current) => {
    if (!writable() || running.current || readonly) return;
    if (!pending && errors.length) {
      setError(errors.join("；"));
      return;
    }
    if (!isNew && !pending && !reason.trim()) {
      setError("请填写修改原因（200字内）");
      return;
    }
    let operation = pending;
    if (!operation) {
      if (isNew) {
        operation = {
          kind: form.source === "demand" ? "createDemand" : "create",
          payload: __sv2_payload(form, createId),
          frozen: JSON.parse(JSON.stringify(form)),
          afterSave,
        };
      } else {
        operation = {
          kind: "revise",
          afterSave,
          payload: {
            id: order.id,
            version: order.version,
            requestId: reviseId.current,
            reason: reason.trim(),
            ...(form.orderDate && form.orderDate !== __sv2_date(order.createdAt)
              ? { orderDate: form.orderDate }
              : {}),
            dueDate: form.dueDate || null,
            confirmationNote: form.confirmationNote.trim(),
            ...(form.salesTaxMode ? { salesTaxMode: form.salesTaxMode } : {}),
            ...(form.customerId !== order.customerId
              ? { customerId: form.customerId }
              : {}),
            ...((order.shipments ?? []).some(
              (s: any) =>
                form.shipmentDates?.[s.id] &&
                form.shipmentDates[s.id] !== __sv2_date(s.createdAt),
            )
              ? {
                  shipmentDates: (order.shipments ?? [])
                    .filter(
                      (s: any) =>
                        form.shipmentDates?.[s.id] &&
                        form.shipmentDates[s.id] !== __sv2_date(s.createdAt),
                    )
                    .map((s: any) => ({
                      shipmentId: s.id,
                      shippedAt: form.shipmentDates[s.id],
                    })),
                }
              : {}),
            lines: form.lines.map((l: any) => ({
              orderItemId: l.orderItemId,
              orderedQty: Number(l.qty),
              unitPrice: l.price.trim(),
              inboundOrderId: l.inboundOrderId ?? null,
              inboundSlipNo: String(l.inboundSlipNo ?? "").trim() || null,
            })),
            expenses: form.expenses.map((e: any) => ({
              title: e.title.trim(),
              amount: e.amount.trim(),
              note: e.note.trim(),
            })),
          },
        };
      }
    }
    runningContext.current = guard.current.generation;
    running.current = true;
    setBusy(true);
    setPending(operation);
    if (operation.kind !== "revise")
      __sv2_createDraft(identity.storageScope, operation);
    setError("");
    try {
      const result = await (
        operation.kind === "create"
          ? create
          : operation.kind === "createDemand"
            ? createDemand
            : revise
      ).mutateAsync(operation.payload);
      if (!writable()) return;
      if (operation.kind !== "revise") {
        const data = await finish(result, operation);
        if (!writable()) return;
        if (data && operation.afterSave) openRegistration(operation.afterSave, data, true);
        registrationIntent.current = null;
        onChanged("业务订单已创建：" + result.orderNumber);
      } else {
        const data = await refresh(operation.payload.id, result);
        if (!writable()) return;
        if (operation.afterSave) openRegistration(operation.afterSave, data, true);
        registrationIntent.current = null;
        setError(
          result.replayed
            ? "已返回此前保存结果。"
            : "保存修改成功，订单利润已重算。",
        );
        onChanged("订单已更新");
        __sv2_receipt(identity.storageScope, null);
      }
    } catch (err: any) {
      if (writable()) {
        setError(__sv2_error(err));
        if (__sv2_definite(err)) {
          setPending(null);
          registrationIntent.current = null;
          if (operation.kind !== "revise")
            __sv2_createDraft(identity.storageScope, null);
          else if (operation.created)
            __sv2_receipt(identity.storageScope, { id: operation.payload.id,
              expenses: operation.frozen.expenses });
        }
      }
    } finally {
      running.current = false;
      if (writable()) setBusy(false);
    }
  };
  const register = (kind: "payment" | "shipment") => {
    if (locked || !writable() || running.current || (!isNew && !order)) return;
    if (errors.length) {
      setError(errors.join("；"));
      return;
    }
    if (!isNew && !diffs.length) {
      openRegistration(kind, order);
      return;
    }
    registrationIntent.current = kind;
    setError("");
    setPayOpen(false);
    setShipOpen(false);
    if (isNew) void submit(kind);
    else setReview(true);
  };
  const close = () => {
    if (busy) return;
    if (pending) {
      setError("保存结果尚未确认，请先重试原请求核验，不可丢弃请求标识。");
      return;
    }
    if (
      ((isNew &&
        (form.lines.length || form.expenses.length || form.confirmationNote)) ||
        (!isNew && diffs.length)) &&
      !globalThis.confirm("修改尚未保存，确认放弃并关闭？")
    )
      return;
    onClose();
  };
  const action = async (kind: any, payload: any) => {
    if (!writable() || running.current || readonly) return;
    if (diffs.length && kind !== "cancel") {
      setError("请先保存订单修改，再登记收款或出货。");
      return;
    }
    runningContext.current = guard.current.generation;
    running.current = true;
    setBusy(true);
    try {
      await (
        kind === "payment"
          ? payment
          : kind === "cancel"
            ? cancel
            : kind === "allocate"
              ? allocate
              : shipment
      ).mutateAsync(payload);
      if (writable()) {
        await refresh();
        setPayOpen(false);
        setShipOpen(false);
        setCancelOpen(false);
        if (kind === "cancel") setCancelReason("");
        setError(kind === "cancel" ? "订单已取消。" : "操作成功。");
        onChanged(kind === "cancel" ? "订单已取消" : "订单已更新");
      }
    } catch (err: any) {
      if (writable()) setError(__sv2_error(err));
    } finally {
      running.current = false;
      if (writable()) setBusy(false);
    }
  };
  const payRequest = React.useRef<any>(null),
    shipRequest = React.useRef<any>(null);
  const sumAllocQty = (allocs: any[]) => {
    let sum = 0,
      hasAny = false;
    for (const a of allocs) {
      if (/^\d+$/.test(String(a.qty ?? ""))) {
        sum += Number(a.qty);
        hasAny = true;
      }
    }
    return hasAny ? String(sum) : "";
  };
  const addLot = (lot: any) => {
    if (locked) return;
    const lotData = { ...lot, qty: "", consumedQty: 0 };
    if (typeof picker === "number" && form.lines[picker]) {
      const row = form.lines[picker];
      if (
        row.allocations.length &&
        [row.partNumber, row.brand ?? "", row.pkg ?? "", row.dc ?? ""].join(
          "|",
        ) !==
          [lot.partNumber, lot.brand ?? "", lot.pkg ?? "", lot.dc ?? ""].join(
            "|",
          )
      ) {
        setError(
          "同一行多批次必须料号、品牌、封装、DC完全一致；不同物料请添加新行。",
        );
        return;
      }
      if (row.allocations.some((x: any) => x.lotId === lot.lotId)) {
        setError("本行不能重复选择同一批次。");
        return;
      }
      const nextAllocs = [...row.allocations, lotData];
      changeLine(picker, {
        ...(!row.allocations.length
          ? {
              partNumber: lot.partNumber,
              brand: lot.brand,
              pkg: lot.pkg,
              dc: lot.dc,
            }
          : {}),
        allocations: nextAllocs,
        ...(nextAllocs.length > 1 ? { qty: sumAllocQty(nextAllocs) } : {}),
      });
    } else
      change({
        lines: [
          ...form.lines,
          {
            partNumber: lot.partNumber,
            brand: lot.brand,
            pkg: lot.pkg,
            dc: lot.dc,
            qtyUnit: "个",
            qty: "",
            price: "",
            shippedQty: 0,
            allocations: [lotData],
          },
        ],
      });
    setPicker(null);
  };
  const availableFor = (l: any) => {
    if (isNew)
      return (l.allocations ?? []).reduce(
        (n: any, x: any) => n + Number(x.availableQty ?? 0),
        0,
      );
    const byId = new Map(
      [...(lots.data?.items ?? []), ...(lots.data?.selectedItems ?? [])].map(
        (x: any) => [x.lotId, x],
      ),
    );
    const allocations = (order?.companyStockAllocations ?? []).filter(
      (x: any) => x.orderItemId === l.orderItemId,
    );
    if (allocations.some((x: any) => !byId.has(x.lotId))) return "—";
    return allocations.reduce(
      (n: any, x: any) => n + Number(byId.get(x.lotId).availableQty ?? 0),
      0,
    );
  };
  return (
    <Dialog
      open={true}
      onOpenChange={(v: any) => {
        if (!v) close();
      }}
    >
      <DialogContent
        className="crm-sales-orders-dialog __sv2_scope __sv2_dialog"
        showCloseButton={false}
        onPointerDownOutside={(e: any) => e.preventDefault()}
        onEscapeKeyDown={(e: any) => {
          if (busy || pending) e.preventDefault();
        }}
        aria-describedby="__sv2_desc"
      >
        <div className="__sv2_dialoghead">
          <DialogHeader>
            <DialogTitle>{isNew ? "新建业务订单" : "销售订单详情"}</DialogTitle>
            {order ? <small className="__sv2_dialog_subtitle">{order.orderNumber} · 创建于 {__sv2_date(order.createdAt)}</small> : null}
          </DialogHeader>
          <div>
            {order ? (
              <__sv2_Button onClick={() => setHistory(true)}>
                记录 {order.audits?.length ?? 0}
              </__sv2_Button>
            ) : null}
            <button
              type="button"
              aria-label="关闭订单弹窗"
              className="__sv2_x"
              onClick={close}
            >
              ×
            </button>
          </div>
        </div>
        <span id="__sv2_desc" className="sr-only">
          统一两栏查看与编辑业务订单
        </span>
        <div className="__sv2_body">
          {read.isError ? (
            <div className="__sv2_alert" role="alert">
              {__sv2_error(read.error)}
              <__sv2_Button onClick={() => read.refetch()}>
                重新读取
              </__sv2_Button>
            </div>
          ) : null}
          <__sv2_InformationRetry rows={newInformationRows} refs={detailRefs} ready={detailReady} />
          {!currentIdentity || (!isNew && (!order || read.isError || read.isPlaceholderData)) ? (
            <p role="status">正在读取订单…</p>
          ) : (
            <div className="__sv2_grid" ref={order ? newInformationRows.getRow(`crm-sales:${order.id}`).ref : undefined}>
              <div className="__sv2_left">
                <section className="aui-data-panel __sv2_card">
                  <div className="__sv2_heading">
                    <strong>客户与交付</strong>
                    <div>
                      {isNew ? (
                        <div className="__sv2_segment">
                          <button
                            type="button"
                            className={
                              form.source === "company_stock" ? "on" : ""
                            }
                            disabled={locked}
                            onClick={() =>
                              change({
                                source: "company_stock",
                                salesTaxMode: "tax_included",
                                lines: [],
                                demand: null,
                              })
                            }
                          >
                            公司库存
                          </button>
                          <button
                            type="button"
                            className={form.source === "demand" ? "on" : ""}
                            disabled={locked}
                            onClick={() =>
                              change({
                                source: "demand",
                                salesTaxMode: "",
                                lines: [],
                                demand: null,
                              })
                            }
                          >
                            需求采购
                          </button>
                        </div>
                      ) : (
                        <small>
                          {order.sourceType === "company_stock"
                            ? "公司库存"
                            : "需求采购 · " + (order.demandNo ?? "")}
                        </small>
                      )}
                    </div>
                  </div>
                  <div className="__sv2_meta">
                    <div>
                      <span>订单号：</span>
                      {order?.orderNumber ?? "保存后生成"}
                    </div>
                    <div>
                      <span>状态：</span>
                      {order ? __sv2_status(order) : "新建"}
                    </div>
                    <div>
                      <span>客户：</span>
                      {form.customerName || "请选择客户"}
                      {customerLocked ? (
                        "（锁定）"
                      ) : !locked ? (
                        <button
                          type="button"
                          className="__sv2_link"
                          onClick={() => setCustomerPicker(!customerPicker)}
                        >
                          {form.customerId ? " 更换" : " 选择客户"}
                        </button>
                      ) : null}
                    </div>
                    <div>
                      <span>负责人：</span>
                      {order?.responsibleName || order?.createdByName || form.owner}
                    </div>
                    <label>
                      <span>下单日期：</span>
                      <__sv2_Input
                        label="下单日期"
                        type="date"
                        value={form.orderDate}
                        disabled={locked}
                        onChange={(v: any) => change({ orderDate: v })}
                      />
                    </label>
                    <label>
                      <span>约定交付：</span>
                      <__sv2_Input
                        label="约定交付日期"
                        type="date"
                        value={form.dueDate}
                        disabled={locked}
                        onChange={(v: any) => change({ dueDate: v })}
                      />
                    </label>
                  </div>
                  {customerPicker && !customerLocked && !locked ? (
                    <div className="__sv2_picker">
                      <SalesCustomerPicker
                        enabled={enabled && !locked}
                        onQuickCreate={(kw: string) => {
                          setCustomerCreateSeed(kw);
                          setCustomerCreateOpen(true);
                        }}
                        onSelect={(customer: any) => {
                          if (writable()) {
                            change({
                              customerId: customer.id,
                              customerName: customer.name,
                              lines: isNew ? [] : form.lines,
                            });
                            setCustomerPicker(false);
                          }
                        }}
                      />
                    </div>
                  ) : null}
                </section>
                {isNew && form.source === "demand" ? (
                  <section className="aui-data-panel __sv2_card">
                    <div className="__sv2_heading">
                      <strong>关联需求</strong>
                      <small>沿用客户需求转单</small>
                    </div>
                    <__sv2_Input
                      label="搜索关联需求"
                      value={demandSearch}
                      onChange={setDemandSearch}
                      placeholder="需求号、型号"
                    />
                    {demands.isError ? (
                      <p className="__sv2_red">{__sv2_error(demands.error)}</p>
                    ) : null}
                    {(demands.data?.items ?? []).map((d: any) => (
                      <button
                        type="button"
                        key={d.id}
                        disabled={locked}
                        className="__sv2_demand"
                        onClick={() =>
                          change({
                            demand: d,
                            lines: (d.items ?? [])
                              .filter(
                                (i: any) => Number(i.remainingQty ?? i.qty) > 0,
                              )
                              .map((i: any) => ({
                                ...i,
                                sourceDemandItemId: i.id,
                                qty: String(i.remainingQty ?? i.qty),
                                price: __sv2_trim(
                                  i.agreedUnitPrice ?? i.unitPrice ?? "",
                                ),
                                shippedQty: 0,
                                allocations: [],
                              })),
                          })
                        }
                      >
                        {d.demandNo} · {d.projectName} · {d.items?.length ?? 0}
                        行
                      </button>
                    ))}
                    {form.demand ? (
                      <small>
                        已选 {form.demand.demandNo} · 版本{" "}
                        {form.demand.revision ?? 1}
                      </small>
                    ) : null}
                  </section>
                ) : null}
                <section className="crm-order-section">
                  <div className="__sv2_heading">
                    <strong>订单明细</strong>
                    <div className="__sv2_tax">
                      <span>销售口径</span>
                      <select
                        className="crm-input"
                        aria-label="销售含税口径"
                        disabled={
                          locked ||
                          (!isNew &&
                            !order?.salesTaxMode &&
                            !order?.companyStockAllocated) ||
                          (form.source === "demand" && isNew)
                        }
                        value={form.salesTaxMode}
                        onChange={(e: any) =>
                          change({ salesTaxMode: e.target.value })
                        }
                      >
                        {!form.salesTaxMode ? (
                          <option value="">待核</option>
                        ) : null}
                        <option value="tax_included">含税销售</option>
                        <option value="tax_excluded">不含税销售</option>
                      </select>
                      <span className="__sv2_tax_rate"
                        aria-label="销售税率"
                        title="后端现行固定13%">税率 <b>13%</b></span>
                    </div>
                  </div>
                  {isNew && form.source === "company_stock" ? (
                    <div className="__sv2_lotbar">
                      <__sv2_Input
                        label="输入料号或入库单号搜索库存"
                        value={lotSearch}
                        disabled={locked || !form.customerId}
                        onChange={(v: any) => {
                          setLotSearch(v);
                          setLotKeyword(v);
                          setLotPage(1);
                          setPicker("new");
                        }}
                        placeholder="输入料号或入库单号搜索库存"
                      />
                      <__sv2_Button
                        disabled={locked || !form.customerId}
                        onClick={() => {
                          setPicker("new");
                          setLotKeyword(lotSearch);
                          setLotPage(1);
                        }}
                      >
                        ＋ 添加物料
                      </__sv2_Button>
                    </div>
                  ) : null}
                  {picker !== null && !locked ? (
                    <div className="__sv2_picker">
                      <div className="__sv2_heading">
                        <strong>选择公司库存批次</strong>
                        <button
                          type="button"
                          className="__sv2_link"
                          onClick={() => setPicker(null)}
                        >
                          收起
                        </button>
                      </div>
                      {typeof picker === "number" ? (
                        <__sv2_Input
                          label="批次搜索料号"
                          value={lotSearch}
                          onChange={(v: any) => {
                            setLotSearch(v);
                            setLotKeyword(v);
                            setLotPage(1);
                          }}
                          placeholder="入库单号 / 料号 / 品牌"
                        />
                      ) : null}
                      {lots.isError ? (
                        <p role="alert" className="__sv2_red">
                          {__sv2_error(lots.error)}
                        </p>
                      ) : null}
                      {lots.isFetching ? (
                        <p>正在读取可售批次…</p>
                      ) : (
                        (lots.data?.items ?? []).map((l: any) => (
                          <button
                            type="button"
                            key={l.lotId}
                            className="__sv2_lot"
                            onClick={() => addLot(l)}
                          >
                            <strong>{l.partNumber}</strong>
                            {l.inboundSlipNo ? (
                              <span className="__sv2_slip_badge">
                                {l.inboundSlipNo}
                              </span>
                            ) : null}
                            <span>
                              {[l.brand, l.dc ? "DC " + l.dc : ""]
                                .filter(Boolean)
                                .join(" · ") || "—"}
                            </span>
                            <b>可售 {l.availableQty}</b>
                          </button>
                        ))
                      )}
                      <div className="__sv2_heading">
                        <__sv2_Button
                          disabled={lotPage <= 1}
                          onClick={() => setLotPage(lotPage - 1)}
                        >
                          上一页
                        </__sv2_Button>
                        <small>共 {lots.data?.total ?? 0} 个批次</small>
                        <__sv2_Button
                          disabled={lotPage * 20 >= (lots.data?.total ?? 0)}
                          onClick={() => setLotPage(lotPage + 1)}
                        >
                          下一页
                        </__sv2_Button>
                      </div>
                    </div>
                  ) : null}
                  <div className="__sv2_tw">
                    <table className="__sv2_table __sv2_items">
                      <thead>
                        <tr>
                          <th>型号 / 入库单号</th>
                          <th className="__sv2_n">可售（件）</th>
                          {!isNew ? <th className="__sv2_n">已出（件）</th> : null}
                          <th className="__sv2_n">销售数量（件）</th>
                          <th className="__sv2_n">销售单价（元）</th>
                          <th className="__sv2_n">金额（元）</th>
                          <th>操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {form.lines.length ? (
                          form.lines.map((l: any, k: any) => {
                            const cost =
                                l.unitCost ?? l.allocations?.[0]?.unitCost,
                              priceValid = __sv2_PRICE.test(String(l.price)),
                              qtyValid = /^\d+$/.test(String(l.qty));
                            return (
                              <tr key={l.orderItemId ?? k}>
                                <td>
                                  <div className="__sv2_part_head">
                                    <strong>{l.partNumber}</strong>
                                    <small>
                                      {[l.brand, l.pkg, l.dc]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </small>
                                  </div>
                                  {!isNew ? (
                                    !locked ? (
                                      (() => {
                                        const origItem = (
                                          order?.items ?? []
                                        ).find(
                                          (oi: any) => oi.id === l.orderItemId,
                                        );
                                        const origSlip = String(
                                          origItem?.inboundSlipNo ??
                                            (
                                              order?.companyStockAllocations ??
                                              []
                                            ).find(
                                              (x: any) =>
                                                x.orderItemId === l.orderItemId,
                                            )?.inboundSlipNo ??
                                            "",
                                        ).trim();
                                        const curSlip = String(
                                          l.inboundSlipNo ?? "",
                                        ).trim();
                                        const slipSwapped =
                                          curSlip !== origSlip;
                                        return (
                                          <div className="__sv2_slip_trigger_row">
                                            {curSlip ? (
                                              <a
                                                href={__sv2_inboundHref(curSlip)}
                                                className="__sv2_slip_link"
                                                onClick={(e: any) =>
                                                  __sv2_openInboundSlip(
                                                    curSlip,
                                                    e,
                                                  )
                                                }
                                                title={
                                                  "跳转到采购入库查看 " + curSlip
                                                }
                                              >
                                                {curSlip}
                                              </a>
                                            ) : (
                                              <span className="__sv2_slip_unlinked">
                                                未关联
                                              </span>
                                            )}
                                            <button
                                              type="button"
                                              className="__sv2_slip_trigger_btn"
                                              onClick={() => {
                                                setSlipPickerIdx(k);
                                                setSlipQuery("");
                                                setSlipFilterMode("same_part");
                                                setSlipDraftPick(
                                                  curSlip
                                                    ? {
                                                        inboundOrderId:
                                                          l.inboundOrderId ??
                                                          null,
                                                        slipNo: curSlip,
                                                      }
                                                    : null,
                                                );
                                              }}
                                            >
                                              {curSlip ? "更换" : "选择"}
                                            </button>
                                            {slipSwapped ? (
                                              <span className="__sv2_tag_swap">
                                                待回补/重扣
                                              </span>
                                            ) : null}
                                          </div>
                                        );
                                      })()
                                    ) : (
                                      <div className="__sv2_slip_inline">
                                        {l.inboundSlipNo ? (
                                          readOnlyView ? (
                                            onInspectInbound && l.inboundOrderId ? (
                                              <button
                                                type="button"
                                                className="__sv2_slip_link"
                                                onClick={() =>
                                                  onInspectInbound(
                                                    l.inboundOrderId,
                                                    l.inboundSlipNo,
                                                  )
                                                }
                                                title={
                                                  "查看入库单 " + l.inboundSlipNo
                                                }
                                              >
                                                {l.inboundSlipNo}
                                              </button>
                                            ) : (
                                              <span className="__sv2_slip_link">
                                                {l.inboundSlipNo}
                                              </span>
                                            )
                                          ) : (
                                            <a
                                              href={__sv2_inboundHref(
                                                l.inboundSlipNo,
                                              )}
                                              className="__sv2_slip_link"
                                              onClick={(e: any) =>
                                                __sv2_openInboundSlip(
                                                  l.inboundSlipNo,
                                                  e,
                                                )
                                              }
                                              title={
                                                "查看入库单 " + l.inboundSlipNo
                                              }
                                            >
                                              {l.inboundSlipNo}
                                            </a>
                                          )
                                        ) : (
                                          <span className="__sv2_slip_unlinked">
                                            未关联
                                          </span>
                                        )}
                                      </div>
                                    )
                                  ) : null}
                                  {(l.allocations ?? []).map(
                                    (x: any, j: any) => (
                                      <div
                                        className="__sv2_allocation"
                                        key={x.lotId}
                                      >
                                        {isNew ? (
                                          <>
                                            {x.inboundSlipNo ? (
                                              <span className="__sv2_slip_badge">
                                                {x.inboundSlipNo}
                                              </span>
                                            ) : null}
                                            <small>余 {x.availableQty}</small>
                                            {(l.allocations?.length ?? 0) > 1 ? (
                                              <>
                                                <__sv2_Input
                                                  label={
                                                    "第" +
                                                    (k + 1) +
                                                    "行批次" +
                                                    (j + 1) +
                                                    "分配数量"
                                                  }
                                                  inputMode="numeric"
                                                  value={x.qty}
                                                  disabled={locked}
                                                  onChange={(v: any) => {
                                                    const nextAllocs =
                                                      l.allocations.map(
                                                        (y: any, n: any) =>
                                                          n === j
                                                            ? { ...y, qty: v }
                                                            : y,
                                                      );
                                                    changeLine(k, {
                                                      allocations: nextAllocs,
                                                      qty: sumAllocQty(
                                                        nextAllocs,
                                                      ),
                                                    });
                                                  }}
                                                />
                                                <button
                                                  type="button"
                                                  className="__sv2_link"
                                                  disabled={locked}
                                                  onClick={() => {
                                                    const nextAllocs =
                                                      l.allocations.filter(
                                                        (_: any, n: any) =>
                                                          n !== j,
                                                      );
                                                    changeLine(k, {
                                                      allocations: nextAllocs,
                                                      qty: sumAllocQty(
                                                        nextAllocs,
                                                      ),
                                                    });
                                                  }}
                                                >
                                                  移除
                                                </button>
                                              </>
                                            ) : null}
                                          </>
                                        ) : null}
                                      </div>
                                    ),
                                  )}
                                  {cost != null ? (
                                    <small className="__sv2_blue">
                                      成本 {__sv2_money(cost, 4)}
                                      {priceValid
                                        ? " · 差价 " +
                                          __sv2_money(
                                            __sv2_micro(l.price) -
                                              __sv2_micro(cost),
                                            4,
                                          )
                                        : ""}
                                    </small>
                                  ) : null}
                                  {isNew && form.source === "company_stock" ? (
                                    <button
                                      type="button"
                                      className="__sv2_link"
                                      disabled={locked}
                                      onClick={() => {
                                        setPicker(k);
                                        setLotSearch(l.partNumber);
                                        setLotKeyword(l.partNumber);
                                        setLotPage(1);
                                      }}
                                    >
                                      ＋ 加批次
                                    </button>
                                  ) : null}
                                </td>
                                <td className="__sv2_n">
                                  {form.source === "company_stock"
                                    ? availableFor(l)
                                    : "—"}
                                </td>
                                {!isNew ? (
                                  <td className="__sv2_n __sv2_shipped">
                                    <span className="__sv2_readonly_number" aria-label={"第" + (k + 1) + "行已出数量"}>
                                      {Number(l.shippedQty ?? 0).toLocaleString("en-US")}
                                    </span>
                                  </td>
                                ) : null}
                                <td className="__sv2_n">
                                  {isNew &&
                                  form.source === "company_stock" &&
                                  (l.allocations?.length ?? 0) > 1 ? (
                                    <span
                                      className="__sv2_readonly_number"
                                      aria-label={"第" + (k + 1) + "行销售数量"}
                                      title="由左侧多批次数量自动合计"
                                    >
                                      {l.qty || "0"}
                                    </span>
                                  ) : (
                                    <__sv2_Input
                                      label={"第" + (k + 1) + "行销售数量"}
                                      inputMode="numeric"
                                      value={l.qty}
                                      disabled={locked}
                                      onChange={(v: any) =>
                                        changeLine(k, {
                                          qty: v,
                                          ...(isNew && l.allocations.length === 1
                                            ? {
                                                allocations: [
                                                  { ...l.allocations[0], qty: v },
                                                ],
                                              }
                                            : {}),
                                        })
                                      }
                                    />
                                  )}
                                </td>
                                <td className="__sv2_n">
                                  <__sv2_Input
                                    label={"第" + (k + 1) + "行销售单价"}
                                    inputMode="decimal"
                                    title="非负金额，最多4位小数"
                                    value={l.price}
                                    disabled={locked}
                                    onChange={(v: any) =>
                                      changeLine(k, { price: v })
                                    }
                                  />
                                </td>
                                <td className="__sv2_n __sv2_line_amount">
                                  {priceValid && qtyValid
                                    ? __sv2_money(
                                        __sv2_micro(l.price) * BigInt(l.qty),
                                      )
                                    : "—"}
                                </td>
                                <td>
                                  {isNew ? (
                                    <button
                                      type="button"
                                      className="__sv2_link"
                                      disabled={locked}
                                      onClick={() =>
                                        change({
                                          lines: form.lines.filter(
                                            (_: any, j: any) => j !== k,
                                          ),
                                        })
                                      }
                                    >
                                      移除
                                    </button>
                                  ) : (
                                    <small title="现有改单接口不支持增删物料">
                                      —
                                    </small>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan={isNew ? 6 : 7} className="__sv2_muted">
                              {form.source === "company_stock"
                                ? "请先选择公司库存批次"
                                : "请选择关联需求"}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                    <div className="__sv2_total">
                      <span>{form.lines.length} 行物料</span>
                      <span>
                        合计 <b>{totals.qty}</b> 件
                      </span>
                      <span>
                        金额 <b>{__sv2_money(totals.sales)}</b>
                      </span>
                    </div>
                  </div>
                </section>
                <__sv2_Expenses
                  rows={form.expenses}
                  total={totals.expense}
                  disabled={locked}
                  onChange={(expenses: any) => change({ expenses })}
                />
                <details
                  className="crm-sales-orders-fold __sv2_note"
                  open={isNew ? true : undefined}
                >
                  <summary>客户确认说明（选填）</summary>
                  <textarea
                    className="crm-input"
                    aria-label="客户确认说明"
                    maxLength={500}
                    value={form.confirmationNote}
                    disabled={locked}
                    onChange={(e: any) =>
                      change({ confirmationNote: e.target.value })
                    }
                    placeholder="如：客户微信确认型号、数量、销售单价及交期"
                  />
                </details>
                {shipOpen &&
                !isNew &&
                !readonly &&
                order &&
                order.sourceType !== "company_stock" &&
                !order.companyStockAllocated ? (
                  <section className="aui-data-panel __sv2_card">
                    <div className="__sv2_heading">
                      <strong>需求采购订单交付</strong>
                      <small>沿用原批次分配 / 预留 / 出货流程</small>
                    </div>
                    <CompanyStockShipmentForm
                      order={order}
                      enabled={enabled && !busy && !diffs.length}
                      onSaved={async () => {
                        await refresh();
                        setShipOpen(false);
                        onChanged("出货已登记");
                      }}
                      onAllocated={async () => {
                        await refresh();
                        onChanged("公司库存已分配");
                      }}
                      onDirtyChange={() => {}}
                      onBusyChange={setBusy}
                      onCancel={() => setShipOpen(false)}
                    />
                  </section>
                ) : null}
              </div>
              <aside className="__sv2_side">
                <__sv2_Finance
                  finance={finance}
                  totals={totals}
                  estimated={estimated}
                />
                <SalesPackageRecovery recovery={order?.profitBreakdown?.packageRecovery} />
                {preview.isError ? (
                  <small className="__sv2_muted">
                    利润以保存后为准
                  </small>
                ) : null}
                {!isNew ? (
                  <>
                <section className="aui-data-panel __sv2_card">
                  <div className="__sv2_heading __sv2_registration_heading">
                    <strong>收款</strong>
                    {order && order.status !== "cancelled" && __sv2_micro(order.totalAmount) > 0n && __sv2_due(order) === 0n ? (
                      <span className="__sv2_complete_label">已收齐</span>
                    ) : null}
                    {!readonly ? (
                      <button
                        type="button"
                        className="__sv2_registration_button"
                        title={isNew || diffs.length > 0 ? "保存订单后打开收款登记" : "登记收款"}
                        disabled={locked}
                        onClick={() => register("payment")}
                      >
                        收款
                      </button>
                    ) : null}
                  </div>
                  <small>
                    {order?.paymentStatus === "monthly"
                      ? "月结登记"
                      : order && __sv2_paid(order) > 0n
                        ? "已收 " + __sv2_money(__sv2_paid(order))
                        : "未收款"}
                  </small>
                  <div className="__sv2_bar">
                    <i
                      style={{
                        width:
                          order && __sv2_micro(order.totalAmount) > 0n
                            ? Number(
                                __sv2_div(
                                  __sv2_paid(order) * 10000n,
                                  __sv2_micro(order.totalAmount),
                                ),
                              ) /
                                100 +
                              "%"
                            : "0%",
                      }}
                    />
                  </div>
                  <div className="__sv2_three">
                    <div>
                      <span>应收</span>
                      <b>{__sv2_money(totals.sales)}</b>
                    </div>
                    <div>
                      <span>已收</span>
                      <b>{__sv2_money(order ? __sv2_paid(order) : 0n)}</b>
                    </div>
                    <div>
                      <span>待收</span>
                      <b className="__sv2_red">
                        {__sv2_money(
                          totals.sales === null
                            ? null
                            : totals.sales! - (order ? __sv2_paid(order) : 0n) >
                                0n
                              ? totals.sales! - (order ? __sv2_paid(order) : 0n)
                              : 0n,
                        )}
                      </b>
                    </div>
                  </div>
                  <div className="__sv2_records">
                    {order?.payments?.map((x: any) => (
                      <p key={x.id}>
                        {x.paymentDate}{" "}
                        {
                          ({ bank: "对公转账", cash: "现金", monthly: "月结" } as Record<string, string>)[
                            x.method
                          ]
                        }{" "}
                        {__sv2_money(x.amount)}
                        {x.note ? " · " + x.note : ""}
                      </p>
                    ))}
                  </div>
                  {payOpen && !readonly && order && !pending ? (
                    <div className="__sv2_inline">
                      <select
                        className="crm-input"
                        aria-label="收款方式"
                        value={pay.method}
                        disabled={busy}
                        onChange={(e: any) =>
                          setPay({ ...pay, method: e.target.value })
                        }
                      >
                        <option value="bank">对公转账</option>
                        <option value="cash">现金</option>
                        <option value="monthly">月结</option>
                      </select>
                      <__sv2_Input
                        label="收款金额"
                        value={pay.amount}
                        disabled={busy}
                        onChange={(v: any) => {
                          payRequest.current = null;
                          setPay({ ...pay, amount: v });
                        }}
                      />
                      <__sv2_Input
                        label="收款日期"
                        type="date"
                        value={pay.date}
                        disabled={busy}
                        onChange={(v: any) => setPay({ ...pay, date: v })}
                      />
                      <__sv2_Input
                        label="收款备注"
                        value={pay.note}
                        disabled={busy}
                        onChange={(v: any) => setPay({ ...pay, note: v })}
                      />
                      <__sv2_Button
                        primary
                        disabled={busy}
                        onClick={() => {
                          if (
                            !__sv2_PRICE.test(pay.amount) ||
                            __sv2_micro(pay.amount) <= 0n
                          ) {
                            setError("请输入有效的正数收款金额，最多4位小数。");
                            return;
                          }
                          payRequest.current ??= {
                            id: order.id,
                            version: order.version,
                            requestId: __sv2_id(),
                            method: pay.method,
                            amount: pay.amount,
                            paymentDate: pay.date,
                            note: pay.note,
                          };
                          action("payment", payRequest.current);
                        }}
                      >
                        确认收款
                      </__sv2_Button>
                    </div>
                  ) : null}
                </section>
                <section className="aui-data-panel __sv2_card">
                  <div className="__sv2_heading __sv2_registration_heading">
                    <strong>出货</strong>
                    {order && order.status !== "cancelled" && order.orderedQty > 0 && order.shippedQty >= order.orderedQty ? (
                      <span className="__sv2_complete_label">已出齐</span>
                    ) : null}
                    {!readonly ? (
                      <button
                        type="button"
                        className="__sv2_registration_button"
                        title={isNew || diffs.length > 0 ? "保存订单后打开出货登记" : "登记出货"}
                        disabled={locked}
                        onClick={() => register("shipment")}
                      >
                        出货
                      </button>
                    ) : null}
                  </div>
                  <small>
                    {order?.shippedQty > 0
                      ? "已出 " + order.shippedQty
                      : "未出货"}{" "}
                    / {totals.qty}
                  </small>
                  <div className="__sv2_bar">
                    <i
                      style={{
                        width: totals.qty
                          ? Math.min(
                              100,
                              ((order?.shippedQty ?? 0) / totals.qty) * 100,
                            ) + "%"
                          : "0%",
                        background: "#059669",
                      }}
                    />
                  </div>
                  <div className="__sv2_three">
                    <div>
                      <span>订购</span>
                      <b>{totals.qty}</b>
                    </div>
                    <div>
                      <span>已出</span>
                      <b>{order?.shippedQty ?? 0}</b>
                    </div>
                    <div>
                      <span>待出</span>
                      <b>
                        {Math.max(0, totals.qty - (order?.shippedQty ?? 0))}
                      </b>
                    </div>
                  </div>
                  <div className="__sv2_records">
                    {order?.shipments?.map((s: any, idx: number) => (
                      <div key={s.id} className="__sv2_ship_row">
                        {!locked ? (
                          <__sv2_Input
                            label={"出货时间" + (idx + 1)}
                            type="date"
                            className="crm-input __sv2_ship_date"
                            value={
                              form.shipmentDates?.[s.id] ??
                              __sv2_date(s.createdAt)
                            }
                            onChange={(v: any) =>
                              change({
                                shipmentDates: {
                                  ...(form.shipmentDates ?? {}),
                                  [s.id]: v,
                                },
                              })
                            }
                          />
                        ) : (
                          <span>{__sv2_date(s.createdAt)}</span>
                        )}
                        <span>
                          {s.deliveryMethod === "pickup"
                            ? "自提"
                            : s.expressCo + " " + s.expressNo}{" "}
                          ·{" "}
                          {s.items
                            .map((x: any) => x.partNumber + "×" + x.qty)
                            .join("，")}
                        </span>
                      </div>
                    ))}
                  </div>
                  {shipOpen && !readonly && order && !pending ? (
                    <div className="__sv2_inline">
                      {order.companyStockAllocated ||
                      order.sourceType === "company_stock" ? (
                        <>
                          <select
                            className="crm-input"
                            aria-label="出货方式"
                            value={ship.method}
                            disabled={busy}
                            onChange={(e: any) =>
                              setShip({ ...ship, method: e.target.value })
                            }
                          >
                            <option value="pickup">自提</option>
                            <option value="express">快递</option>
                          </select>
                          {ship.method === "express" ? (
                            <>
                              <__sv2_Input
                                label="快递公司"
                                value={ship.company}
                                onChange={(v: any) =>
                                  setShip({ ...ship, company: v })
                                }
                              />
                              <__sv2_Input
                                label="快递单号"
                                value={ship.number}
                                onChange={(v: any) =>
                                  setShip({ ...ship, number: v })
                                }
                              />
                            </>
                          ) : null}
                          {order.companyStockAllocations
                            .filter((x: any) => x.reservedQty > 0)
                            .map((x: any) => (
                              <label key={x.id}>
                                {
                                  order.items.find(
                                    (i: any) => i.id === x.orderItemId,
                                  )?.partNumber
                                }{" "}
                                · 批次 #{x.lotId} · 待出 {x.reservedQty}
                                <__sv2_Input
                                  label={"批次" + x.lotId + "出货数量"}
                                  value={ship.qty[x.id] ?? ""}
                                  disabled={busy}
                                  onChange={(v: any) => {
                                    shipRequest.current = null;
                                    setShip({
                                      ...ship,
                                      qty: { ...ship.qty, [x.id]: v },
                                    });
                                  }}
                                />
                              </label>
                            ))}
                          <__sv2_Button
                            primary
                            disabled={busy}
                            onClick={() => {
                              const allocations =
                                order.companyStockAllocations.filter(
                                  (x: any) => Number(ship.qty[x.id]) > 0,
                                );
                              if (
                                !allocations.length ||
                                allocations.some(
                                  (x: any) =>
                                    !/^[1-9]\d*$/.test(ship.qty[x.id]) ||
                                    Number(ship.qty[x.id]) > x.reservedQty,
                                )
                              ) {
                                setError(
                                  "出货数量须为正整数且不超待出量",
                                );
                                return;
                              }
                              if (
                                ship.method === "express" &&
                                (!ship.company.trim() || !ship.number.trim())
                              ) {
                                setError("请填写快递公司和单号");
                                return;
                              }
                              shipRequest.current ??= {
                                id: order.id,
                                version: order.version,
                                requestId: __sv2_id(),
                                deliveryMethod: ship.method,
                                expressCo: ship.company,
                                expressNo: ship.number,
                                note: "",
                                items: allocations.map((x: any) => ({
                                  orderItemId: x.orderItemId,
                                  lotId: x.lotId,
                                  qty: Number(ship.qty[x.id]),
                                })),
                              };
                              action("shipment", shipRequest.current);
                            }}
                          >
                            确认出货
                          </__sv2_Button>
                        </>
                      ) : (
                        <p className="__sv2_muted">
                          需求订单尚未分配公司库存，请沿用原客户需求的采购/交付流程。当前不伪造批次或库存。
                        </p>
                      )}
                    </div>
                  ) : null}
                </section>
                  </>
                ) : null}
              </aside>
            </div>
          )}
        </div>
        <div className="__sv2_footer">
          <div className="__sv2_footnote">
            {error ? (
              <div role="alert" className="__sv2_red">
                {error}
              </div>
            ) : readonly ? (
              readOnlyView
                ? "只读查看"
                : "订单" + __sv2_status(order) + "，仅可查看"
            ) : errors.length ? (
              errors[0]
            ) : diffs.length ? (
              "已修改 " + diffs.length + " 项"
            ) : (
              ""
            )}
          </div>
          {order && !readonly ? (
            <__sv2_Button
              danger
              disabled={locked}
              onClick={() => {
                setError("");
                setCancelOpen(true);
              }}
            >
              取消订单
            </__sv2_Button>
          ) : null}
          <__sv2_Button disabled={busy || !!pending} onClick={close}>
            关闭
          </__sv2_Button>
          {!readonly ? (
            <>
              <__sv2_Button
                primary
                disabled={
                  busy || !enabled || !writeReady || !currentIdentity || read.isError ||
                  (!pending && !isNew && !diffs.length)
                }
                onClick={() => {
                  if (pending) {
                    submit();
                    return;
                  }
                  if (errors.length) {
                    setError(errors.join("；"));
                    return;
                  }
                  if (isNew) submit();
                  else {
                    registrationIntent.current = null;
                    setReason("");
                    setReview(true);
                  }
                }}
              >
                {busy
                  ? "保存中…"
                  : pending
                    ? "重试原请求"
                    : isNew
                      ? "保存订单"
                      : "保存修改"}
              </__sv2_Button>
            </>
          ) : null}
        </div>
        {review ? (
          <Dialog
            open={true}
            onOpenChange={(v: any) => {
              if (!v && !busy) setReview(false);
            }}
          >
            <DialogContent
              className="__sv2_scope __sv2_review"
              aria-describedby="__sv2_review_desc"
            >
              <DialogHeader>
                <DialogTitle>确认修改业务订单</DialogTitle>
              </DialogHeader>
              <p id="__sv2_review_desc" className="__sv2_muted">
                {order.orderNumber} · {order.customerName}
              </p>
              {registrationIntent.current ? <p className="__sv2_muted">
                保存成功后将打开{registrationIntent.current === "payment" ? "收款" : "出货"}登记表单，不会自动登记。
              </p> : null}
              <div className="__sv2_tw">
                <table className="__sv2_table">
                  <thead>
                    <tr>
                      <th>项目</th>
                      <th>原值</th>
                      <th>新值</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diffs.map((d: any, k: any) => (
                      <tr key={k}>
                        <td>{d[0]}</td>
                        <td className="__sv2_old">{d[1]}</td>
                        <td>
                          <b>{d[2]}</b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="__sv2_impact">
                <p>
                  订单金额 {__sv2_money(order.totalAmount)} →{" "}
                  {__sv2_money(totals.sales)}；待收{" "}
                  {__sv2_money(__sv2_due(order))} →{" "}
                  {__sv2_money(totals.sales! - (order ? __sv2_paid(order) : 0n))}
                </p>
                {__sv2_known(order) ? (
                  (() => {
                    const prevProfit = __sv2_orderProfit(order);
                    return (
                      <p>
                        毛利 {__sv2_money(prevProfit?.gross)} →{" "}
                        {finance ? __sv2_money(finance.gross) : "待核算"}；费用后利润{" "}
                        {__sv2_money(prevProfit?.net)} →{" "}
                        {finance ? __sv2_money(finance.net) : "待核算"}
                      </p>
                    );
                  })()
                ) : null}
                {form.lines.map((l: any) => {
                  const delta = Number(l.qty) - l.orderedQty;
                  const origItem = (order.items ?? []).find(
                    (oi: any) => oi.id === l.orderItemId,
                  );
                  const origSlip = String(
                    origItem?.inboundSlipNo ??
                      (order.companyStockAllocations ?? []).find(
                        (x: any) => x.orderItemId === l.orderItemId,
                      )?.inboundSlipNo ??
                      "",
                  ).trim();
                  const nextSlip = String(l.inboundSlipNo ?? "").trim();
                  const slipChanged = origSlip !== nextSlip;
                  if (slipChanged) {
                    return (
                      <p key={l.orderItemId}>
                        {l.partNumber}：入库单{" "}
                        {origSlip || "未关联"} → {nextSlip || "未关联"}
                        {origSlip ? `（回补原单 +${l.orderedQty} 件` : "（"}
                        {origSlip && nextSlip ? "，同时" : ""}
                        {nextSlip ? `扣减新单 -${Number(l.qty)} 件` : ""}）
                      </p>
                    );
                  }
                  return delta && order.companyStockAllocated ? (
                    <p key={l.orderItemId}>
                      {l.partNumber}：{delta > 0 ? "追加" : "释放"}预留{" "}
                      {Math.abs(delta)} 件；已出货不变。
                    </p>
                  ) : null;
                })}
              </div>
              <label>
                修改原因 <span className="__sv2_red">*</span>
                <__sv2_Input
                  label="修改原因"
                  value={reason}
                  maxLength={200}
                  disabled={busy}
                  onChange={setReason}
                  placeholder="如：客户调整数量、单价或费用"
                />
              </label>
              {error ? (
                <p role="alert" className="__sv2_red">
                  {error}
                </p>
              ) : null}
              <div className="__sv2_reviewfoot">
                <__sv2_Button disabled={busy || !!pending} onClick={() => {
                  registrationIntent.current = null;
                  setReview(false);
                }}>
                  返回修改
                </__sv2_Button>
                <__sv2_Button
                  primary
                  disabled={busy || !reason.trim() || errors.length > 0}
                  onClick={() => submit()}
                >
                  {busy ? "保存中…" : pending ? "重试原请求" : "确认保存"}
                </__sv2_Button>
              </div>
            </DialogContent>
          </Dialog>
        ) : null}
        {cancelOpen ? (
          <Dialog open={true} onOpenChange={setCancelOpen}>
            <DialogContent className="__sv2_scope __sv2_review">
              <DialogHeader>
                <DialogTitle>确认取消销售订单？</DialogTitle>
              </DialogHeader>
              <p>取消后订单变为只读，未出货的库存预留将自动释放。</p>
              {Number(order?.shippedQty ?? 0) > 0 ? (
                <p className="__sv2_amber">
                  本订单已出货{" "}
                  {Number(order.shippedQty).toLocaleString("en-US")}{" "}
                  件，确认取消后将自动把已出货数量回补至原入库批次与库存台账，并冲销对应出库单。
                </p>
              ) : null}
              {order && __sv2_paid(order) > 0n ? (
                <p className="__sv2_amber">
                  本订单已登记收款 {__sv2_money(__sv2_paid(order))}
                  ，取消后历史收款记录将保留以便对账，请在线下安排对应退款。
                </p>
              ) : null}
              <__sv2_Input
                label="取消原因"
                value={cancelReason}
                maxLength={500}
                onChange={setCancelReason}
                placeholder="请填写取消原因"
              />
              {error ? <p className="__sv2_red">{error}</p> : null}
              <div className="__sv2_reviewfoot">
                <__sv2_Button
                  disabled={busy}
                  onClick={() => setCancelOpen(false)}
                >
                  返回
                </__sv2_Button>
                <__sv2_Button
                  danger
                  disabled={busy || !cancelReason.trim()}
                  onClick={() =>
                    action("cancel", {
                      id: order.id,
                      version: order.version,
                      reason: cancelReason.trim(),
                    })
                  }
                >
                  确认取消订单
                </__sv2_Button>
              </div>
            </DialogContent>
          </Dialog>
        ) : null}
        {slipPickerIdx !== null && form.lines[slipPickerIdx] ? (
          (() => {
            const targetLine = form.lines[slipPickerIdx];
            const reqQty = /^[1-9]\d*$/.test(String(targetLine.qty))
              ? Number(targetLine.qty)
              : Number(targetLine.orderedQty ?? 0);
            const curSlip = String(targetLine.inboundSlipNo ?? "").trim();
            const curInbId = targetLine.inboundOrderId ?? null;
            const rawList: any[] = lots.data?.inboundMatches ?? [];
            const filteredList = rawList
              .filter((m: any) => {
                const isCur =
                  (curInbId != null && m.inboundOrderId === curInbId) ||
                  (curSlip && m.slipNo === curSlip);
                if (slipFilterMode === "same_part") {
                  const samePart =
                    String(m.partNumber ?? "").toLowerCase() ===
                    String(targetLine.partNumber ?? "").toLowerCase();
                  if (!samePart && !isCur) return false;
                }
                return true;
              })
              .sort((a: any, b: any) => {
                const aCur =
                  (curInbId != null && a.inboundOrderId === curInbId) ||
                  (curSlip && a.slipNo === curSlip)
                    ? 0
                    : 1;
                const bCur =
                  (curInbId != null && b.inboundOrderId === curInbId) ||
                  (curSlip && b.slipNo === curSlip)
                    ? 0
                    : 1;
                if (aCur !== bCur) return aCur - bCur;
                const aOk =
                  a.lotId == null || Number(a.availableQty ?? 0) >= reqQty
                    ? 0
                    : 1;
                const bOk =
                  b.lotId == null || Number(b.availableQty ?? 0) >= reqQty
                    ? 0
                    : 1;
                if (aOk !== bOk) return aOk - bOk;
                return Number(b.availableQty ?? 0) - Number(a.availableQty ?? 0);
              });
            const pickedMatch = slipDraftPick
              ? rawList.find(
                  (m: any) =>
                    (slipDraftPick.inboundOrderId != null &&
                      m.inboundOrderId === slipDraftPick.inboundOrderId) ||
                    m.slipNo === slipDraftPick.slipNo,
                ) ?? slipDraftPick
              : null;
            const pickedIsCurrent =
              pickedMatch &&
              ((curInbId != null &&
                pickedMatch.inboundOrderId === curInbId) ||
                (curSlip && pickedMatch.slipNo === curSlip));
            const pickedChanged = Boolean(pickedMatch && !pickedIsCurrent);
            const pickedEnough =
              !pickedMatch ||
              pickedIsCurrent ||
              pickedMatch.lotId == null ||
              (pickedMatch.verified !== false &&
                Number(pickedMatch.availableQty ?? 0) >= reqQty);
            const costKey =
              form.salesTaxMode === "tax_excluded"
                ? "unitCostTaxExcluded"
                : "unitCostTaxIncluded";
            return (
              <Dialog
                open={true}
                onOpenChange={(v: any) => {
                  if (!v) setSlipPickerIdx(null);
                }}
              >
                <DialogContent
                  className="__sv2_scope __sv2_slip_modal"
                  showCloseButton={false}
                >
                  <div className="__sv2_slip_modal_head">
                    <DialogHeader style={{ gap: 2 }}>
                      <DialogTitle style={{ fontSize: 15, fontWeight: 600 }}>
                        选择入库单号
                      </DialogTitle>
                      <small>
                        当前物料{" "}
                        <b style={{ color: "#0f172a" }}>
                          {targetLine.partNumber}
                        </b>{" "}
                        · 订单数量{" "}
                        <b style={{ color: "#0f172a" }}>
                          {reqQty.toLocaleString("zh-CN")}
                        </b>{" "}
                        件
                        {curSlip ? (
                          <>
                            {" "}
                            · 原关联{" "}
                            <b style={{ color: "#185fa5" }}>{curSlip}</b>
                          </>
                        ) : null}
                      </small>
                    </DialogHeader>
                    <button
                      type="button"
                      aria-label="关闭选择入库单号"
                      className="__sv2_x"
                      onClick={() => setSlipPickerIdx(null)}
                    >
                      ×
                    </button>
                  </div>
                  <div className="__sv2_slip_modal_bar">
                    <input
                      className="crm-input"
                      placeholder="搜索入库单号、料号、品牌"
                      value={slipQuery}
                      onChange={(e: any) => setSlipQuery(e.target.value)}
                    />
                    <div
                      className="__sv2_segment"
                      role="group"
                      aria-label="入库单筛选"
                    >
                      <button
                        type="button"
                        className={slipFilterMode === "same_part" ? "on" : ""}
                        onClick={() => setSlipFilterMode("same_part")}
                      >
                        仅同料号
                      </button>
                      <button
                        type="button"
                        className={slipFilterMode === "all" ? "on" : ""}
                        onClick={() => setSlipFilterMode("all")}
                      >
                        全部入库单
                      </button>
                    </div>
                  </div>
                  <div className="__sv2_slip_modal_body">
                    {lots.isFetching ? (
                      <div
                        className="__sv2_muted"
                        style={{ padding: 28, textAlign: "center" }}
                      >
                        正在查询入库单…
                      </div>
                    ) : (
                      <table className="__sv2_slip_table">
                        <thead>
                          <tr>
                            <th style={{ width: 34 }} />
                            <th>入库单号</th>
                            <th>料号</th>
                            <th>入库日期</th>
                            <th className="__sv2_n">采购单价</th>
                            <th className="__sv2_n">可用库存</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredList.length > 0 ? (
                            filteredList.map((m: any) => {
                              const isCur =
                                (curInbId != null &&
                                  m.inboundOrderId === curInbId) ||
                                (curSlip && m.slipNo === curSlip);
                              const avail = Number(m.availableQty ?? 0);
                              const hasLot = m.lotId != null;
                              const unverified = hasLot && m.verified === false;
                              const enough =
                                isCur ||
                                !hasLot ||
                                (!unverified && avail >= reqQty);
                              const selected =
                                pickedMatch &&
                                ((pickedMatch.inboundOrderId != null &&
                                  pickedMatch.inboundOrderId ===
                                    m.inboundOrderId) ||
                                  pickedMatch.slipNo === m.slipNo);
                              const samePart =
                                String(m.partNumber ?? "").toLowerCase() ===
                                String(targetLine.partNumber ?? "").toLowerCase();
                              const unitCostVal =
                                m[costKey] ??
                                m.unitCostTaxIncluded ??
                                m.unitCostTaxExcluded ??
                                null;
                              return (
                                <tr
                                  key={m.inboundOrderId}
                                  className={
                                    (selected ? "is-selected " : "") +
                                    (!enough ? "is-disabled" : "")
                                  }
                                  onClick={() => {
                                    if (!enough) return;
                                    setSlipDraftPick(m);
                                  }}
                                >
                                  <td>
                                    <input
                                      type="radio"
                                      name="sv2_prod_slip_pick"
                                      checked={Boolean(selected)}
                                      disabled={!enough}
                                      onChange={() => {
                                        if (enough) setSlipDraftPick(m);
                                      }}
                                    />
                                  </td>
                                  <td>
                                    <div className="__sv2_slip_cell_no">
                                      <span className="__sv2_slip_no_text">
                                        {m.slipNo}
                                      </span>
                                      {isCur ? (
                                        <span className="__sv2_tag_current">
                                          当前
                                        </span>
                                      ) : null}
                                    </div>
                                  </td>
                                  <td>
                                    <div className="__sv2_slip_part_text">
                                      {m.partNumber}
                                      {!samePart ? (
                                        <span className="__sv2_tag_warn">
                                          跨料号
                                        </span>
                                      ) : null}
                                    </div>
                                  </td>
                                  <td
                                    className="__sv2_muted"
                                    style={{ whiteSpace: "nowrap" }}
                                  >
                                    {m.inboundDate || "—"}
                                  </td>
                                  <td className="__sv2_n">
                                    {unitCostVal != null
                                      ? __sv2_money(unitCostVal, 4)
                                      : "—"}
                                  </td>
                                  <td className="__sv2_n">
                                    {!hasLot ? (
                                      <span className="__sv2_muted">
                                        未建批次
                                      </span>
                                    ) : unverified ? (
                                      <span className="__sv2_stock_short">
                                        未核对
                                      </span>
                                    ) : enough ? (
                                      <span className="__sv2_stock_ok">
                                        余 {avail.toLocaleString("zh-CN")}
                                      </span>
                                    ) : (
                                      <span className="__sv2_stock_short">
                                        余 {avail.toLocaleString("zh-CN")} · 不足
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          ) : (
                            <tr>
                              <td
                                colSpan={6}
                                className="__sv2_muted"
                                style={{ padding: 28, textAlign: "center" }}
                              >
                                暂无匹配的入库单
                                {slipFilterMode === "same_part"
                                  ? "，可切换「全部入库单」查看"
                                  : ""}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    )}
                  </div>
                  {pickedChanged && pickedMatch ? (
                    <div className="__sv2_swap_preview">
                      <strong>库存变动预览：</strong>
                      {curSlip ? (
                        <>
                          回补原单 <b>{curSlip}</b>（
                          <span className="__sv2_green">
                            +{reqQty.toLocaleString("zh-CN")} 件
                          </span>
                          ），同时扣减新单 <b>{pickedMatch.slipNo}</b>（
                          <span className="__sv2_blue">
                            -{reqQty.toLocaleString("zh-CN")} 件
                          </span>
                          ）
                        </>
                      ) : (
                        <>
                          扣减新单 <b>{pickedMatch.slipNo}</b>（
                          <span className="__sv2_blue">
                            -{reqQty.toLocaleString("zh-CN")} 件
                          </span>
                          ）
                        </>
                      )}
                    </div>
                  ) : null}
                  <div className="__sv2_slip_modal_foot">
                    {curSlip ? (
                      <button
                        type="button"
                        className="__sv2_link"
                        style={{ color: "#dc2626", marginRight: "auto" }}
                        onClick={() => {
                          changeLine(slipPickerIdx, {
                            inboundOrderId: null,
                            inboundSlipNo: "",
                          });
                          setSlipPickerIdx(null);
                        }}
                      >
                        取消关联（回补原单 +{reqQty.toLocaleString("zh-CN")} 件）
                      </button>
                    ) : (
                      <span style={{ marginRight: "auto" }} />
                    )}
                    <button
                      type="button"
                      className="__sv2_btn"
                      onClick={() => setSlipPickerIdx(null)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="__sv2_btn __sv2_primary"
                      disabled={!pickedMatch || !pickedEnough}
                      onClick={() => {
                        if (!pickedMatch || !pickedEnough) return;
                        changeLine(slipPickerIdx, {
                          inboundOrderId: pickedMatch.inboundOrderId ?? null,
                          inboundSlipNo: pickedMatch.slipNo ?? "",
                        });
                        setSlipPickerIdx(null);
                      }}
                    >
                      {pickedChanged ? "确认更换" : "保持当前"}
                    </button>
                  </div>
                </DialogContent>
              </Dialog>
            );
          })()
        ) : null}
        {history ? (
          <div
            className="__sv2_sheet"
            role="dialog"
            aria-label="记录时间线"
          >
            <header>
              <strong>记录 · {order.orderNumber}</strong>
              <button
                type="button"
                aria-label="关闭记录"
                className="__sv2_x"
                onClick={() => setHistory(false)}
              >
                ×
              </button>
            </header>
            <div>
              {(order.audits ?? []).map((x: any) => {
                const parsed = __sv2_parseAuditNote(x.note);
                const structured: any[] = Array.isArray(x.changes)
                  ? x.changes
                  : [];
                return (
                  <article key={x.id}>
                    <small>
                      {String(x.createdAt).replace("T", " ").slice(0, 16)} ·{" "}
                      {x.actorName}
                    </small>
                    <strong>
                      {({
                        created: "创建订单",
                        revised: "修改订单",
                        payment: "登记收款",
                        shipment: "登记出货",
                        cancelled: "取消订单",
                        expenses: "销售费用",
                      } as Record<string, string>)[x.action] ?? x.action}
                    </strong>
                    {structured.length ? (
                      <ul className="__sv2_audit_list">
                        {structured.map((c: any, idx: number) => (
                          <li key={idx}>
                            <span>{c.field}：</span>
                            <s className="__sv2_old">{c.before}</s> →{" "}
                            <b>{c.after}</b>
                          </li>
                        ))}
                      </ul>
                    ) : parsed.items.length ? (
                      <ul className="__sv2_audit_list">
                        {parsed.items.map((item: string, idx: number) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    ) : null}
                    {x.reason || parsed.reason ? (
                      <div className="__sv2_audit_reason">
                        原因：{x.reason || parsed.reason}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </div>
        ) : null}
        {customerCreateOpen ? (
          <Dialog
            open={true}
            onOpenChange={(v: any) => {
              if (!v) setCustomerCreateOpen(false);
            }}
          >
            <DialogContent
              className="__sv2_scope __sv2_customer_create_modal"
              showCloseButton={false}
              onPointerDownOutside={(e: any) => e.preventDefault()}
            >
              <div className="__sv2_dialoghead">
                <DialogHeader>
                  <DialogTitle>录入客户</DialogTitle>
                </DialogHeader>
                <button
                  type="button"
                  aria-label="关闭录入客户弹窗"
                  className="__sv2_x"
                  onClick={() => setCustomerCreateOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="__sv2_customer_create_body">
                <CustomerCreateForm
                  initialName={customerCreateSeed}
                  showSaveAndContinue={false}
                  onCollapse={() => setCustomerCreateOpen(false)}
                  onDiscarded={() => setCustomerCreateOpen(false)}
                  onStateChange={() => {}}
                  onSaved={({ id, name }) => {
                    if (writable()) {
                      change({
                        customerId: id,
                        customerName: name || customerCreateSeed,
                        lines: isNew ? [] : form.lines,
                      });
                      setCustomerCreateOpen(false);
                      setCustomerPicker(false);
                      setCustomerCreateSeed("");
                      void utils.customer?.list?.invalidate?.();
                    }
                  }}
                />
              </div>
            </DialogContent>
          </Dialog>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
