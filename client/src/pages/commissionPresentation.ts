import type {
  PersonalCommissionOrder,
  PersonalCommissionPendingReason,
  PersonalCommissionProcurementOrder,
  PersonalCommissionProcurementPendingReason,
} from "@shared/personalCommission";
import type { PersonalPerformanceProcurementOrder } from "@shared/personalPerformance";

const PENDING_REASONS: Record<PersonalCommissionPendingReason, string> = {
  unknown_policy: "历史规则版本待确认",
  missing_financial_audit: "缺少财务审计快照",
  audit_mismatch: "审计快照与订单不一致",
  missing_cost: "成本待核",
  incomplete_allocations: "批次成本分配不完整",
  unknown_tax_basis: "订单税务口径待核",
  invalid_financial_evidence: "财务证据待核",
};

const PROCUREMENT_PENDING_REASONS: Record<PersonalCommissionProcurementPendingReason, string> = {
  unsold: "待售出",
  procurement_policy_pending: "规则待配置",
  linked_sales_pending: "关联单待核",
  missing_cost: "成本待核",
};

export const COLLECTION_LABELS: Record<PersonalCommissionOrder["collectionStatus"], string> = {
  uncollected: "未回款",
  partial: "部分回款",
  collected: "已回款达标",
};

export const PROCUREMENT_STATUS_LABELS: Record<PersonalPerformanceProcurementOrder["status"], string> = {
  received: "已入库",
  in_transit: "在途",
};

export const PROCUREMENT_PAYMENT_LABELS: Record<PersonalPerformanceProcurementOrder["paymentStatus"], string> = {
  unpaid: "未付款",
  partial: "部分付款",
  paid: "已付全款",
};

export const PROCUREMENT_FULFILLMENT_LABELS: Record<PersonalCommissionProcurementOrder["fulfillmentStatus"], string> = {
  unsold: "待售出",
  uncollected: "未回款",
  partial: "部分回款",
  collected: "已回款达标",
};

/** Display rounding only. Decimal strings never pass through Number or floating point. */
export function commissionAmount(value: string | null | undefined, unavailable = "待核"): string {
  if (value == null || !/^-?\d+(?:\.\d+)?$/.test(value)) return unavailable;
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
  let cents = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0").slice(0, 2));
  if (fraction.length > 2 && fraction[2] >= "5") cents += BigInt(1);
  const grouped = (cents / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative && cents !== BigInt(0) ? "-" : ""}${grouped}.${(cents % BigInt(100)).toString().padStart(2, "0")}`;
}

export function commissionYuan(value: string | null | undefined, unavailable = "待核"): string {
  const formatted = commissionAmount(value, "");
  if (!formatted) return unavailable;
  if (formatted.startsWith("-")) return `-¥${formatted.slice(1)}`;
  return `¥${formatted}`;
}

export function sumDecimalStrings(values: Array<string | null | undefined>): string {
  let totalScaled = BigInt(0);
  for (const raw of values) {
    if (!raw || !/^-?\d+(?:\.\d+)?$/.test(raw)) continue;
    const neg = raw.startsWith("-");
    const [w, f = ""] = (neg ? raw.slice(1) : raw).split(".");
    const scaled = BigInt(w) * BigInt(1000000) + BigInt(f.padEnd(6, "0").slice(0, 6));
    totalScaled += neg ? -scaled : scaled;
  }
  const neg = totalScaled < BigInt(0);
  const abs = neg ? -totalScaled : totalScaled;
  const whole = abs / BigInt(1000000);
  const rem = (abs % BigInt(1000000)).toString().padStart(6, "0");
  return `${neg ? "-" : ""}${whole}.${rem}`;
}

export function isPositiveDecimal(value: string | null | undefined): boolean {
  if (!value || !/^-?\d+(?:\.\d+)?$/.test(value)) return false;
  if (value.startsWith("-")) return false;
  return /[1-9]/.test(value);
}

export function formatCount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "0";
  return Math.trunc(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function salesTaxLabel(mode: "tax_included" | "tax_excluded" | null | undefined): string {
  if (mode === "tax_included") return "含税";
  if (mode === "tax_excluded") return "未税";
  return "原口径";
}

export function procurementTaxLabel(basis: string | null | undefined): string {
  if (!basis) return "原口径";
  const upper = basis.toUpperCase();
  if (upper.includes("INCLUDED") || upper.includes("TAX_IN")) return "含税";
  if (upper.includes("EXCLUDED") || upper.includes("TAX_EX")) return "未税";
  return "原口径";
}

export function commissionPendingReason(reason: PersonalCommissionPendingReason | null): string {
  return reason ? PENDING_REASONS[reason] : "财务证据待核";
}

export function procurementPendingReason(reason: PersonalCommissionProcurementPendingReason | null): string {
  return reason ? PROCUREMENT_PENDING_REASONS[reason] : "规则待配置";
}

/** rate is already a percentage from the server, e.g. 15, NOT 0.15. */
export function commissionRate(rate: number | null): string {
  return rate !== null && Number.isFinite(rate) ? `${rate}%` : "比例待核";
}

export function businessDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

export function businessDateCompact(value: string) {
  return businessDate(value).replace(/\//g, "-");
}

/** Immutable explanation of this saved version only; never fall back to a current policy. */
export function commissionFormula(order: Pick<PersonalCommissionOrder, "policyVersion" | "salesTaxMode">): string[] {
  if (order.policyVersion !== "20261117-per-order-whole-margin87-after-expenses") {
    return ["历史规则版本待确认，暂不解释计算公式。"];
  }
  if (order.salesTaxMode !== "tax_included" && order.salesTaxMode !== "tax_excluded") {
    return ["订单税务口径待核，暂不解释计算公式。"];
  }
  return [
    order.salesTaxMode === "tax_included" ? "净利润 =（销售额 − 采购成本）× 87% − 费用" : "净利润 = 销售额 − 采购成本 − 费用",
    "预计提成 = 正净利润 × 本单提成比例；净利润不大于零时提成为零。",
    "按单笔净利润全额套档：不超过 50,000.00 为 15%；超过 50,000.00 且不超过 100,000.00 为 18%；超过 100,000.00 为 20%。",
  ];
}
