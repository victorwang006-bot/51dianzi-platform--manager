import { describe, expect, it } from "vitest";
import {
  buildFinanceAutoLedger,
  computeInventoryValuation,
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

  it("calculates regular inventory, in-transit stock, and package pool residual value deducting sales down to zero", () => {
    const baseLots = [
      // Regular lot fully remaining: 13500 * 7.00 = 94,500.00
      {
        id: 2,
        inboundOrderId: 90002,
        receivedQty: 13500,
        remainingQty: 13500,
        unitCostTaxIncluded: "7.000000",
        ioStatus: "received",
        packagePoolId: null,
        costTotal: null,
        unitCostWithFees: null,
        ioUnitCostTaxIncluded: "7.000000",
        ioUnitCost: "7.000000",
      },
      // Regular lot partially remaining: 500 * 21.651042 = 10,825.52
      {
        id: 6,
        inboundOrderId: 90050,
        receivedQty: 7680,
        remainingQty: 500,
        unitCostTaxIncluded: "21.651042",
        ioStatus: "received",
        packagePoolId: null,
        costTotal: "166280.00",
        unitCostWithFees: "21.651042",
        ioUnitCostTaxIncluded: "21.000000",
        ioUnitCost: "21.000000",
      },
      // Regular lot sold out: 0
      {
        id: 4,
        inboundOrderId: 90004,
        receivedQty: 1250,
        remainingQty: 0,
        unitCostTaxIncluded: "41.000000",
        ioStatus: "received",
        packagePoolId: null,
        costTotal: null,
        unitCostWithFees: null,
        ioUnitCostTaxIncluded: "41.000000",
        ioUnitCost: "41.000000",
      },
      // Package pool 1 lots (still has remaining physical stock)
      {
        id: 10,
        inboundOrderId: 90057,
        receivedQty: 20,
        remainingQty: 10,
        unitCostTaxIncluded: "0.000000",
        ioStatus: "received",
        packagePoolId: 1,
        costTotal: "4000.00",
        unitCostWithFees: null,
        ioUnitCostTaxIncluded: "0.000000",
        ioUnitCost: "0.000000",
      },
      // Package pool 2 lots (still has remaining physical stock, over-cost sales -> residual floored at 0)
      {
        id: 20,
        inboundOrderId: 90101,
        receivedQty: 100,
        remainingQty: 40,
        unitCostTaxIncluded: "0.000000",
        ioStatus: "received",
        packagePoolId: 2,
        costTotal: "3000.00",
        unitCostWithFees: null,
        ioUnitCostTaxIncluded: "0.000000",
        ioUnitCost: "0.000000",
      },
      // Package pool 3 lots (physically depleted: remainingQty = 0 even though sales < cost -> residual 0)
      {
        id: 30,
        inboundOrderId: 90201,
        receivedQty: 50,
        remainingQty: 0,
        unitCostTaxIncluded: "0.000000",
        ioStatus: "received",
        packagePoolId: 3,
        costTotal: "2000.00",
        unitCostWithFees: null,
        ioUnitCostTaxIncluded: "0.000000",
        ioUnitCost: "0.000000",
      },
    ];

    const inbounds = [
      // In-transit standalone order: 1000 * 5.00 = 5,000.00
      {
        id: 90300,
        slipNo: "RK202612120001",
        status: "in_transit",
        qty: 1000,
        actualQty: null,
        unitCost: "5.000000",
        unitCostTaxIncluded: "5.000000",
        costTotal: null,
        supplierFeeTotal: "0.00",
        extraCost: "0.00",
        packagePoolId: null,
        poolCode: null,
        packageTotalTaxIncluded: null,
        primaryInboundOrderId: null,
      },
      // Package pool 1: cost 4,000.00
      {
        id: 90057,
        slipNo: "RK202612110001",
        status: "received",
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
      },
      // Package pool 2: cost 3,000.00
      {
        id: 90101,
        slipNo: "RK202612110101",
        status: "received",
        qty: 100,
        actualQty: 100,
        unitCost: "0.000000",
        unitCostTaxIncluded: "0.000000",
        costTotal: "3000.00",
        supplierFeeTotal: "0.00",
        extraCost: "0.00",
        packagePoolId: 2,
        poolCode: "PK202612110002",
        packageTotalTaxIncluded: "3000.00",
        primaryInboundOrderId: 90101,
      },
      // Package pool 3: cost 2,000.00 (all physically sold out)
      {
        id: 90201,
        slipNo: "RK202612110201",
        status: "received",
        qty: 50,
        actualQty: 50,
        unitCost: "0.000000",
        unitCostTaxIncluded: "0.000000",
        costTotal: "2000.00",
        supplierFeeTotal: "0.00",
        extraCost: "0.00",
        packagePoolId: 3,
        poolCode: "PK202612110003",
        packageTotalTaxIncluded: "2000.00",
        primaryInboundOrderId: 90201,
      },
    ];

    const salesItems = [
      // Pool 1 sale A: 1,500.00 with BOTH directPackagePoolId AND reservation + consumption -> deduct ONCE (1,500.00)
      {
        orderItemId: 101,
        orderId: 501,
        orderStatus: "confirmed",
        orderedQty: 10,
        unitPrice: "150.0000",
        lineAmount: "1500.0000",
        inboundOrderId: 90057,
        directPackagePoolId: 1,
      },
      // Pool 1 cancelled order: 2,000.00 -> MUST NOT deduct
      {
        orderItemId: 102,
        orderId: 502,
        orderStatus: "cancelled",
        orderedQty: 5,
        unitPrice: "400.0000",
        lineAmount: "2000.0000",
        inboundOrderId: 90057,
        directPackagePoolId: 1,
      },
      // Pool 1 split-lot sale: 100 pcs for 1,000.00 (60 pcs from pool 1 + 40 pcs from regular lot) -> deduct 600.00
      {
        orderItemId: 103,
        orderId: 503,
        orderStatus: "confirmed",
        orderedQty: 100,
        unitPrice: "10.0000",
        lineAmount: "1000.0000",
        inboundOrderId: null,
        directPackagePoolId: null,
      },
      // Pool 2 sales: 2,500.00 + 1,800.00 = 4,300.00 > 3,000.00 -> residual floors at 0 (never negative)
      {
        orderItemId: 201,
        orderId: 601,
        orderStatus: "confirmed",
        orderedQty: 30,
        unitPrice: "83.3333",
        lineAmount: "2500.0000",
        inboundOrderId: 90101,
        directPackagePoolId: 2,
      },
      {
        orderItemId: 202,
        orderId: 602,
        orderStatus: "confirmed",
        orderedQty: 30,
        unitPrice: "60.0000",
        lineAmount: "1800.0000",
        inboundOrderId: null,
        directPackagePoolId: null,
      },
      // Pool 3 sale: 1,200.00 (< 2,000.00 cost), but pool 3 has remainingQty = 0 -> residual 0
      {
        orderItemId: 301,
        orderId: 701,
        orderStatus: "confirmed",
        orderedQty: 50,
        unitPrice: "24.0000",
        lineAmount: "1200.0000",
        inboundOrderId: 90201,
        directPackagePoolId: 3,
      },
    ];

    const allocations = [
      { allocType: "reservation" as const, orderItemId: 101, qty: 10, consumedQty: 10, releasedQty: 0, packagePoolId: 1 },
      { allocType: "consumption" as const, orderItemId: 101, qty: 10, consumedQty: 10, releasedQty: 0, packagePoolId: 1 },
      { allocType: "reservation" as const, orderItemId: 103, qty: 60, consumedQty: 60, releasedQty: 0, packagePoolId: 1 },
      { allocType: "reservation" as const, orderItemId: 103, qty: 40, consumedQty: 40, releasedQty: 0, packagePoolId: null },
      { allocType: "consumption" as const, orderItemId: 202, qty: 30, consumedQty: 30, releasedQty: 0, packagePoolId: 2 },
    ];

    const val = computeInventoryValuation({
      stockLots: baseLots,
      inventoryInbounds: inbounds,
      packageSalesItems: salesItems,
      packageSalesAllocations: allocations,
    });

    // Regular: 94,500.00 + 10,825.52 = 105,325.52
    expect(val.regularInventoryCents).toBe(9450000 + 1082552);
    // In-transit: 5,000.00
    expect(val.inTransitInventoryCents).toBe(500000);
    // Pool 1: 4,000 - (1,500 + 600) = 1,900.00; Pool 2: max(0, 3,000 - 4,300) = 0; Pool 3: depleted = 0
    expect(val.packagePoolCount).toBe(3);
    expect(val.packagePools).toEqual([
      { poolId: 1, poolCode: "PK202612110001", costCents: 400000, salesCents: 210000, residualCents: 190000 },
      { poolId: 2, poolCode: "PK202612110002", costCents: 300000, salesCents: 430000, residualCents: 0 },
      { poolId: 3, poolCode: "PK202612110003", costCents: 200000, salesCents: 120000, residualCents: 0 },
    ]);
    expect(val.packageResidualCents).toBe(190000);
    // Total inventory: 105,325.52 + 5,000.00 + 1,900.00 = 112,225.52
    expect(val.inventoryValueCents).toBe(9450000 + 1082552 + 500000 + 190000);
  });

  it("applies signed monthly manual adjustments (delta stacking) over live auto-sync totals and preserves new-order accumulation", () => {
    const makeLedger = (extraDecOrderAmount?: string) =>
      buildFinanceAutoLedger({
        year: 2026,
        businessOrders: [
          {
            id: 1,
            orderNumber: "XS20260901-1",
            customerName: "历史月客户",
            status: "confirmed",
            totalAmount: "100000.00",
            period: "2026-09",
          },
          {
            id: 2,
            orderNumber: "XS20261201-1",
            customerName: "当月客户",
            status: "confirmed",
            totalAmount: "50000.00",
            period: "2026-12",
          },
          ...(extraDecOrderAmount
            ? [
                {
                  id: 3,
                  orderNumber: "XS20261212-2",
                  customerName: "当月新增客户",
                  status: "confirmed",
                  totalAmount: extraDecOrderAmount,
                  period: "2026-12",
                },
              ]
            : []),
        ],
        businessPayments: [
          {
            orderId: 1,
            amount: "80000.00",
            paidDate: "2026-09-10",
            paidPeriod: "2026-09",
            orderStatus: "confirmed",
          },
        ],
        mallOrders: [],
        inboundOrders: [
          {
            id: 10,
            slipNo: "RK20260905",
            status: "received",
            partNumber: "IC-1",
            supplierName: "供应商甲",
            qty: 100,
            actualQty: 100,
            unitCost: "600.00",
            unitCostTaxIncluded: "600.00",
            costTotal: "60000.00",
            supplierFeeTotal: "0.00",
            extraCost: "0.00",
            packagePoolId: null,
            poolCode: null,
            packageTotalTaxIncluded: null,
            primaryInboundOrderId: null,
            poolSupplierName: null,
            period: "2026-09",
          },
        ],
        inboundPayments: [],
      });

    const yearState = emptyFinanceYear(2026);
    yearState.monthlyAdjustments = [
      {
        period: "2026-09",
        field: "salesCost",
        deltaCents: -1000000, // -10,000.00 downward adjustment against auto 60,000 -> 50,000
        baseSnapshotCents: 6000000,
        note: "退货冲减采购成本",
        updatedBy: 1,
        updatedAt: "2026-12-11T10:00:00.000Z",
      },
      {
        period: "2026-09",
        field: "payroll",
        deltaCents: 2000000, // +20,000.00
        baseSnapshotCents: 0,
        note: "补录9月工资",
        updatedBy: 1,
        updatedAt: "2026-12-11T10:00:00.000Z",
      },
      {
        period: "2026-09",
        field: "expense",
        deltaCents: 500000, // +5,000.00
        baseSnapshotCents: 0,
        note: "补录9月房租",
        updatedBy: 1,
        updatedAt: "2026-12-11T10:00:00.000Z",
      },
      {
        period: "2026-09",
        field: "cashInCents",
        deltaCents: 500000, // 80,000 + 5,000 = 85,000
        baseSnapshotCents: 8000000,
        note: "线下现金回款",
        updatedBy: 1,
        updatedAt: "2026-12-11T10:00:00.000Z",
      },
      {
        period: "2026-09",
        field: "cashOutCents",
        deltaCents: 2500000, // +25,000
        baseSnapshotCents: 0,
        note: "工资与房租付款",
        updatedBy: 1,
        updatedAt: "2026-12-11T10:00:00.000Z",
      },
      {
        period: "2026-12",
        field: "income",
        deltaCents: 1000000, // +10,000.00 over 50,000 -> 60,000
        baseSnapshotCents: 5000000,
        note: "补录线下零售",
        updatedBy: 1,
        updatedAt: "2026-12-11T10:00:00.000Z",
      },
    ];

    const base = financeWorkspace(yearState, 1);
    const merged1 = mergeFinanceAutoLedger(base, makeLedger());

    // 2026-09: income 100k, salesCost 50k (base 60k), payroll 20k, expense 5k => netProfit +25k
    expect(merged1.monthly[8].profit.income).toBe(10000000);
    expect(merged1.monthly[8].profit.salesCost).toBe(5000000);
    expect(merged1.monthly[8].base?.salesCost).toBe(6000000);
    expect(merged1.monthly[8].profit.payroll).toBe(2000000);
    expect(merged1.monthly[8].profit.expense).toBe(500000);
    expect(merged1.monthly[8].profit.netProfitCents).toBe(2500000);
    expect(merged1.monthly[8].cashInCents).toBe(8500000);
    expect(merged1.monthly[8].cashOutCents).toBe(2500000);

    // 2026-12: income 50k + 10k = 60k
    expect(merged1.monthly[11].profit.income).toBe(6000000);
    expect(merged1.monthly[11].base?.income).toBe(5000000);

    // Annual totals: income 160k, salesCost 50k, payroll 20k, expense 5k => netProfit 85k, pool 20% = 17k
    expect(merged1.profit.income).toBe(16000000);
    expect(merged1.profit.salesCost).toBe(5000000);
    expect(merged1.profit.payroll).toBe(2000000);
    expect(merged1.profit.expense).toBe(500000);
    expect(merged1.profit.netProfitCents).toBe(8500000);
    expect(merged1.profit.poolCents).toBe(1700000);
    expect(merged1.cashInCents).toBe(8500000);
    expect(merged1.cashOutCents).toBe(2500000);

    // New December order (+5,000) automatically accumulates on top of delta!
    const merged2 = mergeFinanceAutoLedger(base, makeLedger("5000.00"));
    expect(merged2.monthly[11].base?.income).toBe(5500000);
    expect(merged2.monthly[11].profit.income).toBe(6500000);
    expect(merged2.monthly[8].profit.salesCost).toBe(5000000); // historical month stays exact
    expect(merged2.profit.income).toBe(16500000);

    // Works even when auto ledger is null (e.g. isolated DB)
    const mergedNoAuto = mergeFinanceAutoLedger(base, null);
    expect(mergedNoAuto.monthly[8].profit.salesCost).toBe(0); // 0 - 10k clamped to 0
    expect(mergedNoAuto.monthly[8].profit.payroll).toBe(2000000);
    expect(mergedNoAuto.profit.payroll).toBe(2000000);
    expect(mergedNoAuto.profit.income).toBe(1000000);
  });
});
