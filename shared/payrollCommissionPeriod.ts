export function isCommissionPeriod(period: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period);
}

export function previousCommissionPeriod(period: string): string {
  if (!isCommissionPeriod(period)) throw new Error("工资月份须为合法YYYY-MM");
  const [year, month] = period.split("-").map(Number);
  if (month === 1) {
    if (year === 0) throw new Error("工资月份超出可支持范围");
    return `${String(year - 1).padStart(4, "0")}-12`;
  }
  return `${String(year).padStart(4, "0")}-${String(month - 1).padStart(2, "0")}`;
}

export function assertCommissionSourcePeriod(
  payrollPeriod: string,
  sourcePeriod: string
): void {
  const mainPeriod = previousCommissionPeriod(payrollPeriod);
  if (!isCommissionPeriod(sourcePeriod))
    throw new Error("提成来源月份须为合法YYYY-MM，请刷新来源");
  if (sourcePeriod > mainPeriod)
    throw new Error("提成来源月份必须早于工资发放月份，不能包含当月或未来业务");
}
