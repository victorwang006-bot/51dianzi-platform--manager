import { useMemo } from "react";
import type {
  PersonalPerformanceOrder,
  PersonalPerformanceProcurementOrder,
  PersonalPerformanceResult,
} from "@shared/personalPerformance";
import { BusinessDotStatus, BusinessPagination } from "./ProfileBusinessUi";
import {
  businessDateCompact,
  COLLECTION_LABELS,
  commissionYuan,
  formatCount,
  isPositiveDecimal,
  PROCUREMENT_PAYMENT_LABELS,
  PROCUREMENT_STATUS_LABELS,
  procurementTaxLabel,
  salesTaxLabel,
  sumDecimalStrings,
} from "./commissionPresentation";

export type DetailTypeFilter = "all" | "sales" | "procurement";

type AvailablePerformance = Extract<PersonalPerformanceResult, { status: "available" }>;

type UnifiedRow =
  | { kind: "sales"; sortTime: string; sortId: number; order: PersonalPerformanceOrder }
  | { kind: "procurement"; sortTime: string; sortId: number; order: PersonalPerformanceProcurementOrder };

export function ProfilePerformanceResults({
  result,
  fetching,
  onPage,
  typeFilter = "all",
  onTypeFilterChange,
  onInspectOrder,
  embedded = false,
}: {
  result: AvailablePerformance;
  fetching: boolean;
  onPage(page: number): void;
  typeFilter?: DetailTypeFilter;
  onTypeFilterChange?(next: DetailTypeFilter): void;
  onInspectOrder?(
    target:
      | { kind: "sales"; id: number; orderNumber: string }
      | { kind: "procurement"; id: number; slipNo: string },
    trigger: HTMLButtonElement
  ): void;
  embedded?: boolean;
}) {
  const procurementItems = result.procurementItems ?? [];
  const salesCount = result.orderCount;
  const procurementCount = result.procurementOrderCount ?? procurementItems.length;
  const totalCount = salesCount + procurementCount;

  const salesAmount = result.orderAmount;
  const procurementAmount = result.procurementOrderAmount ?? sumDecimalStrings(procurementItems.map(i => i.totalAmount));
  const combinedAmount = sumDecimalStrings([salesAmount, procurementAmount]);

  const rows = useMemo<UnifiedRow[]>(() => {
    const list: UnifiedRow[] = [];
    if (typeFilter !== "procurement") {
      for (const order of result.items) {
        list.push({ kind: "sales", sortTime: order.createdAt, sortId: order.id, order });
      }
    }
    if (typeFilter !== "sales") {
      for (const order of procurementItems) {
        list.push({ kind: "procurement", sortTime: order.createdAt, sortId: order.id, order });
      }
    }
    list.sort((a, b) => b.sortTime.localeCompare(a.sortTime) || b.sortId - a.sortId);
    return list;
  }, [result.items, procurementItems, typeFilter]);

  const summaryLabel = typeFilter === "sales" ? "销售合计" : typeFilter === "procurement" ? "采购合计" : "当前合计";
  const summaryAmount = typeFilter === "sales" ? salesAmount : typeFilter === "procurement" ? procurementAmount : combinedAmount;

  const showSalesPagination = typeFilter !== "procurement" && result.total > result.pageSize;

  return <div className="pc-panel-table-wrap">
    {!embedded && (
      <div className="pc-subtoolbar">
        <div className="pc-subtabs" role="tablist" aria-label="销售/采购明细筛选">
          <button type="button" role="tab" aria-selected={typeFilter === "all"}
            className={`pc-subtab${typeFilter === "all" ? " is-active" : ""}`}
            onClick={() => onTypeFilterChange?.("all")}>
            全部<span className="pc-tab-count">{totalCount}</span>
          </button>
          <button type="button" role="tab" aria-selected={typeFilter === "sales"}
            className={`pc-subtab${typeFilter === "sales" ? " is-active" : ""}`}
            onClick={() => onTypeFilterChange?.("sales")}>
            销售订单<span className="pc-tab-count">{salesCount}</span>
          </button>
          <button type="button" role="tab" aria-selected={typeFilter === "procurement"}
            className={`pc-subtab${typeFilter === "procurement" ? " is-active" : ""}`}
            onClick={() => onTypeFilterChange?.("procurement")}>
            采购订单<span className="pc-tab-count">{procurementCount}</span>
          </button>
        </div>
        <div className="pc-inline-summary">
          <span className="pc-inline-summary-label">{summaryLabel}</span>
          <strong className="pc-inline-summary-value">{commissionYuan(summaryAmount)}</strong>
        </div>
      </div>
    )}

    <div className="pc-table-scroll">
      <table className="pc-table pc-v2-table" aria-label="销售/采购明细">
        <thead>
          <tr>
            <th style={{ width: "19%" }}>单号 / 日期</th>
            <th style={{ width: "10%" }}>业务类型</th>
            <th style={{ width: "28%" }}>客户 / 供应商与料号</th>
            <th className="pc-numeric" style={{ width: "15%" }}>订单金额</th>
            <th className="pc-numeric" style={{ width: "17%" }}>回款 / 履约进度</th>
            <th style={{ width: "11%" }}>状态</th>
          </tr>
        </thead>
        <tbody>
          {rows.length ? rows.map(entry => {
            if (entry.kind === "sales") {
              const o = entry.order;
              const partLine = o.primaryPartNumber
                ? `${o.primaryPartNumber}${o.primaryBrand ? ` · ${o.primaryBrand}` : ""}${o.itemCount && o.itemCount > 1 ? ` 等${o.itemCount}项` : ""}`
                : (o.itemCount ? `共 ${o.itemCount} 项料号` : "销售出货单");
              const paidKnown = o.bankCashPaidAmount != null;
              const collectionText = o.collectionStatus ? COLLECTION_LABELS[o.collectionStatus] : "已确认";
              return <tr key={`s-${o.id}`}>
                <td>
                  <div className="pc-cell-main">
                    {onInspectOrder ? (
                      <button type="button" className="pc-business-commission-order"
                        disabled={fetching}
                        aria-label={`查看销售订单 ${o.orderNumber} 详情`}
                        onClick={e => onInspectOrder({ kind: "sales", id: o.id, orderNumber: o.orderNumber }, e.currentTarget)}>
                        {o.orderNumber}
                      </button>
                    ) : (
                      <span className="pc-order-link-text">{o.orderNumber}</span>
                    )}
                  </div>
                  <div className="pc-cell-sub pc-tabular">{businessDateCompact(o.createdAt)}</div>
                </td>
                <td>
                  <div className="pc-cell-main"><span className="pc-type-tag pc-type-tag--sales">销售</span></div>
                  <div className="pc-cell-sub">{salesTaxLabel(o.salesTaxMode)}</div>
                </td>
                <td>
                  <div className="pc-cell-main pc-ellipsis" title={o.customerName || "已确认销售客户"}>
                    {o.customerName || "已确认销售客户"}
                  </div>
                  <div className="pc-cell-sub pc-ellipsis" title={partLine}>{partLine}</div>
                </td>
                <td className="pc-numeric">
                  <div className="pc-cell-main pc-cell-amount">{commissionYuan(o.totalAmount)}</div>
                  <div className="pc-cell-sub pc-tabular">
                    {o.totalQty ? `${formatCount(o.totalQty)} 件` : "人民币"}
                  </div>
                </td>
                <td className="pc-numeric">
                  <div className="pc-cell-main pc-tabular">
                    {paidKnown ? `已回 ${commissionYuan(o.bankCashPaidAmount)}` : "—"}
                  </div>
                  <div className="pc-cell-sub">{paidKnown ? collectionText : "见提成明细"}</div>
                </td>
                <td>
                  <BusinessDotStatus tone="success">已确认</BusinessDotStatus>
                </td>
              </tr>;
            }

            const p = entry.order;
            const partLine = `${p.partNumber}${p.brand ? ` · ${p.brand}` : ""} · ${formatCount(p.qty)} 件`;
            const soldSub = p.linkedSalesCount > 0
              ? `已售 ${p.linkedSalesCount} 单 (${formatCount(p.soldQty)} 件)`
              : "暂未售出";
            return <tr key={`p-${p.id}`}>
              <td>
                <div className="pc-cell-main">
                  {onInspectOrder ? (
                    <button type="button" className="pc-business-commission-order"
                      disabled={fetching}
                      aria-label={`查看采购入库单 ${p.slipNo} 详情`}
                      onClick={e => onInspectOrder({ kind: "procurement", id: p.id, slipNo: p.slipNo }, e.currentTarget)}>
                      {p.slipNo}
                    </button>
                  ) : (
                    <span className="pc-order-link-text">{p.slipNo}</span>
                  )}
                </div>
                <div className="pc-cell-sub pc-tabular">{businessDateCompact(p.createdAt)}</div>
              </td>
              <td>
                <div className="pc-cell-main"><span className="pc-type-tag pc-type-tag--proc">采购</span></div>
                <div className="pc-cell-sub">{procurementTaxLabel(p.unitCostBasis)}</div>
              </td>
              <td>
                <div className="pc-cell-main pc-ellipsis" title={p.supplierName || "未填供应商"}>
                  {p.supplierName || "未填供应商"}
                </div>
                <div className="pc-cell-sub pc-ellipsis" title={partLine}>{partLine}</div>
              </td>
              <td className="pc-numeric">
                <div className="pc-cell-main pc-cell-amount">{commissionYuan(p.totalAmount)}</div>
                <div className="pc-cell-sub pc-tabular">
                  {isPositiveDecimal(p.extraFeeAmount) ? `含费用 ${commissionYuan(p.extraFeeAmount)}` : `${formatCount(p.qty)} 件`}
                </div>
              </td>
              <td className="pc-numeric">
                <div className="pc-cell-main pc-tabular">
                  {PROCUREMENT_PAYMENT_LABELS[p.paymentStatus]}
                </div>
                <div className="pc-cell-sub">{soldSub}</div>
              </td>
              <td>
                <BusinessDotStatus tone={p.status === "received" ? "success" : "warning"}>
                  {PROCUREMENT_STATUS_LABELS[p.status]}
                </BusinessDotStatus>
              </td>
            </tr>;
          }) : (
            <tr>
              <td colSpan={6} className="pc-center pc-empty-cell">
                {typeFilter === "sales"
                  ? "该月暂无本人已确认销售订单。"
                  : typeFilter === "procurement"
                    ? "该月暂无归属本人的采购入库订单。"
                    : "该月暂无本人销售或采购订单。"}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
    {showSalesPagination && (
      <BusinessPagination label="销售明细" page={result.page} pageSize={result.pageSize} total={result.total} fetching={fetching} onPage={onPage} />
    )}
  </div>;
}
