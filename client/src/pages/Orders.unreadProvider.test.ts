import fs from "node:fs";
import vm from "node:vm";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
// @ts-expect-error Exact production static patcher is JavaScript.
import { D, parse, nodes, ts, wrapOrdersProvider, patchMenuRuntime } from "../../../deploy/orders-unread-repair-20261214/build.mjs";
import { getAdminSalesEntryCount } from "../components/admin/AdminNewInformationMenuBadge";
const baseline = fs.readFileSync(D + "/baseline/orders.js", "utf8");
const repaired = wrapOrdersProvider(baseline);
const Success = { isSuccess: true, isError: false, isFetching: false, isPlaceholderData: false, isFetchedAfterMount: true, isLoading: false };
const order = { id: 90185, orderNo: "SYNTHETIC-UNREAD", status: "cancel", totalAmount: "25", createdAt: "2026-11-21 16:08:56", buyerId: 1, sellerId: 2 };
function render(text: string, query = { ...Success, data: { rows: [order], total: 1 } } as any) {
  const ProviderContext = React.createContext(false);
  const calls: any[] = [];
  let layouts = 0;
  const a = parse(text), list = nodes(a, (n: any) => ts.isFunctionDeclaration(n) && ["ls", "__niOrdersListContent"].includes(n.name?.text));
  const context: Record<string, any> = {};
  const Component = ({ children }: any) => React.createElement("section", null, children);
  for (const fn of list) for (const n of nodes(fn, (x: any) => ts.isIdentifier(x))) context[n.text] = Component;
  const jsx = (type: any, props: any, key: any) => React.createElement(type, { ...props, key });
  Object.assign(context, {
    React, Math, Object, Boolean, Number, String, Array, Promise, undefined,
    f: React, H: () => ["/orders", () => {}],
    s: { jsx, jsxs: jsx },
    v: ({ children }: any) => { layouts++; return React.createElement(ProviderContext.Provider, { value: true }, children); },
    C: { order: {
      list: { useQuery: () => ({ ...query, refetch() {} }) },
      stats: { useQuery: () => ({ ...Success, data: { statusCounts: {}, totalOrders: 1 }, refetch() {} }) },
    } },
    S: { cancel: { label: "已取消", className: "" }, paid: { label: "待发货", className: "" } },
    m: () => "¥25", k: () => "2026-11-21",
    __NI: {
      useAdminNewInformationContextRows(options: any) {
        const providerPresent = React.useContext(ProviderContext);
        calls.push({ providerPresent, ...options });
        return { getRow: () => ({ isNew: providerPresent && options.listReady, ref: () => {} }) };
      },
      AdminNewInformationRowBadge: ({ isNew }: any) => isNew ? React.createElement("span", { "data-test-new": "true" }, "新") : null,
    },
  });
  const Main = vm.runInNewContext(list.map((n: any) => n.getText(a)).join("\n") + "\nls;", context);
  return { html: renderToStaticMarkup(React.createElement(Main)), calls, layouts };
}
describe("real production Orders notification Provider ancestry", () => {
  it("reproduces original hook running above its own DashboardLayout", () => {
    const r = render(baseline);
    expect(r.calls).toEqual([{ providerPresent: false, module: "sales", refs: ["order:90185"], listReady: true }]);
    expect(r.html).not.toContain('data-test-new="true"');
  });
  it("renders the repaired content as a React child under exactly one Provider", () => {
    const r = render(repaired.result);
    expect(r.calls).toEqual([{ providerPresent: true, module: "sales", refs: ["order:90185"], listReady: true }]);
    expect(r.html).toContain('data-test-new="true"');
    expect(r.layouts).toBe(1);
  });
  it("keeps cold loading ineligible to acknowledge and preserves no-data safety", () => {
    const r = render(repaired.result, { ...Success, data: undefined, isLoading: true, isSuccess: false, isFetching: true });
    expect(r.calls[0]).toMatchObject({ providerPresent: true, refs: [], listReady: false });
    expect(r.html).not.toContain('data-test-new="true"');
  });
  it("does not change the detail function or order route dispatch", () => {
    const old = parse(baseline), next = parse(repaired.result);
    for (const name of ["ds", "ks"]) {
      const get = (a: any) => nodes(a, (n: any) => ts.isFunctionDeclaration(n) && n.name?.text === name)[0].getText(a);
      expect(get(next)).toBe(get(old));
    }
  });
});
describe("sales notification entry projections", () => {
  const data = { available: true, count: 4, children: { platform: 1, mall: 1, business: 2 } };
  it("platform-only unread never creates a seller or sales-parent red badge", () => {
    const x = { available: true, count: 1, children: { platform: 1 } };
    expect(getAdminSalesEntryCount(x, 1, "platform")).toBe(1);
    expect(getAdminSalesEntryCount(x, 1, "mall")).toBe(0);
    expect(getAdminSalesEntryCount(x, 1)).toBe(0);
  });
  it("uses the matching child and excludes platform from sales-parent count", () => {
    expect(getAdminSalesEntryCount(data, 4, "mall")).toBe(1);
    expect(getAdminSalesEntryCount(data, 4, "business")).toBe(2);
    expect(getAdminSalesEntryCount(data, 4, "platform")).toBe(1);
    expect(getAdminSalesEntryCount(data, 4)).toBe(3);
  });
  it("does not turn denied/unknown projection into a successful zero", () => {
    expect(getAdminSalesEntryCount({ count: 1, available: false, children: { mall: 1 } }, 1, "platform")).toBeUndefined();
    expect(getAdminSalesEntryCount(data, undefined, "mall")).toBeUndefined();
  });
  it("production runtime patches only its menu function and parses", () => {
    const s = fs.readFileSync(D + "/baseline/runtime.js", "utf8"), result = patchMenuRuntime(s);
    expect(result.changes).toHaveLength(1);
    expect(result.result).toContain('r==="platform"?"平台订单":Su[e]');
    parse(result.result);
  });
});
