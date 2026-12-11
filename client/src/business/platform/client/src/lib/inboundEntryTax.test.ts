import { describe, expect, it } from "vitest";
import {
  inboundEntryTaxBasis,
  inboundGoodsLabel,
  inboundIncludedTaxRate,
} from "./inboundEntryTax";

describe("inboundEntryTax", () => {
  it("remembers valid included tax rates and falls back to 13", () => {
    expect(inboundIncludedTaxRate("9")).toBe("9");
    expect(inboundIncludedTaxRate("6.5")).toBe("6.5");
    expect(inboundIncludedTaxRate("0")).toBe("0");
    expect(inboundIncludedTaxRate("13")).toBe("13");
    expect(inboundIncludedTaxRate("14")).toBe("13");
    expect(inboundIncludedTaxRate("")).toBe("13");
    expect(inboundIncludedTaxRate("abc")).toBe("13");
  });

  it("forces 0% on excluded basis and restores included rate on included basis", () => {
    expect(inboundEntryTaxBasis("CNY_TAX_EXCLUDED", "9")).toEqual({
      unitCostBasis: "CNY_TAX_EXCLUDED",
      taxRate: "0",
    });
    expect(inboundEntryTaxBasis("CNY_TAX_INCLUDED", "9")).toEqual({
      unitCostBasis: "CNY_TAX_INCLUDED",
      taxRate: "9",
    });
    expect(inboundEntryTaxBasis("CNY_TAX_INCLUDED", "")).toEqual({
      unitCostBasis: "CNY_TAX_INCLUDED",
      taxRate: "13",
    });
  });

  it("formats goods label dynamically by basis and mode", () => {
    expect(inboundGoodsLabel("CNY_TAX_INCLUDED", true)).toBe("整批货款（含税）");
    expect(inboundGoodsLabel("CNY_TAX_EXCLUDED", true)).toBe("整批货款（未税）");
    expect(inboundGoodsLabel("CNY_TAX_INCLUDED", false)).toBe("货款（含税）");
    expect(inboundGoodsLabel("CNY_TAX_EXCLUDED", false)).toBe("货款（未税）");
  });
});
