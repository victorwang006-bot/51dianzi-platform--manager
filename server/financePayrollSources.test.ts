import { describe, expect, it, afterEach } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { calculateSalesProfit } from "../client/src/business/platform/shared/salesProfit";
import {
  PAYROLL_HISTORICAL_POLICY as version,
  apportionPayrollCents,
  calculateHistoricalPayrollCommission,
  calculatePayrollProcurementSalesEvidence,
  calculatePayrollSalesEvidence,
} from "./financePayrollCalculation";
import { loadFinancePayrollSources } from "./financePayrollSources";
import { payrollSalesFixture } from "./financePayrollFixtures.test-support";
import { authoritativePurePersonalCommission } from "./financePayrollAuthority.test-support";
const historical = { version, bandMode: "whole" as const, taxMode: "margin_deduct13" as const };
const money = (micro: bigint) => `${micro / 1_000_000n}.${String(micro % 1_000_000n).padStart(6, "0")}`;
const cents = (text: string) => Number(BigInt(text.replace(".", "")));
const dialect = new MySqlDialect();

describe("payroll immutable authority parity (pure functions only)", () => {
  it("matches authoritative pure salesProfit at bands, micro-boundaries, loss, tax, fees and cent rounding", () => {
    const micros = [0n, 1n, 33_333n, 33_334n, 49_999_999_999n, 50_000_000_000n, 50_000_000_001n,
      99_999_999_999n, 100_000_000_000n, 100_000_000_001n, 123_456_789_012n];
    for (const salesTaxMode of ["tax_excluded", "tax_included"] as const)
      for (const profit of micros)
        for (const expense of [0n, 1n, 123_456_789n]) {
          const input = { salesAmount: money(profit + 10_000_000_000n), costAmount: "10000.000000",
            expenseAmount: money(expense), salesTaxMode, bankCashPaidAmount: money(profit + 10_000_000_000n) };
          const authority = calculateSalesProfit(input, historical);
          expect(calculateHistoricalPayrollCommission(input, version)).toBe(cents(authority.commissionPreview.estimatedAmount!));
        }
    // Fixed-seed integer micro amounts; no floating point monetary generation.
    let seed = 982451653n;
    for (let index = 0; index < 700; index++) {
      const next = () => { seed = (seed * 48271n) % 2147483647n; return seed; };
      const input = { salesAmount: money(next() * 1009n), costAmount: money(next() * 937n),
        expenseAmount: money(next() * 7n), salesTaxMode: index % 2 ? "tax_included" as const : "tax_excluded" as const,
        bankCashPaidAmount: "99999999.000000" };
      const authority = calculateSalesProfit(input, historical);
      expect(calculateHistoricalPayrollCommission(input, version)).toBe(cents(authority.commissionPreview.estimatedAmount!));
    }
    // Included-tax exact net=50000/100000 and ±1 micro in sales, with expenses.
    for (const sales of ["100000.000000", "100000.000001", "99999.999999", "200000.000000", "200000.000001", "199999.999999"])
      for (const expense of ["37000.000000", "74000.000000", "0.033333", "0.033334"]) {
        const input = { salesAmount: sales, costAmount: "0.000000", expenseAmount: expense,
          salesTaxMode: "tax_included" as const, bankCashPaidAmount: sales };
        expect(calculateHistoricalPayrollCommission(input, version)).toBe(cents(calculateSalesProfit(input, historical).commissionPreview.estimatedAmount!));
      }
  });
  it("never falls back to current policy", () => {
    const input = { salesAmount: "100000", costAmount: "1000", expenseAmount: "0", salesTaxMode: "tax_excluded" as const };
    for (const unknown of [null, "future-policy", "", "20261117-per-order-whole-margin87-after-expenses "])
      expect(calculateHistoricalPayrollCommission(input, unknown)).toBeNull();
  });
  it("requires complete matching financial costs, newest audit, actual shipments and full bank/cash", () => {
    const original = payrollSalesFixture();
    expect(calculatePayrollSalesEvidence(original)).toMatchObject({ amountCents: 88500, financialAuditId: 71,
      paid: true, shipped: true, ruleReady: true, reason: "ready" });
    const mutations: Array<[string, (row: any) => void]> = [
      ["unknown_policy", r => { r.profitPolicyVersion = "future"; }],
      ["unknown_tax_basis", r => { r.salesTaxMode = null; }],
      ["missing_financial_audit", r => { r.audits = []; }],
      ["missing_cost", r => { r.audits[0].financialSnapshot.costSnapshot.costAmount = null; }],
      ["incomplete_allocations", r => { r.audits[0].financialSnapshot.costSnapshot.allocations[0].qty = 9; }],
      ["audit_mismatch", r => { r.salesExpenses = "101.000000"; }],
      ["current_allocations_changed", r => { r.currentAllocations[0].lotId = 999; }],
      ["current_cost_evidence_pending", r => { r.currentLotCosts[0].unitCostTaxExcluded = "401.000000"; }],
      ["current_cost_evidence_pending", r => { r.currentLotCosts[0].verified = 0; }],
      ["current_cost_evidence_pending", r => { r.currentLotCosts[0].reversedAt = "2026-01-01"; }],
      ["package_dynamic_evidence_pending", r => { r.packageRelated = 1; }],
      ["package_dynamic_evidence_pending", r => { r.audits[0].financialSnapshot.costSnapshot.schemaVersion = 2; }],
      ["bank_cash_collection_pending", r => { r.bankCashPaidAmount = "9999.999999"; r.monthlyBookedAmount = "10000.000000"; }],
      ["actual_shipment_pending", r => { r.orderItems[0].shippedQty = 0; r.currentAllocations[0].consumedQty = 10; }],
      ["actual_shipment_pending", r => { r.orderItems[0].shippedQty = 11; }],
    ];
    for (const [reason, mutate] of mutations) {
      const row = structuredClone(original);
      mutate(row);
      expect(calculatePayrollSalesEvidence(row)).toMatchObject({ amountCents: null, reason });
    }
    const corrupt = structuredClone(original);
    corrupt.audits.push({ ...structuredClone(corrupt.audits[0]), id: 72, financialSnapshot: null as any });
    expect(calculatePayrollSalesEvidence(corrupt)).toMatchObject({ financialAuditId: 72, amountCents: null, reason: "missing_cost" });
    const jsonSource = { ...original, audits: JSON.stringify(original.audits), orderItems: JSON.stringify(original.orderItems),
      currentAllocations: JSON.stringify(original.currentAllocations), currentLotCosts: JSON.stringify(original.currentLotCosts) };
    expect(calculatePayrollSalesEvidence(jsonSource).amountCents).toBe(88500);
  });
});

