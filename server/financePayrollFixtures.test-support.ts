import { PAYROLL_HISTORICAL_POLICY as policyVersion } from "./financePayrollCalculation";
/** Synthetic evidence only: not a production order, employee, payment or audit. */
export function payrollSalesFixture(id = 11, employeeFrontId = 501, period = "2025-12") {
  const allocations = [{ orderItemId: 21, lotId: 31, qty: 10, consumedQty: 0, releasedQty: 0 }];
  const lotCosts = [{ lotId: 31, unitCostTaxIncluded: "400.000000", unitCostTaxExcluded: "400.000000" }];
  return {
    id, frontUserId: employeeFrontId, enterpriseId: 1, period, sourcePeriod: period, status: "confirmed", currency: "CNY",
    orderNumber: `TEST-SALE-${id}`, customerName: "合成测试客户", totalAmount: "10000.000000",
    salesTaxMode: "tax_excluded" as const, salesExpenses: "100.000000", profitPolicyVersion: policyVersion,
    bankCashPaidAmount: "10000.000000", packageRelated: 0,
    orderItems: [{ id: 21, orderedQty: 10, shippedQty: 10 }],
    currentAllocations: allocations.map(a => ({ ...a, consumedQty: 10 })),
    currentLotCosts: lotCosts.map(l => ({ ...l, verified: 1, reversedAt: null, packagePoolId: null, inboundStatus: "received" })),
    audits: [{ id: 71, action: "created", policyVersion, financialSnapshot: {
      policyVersion,
      costSnapshot: { schemaVersion: 1, salesTaxMode: "tax_excluded", allocationsComplete: true, costsComplete: true,
        allocations, lotCosts, missingLotIds: [], costAmount: "4000.000000" },
      profitBreakdown: { policyVersion, salesTaxMode: "tax_excluded", status: "ready",
        salesAmount: "10000.000000", expenseAmount: "100.000000", costAmount: "4000.000000" },
    } }],
  };
}
export function payrollSourceSnapshot(id = 11, sourcePeriod = "2025-12") {
  return { key: `sales:1:${id}`, kind: "sales" as const, enterpriseId: 1, orderId: id,
    orderNo: `TEST-SALE-${id}`, amountCents: 88500, policyVersion, financialAuditId: 71, sourcePeriod };
}
