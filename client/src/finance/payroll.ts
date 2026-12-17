import {
  DEFAULT_PERSONAL_SOCIAL_INSURANCE_CENTS,
  financeEntryInputSchema, financeMoneySchema, financePayrollOtherItemsSchema, financePayrollCommissionSourcesSchema,
  formatWorkDaysHundredths, parseWorkDaysToHundredths, payrollOtherTotal, payrollProratedFixedCents, payrollReimbursement, payrollTaxableOther,
  type FinanceEmployee, type FinanceEntry, type FinanceEntryInput, type FinancePayrollOtherItem, type FinancePayrollCommissionSource,
} from "@shared/financeEquity";
import { centsInput, moneyInputToCents } from "./input";

export { payrollOtherTotal, payrollReimbursement, payrollTaxableOther } from "@shared/financeEquity";
export const PAYROLL_MAX_ROWS = 500;
export const PAYROLL_MAX_BYTES = 2 * 1024 * 1024;
export type PayrollMoneyField = "gross" | "commission" | "tax" | "socialInsurance" | "personal" | "employer" | "paid";
export type PayrollRow = {
  key: string; id?: string; sourceKey: string; employeeId: string; period: string;
  gross: string; baseFixedSalary?: string; fixedSalaryInput?: string; expectedWorkDays?: string; actualWorkDays?: string;
  commission: string; tax: string; socialInsurance?: string; personal: string; employer: string; paid: string;
  paidDate: string; proof: string; description: string;
  otherItems?: FinancePayrollOtherItem[]; note?: string; commissionSources?: FinancePayrollCommissionSource[];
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
export function newPayrollRow(period: string, employeeId = "", defaultExpectedWorkDays = ""): PayrollRow {
  const days = defaultExpectedWorkDays.trim();
  return { key: crypto.randomUUID(), sourceKey: employeeId ? payrollSourceKey(period, employeeId) : "", employeeId, period,
    socialInsurance: centsInput(DEFAULT_PERSONAL_SOCIAL_INSURANCE_CENTS),
    ...(days ? { expectedWorkDays: days, actualWorkDays: days } : {}),
    gross: "", commission: "0", tax: "0", personal: "0", employer: "0", paid: "0", paidDate: "", proof: "未归档", description: `${period}工资` };
}
export function entryPayrollRow(entry: FinanceEntry): PayrollRow {
  return { key: entry.id, id: entry.id, sourceKey: entry.data.sourceKey, employeeId: String(entry.data.beneficiaryId ?? ""), period: entry.data.period,
    gross: centsInput(entry.data.grossCents ?? 0), commission: centsInput(entry.data.commissionCents ?? 0), tax: centsInput(entry.data.taxCents ?? 0),
    ...(entry.data.baseFixedSalaryCents !== undefined ? { baseFixedSalary: centsInput(entry.data.baseFixedSalaryCents) } : {}),
    ...(entry.data.expectedWorkDaysHundredths !== undefined ? { expectedWorkDays: formatWorkDaysHundredths(entry.data.expectedWorkDaysHundredths) } : {}),
    ...(entry.data.actualWorkDaysHundredths !== undefined ? { actualWorkDays: formatWorkDaysHundredths(entry.data.actualWorkDaysHundredths) } : {}),
    ...(entry.data.personalSocialInsuranceCents !== undefined ? { socialInsurance: centsInput(entry.data.personalSocialInsuranceCents) } : {}),
    personal: centsInput(entry.data.personalDeductionsCents ?? 0), employer: centsInput(entry.data.employerCostCents ?? 0), paid: centsInput(entry.data.paidCents ?? 0),
    paidDate: entry.data.paidDate ?? "", proof: entry.data.proof, description: entry.data.description,
    ...(entry.data.payrollOtherItems !== undefined ? { otherItems: entry.data.payrollOtherItems.map(item => ({ ...item })) } : {}),
    ...(entry.data.payrollNote !== undefined ? { note: entry.data.payrollNote } : {}),
    ...(entry.data.payrollCommissionSources !== undefined ? { commissionSources: entry.data.payrollCommissionSources.map(source => ({ ...source })) } : {}) };
}
export function payrollFixedSalary(row: PayrollRow): string {
  if (row.fixedSalaryInput !== undefined) return row.fixedSalaryInput;
  if (row.baseFixedSalary !== undefined) return row.baseFixedSalary;
  return row.gross === "" ? "" : centsInput(moneyInputToCents(row.gross) - moneyInputToCents(row.commission) - payrollTaxableOther(row.otherItems));
}
export function parsePayrollAttendance(row: Pick<PayrollRow, "expectedWorkDays" | "actualWorkDays">): { expectedHundredths: number; actualHundredths: number } | null {
  const expectedText = (row.expectedWorkDays ?? "").trim();
  const actualText = (row.actualWorkDays ?? "").trim();
  if (!expectedText && !actualText) return null;
  if (!expectedText || !actualText) throw new Error("请同时填写应出勤天数与实际出勤天数");
  const expectedHundredths = parseWorkDaysToHundredths(expectedText, "应出勤天数");
  if (expectedHundredths < 1) throw new Error("应出勤天数须大于0");
  const actualHundredths = parseWorkDaysToHundredths(actualText, "实际出勤天数");
  if (actualHundredths > expectedHundredths) throw new Error("实际出勤天数不能超过应出勤天数");
  return { expectedHundredths, actualHundredths };
}
export function payrollProratedFixed(row: PayrollRow): number | null {
  try {
    const fixedText = payrollFixedSalary(row);
    if (fixedText === "") return null;
    const baseFixedCents = financeMoneySchema.parse(moneyInputToCents(fixedText));
    const attendance = parsePayrollAttendance(row);
    return attendance ? payrollProratedFixedCents(baseFixedCents, attendance.expectedHundredths, attendance.actualHundredths) : baseFixedCents;
  } catch { return null; }
}
export function payrollGrossFromFixed(row: PayrollRow, fixed: string): number {
  const baseFixedCents = financeMoneySchema.parse(moneyInputToCents(fixed));
  const attendance = parsePayrollAttendance(row);
  const effectiveFixed = attendance ? payrollProratedFixedCents(baseFixedCents, attendance.expectedHundredths, attendance.actualHundredths) : baseFixedCents;
  return financeMoneySchema.parse(effectiveFixed + moneyInputToCents(row.commission) + payrollTaxableOther(row.otherItems));
}
export function applyPayrollFixedSalary(row: PayrollRow, fixed: string): PayrollRow {
  let gross = "";
  try { gross = centsInput(payrollGrossFromFixed(row, fixed)); } catch {}
  return { ...row, gross, fixedSalaryInput: fixed };
}
export function applyPayrollAttendance(row: PayrollRow, patch: { expectedWorkDays?: string; actualWorkDays?: string }): PayrollRow {
  const fixed = payrollFixedSalary(row);
  const next: PayrollRow = { ...row, ...patch, ...(fixed !== "" ? { fixedSalaryInput: fixed } : {}) };
  if (fixed === "") return { ...next, gross: "" };
  let gross = "";
  try { gross = centsInput(payrollGrossFromFixed(next, fixed)); } catch {}
  return { ...next, gross };
}
export function applyPayrollManualCommission(row: PayrollRow, value: string): PayrollRow {
  if (row.commissionSources !== undefined) throw new Error("关联提成由来源只读计算，不能手工覆盖");
  const commission = financeMoneySchema.parse(moneyInputToCents(value));
  const gross = row.gross === "" ? "" : centsInput(financeMoneySchema.parse(moneyInputToCents(row.gross) - moneyInputToCents(row.commission) + commission));
  return { ...row, gross, commission: centsInput(commission) };
}
/** Only taxable other amounts enter gross; reimbursements are added to net and company cost separately. */
export function applyPayrollOther(row: PayrollRow, items: readonly FinancePayrollOtherItem[]): PayrollRow {
  const snapshot = financePayrollOtherItemsSchema.parse(items);
  const gross = row.gross === "" ? "" : centsInput(financeMoneySchema.parse(moneyInputToCents(row.gross) - payrollTaxableOther(row.otherItems) + payrollTaxableOther(snapshot)));
  return { ...row, gross, otherItems: snapshot };
}
/** Snapshot only; policy calculation belongs to the ledger, never to the payroll editor. */
export function applyPayrollCommission(row: PayrollRow, sources: readonly FinancePayrollCommissionSource[]): PayrollRow {
  const snapshot = financePayrollCommissionSourcesSchema.parse(sources);
  const commission = financeMoneySchema.parse(snapshot.reduce((sum, source) => sum + source.amountCents, 0));
  const gross = row.gross === "" ? "" : centsInput(financeMoneySchema.parse(moneyInputToCents(row.gross) - moneyInputToCents(row.commission) + commission));
  return { ...row, gross, commission: centsInput(commission), commissionSources: snapshot };
}
export function preservePayrollCommissionSourcePeriods(
  sources: readonly FinancePayrollCommissionSource[] | undefined,
  existing: readonly FinancePayrollCommissionSource[] | undefined,
): FinancePayrollCommissionSource[] | undefined {
  if (sources === undefined) return existing?.map(source => ({ ...source }));
  return sources.map(source => {
    const match = existing?.find(item => item.key === source.key && item.kind === source.kind && item.enterpriseId === source.enterpriseId && item.orderId === source.orderId);
    return !source.sourcePeriod && match?.sourcePeriod ? { ...source, sourcePeriod: match.sourcePeriod } : { ...source };
  });
}
export function payrollRowData(row: PayrollRow, employees: readonly FinanceEmployee[]): FinanceEntryInput {
  const employee = employees.find(item => String(item.id) === row.employeeId);
  if (!employee) throw new Error("请选择真实员工");
  const fixedText = payrollFixedSalary(row);
  if (row.fixedSalaryInput === "" || (fixedText === "" && !row.gross)) throw new Error(`${employee.name}的固定工资尚未录入（零工资请明确填写0）`);
  let attendance: { expectedHundredths: number; actualHundredths: number } | null;
  try { attendance = parsePayrollAttendance(row); } catch (caught) { throw new Error(`${employee.name}：${caught instanceof Error ? caught.message : "出勤天数无效"}`); }
  let baseFixedCents: number | undefined;
  if (attendance) {
    if (fixedText === "") throw new Error(`${employee.name}的固定工资尚未录入（零工资请明确填写0）`);
    try { baseFixedCents = financeMoneySchema.parse(moneyInputToCents(fixedText)); } catch (caught) { throw new Error(`${employee.name}：${caught instanceof Error ? caught.message : "固定工资无效"}`); }
    const expectedGross = payrollProratedFixedCents(baseFixedCents, attendance.expectedHundredths, attendance.actualHundredths) + moneyInputToCents(row.commission) + payrollTaxableOther(row.otherItems);
    if (!row.gross || expectedGross !== moneyInputToCents(row.gross)) throw new Error(`${employee.name}的出勤折算固定工资与总应发不一致，请重新录入`);
  } else if (row.fixedSalaryInput !== undefined && (!row.gross || payrollGrossFromFixed(row, row.fixedSalaryInput) !== moneyInputToCents(row.gross))) {
    throw new Error(`${employee.name}的固定工资与总应发不一致，请重新录入`);
  }
  const value = (field: PayrollMoneyField) => moneyInputToCents(row[field] ?? "0");
  const grossCents = value("gross"); const employerCostCents = value("employer");
  const data: FinanceEntryInput = { kind: "payroll", period: row.period, beneficiaryId: employee.id, grossCents, employerCostCents,
    amountCents: grossCents + employerCostCents + payrollReimbursement(row.otherItems), commissionCents: value("commission"), taxCents: value("tax"), personalDeductionsCents: value("personal"),
    ...(attendance && baseFixedCents !== undefined ? { baseFixedSalaryCents: baseFixedCents, expectedWorkDaysHundredths: attendance.expectedHundredths, actualWorkDaysHundredths: attendance.actualHundredths } : {}),
    ...(row.socialInsurance !== undefined ? { personalSocialInsuranceCents: value("socialInsurance") } : {}),
    paidCents: value("paid"), ...(row.paidDate ? { paidDate: row.paidDate } : {}),
    sourceKey: row.sourceKey || payrollSourceKey(row.period, employee.id), description: row.description.trim(), proof: row.proof.trim(),
    ...(row.otherItems !== undefined ? { payrollOtherItems: row.otherItems } : {}),
    ...(row.note !== undefined ? { payrollNote: row.note } : {}),
    ...(row.commissionSources !== undefined ? { payrollCommissionSources: row.commissionSources } : {}) };
  const parsed = financeEntryInputSchema.safeParse(data);
  if (!parsed.success) throw new Error(`${employee.name}：${parsed.error.issues.map(issue => issue.message).join("；")}`);
  return parsed.data;
}
export function payrollNet(data: FinanceEntryInput): number { return (data.grossCents ?? 0) + payrollReimbursement(data.payrollOtherItems) - (data.taxCents ?? 0) - (data.personalSocialInsuranceCents ?? 0) - (data.personalDeductionsCents ?? 0); }
export function rowNet(row: PayrollRow): number | null {
  try {
    if (!row.gross) return null;
    const gross = moneyInputToCents(row.gross); const deductions = moneyInputToCents(row.tax) + moneyInputToCents(row.socialInsurance ?? "0") + moneyInputToCents(row.personal);
    if (deductions > gross) return null;
    return gross + payrollReimbursement(row.otherItems) - deductions;
  } catch { return null; }
}
/** Rectangular numeric paste starting at a main-table cell; all-or-nothing local edits. */
export function payrollPasteMoney(text: string, rows: readonly PayrollRow[], startKey: string, field: PayrollMoneyField, employees: readonly FinanceEmployee[]): PayrollRow[] {
  if (new TextEncoder().encode(text).byteLength > PAYROLL_MAX_BYTES) throw new Error("粘贴内容不得超过2MB");
  const columns: PayrollMoneyField[] = ["gross", "commission", "socialInsurance", "personal"];
  const column = columns.indexOf(field); const start = rows.findIndex(row => row.key === startKey);
  if (column < 0 || start < 0) throw new Error("请从主表固定工资、提成、个人社保或个人扣款单元格粘贴");
  const matrix = text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").map(line => line.split("\t"));
  if (matrix.length > PAYROLL_MAX_ROWS || start + matrix.length > rows.length) throw new Error("粘贴超出已有员工行，请先新增员工行或带员工姓名导入");
  return matrix.map((cells, index) => {
    if (cells.length > 5 - column) throw new Error("金额粘贴超出主表列范围");
    const original = rows[start + index]; let row = { ...original }; let fixed: string | undefined;
    for (let offset = 0; offset < cells.length && column + offset < columns.length; offset++) {
      const target = columns[column + offset]; const amount = moneyInputToCents(cells[offset]);
      if (target === "commission" && original.commissionSources !== undefined && amount !== moneyInputToCents(original.commission)) throw new Error("关联提成由来源只读计算，不能通过粘贴覆盖");
      if (target === "gross") fixed = centsInput(amount); else row[target] = centsInput(amount);
    }
    if (fixed !== undefined) row = applyPayrollFixedSalary(row, fixed);
    else if (column === 1 && original.commissionSources === undefined) row.gross = applyPayrollManualCommission(original, row.commission).gross;
    const data = payrollRowData(row, employees);
    if (cells.length === 5 - column && moneyInputToCents(cells[cells.length - 1]) !== payrollNet(data)) throw new Error("粘贴实发工资与应发加报销减个人社保、个人扣款及历史个税不一致");
    return row;
  });
}
/** Validate every row before sending the one atomic action; active payroll rows are directly editable. */
export function payrollSaveRows(rows: readonly PayrollRow[], entries: readonly FinanceEntry[], employees: readonly FinanceEmployee[], year: number): PayrollSaveRow[] {
  if (!rows.length || rows.length > PAYROLL_MAX_ROWS) throw new Error("每次保存须为1至500行工资");
  const active = activePayroll(entries, year); const ids = new Set<string>(); const pairs = new Set<string>();
  const result = rows.map(row => {
    if (!row.period.startsWith(`${year}-`)) throw new Error("工资月份须属于当前年度");
    const original = row.id ? active.find(entry => entry.id === row.id) : undefined;
    if (row.id && !original) throw new Error("只允许编辑当前活动工资记录");
    if (row.id && ids.has(row.id)) throw new Error("不能重复保存同一工资记录");
    if (row.id) ids.add(row.id);
    if (original && (row.sourceKey !== original.data.sourceKey || row.period !== original.data.period || row.employeeId !== String(original.data.beneficiaryId))) throw new Error("已有工资记录的员工、月份和来源不能更换");
    // Old import/correction callers may omit the extension. Omission never silently erases snapshots.
    const preserved = original ? { ...row,
      tax: centsInput(original.data.taxCents ?? 0),
      socialInsurance: row.socialInsurance ?? (original.data.personalSocialInsuranceCents !== undefined ? centsInput(original.data.personalSocialInsuranceCents) : undefined),
      otherItems: row.otherItems ?? original.data.payrollOtherItems,
      note: row.note ?? original.data.payrollNote,
      commissionSources: preservePayrollCommissionSourcePeriods(row.commissionSources, original.data.payrollCommissionSources) } : row;
    const data = payrollRowData(preserved, employees); const pair = `${data.period}:${data.beneficiaryId}`;
    if (!original && (pairs.has(pair) || active.some(entry => entry.data.period === data.period && entry.data.beneficiaryId === data.beneficiaryId))) throw new Error(`${data.period}同一员工不能重复录入工资`);
    pairs.add(pair); return { ...(row.id ? { id: row.id } : {}), data };
  });
  return result;
}
export function copyPreviousPayroll(entries: readonly FinanceEntry[], year: number, period: string, occupiedIds: readonly string[], defaultExpectedWorkDays = ""): PayrollRow[] {
  const month = Number(period.slice(5));
  if (month === 1) throw new Error("当前账套不含上年度12月工资，请手工录入或导入");
  const previous = `${year}-${String(month - 1).padStart(2, "0")}`;
  const occupied = new Set(occupiedIds);
  const candidates = activePayroll(entries, year).filter(entry => entry.data.period === previous && !occupied.has(String(entry.data.beneficiaryId)));
  if (new Set(candidates.map(entry => entry.data.beneficiaryId)).size !== candidates.length) throw new Error("上月同员工存在多条活动工资，请核对后手工录入");
  return candidates.map(entry => {
    const row = newPayrollRow(period, String(entry.data.beneficiaryId), defaultExpectedWorkDays);
    const standardFixedCents = entry.data.baseFixedSalaryCents !== undefined
      ? entry.data.baseFixedSalaryCents
      : (entry.data.grossCents ?? 0) - (entry.data.commissionCents ?? 0) - payrollTaxableOther(entry.data.payrollOtherItems);
    const fixedStr = centsInput(standardFixedCents);
    row.gross = fixedStr;
    if (row.expectedWorkDays && row.actualWorkDays) row.fixedSalaryInput = fixedStr;
    if (entry.data.personalSocialInsuranceCents !== undefined) row.socialInsurance = centsInput(entry.data.personalSocialInsuranceCents);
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
    other: sum(row => payrollOtherTotal(row.payrollOtherItems)), reimbursement: sum(row => payrollReimbursement(row.payrollOtherItems)),
    socialInsurance: sum(row => row.personalSocialInsuranceCents ?? 0),
    tax: sum(row => row.taxCents ?? 0), personal: sum(row => row.personalDeductionsCents ?? 0), net: sum(payrollNet), cost: sum(row => row.amountCents), paid: sum(row => row.paidCents ?? 0) };
}
export function payrollAnnual(entries: readonly FinanceEntry[], year: number) {
  const active = activePayroll(entries, year);
  return Array.from({ length: 12 }, (_, index) => {
    const period = `${year}-${String(index + 1).padStart(2, "0")}`; const records = active.filter(entry => entry.data.period === period);
    return { period, ...payrollTotals(records.map(entry => entry.data)), confirmed: records.filter(entry => entry.workflow.status === "confirmed").length,
      review: records.filter(entry => entry.workflow.status === "review").length, draft: records.filter(entry => entry.workflow.status === "draft").length };
  });
}
