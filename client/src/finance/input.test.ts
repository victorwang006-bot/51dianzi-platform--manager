import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { centsText, CSV_MAX_BYTES, moneyInputToCents, parseCsv } from "./input";
import { hasNativeFinanceAccount, getAdminWorkspaceNavigationRoute, groupAdminOperationsNavigationItems, groupAdminWorkspaceNavigationItems } from "../components/admin/adminWorkspaceNavigationModel";

describe("finance exact input and native navigation", () => {
  it("converts decimal amounts to exact safe integer cents without rounding", () => {
    expect(moneyInputToCents("0.29")).toBe(29);
    expect(moneyInputToCents("10.1")).toBe(1010);
    expect(moneyInputToCents("-10.01", true)).toBe(-1001);
    for (const input of ["", " 1", "1 ", "1,000", "1e3", "1.001", "NaN", "Infinity", "+2", "01", "-1", "90071992547409.92"]) {
      expect(() => moneyInputToCents(input)).toThrow();
    }
    expect(centsText(null)).toBe("待核定");
    expect(centsText(100001)).toBe("1,000.01");
  });
  it("parses the entire quoted CSV and rejects malformed rows", () => {
    expect(parseCsv('\uFEFFsource,amount,note\r\nx,1.01,"a,b"\r\ny,0,"a""b"\r\n').rows).toEqual([["x", "1.01", "a,b"], ["y", "0", 'a"b']]);
    expect(() => parseCsv("a,a\nx,y")).toThrow();
    expect(() => parseCsv("a,b\nx")).toThrow();
    expect(() => parseCsv('a,b\nx,"z')).toThrow();
    expect(() => parseCsv('a,b\nx,"z"q')).toThrow();
    expect(() => parseCsv("a,b\nx,y\n\nx,y")).toThrow();
  });
  it("accepts exactly 500 rows, never truncates, and checks UTF-8 bytes", () => {
    expect(parseCsv(`a,b\n${"x,y\n".repeat(500)}`).rows).toHaveLength(500);
    expect(() => parseCsv(`a,b\n${"x,y\n".repeat(501)}`)).toThrow("500");
    expect(() => parseCsv(`a,b\nx,${"汉".repeat(CSV_MAX_BYTES / 2)}`)).toThrow("2MB");
  });
  it("requires a real native admin account, but no legacy finance permission", () => {
    expect(hasNativeFinanceAccount({ id: 3, role: "admin", hasNativeAdminAccount: true })).toBe(true);
    expect(hasNativeFinanceAccount({ id: 3, role: "admin", hasNativeAdminAccount: false })).toBe(false);
    expect(hasNativeFinanceAccount({ id: -3, role: "admin", hasNativeAdminAccount: true })).toBe(false);
    expect(hasNativeFinanceAccount({ id: 3, role: "user", hasNativeAdminAccount: true })).toBe(false);
  });
  it("places only the parent-authorized finance item in operations, never organization", () => {
    const finance = { path: "/operations/finance", label: "财务管理" };
    expect(getAdminWorkspaceNavigationRoute("/operations/finance?year=2026")).toMatchObject({ pathname: "/operations/finance", canonicalPath: "/operations/finance", workspaceId: "operations", label: "财务管理", isAlias: false });
    expect(groupAdminWorkspaceNavigationItems([finance])).toEqual([{ id: "operations", label: "平台运营", items: [finance] }]);
    expect(groupAdminOperationsNavigationItems([finance])[0]).toMatchObject({ kind: "group", id: "transactions-services", items: [finance] });
    expect(groupAdminWorkspaceNavigationItems([])).toEqual([]);
    expect(getAdminWorkspaceNavigationRoute("/profile/equity/manage")?.workspaceId).not.toBe("operations");
  });
  it("registers the canonical finance route and menu without changing the native guard or chunk key", () => {
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    const layout = readFileSync(new URL("../components/DashboardLayout.tsx", import.meta.url), "utf8");
    const chunks = readFileSync(new URL("../lib/adminRouteChunks.ts", import.meta.url), "utf8");
    expect(app).toContain('<Route path={"/operations/finance"} component={OperationsFinanceRoute} />');
    expect(app).toContain("hasNativeFinanceAccount(user) ? <LazyOperationsFinance /> : <LazyForbidden />");
    expect(layout).toMatch(/path: "\/operations\/finance",\s*selfAccount: true,\s*chunk: "operationsFinance"/);
    expect(layout).toContain('(item.selfAccount === true && item.path === "/operations/finance" && hasNativeFinanceAccount(user))');
    expect(chunks).toContain('operationsFinance: () => import("@/pages/OperationsFinance")');
    expect(chunks).toContain("LazyOperationsFinance = lazy(pageLoaders.operationsFinance)");
  });
});
