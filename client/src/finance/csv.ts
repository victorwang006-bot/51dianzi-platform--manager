import type { FinanceEntryInput } from "@shared/financeEquity";
import { parseCsv } from "./input";

export const ENTRY_KINDS: readonly FinanceEntryInput["kind"][] = ["income", "salesCost", "expense", "payroll", "incomeTax", "otherIncome", "otherExpense", "profitShare", "asset", "deposit", "prepayment"];
export const ENTRY_LABELS: Record<FinanceEntryInput["kind"], string> = { income: "销售收入", salesCost: "销售成本", payroll: "工资", expense: "运营费用", incomeTax: "企业所得税", otherIncome: "其他收入", otherExpense: "其他支出", profitShare: "利润分享", asset: "资产购置", deposit: "押金", prepayment: "预付款" };
export const CSV_HEADERS = ["kind", "period", "amountCents", "paidCents", "description", "proof", "sourceKey", "paidDate", "beneficiaryId", "grossCents", "commissionCents", "employerCostCents", "taxCents", "personalDeductionsCents"] as const;
const REQUIRED = ["kind", "period", "amountCents", "paidCents", "description", "proof", "sourceKey"];
export function csvInteger(value: string, label: string): number {
  if (!/^(?:0|[1-9]\d*)$/.test(value)) throw new Error(`${label}必须是非负整数分，不能包含小数、空格、符号或科学计数`);
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result > 9_000_000_000_000) throw new Error(`${label}超出整数范围`);
  return result;
}
export function csvEntries(text: string, year: number, existingSources: readonly string[]): FinanceEntryInput[] {
  const { headers, rows } = parseCsv(text);
  if (headers.some(header => !CSV_HEADERS.some(allowed => allowed === header)) || REQUIRED.some(header => !headers.includes(header))) throw new Error("CSV表头需完整包含kind、period、amountCents、paidCents、description、proof、sourceKey；不能有未知列");
  const sources = new Set(existingSources);
  return rows.map((row, index) => {
    const value = (name: string) => row[headers.indexOf(name)] ?? "";
    const kind = ENTRY_KINDS.find(candidate => candidate === value("kind"));
    if (!kind) throw new Error(`第${index + 2}行kind无效`);
    const period = value("period");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || Number(period.slice(0, 4)) !== year) throw new Error(`第${index + 2}行月份不属于当前年度`);
    const sourceKey = value("sourceKey");
    if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(sourceKey) || sources.has(sourceKey)) throw new Error(`第${index + 2}行来源编号无效或重复：${sourceKey}`);
    sources.add(sourceKey);
    const description = value("description"); const proof = value("proof");
    if (!description.trim() || !proof.trim() || description.length > 2000 || proof.length > 2000) throw new Error(`第${index + 2}行说明和凭证必填，最多2000字`);
    const paidDate = value("paidDate");
    if (paidDate && (!/^\d{4}-\d{2}-\d{2}$/.test(paidDate) || Number.isNaN(Date.parse(`${paidDate}T00:00:00Z`)) || new Date(`${paidDate}T00:00:00Z`).toISOString().slice(0, 10) !== paidDate)) throw new Error(`第${index + 2}行支付日期无效`);
    const paidCents = csvInteger(value("paidCents"), `第${index + 2}行paidCents`);
    if (paidCents > 0 && !paidDate) throw new Error(`第${index + 2}行非零收付款须有日期`);
    const base = { kind, period, sourceKey, description, proof, amountCents: csvInteger(value("amountCents"), `第${index + 2}行amountCents`), paidCents, ...(paidDate ? { paidDate } : {}) };
    const payrollColumns = ["beneficiaryId", "grossCents", "commissionCents", "employerCostCents", "taxCents", "personalDeductionsCents"];
    if (kind !== "payroll") {
      if (payrollColumns.some(column => value(column))) throw new Error(`第${index + 2}行非工资不能填写工资字段`);
      return base;
    }
    const beneficiaryId = csvInteger(value("beneficiaryId"), `第${index + 2}行beneficiaryId`);
    if (beneficiaryId <= 0 || beneficiaryId > 2147483647) throw new Error(`第${index + 2}行员工ID无效`);
    return { ...base, beneficiaryId, grossCents: csvInteger(value("grossCents"), "grossCents"), commissionCents: csvInteger(value("commissionCents"), "commissionCents"), employerCostCents: csvInteger(value("employerCostCents"), "employerCostCents"), taxCents: csvInteger(value("taxCents"), "taxCents"), personalDeductionsCents: csvInteger(value("personalDeductionsCents"), "personalDeductionsCents") };
  });
}
