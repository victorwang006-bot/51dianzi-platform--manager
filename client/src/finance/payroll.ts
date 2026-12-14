import { financeEntryInputSchema, type FinanceEmployee, type FinanceEntry, type FinanceEntryInput } from "@shared/financeEquity";
import { centsInput, moneyInputToCents } from "./input";

export const PAYROLL_MAX_ROWS = 500;
export const PAYROLL_MAX_BYTES = 2 * 1024 * 1024;
export type PayrollMoneyField = "gross" | "commission" | "tax" | "personal" | "employer" | "paid";
export type PayrollRow = {
  key: string; id?: string; sourceKey: string; employeeId: string; period: string;
  gross: string; commission: string; tax: string; personal: string; employer: string; paid: string;
  paidDate: string; proof: string; description: string;
};
export type PayrollSaveRow = { id?: string; data: FinanceEntryInput };
export function payrollSourceKey(period: string, employeeId: number | string): string {
  return `PAY-${period.replace("-", "")}-${employeeId}-${crypto.randomUUID().slice(0, 8)}`;
}
export function initialPayrollMonth(year: number, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit" }).formatToParts(now);
  return parts.find(p => p.type === "year")?.value === String(year) ? parts.find(p => p.type === "month")!.value : "01";
}
export function activePayroll(entries: readonly FinanceEntry[], year: number): FinanceEntry[] {
  return entries.filter(entry => entry.data.kind === "payroll" && !entry.supersededBy && entry.data.period.startsWith(`${year}-`));
}
export function newPayrollRow(period: string, employeeId = ""): PayrollRow {
  return { key: crypto.randomUUID(), sourceKey: employeeId ? payrollSourceKey(period, employeeId) : "", employeeId, period,
    gross: "", commission: "0", tax: "0", personal: "0", employer: "0", paid: "0", paidDate: "", proof: "未归档", description: `${period}工资` };
}
export function entryPayrollRow(entry: FinanceEntry): PayrollRow {
  return { key: entry.id, id: entry.id, sourceKey: entry.data.sourceKey, employeeId: String(entry.data.beneficiaryId ?? ""), period: entry.data.period,
    gross: centsInput(entry.data.grossCents ?? 0), commission: centsInput(entry.data.commissionCents ?? 0), tax: centsInput(entry.data.taxCents ?? 0),
    personal: centsInput(entry.data.personalDeductionsCents ?? 0), employer: centsInput(entry.data.employerCostCents ?? 0), paid: centsInput(entry.data.paidCents),
    paidDate: entry.data.paidDate ?? "", proof: entry.data.proof, description: entry.data.description };
}
export function payrollRowData(row: PayrollRow, employees: readonly FinanceEmployee[]): FinanceEntryInput {
  const employee = employees.find(item => String(item.id) === row.employeeId);
  if (!employee) throw new Error("请选择真实员工");
  if (!row.gross) throw new Error(`${employee.name}的应发工资尚未录入（零工资请明确填写0）`);
  const value = (field: PayrollMoneyField) => moneyInputToCents(row[field]);
  const grossCents = value("gross"); const employerCostCents = value("employer");
  const data: FinanceEntryInput = { kind: "payroll", period: row.period, beneficiaryId: employee.id, grossCents, employerCostCents,
    amountCents: grossCents + employerCostCents, commissionCents: value("commission"), taxCents: value("tax"), personalDeductionsCents: value("personal"),
    paidCents: value("paid"), ...(row.paidDate ? { paidDate: row.paidDate } : {}),
    sourceKey: row.sourceKey || payrollSourceKey(row.period, employee.id), description: row.description.trim(), proof: row.proof.trim() };
  const parsed = financeEntryInputSchema.safeParse(data);
  if (!parsed.success) throw new Error(`${employee.name}：${parsed.error.issues.map(issue => issue.message).join("；")}`);
  return parsed.data;
}
export function payrollNet(data: FinanceEntryInput): number { return (data.grossCents ?? 0) - (data.taxCents ?? 0) - (data.personalDeductionsCents ?? 0); }
export function rowNet(row: PayrollRow): number | null {
  try { if (!row.gross) return null; return moneyInputToCents(row.gross) - moneyInputToCents(row.tax) - moneyInputToCents(row.personal); } catch { return null; }
}
/** Rectangular numeric paste starting at a main-table cell; all-or-nothing local edits. */
export function payrollPasteMoney(text: string, rows: readonly PayrollRow[], startKey: string, field: PayrollMoneyField, employees: readonly FinanceEmployee[]): PayrollRow[] {
  if (new TextEncoder().encode(text).byteLength > PAYROLL_MAX_BYTES) throw new Error("粘贴内容不得超过2MB");
  const columns: PayrollMoneyField[] = ["gross", "commission", "tax", "personal"];
  const column = columns.indexOf(field); const start = rows.findIndex(row => row.key === startKey);
  if (column < 0 || start < 0) throw new Error("请从主表应发工资、提成、个税或个人扣款单元格粘贴");
  const matrix = text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").map(line => line.split("\t"));
  if (matrix.length > PAYROLL_MAX_ROWS || start + matrix.length > rows.length) throw new Error("粘贴超出已有员工行，请先新增员工行或带员工姓名导入");
  return matrix.map((cells, index) => {
    if (cells.length > 5 - column) throw new Error("金额粘贴超出主表列范围");
    const row = { ...rows[start + index] };
    for (let offset = 0; offset < cells.length && column + offset < columns.length; offset++) {
      row[columns[column + offset]] = centsInput(moneyInputToCents(cells[offset]));
    }
    const data = payrollRowData(row, employees);
    if (cells.length === 5 - column && moneyInputToCents(cells[cells.length - 1]) !== payrollNet(data)) throw new Error("粘贴实发工资与应发减个税和个人扣款不一致");
    return row;
  });
}
/** Validate every row before sending the one atomic action; never replace non-drafts. */
export function payrollSaveRows(rows: readonly PayrollRow[], entries: readonly FinanceEntry[], employees: readonly FinanceEmployee[], year: number): PayrollSaveRow[] {
  if (!rows.length || rows.length > PAYROLL_MAX_ROWS) throw new Error("每次保存须为1至500行工资");
  const active = activePayroll(entries, year); const ids = new Set<string>(); const pairs = new Set<string>();
  const result = rows.map(row => {
    if (!row.period.startsWith(`${year}-`)) throw new Error("工资月份须属于当前年度");
    const original = row.id ? active.find(entry => entry.id === row.id) : undefined;
    if (row.id && (!original || original.workflow.status !== "draft")) throw new Error("只允许编辑活动草稿；已确认或待复核工资不能覆盖");
    if (row.id && ids.has(row.id)) throw new Error("不能重复保存同一工资记录");
    if (row.id) ids.add(row.id);
    if (original && (row.sourceKey !== original.data.sourceKey || row.period !== original.data.period || row.employeeId !== String(original.data.beneficiaryId))) throw new Error("已有草稿的员工、月份和来源不能更换");
    const data = payrollRowData(row, employees); const pair = `${data.period}:${data.beneficiaryId}`;
    if (!original && (pairs.has(pair) || active.some(entry => entry.data.period === data.period && entry.data.beneficiaryId === data.beneficiaryId))) throw new Error(`${data.period}同一员工不能重复录入工资`);
    pairs.add(pair); return { ...(row.id ? { id: row.id } : {}), data };
  });
  return result;
}
export function copyPreviousPayroll(entries: readonly FinanceEntry[], year: number, period: string, occupiedIds: readonly string[]): PayrollRow[] {
  const month = Number(period.slice(5));
  if (month === 1) throw new Error("当前账套不含上年度12月工资，请手工录入或导入");
  const previous = `${year}-${String(month - 1).padStart(2, "0")}`;
  const occupied = new Set(occupiedIds);
  const candidates = activePayroll(entries, year).filter(entry => entry.data.period === previous && !occupied.has(String(entry.data.beneficiaryId)));
  if (new Set(candidates.map(entry => entry.data.beneficiaryId)).size !== candidates.length) throw new Error("上月同员工存在多条活动工资，请核对后手工录入");
  return candidates.map(entry => {
    const row = newPayrollRow(period, String(entry.data.beneficiaryId));
    row.gross = centsInput((entry.data.grossCents ?? 0) - (entry.data.commissionCents ?? 0));
    return row;
  });
}
export function payrollTotals(data: readonly FinanceEntryInput[]) {
  const sum = (getter: (row: FinanceEntryInput) => number) => {
    const total = data.reduce((value, row) => value + BigInt(getter(row)), 0n);
    if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) throw new Error("工资合计超出安全范围");
    return Number(total);
  };
  return { count: new Set(data.map(row => row.beneficiaryId)).size, gross: sum(row => row.grossCents ?? 0), commission: sum(row => row.commissionCents ?? 0),
    tax: sum(row => row.taxCents ?? 0), personal: sum(row => row.personalDeductionsCents ?? 0), net: sum(payrollNet), cost: sum(row => row.amountCents), paid: sum(row => row.paidCents) };
}
export function payrollAnnual(entries: readonly FinanceEntry[], year: number) {
  const active = activePayroll(entries, year);
  return Array.from({ length: 12 }, (_, index) => {
    const period = `${year}-${String(index + 1).padStart(2, "0")}`; const records = active.filter(entry => entry.data.period === period);
    return { period, ...payrollTotals(records.map(entry => entry.data)), confirmed: records.filter(entry => entry.workflow.status === "confirmed").length,
      review: records.filter(entry => entry.workflow.status === "review").length, draft: records.filter(entry => entry.workflow.status === "draft").length };
  });
}
