import { __i2_decimal, __i2_figures, __i2_round, __i2_scaled } from "./inboundOrderMoney";
import { CNY_TAX_EXCLUDED, type InboundPriceBasis } from "../../../shared/inboundPricing";

export type InboundPricingMode = "unit" | "package";
export type InboundEntrySummary = ReturnType<typeof __i2_figures> & { pricingMode: InboundPricingMode; unitCostBasis: InboundPriceBasis; itemCount: number };

export function packageTotalError(value: string): string {
  const amount = __i2_scaled(value);
  return amount == null || amount <= 0n || amount > 999999999000000n
    ? "打包总价须大于 0，最大 999,999,999，最多 6 位小数"
    : "";
}

/** Changing the input basis preserves the tax-included payable, not its label alone. */
export function convertInboundPriceBasis(value: string, basis: InboundPriceBasis, taxRate: string, places = 6): string | null {
  const price = __i2_scaled(value, places);
  const rate = __i2_scaled(taxRate, 1);
  if (price == null || rate == null || rate > 130n) return null;
  return __i2_decimal(basis === CNY_TAX_EXCLUDED
    ? __i2_round(price * 1000n, 1000n + rate)
    : __i2_round(price * (1000n + rate), 1000n), places);
}

/** A package amount is counted once regardless of item quantities and row count. */
export function inboundEntryFigures(items: any[], basis: InboundPriceBasis, rate: string, fees: any[], pricingMode: InboundPricingMode = "unit", packageTotalCost = "", primary = true): InboundEntrySummary {
  const regular = __i2_figures(items, basis, rate, fees);
  if (pricingMode !== "package") return { ...regular, pricingMode, unitCostBasis: basis, itemCount: items.length };
  const price = __i2_scaled(packageTotalCost);
  const tax = __i2_scaled(rate, 1);
  const validTotal = !packageTotalError(packageTotalCost) && tax != null && tax <= 130n;
  const included = validTotal
    ? basis === CNY_TAX_EXCLUDED ? __i2_round(price! * (1000n + tax!), 1000n) : price!
    : 0n;
  const goods = __i2_round(included, 10000n);
  const feeValid = fees.every(f => __i2_scaled(f.amount, 2) != null);
  return { ...regular, pricingMode, unitCostBasis: basis, itemCount: items.length, valid: !!validTotal && feeValid,
    parts: regular.parts.map((p: any) => ({ ...p, inc: null, amount: null })),
    goods, total: goods + regular.all, payable: (primary ? goods : 0n) + regular.supplier, unit: null };
}

/** Pool metadata is cost-protected. Do not infer a total from a row's zero allocation. */
export function inboundPackageFormValues(row: any) {
  const packageRow = row.packagePoolId != null;
  const basis = (packageRow ? row.packagePricingBasis : row.unitCostBasis) === CNY_TAX_EXCLUDED ? CNY_TAX_EXCLUDED : "CNY_TAX_INCLUDED" as const;
  const rawRate = packageRow ? row.packageTaxRate : row.taxRate;
  return { pricingMode: packageRow ? "package" as const : "unit" as const,
    packageTotalCost: String((basis === CNY_TAX_EXCLUDED ? row.packageTotalCostTaxExcluded : row.packageTotalCostTaxIncluded) ?? ""),
    unitCostBasis: basis, taxRate: rawRate == null ? (basis === CNY_TAX_EXCLUDED ? "0" : packageRow ? "13" : "") : String(Number(rawRate)) };
}
