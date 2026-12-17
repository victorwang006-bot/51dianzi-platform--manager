import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import type { FinanceEntry, FinanceEmployee, FinancePayrollOtherItem, FinancePayrollCommissionSource } from "@shared/financeEquity";
import { payrollAnnual, payrollRowData, payrollTotals, PAYROLL_MAX_BYTES } from "./payroll";
import { PAYROLL_HEADERS, PAYROLL_OTHER_HEADERS, PAYROLL_SOURCE_HEADERS, payrollExcelText, payrollImportedRows, payrollParseWorkbook, payrollPaste, payrollReadExcel, payrollTemplate, payrollWorkbook } from "./payrollExcel";
const employees: FinanceEmployee[] = [{ id: 1, name: "测试甲", status: "active" }, { id: 2, name: "测试乙", status: "active" }];
function entries(): FinanceEntry[] {
  return Array.from({ length: 24 }, (_, index) => { const period = `2026-${String(Math.floor(index / 2) + 1).padStart(2, "0")}`; const gross = 100029 + index;
    return { id: `test-${index}`, version: 1, data: { kind: "payroll", period, beneficiaryId: index % 2 + 1, grossCents: gross, commissionCents: 10000, employerCostCents: 20000, taxCents: 3000, personalDeductionsCents: 1000, amountCents: gross + 20000, paidCents: gross + 20000, paidDate: `${period}-28`, description: index === 0 ? "=注入测试" : "测试工资", proof: index === 0 ? "@凭证测试" : "测试凭证", sourceKey: `TEST-${index}` }, workflow: { status: index % 3 === 0 ? "confirmed" : index % 3 === 1 ? "review" : "draft", createdBy: 1, lastEditedBy: 1, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" } };
  });
}
function workbook(matrix: unknown[][]): XLSX.WorkBook { const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(matrix), "工资表"); return book; }
function buffer(book: XLSX.WorkBook): ArrayBuffer { return XLSX.write(book, { type: "array", bookType: "xlsx" }); }
describe("payroll Excel safety and yearly roundtrip", () => {
  it("exports summary plus twelve real worksheets and round-trips exact cents and totals", () => {
    const records = entries(); const book = payrollWorkbook(records, employees, 2026);
    // The twelve original month sheets remain; the new audit detail sheets are appended.
    expect(book.SheetNames).toEqual(["年度汇总", ...Array.from({ length: 12 }, (_, index) => `${String(index + 1).padStart(2, "0")}月`), "其他明细", "提成来源"]);
    const reloaded = XLSX.read(buffer(book), { type: "array", cellNF: true });
    const rows = payrollReadExcel(buffer(book), employees, 2026, "2026-12"); const data = rows.map(row => payrollRowData(row, employees));
    expect(data).toHaveLength(24); expect(payrollTotals(data)).toEqual(payrollTotals(records.map(entry => entry.data)));
    data.forEach((row, index) => { const { sourceKey, ...actual } = row; const { sourceKey: originalSource, ...original } = records[index].data; expect(actual).toEqual(original); });
    expect(reloaded.Sheets["01月"].D2).toMatchObject({ t: "n", z: "0.00", v: 1000.29 });
    expect(reloaded.Sheets["01月"].M2).toMatchObject({ t: "s", v: "'@凭证测试" });
    expect(reloaded.Sheets["01月"].N2).toMatchObject({ t: "s", v: "'=注入测试" });
    expect(reloaded.Sheets["01月"].K2.v).not.toBe(reloaded.Sheets["01月"].H2.v);
    const summary = XLSX.utils.sheet_to_json<unknown[]>(reloaded.Sheets["年度汇总"], { header: 1 });
    expect(summary[13][2]).toBe(payrollTotals(records.map(entry => entry.data)).gross / 100);
    expect(summary[13][3]).toBe(payrollTotals(records.map(entry => entry.data)).net / 100);
    expect(payrollAnnual(records, 2026).reduce((sum, row) => sum + row.count, 0)).toBe(24);
  });
  it("monthly export excludes historical superseded records", () => {
    const records = entries(); const old = { ...records[0], id: "old", supersededBy: records[0].id };
    const book = payrollWorkbook([...records, old], employees, 2026, "01"); expect(book.SheetNames).toEqual(["01月", "其他明细", "提成来源"]);
    expect(payrollReadExcel(buffer(book), employees, 2026, "2026-01")).toHaveLength(2);
  });
  it("template has Chinese headers and actual employees but no synthetic salary", () => {
    const template = payrollTemplate(employees, "2026-12"); const matrix = XLSX.utils.sheet_to_json<unknown[]>(template.Sheets["工资表"], { header: 1 });
    expect(matrix[0]).toEqual(PAYROLL_HEADERS.map(header => header === "应发工资（元）" ? "固定工资（元）" : header));
    expect(matrix[1].slice(0, 6)).toEqual(["2026-12", "测试甲", 1, "", "", 480.72]);
    expect(() => payrollReadExcel(buffer(template), employees, 2026, "2026-12")).toThrow("没有已录入");
    template.Sheets["工资表"].D2 = { t: "n", v: 0 }; template.Sheets["工资表"].F2 = { t: "n", v: 0 };
    const rows = payrollReadExcel(buffer(template), employees, 2026, "2026-12"); expect(rows).toHaveLength(1); expect(rows[0].gross).toBe("0.00"); expect(rows[0].socialInsurance).toBe("0.00");
    template.Sheets["工资表"].D2 = { t: "n", v: 5000 }; template.Sheets["工资表"].E2 = { t: "n", v: 200 }; template.Sheets["工资表"].F2 = { t: "n", v: 480.72 };
    const fixedRows = payrollReadExcel(buffer(template), employees, 2026, "2026-12"); expect(fixedRows[0].gross).toBe("5200.00"); expect(fixedRows[0].socialInsurance).toBe("480.72");
  });
  it("rejects actual formulas even in ignored annual summary", () => {
    const book = payrollWorkbook(entries(), employees, 2026); book.Sheets["年度汇总"].C2 = { t: "n", v: 1, f: "SUM(1,2)" };
    expect(() => payrollReadExcel(buffer(book), employees, 2026, "2026-12")).toThrow("含公式");
  });
  it.each(["1.001", "1e2", " 1.00", "1,000", "=1+2", "-1"])("rejects non-exact amount %s", amount => {
    expect(() => payrollReadExcel(buffer(workbook([["员工", "应发工资（元）"], ["测试甲", amount]])), employees, 2026, "2026-12")).toThrow();
  });
  it("enforces Chinese headers, valid month, employee match, and duplicate employees", () => {
    expect(() => payrollParseWorkbook(workbook([["员工", "gross"], ["测试甲", 1]]), employees, 2026, "2026-12")).toThrow("表头");
    expect(() => payrollParseWorkbook(workbook([["员工", "应发工资", "月份"], ["测试甲", 1, "2025-01"]]), employees, 2026, "2026-12")).toThrow("2026");
    expect(() => payrollParseWorkbook(workbook([["员工", "员工编号", "应发工资"], ["测试甲", 2, 1]]), employees, 2026, "2026-12")).toThrow("不匹配");
    expect(() => payrollParseWorkbook(workbook([["员工", "应发工资"], ["测试甲", 1], ["测试甲", 2]]), employees, 2026, "2026-12")).toThrow("重复");
  });
  it("uses employee ID to disambiguate names", () => {
    const sameName = employees.map(employee => ({ ...employee, name: "同名测试" }));
    expect(() => payrollPaste("同名测试\t1", sameName, 2026, "2026-12")).toThrow("重名");
    expect(payrollParseWorkbook(workbook([["员工", "员工编号", "应发工资"], ["同名测试", 2, 1]]), sameName, 2026, "2026-12")[0].employeeId).toBe("2");
  });
  it("rejects 2MB+, 501 rows and total 501 across worksheets without truncation", () => {
    expect(() => payrollReadExcel(new ArrayBuffer(PAYROLL_MAX_BYTES + 1), employees, 2026, "2026-12")).toThrow("2MB");
    const manyEmployees = Array.from({ length: 501 }, (_, index) => ({ id: index + 1, name: `测试${index}`, status: "active" as const }));
    const rows = manyEmployees.map(employee => [employee.name, 1]);
    expect(() => payrollParseWorkbook(workbook([["员工", "应发工资"], ...rows]), manyEmployees, 2026, "2026-12")).toThrow("500");
    const book = workbook([["员工", "应发工资"], ...rows.slice(0, 300)]); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["员工", "应发工资"], ...rows.slice(300)]), "另一工资表");
    expect(() => payrollParseWorkbook(book, manyEmployees, 2026, "2026-12")).toThrow("全文件最多");
  });
  it("accepts 500 rows exactly", () => {
    const many = Array.from({ length: 500 }, (_, index) => ({ id: index + 1, name: `测试${index}`, status: "active" as const }));
    expect(payrollParseWorkbook(workbook([["员工", "应发工资"], ...many.map(employee => [employee.name, "0.01"])]), many, 2026, "2026-12")).toHaveLength(500);
  });
  it("validates computed net/cost but never maps personal net into paidCents", () => {
    const book = workbook([["员工", "应发工资", "个税", "实发工资", "公司承担费用", "公司成本"], ["测试甲", 100, 10, 90, 20, 120]]);
    const data = payrollRowData(payrollParseWorkbook(book, employees, 2026, "2026-12")[0], employees);
    expect(data.amountCents).toBe(12000); expect(data.paidCents).toBe(0);
    book.Sheets["工资表"].D2.v = 100; expect(() => payrollParseWorkbook(book, employees, 2026, "2026-12")).toThrow("计算不一致");
  });
  it("maps imported rows to original id/source for draft and confirmed payroll", () => {
    const records = entries(); const row = payrollPaste("测试甲\t1", employees, 2026, "2026-02")[0];
    const original = records.find(entry => entry.data.period === "2026-02" && entry.data.beneficiaryId === 1)!;
    const confirmed = records.find(entry => entry.data.period === "2026-01" && entry.data.beneficiaryId === 1)!;
    expect(payrollImportedRows([row], records, 2026)[0]).toMatchObject({ id: original.id, sourceKey: original.data.sourceKey });
    expect(payrollImportedRows([{ ...row, period: "2026-01" }], records, 2026)[0]).toMatchObject({ id: confirmed.id, sourceKey: confirmed.data.sourceKey });
  });
  it("rejects ambiguous legacy duplicates rather than overwriting the first match", () => {
    const records = entries().filter(entry => entry.data.period === "2026-02");
    const original = records[0]; const row = payrollPaste("测试甲\t1", employees, 2026, "2026-02")[0];
    expect(() => payrollImportedRows([row], [...records, { ...original, id: "duplicate" }], 2026)).toThrow("歧义覆盖");
  });
  it("reads native Excel date cells and rejects non-real or time-bearing dates", () => {
    const book = workbook([["员工", "应发工资", "公司实际支付", "支付日期"], ["测试甲", 100, 100, new Date("2026-12-14T00:00:00Z")]]);
    expect(payrollReadExcel(buffer(book), employees, 2026, "2026-12")[0].paidDate).toBe("2026-12-14");
    book.Sheets["工资表"].D2 = { t: "n", v: 60 }; expect(() => payrollParseWorkbook(book, employees, 2026, "2026-12")).toThrow();
    book.Sheets["工资表"].D2 = { t: "n", v: 45000.5 }; expect(() => payrollParseWorkbook(book, employees, 2026, "2026-12")).toThrow("时间");
    book.Workbook = { WBProps: { date1904: true } }; book.Sheets["工资表"].D2 = { t: "n", v: 0 };
    expect(payrollParseWorkbook(book, employees, 2026, "2026-12")[0].paidDate).toBe("1904-01-01");
  });
  it("supports multirow tab paste and defensive formula escaping", () => {
    const rows = payrollPaste("测试甲\t1000.29\t100\t10\t20\n测试乙\t0\t0\t0\t0", employees, 2026, "2026-12");
    expect(rows).toHaveLength(2); expect(payrollTotals(rows.map(row => payrollRowData(row, employees))).net).toBe(97029);
    for (const value of ["=SUM(1,2)", "+1", "-1", "@x", " \t=1"]) expect(payrollExcelText(value)).toBe(`'${value}`);
    expect(payrollExcelText("正常文本")).toBe("正常文本");
  });
});

