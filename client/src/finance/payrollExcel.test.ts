import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import type { FinanceEntry, FinanceEmployee } from "@shared/financeEquity";
import { payrollAnnual, payrollRowData, payrollTotals, PAYROLL_MAX_BYTES } from "./payroll";
import { PAYROLL_HEADERS, payrollExcelText, payrollImportedRows, payrollParseWorkbook, payrollPaste, payrollReadExcel, payrollTemplate, payrollWorkbook } from "./payrollExcel";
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
    expect(book.SheetNames).toEqual(["年度汇总", ...Array.from({ length: 12 }, (_, index) => `${String(index + 1).padStart(2, "0")}月`)]);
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
    const book = payrollWorkbook([...records, old], employees, 2026, "01"); expect(book.SheetNames).toEqual(["01月"]);
    expect(payrollReadExcel(buffer(book), employees, 2026, "2026-01")).toHaveLength(2);
  });
  it("template has Chinese headers and actual employees but no synthetic salary", () => {
    const template = payrollTemplate(employees, "2026-12"); const matrix = XLSX.utils.sheet_to_json<unknown[]>(template.Sheets["工资表"], { header: 1 });
    expect(matrix[0]).toEqual([...PAYROLL_HEADERS]); expect(matrix[1].slice(0, 4)).toEqual(["2026-12", "测试甲", 1, ""]);
    expect(() => payrollReadExcel(buffer(template), employees, 2026, "2026-12")).toThrow("没有已录入");
    template.Sheets["工资表"].D2 = { t: "n", v: 0 };
    const rows = payrollReadExcel(buffer(template), employees, 2026, "2026-12"); expect(rows).toHaveLength(1); expect(rows[0].gross).toBe("0.00");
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
  it("maps imported drafts to original id/source and refuses confirmed/review replacement", () => {
    const records = entries(); const row = payrollPaste("测试甲\t1", employees, 2026, "2026-02")[0];
    const original = records.find(entry => entry.data.period === "2026-02" && entry.data.beneficiaryId === 1)!;
    expect(payrollImportedRows([row], records, 2026)[0]).toMatchObject({ id: original.id, sourceKey: original.data.sourceKey });
    expect(() => payrollImportedRows([{ ...row, period: "2026-01" }], records, 2026)).toThrow("更正流程");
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
