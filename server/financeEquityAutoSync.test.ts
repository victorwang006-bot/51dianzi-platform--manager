import { describe, expect, it } from "vitest";
import {
  buildFinanceAutoLedger,
  decimalProductToCents,
  decimalToCents,
  mergeFinanceAutoLedger,
} from "./financeEquityAutoSync";
import {
  emptyFinanceYear,
  financeWorkspace,
} from "./financeEquityService";

describe("financeEquityAutoSync", () => {
  it("parses decimal strings and qty * unitCost to exact integer cents without floating-point drift", () => {
    expect(decimalToCents("19.29")).toBe(1929);
    expect(decimalToCents("459637.5000")).toBe(45963750);
    expect(decimalToCents("0.015")).toBe(2);
    expect(decimalToCents(null)).toBe(0);
    expect(decimalProductToCents(18475, "0.380000")).toBe(702050);
    expect(decimalProductToCents(7680, "21.000000")).toBe(16128000);
    expect(decimalProductToCents(13500, "7.000000")).toBe(9450000);
  });

  it("aggregates business orders, mall orders, and procurement inbound while automatically excluding cancelled/refunded orders", () => {
    const ledger = buildFinanceAutoLedger({
      year: 2026,
      syncedAt: "2026-12-11T13:00:00.000Z",
      businessOrders: [
        // Cancelled order must be excluded (auto-reversed)
        {
          id: 2,
          orderNumber: "XS20260926-2",
          customerName: "已取消客户",
          status: "cancelled",
          totalAmount: "70000.0000",
          period: "2026-09",
        },
        {
          id: 4,
          orderNumber: "XS20261118-4",
          customerName: "客户甲",
          status: "confirmed",
          totalAmount: "70700.0000",
          period: "2026-11",
        },
        {
          id: 6,
          orderNumber: "XS20261208-6",
          customerName: "客户乙",
          status: "confirmed",
          totalAmount: "9237.5000",
          period: "2026-12",
        },
      ],
      businessPayments: [
        // Payment on cancelled order must be excluded
        {
          orderId: 2,
          amount: "70000.0000",
          paidDate: "2026-10-10",
          paidPeriod: "2026-10",
          orderStatus: "cancelled",
        },
        {
          orderId: 4,
          amount: "66600.0000",
          paidDate: "2026-11-18",
          paidPeriod: "2026-11",
          orderStatus: "confirmed",
        },
        {
          orderId: 6,
          amount: "9237.5000",
          paidDate: "2026-12-10",
          paidPeriod: "2026-12",
          orderStatus: "confirmed",
        },
      ],
      mallOrders: [
        // Paid order with partial succeeded refund -> net amount only
        {
          id: 90037,
          orderNo: "DZ20260824-72337",
          sellerName: "平台自营",
          receiver: "商城客户A",
          status: "shipped",
          totalAmount: "6450.00",
          refundedAmount: "450.00",
          period: "2026-08",
          paidDate: "2026-08-24",
          paidPeriod: "2026-08",
        },
        // Refunded/cancelled orders must be excluded
        {
          id: 90097,
          orderNo: "DZ20260827-99999",
          sellerName: "平台自营",
          receiver: "商城客户B",
          status: "refunded",
          totalAmount: "600.00",
          refundedAmount: "600.00",
          period: "2026-08",
          paidDate: "2026-08-27",
          paidPeriod: "2026-08",
        },
      ],
      inboundOrders: [
        // Cancelled inbound order must be excluded
        {
          id: 90001,
          slipNo: "RK202609220001",
          status: "cancelled",
          partNumber: "CANCEL-PART",
          supplierName: "供应商0",
          qty: 100000,
          actualQty: 100000,
          unitCost: "1.250000",
          unitCostTaxIncluded: "1.250000",
          costTotal: null,
          supplierFeeTotal: "0.00",
          extraCost: "0.00",
          packagePoolId: null,
          poolCode: null,
          packageTotalTaxIncluded: null,
          primaryInboundOrderId: null,
          poolSupplierName: null,
          period: "2026-06",
        },
        // Standalone with explicit costTotal (includes 5000 extraCost -> never double count)
        {
          id: 90050,
          slipNo: "RK202611190001",
          status: "received",
          partNumber: "MCU-01",
          supplierName: "供应商A",
          qty: 7680,
          actualQty: 7680,
          unitCost: "21.000000",
          unitCostTaxIncluded: "21.000000",
          costTotal: "166280.00",
          supplierFeeTotal: "0.00",
          extraCost: "5000.00",
          packagePoolId: null,
          poolCode: null,
          packageTotalTaxIncluded: null,
          primaryInboundOrderId: null,
          poolSupplierName: null,
          period: "2026-11",
        },
        // In-transit order must be included
        {
          id: 90055,
          slipNo: "RK202612030001",
          status: "in_transit",
          partNumber: "CAP-02",
          supplierName: "供应商B",
          qty: 18000,
          actualQty: null,
          unitCost: "0.700000",
          unitCostTaxIncluded: "0.700000",
          costTotal: null,
          supplierFeeTotal: "0.00",
          extraCost: "0.00",
          packagePoolId: null,
          poolCode: null,
          packageTotalTaxIncluded: null,
          primaryInboundOrderId: null,
          poolSupplierName: null,
          period: "2026-12",
        },
        // Package pool with 2 member rows -> must be counted ONCE (4000.00, not 8000.00)
        {
          id: 90057,
          slipNo: "RK202612110001",
          status: "received",
          partNumber: "PKG-A",
          supplierName: "打包供应商",
          qty: 20,
          actualQty: 20,
          unitCost: "0.000000",
          unitCostTaxIncluded: "0.000000",
          costTotal: "4000.00",
          supplierFeeTotal: "0.00",
          extraCost: "0.00",
          packagePoolId: 1,
          poolCode: "PK202612110001",
          packageTotalTaxIncluded: "4000.00",
          primaryInboundOrderId: 90057,
          poolSupplierName: "打包供应商",
          period: "2026-12",
        },
        {
          id: 90058,
          slipNo: "RK202612110002",
          status: "received",
          partNumber: "PKG-B",
          supplierName: "打包供应商",
          qty: 50,
          actualQty: 50,
          unitCost: "0.000000",
          unitCostTaxIncluded: "0.000000",
          costTotal: null,
          supplierFeeTotal: "0.00",
          extraCost: "0.00",
          packagePoolId: 1,
          poolCode: "PK202612110001",
          packageTotalTaxIncluded: "4000.00",
          primaryInboundOrderId: 90057,
          poolSupplierName: "打包供应商",
          period: "2026-12",
        },
      ],
      inboundPayments: [
        {
          inboundOrderId: 90001,
          packagePoolId: null,
          amount: "125000.00",
          paidDate: "2026-09-22",
          paidPeriod: "2026-09",
          orderStatus: "cancelled",
        },
        {
          inboundOrderId: 90050,
          packagePoolId: null,
          amount: "161280.00",
          paidDate: "2026-11-19",
          paidPeriod: "2026-11",
          orderStatus: "received",
        },
        {
          inboundOrderId: 90057,
          packagePoolId: 1,
          amount: "4000.00",
          paidDate: "2026-12-11",
          paidPeriod: "2026-12",
          orderStatus: "received",
        },
      ],
    });

    // Business: 70700 + 9237.50 = 79937.50; Mall net: 6450 - 450 = 6000.00 => Income 85937.50
    expect(ledger.summary.businessOrderCents).toBe(7993750);
    expect(ledger.summary.businessOrderCount).toBe(2);
    expect(ledger.summary.mallOrderCents).toBe(600000);
    expect(ledger.summary.mallOrderCount).toBe(1);
    expect(ledger.totalIncomeCents).toBe(8593750);

    // Procurement: 166280 + 12600 + 4000 = 182880.00 (cancelled 125000 excluded, pool counted once)
    expect(ledger.summary.procurementCents).toBe(18288000);
    expect(ledger.summary.procurementCount).toBe(3);
    expect(ledger.totalProcurementCents).toBe(18288000);

    // Cash In: 66600 + 9237.50 + 6000 = 81837.50; Cash Out: 161280 + 4000 = 165280
    expect(ledger.totalCashInCents).toBe(8183750);
    expect(ledger.totalCashOutCents).toBe(16528000);

    // Merge into empty workspace and verify annual + monthly profit math
    const base = financeWorkspace(emptyFinanceYear(2026), 0);
    const merged = mergeFinanceAutoLedger(base, ledger);
    expect(merged.profit.income).toBe(8593750);
    expect(merged.profit.salesCost).toBe(18288000);
    expect(merged.profit.netProfitCents).toBe(8593750 - 18288000);
    expect(merged.profit.poolCents).toBe(0);
    expect(merged.cashInCents).toBe(8183750);
    expect(merged.cashOutCents).toBe(16528000);
    expect(merged.monthly[7].period).toBe("2026-08");
    expect(merged.monthly[7].profit.income).toBe(600000);
    expect(merged.monthly[10].period).toBe("2026-11");
    expect(merged.monthly[10].profit.income).toBe(7070000);
    expect(merged.monthly[10].profit.salesCost).toBe(16628000);
    expect(merged.monthly[11].period).toBe("2026-12");
    expect(merged.monthly[11].profit.salesCost).toBe(1260000 + 400000);
    expect(merged.autoEntries?.length).toBe(6);
  });
});
