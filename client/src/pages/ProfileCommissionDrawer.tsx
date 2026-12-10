import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type {
  PersonalCommissionOrder,
  PersonalCommissionProcurementOrder,
  PersonalCommissionResult,
} from "@shared/personalCommission";
import type { RefObject } from "react";
import { BusinessDotStatus } from "./ProfileBusinessUi";
import {
  businessDateCompact,
  COLLECTION_LABELS,
  commissionFormula,
  commissionPendingReason,
  commissionRate,
  commissionYuan,
  formatCount,
  isPositiveDecimal,
  PROCUREMENT_FULFILLMENT_LABELS,
  PROCUREMENT_STATUS_LABELS,
  procurementPendingReason,
  procurementTaxLabel,
} from "./commissionPresentation";

type CommissionResult = Extract<PersonalCommissionResult, { status: "available" }>;

export function ProfileCommissionDrawer({
  order,
  procurementOrder,
  result,
  onClose,
  returnFocus,
}: {
  order?: PersonalCommissionOrder;
  procurementOrder?: PersonalCommissionProcurementOrder;
  result: CommissionResult;
  onClose(): void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const open = Boolean(order || procurementOrder);
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent className="personal-center pc-business-commission-drawer" showCloseButton={false}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (returnFocus.current?.isConnected) returnFocus.current.focus();
      }}>
      {order && <>
        <DialogHeader className="pc-business-drawer-header">
          <div className="pc-business-drawer-title-row">
            <DialogTitle>销售订单提成详情</DialogTitle>
            <DialogClose asChild><Button type="button" size="sm" variant="outline" aria-label="关闭订单提成详情">关闭</Button></DialogClose>
          </div>
          <DialogDescription>
            {order.orderNumber} · {businessDateCompact(order.createdAt)}
            {order.customerName ? ` · ${order.customerName}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="pc-business-drawer-body">
          {order.calculationStatus === "pending" && (
            <p className="pc-business-drawer-pending" role="status">{commissionPendingReason(order.pendingReason)}</p>
          )}
          <dl className="pc-business-drawer-values">
            {order.primaryPartNumber && (
              <div><dt>主料号</dt><dd>{order.primaryPartNumber}{order.primaryBrand ? ` · ${order.primaryBrand}` : ""}</dd></div>
            )}
            <div><dt>销售额</dt><dd className="pc-drawer-strong">{commissionYuan(order.totalAmount)}</dd></div>
            <div><dt>采购成本</dt><dd>{commissionYuan(order.costAmount, "成本待核")}</dd></div>
            <div><dt>销售费用</dt><dd>{commissionYuan(order.expenseAmount, "费用待核")}</dd></div>
            <div><dt>净利润</dt><dd className="pc-drawer-strong">{commissionYuan(order.netProfit, "净利润待核")}</dd></div>
            <div><dt>提成比例</dt><dd>{commissionRate(order.rate)}</dd></div>
            <div><dt>预计提成</dt><dd className="pc-drawer-accent">{order.calculationStatus === "pending" ? commissionPendingReason(order.pendingReason) : commissionYuan(order.estimatedAmount)}</dd></div>
            <div><dt>累计现金回款</dt><dd>{commissionYuan(order.bankCashPaidAmount)}（{COLLECTION_LABELS[order.collectionStatus]}）</dd></div>
            <div><dt>回款达标提成</dt><dd>{order.calculationStatus === "pending" ? "待核" : commissionYuan(order.earnedAmount)}</dd></div>
          </dl>
          <section className="pc-business-drawer-formula" aria-label="计算公式"><h3>计算公式</h3>
            {commissionFormula(order).map(line => <p key={line}>{line}</p>)}
          </section>
          <details className="pc-business-drawer-audit"><summary>规则与来源详情</summary>
            <dl className="pc-business-drawer-values">
              <div><dt>规则版本</dt><dd>{order.policyVersion || "待确认"}</dd></div>
              <div><dt>财务审计编号</dt><dd>{order.financialAuditId ?? "待核"}</dd></div>
              <div><dt>税务口径</dt><dd>{order.salesTaxMode === "tax_included" ? "含税" : order.salesTaxMode === "tax_excluded" ? "不含税" : "待核"}</dd></div>
            </dl>
            <h4>统计口径</h4><p>{result.basis}</p>
            <h4>发放来源</h4><p>{result.payoutReason}</p>
          </details>
        </div>
      </>}

      {!order && procurementOrder && <>
        <DialogHeader className="pc-business-drawer-header">
          <div className="pc-business-drawer-title-row">
            <DialogTitle>采购订单提成详情</DialogTitle>
            <DialogClose asChild><Button type="button" size="sm" variant="outline" aria-label="关闭采购提成详情">关闭</Button></DialogClose>
          </div>
          <DialogDescription>
            {procurementOrder.slipNo} · {businessDateCompact(procurementOrder.createdAt)} · {PROCUREMENT_STATUS_LABELS[procurementOrder.status]}
          </DialogDescription>
        </DialogHeader>
        <div className="pc-business-drawer-body">
          <p className="pc-business-drawer-pending" role="status">
            {procurementOrder.calculationStatus === "pending"
              ? `${procurementPendingReason(procurementOrder.pendingReason)}：${result.procurementPolicyNote || "采购提成比例规则待配置，当前如实展示采购成本与关联销售回款证据。"}`
              : "已按采购提成规则核算"}
          </p>
          <dl className="pc-business-drawer-values">
            <div><dt>供应商</dt><dd>{procurementOrder.supplierName || "—"}</dd></div>
            <div><dt>采购料号</dt><dd>{procurementOrder.partNumber}{procurementOrder.brand ? ` · ${procurementOrder.brand}` : ""}</dd></div>
            <div><dt>采购数量 / 已售</dt><dd>{formatCount(procurementOrder.qty)} 件 / 已售 {formatCount(procurementOrder.soldQty)} 件</dd></div>
            <div><dt>税务口径</dt><dd>{procurementTaxLabel(procurementOrder.unitCostBasis)}</dd></div>
            <div><dt>采购总成本</dt><dd className="pc-drawer-strong">{commissionYuan(procurementOrder.costAmount)}</dd></div>
            {isPositiveDecimal(procurementOrder.extraFeeAmount) && (
              <div><dt>含附加费用</dt><dd>{commissionYuan(procurementOrder.extraFeeAmount)}</dd></div>
            )}
            <div><dt>已付供应商货款</dt><dd>{commissionYuan(procurementOrder.paidAmount)}</dd></div>
            <div><dt>关联销售额</dt><dd>{procurementOrder.linkedSalesCount > 0 ? commissionYuan(procurementOrder.linkedSalesAmount) : "暂未售出"}</dd></div>
            <div><dt>关联销售回款</dt><dd>{procurementOrder.linkedSalesCount > 0 ? `${commissionYuan(procurementOrder.linkedBankCashPaidAmount)}（待回 ${commissionYuan(procurementOrder.linkedCollectionGap)}）` : "—"}</dd></div>
            <div><dt>关联销售净利润</dt><dd className="pc-drawer-strong">{procurementOrder.linkedNetProfit != null ? commissionYuan(procurementOrder.linkedNetProfit) : (procurementOrder.linkedSalesCount === 0 ? "待售出" : "关联单待核")}</dd></div>
            <div><dt>达标状态</dt><dd>
              <BusinessDotStatus tone={
                procurementOrder.fulfillmentStatus === "collected" ? "success"
                  : procurementOrder.fulfillmentStatus === "uncollected" ? "neutral" : "warning"
              }>{PROCUREMENT_FULFILLMENT_LABELS[procurementOrder.fulfillmentStatus]}</BusinessDotStatus>
            </dd></div>
            <div><dt>采购提成比例 / 预计</dt><dd>{procurementOrder.rate != null ? `${procurementOrder.rate}% · ${commissionYuan(procurementOrder.estimatedAmount)}` : procurementPendingReason(procurementOrder.pendingReason)}</dd></div>
          </dl>

          <section className="pc-business-drawer-formula" aria-label="关联销售订单">
            <h3>关联销售订单（{procurementOrder.linkedSales.length} 单）</h3>
            {procurementOrder.linkedSales.length ? (
              <div className="pc-drawer-linked-list">
                {procurementOrder.linkedSales.map(sale => (
                  <div key={sale.salesOrderId} className="pc-drawer-linked-item">
                    <div className="pc-drawer-linked-top">
                      <span className="pc-order-link-text">{sale.orderNumber}</span>
                      <BusinessDotStatus tone={sale.collectionStatus === "collected" ? "success" : sale.collectionStatus === "partial" ? "warning" : "neutral"}>
                        {COLLECTION_LABELS[sale.collectionStatus]}
                      </BusinessDotStatus>
                    </div>
                    <div className="pc-drawer-linked-meta">
                      <span>{sale.customerName || "未知客户"} · {businessDateCompact(sale.salesCreatedAt)}</span>
                      <span>出货 {formatCount(sale.allocatedQty)} 件</span>
                    </div>
                    <div className="pc-drawer-linked-nums">
                      <span>关联销售 {commissionYuan(sale.salesAmount)}</span>
                      <span>已回款 {commissionYuan(sale.bankCashPaidAmount)}</span>
                      <span>净利润 {sale.orderNetProfit != null ? commissionYuan(sale.orderNetProfit) : "待核"}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p>该采购入库批次暂未关联到已确认的销售出货订单。</p>
            )}
          </section>

          <details className="pc-business-drawer-audit"><summary>规则与来源详情</summary>
            <h4>采购提成说明</h4><p>{result.procurementPolicyNote || "采购提成比例规则待配置。"}</p>
            <h4>统计口径</h4><p>{result.basis}</p>
            <h4>发放来源</h4><p>{result.payoutReason}</p>
          </details>
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
