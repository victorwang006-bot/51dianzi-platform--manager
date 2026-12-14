// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({
  scope: "A",
  authorizationVersion: "v1",
  verified: true,
  authenticated: true,
  inputs: [] as Array<{ name: string; input: any; options: any }>,
  context: {} as Record<string, any>,
  customers: {} as Record<string, any>,
  contextRefetch: vi.fn(),
  listRefetch: vi.fn(),
}));
vi.mock("../../../../../../BusinessScope", () => ({
  businessStorageScope: () => runtime.scope,
  useBusinessScope: () => ({
    storageScope: runtime.scope,
    merchantId: 1,
    frontUser: { id: 7 },
    staffPrincipal: { status: "ready", frontendUserId: 7 },
    contextVerification: {
      state: runtime.verified ? "verified" : "revalidating",
      identity: runtime.scope,
      authorizationVersion: runtime.authorizationVersion,
    },
  }),
}));
vi.mock("../../../../../../api/business-auth", () => ({
  useAuth: () => ({
    user: { id: 7 },
    loading: false,
    isAuthenticated: runtime.authenticated,
  }),
}));
vi.mock("../../../../../../api/business-trpc", () => {
  const query = (name: "context" | "customers") => ({
    useQuery: (input: any, options: any) => {
      runtime.inputs.push({ name, input, options });
      return {
        isSuccess: true,
        isFetching: false,
        isError: false,
        isPlaceholderData: false,
        isFetchedAfterMount: true,
        refetch:
          name === "context" ? runtime.contextRefetch : runtime.listRefetch,
        ...runtime[name],
      };
    },
  });
  return {
    trpc: { customer: { context: query("context"), list: query("customers") } },
  };
});
import { SalesCustomerPicker } from "../SalesCustomerPicker";

