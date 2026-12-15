import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { useQueryClient } from "@tanstack/react-query";
import type {
  PersonalCommissionOrder,
  PersonalCommissionProcurementOrder,
  PersonalReadErrorCategory,
} from "@shared/personalCommission";
import { RefreshCw } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ProfileOrderDetailTarget } from "@/business/BusinessWorkbenchPage";
import { currentShanghaiMonth, validMonth } from "./profileModel";
import { useProfileBusinessQuery } from "./profileBusinessQuery";
import { ProfileCommissionDrawer } from "./ProfileCommissionDrawer";
import { ProfileCommissionResults } from "./ProfileCommissionResults";
import { ProfilePerformanceResults, type DetailTypeFilter } from "./ProfilePerformanceResults";
import { ProfilePayrollStrip } from "./ProfilePayrollStrip";
import { commissionYuan, isPositiveDecimal, sumDecimalStrings } from "./commissionPresentation";
import "./ProfileBusiness.css";

type Selection = {
  month: string; merchantId: number | null;
  performancePage: number; commissionPage: number;
  groupRevision: number; performanceRevision: number; commissionRevision: number;
};

type ActiveView = "orders" | "commission";

type DrawerSelection =
  | { kind: "sales"; id: number; token: string }
  | { kind: "procurement"; id: number; token: string };

type OrderDetailSelection = {
  merchantId: number;
  target: ProfileOrderDetailTarget;
};

const LazyBusinessProfileOrderDetailModal = lazy(() =>
  import("@/business/BusinessWorkbenchPage").then(mod => ({
    default: mod.BusinessProfileOrderDetailModal,
  }))
);

function requestToken(value: Selection, kind: "performance" | "commission") {
  return `${value.groupRevision}:${value.month}:${value.merchantId}:${kind === "performance" ? value.performancePage : value.commissionPage}:${kind === "performance" ? value.performanceRevision : value.commissionRevision}`;
}

function BusinessLoading({ label }: { label: string }) {
  return <div className="pc-loading pc-loading--compact" role="status" aria-label={`正在加载${label}`}>
    <Skeleton className="h-14 w-full" />
    <Skeleton className="h-28 w-full" />
  </div>;
}

const ERROR_LABELS: Record<PersonalReadErrorCategory, string> = {
  identity_scope: "当前员工绑定、公司读取范围或登录状态不可用，请核对已有授权。",
  delegation_unavailable: "个人统计读取通道暂不可用，请稍后重试。",
  source_invalid: "个人统计来源或分页口径无法核实，暂不可用。",
  query_failed: "个人统计查询暂不可用，请稍后重试。",
};

function BusinessFailure({ label, retry, fetching, unavailable }: {
  label: string; retry(): void; fetching: boolean;
  unavailable?: { reason: string; errorCategory?: PersonalReadErrorCategory; correlationId?: string };
}) {
  // Do not expose arbitrary transport errors (SQL, stack traces or secrets).
  return <div className="pc-state pc-state--error" role="alert"><div>
    <span>{unavailable?.errorCategory ? ERROR_LABELS[unavailable.errorCategory] : unavailable?.reason || `${label}查询失败，请稍后重试。`}</span>
    {unavailable?.correlationId && <p className="pc-muted">查询编号：{unavailable.correlationId}</p>}
  </div><Button size="sm" variant="outline" disabled={fetching} onClick={retry}>
    <RefreshCw className={fetching ? "animate-spin" : undefined} />重试
  </Button></div>;
}

