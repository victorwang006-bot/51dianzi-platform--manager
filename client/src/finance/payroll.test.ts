import { describe, expect, it } from "vitest";
import type { FinanceEntry, FinanceEmployee } from "@shared/financeEquity";
import { activePayroll, copyPreviousPayroll, entryPayrollRow, initialPayrollMonth, newPayrollRow, payrollAnnual, payrollNet, payrollPasteMoney, payrollRowData, payrollSaveRows, payrollTotals, rowNet } from "./payroll";
const employees: FinanceEmployee[] = [{ id: 1, name: "测试甲", status: "active" }, { id: 2, name: "测试乙", status: "active" }];
function record(status: FinanceEntry["workflow"]["status"] = "draft"): FinanceEntry {
  return { id: "test-pay", version: 2, data: { kind: "payroll", period: "2026-11", beneficiaryId: 1, grossCents: 100029, commissionCents: 20000, taxCents: 10000, personalDeductionsCents: 5000, employerCostCents: 30000, amountCents: 130029, paidCents: 130029, paidDate: "2026-11-25", sourceKey: "TEST-SOURCE", description: "测试工资", proof: "测试凭证" }, workflow: { status, createdBy: 1, lastEditedBy: 1, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" } };
}
describe("payroll rows and precise cents", () => {
  it("defaults to Shanghai current month and January for another year", () => {
    expect(initialPayrollMonth(2026, new Date("2026-11-30T16:01:00Z"))).toBe("12");
    expect(initialPayrollMonth(2025, new Date("2026-11-30T16:01:00Z"))).toBe("01");
  });
  it("blank gross is not zero, and does not create every employee", () => {
    const row = newPayrollRow("2026-12", "1"); expect(row.gross).toBe(""); expect(rowNet(row)).toBeNull();
    expect(() => payrollSaveRows([row], [], employees, 2026)).toThrow("尚未录入");
    expect(payrollSaveRows([{ ...row, gross: "0" }], [], employees, 2026)[0].data.grossCents).toBe(0);
  });
  it("computes company cost and personal net separately without subtracting commission", () => {
    const data = payrollRowData({ ...newPayrollRow("2026-12", "1"), gross: "1000.29", commission: "200", tax: "100", personal: "50", employer: "300" }, employees);
    expect(data.amountCents).toBe(130029); expect(payrollNet(data)).toBe(85029); expect(data.paidCents).toBe(0);
    expect(data.sourceKey).toMatch(/^PAY-202612-1-[a-z0-9-]+$/); expect(data.description).toBe("2026-12工资"); expect(data.proof).toBe("未归档");
  });
  it.each(["1.001", " 1", "1,000", "1e2", "-1", "", "90000000000.01"])("strictly rejects bad money %s", gross => {
    expect(() => payrollRowData({ ...newPayrollRow("2026-12", "1"), gross }, employees)).toThrow();
  });
  it("preserves existing id and source on draft edits", () => {
    const original = record(); const saved = payrollSaveRows([{ ...entryPayrollRow(original), gross: "1001.29" }], [original], employees, 2026)[0];
    expect(saved.id).toBe(original.id); expect(saved.data.sourceKey).toBe(original.data.sourceKey);
  });
  it.each(["confirmed", "review"] as const)("never directly edits %s", status => {
    const original = record(status); expect(() => payrollSaveRows([entryPayrollRow(original)], [original], employees, 2026)).toThrow("不能覆盖");
  });
  it("rejects same-month employee duplicates and invalid employee references", () => {
    const original = record(); const row = { ...newPayrollRow("2026-11", "1"), gross: "1" };
    expect(() => payrollSaveRows([row], [original], employees, 2026)).toThrow("重复");
    expect(() => payrollSaveRows([row, { ...row, key: "other" }], [], employees, 2026)).toThrow("重复");
    expect(() => payrollSaveRows([{ ...row, employeeId: "999" }], [], employees, 2026)).toThrow("真实员工");
  });
  it("permits existing legacy duplicate drafts to retain identity and be edited", () => {
    const first = record(); const second = { ...record(), id: "legacy-other", data: { ...record().data, sourceKey: "LEGACY-OTHER" } };
    const result = payrollSaveRows([entryPayrollRow(first), entryPayrollRow(second)], [first, second], employees, 2026);
    expect(result.map(row => row.id)).toEqual([first.id, second.id]);
    expect(() => copyPreviousPayroll([first, second], 2026, "2026-12", [])).toThrow("多条活动工资");
  });
  it("excludes superseded histories from totals and active editing", () => {
    const historical = { ...record(), supersededBy: "new-version" };
    expect(activePayroll([historical], 2026)).toHaveLength(0); expect(payrollAnnual([historical], 2026)[10].count).toBe(0);
    expect(() => payrollSaveRows([entryPayrollRow(historical)], [historical], employees, 2026)).toThrow();
  });
  it("copies gross minus commission only, no cash, tax, deduction, evidence or commission", () => {
    const [copy] = copyPreviousPayroll([record("confirmed")], 2026, "2026-12", []);
    expect(copy).toMatchObject({ gross: "800.29", commission: "0", tax: "0", personal: "0", employer: "0", paid: "0", paidDate: "", proof: "未归档", description: "2026-12工资" });
    expect(copy.id).toBeUndefined(); expect(copy.sourceKey).not.toBe("TEST-SOURCE");
    expect(copyPreviousPayroll([record()], 2026, "2026-12", ["1"])).toHaveLength(0);
    expect(() => copyPreviousPayroll([], 2026, "2026-01", [])).toThrow("上年度");
  });
  it("enforces paid cash evidence and amounts, commission bound and non-negative net", () => {
    const row = { ...newPayrollRow("2026-12", "1"), gross: "100", employer: "20" };
    expect(() => payrollRowData({ ...row, paid: "85" }, employees)).toThrow();
    expect(() => payrollRowData({ ...row, paid: "121", paidDate: "2026-12-01" }, employees)).toThrow();
    expect(() => payrollRowData({ ...row, paid: "1", paidDate: "2026-02-30" }, employees)).toThrow();
    expect(() => payrollRowData({ ...row, commission: "101" }, employees)).toThrow();
    expect(() => payrollRowData({ ...row, tax: "51", personal: "50" }, employees)).toThrow();
    expect(payrollRowData({ ...row, paid: "120", paidDate: "2026-12-01" }, employees).paidCents).toBe(12000);
  });
  it("sums cents exactly and returns twelve month summaries", () => {
    const original = record("confirmed"); const totals = payrollTotals([original.data, { ...original.data, beneficiaryId: 2, grossCents: 1, taxCents: 0, personalDeductionsCents: 0, amountCents: 1, paidCents: 0 }]);
    expect(totals.gross).toBe(100030); expect(totals.net).toBe(85030); expect(totals.cost).toBe(130030); expect(totals.paid).toBe(130029);
    const annual = payrollAnnual([original], 2026); expect(annual).toHaveLength(12); expect(annual[10]).toMatchObject({ count: 1, confirmed: 1, draft: 0, review: 0 });
  });
  it("pastes numeric rectangles atomically with computed-net validation and bounds", () => {
    const first = newPayrollRow("2026-12", "1"); const second = newPayrollRow("2026-12", "2");
    const pasted = payrollPasteMoney("1000.29\t100\t10\t20\t970.29\n500\t50\t5\t10\t485", [first, second], first.key, "gross", employees);
    expect(pasted.map(rowNet)).toEqual([97029, 48500]); expect(first.gross).toBe("");
    expect(() => payrollPasteMoney("100\t0\t0\t0\t99", [first], first.key, "gross", employees)).toThrow("实发工资");
    expect(() => payrollPasteMoney("100\n200", [first], first.key, "gross", employees)).toThrow("超出已有");
    expect(() => payrollPasteMoney("100\n=1+2", [first, second], first.key, "gross", employees)).toThrow();
    expect(first.gross).toBe(""); expect(second.gross).toBe("");
  });
  it("rejects empty/oversized batches, wrong year and mutation of immutable identity", () => {
    const original = record(); const row = entryPayrollRow(original);
    expect(() => payrollSaveRows([], [], employees, 2026)).toThrow();
    expect(() => payrollSaveRows(Array.from({ length: 501 }, () => row), [], employees, 2026)).toThrow("500");
    expect(() => payrollSaveRows([{ ...row, employeeId: "2" }], [original], employees, 2026)).toThrow("不能更换");
    expect(() => payrollSaveRows([{ ...newPayrollRow("2025-12", "1"), gross: "1" }], [], employees, 2026)).toThrow("当前年度");
  });
});
