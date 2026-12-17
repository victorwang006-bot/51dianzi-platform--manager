import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { financeEntryInputSchema, financeEquityActionSchema, financePayrollSourcesInputSchema, MONEY_LIMIT, type FinanceEntry, type FinanceEmployee, type FinancePayrollOtherItem, type FinancePayrollCommissionSource } from "@shared/financeEquity";
import { DEFAULT_PERSONAL_SOCIAL_INSURANCE_CENTS } from "@shared/financeEquity";
import { previousCommissionPeriod } from "@shared/payrollCommissionPeriod";
import { activePayroll, applyPayrollAttendance, applyPayrollFixedSalary, applyPayrollOther, applyPayrollCommission, copyPreviousPayroll, entryPayrollRow, initialPayrollMonth, newPayrollRow, payrollAnnual, payrollFixedSalary, payrollNet, payrollOtherTotal, payrollProratedFixed, payrollReimbursement, payrollTaxableOther, payrollPasteMoney, payrollRowData, payrollSaveRows, payrollTotals, rowNet } from "./payroll";
import { moneyInputToCents } from "./input";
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
    const row = newPayrollRow("2026-12", "1"); expect(row.gross).toBe(""); expect(row.socialInsurance).toBe("480.72"); expect(rowNet(row)).toBeNull();
    expect(() => payrollSaveRows([row], [], employees, 2026)).toThrow("尚未录入");
    expect(payrollSaveRows([{ ...row, gross: "0", socialInsurance: "0" }], [], employees, 2026)[0].data.grossCents).toBe(0);
    expect(payrollSaveRows([{ ...row, gross: "1000" }], [], employees, 2026)[0].data.personalSocialInsuranceCents).toBe(DEFAULT_PERSONAL_SOCIAL_INSURANCE_CENTS);
    expect(previousCommissionPeriod("2026-01")).toBe("2025-12");
  });
  it("computes company cost and personal net separately without subtracting commission", () => {
    const data = payrollRowData({ ...newPayrollRow("2026-12", "1"), gross: "1000.29", commission: "200", tax: "100", socialInsurance: "0", personal: "50", employer: "300" }, employees);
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
  it.each(["confirmed", "review"] as const)("directly edits %s active payroll while preserving id and source", status => {
    const original = record(status);
    const saved = payrollSaveRows([{ ...entryPayrollRow(original), gross: "1002.29" }], [original], employees, 2026)[0];
    expect(saved.id).toBe(original.id); expect(saved.data.sourceKey).toBe(original.data.sourceKey); expect(saved.data.grossCents).toBe(100229);
  });
  it("rejects same-month employee duplicates and invalid employee references", () => {
    const original = record(); const row = { ...newPayrollRow("2026-11", "1"), gross: "1", socialInsurance: "0" };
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
    expect(copy).toMatchObject({ gross: "800.29", commission: "0", tax: "0", socialInsurance: "480.72", personal: "0", employer: "0", paid: "0", paidDate: "", proof: "未归档", description: "2026-12工资" });
    expect(copy.id).toBeUndefined(); expect(copy.sourceKey).not.toBe("TEST-SOURCE");
    expect(copyPreviousPayroll([record()], 2026, "2026-12", ["1"])).toHaveLength(0);
    expect(() => copyPreviousPayroll([], 2026, "2026-01", [])).toThrow("上年度");
  });
  it("enforces paid cash evidence and amounts, commission bound and non-negative net", () => {
    const row = { ...newPayrollRow("2026-12", "1"), gross: "100", socialInsurance: "0", employer: "20" };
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
    const pasted = payrollPasteMoney("1000.29\t100\t10\t20\t1070.29\n500\t50\t5\t10\t535", [first, second], first.key, "gross", employees);
    expect(pasted.map(rowNet)).toEqual([107029, 53500]); expect(pasted.map(payrollFixedSalary)).toEqual(["1000.29", "500.00"]); expect(first.gross).toBe("");
    expect(() => payrollPasteMoney("100\t0\t0\t0\t99", [first], first.key, "gross", employees)).toThrow("实发工资");
    expect(() => payrollPasteMoney("100\n200", [first], first.key, "gross", employees)).toThrow("超出已有");
    expect(() => payrollPasteMoney("100\n=1+2", [first, second], first.key, "gross", employees)).toThrow();
    expect(first.gross).toBe(""); expect(second.gross).toBe("");
  });
  it("derives total gross from fixed salary plus commission and taxable other without mutating fixed salary", () => {
    const base = { ...newPayrollRow("2026-12", "1"), commission: "200.00" };
    const withFixed = applyPayrollFixedSalary(base, "5000");
    expect(withFixed.gross).toBe("5200.00");
    expect(payrollFixedSalary(withFixed)).toBe("5000");
    expect(applyPayrollFixedSalary(withFixed, "").gross).toBe("");
  });
  it("rejects empty/oversized batches, wrong year and mutation of immutable identity", () => {
    const original = record(); const row = entryPayrollRow(original);
    expect(() => payrollSaveRows([], [], employees, 2026)).toThrow();
    expect(() => payrollSaveRows(Array.from({ length: 501 }, () => row), [], employees, 2026)).toThrow("500");
    expect(() => payrollSaveRows([{ ...row, employeeId: "2" }], [original], employees, 2026)).toThrow("不能更换");
    expect(() => payrollSaveRows([{ ...newPayrollRow("2025-12", "1"), gross: "1", socialInsurance: "0" }], [], employees, 2026)).toThrow("当前年度");
  });
});