const originalPlatform = process.env.PLATFORM_DB_NAME;
afterEach(() => {
  if (originalPlatform === undefined) delete process.env.PLATFORM_DB_NAME;
  else process.env.PLATFORM_DB_NAME = originalPlatform;
});
function sourceFixture(options: { sales?: any[]; procurement?: any[]; linkedSales?: any[]; bindings?: any[]; fail?: string; changedBinding?: boolean } = {}) {
  const queries: string[] = [];
  let bindingReads = 0;
  return {
    queries,
    db: { execute: async (statement: any) => {
      const { sql } = dialect.sqlToQuery(statement);
      queries.push(sql);
      if (options.fail && sql.includes(options.fail)) throw new Error("SYNTHETIC_SQL_FAILED");
      if (sql.includes("FROM admin_business_staff_bindings b")) {
        bindingReads++;
        return [options.bindings ?? [{ frontUserId: 501, bindingVersion: options.changedBinding && bindingReads > 1 ? 2 : 1 }]];
      }
      if (sql.includes("/* payroll_procurement_linked_sales */")) return [options.linkedSales ?? []];
      if (sql.includes("FROM `dianzi51`.crm_sales_orders o INNER JOIN")) return [options.sales ?? [payrollSalesFixture()]];
      if (sql.includes("FROM `dianzi51`.inbound_orders io INNER JOIN")) return [options.procurement ?? []];
      throw new Error(`Unsupported fixture query: ${sql}`);
    } },
  };
}
const input = { period: "2026-01", employeeId: 105 };
describe("payroll source loader: bounded fail-closed snapshots", () => {
  it("returns previous-month qualified sales, keeps unlinked procurement pending, and refresh marks already claimed without appending", async () => {
    const f = sourceFixture({ procurement: [{ id: 91, slipNo: "TEST-IN-91", supplierName: "合成供应商", qty: 10,
      sourcePeriod: "2025-12", enterpriseId: 1, buyerUserId: 501, linkedSales: [] }] });
    const result = await loadFinancePayrollSources(f.db, input);
    expect(result).toMatchObject({ status: "available", employeeId: 105, period: "2026-01", sourcePeriod: "2025-12", scope: "current", totalCents: 88500 });
    expect(result.items).toHaveLength(2);
    expect(result.items[1]).toMatchObject({ amountCents: null, policyVersion: null, paid: false, shipped: false,
      ruleReady: false, reason: "missing_procurement_sales", sourcePeriod: "2025-12" });
    const refreshed = await loadFinancePayrollSources(f.db, input, new Set(["sales:1:11"]));
    expect(refreshed.totalCents).toBe(0);
    expect(refreshed.items).toHaveLength(2);
    expect(refreshed.items[0].claimed).toBe(true);
    expect(f.queries.every(q => !/FOR (UPDATE|SHARE)/i.test(q))).toBe(true);
    const sales = f.queries.find(q => q.includes("createdByUserId=501"))!;
    expect(sales).toContain("o.enterpriseId=1");
    expect(sales).toContain("o.createdAt>='2025-12-01 00:00:00'");
    expect(sales).toContain("o.createdAt<'2026-01-01 00:00:00'");
    expect(sales).toContain("pay.method IN ('bank','cash')");
    expect(sales).toContain("crm_sales_order_shipment_items");
    expect(sales).toContain("'revised'");
    const procurement = f.queries.find(q => q.includes("ipo.buyerUserId=501"))!;
    expect(procurement).toContain("io.createdAt>='2025-12-01 00:00:00'");
    expect(procurement).toContain("io.createdAt<'2026-01-01 00:00:00'");
    expect(procurement).not.toContain("io.actualInboundDate");
  });
  it("apportions procurement commission across inbound lots and supports arrears scope and revised audits", async () => {
    expect(apportionPayrollCents(100, [{ id: 1, weight: 1n }, { id: 2, weight: 1n }, { id: 3, weight: 1n }]))
      .toEqual(new Map([[1, 34], [2, 33], [3, 33]]));
    const sale = {
      ...payrollSalesFixture(11, 501, "2025-12"),
      ownerUserId: 901,
      orderItems: [{ id: 21, lineAmount: "10000.000000", orderedQty: 10, shippedQty: 10 }],
      currentAllocations: [{ orderItemId: 21, lotId: 31, enterpriseId: 1, ownerUserId: 901, qty: 10, releasedQty: 0, consumedQty: 10 }],
      currentLotCosts: [{ lotId: 31, unitCostTaxIncluded: "400.000000", unitCostTaxExcluded: "400.000000", verified: 1, reversedAt: null, enterpriseId: 1, ownerUserId: 901, inboundOrderId: 91, inboundEnterpriseId: 1, inboundOwnerMember: 1, packagePoolId: null, inboundStatus: "received" }],
      procurementShipments: [{ id: 501, orderItemId: 21, shipmentId: 601, headerId: 601, lotId: 31, qty: 10 }],
    };
    sale.audits[0].action = "revised";
    sale.audits[0].financialSnapshot = { after: sale.audits[0].financialSnapshot } as any;
    const procCalc = calculatePayrollProcurementSalesEvidence(sale);
    expect(procCalc).toMatchObject({ amountCents: 88500, ruleReady: true, reason: "ready" });
    expect(procCalc.shares.get(91)).toEqual({ ownerUserId: 901, quantity: 10, amountCents: 88500 });
    const f = sourceFixture({
      sales: [],
      procurement: [{
        id: 91, slipNo: "TEST-IN-91", supplierName: "合成供应商", qty: 10, sourcePeriod: "2025-12",
        enterpriseId: 1, buyerUserId: 501, documentOwnerUserId: 901, documentPackagePoolId: null,
        documentBulkBatchId: 9101, partNumber: "MCU-01", documentPrimaryId: 91,
        documentPrimarySlipNo: "TEST-IN-91", documentMemberCount: 2, linkedSales: [{ id: 11 }],
      }],
      linkedSales: [sale],
    });
    const res = await loadFinancePayrollSources(f.db, input);
    expect(res).toMatchObject({ status: "available", totalCents: 88500, sourcePeriod: "2025-12", scope: "current" });
    expect(res.items[0]).toMatchObject({
      kind: "procurement", amountCents: 88500, policyVersion: version,
      reason: "ready", ruleReady: true, paid: true, shipped: true,
      procurementDocument: { ownerUserId: 901, packagePoolId: null, bulkBatchId: 9101, primaryInboundOrderId: 91, primarySlipNo: "TEST-IN-91", memberCount: 2, partNumber: "MCU-01" },
    });
    const arrearsFixture = sourceFixture({ sales: [payrollSalesFixture(15, 501, "2025-10")] });
    const arrears = await loadFinancePayrollSources(arrearsFixture.db, { ...input, scope: "arrears" });
    expect(arrears).toMatchObject({ status: "available", scope: "arrears", sourcePeriod: "2025-12", totalCents: 88500 });
    expect(arrears.items[0].sourcePeriod).toBe("2025-10");
    expect(arrearsFixture.queries.find(q => q.includes("createdByUserId=501"))).toContain("o.createdAt<'2025-12-01 00:00:00'");
  });
  it("missing/duplicate active binding is unavailable, not a guessed employee or zero-source success", async () => {
    for (const bindings of [[], [{ frontUserId: null, bindingVersion: 1 }], [{ frontUserId: 501, bindingVersion: 1 }, { frontUserId: 502, bindingVersion: 1 }]]) {
      const f = sourceFixture({ bindings });
      expect((await loadFinancePayrollSources(f.db, input)).status).toBe("unavailable");
      expect(f.queries).toHaveLength(1);
    }
  });
  it.each(["FROM admin_business_staff_bindings b", "crm_sales_orders o INNER JOIN", "inbound_orders io INNER JOIN"])("query failure %s makes the whole result unavailable, not partial", async fail => {
    const result = await loadFinancePayrollSources(sourceFixture({ fail }).db, input);
    expect(result).toMatchObject({ status: "unavailable", items: [], totalCents: 0 });
    expect(result.reason).not.toContain("SYNTHETIC_SQL_FAILED");
  });
  it("never silently truncates, accepts malformed transport or unsafe database identifiers", async () => {
    const tooMany = Array.from({ length: 2001 }, (_, index) => payrollSalesFixture(index + 1));
    const exceeded = await loadFinancePayrollSources(sourceFixture({ sales: tooMany }).db, input);
    expect(exceeded).toMatchObject({ status: "unavailable", items: [] });
    const invalid = await loadFinancePayrollSources({ execute: async () => null }, input);
    expect(invalid.status).toBe("unavailable");
    process.env.PLATFORM_DB_NAME = "dianzi51`;DROP TABLE x";
    const f = sourceFixture();
    expect((await loadFinancePayrollSources(f.db, input)).status).toBe("unavailable");
    expect(f.queries).toEqual([]);
  });
  it("does not return old ownership if binding changes mid-read", async () => {
    expect(await loadFinancePayrollSources(sourceFixture({ changedBinding: true }).db, input))
      .toMatchObject({ status: "unavailable", items: [], totalCents: 0 });
  });
  it("does not turn package, unknown historical costs or unshipped/unpaid sources into zero ready amounts", async () => {
    const a = payrollSalesFixture(11), b = payrollSalesFixture(12), c = payrollSalesFixture(13);
    a.packageRelated = 1;
    b.orderItems[0].shippedQty = 0;
    c.bankCashPaidAmount = "0.000000";
    const result = await loadFinancePayrollSources(sourceFixture({ sales: [a, b, c] }).db, input);
    expect(result.status).toBe("available");
    expect(result.items.map(i => i.amountCents)).toEqual([null, null, null]);
    expect(result.totalCents).toBe(0);
    expect(result.items[0].reason).toBe("package_dynamic_evidence_pending");
  });
});

