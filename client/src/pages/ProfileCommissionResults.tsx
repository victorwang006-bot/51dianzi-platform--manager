import { useMemo } from "react";
import type {
  PersonalCommissionOrder,
  PersonalCommissionProcurementOrder,
  PersonalCommissionResult,
} from "@shared/personalCommission";
import { BusinessDotStatus, BusinessPagination } from "./ProfileBusinessUi";
import {
  businessDateCompact,
  COLLECTION_LABELS,
  commissionPendingReason,
  commissionRate,
  commissionYuan,
  PROCUREMENT_FULFILLMENT_LABELS,
  procurementPendingReason,
} from "./commissionPresentation";
import type { DetailTypeFilter } from "./ProfilePerformanceResults";

export { businessDate } from "./commissionPresentation";

type CommissionResult = Extract<PersonalCommissionResult, { status: "available" }>;

type UnifiedCommissionRow =
  | { kind: "sales"; sortTime: string; sortId: number; item: PersonalCommissionOrder }
  | { kind: "procurement"; sortTime: string; sortId: number; item: PersonalCommissionProcurementOrder };

export function ProfileCommissionResults({
  result,
  fetching,
  onPage,
  typeFilter = "all",
  onSelectOrder,
}: {
  result: CommissionResult;
  fetching: boolean;
  onPage(page: number): void;
  typeFilter?: DetailTypeFilter;
  onSelectOrder?(target: { kind: "sales"; item: PersonalCommissionOrder } | { kind: "procurement"; item: PersonalCommissionProcurementOrder }, trigger: HTMLButtonElement): void;
}) {
  const procurementItems = result.procurementItems ?? [];

  const rows = useMemo<UnifiedCommissionRow[]>(() => {
    const list: UnifiedCommissionRow[] = [];
    if (typeFilter !== "procurement") {
      for (const item of result.items) {
        list.push({ kind: "sales", sortTime: item.createdAt, sortId: item.id, item });
      }
    }
    if (typeFilter !== "sales") {
      for (const item of procurementItems) {
        list.push({ kind: "procurement", sortTime: item.createdAt, sortId: item.id, item });
      }
    }
    list.sort((a, b) => b.sortTime.localeCompare(a.sortTime) || b.sortId - a.sortId);
    return list;
  }, [result.items, procurementItems, typeFilter]);

  const showSalesPagination = typeFilter !== "procurement" && result.total > result.pageSize;

  return <div className="pc-panel-table-wrap">
    <div className="pc-table-scroll">
      <table className="pc-table pc-v2-table pc-v2-commission-table" aria-label="提成明细">
        <thead>
          <tr>
            <th style={{ width: "17%" }}>订单 / 日期</th>
            <th style={{ width: "21%" }}>关联单据 / 料号</th>
            <th className="pc-numeric" style={{ width: "14%" }}>金额 / 成本</th>
            <th className="pc-numeric" style={{ width: "13%" }}>净利润 / 比例</th>
            <th className="pc-numeric" style={{ width: "13%" }}>已回款 / 待回款</th>
            <th className="pc-numeric" style={{ width: "12%" }}>预计提成</th>
            <th style={{ width: "10%" }}>达标状态</th>
          </tr>
        </thead>
        <tbody>
          {rows.length ? rows.map(entry => {
            if (entry.kind === "sales") {
              const item = entry.item;
              const partLine = item.primaryPartNumber
                ? `${item.primaryPartNumber}${item.primaryBrand ? ` · ${item.primaryBrand}` : ""}`
                : "销售订单";
              const tone = item.collectionStatus === "collected" ? "success" : item.collectionStatus === "partial" ? "warning" : "neutral";
              return <tr key={`cs-${item.id}`}>
                <td>
                  <div className="pc-cell-main">
                    <button type="button" className="pc-business-commission-order"
                      aria-label={`查看销售订单 ${item.orderNumber} 的提成详情`}
                      aria-haspopup="dialog" disabled={fetching}
                      onClick={e => onSelectOrder?.({ kind: "sales", item }, e.currentTarget)}>
                      {item.orderNumber}
                    </button>
                  </div>
                  <div className="pc-cell-sub pc-tabular">
                    {businessDateCompact(item.createdAt)} · <span className="pc-type-inline pc-type-inline--sales">销售</span>
                  </div>
                </td>
                <td>
                  <div className="pc-cell-main pc-ellipsis" title={item.customerName || partLine}>
                    {item.customerName || "已确认销售客户"}
                  </div>
                  <div className="pc-cell-sub pc-ellipsis" title={partLine}>{partLine}</div>
                </td>
                <td className="pc-numeric">
                  <div className="pc-cell-main pc-cell-amount">{commissionYuan(item.totalAmount)}</div>
                  <div className="pc-cell-sub pc-tabular">
                    成本 {commissionYuan(item.costAmount, "待核")}
                  </div>
                </td>
                <td className="pc-numeric">
                  <div className="pc-cell-main pc-tabular">
                    {commissionYuan(item.netProfit, "待核")}
                  </div>
                  <div className="pc-cell-sub pc-tabular">
                    {item.calculationStatus === "ready" ? commissionRate(item.rate) : "待核"}
                  </div>
                </td>
                <td className="pc-numeric">
                  <div className="pc-cell-main pc-tabular">{commissionYuan(item.bankCashPaidAmount)}</div>
                  <div className="pc-cell-sub pc-tabular">待回 {commissionYuan(item.collectionGap)}</div>
                </td>
                <td className="pc-numeric">
                  {item.calculationStatus === "pending" ? (
                    <div className="pc-cell-main pc-business-commission-pending">
                      {commissionPendingReason(item.pendingReason)}
                    </div>
                  ) : (
                    <>
                      <div className="pc-cell-main pc-cell-commission">{commissionYuan(item.estimatedAmount)}</div>
                      <div className={`pc-cell-sub pc-tabular${item.collectionStatus === "collected" ? " pc-earned-sub" : ""}`}>
                        {item.collectionStatus === "collected" ? `达标 ${commissionYuan(item.earnedAmount)}` : "回款后达标"}
                      </div>
                    </>
                  )}
                </td>
                <td>
                  <BusinessDotStatus tone={tone}>{COLLECTION_LABELS[item.collectionStatus]}</BusinessDotStatus>
                </td>
              </tr>;
            }

            const p = entry.item;
            const partLine = `${p.partNumber}${p.brand ? ` · ${p.brand}` : ""}`;
            const linkedSummary = p.linkedSalesCount === 0
              ? "暂未售出"
              : p.linkedSales.length === 1
                ? `关联 ${p.linkedSales[0].orderNumber}`
                : `关联 ${p.linkedSalesCount} 单 (${p.linkedSales[0]?.orderNumber || ""} 等)`;
            const tone = p.fulfillmentStatus === "collected"
              ? "success"
              : p.fulfillmentStatus === "uncollected"
                ? "neutral"
                : "warning";

            return <tr key={`cp-${p.id}`}>
              <td>
                <div className="pc-cell-main">
                  <button type="button" className="pc-business-commission-order"
                    aria-label={`查看采购单 ${p.slipNo} 的提成详情`}
                    aria-haspopup="dialog" disabled={fetching}
                    onClick={e => onSelectOrder?.({ kind: "procurement", item: p }, e.currentTarget)}>
                    {p.slipNo}
                  </button>
                </div>
                <div className="pc-cell-sub pc-tabular">
                  {businessDateCompact(p.createdAt)} · <span className="pc-type-inline pc-type-inline--proc">采购</span>
                </div>
              </td>
              <td>
                <div className="pc-cell-main pc-ellipsis" title={partLine}>{partLine}</div>
                <div className="pc-cell-sub pc-ellipsis" title={linkedSummary}>{linkedSummary}</div>
              </td>
              <td className="pc-numeric">
                <div className="pc-cell-main pc-cell-amount">{commissionYuan(p.costAmount)}</div>
                <div className="pc-cell-sub pc-tabular">
                  {p.linkedSalesCount > 0 ? `关联销 ${commissionYuan(p.linkedSalesAmount)}` : (p.supplierName ? "采购成本" : "未售出")}
                </div>
              </td>
              <td className="pc-numeric">
                <div className="pc-cell-main pc-tabular">
                  {p.linkedNetProfit != null ? commissionYuan(p.linkedNetProfit) : (p.linkedSalesCount === 0 ? "—" : "待核")}
                </div>
                <div className="pc-cell-sub pc-business-commission-pending">
                  {p.rate != null ? commissionRate(p.rate) : procurementPendingReason(p.pendingReason)}
                </div>
              </td>
              <td className="pc-numeric">
                {p.linkedSalesCount > 0 ? (
                  <>
                    <div className="pc-cell-main pc-tabular">{commissionYuan(p.linkedBankCashPaidAmount)}</div>
                    <div className="pc-cell-sub pc-tabular">待回 {commissionYuan(p.linkedCollectionGap)}</div>
                  </>
                ) : (
                  <>
                    <div className="pc-cell-main pc-muted-inline">—</div>
                    <div className="pc-cell-sub">待关联销售</div>
                  </>
                )}
              </td>
              <td className="pc-numeric">
                {p.calculationStatus === "ready" ? (
                  <>
                    <div className="pc-cell-main pc-cell-commission">{commissionYuan(p.estimatedAmount)}</div>
                    <div className={`pc-cell-sub pc-tabular${p.fulfillmentStatus === "collected" ? " pc-earned-sub" : ""}`}>
                      {p.fulfillmentStatus === "collected" ? `达标 ${commissionYuan(p.earnedAmount)}` : "回款后达标"}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="pc-cell-main pc-business-commission-pending">
                      {procurementPendingReason(p.pendingReason)}
                    </div>
                    <div className="pc-cell-sub">点击查关联明细</div>
                  </>
                )}
              </td>
              <td>
                <BusinessDotStatus tone={tone}>{PROCUREMENT_FULFILLMENT_LABELS[p.fulfillmentStatus]}</BusinessDotStatus>
              </td>
            </tr>;
          }) : (
            <tr>
              <td colSpan={7} className="pc-center pc-empty-cell">
                {typeFilter === "sales"
                  ? "该月暂无本人已确认销售订单提成明细。"
                  : typeFilter === "procurement"
                    ? "该月暂无归属本人的采购订单提成明细。"
                    : "该月暂无本人销售或采购提成明细。"}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
    {showSalesPagination && (
      <BusinessPagination label="销售提成" page={result.page} pageSize={result.pageSize} total={result.total} fetching={fetching} onPage={onPage} />
    )}
  </div>;
}