const otherItems: FinancePayrollOtherItem[] = [
  { id: "expense-1", kind: "reimbursement", label: "差旅报销", amountCents: 12031, note: "车票已归档" },
  { id: "bonus-1", kind: "bonus", label: "项目奖金", amountCents: 5029, note: "验收" },
  { id: "extra-1", kind: "extra", label: "额外工资", amountCents: 101, note: "临时加班" },
];
const linkedSources: FinancePayrollCommissionSource[] = [
  { key: "sales:7:11", kind: "sales", enterpriseId: 7, orderId: 11, orderNo: "SO-11", amountCents: 12345, policyVersion: "sales-existing-v1", financialAuditId: 21 },
  { key: "procurement:8:12", kind: "procurement", enterpriseId: 8, orderId: 12, orderNo: "PO-12", amountCents: 7655, policyVersion: "procurement-configured-v2" },
];
function extendedRecord(): FinanceEntry {
  const original = record();
  return { ...original, data: { ...original.data, amountCents: original.data.amountCents + otherItems[0].amountCents,
    payrollOtherItems: otherItems.map(item => ({ ...item })), payrollNote: "本月核对备注", payrollCommissionSources: linkedSources.map(source => ({ ...source })) } };
}
describe("payroll other items and linked snapshots", () => {
  it("shares exact integer-cent totals and distinguishes reimbursement from taxable other", () => {
    expect(payrollOtherTotal()).toBe(0); expect(payrollReimbursement()).toBe(0); expect(payrollTaxableOther()).toBe(0);
    expect(payrollOtherTotal(otherItems)).toBe(otherItems.reduce((sum, item) => sum + item.amountCents, 0));
    expect(payrollReimbursement(otherItems)).toBe(12031); expect(payrollTaxableOther(otherItems)).toBe(5029 + 101);
    expect(() => payrollOtherTotal([{ ...otherItems[0], amountCents: 0.1 }])).toThrow("整数分");
    expect(() => payrollOtherTotal([{ ...otherItems[0], amountCents: MONEY_LIMIT + 1 }])).toThrow();
  });
  it("adds only the taxable-other delta to gross and snapshots without mutating the row or caller", () => {
    const row = { ...newPayrollRow("2026-12", "1"), gross: "1000.29" };
    const next = applyPayrollOther(row, otherItems);
    expect(moneyInputToCents(next.gross)).toBe(100029 + 5029 + 101);
    expect(row.gross).toBe("1000.29"); expect(row.otherItems).toBeUndefined();
    expect(applyPayrollOther(next, otherItems).gross).toBe(next.gross);
    expect(applyPayrollOther(next, []).gross).toBe("1000.29");
    expect(applyPayrollOther(newPayrollRow("2026-12", "1"), otherItems).gross).toBe("");
    expect(next.otherItems).not.toBe(otherItems); expect(next.otherItems![0]).not.toBe(otherItems[0]);
    const onlyReimbursement = applyPayrollOther(row, [otherItems[0]]);
    expect(onlyReimbursement.gross).toBe(row.gross);
    expect(payrollRowData(onlyReimbursement, employees).amountCents).toBe(100029 + 12031);
  });
  it("updates gross by only the commission delta, and leaves a blank salary blank", () => {
    const row = { ...newPayrollRow("2026-12", "1"), gross: "1000.29", commission: "100" };
    const next = applyPayrollCommission(row, linkedSources);
    expect(next.gross).toBe("1100.29"); expect(next.commission).toBe("200.00");
    expect(applyPayrollCommission(next, linkedSources).gross).toBe(next.gross);
    expect(applyPayrollCommission(next, []).gross).toBe("900.29");
    expect(applyPayrollCommission(newPayrollRow("2026-12", "1"), linkedSources).gross).toBe("");
    expect(next.commissionSources![0]).not.toBe(linkedSources[0]); expect(row.gross).toBe("1000.29");
    expect(() => applyPayrollCommission(row, [linkedSources[0], linkedSources[0]])).toThrow();
  });
  it("keeps reimbursement outside gross and computes net, company cost and totals once", () => {
    const original = extendedRecord(); const row = entryPayrollRow(original); const data = payrollRowData(row, employees);
    expect(data).toEqual(original.data);
    expect(payrollNet(data)).toBe(100029 + 12031 - 10000 - 5000);
    expect(rowNet(row)).toBe(payrollNet(data)); expect(data.amountCents).toBe(100029 + 30000 + 12031);
    expect(payrollTotals([data])).toMatchObject({ other: 12031 + 5029 + 101, reimbursement: 12031, net: payrollNet(data), cost: data.amountCents });
    expect(payrollAnnual([original], 2026)[10]).toMatchObject({ other: 12031 + 5029 + 101, reimbursement: 12031 });
    expect(() => financeEntryInputSchema.parse({ ...data, taxCents: data.grossCents! + 1, personalDeductionsCents: 0 })).toThrow();
    expect(rowNet({ ...row, tax: "1000.30", personal: "0" })).toBeNull();
    expect(financeEntryInputSchema.parse({ ...data, taxCents: data.grossCents!, personalDeductionsCents: 0 })).toBeDefined();
    expect(() => financeEntryInputSchema.parse({ ...data, taxCents: data.grossCents! + 12032, personalDeductionsCents: 0 })).toThrow();
  });
  it("preserves all optional fields across schema, draft save and correction action", () => {
    const original = extendedRecord(); const row = entryPayrollRow(original);
    const save = payrollSaveRows([{ ...row, note: "更正核对" }], [original], employees, 2026)[0];
    expect(save.data).toMatchObject({ payrollOtherItems: otherItems, payrollNote: "更正核对", payrollCommissionSources: linkedSources });
    const correction = financeEquityActionSchema.parse({ type: "entry.correct", id: original.id, reason: "保留原始来源", data: payrollRowData(row, employees) });
    expect(correction).toMatchObject({ data: original.data });
    const { otherItems: omittedOther, note: omittedNote, commissionSources: omittedSources, ...legacyCaller } = row;
    expect(payrollSaveRows([legacyCaller], [original], employees, 2026)[0].data).toEqual(original.data);
    expect(row.otherItems).not.toBe(original.data.payrollOtherItems); expect(row.commissionSources).not.toBe(original.data.payrollCommissionSources);
  });
  it("does not default absent extensions or linked mode into historic JSON and request hashes", () => {
    const data = record().data; const parsed = financeEntryInputSchema.parse(data);
    const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(financeEntryInputSchema.parse({ ...data })));
    for (const key of ["payrollOtherItems", "payrollNote", "payrollCommissionSources"]) expect(Object.hasOwn(parsed, key)).toBe(false);
    // This is the normalized legacy schema field order/hash, not a hash recomputed from another new parse.
    expect(digest(parsed)).toBe("eaf0fb03a09c4fdba3073d1c6770e3fb84c50b4880198447c4f36ce9c3799620");
    const legacy = entryPayrollRow(record()); expect(legacy.commissionSources).toBeUndefined();
    expect(payrollRowData(legacy, employees)).toEqual(data);
    const { commissionCents, employerCostCents, taxCents, personalDeductionsCents, ...missingOptional } = data;
    const minimal = financeEntryInputSchema.parse({ ...missingOptional, amountCents: data.grossCents, paidCents: 0 });
    expect(payrollNet(minimal)).toBe(data.grossCents);
    expect(Object.hasOwn(minimal, "commissionCents")).toBe(false);
  });
  it("copies only fixed gross, stripping commission, taxable other, temporary notes and snapshots", () => {
    const original = extendedRecord(); const [copy] = copyPreviousPayroll([original], 2026, "2026-12", []);
    expect(moneyInputToCents(copy.gross)).toBe(100029 - 20000 - 5029 - 101);
    expect(copy.otherItems ?? []).toEqual([]); expect(copy.note ?? "").toBe(""); expect(copy.commissionSources).toBeUndefined();
  });
  it("rejects linked commission overrides including rectangular paste, but permits unchanged linked values", () => {
    const row = entryPayrollRow(extendedRecord()); const before = structuredClone(row);
    expect(() => payrollPasteMoney("201", [row], row.key, "commission", employees)).toThrow("来源");
    expect(() => payrollPasteMoney("1100\t201\t10\t20", [row], row.key, "gross", employees)).toThrow("来源");
    expect(() => payrollRowData({ ...row, commission: "201" }, employees)).toThrow("来源");
    expect(payrollPasteMoney("900\t200\t10\t20", [row], row.key, "gross", employees)[0]).toMatchObject({ gross: "1151.30", socialInsurance: "10.00", personal: "20.00", commissionSources: linkedSources });
    expect(row).toEqual(before);
  });
  it("validates each integer cent, bounded note, gross subsets and unique linked keys", () => {
    const data = extendedRecord().data;
    for (const amountCents of [0.1, -1, MONEY_LIMIT + 1, Number.MAX_SAFE_INTEGER, NaN, Infinity]) {
      expect(() => financeEntryInputSchema.parse({ ...data, payrollOtherItems: [{ ...otherItems[0], amountCents }] })).toThrow();
      expect(() => financeEntryInputSchema.parse({ ...data, payrollCommissionSources: [{ ...linkedSources[0], amountCents }] })).toThrow();
    }
    expect(() => financeEntryInputSchema.parse({ ...data, payrollNote: "a".repeat(2001) })).toThrow();
    expect(() => financeEntryInputSchema.parse({ ...data, payrollOtherItems: [{ ...otherItems[1], amountCents: data.grossCents! }] })).toThrow();
    expect(() => financeEntryInputSchema.parse({ ...data, payrollOtherItems: Array.from({ length: 101 }, (_, i) => ({ ...otherItems[0], id: `item-${i}`, amountCents: 0 })) })).toThrow();
    expect(() => financeEntryInputSchema.parse({ ...data, payrollCommissionSources: [linkedSources[0], linkedSources[0]] })).toThrow();
    expect(() => financeEntryInputSchema.parse({ ...data, payrollCommissionSources: [] })).toThrow("关联来源");
    expect(() => financeEntryInputSchema.parse({ ...data, payrollOtherItems: [{ ...otherItems[0], note: "a".repeat(2001) }] })).toThrow();
    expect(financeEntryInputSchema.parse({ ...data, payrollNote: "a".repeat(2000) }).payrollNote).toHaveLength(2000);
    expect(() => payrollRowData({ ...entryPayrollRow(extendedRecord()), paid: "99999" }, employees)).toThrow();
    const maximum = { ...newPayrollRow("2026-12", "1"), gross: "90000000000", socialInsurance: "0" };
    expect(payrollRowData(maximum, employees).grossCents).toBe(MONEY_LIMIT);
    expect(() => applyPayrollOther(maximum, [otherItems[1]])).toThrow();
    expect(() => payrollRowData({ ...maximum, otherItems: [otherItems[0]] }, employees)).toThrow();
  });
  it("forbids even empty new payroll fields on non-payroll entries and validates source query scope", () => {
    const input = { kind: "expense", period: "2026-12", amountCents: 0, description: "费用", proof: "凭证", sourceKey: "expense" };
    for (const extension of [{ payrollOtherItems: [] }, { payrollNote: "" }, { payrollCommissionSources: [] }, { expectedWorkDaysHundredths: 2100 }, { actualWorkDaysHundredths: 2100 }, { baseFixedSalaryCents: 600000 }]) expect(() => financeEntryInputSchema.parse({ ...input, ...extension })).toThrow("非工资");
    expect(financePayrollSourcesInputSchema.parse({ period: "2026-12", employeeId: 1 })).toEqual({ period: "2026-12", employeeId: 1 });
    expect(financePayrollSourcesInputSchema.parse({ period: "2026-12", employeeId: 1, scope: "arrears" })).toEqual({ period: "2026-12", employeeId: 1, scope: "arrears" });
    for (const invalid of [{ period: "2026-13", employeeId: 1 }, { period: "2026-12", employeeId: 0 }, { period: "2026-12", employeeId: 1, enterpriseId: 3 }]) expect(() => financePayrollSourcesInputSchema.parse(invalid)).toThrow();
  });
  it("prorates fixed salary by attendance days with exact HALF_UP math, rejects actual > expected, and copies standard base salary next month", () => {
    let row = newPayrollRow("2026-11", "1", "21");
    row = applyPayrollFixedSalary(row, "6000");
    expect(payrollProratedFixed(row)).toBe(600000);
    expect(payrollRowData(row, employees)).toMatchObject({
      baseFixedSalaryCents: 600000,
      expectedWorkDaysHundredths: 2100,
      actualWorkDaysHundredths: 2100,
      grossCents: 600000,
    });
    row = applyPayrollAttendance(row, { actualWorkDays: "20.5" });
    expect(payrollProratedFixed(row)).toBe(585714);
    const proratedData = payrollRowData(row, employees);
    expect(proratedData).toMatchObject({
      baseFixedSalaryCents: 600000,
      expectedWorkDaysHundredths: 2100,
      actualWorkDaysHundredths: 2050,
      grossCents: 585714,
    });
    expect(payrollRowData(applyPayrollAttendance({ ...row, socialInsurance: "0" }, { actualWorkDays: "0" }), employees).grossCents).toBe(0);
    expect(payrollRowData(applyPayrollAttendance(row, { expectedWorkDays: "21.75", actualWorkDays: "21.75" }), employees).grossCents).toBe(600000);
    expect(() => payrollRowData(applyPayrollAttendance(row, { actualWorkDays: "21.5" }), employees)).toThrow("不能超过应出勤");
    expect(() => payrollRowData(applyPayrollAttendance(row, { actualWorkDays: "" }), employees)).toThrow("同时填写");
    expect(() => financeEntryInputSchema.parse({ ...proratedData, grossCents: 600000 })).toThrow("折算后固定工资");
    const prevEntry: FinanceEntry = {
      id: "prev-1",
      version: 1,
      data: proratedData,
      workflow: { status: "confirmed", createdBy: 1, lastEditedBy: 1, createdAt: "2026-11-30T00:00:00Z", updatedAt: "2026-11-30T00:00:00Z" },
    };
    const [copied] = copyPreviousPayroll([prevEntry], 2026, "2026-12", [], "22");
    expect(copied.gross).toBe("6000.00");
    expect(copied.expectedWorkDays).toBe("22");
    expect(copied.actualWorkDays).toBe("22");
    expect(payrollRowData(copied, employees)).toMatchObject({
      baseFixedSalaryCents: 600000,
      expectedWorkDaysHundredths: 2200,
      actualWorkDaysHundredths: 2200,
      grossCents: 600000,
    });
  });
});