describe("financial audit pending parity with isolated original pure personalCommissionOrder", () => {
  it("all audit_mismatch branches agree with the original authority, rather than introducing a calculator-only mismatch", () => {
    const authoritySource = () => ({ ...payrollSalesFixture(), createdAt: "2026-01-15T12:00:00", monthlyBookedAmount: "0.000000" });
    const original = authoritySource();
    expect(authoritativePurePersonalCommission(original)).toMatchObject({ calculationStatus: "ready", earnedAmount: "885.00" });
    expect(calculatePayrollSalesEvidence(original).amountCents).toBe(88500);
    const mutations: Array<(row: any) => void> = [
      r => { r.audits[0].financialSnapshot.policyVersion = "other"; },
      r => { r.audits[0].financialSnapshot.profitBreakdown.policyVersion = "other"; },
      r => { r.audits[0].financialSnapshot.costSnapshot.salesTaxMode = "tax_included"; },
      r => { r.audits[0].financialSnapshot.profitBreakdown.salesTaxMode = "tax_included"; },
      r => { r.audits[0].financialSnapshot.profitBreakdown.salesAmount = "10001.000000"; },
      r => { r.salesExpenses = null; },
      r => { r.salesExpenses = "101.000000"; },
      r => { r.audits[0].financialSnapshot.costSnapshot.costAmount = "4001.000000"; },
      r => { r.audits[0].financialSnapshot.profitBreakdown.costAmount = "4001.000000"; },
      r => { r.audits[0].financialSnapshot.profitBreakdown.status = "unknown_cost"; },
    ];
    for (const mutate of mutations) {
      const row = authoritySource();
      mutate(row);
      expect(authoritativePurePersonalCommission(row)).toMatchObject({ calculationStatus: "pending", pendingReason: "audit_mismatch" });
      expect(calculatePayrollSalesEvidence(row)).toMatchObject({ amountCents: null, reason: "audit_mismatch" });
    }
  });
});
