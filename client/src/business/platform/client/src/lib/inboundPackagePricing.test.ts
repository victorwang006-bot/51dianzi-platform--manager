import { describe, expect, it } from "vitest";
import { convertInboundPriceBasis, inboundEntryFigures, inboundPackageFormValues, packageTotalError } from "./inboundPackagePricing";
const rows = [{ qty: "100", unitCost: "99" }, { qty: "800", unitCost: "invalid-hidden-unit-price" }];
describe("package entry money", () => {
  it("counts a lump sum once instead of once per row or quantity", () => {
    const result = inboundEntryFigures(rows, "CNY_TAX_INCLUDED", "13", [], "package", "113");
    expect(result.valid).toBe(true); expect(result.goods).toBe(11300n); expect(result.payable).toBe(11300n); expect(result.unit).toBeNull();
    expect(result.parts.every((p: any) => p.inc === null && p.amount === null)).toBe(true);
    expect(inboundEntryFigures([...rows, ...rows], "CNY_TAX_INCLUDED", "13", [], "package", "113").goods).toBe(result.goods);
  });
  it("changes basis without changing the tax-included payable", () => {
    expect(convertInboundPriceBasis("113", "CNY_TAX_EXCLUDED", "13")).toBe("100.000000");
    expect(convertInboundPriceBasis("100", "CNY_TAX_INCLUDED", "13")).toBe("113.000000");
    expect(inboundEntryFigures(rows, "CNY_TAX_EXCLUDED", "13", [], "package", "100").goods).toBe(11300n);
    expect(inboundEntryFigures(rows, "CNY_TAX_EXCLUDED", "9", [], "package", "100").goods).toBe(10900n);
  });
  it("adds fees once; only the primary row carries the package payable", () => {
    const fees = [{ amount: "10.25", payee: "supplier" }, { amount: "5", payee: "third_party" }];
    expect(inboundEntryFigures(rows, "CNY_TAX_INCLUDED", "13", fees, "package", "113")).toMatchObject({ total: 12825n, payable: 12325n });
    expect(inboundEntryFigures(rows, "CNY_TAX_INCLUDED", "13", fees, "package", "113", false).payable).toBe(1025n);
  });
  it.each(["", "0", "-1", "NaN", "Infinity", "1e3", "1000000000", "1.1234567"])("rejects invalid total %s", value => {
    expect(packageTotalError(value)).not.toBe(""); expect(inboundEntryFigures(rows, "CNY_TAX_INCLUDED", "13", [], "package", value).valid).toBe(false);
  });
  it("keeps unit pricing and cent rounding unchanged", () => {
    expect(inboundEntryFigures([{ qty: "3", unitCost: "0.38" }], "CNY_TAX_INCLUDED", "13", []).goods).toBe(114n);
    expect(packageTotalError("999999999.000000")).toBe("");
  });
  it("hydrates package basis/total from pool metadata, never from zero row cost", () => {
    expect(inboundPackageFormValues({ packagePoolId: 4, packagePricingBasis: "CNY_TAX_EXCLUDED", packageTaxRate: "9", packageTotalCostTaxIncluded: "109.00", packageTotalCostTaxExcluded: "100.00", costTotal: "0.00", unitCost: null })).toEqual({ pricingMode: "package", packageTotalCost: "100.00", unitCostBasis: "CNY_TAX_EXCLUDED", taxRate: "9" });
    expect(inboundPackageFormValues({ unitCostBasis: "CNY_TAX_INCLUDED", taxRate: "13" }).pricingMode).toBe("unit");
  });
});