let root: Root;
let host: HTMLDivElement;
const onSelect = vi.fn();
const onQuickCreate = vi.fn();
const customer = {
  id: 11,
  name: "合成客户甲",
  assignedName: "负责人甲",
  pickerProvenance: { teamName: "团队甲" },
};
function render(
  extra: Partial<React.ComponentProps<typeof SalesCustomerPicker>> = {}
) {
  act(() =>
    root.render(
      React.createElement(SalesCustomerPicker, {
        enabled: true,
        onSelect,
        onQuickCreate,
        ...extra,
      })
    )
  );
}
function button(text: string) {
  const node = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    value => value.textContent?.trim() === text
  );
  if (!node) throw new Error(`Missing button: ${text}`);
  return node;
}
function click(text: string) {
  act(() => button(text).click());
}
function fill(value: string) {
  const input = host.querySelector<HTMLInputElement>(
    '[aria-label="搜索有权限客户"]'
  )!;
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function range(value: string) {
  const select = host.querySelector<HTMLSelectElement>(
    '[aria-label="客户搜索范围"]'
  )!;
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
function search(term = "合成客户甲") {
  fill(term);
  click("搜索");
}
function expectNoResults() {
  expect(host.querySelector("table, thead, th")).toBeNull();
  expect(host.querySelector('[aria-label="客户搜索结果分页"]')).toBeNull();
  expect(host.textContent).not.toContain("选择客户");
  expect(host.textContent).not.toContain("上一页");
  expect(host.textContent).not.toContain("下一页");
}
function latestList() {
  return runtime.inputs.filter(value => value.name === "customers").at(-1)!;
}
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(runtime, {
    scope: "A",
    authorizationVersion: "v1",
    verified: true,
    authenticated: true,
    inputs: [],
    context: {
      data: {
        actorUserId: 7,
        canReadEnterprise: true,
        salesOrderPicker: { scope: "team", teamName: "团队甲" },
      },
    },
    customers: { data: { items: [customer], total: 1 } },
  });
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("No network permitted");
    })
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("SalesCustomerPicker actual DOM with offline query transport", () => {
  it("has no empty table, headers or pager before an explicit search, even with cached rows", () => {
    render();
    expectNoResults();
    expect(host.textContent).not.toContain("输入关键词搜索客户");
    expect(button("搜索").disabled).toBe(true);
    expect(button("录入").disabled).toBe(false);
    expect(latestList().options.enabled).toBe(false);
    fill("  合成客户甲  ");
    expectNoResults();
    expect(latestList().options.enabled).toBe(false);
    click("录入");
    expect(onQuickCreate).toHaveBeenCalledWith("合成客户甲");
  });

  it("supports Enter, the search button, repeated-search refetch and selecting actual results", () => {
    render();
    fill("  合成客户甲  ");
    act(() =>
      host.querySelector("input")!.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        })
      )
    );
    expect(latestList()).toMatchObject({
      input: {
        keyword: "合成客户甲",
        scope: "mine",
        salesOrderPicker: "current_team",
        archived: false,
        page: 1,
        pageSize: 10,
        expectedActorUserId: 7,
      },
      options: { enabled: true, retry: false, placeholderData: undefined },
    });
    expect(host.querySelector('table[aria-label="有权限客户"]')).not.toBeNull();
    expect(host.textContent).toContain("负责人甲");
    expect(host.textContent).toContain("团队甲");
    expect(host.querySelector("nav")).toBeNull();
    click("搜索");
    expect(runtime.listRefetch).toHaveBeenCalledOnce();
    click("选择客户");
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledWith(customer);
  });

  it("overrides the shared 780px minimum only inside this picker", () => {
    const style = document.createElement("style");
    const pickerCss = readFileSync(
      "client/src/business/platform/client/src/components/companyStock/SalesCustomerPicker.css",
      "utf8"
    );
    style.textContent = `.company-stock-table { min-width: 780px; }\n${pickerCss}`;
    document.head.append(style);
    const otherTable = document.createElement("table");
    otherTable.className = "company-stock-table";
    document.body.append(otherTable);
    try {
      render();
      search();
      const table = host.querySelector("table")!;
      expect(getComputedStyle(table).minWidth).toBe("0");
      expect(getComputedStyle(table).width).toBe("100%");
      expect(getComputedStyle(table).tableLayout).toBe("fixed");
      expect(getComputedStyle(otherTable).minWidth).toBe("780px");
    } finally {
      style.remove();
      otherTable.remove();
    }
  });

  it("leaves parent-controlled collapse intact after a real result is selected", () => {
    function Parent() {
      const [selected, setSelected] = React.useState<any>(null);
      return selected
        ? React.createElement("span", { "data-selected": true }, selected.name)
        : React.createElement(SalesCustomerPicker, {
            enabled: true,
            onSelect: setSelected,
          });
    }
    act(() => root.render(React.createElement(Parent)));
    search();
    click("选择客户");
    expect(host.querySelector("[data-selected]")?.textContent).toBe(
      customer.name
    );
    expect(host.querySelector(".sales-customer-picker")).toBeNull();
  });

  it("offers keyword-based entry only for a verified empty result, without pagination", () => {
    runtime.customers.data = { items: [], total: 0 };
    render();
    search("  新客户  ");
    expect(host.textContent).toContain("当前范围无匹配客户");
    expect(host.querySelector("nav")).toBeNull();
    click("录入“新客户”");
    expect(onQuickCreate).toHaveBeenCalledOnce();
    expect(onQuickCreate).toHaveBeenCalledWith("新客户");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("immediately fences old rows and page controls when the draft no longer matches the searched keyword", () => {
    runtime.customers.data.total = 21;
    render();
    search();
    expect(host.querySelector("nav")).not.toBeNull();
    fill("新关键词");
    expectNoResults();
    expect(host.textContent).not.toContain(customer.name);
    expect(latestList().options.enabled).toBe(false);
    // A late old transport snapshot must remain hidden while the draft differs.
    render();
    expectNoResults();
    expect(onSelect).not.toHaveBeenCalled();
    fill("");
    expectNoResults();
  });

  it("clears search and old results on range changes and restarts at page one", () => {
    runtime.customers.data.total = 21;
    render();
    search();
    click("下一页");
    expect(latestList().input.page).toBe(2);
    range("enterprise");
    expectNoResults();
    expect(host.querySelector<HTMLInputElement>("input")!.value).toBe("");
    expect(latestList()).toMatchObject({
      input: { keyword: "", page: 1, salesOrderPicker: "enterprise" },
      options: { enabled: false },
    });
    search("全企业客户");
    expect(latestList()).toMatchObject({
      input: { keyword: "全企业客户", page: 1, salesOrderPicker: "enterprise" },
      options: { enabled: true },
    });
    range("current_team");
    expectNoResults();
  });

  it.each(["scope", "authorizationVersion"] as const)(
    "clears old search on %s replacement including A -> B -> A",
    field => {
      render();
      search();
      runtime[field] = "B";
      render();
      expectNoResults();
      expect(host.querySelector<HTMLInputElement>("input")!.value).toBe("");
      runtime[field] = field === "scope" ? "A" : "v1";
      render();
      expectNoResults();
    }
  );

  it("only renders pagination for multiple pages and keeps page/search inputs correct", () => {
    render();
    search();
    runtime.customers.data.total = 10;
    render();
    expect(host.querySelector("nav")).toBeNull();
    runtime.customers.data.total = 11;
    render();
    expect(button("上一页").disabled).toBe(true);
    expect(button("下一页").disabled).toBe(false);
    click("下一页");
    expect(latestList().input.page).toBe(2);
    expect(button("下一页").disabled).toBe(true);
    click("上一页");
    expect(latestList().input.page).toBe(1);
    click("下一页");
    fill("另一个关键词");
    click("搜索");
    expect(latestList().input).toMatchObject({
      keyword: "另一个关键词",
      page: 1,
    });
  });

  it("keeps context failures and retries visible without an empty result table", () => {
    runtime.context.isError = true;
    runtime.context.error = new Error("合成范围读取错误");
    render();
    expectNoResults();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "合成范围读取错误"
    );
    fill("客户甲");
    expect(button("搜索").disabled).toBe(true);
    click("重试");
    expect(runtime.contextRefetch).toHaveBeenCalledOnce();
    runtime.context.isError = false;
    runtime.context.data.salesOrderPicker = undefined;
    render();
    expectNoResults();
    expect(host.textContent).toContain("客户范围暂不可用");
  });

  it("keeps a failed real search retryable without exposing cached results or false empty-entry results", () => {
    render();
    search();
    runtime.customers.isError = true;
    runtime.customers.error = new Error("合成搜索错误");
    render();
    expect(host.querySelector("table")).not.toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "合成搜索错误"
    );
    expect(host.textContent).not.toContain(customer.name);
    expect(host.textContent).not.toContain("当前范围无匹配客户");
    click("重试");
    expect(runtime.listRefetch).toHaveBeenCalledOnce();
  });

  it.each([
    { isFetching: true },
    { isPlaceholderData: true },
    { isFetchedAfterMount: false },
    { isSuccess: false },
  ])(
    "never exposes cached rows or empty-entry results in a nonfresh search: %j",
    state => {
      render();
      search();
      Object.assign(runtime.customers, state);
      render();
      expect(host.querySelector('[role="status"]')?.textContent).toContain(
        "正在核验客户"
      );
      expect(host.textContent).not.toContain(customer.name);
      expect(host.textContent).not.toContain("选择客户");
      expect(host.textContent).not.toContain("当前范围无匹配客户");
      expect(host.querySelector("nav")).toBeNull();
    }
  );

  it.each([
    "contextFetching",
    "contextPlaceholder",
    "unverified",
    "loggedOut",
    "disabled",
    "enterpriseRevoked",
  ])("hides old rows and disables searching when %s", state => {
    render();
    search();
    if (state === "contextFetching") runtime.context.isFetching = true;
    if (state === "contextPlaceholder")
      runtime.context.isPlaceholderData = true;
    if (state === "unverified") runtime.verified = false;
    if (state === "loggedOut") runtime.authenticated = false;
    if (state === "enterpriseRevoked") {
      range("enterprise");
      search();
      runtime.context.data.canReadEnterprise = false;
    }
    render({ enabled: state !== "disabled" });
    expectNoResults();
    expect(button("搜索").disabled).toBe(true);
    expect(latestList().options.enabled).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("does not offer enterprise scope without rights, or select archived customers", () => {
    runtime.context.data.canReadEnterprise = false;
    runtime.customers.data.items = [{ ...customer, archivedAt: "2026-12-01" }];
    render();
    expect(host.querySelector('option[value="enterprise"]')).toBeNull();
    search();
    expect(button("选择客户").disabled).toBe(true);
    click("选择客户");
    expect(onSelect).not.toHaveBeenCalled();
  });
});