const extendedOther: FinancePayrollOtherItem[] = [
  { id: "reimbursement-1", kind: "reimbursement", label: "差旅报销", amountCents: 12031, note: "@报销凭证" },
  { id: "bonus-1", kind: "bonus", label: "项目奖金", amountCents: 1029, note: "奖金审批" },
  { id: "extra-1", kind: "extra", label: "=额外工资项目", amountCents: 1, note: "+备注" },
];
const extendedSources: FinancePayrollCommissionSource[] = [
  { key: "sales:9:11", kind: "sales", enterpriseId: 9, orderId: 11, orderNo: "=SO-11", amountCents: 4001, policyVersion: "sales-v1", financialAuditId: 15 },
  { key: "procurement:10:12", kind: "procurement", enterpriseId: 10, orderId: 12, orderNo: "PO-12", amountCents: 5999, policyVersion: "@configured-v2" },
];
function extendedEntry(): FinanceEntry {
  const original = entries()[2];
  return { ...original, data: { ...original.data, amountCents: original.data.amountCents + 12031,
    payrollOtherItems: extendedOther.map(item => ({ ...item })), payrollNote: "=工资备注\n第二行", payrollCommissionSources: extendedSources.map(source => ({ ...source })) } };
}
describe("payroll Excel other details and commission snapshots", () => {
  it("round-trips exact cents, all detail kinds, notes and source snapshots through real XLSX bytes", () => {
    const entry = extendedEntry(); const book = payrollWorkbook([entry], employees, 2026);
    const [row] = payrollReadExcel(buffer(book), employees, 2026, "2026-02");
    const { sourceKey, ...actual } = payrollRowData(row, employees); const { sourceKey: originalSource, ...expected } = entry.data;
    expect(actual).toEqual(expected);
    expect(row.otherItems).toEqual(extendedOther); expect(row.note).toBe(entry.data.payrollNote); expect(row.commissionSources).toEqual(extendedSources);
    expect(payrollTotals([payrollRowData(row, employees)])).toEqual(payrollTotals([entry.data]));
    const monthly = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets["02月"], { header: 1 });
    expect(monthly[0].slice(15)).toEqual(["其他（元）", "报销（元）", "额外工资（元）", "备注", "提成来源", "应出勤（天）", "实际出勤（天）", "历史个税（元）", "固定工资（元）"]);
    expect(monthly[1].slice(15, 18)).toEqual([(12031 + 1029 + 1) / 100, 12031 / 100, (1029 + 1) / 100]);
    expect(PAYROLL_SOURCE_HEADERS).toContain("提成月份");
    const detail = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets["其他明细"], { header: 1 });
    expect(detail[0]).toEqual([...PAYROLL_OTHER_HEADERS]); expect(detail.slice(1).map(cells => cells[4])).toEqual(["报销", "奖金", "额外工资"]);
    expect(book.Sheets["其他明细"].H2).toMatchObject({ t: "s", v: "'@报销凭证" });
    expect(book.Sheets["其他明细"].F4).toMatchObject({ t: "s", v: "'=额外工资项目" });
    expect(book.Sheets["提成来源"].H2).toMatchObject({ t: "s", v: "'=SO-11" });
    expect(book.Sheets["提成来源"].K2.v).toBe(15);
    const reloaded = XLSX.read(buffer(book), { type: "array", cellNF: true });
    expect(reloaded.Sheets["其他明细"].G2).toMatchObject({ t: "n", z: "0.00", v: 120.31 });
    expect(reloaded.Sheets["提成来源"].I2).toMatchObject({ t: "n", z: "0.00", v: 40.01 });
    const matched = payrollImportedRows([row], [entry], 2026)[0];
    expect(payrollRowData(matched, employees)).toEqual(entry.data);
  });
  it("exports only selected-month details and excludes superseded source snapshots", () => {
    const entry = extendedEntry(); const historical = { ...entry, id: "historical", supersededBy: entry.id };
    const month = payrollWorkbook([entry, historical], employees, 2026, "02");
    expect(XLSX.utils.sheet_to_json<unknown[]>(month.Sheets["其他明细"], { header: 1 })).toHaveLength(4);
    expect(XLSX.utils.sheet_to_json<unknown[]>(month.Sheets["提成来源"], { header: 1 })).toHaveLength(3);
    const empty = payrollWorkbook([entry], employees, 2026, "03");
    expect(XLSX.utils.sheet_to_json<unknown[]>(empty.Sheets["其他明细"], { header: 1 })).toHaveLength(1);
  });
  it("preserves the legacy Chinese header layout and old headerless sequence for XLSX and paste", () => {
    const legacy = workbook([[...PAYROLL_HEADERS.slice(0, 15)], ["2026-12", "测试甲", 1, 1000.29, 100, 10, 20, 970.29, 30, 1030.29, 0, "", "旧凭证", "旧说明", "草稿"]]);
    const [old] = payrollReadExcel(buffer(legacy), employees, 2026, "2026-12");
    expect(old).toMatchObject({ gross: "1000.29", commission: "100.00", employer: "30.00", proof: "旧凭证", description: "旧说明" });
    expect(old.otherItems).toBeUndefined(); expect(old.note).toBeUndefined(); expect(old.commissionSources).toBeUndefined();
    const noHeader = [["测试甲", 1000.29, 100, 10, 20, 970.29, "草稿"], ["测试乙", 0, 0, 0, 0, 0, "草稿"]];
    const fromFile = payrollReadExcel(buffer(workbook(noHeader)), employees, 2026, "2026-12");
    const fromPaste = payrollPaste(noHeader.map(cells => cells.join("\t")).join("\n"), employees, 2026, "2026-12");
    expect(fromFile.map(row => payrollRowData(row, employees).grossCents)).toEqual([100029, 0]);
    expect(fromFile.map(row => row.gross)).toEqual(fromPaste.map(row => row.gross));
    expect(() => payrollPaste("测试甲\t100\t0\t0\t0\t100\t草稿\t备注", employees, 2026, "2026-12")).toThrow("2至7列");
  });
  it("accepts note/header extensions but explicitly refuses positive other summaries without type details", () => {
    expect(payrollPaste("员工\t应发工资\t其他\t备注\n测试甲\t100\t0\t逐项核对", employees, 2026, "2026-12")[0]).toMatchObject({ otherItems: [], note: "逐项核对" });
    for (const header of ["其他", "其他合计（元）", "报销", "额外工资"]) {
      expect(() => payrollPaste(`员工\t应发工资\t${header}\t备注\n测试甲\t100\t10\t不能猜类型`, employees, 2026, "2026-12")).toThrow("其他明细");
    }
    const book = payrollWorkbook([extendedEntry()], employees, 2026, "02");
    delete book.Sheets["其他明细"]; book.SheetNames = book.SheetNames.filter(name => name !== "其他明细");
    expect(() => payrollReadExcel(buffer(book), employees, 2026, "2026-02")).toThrow("其他只有汇总");
  });
  it("does not silently discard snapshots or note when importing an old-format draft", () => {
    const entry = extendedEntry();
    const legacy = payrollPaste("测试甲\t1000.31\t100\t30\t10", employees, 2026, "2026-02");
    const [matched] = payrollImportedRows(legacy, [entry], 2026);
    expect(matched).toMatchObject({ otherItems: extendedOther, note: entry.data.payrollNote, commissionSources: extendedSources });
    expect(payrollRowData(matched, employees)).toMatchObject({ payrollOtherItems: extendedOther, payrollCommissionSources: extendedSources });
    expect(() => payrollImportedRows([{ ...legacy[0], commission: "101" }], [entry], 2026)).toThrow("来源只读");
  });
  it("preserves explicit empty linked mode instead of converting it into manual commission", () => {
    const entry = extendedEntry(); entry.data = { ...entry.data, commissionCents: 0, payrollOtherItems: [], payrollCommissionSources: [], amountCents: entry.data.grossCents! + entry.data.employerCostCents! };
    const [row] = payrollReadExcel(buffer(payrollWorkbook([entry], employees, 2026, "02")), employees, 2026, "2026-02");
    expect(row.commissionSources).toEqual([]); expect(row.otherItems).toEqual([]);
    expect(payrollRowData(row, employees).payrollCommissionSources).toEqual([]);
  });
  it("round-trips explicit empty notes but leaves absent legacy notes undefined", () => {
    const entry = extendedEntry(); entry.data.payrollNote = "";
    const [row] = payrollReadExcel(buffer(payrollWorkbook([entry], employees, 2026, "02")), employees, 2026, "2026-02");
    expect(row.note).toBe(""); expect(payrollRowData(row, employees).payrollNote).toBe("");
    const [legacy] = payrollReadExcel(buffer(payrollWorkbook([entries()[2]], employees, 2026, "02")), employees, 2026, "2026-02");
    expect(legacy.note).toBeUndefined();
    const [clearNote] = payrollPaste("员工\t应发工资\t其中提成\t备注\n测试甲\t1000.31\t100\t", employees, 2026, "2026-02");
    expect(clearNote.note).toBe("");
    expect(payrollImportedRows([clearNote], [extendedEntry()], 2026)[0].note).toBe("");
  });
  it("rejects mismatched aggregates, duplicate detail identities and duplicate linked source keys", () => {
    const entry = extendedEntry();
    const mismatch = payrollWorkbook([entry], employees, 2026, "02"); mismatch.Sheets["02月"].P2.v = 999;
    expect(() => payrollParseWorkbook(mismatch, employees, 2026, "2026-02")).toThrow("其他明细计算不一致");
    const wrongNet = payrollWorkbook([entry], employees, 2026, "02"); wrongNet.Sheets["02月"].H2.v = 1;
    expect(() => payrollParseWorkbook(wrongNet, employees, 2026, "2026-02")).toThrow("计算不一致");
    const duplicateOther = payrollWorkbook([entry], employees, 2026, "02"); duplicateOther.Sheets["其他明细"].D3.v = extendedOther[0].id;
    expect(() => payrollParseWorkbook(duplicateOther, employees, 2026, "2026-02")).toThrow("编号不能重复");
    const duplicateSource = payrollWorkbook([entry], employees, 2026, "02"); duplicateSource.Sheets["提成来源"].D3.v = extendedSources[0].key;
    expect(() => payrollParseWorkbook(duplicateSource, employees, 2026, "2026-02")).toThrow("key不能重复");
    const badCommission = payrollWorkbook([entry], employees, 2026, "02"); badCommission.Sheets["02月"].E2.v = 200;
    expect(() => payrollParseWorkbook(badCommission, employees, 2026, "2026-02")).toThrow("关联来源合计");
  });
  it("rejects unknown item kinds, orphan details, formulas, decimals and excessive notes in detail sheets", () => {
    const entry = extendedEntry();
    const unknownKind = payrollWorkbook([entry], employees, 2026, "02"); unknownKind.Sheets["其他明细"].E2.v = "其他";
    expect(() => payrollParseWorkbook(unknownKind, employees, 2026, "2026-02")).toThrow("类型须明确");
    const orphan = payrollWorkbook([entry], employees, 2026, "02"); orphan.Sheets["其他明细"].A2.v = "2026-03"; orphan.Sheets["02月"].P2.v = (1029 + 1) / 100; orphan.Sheets["02月"].Q2.v = 0; delete orphan.Sheets["02月"].H2; delete orphan.Sheets["02月"].J2;
    expect(() => payrollParseWorkbook(orphan, employees, 2026, "2026-02")).toThrow("没有对应");
    const formula = payrollWorkbook([entry], employees, 2026, "02"); formula.Sheets["其他明细"].G2 = { t: "n", v: 10, f: "SUM(1,9)" };
    expect(() => payrollReadExcel(buffer(formula), employees, 2026, "2026-02")).toThrow("含公式");
    const sourceFormula = payrollWorkbook([entry], employees, 2026, "02"); sourceFormula.Sheets["提成来源"].I2 = { t: "n", v: 10, f: "SUM(1,9)" };
    expect(() => payrollReadExcel(buffer(sourceFormula), employees, 2026, "2026-02")).toThrow("含公式");
    const decimal = payrollWorkbook([entry], employees, 2026, "02"); decimal.Sheets["其他明细"].G2.v = 0.001;
    expect(() => payrollParseWorkbook(decimal, employees, 2026, "2026-02")).toThrow("两位小数");
    const tooLong = payrollWorkbook([entry], employees, 2026, "02"); tooLong.Sheets["其他明细"].H2.v = "a".repeat(2001);
    expect(() => payrollParseWorkbook(tooLong, employees, 2026, "2026-02")).toThrow();
  });
  it("accepts one hundred other items exactly and rejects the hundred-and-first without truncation", () => {
    const entry = extendedEntry();
    entry.data = { ...entry.data, payrollOtherItems: Array.from({ length: 100 }, (_, i) => ({ id: `item-${i}`, kind: "extra", label: "额外工资", amountCents: 1, note: "" })), amountCents: entry.data.grossCents! + entry.data.employerCostCents! };
    const book = payrollWorkbook([entry], employees, 2026, "02");
    expect(payrollReadExcel(buffer(book), employees, 2026, "2026-02")[0].otherItems).toHaveLength(100);
    const data = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets["其他明细"], { header: 1 });
    data.push([...data[1].slice(0, 3), "item-100", ...data[1].slice(4)]);
    book.Sheets["其他明细"] = XLSX.utils.aoa_to_sheet(data);
    expect(() => payrollParseWorkbook(book, employees, 2026, "2026-02")).toThrow("最多100项");
    expect(PAYROLL_SOURCE_HEADERS).toContain("政策版本");
  });
  it("round-trips attendance days and standard base salary through XLSX and rejects actual > expected", () => {
    const entry = extendedEntry();
    // base fixed 6000, 20.5/21 => prorated 5857.14; commission 100.00; taxable other 10.30 => gross 5967.44; employer 200; reimbursement 120.31 => amount 6287.75
    entry.data = {
      ...entry.data,
      baseFixedSalaryCents: 600000,
      expectedWorkDaysHundredths: 2100,
      actualWorkDaysHundredths: 2050,
      grossCents: 596744,
      amountCents: 596744 + 20000 + 12031,
    };
    const book = payrollWorkbook([entry], employees, 2026, "02");
    const [row] = payrollReadExcel(buffer(book), employees, 2026, "2026-02");
    expect(row.expectedWorkDays).toBe("21");
    expect(row.actualWorkDays).toBe("20.5");
    const { sourceKey: _s1, ...actual } = payrollRowData(row, employees);
    const { sourceKey: _s2, ...expected } = entry.data;
    expect(actual).toEqual(expected);
    expect(() => payrollPaste("员工\t固定工资\t应出勤\t实出勤\n测试甲\t6000\t21\t22", employees, 2026, "2026-02")).toThrow("不能超过应出勤");
    const [pasted] = payrollPaste("员工\t固定工资\t应出勤\t实出勤\n测试甲\t6000\t21\t20.5", employees, 2026, "2026-02");
    expect(payrollRowData(pasted, employees)).toMatchObject({
      baseFixedSalaryCents: 600000,
      expectedWorkDaysHundredths: 2100,
      actualWorkDaysHundredths: 2050,
      grossCents: 585714,
    });
  });
});
