import {
  CNY_TAX_EXCLUDED,
  CNY_TAX_INCLUDED,
  DEFAULT_INBOUND_TAX_RATE,
  type InboundPriceBasis,
} from "../../../shared/inboundPricing";

/** Remember only a valid included rate; an excluded draft never supplies it. */
export function inboundIncludedTaxRate(value: string): string {
  const trimmed = value.trim();
  const rate = Number(trimmed);
  return /^\d+(?:\.\d)?$/.test(trimmed) && Number.isFinite(rate) && rate >= 0 && rate <= 13
    ? trimmed
    : String(DEFAULT_INBOUND_TAX_RATE);
}

/** Entry rule: change basis and rate only, never convert the user's price/total. */
export function inboundEntryTaxBasis(basis: InboundPriceBasis, lastIncludedRate: string) {
  return {
    unitCostBasis: basis,
    taxRate: basis === CNY_TAX_EXCLUDED ? "0" : inboundIncludedTaxRate(lastIncludedRate),
  };
}

export function inboundGoodsLabel(basis: InboundPriceBasis, packageMode: boolean) {
  return `${packageMode ? "整批货款" : "货款"}（${basis === CNY_TAX_INCLUDED ? "含税" : "未税"}）`;
}
