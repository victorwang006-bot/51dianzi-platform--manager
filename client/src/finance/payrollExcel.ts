import * as XLSX from "xlsx";
import { financePayrollOtherItemSchema, financePayrollCommissionSourceSchema, type FinanceEmployee, type FinanceEntry, type FinancePayrollOtherItem, type FinancePayrollCommissionSource } from "@shared/financeEquity";
import { centsInput, moneyInputToCents } from "./input";
import { activePayroll, newPayrollRow, payrollAnnual, payrollNet, payrollOtherTotal, payrollReimbursement, payrollTaxableOther, payrollRowData, payrollTotals, PAYROLL_MAX_BYTES, PAYROLL_MAX_ROWS, type PayrollRow } from "./payroll";

// Keep the original fifteen columns in place. Headerless input always uses the old seven-column order.
export const PAYROLL_HEADERS = ["月份", "员工", "员工编号", "应发工资（元）", "其中提成（元）", "个税（元）", "个人扣款（元）", "实发工资（元）", "公司承担费用（元）", "公司成本（元）", "公司实际支付（元）", "支付日期", "凭证", "说明", "状态", "其他（元）", "报销（元）", "额外工资（元）", "备注", "提成来源"] as const;
export const PAYROLL_OTHER_HEADERS = ["月份", "员工", "员工编号", "明细编号", "类型", "项目", "金额（元）", "备注"] as const;
export const PAYROLL_SOURCE_HEADERS = ["月份", "员工", "员工编号", "来源键", "来源类型", "企业编号", "订单编号", "订单号", "提成（元）", "政策版本", "财务审核编号"] as const;
const LEGACY_PASTE_HEADERS = ["员工", "应发工资（元）", "其中提成（元）", "个税（元）", "个人扣款（元）", "实发工资（元）", "状态"];
const MONEY_HEADERS = new Set<string>(PAYROLL_HEADERS.filter(header => header.endsWith("（元）")));
const REQUIRED = ["员工", "应发工资（元）"];
const otherLabels = { reimbursement: "报销", bonus: "奖金", extra: "额外工资" } as const;
const sourceLabels = { sales: "销售", procurement: "采购" } as const;
const normalizeHeader = (value: string) => value.trim().replace(/\(元\)/g, "（元）").replace(/^其他合计(?:（元）)?$/, "其他（元）").replace(/^(应发工资|其中提成|个税|个人扣款|实发工资|公司承担费用|公司成本|公司实际支付|其他|报销|额外工资)$/, "$1（元）");
/** Force strings into text cells and escape leading spreadsheet formula operators. */
export function payrollExcelText(value: string): string { return /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? `'${value}` : value; }
const importedText = (value: unknown) => {
  const text = value == null ? "" : String(value);
  return /^'[\s\u0000-\u001f]*[=+\-@]/.test(text) ? text.slice(1) : text;
};
const blank = (value: unknown) => value == null || value === "";
type ExcelValue = string | number | undefined;
function sheet(rows: ExcelValue[][], headers: readonly string[]): XLSX.WorkSheet {
  const safe = [headers.map(payrollExcelText), ...rows.map(row => row.map(value => typeof value === "string" ? payrollExcelText(value) : value))];
  const ws = XLSX.utils.aoa_to_sheet(safe);
  for (let r = 1; r < safe.length; r++) for (let c = 0; c < headers.length; c++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
    if (cell?.t === "n" && headers[c].endsWith("（元）")) cell.z = "0.00";
  }
  ws["!cols"] = headers.map(header => ({ wch: header === "凭证" || header === "说明" || header === "备注" ? 28 : 18 }));
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: safe.length - 1, c: headers.length - 1 } }) };
  return ws;
}
const statusLabel = { draft: "草稿", review: "待复核", confirmed: "已确认" } as const;
const employeeName = (entry: FinanceEntry, employees: readonly FinanceEmployee[]) => employees.find(item => item.id === entry.data.beneficiaryId)?.name ?? String(entry.data.beneficiaryId ?? "");
function recordCells(entry: FinanceEntry, employees: readonly FinanceEmployee[]): ExcelValue[] {
  const data = entry.data;
  return [data.period, employeeName(entry, employees), data.beneficiaryId ?? "",
    (data.grossCents ?? 0) / 100, (data.commissionCents ?? 0) / 100, (data.taxCents ?? 0) / 100, (data.personalDeductionsCents ?? 0) / 100, payrollNet(data) / 100,
    (data.employerCostCents ?? 0) / 100, data.amountCents / 100, (data.paidCents ?? 0) / 100, data.paidDate ?? "", data.proof, data.description, statusLabel[entry.workflow.status],
    data.payrollOtherItems !== undefined ? payrollOtherTotal(data.payrollOtherItems) / 100 : "",
    data.payrollOtherItems !== undefined ? payrollReimbursement(data.payrollOtherItems) / 100 : "",
    data.payrollOtherItems !== undefined ? payrollTaxableOther(data.payrollOtherItems) / 100 : "",
    data.payrollNote, data.payrollCommissionSources !== undefined ? "关联" : ""];
}
function appendDetails(workbook: XLSX.WorkBook, entries: readonly FinanceEntry[], employees: readonly FinanceEmployee[]): void {
  const other: (string | number)[][] = []; const sources: (string | number)[][] = [];
  for (const entry of entries) {
    const prefix = [entry.data.period, employeeName(entry, employees), entry.data.beneficiaryId ?? ""];
    for (const item of entry.data.payrollOtherItems ?? []) other.push([...prefix, item.id, otherLabels[item.kind], item.label, item.amountCents / 100, item.note]);
    for (const source of entry.data.payrollCommissionSources ?? []) sources.push([...prefix, source.key, sourceLabels[source.kind], source.enterpriseId, source.orderId, source.orderNo, source.amountCents / 100, source.policyVersion, source.financialAuditId ?? ""]);
  }
  XLSX.utils.book_append_sheet(workbook, sheet(other, PAYROLL_OTHER_HEADERS), "其他明细");
  XLSX.utils.book_append_sheet(workbook, sheet(sources, PAYROLL_SOURCE_HEADERS), "提成来源");
}
export function payrollWorkbook(entries: readonly FinanceEntry[], employees: readonly FinanceEmployee[], year: number, month?: string): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new(); const active = activePayroll(entries, year);
  const selected = month === undefined ? active : active.filter(entry => entry.data.period === `${year}-${month}`);
  if (month !== undefined) {
    XLSX.utils.book_append_sheet(workbook, sheet(selected.map(entry => recordCells(entry, employees)), PAYROLL_HEADERS), `${month}月`);
  } else {
    const headers = ["月份", "人数", "应发工资（元）", "实发工资（元）", "公司成本（元）", "公司实际支付（元）", "已确认", "待复核", "草稿", "其他（元）", "报销（元）", "额外工资（元）"];
    const annual = payrollAnnual(entries, year);
    const rows: (string | number)[][] = annual.map(row => [row.period, row.count, row.gross / 100, row.net / 100, row.cost / 100, row.paid / 100, row.confirmed, row.review, row.draft, row.other / 100, row.reimbursement / 100, (row.other - row.reimbursement) / 100]);
    const total = payrollTotals(active.map(entry => entry.data));
    rows.push(["年度合计", annual.reduce((sum, row) => sum + row.count, 0), total.gross / 100, total.net / 100, total.cost / 100, total.paid / 100,
      annual.reduce((sum, row) => sum + row.confirmed, 0), annual.reduce((sum, row) => sum + row.review, 0), annual.reduce((sum, row) => sum + row.draft, 0), total.other / 100, total.reimbursement / 100, (total.other - total.reimbursement) / 100]);
    XLSX.utils.book_append_sheet(workbook, sheet(rows, headers), "年度汇总");
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      XLSX.utils.book_append_sheet(workbook, sheet(active.filter(entry => entry.data.period === `${year}-${mm}`).map(entry => recordCells(entry, employees)), PAYROLL_HEADERS), `${mm}月`);
    }
  }
  appendDetails(workbook, selected, employees);
  return workbook;
}
export function payrollTemplate(employees: readonly FinanceEmployee[], period: string): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet(employees.map(employee => [period, employee.name, employee.id, ...Array<string>(PAYROLL_HEADERS.length - 3).fill("")]), PAYROLL_HEADERS), "工资表");
  appendDetails(workbook, [], employees);
  return workbook;
}
function decimalCell(value: unknown, label: string, optional = false): string {
  if (blank(value)) {
    if (optional) return "0";
    throw new Error(`${label}尚未录入`);
  }
  if (typeof value !== "string" && typeof value !== "number") throw new Error(`${label}须为人民币数字`);
  try { return centsInput(moneyInputToCents(String(value))); } catch (error) { throw new Error(`${label}：${error instanceof Error ? error.message : "金额无效"}`); }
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
function matchEmployee(nameValue: unknown, idValue: unknown, employees: readonly FinanceEmployee[], location: string): FinanceEmployee {
  const name = importedText(nameValue);
  const matches = !blank(idValue) ? employees.filter(employee => String(employee.id) === String(idValue)) : employees.filter(employee => employee.name === name);
  if (matches.length !== 1 || (name && matches[0].name !== name)) throw new Error(`${location}员工不存在、重名或编号与姓名不匹配，请核对员工编号`);
  return matches[0];
}
function validPeriod(value: unknown, fallback: string, year: number, location: string): string {
  const result = importedText(value) || fallback;
  if (!new RegExp(`^${year}-(0[1-9]|1[0-2])$`).test(result)) throw new Error(`${location}月份须属于${year}年`);
  return result;
}
type Details = { other: Map<string, FinancePayrollOtherItem[]>; sources: Map<string, FinancePayrollCommissionSource[]> };
const emptyDetails = (): Details => ({ other: new Map(), sources: new Map() });
function matrixWithHeaders(matrix: unknown[][]): unknown[][] {
  if (!matrix.length || matrix[0].some(cell => normalizeHeader(String(cell ?? "")) === "员工")) return matrix;
  if (matrix.some(row => row.length < 2 || row.length > 7)) throw new Error("无表头粘贴按员工、应发工资、其中提成、个税、个人扣款、实发工资、状态排列（2至7列）");
  return [LEGACY_PASTE_HEADERS.slice(0, Math.max(...matrix.map(row => row.length))), ...matrix];
}
function parseMatrix(matrix: unknown[][], employees: readonly FinanceEmployee[], year: number, period: string, label: string, date1904 = false, details = emptyDetails(), explicitNotes: ReadonlySet<number> = new Set()): PayrollRow[] {
  if (!matrix.length) throw new Error(`${label}缺少中文表头`);
  const headers = matrix[0].map(value => normalizeHeader(String(value ?? "")));
  if (headers.some(header => !PAYROLL_HEADERS.includes(header as typeof PAYROLL_HEADERS[number])) || new Set(headers).size !== headers.length || REQUIRED.some(header => !headers.includes(header))) throw new Error(`${label}表头须包含员工、应发工资（元），不能有重复或未知列`);
  const rows: PayrollRow[] = [];
  for (let index = 1; index < matrix.length; index++) {
    const cells = matrix[index]; if (cells.every(blank)) continue;
    if (cells.slice(headers.length).some(value => !blank(value))) throw new Error(`${label}存在表头以外的额外列`);
    const value = (header: string) => cells[headers.indexOf(header)];
    // Blank employee-template rows are not zero salaries and are not imported.
    if (blank(value("应发工资（元）")) && [...MONEY_HEADERS].every(header => blank(value(header)))) continue;
    const location = `${label}第${index + 1}行`;
    const employee = matchEmployee(value("员工"), value("员工编号"), employees, location);
    const rowPeriod = validPeriod(value("月份"), period, year, location);
    const row = newPayrollRow(rowPeriod, String(employee.id)); const pair = `${rowPeriod}:${employee.id}`;
    row.gross = decimalCell(value("应发工资（元）"), `${location}应发工资`);
    row.commission = decimalCell(value("其中提成（元）"), `${location}提成`, true);
    row.tax = decimalCell(value("个税（元）"), `${location}个税`, true);
    row.personal = decimalCell(value("个人扣款（元）"), `${location}个人扣款`, true);
    row.employer = decimalCell(value("公司承担费用（元）"), `${location}公司承担费用`, true);
    row.paid = decimalCell(value("公司实际支付（元）"), `${location}公司实际支付`, true);
    row.paidDate = excelDate(value("支付日期"), date1904); row.proof = importedText(value("凭证")) || "未归档";
    row.description = importedText(value("说明")) || `${rowPeriod}工资`;
    if (!blank(value("备注")) || explicitNotes.has(index)) row.note = importedText(value("备注"));
    const other = details.other.get(pair);
    if (other !== undefined) row.otherItems = other.map(item => ({ ...item }));
    for (const [header, getter] of [["其他（元）", payrollOtherTotal], ["报销（元）", payrollReimbursement], ["额外工资（元）", payrollTaxableOther]] as const) {
      if (blank(value(header))) continue;
      const amount = moneyInputToCents(decimalCell(value(header), `${location}${header}`));
      if (other === undefined && amount !== 0) throw new Error(`${location}其他只有汇总不能判断报销或额外工资，请导入“其他明细”sheet或在工资详情中逐项录入`);
      if (amount !== getter(other)) throw new Error(`${location}${header}与其他明细计算不一致`);
      if (row.otherItems === undefined) row.otherItems = [];
    }
    const sourceMode = importedText(value("提成来源"));
    if (sourceMode && sourceMode !== "关联" && sourceMode !== "手工") throw new Error(`${location}提成来源须为关联或手工`);
    const sources = details.sources.get(pair);
    if (sources !== undefined && sourceMode === "手工") throw new Error(`${location}存在关联提成来源，不能标为手工`);
    if (sources !== undefined || sourceMode === "关联") {
      row.commissionSources = (sources ?? []).map(source => ({ ...source }));
      if (blank(value("其中提成（元）"))) row.commission = centsInput(row.commissionSources.reduce((sum, source) => sum + source.amountCents, 0));
    }
    const data = payrollRowData(row, employees);
    for (const [header, expected] of [["实发工资（元）", payrollNet(data)], ["公司成本（元）", data.amountCents]] as const) {
      if (!blank(value(header)) && moneyInputToCents(decimalCell(value(header), `${location}${header}`)) !== expected) throw new Error(`${location}${header}与工资明细计算不一致`);
    }
    rows.push(row);
    if (rows.length > PAYROLL_MAX_ROWS) throw new Error("Excel最多导入500行，不可截断");
  }
  return rows;
}
function integerCell(value: unknown, label: string): number {
  if ((typeof value !== "number" && typeof value !== "string") || !/^[1-9]\d*$/.test(String(value))) throw new Error(`${label}须为正整数编号`);
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${label}超出整数范围`);
  return number;
}
function parseDetails(matrix: unknown[][], name: "其他明细" | "提成来源", employees: readonly FinanceEmployee[], year: number, period: string, details: Details): void {
  const allowed: readonly string[] = name === "其他明细" ? PAYROLL_OTHER_HEADERS : PAYROLL_SOURCE_HEADERS;
  const headers = (matrix[0] ?? []).map(value => String(value ?? "").trim().replace(/\(元\)/g, "（元）"));
  const required = allowed.filter(header => header !== "员工编号" && header !== "备注" && header !== "财务审核编号");
  if (!headers.length || headers.some(header => !allowed.includes(header)) || new Set(headers).size !== headers.length || required.some(header => !headers.includes(header))) throw new Error(`${name}表头不完整或有重复/未知列`);
  for (let index = 1; index < matrix.length; index++) {
    const cells = matrix[index]; if (cells.every(blank)) continue;
    const location = `${name}第${index + 1}行`;
    if (cells.slice(headers.length).some(value => !blank(value))) throw new Error(`${location}存在表头以外的额外列`);
    const value = (header: string) => cells[headers.indexOf(header)];
    const employee = matchEmployee(value("员工"), value("员工编号"), employees, location);
    const rowPeriod = validPeriod(value("月份"), period, year, location); const pair = `${rowPeriod}:${employee.id}`;
    if (name === "其他明细") {
      const kindLabel = importedText(value("类型"));
      const kind = (Object.keys(otherLabels) as Array<keyof typeof otherLabels>).find(key => key === kindLabel || otherLabels[key] === kindLabel);
      if (!kind) throw new Error(`${location}类型须明确为报销、奖金或额外工资，不能仅填其他汇总`);
      const parsed = financePayrollOtherItemSchema.safeParse({ id: importedText(value("明细编号")), kind, label: importedText(value("项目")), amountCents: moneyInputToCents(decimalCell(value("金额（元）"), `${location}金额`)), note: importedText(value("备注")) });
      if (!parsed.success) throw new Error(`${location}：${parsed.error.issues.map(issue => issue.message).join("；")}`);
      const items = details.other.get(pair) ?? []; items.push(parsed.data); details.other.set(pair, items);
      if (items.length > 100) throw new Error(`${location}同一工资其他明细最多100项`);
    } else {
      const kindLabel = importedText(value("来源类型"));
      const kind = (Object.keys(sourceLabels) as Array<keyof typeof sourceLabels>).find(key => key === kindLabel || sourceLabels[key] === kindLabel);
      if (!kind) throw new Error(`${location}来源类型须为销售或采购`);
      const parsed = financePayrollCommissionSourceSchema.safeParse({ key: importedText(value("来源键")), kind,
        enterpriseId: integerCell(value("企业编号"), `${location}企业编号`), orderId: integerCell(value("订单编号"), `${location}订单编号`),
        orderNo: importedText(value("订单号")), amountCents: moneyInputToCents(decimalCell(value("提成（元）"), `${location}提成`)), policyVersion: importedText(value("政策版本")),
        ...(!blank(value("财务审核编号")) ? { financialAuditId: integerCell(value("财务审核编号"), `${location}财务审核编号`) } : {}) });
      if (!parsed.success) throw new Error(`${location}：${parsed.error.issues.map(issue => issue.message).join("；")}`);
      const sources = details.sources.get(pair) ?? []; sources.push(parsed.data); details.sources.set(pair, sources);
      if (sources.length > 5000) throw new Error(`${location}同一工资提成来源最多5000项`);
    }
  }
}
export function payrollParseWorkbook(workbook: XLSX.WorkBook, employees: readonly FinanceEmployee[], year: number, period: string): PayrollRow[] {
  const rows: PayrollRow[] = []; const matrices = new Map<string, { matrix: unknown[][]; notes: Set<number> }>(); const details = emptyDetails();
  for (const name of workbook.SheetNames) {
    const ws = workbook.Sheets[name];
    if (!ws) throw new Error(`${name}工作表不存在`);
    for (const [address, cell] of Object.entries(ws)) if (!address.startsWith("!") && cell && typeof cell === "object" && "f" in cell && cell.f != null) throw new Error(`${name}含公式，工资导入拒绝公式，请粘贴为数值`);
    if (name === "年度汇总") continue;
    const range = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : undefined;
    const isOther = name === "其他明细"; const isSource = name === "提成来源";
    const maxRows = isOther ? PAYROLL_MAX_ROWS * 100 : isSource ? PAYROLL_MAX_ROWS * 5000 : PAYROLL_MAX_ROWS;
    const maxColumns = isOther ? PAYROLL_OTHER_HEADERS.length : isSource ? PAYROLL_SOURCE_HEADERS.length : PAYROLL_HEADERS.length;
    if (range && (range.e.r > maxRows || range.e.c >= maxColumns)) throw new Error(isOther || isSource ? `${name}行列超出明细限制` : "Excel每表最多500行，且不得包含额外列");
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: "", blankrows: true });
    if (isOther || isSource) parseDetails(matrix, name, employees, year, period, details);
    else {
      // Absent legacy note cells stay absent; a real empty text cell explicitly clears a note.
      const noteColumn = matrix[0]?.findIndex(value => normalizeHeader(String(value ?? "")) === "备注") ?? -1;
      const notes = new Set<number>();
      if (noteColumn >= 0) for (let index = 1; index < matrix.length; index++) {
        const cell = ws[XLSX.utils.encode_cell({ r: (range?.s.r ?? 0) + index, c: (range?.s.c ?? 0) + noteColumn })] as XLSX.CellObject | undefined;
        if (cell?.t === "s") notes.add(index);
      }
      matrices.set(name, { matrix, notes });
    }
  }
  for (const [name, { matrix, notes }] of matrices) {
    rows.push(...parseMatrix(matrixWithHeaders(matrix), employees, year, period, name, workbook.Workbook?.WBProps?.date1904 === true, details, notes));
    if (rows.length > PAYROLL_MAX_ROWS) throw new Error("Excel全文件最多导入500行，不可截断");
  }
  const pairs = new Set<string>();
  for (const row of rows) { const pair = `${row.period}:${row.employeeId}`; if (pairs.has(pair)) throw new Error(`${row.period}同一员工不能重复导入`); pairs.add(pair); }
  for (const key of [...details.other.keys(), ...details.sources.keys()]) if (!pairs.has(key)) throw new Error(`${key}的明细没有对应已录入工资，不能忽略明细`);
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
  const normalized = matrixWithHeaders(matrix);
  const noteColumn = normalized[0]?.findIndex(value => normalizeHeader(String(value ?? "")) === "备注") ?? -1;
  const notes = new Set<number>();
  if (noteColumn >= 0) normalized.forEach((cells, index) => { if (index > 0 && cells.length > noteColumn) notes.add(index); });
  const rows = parseMatrix(normalized, employees, year, period, "粘贴", false, emptyDetails(), notes);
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
    const preserved = { ...row, key: existing.id, id: existing.id, sourceKey: existing.data.sourceKey,
      otherItems: row.otherItems ?? existing.data.payrollOtherItems,
      note: row.note ?? existing.data.payrollNote,
      commissionSources: row.commissionSources ?? existing.data.payrollCommissionSources };
    if (preserved.commissionSources !== undefined && moneyInputToCents(preserved.commission) !== preserved.commissionSources.reduce((sum, source) => sum + source.amountCents, 0)) throw new Error(`${row.period}关联提成由来源只读计算，导入不能覆盖；请在来源详情调整`);
    return preserved;
  });
}
export function payrollDownload(workbook: XLSX.WorkBook, name: string): void { XLSX.writeFile(workbook, name, { bookType: "xlsx", compression: true }); }
