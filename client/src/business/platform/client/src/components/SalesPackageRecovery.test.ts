// @vitest-environment jsdom
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SalesPackageRecovery } from "./SalesPackageRecovery";
const recovery = () => ({ mode: "pure_package" as const, regularSalesAmount: "0", regularCostAmount: "0", regularMarginAmount: "0", packageSalesAmount: "80", packageCollectedAmount: "30", packageMarginAmount: "0", pools: [{ poolId: 1, poolCode: "TEST-POOL", packageTotalCost: "100", orderLineSalesAmount: "80", cumulativeCollectedBefore: "30", orderCollectedForPool: "30", cumulativeCollectedAfter: "60", costAbsorbedByOrder: "30", remainingToBreakEven: "40", brokenEven: false, orderPackageMargin: "0" }] });
describe("sales details package recovery", () => {
  it("renders actual cash recovery and zero package margin before break-even", () => {
    const html = renderToStaticMarkup(createElement(SalesPackageRecovery, { recovery: recovery() }));
    expect(html).toContain("回本进度"); expect(html).toContain('aria-valuenow="60"'); expect(html).toContain("¥40.00"); expect(html).toContain("本单打包差价"); expect(html).toContain("月结登记不计入");
  });
  it("caps the visual progress at 100% but preserves excess receipts and backend margin", () => {
    const data = recovery(); Object.assign(data.pools[0], { cumulativeCollectedAfter: "150", remainingToBreakEven: "0", brokenEven: true, orderPackageMargin: "50" });
    const html = renderToStaticMarkup(createElement(SalesPackageRecovery, { recovery: data })); expect(html).toContain('aria-valuenow="100"'); expect(html).toContain("¥150.00"); expect(html).toContain("¥50.00"); expect(html).toContain("已回本");
  });
  it.each([undefined, null, { ...recovery(), pools: [] }])("renders no cost placeholder without authorized pool details", value => {
    expect(renderToStaticMarkup(createElement(SalesPackageRecovery, { recovery: value }))).toBe("");
  });
});