export default function ProfileBusinessPanel({
  prefix,
  isCurrent,
  nativeAccount,
  actorId,
}: {
  prefix: readonly unknown[];
  isCurrent(): boolean;
  nativeAccount?: boolean;
  actorId?: number;
}) {
  // Use the same bound client as the profile/security operations, not a new RPC client.
  const rpc = trpc.useUtils().client.personalCenter;
  const queryClient = useQueryClient();
  const businessPrefix = useMemo(() => [...prefix, "business"], [prefix]);
  const live = useRef(true);
  const [selection, setSelection] = useState<Selection>(() => ({
    month: currentShanghaiMonth(), merchantId: null,
    performancePage: 1, commissionPage: 1, groupRevision: 0, performanceRevision: 0, commissionRevision: 0,
  }));
  const [activeView, setActiveView] = useState<ActiveView>("orders");
  const [orderTypeFilter, setOrderTypeFilter] = useState<DetailTypeFilter>("all");
  const [commissionTypeFilter, setCommissionTypeFilter] = useState<DetailTypeFilter>("all");
  const [helpOpen, setHelpOpen] = useState(false);
  const helpId = useId();
  const [drawerSel, setDrawerSel] = useState<DrawerSelection | null>(null);
  const [orderDetailSel, setOrderDetailSel] = useState<OrderDetailSelection | null>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const detailReturnFocus = useRef<HTMLButtonElement | null>(null);

  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const selectedCompanyRef = useRef<number | null>(null);
  function current() { return live.current && isCurrent(); }

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      void queryClient.cancelQueries({ queryKey: businessPrefix });
      queryClient.removeQueries({ queryKey: businessPrefix });
    };
  }, [businessPrefix, queryClient]);

  const companiesQuery = useProfileBusinessQuery({
    queryKey: [...businessPrefix, "companies"],
    enabled: true,
    isCurrent: current,
    read: signal => rpc.businessCompanies.query(undefined, { signal }),
  });
  const companies = companiesQuery.data ?? [];
  const merchantId = companies.some(company => company.merchantId === selection.merchantId)
    ? selection.merchantId
    : companies.length === 1 && selection.merchantId === null ? companies[0].merchantId : null;
  selectedCompanyRef.current = companiesQuery.isFetching || companiesQuery.isError ? null : merchantId;
  const enabled = !companiesQuery.isFetching && !companiesQuery.isError && merchantId !== null && validMonth(selection.month);
  const performanceToken = requestToken(selection, "performance");
  const commissionToken = requestToken(selection, "commission");

  const performanceQuery = useProfileBusinessQuery({
    queryKey: [...businessPrefix, "performance", selection.month, merchantId, selection.performancePage, selection.groupRevision, selection.performanceRevision],
    enabled,
    isCurrent: () => current() && selectedCompanyRef.current === merchantId && requestToken(selectionRef.current, "performance") === performanceToken,
    read: async signal => {
      const result = await rpc.performance.query({ month: selection.month, merchantId: merchantId!, page: selection.performancePage, pageSize: 10 }, { signal });
      if (result.month !== selection.month || (result.status === "available" && (result.page !== selection.performancePage || result.pageSize !== 10))) throw new Error("SOURCE_SCOPE_MISMATCH");
      return result;
    },
  });

  const commissionQuery = useProfileBusinessQuery({
    queryKey: [...businessPrefix, "commission", selection.month, merchantId, selection.commissionPage, selection.groupRevision, selection.commissionRevision],
    enabled,
    isCurrent: () => current() && selectedCompanyRef.current === merchantId && requestToken(selectionRef.current, "commission") === commissionToken,
    read: async signal => {
      const result = await rpc.commission.query({ month: selection.month, merchantId: merchantId!, page: selection.commissionPage, pageSize: 10 }, { signal });
      if (result.month !== selection.month || (result.status === "available" && (result.page !== selection.commissionPage || result.pageSize !== 10))) throw new Error("SOURCE_SCOPE_MISMATCH");
      return result;
    },
  });

  function select(next: Selection) {
    // Fence synchronously, even if an old promise completes before React commits.
    selectionRef.current = next;
    setSelection(next);
  }
  function changeMonth(month: string) {
    if (!validMonth(month) || month === selectionRef.current.month) return;
    const previous = selectionRef.current;
    setDrawerSel(null);
    setOrderDetailSel(null);
    setHelpOpen(false);
    select({ ...previous, month, performancePage: 1, commissionPage: 1, groupRevision: previous.groupRevision + 1 });
  }
  function changeCompany(value: string) {
    const company = companies.find(item => String(item.merchantId) === value);
    if (!company || company.merchantId === selectedCompanyRef.current) return;
    selectedCompanyRef.current = company.merchantId;
    const previous = selectionRef.current;
    setDrawerSel(null);
    setOrderDetailSel(null);
    setHelpOpen(false);
    select({ ...previous, merchantId: company.merchantId, performancePage: 1, commissionPage: 1, groupRevision: previous.groupRevision + 1 });
  }
  function changePage(kind: "performance" | "commission", page: number) {
    const previous = selectionRef.current;
    setDrawerSel(null);
    setOrderDetailSel(null);
    select(kind === "performance"
      ? { ...previous, performancePage: page, performanceRevision: previous.performanceRevision + 1 }
      : { ...previous, commissionPage: page, commissionRevision: previous.commissionRevision + 1 });
  }
  function refreshAll() {
    const previous = selectionRef.current;
    setDrawerSel(null);
    setOrderDetailSel(null);
    select({
      ...previous,
      groupRevision: previous.groupRevision + 1,
      performanceRevision: previous.performanceRevision + 1,
      commissionRevision: previous.commissionRevision + 1,
    });
  }

  const performance = performanceQuery.data;
  const commission = commissionQuery.data;
  const perfAvail = !performanceQuery.isFetching && !performanceQuery.isPending && !performanceQuery.isError && performance?.status === "available" ? performance : null;
  const commAvail = !commissionQuery.isFetching && !commissionQuery.isPending && !commissionQuery.isError && commission?.status === "available" ? commission : null;

  useEffect(() => {
    setDrawerSel(null);
    setHelpOpen(false);
  }, [commissionToken]);

  useEffect(() => {
    setOrderDetailSel(null);
  }, [performanceToken]);

  const selectedSalesOrder: PersonalCommissionOrder | undefined = useMemo(() => {
    if (!commAvail || !drawerSel || drawerSel.kind !== "sales" || drawerSel.token !== commissionToken) return undefined;
    return commAvail.items.find(item => item.id === drawerSel.id);
  }, [commAvail, drawerSel, commissionToken]);

  const selectedProcOrder: PersonalCommissionProcurementOrder | undefined = useMemo(() => {
    if (!commAvail || !drawerSel || drawerSel.kind !== "procurement" || drawerSel.token !== commissionToken) return undefined;
    return (commAvail.procurementItems ?? []).find(item => item.id === drawerSel.id);
  }, [commAvail, drawerSel, commissionToken]);

  function openOrderDetailTarget(target: ProfileOrderDetailTarget, trigger: HTMLButtonElement) {
    if (merchantId === null) return;
    detailReturnFocus.current = trigger;
    setOrderDetailSel({ merchantId, target });
  }

  const closeOrderDetailModal = useCallback(() => {
    setOrderDetailSel(null);
    const trigger = detailReturnFocus.current;
    detailReturnFocus.current = null;
    if (trigger && trigger.isConnected) {
      queueMicrotask(() => trigger.focus());
    }
  }, []);

  const perfSalesCount = perfAvail?.orderCount ?? 0;
  const perfProcCount = perfAvail?.procurementOrderCount ?? perfAvail?.procurementItems?.length ?? 0;
  const perfTotalCount = perfSalesCount + perfProcCount;
  const perfSalesAmount = perfAvail?.orderAmount ?? "0.0000";
  const perfProcAmount = perfAvail?.procurementOrderAmount ?? sumDecimalStrings((perfAvail?.procurementItems ?? []).map(i => i.totalAmount));
  const perfCombinedAmount = sumDecimalStrings([perfSalesAmount, perfProcAmount]);
  const perfProcInTransit = (perfAvail?.procurementItems ?? []).filter(i => i.status === "in_transit").length;

  const commSalesCount = commAvail?.orderCount ?? 0;
  const commProcCount = commAvail?.procurementOrderCount ?? commAvail?.procurementItems?.length ?? 0;
  const commTotalCount = commSalesCount + commProcCount;
  const totalPendingCount = (commAvail?.pendingCount ?? 0) + (commAvail?.procurementPendingCount ?? 0);

  const anyFetching = performanceQuery.isFetching || commissionQuery.isFetching;

  const orderFilterSummaryAmount = orderTypeFilter === "sales"
    ? perfSalesAmount
    : orderTypeFilter === "procurement"
      ? perfProcAmount
      : perfCombinedAmount;
  const orderFilterSummaryLabel = orderTypeFilter === "sales"
    ? "销售合计"
    : orderTypeFilter === "procurement"
      ? "采购合计"
      : "当前筛选合计";

  return <div className="pc-v2-panel">
    <div className="pc-v2-filterbar">
      <div className="pc-v2-filter-controls">
        <div className="pc-v2-field">
          <Label htmlFor="pc-month">月份</Label>
          <Input id="pc-month" type="month" min="2000-01" max="9998-12"
            value={selection.month} onChange={event => changeMonth(event.target.value)}
            title="按北京时间自然月统计" />
        </div>
        <div className="pc-v2-field pc-v2-field--company">
          <Label htmlFor="pc-company">业务公司</Label>
          <select id="pc-company" className="pc-company-select" value={merchantId === null ? "" : String(merchantId)}
            disabled={companiesQuery.isFetching || companiesQuery.isError || !companies.length}
            onChange={event => changeCompany(event.target.value)}>
            {merchantId === null && <option value="" disabled>{companies.length ? "请选择已有授权公司" : "暂无可用授权公司"}</option>}
            {companies.map(company => <option key={company.merchantId} value={String(company.merchantId)}>{company.label}</option>)}
          </select>
        </div>
        {enabled && (
          <Button type="button" size="sm" variant="outline" className="pc-v2-refresh-btn"
            disabled={anyFetching} onClick={refreshAll} title="刷新当月业绩与提成数据">
            <RefreshCw className={anyFetching ? "animate-spin" : undefined} />刷新
          </Button>
        )}
      </div>
      <div className="pc-v2-filter-meta">
        {commAvail && totalPendingCount > 0 && (
          <span className="pc-v2-pending-chip" title="包含财务证据待核订单或采购提成规则待配置订单">
            待核 {totalPendingCount} 笔
          </span>
        )}
        <span className="pc-v2-tz-hint">北京时间 · 人民币原口径</span>
      </div>
    </div>

    <ProfilePayrollStrip
      month={selection.month}
      refreshRevision={selection.groupRevision}
      prefix={businessPrefix}
      isCurrent={current}
      nativeAccount={nativeAccount}
      actorId={actorId}
    />

    {companiesQuery.isFetching ? <BusinessLoading label="授权公司" /> : companiesQuery.isError ? (
      <BusinessFailure label="授权公司" retry={() => { void companiesQuery.refetch(); }} fetching={companiesQuery.isFetching} />
    ) : !companies.length ? (
      <div className="pc-state">暂无可用的授权业务公司，业绩与提成不可用。请核对已有员工绑定和读取权限。</div>
    ) : merchantId === null ? (
      <div className="pc-state">请选择已有授权业务公司后查看本人业绩与提成。</div>
    ) : <>
      {/* Single-row 5-slot compact KPI strip */}
      <div className="pc-kpi-strip" role="region" aria-label="当月核心业绩与提成指标">
        <div className="pc-kpi-cell">
          <span className="pc-kpi-label">销售业绩</span>
          <strong className="pc-kpi-value pc-kpi-value--primary">
            {perfAvail ? commissionYuan(perfSalesAmount) : (performanceQuery.isFetching || performanceQuery.isPending ? "…" : "—")}
          </strong>
          <small className="pc-kpi-sub">
            {perfAvail ? `${perfSalesCount} 笔 · 已确认` : "读取中"}
          </small>
        </div>

        <div className="pc-kpi-cell">
          <span className="pc-kpi-label">采购业绩</span>
          <strong className="pc-kpi-value">
            {perfAvail ? commissionYuan(perfProcAmount) : (performanceQuery.isFetching || performanceQuery.isPending ? "…" : "—")}
          </strong>
          <small className="pc-kpi-sub">
            {perfAvail
              ? (perfProcCount === 0
                ? "0 笔 · 采购入库"
                : perfProcInTransit > 0
                  ? `${perfProcCount} 笔 · 含在途 ${perfProcInTransit}`
                  : `${perfProcCount} 笔 · 已入库`)
              : "读取中"}
          </small>
        </div>

        <div className="pc-kpi-cell">
          <span className="pc-kpi-label">当月现金回款</span>
          <strong className="pc-kpi-value">
            {perfAvail ? commissionYuan(perfAvail.collectedAmount) : (performanceQuery.isFetching || performanceQuery.isPending ? "…" : "—")}
          </strong>
          <small className="pc-kpi-sub">
            {perfAvail
              ? (isPositiveDecimal(perfAvail.monthlyBookedAmount)
                ? `另含账期 ${commissionYuan(perfAvail.monthlyBookedAmount)}`
                : "银行/现金登记")
              : "读取中"}
          </small>
        </div>

        <div className="pc-kpi-cell">
          <div className="pc-kpi-head">
            <span className="pc-kpi-label">预计提成</span>
            {commAvail && commAvail.pendingCount > 0 && (
              <span className="pc-kpi-badge-pending">销待核 {commAvail.pendingCount}</span>
            )}
          </div>
          <strong className={`pc-kpi-value${commAvail && commAvail.estimatedAmount === null ? " pc-kpi-value--pending" : " pc-kpi-value--primary"}`}>
            {commAvail
              ? (commAvail.estimatedAmount === null ? "待核" : commissionYuan(commAvail.estimatedAmount))
              : (commissionQuery.isFetching || commissionQuery.isPending ? "…" : "—")}
          </strong>
          <small className="pc-kpi-sub">
            {commAvail
              ? (commAvail.estimatedAmount === null
                ? `已核销 ${commissionYuan(commAvail.verifiedEstimatedAmount)}${commProcCount > 0 ? ` · 采 ${commProcCount} 笔待配置` : ""}`
                : (commProcCount > 0
                  ? `销 ${commissionYuan(commAvail.estimatedAmount)} · 采 ${commProcCount} 笔待配置`
                  : `销售 ${commSalesCount} 笔预估`))
              : "读取中"}
          </small>
        </div>

        <div className="pc-kpi-cell pc-kpi-cell--help">
          <div className="pc-kpi-head">
            <span className="pc-kpi-label">回款达标提成</span>
            <button type="button" className="pc-business-commission-help"
              aria-label="回款达标提成说明" aria-expanded={helpOpen} aria-controls={helpId}
              onClick={() => setHelpOpen(open => !open)}>?</button>
          </div>
          <strong className={`pc-kpi-value${commAvail && commAvail.earnedAmount === null ? " pc-kpi-value--pending" : " pc-kpi-value--success"}`}>
            {commAvail
              ? (commAvail.earnedAmount === null ? "待核" : commissionYuan(commAvail.earnedAmount))
              : (commissionQuery.isFetching || commissionQuery.isPending ? "…" : "—")}
          </strong>
          <small className="pc-kpi-sub">
            {commAvail
              ? (commAvail.earnedAmount === null
                ? `已核销 ${commissionYuan(commAvail.verifiedEarnedAmount)}${commProcCount > 0 ? " · 采待配置" : ""}`
                : (commProcCount > 0
                  ? `销 ${commissionYuan(commAvail.earnedAmount)} · 采 ${commProcCount} 笔待配置`
                  : "足额回款预估"))
              : "读取中"}
          </small>
          {helpOpen && (
            <div id={helpId} className="pc-kpi-popover" role="tooltip">
              足额现金回款订单的提成预估，不代表已结算或已发放；采购提成规则待业务配置。
            </div>
          )}
        </div>
      </div>

      {/* Unified Figure 2 High-Density Table Panel */}
      <section className="pc-v2-card" aria-label={activeView === "orders" ? "销售/采购明细" : "提成明细"}>
        <div className="pc-v2-card-bar">
          <div className="pc-v2-bar-left">
            <div className="pc-v2-view-tabs" role="tablist" aria-label="明细视图切换">
              <button type="button" role="tab" aria-selected={activeView === "orders"}
                className={`pc-v2-view-tab${activeView === "orders" ? " is-active" : ""}`}
                onClick={() => setActiveView("orders")}>
                销售/采购明细
                <span className="pc-tab-count">{perfTotalCount}</span>
              </button>
              <button type="button" role="tab" aria-selected={activeView === "commission"}
                className={`pc-v2-view-tab${activeView === "commission" ? " is-active" : ""}`}
                onClick={() => setActiveView("commission")}>
                提成明细
                <span className="pc-tab-count">{commTotalCount}</span>
              </button>
            </div>

            <span className="pc-v2-bar-divider" aria-hidden="true" />

            {activeView === "orders" ? (
              <div className="pc-v2-type-pills" role="group" aria-label="订单类型筛选">
                <button type="button" className={`pc-v2-pill${orderTypeFilter === "all" ? " is-active" : ""}`}
                  onClick={() => setOrderTypeFilter("all")}>全部 {perfTotalCount}</button>
                <button type="button" className={`pc-v2-pill${orderTypeFilter === "sales" ? " is-active" : ""}`}
                  onClick={() => setOrderTypeFilter("sales")}>销售 {perfSalesCount}</button>
                <button type="button" className={`pc-v2-pill${orderTypeFilter === "procurement" ? " is-active" : ""}`}
                  onClick={() => setOrderTypeFilter("procurement")}>采购 {perfProcCount}</button>
              </div>
            ) : (
              <div className="pc-v2-type-pills" role="group" aria-label="提成类型筛选">
                <button type="button" className={`pc-v2-pill${commissionTypeFilter === "all" ? " is-active" : ""}`}
                  onClick={() => setCommissionTypeFilter("all")}>全部 {commTotalCount}</button>
                <button type="button" className={`pc-v2-pill${commissionTypeFilter === "sales" ? " is-active" : ""}`}
                  onClick={() => setCommissionTypeFilter("sales")}>销售提成 {commSalesCount}</button>
                <button type="button" className={`pc-v2-pill${commissionTypeFilter === "procurement" ? " is-active" : ""}`}
                  onClick={() => setCommissionTypeFilter("procurement")}>采购提成 {commProcCount}</button>
              </div>
            )}
          </div>

          <div className="pc-v2-bar-right">
            {activeView === "orders" && perfAvail && (
              <div className="pc-inline-summary" title={`销售 ${commissionYuan(perfSalesAmount)} / 采购 ${commissionYuan(perfProcAmount)}`}>
                <span className="pc-inline-summary-label">{orderFilterSummaryLabel}</span>
                <strong className="pc-inline-summary-value">{commissionYuan(orderFilterSummaryAmount)}</strong>
              </div>
            )}
            {activeView === "commission" && commAvail && (
              <div className="pc-inline-summary">
                <span className="pc-inline-summary-label">
                  {commissionTypeFilter === "procurement" ? "采购提成" : "销售预计"}
                </span>
                <strong className="pc-inline-summary-value">
                  {commissionTypeFilter === "procurement"
                    ? (commProcCount > 0 ? "规则待配置" : "¥0.00")
                    : (commAvail.estimatedAmount === null ? `已核 ${commissionYuan(commAvail.verifiedEstimatedAmount)}` : commissionYuan(commAvail.estimatedAmount))}
                </strong>
                {commissionTypeFilter !== "procurement" && (
                  <>
                    <span className="pc-inline-sep">·</span>
                    <span className="pc-inline-summary-label">达标</span>
                    <strong className="pc-inline-summary-value pc-inline-summary-value--success">
                      {commAvail.earnedAmount === null ? `已核 ${commissionYuan(commAvail.verifiedEarnedAmount)}` : commissionYuan(commAvail.earnedAmount)}
                    </strong>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {activeView === "orders" ? (
          performanceQuery.isFetching || performanceQuery.isPending ? (
            <BusinessLoading label="销售/采购明细" />
          ) : performanceQuery.isError ? (
            <BusinessFailure label="销售/采购明细" retry={() => { void performanceQuery.refetch(); }} fetching={performanceQuery.isFetching} />
          ) : performance?.status === "unavailable" ? (
            <BusinessFailure label="销售/采购明细" unavailable={performance} retry={() => { void performanceQuery.refetch(); }} fetching={performanceQuery.isFetching} />
          ) : performance?.status === "available" ? (
            <ProfilePerformanceResults
              result={performance}
              fetching={performanceQuery.isFetching}
              onPage={page => changePage("performance", page)}
              typeFilter={orderTypeFilter}
              onTypeFilterChange={setOrderTypeFilter}
              onInspectOrder={merchantId !== null ? openOrderDetailTarget : undefined}
              embedded
            />
          ) : (
            <div className="pc-state">暂无可核实的销售或采购订单数据。</div>
          )
        ) : (
          commissionQuery.isFetching || commissionQuery.isPending ? (
            <BusinessLoading label="提成明细" />
          ) : commissionQuery.isError ? (
            <BusinessFailure label="提成明细" retry={() => { void commissionQuery.refetch(); }} fetching={commissionQuery.isFetching} />
          ) : commission?.status === "unavailable" ? (
            <BusinessFailure label="提成明细" unavailable={commission} retry={() => { void commissionQuery.refetch(); }} fetching={commissionQuery.isFetching} />
          ) : commission?.status === "available" ? (
            <ProfileCommissionResults
              key={JSON.stringify([businessPrefix, merchantId, commissionToken])}
              result={commission}
              fetching={commissionQuery.isFetching}
              onPage={page => changePage("commission", page)}
              typeFilter={commissionTypeFilter}
              onSelectOrder={(target, trigger) => {
                returnFocus.current = trigger;
                setDrawerSel({ kind: target.kind, id: target.item.id, token: commissionToken });
              }}
            />
          ) : (
            <div className="pc-state">暂无可核实的提成数据。</div>
          )
        )}
      </section>

      {commAvail && (
        <ProfileCommissionDrawer
          order={selectedSalesOrder}
          procurementOrder={selectedProcOrder}
          result={commAvail}
          returnFocus={returnFocus}
          onClose={() => setDrawerSel(null)}
        />
      )}
      {orderDetailSel && (
        <Suspense
          fallback={
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
              role="dialog"
              aria-modal="true"
              aria-label="正在加载单据详情"
            >
              <div className="rounded-lg bg-white px-6 py-4 text-sm text-slate-600 shadow-lg">
                正在加载单据详情…
              </div>
            </div>
          }
        >
          <LazyBusinessProfileOrderDetailModal
            merchantId={orderDetailSel.merchantId}
            target={orderDetailSel.target}
            onClose={closeOrderDetailModal}
          />
        </Suspense>
      )}
    </>}
  </div>;
}
