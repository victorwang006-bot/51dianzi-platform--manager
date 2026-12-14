import * as XLSX from "xlsx";
import type { FinanceEmployee, FinanceEntry, FinanceEntryInput } from "@shared/financeEquity";
import { centsInput, moneyInputToCents } from "./input";
import { activePayroll, newPayrollRow, payrollAnnual, payrollNet, payrollRowData, payrollTotals, PAYROLL_MAX_BYTES, PAYROLL_MAX_ROWS, type PayrollRow } from "./payroll";

export const PAYROLL_HEADERS = ["月份", "员工", "员工编号", "应发工资（元）", "其中提成（元）", "个税（元）", "个人扣款（元）", "实发工资（元）", "公司承担费用（元）", "公司成本（元）", "公司实际支付（元）", "支付日期", "凭证", "说明", "状态"] as const;
const MONEY_HEADERS = new Set<string>(PAYROLL_HEADERS.filter(header => header.endsWith("（元）")));
const REQUIRED = ["员工", "应发工资（元）"];
const normalizeHeader = (value: string) => value.trim().replace(/\(元\)/g, "（元）").replace(/^(应发工资|其中提成|个税|个人扣款|实发工资|公司承担费用|公司成本|公司实际支付)$/, "$1（元）");
/** Force strings into text cells and escape leading spreadsheet formula operators. */
export function payrollExcelText(value: string): string { return /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? `'${value}` : value; }
const importedText = (value: unknown) => {
  const text = value == null ? "" : String(value);
  return /^'[\s\u0000-\u001f]*[=+\-@]/.test(text) ? text.slice(1) : text;
};
function sheet(rows: (string | number)[][], headers: readonly string[]): XLSX.WorkSheet {
  const safe = [headers.map(payrollExcelText), ...rows.map(row => row.map(value => typeof value === "string" ? payrollExcelText(value) : value))];
  const ws = XLSX.utils.aoa_to_sheet(safe);
  for (let r = 1; r < safe.length; r++) for (let c = 0; c < headers.length; c++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
    if (cell?.t === "n" && MONEY_HEADERS.has(headers[c])) cell.z = "0.00";
  }
  ws["!cols"] = headers.map(header => ({ wch: header === "凭证" || header === "说明" ? 28 : 18 }));
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: safe.length - 1, c: headers.length - 1 } }) };
  return ws;
}
const statusLabel = { draft: "草稿", review: "待复核", confirmed: "已确认" } as const;
function recordCells(entry: FinanceEntry, employees: readonly FinanceEmployee[]): (string | number)[] {
  const data = entry.data;
  return [data.period, employees.find(item => item.id === data.beneficiaryId)?.name ?? String(data.beneficiaryId ?? ""), data.beneficiaryId ?? "",
    (data.grossCents ?? 0) / 100, (data.commissionCents ?? 0) / 100, (data.taxCents ?? 0) / 100, (data.personalDeductionsCents ?? 0) / 100, payrollNet(data) / 100,
    (data.employerCostCents ?? 0) / 100, data.amountCents / 100, data.paidCents / 100, data.paidDate ?? "", data.proof, data.description, statusLabel[entry.workflow.status]];
}
export function payrollWorkbook(entries: readonly FinanceEntry[], employees: readonly FinanceEmployee[], year: number, month?: string): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new(); const active = activePayroll(entries, year);
  if (month !== undefined) {
    XLSX.utils.book_append_sheet(workbook, sheet(active.filter(entry => entry.data.period === `${year}-${month}`).map(entry => recordCells(entry, employees)), PAYROLL_HEADERS), `${month}月`);
  } else {
    const headers = ["月份", "人数", "应发工资（元）", "实发工资（元）", "公司成本（元）", "公司实际支付（元）", "已确认", "待复核", "草稿"];
    const annual = payrollAnnual(entries, year);
    const rows: (string | number)[][] = annual.map(row => [row.period, row.count, row.gross / 100, row.net / 100, row.cost / 100, row.paid / 100, row.confirmed, row.review, row.draft]);
    const total = payrollTotals(active.map(entry => entry.data));
    rows.push(["年度合计", annual.reduce((sum, row) => sum + row.count, 0), total.gross / 100, total.net / 100, total.cost / 100, total.paid / 100,
      annual.reduce((sum, row) => sum + row.confirmed, 0), annual.reduce((sum, row) => sum + row.review, 0), annual.reduce((sum, row) => sum + row.draft, 0)]);
    XLSX.utils.book_append_sheet(workbook, sheet(rows, headers), "年度汇总");
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      XLSX.utils.book_append_sheet(workbook, sheet(active.filter(entry => entry.data.period === `${year}-${mm}`).map(entry => recordCells(entry, employees)), PAYROLL_HEADERS), `${mm}月`);
    }
  }
  return workbook;
}
export function payrollTemplate(employees: readonly FinanceEmployee[], period: string): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet(employees.map(employee => [period, employee.name, employee.id, "", "", "", "", "", "", "", "", "", "", "", ""]), PAYROLL_HEADERS), "工资表");
  return workbook;
}
function decimalCell(value: unknown, label: string, optional = false): string {
  if (value === undefined || value === null || value === "") {
    if (optional) return "0";
    throw new Error(`${label}尚未录入`);
  }
  if (typeof value !== "string" && typeof value !== "number") throw new Error(`${label}须为人民币数字`);
  const text = String(value);
  try { return centsInput(moneyInputToCents(text)); } catch (error) { throw new Error(`${label}：${error instanceof Error ? error.message : "金额无效"}`); }
}
function excelDate(value: unknown, date1904: boolean): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.valueOf())) throw new Error("Excel支付日期无效");
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value)) throw new Error("支付日期不能包含时间或小数");
    const date = XLSX.SSF.parse_date_code(value, { date1904 });
    if (!date) throw new Error("Excel支付日期无效");
    return `${String(date.y).padStart(4, "0")}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
  }
  return importedText(value);
}
function parseMatrix(matrix: unknown[][], employees: readonly FinanceEmployee[], year: number, period: string, label: string, date1904 = false): PayrollRow[] {
  if (!matrix.length) throw new Error(`${label}缺少中文表头`);
  const headers = matrix[0].map(value => normalizeHeader(String(value ?? "")));
  if (headers.some(header => !PAYROLL_HEADERS.includes(header as typeof PAYROLL_HEADERS[number])) || new Set(headers).size !== headers.length || REQUIRED.some(header => !headers.includes(header))) throw new Error(`${label}表头须包含员工、应发工资（元），不能有重复或未知列`);
  const rows: PayrollRow[] = [];
  for (let index = 1; index < matrix.length; index++) {
    const cells = matrix[index]; if (cells.every(value => value == null || value === "")) continue;
    const value = (header: string) => cells[headers.indexOf(header)];
    // Blank employee-template rows are not zero salaries and are not imported.
    if ((value("应发工资（元）") == null || value("应发工资（元）") === "") && [...MONEY_HEADERS].every(header => value(header) == null || value(header) === "")) continue;
    const location = `${label}第${index + 1}行`;
    const name = importedText(value("员工")); const rawId = value("员工编号");
    const matches = rawId !== undefined && rawId !== "" ? employees.filter(employee => String(employee.id) === String(rawId)) : employees.filter(employee => employee.name === name);
    if (matches.length !== 1 || (name && matches[0].name !== name)) throw new Error(`${location}员工不存在、重名或编号与姓名不匹配，请核对员工编号`);
    const rowPeriod = importedText(value("月份")) || period;
    if (!new RegExp(`^${year}-(0[1-9]|1[0-2])$`).test(rowPeriod)) throw new Error(`${location}月份须属于${year}年`);
    const row = newPayrollRow(rowPeriod, String(matches[0].id));
    row.gross = decimalCell(value("应发工资（元）"), `${location}应发工资`);
    row.commission = decimalCell(value("其中提成（元）"), `${location}提成`, true);
    row.tax = decimalCell(value("个税（元）"), `${location}个税`, true);
    row.personal = decimalCell(value("个人扣款（元）"), `${location}个人扣款`, true);
    row.employer = decimalCell(value("公司承担费用（元）"), `${location}公司承担费用`, true);
    row.paid = decimalCell(value("公司实际支付（元）"), `${location}公司实际支付`, true);
    row.paidDate = excelDate(value("支付日期"), date1904); row.proof = importedText(value("凭证")) || "未归档";
    row.description = importedText(value("说明")) || `${rowPeriod}工资`;
    const data = payrollRowData(row, employees);
    for (const [header, expected] of [["实发工资（元）", payrollNet(data)], ["公司成本（元）", data.amountCents]] as const) {
      if (value(header) != null && value(header) !== "" && moneyInputToCents(decimalCell(value(header), `${location}${header}`)) !== expected) throw new Error(`${location}${header}与工资明细计算不一致`);
    }
    rows.push(row);
    if (rows.length > PAYROLL_MAX_ROWS) throw new Error("Excel最多导入500行，不可截断");
  }
  return rows;
}
export function payrollParseWorkbook(workbook: XLSX.WorkBook, employees: readonly FinanceEmployee[], year: number, period: string): PayrollRow[] {
  const rows: PayrollRow[] = [];
  for (const name of workbook.SheetNames) {
    const ws = workbook.Sheets[name];
    for (const [address, cell] of Object.entries(ws)) if (!address.startsWith("!") && cell && typeof cell === "object" && "f" in cell && cell.f != null) throw new Error(`${name}含公式，工资导入拒绝公式，请粘贴为数值`);
    if (name === "年度汇总") continue;
    const range = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : undefined;
    if (range && (range.e.r > PAYROLL_MAX_ROWS || range.e.c >= PAYROLL_HEADERS.length)) throw new Error("Excel每表最多500行，且不得包含额外列");
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: "", blankrows: false });
    rows.push(...parseMatrix(matrix, employees, year, period, name, workbook.Workbook?.WBProps?.date1904 === true));
    if (rows.length > PAYROLL_MAX_ROWS) throw new Error("Excel全文件最多导入500行，不可截断");
  }
  const pairs = new Set<string>();
  for (const row of rows) { const pair = `${row.period}:${row.employeeId}`; if (pairs.has(pair)) throw new Error(`${row.period}同一员工不能重复导入`); pairs.add(pair); }
  if (!rows.length) throw new Error("文件没有已录入的工资；空白工资不会按0保存");
  return rows;
}
export function payrollReadExcel(buffer: ArrayBuffer, employees: readonly FinanceEmployee[], year: number, period: string): PayrollRow[] {
  if (buffer.byteLength > PAYROLL_MAX_BYTES) throw new Error("Excel文件不得超过2MB");
  return payrollParseWorkbook(XLSX.read(buffer, { type: "array", cellFormula: true, cellDates: false }), employees, year, period);
}
export function payrollPaste(text: string, employees: readonly FinanceEmployee[], year: number, period: string): PayrollRow[] {
  if (new TextEncoder().encode(text).byteLength > PAYROLL_MAX_BYTES) throw new Error("粘贴内容不得超过2MB");
  const matrix = text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").map(line => line.split("\t"));
  if (matrix.length > PAYROLL_MAX_ROWS + 1) throw new Error("粘贴最多500行");
  if (!matrix[0]?.some(cell => normalizeHeader(cell) === "员工")) {
    if (matrix.some(row => row.length < 2 || row.length > 7)) throw new Error("无表头粘贴按员工、应发工资、其中提成、个税、个人扣款、实发工资、状态排列（2至7列）");
    const length = Math.max(...matrix.map(row => row.length));
    matrix.unshift(["员工", "应发工资（元）", "其中提成（元）", "个税（元）", "个人扣款（元）", "实发工资（元）", "状态"].slice(0, length));
  }
  const rows = parseMatrix(matrix, employees, year, period, "粘贴");
  const pairs = new Set<string>();
  for (const row of rows) { const pair = `${row.period}:${row.employeeId}`; if (pairs.has(pair)) throw new Error("粘贴含同月重复员工"); pairs.add(pair); }
  if (!rows.length) throw new Error("粘贴内容没有已录入工资");
  return rows;
}
export function payrollImportedRows(rows: readonly PayrollRow[], entries: readonly FinanceEntry[], year: number): PayrollRow[] {
  const active = activePayroll(entries, year);
  return rows.map(row => {
    const matches = active.filter(entry => entry.data.period === row.period && String(entry.data.beneficiaryId) === row.employeeId);
    if (matches.length > 1) throw new Error(`${row.period}员工存在多条历史活动工资，请在月表核对并编辑草稿，不能通过导入歧义覆盖`);
    const existing = matches[0];
    if (!existing) return row;
    if (existing.workflow.status !== "draft") throw new Error(`${row.period}员工工资已确认或待复核，不能通过导入覆盖，请走更正流程`);
    return { ...row, key: existing.id, id: existing.id, sourceKey: existing.data.sourceKey };
  });
}
export function payrollDownload(workbook: XLSX.WorkBook, name: string): void { XLSX.writeFile(workbook, name, { bookType: "xlsx", compression: true }); }
