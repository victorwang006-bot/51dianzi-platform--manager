// @vitest-environment jsdom
import * as React from "react";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BusinessScopeProvider } from "../../../../BusinessScope";
import { AdminNewInformationProvider, useAdminNewInformationContext, type AdminNewInformationClient } from "../../../../../lib/adminNewInformation";
import { ADMIN_NEW_INFORMATION_MODULES } from "@shared/adminNewInformation";

const runtime = vi.hoisted(() => ({
  orders: [] as any[], detail: null as any, mall: [] as any[],
  listError: null as any, detailError: null as any, mallError: null as any,
  listPending: null as Promise<any> | null, detailPending: null as Promise<any> | null,
  userId: 7, authenticated: true, loginDisabled: false, authLoading: false,
  nativeReads: vi.fn(), fetchDetail: vi.fn(), mutate: vi.fn(),
}));
vi.mock("../../../../api/business-auth", () => ({ useAuth: () => ({
  user: { id: runtime.userId, name: "当前销售员", loginDisabled: runtime.loginDisabled },
  isAuthenticated: runtime.authenticated, loading: runtime.authLoading,
}) }));
vi.mock("../../../../api/business-trpc", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  const { useBusinessScope } = await import("../../../../BusinessScope");
  const query = (name: string) => ({
    useQuery: (input?: any, options: any = {}) => {
      const scope = useBusinessScope();
      return useQuery({
        queryKey: ["syntheticBusiness", scope.storageScope, name, input ?? null],
        queryFn: async () => {
          runtime.nativeReads(name, input);
          if (name === "list") {
            if (runtime.listError) throw runtime.listError;
            return runtime.listPending ?? { items: runtime.orders, total: runtime.orders.length };
          }
          if (name === "get") {
            if (runtime.detailError) throw runtime.detailError;
            return runtime.detailPending ?? runtime.detail;
          }
          if (name === "sellerOrders") {
            if (runtime.mallError) throw runtime.mallError;
            return runtime.mall;
          }
          if (name === "expressCos" || name === "tracks") return [];
          return { items: [], total: 0 };
        },
        retry: false, staleTime: Infinity, ...options,
      });
    },
    useMutation: () => ({ mutateAsync: runtime.mutate, mutate: runtime.mutate, isPending: false }),
    fetch: runtime.fetchDetail, invalidate: vi.fn(),
  });
  const api = new Proxy({}, { get: (_, name: string) => query(name) });
  const utils = { crmSalesOrder: api, order: api };
  return { trpc: { useUtils: () => utils, crmSalesOrder: api, order: api } };
});
vi.mock("../components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) => open ? children : null,
  DialogContent: React.forwardRef(({ children, ...props }: any, ref: any) => h("section", { role: "dialog", ref, className: props.className }, children)),
  DialogHeader: ({ children }: any) => children,
  DialogTitle: ({ children }: any) => h("h2", {}, children),
}));
vi.mock("../components/companyStock/SalesCustomerPicker", () => ({ SalesCustomerPicker: () => null }));
vi.mock("../components/customers/CustomerCreateForm", () => ({ CustomerCreateForm: () => null }));
vi.mock("../components/companyStock/CompanyStockShipmentForm", () => ({ CompanyStockShipmentForm: () => h("span", {}, "原出货组件") }));
vi.mock("../../../../BusinessContentFrame", () => ({ default: ({ children }: any) => h("div", {}, children) }));
vi.mock("../components/LogisticsDialog", () => ({ default: () => null }));
vi.mock("../components/WaybillOcrUploader", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
import { BusinessSalesOrdersPage, __sv2_Editor } from "./BusinessSalesOrdersPage";
import OutboundManagement from "./OutboundManagement";

class Observer {
  static all: Observer[] = [];
  targets = new Set<Element>();
  constructor(public callback: IntersectionObserverCallback) { Observer.all.push(this); }
  observe(el: Element) { this.targets.add(el); }
  unobserve(el: Element) { this.targets.delete(el); }
  disconnect() { this.targets.clear(); }
  fire() {
    this.callback([...this.targets].map(target => ({ target, isIntersecting: true, intersectionRatio: 1 })) as IntersectionObserverEntry[], this as any);
  }
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
function businessOrder(id = 11, version = 1) {
  return { id, version, customerId: 1, customerName: "合成客户", responsibleName: "订单负责人", createdByName: "旧创建人", sourceType: "company_stock", status: "confirmed", orderNumber: `SYNTHETIC-${id}`, createdAt: "2026-11-26", dueDate: "2026-12-10", salesTaxMode: "tax_included", confirmationNote: "合成确认", orderedQty: 3, shippedQty: 0, totalAmount: "37.0200", paidAmount: "0", monthlyAmount: "0", items: [{ id: 21, partNumber: `PN-${version}`, brand: "TI", orderedQty: 3, shippedQty: 0, unitPrice: "12.3400" }], companyStockAllocations: [{ orderItemId: 21, lotId: 1, qty: 3, releasedQty: 0, consumedQty: 0 }], expenseItems: [], salesExpenses: "0", payments: [], shipments: [], audits: [], profitBreakdown: { costAmount: "20.0000", netProfit: "14.8074" }, commissionPreview: { rate: 15, estimatedAmount: "2.2200" } };
}
function mallOrder(id = 21) {
  return { id, orderNo: `MALL-${id}`, buyerCompanyName: "商城买家公司", buyerDisplayName: "买家", status: "pending", totalAmount: "37.0200", taxAmount: "1", shippingFee: "0", receiver: "收货人", receiverPhone: "12345678", receiverAddress: "测试地址", createdAt: new Date("2026-11-26"), payMethod: "corp", deliveryMethod: "express", items: [{ id: 1, partNumber: "MALL-PN", unitPrice: "12.34", qty: 3 }] };
}
let root: Root, host: HTMLDivElement, adminClient: QueryClient, businessClient: QueryClient, api: AdminNewInformationClient;
let header: any, inspected: Set<string>, receiptEpoch: number;
function Header() {
  header = useAdminNewInformationContext();
  return h("output", { "data-testid": "native-sales-summary" }, header.summary.count("sales"));
}
type RenderOptions = { mode?: "list" | "editor" | "mall"; state?: "verified" | "revalidating"; admin?: number; authorization?: string; merchant?: number; ready?: boolean; embedded?: any; session?: any; canRead?: boolean };
async function render(options: RenderOptions = {}) {
  const { mode = "list", state = "verified", admin = 101, authorization = "auth-v1", merchant = 30061, ready = true, embedded, session = { id: 11 }, canRead = true } = options;
  const page = mode === "editor" ? h(__sv2_Editor, { session, enabled: ready && state === "verified", embedded, onClose: vi.fn(), onChanged: vi.fn() })
    : mode === "mall" ? h(OutboundManagement, {}) : h(BusinessSalesOrdersPage, { ready, state: {}, embedded });
  await act(async () => root.render(h(QueryClientProvider, { client: adminClient },
    h(AdminNewInformationProvider, { accountKey: admin, canRead, client: api, moduleCanRead: { sales: canRead } },
      h(Header), h(QueryClientProvider, { client: businessClient },
        h(BusinessScopeProvider, { merchantId: merchant, staffPrincipal: { status: "ready", frontendUserId: 7, user: { id: 7, name: "当前销售员" } as any, adminAccountId: 101, enterpriseId: 1, bindingVersion: 1 }, contextVerificationState: state, authorizationVersion: authorization }, page))))));
  await tick();
}
async function tick(ms = 80) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
async function visible() { await act(async () => Observer.all.forEach(o => o.fire())); await tick(); }
function button(text: string) { return [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === text)!; }
async function click(text: string) { await act(async () => button(text).click()); await tick(); }
async function refetch(name: string) { await act(async () => { await businessClient.invalidateQueries({ predicate: q => q.queryKey[2] === name }); }); await tick(); }
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers(); vi.clearAllMocks(); sessionStorage.clear();
  Object.assign(runtime, { orders: [businessOrder()], detail: businessOrder(), mall: [mallOrder()], listError: null, detailError: null, mallError: null, listPending: null, detailPending: null, userId: 7, authenticated: true, loginDisabled: false, authLoading: false });
  runtime.fetchDetail.mockImplementation(async () => runtime.detail);
  runtime.mutate.mockResolvedValue({}); Observer.all = [];
  vi.stubGlobal("IntersectionObserver", Observer);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 16));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
    return { x: 20, y: 20, left: 20, top: 20, width: 600, height: 80, right: 620, bottom: 100, toJSON() {} } as DOMRect;
  });
  adminClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  businessClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  inspected = new Set(); receiptEpoch = 1;
  api = {
    summary: vi.fn(async () => ({ modules: Object.fromEntries(ADMIN_NEW_INFORMATION_MODULES.map(module => [module, { count: 3, available: true }])) as any })),
    inspect: vi.fn(async input => ({ items: input.refs.map(id => { inspected.add(id); return { id, isNew: true, version: "native-sales-v1", receipt: `native-receipt-${receiptEpoch}:${id}` }; }) })),
    markDisplayed: vi.fn(async input => ({ marked: input.receipts.length, accepted: input.receipts.length })),
  };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); adminClient.clear(); businessClient.clear();
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});

describe("业务销售真实页面 + 原始新信息hook", () => {
  it("成功可视list确认crm-sales引用，复用跨QueryClient summary失效链", async () => {
    await render(); expect(api.inspect).toHaveBeenCalledWith({ module: "sales", refs: ["crm-sales:11"], scope: "30061" }, expect.anything());
    expect(api.markDisplayed).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("重新核验新信息");
    expect(button("重试")).toBeUndefined();
    expect(host.querySelector(".__sv2_toolbar .__sv2_summary")?.textContent).toContain("订单金额¥37.02");
    expect(host.querySelector(".__sv2_toolbar .__sv2_summary")?.textContent).toContain("待收款¥37.02");
    expect(host.querySelector(".__sv2_toolbar .__sv2_summary")?.textContent).not.toContain("毛利");
    expect(host.querySelector(".__sv2_toolbar .__sv2_summary")?.textContent).not.toContain("净利润");
    expect([...host.querySelectorAll("thead th")].map(th => th.textContent?.trim())).toEqual([
      "订单号 / 日期", "客户", "料号 / 入库单号", "数量 / 单价", "订单金额", "收款", "出货", "负责人", "操作",
    ]);
    const summaries = vi.mocked(api.summary).mock.calls.length;
    await visible(); expect(api.markDisplayed).toHaveBeenCalledWith({ receipts: ["native-receipt-1:crm-sales:11"] }, expect.anything());
    expect(vi.mocked(api.summary).mock.calls.length).toBeGreaterThan(summaries);
    expect(host.querySelector(".__sv2_owner_cell")?.textContent).toBe("订单负责人");
  });
  it("真实编辑器只在成功明细渲染且可视后确认，不在click/loading/预取时确认", async () => {
    const pending = deferred<any>(); runtime.detailPending = pending.promise;
    await render({ mode: "editor" }); await visible();
    expect(host.textContent).toContain("正在读取订单"); expect(api.markDisplayed).not.toHaveBeenCalled(); expect(api.inspect).not.toHaveBeenCalled();
    await act(async () => { pending.resolve(runtime.detail); }); await tick();
    expect(host.textContent).toContain("客户与交付"); expect(host.textContent).toContain("订单负责人");
    expect(api.markDisplayed).not.toHaveBeenCalled(); await visible(); expect(api.markDisplayed).toHaveBeenCalledOnce();
  });
  it("list点击订单不直接ack，detail成功可视路径复用同receipt去重", async () => {
    await render(); await click("SYNTHETIC-11"); expect(api.markDisplayed).not.toHaveBeenCalled();
    expect(host.textContent).toContain("销售订单详情"); await visible(); expect(api.markDisplayed).toHaveBeenCalledOnce();
  });
  it("失败确认不会自动重放，真实详情重试先取得新receipt", async () => {
    vi.mocked(api.markDisplayed).mockRejectedValueOnce(new Error("expired receipt"));
    await render({ mode: "editor" }); await visible(); expect(api.markDisplayed).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("新信息确认失败"); await tick(1500); expect(api.markDisplayed).toHaveBeenCalledOnce();
    receiptEpoch = 2; await click("重试"); await visible();
    expect(vi.mocked(api.markDisplayed).mock.calls[1][0]).toEqual({ receipts: ["native-receipt-2:crm-sales:11"] });
  });
  it("详情读取error不inspect/ack，实际重新读取成功后恢复确认", async () => {
    runtime.detailError = new Error("NetworkError"); await render({ mode: "editor" }); await visible();
    expect(api.inspect).not.toHaveBeenCalled(); expect(api.markDisplayed).not.toHaveBeenCalled(); expect(button("重新读取")).toBeDefined();
    runtime.detailError = null; await click("重新读取"); await visible(); expect(api.markDisplayed).toHaveBeenCalledOnce();
  });
  it("inspect失败提供显式重试，fresh inspect成功后才ack", async () => {
    vi.mocked(api.inspect).mockRejectedValueOnce(new Error("inspect unavailable"));
    await render(); await visible(); expect(host.textContent).toContain("新信息确认失败"); expect(api.markDisplayed).not.toHaveBeenCalled();
    await click("重试"); await visible(); expect(api.markDisplayed).toHaveBeenCalledOnce();
  });
  it("同身份授权后台revalidating保留行与汇总但所有写/ack仍禁", async () => {
    await render(); const summary = host.querySelector(".__sv2_summary")?.textContent;
    await render({ state: "revalidating" }); await visible();
    expect(host.textContent).toContain("SYNTHETIC-11"); expect(host.textContent).toContain("PN-1");
    expect(host.querySelector(".__sv2_summary")?.textContent).toBe(summary);
    expect(button("新建业务订单").disabled).toBe(true); expect(button("收款").disabled).toBe(true); expect(button("出货").disabled).toBe(true);
    expect(api.markDisplayed).not.toHaveBeenCalled(); expect(runtime.mutate).not.toHaveBeenCalled();
  });
  it("已打开详情在同identity后台复核保留净利润和表单但写禁", async () => {
    await render({ mode: "editor" }); const original = host.querySelector<HTMLInputElement>('[aria-label="下单日期"]')!.value;
    await render({ mode: "editor", state: "revalidating" }); await visible();
    expect(host.textContent).toContain("客户与交付"); expect(host.textContent).toContain("订单利润");
    expect(host.querySelector<HTMLInputElement>('[aria-label="下单日期"]')!.value).toBe(original);
    expect(host.querySelector<HTMLInputElement>('[aria-label="下单日期"]')!.disabled).toBe(true);
    await click("保存修改"); expect(runtime.mutate).not.toHaveBeenCalled(); expect(api.markDisplayed).not.toHaveBeenCalled();
  });
  it.each(["initial", "authorization", "merchant", "customer", "error", "login"])("%s不能复用成功列表", async kind => {
    if (kind !== "initial") await render();
    const options: RenderOptions = { state: "revalidating" };
    if (kind === "authorization") options.authorization = "revoked-auth-v2";
    if (kind === "merchant") options.merchant = 30062;
    if (kind === "customer") options.embedded = { customer: { id: 2 }, canRead: true };
    if (kind === "error") { runtime.listError = new Error("denied"); await refetch("list"); }
    if (kind === "login") runtime.userId = 8;
    await render(options); await visible();
    expect(host.textContent).not.toContain("SYNTHETIC-11"); expect(host.textContent).not.toContain("PN-1");
    expect(host.querySelector(".__sv2_summary")?.textContent).not.toContain("¥37.02");
    expect(api.markDisplayed).not.toHaveBeenCalled(); expect(button("新建业务订单").disabled).toBe(true);
  });
  it("不同原admin账号拒绝list和详情确认，授权撤销不清他人", async () => {
    await render({ admin: 102 }); await visible(); expect(api.inspect).not.toHaveBeenCalled(); expect(api.markDisplayed).not.toHaveBeenCalled();
    await render({ mode: "editor", admin: 102 }); await visible(); expect(api.inspect).not.toHaveBeenCalled();
    await render({ mode: "editor", admin: 101, canRead: false }); await visible(); expect(api.markDisplayed).not.toHaveBeenCalled();
  });
  it("后台一次提供六行安全items/financials时不二次get，旧负责人字段兼容", async () => {
    runtime.orders = Array.from({ length: 6 }, (_, k) => ({ ...businessOrder(100 + k), responsibleName: undefined }));
    await render(); expect(host.querySelectorAll("[data-order-id]")).toHaveLength(6);
    expect(runtime.fetchDetail).not.toHaveBeenCalled();
    expect([...host.querySelectorAll(".__sv2_owner_cell")].every(el => el.textContent === "旧创建人")).toBe(true);
    expect(host.querySelector(".__sv2_summary")?.textContent).toContain("¥222.12");
    expect(host.querySelector(".__sv2_summary")?.textContent).not.toContain("毛利");
    expect(host.querySelector(".__sv2_summary")?.textContent).not.toContain("净利润");
  });
  it("不采用旧版本或另一customer的按条预取响应，预取本身不ack", async () => {
    runtime.orders = [{ ...businessOrder(113, 2), items: undefined, profitBreakdown: undefined }];
    runtime.detail = businessOrder(113, 1);
    await render();
    // Only the legacy detail observer is fired, not the unread row observer.
    await act(async () => Observer.all.filter(o => o.targets.size && [...o.targets].every(el => el.hasAttribute("data-order-id")) && Observer.all.indexOf(o) > 0).forEach(o => o.fire()));
    await tick(); expect(runtime.fetchDetail).toHaveBeenCalled();
    expect(host.querySelector('[data-order-id="113"]')?.textContent).not.toContain("PN-1");
    expect(api.markDisplayed).not.toHaveBeenCalled();
  });
  it("嵌入customer授权撤销即时遮蔽成功行和汇总", async () => {
    const embedded = { customer: { id: 1 }, contextIdentityKey: "customer-context", canRead: true, canWrite: true };
    await render({ embedded }); expect(host.textContent).toContain("SYNTHETIC-11");
    await render({ embedded: { ...embedded, canRead: false }, state: "revalidating" }); await visible();
    expect(host.textContent).not.toContain("SYNTHETIC-11"); expect(host.querySelector(".__sv2_summary")?.textContent).not.toContain("¥37.02");
    expect(api.markDisplayed).not.toHaveBeenCalled();
  });
  it("普通refresh不先清明细；新版本仅替换自身，旧摘要仍按可视预取兼容且预取不ack", async () => {
    const first = businessOrder(), second = businessOrder(12);
    runtime.orders = [{ ...first, items: undefined, profitBreakdown: undefined }, second]; runtime.detail = first;
    await render(); await visible(); expect(runtime.fetchDetail).toHaveBeenCalled(); expect(host.textContent).toContain("PN-1");
    const before = host.querySelector(".__sv2_summary")?.textContent;
    const pending = deferred<any>(); runtime.listPending = pending.promise;
    await act(async () => button("刷新").click()); await tick();
    expect(host.textContent).toContain("PN-1"); expect(host.textContent).not.toContain("正在读取订单");
    expect(host.querySelector(".__sv2_summary")?.textContent).toBe(before);
    runtime.detail = businessOrder(11, 2);
    await act(async () => { pending.resolve({ items: [{ ...runtime.detail, items: undefined, profitBreakdown: undefined }, second], total: 2 }); });
    await tick(); await visible();
    expect(host.querySelector('[data-order-id="11"]')?.textContent).toContain("PN-2");
    expect(host.querySelector('[data-order-id="12"]')?.textContent).toContain("PN-1");
  });
  it("仅Finance移除提成金额/比例/档位，订单净利润仍扣既有提成", async () => {
    await render({ mode: "editor" });
    const panel = [...host.querySelectorAll("section")].find(el => el.querySelector("strong")?.textContent === "订单利润")!;
    expect(panel.textContent).toContain("净利润¥12.59");
    expect(panel.textContent).toContain("采购成本¥20.00"); expect(panel.textContent).toContain("毛利¥14.81");
    expect(panel.querySelector(".__sv2_com")).toBeNull(); expect(panel.querySelector(".__sv2_tiers")).toBeNull();
    expect(panel.textContent).not.toMatch(/销售提成|15%|18%|20%/);
    expect(host.textContent).toContain("销售费用"); expect(button("登记收款 ›")).toBeDefined(); expect(button("登记出货 ›")).toBeDefined();
  });
});

describe("商城出库真实UI + 原始新信息hook", () => {
  it("保留list可视确认order引用", async () => {
    await render({ mode: "mall" }); expect(api.markDisplayed).not.toHaveBeenCalled();
    expect(button("重试")).toBeUndefined(); expect(host.textContent).not.toContain("重新核验");
    expect(host.querySelector(".sales-order-list-toolbar")).toBeNull();
    expect(host.querySelector(".sales-order-information-error")).toBeNull();
    await visible();
    expect(api.markDisplayed).toHaveBeenCalledWith({ receipts: ["native-receipt-1:order:21"] }, expect.anything());
    expect(button("重试")).toBeUndefined();
  });
  it.each(["inspect", "markDisplayed"] as const)("商城list真实%s失败才在提示内提供重试，fresh receipt成功后移除", async failure => {
    vi.mocked(api[failure]).mockRejectedValueOnce(new Error("unavailable"));
    await render({ mode: "mall" }); await visible();
    expect(host.querySelector('.sales-order-information-error[role="alert"]')?.textContent).toContain("新信息确认失败");
    expect(button("重试").closest('[role="alert"]')).toBe(host.querySelector(".sales-order-information-error"));
    expect(host.textContent).not.toContain("重新核验");
    const attempts = vi.mocked(api[failure]).mock.calls.length;
    await tick(1500); expect(vi.mocked(api[failure]).mock.calls.length).toBe(attempts);
    receiptEpoch = 2; await click("重试"); await visible();
    expect(api.markDisplayed).toHaveBeenLastCalledWith({ receipts: ["native-receipt-2:order:21"] }, expect.anything());
    expect(host.querySelector(".sales-order-information-error")).toBeNull();
    expect(button("重试")).toBeUndefined();
  });
  it("click不ack，成功可视详情独立确认并触发native summary失效", async () => {
    await render({ mode: "mall" }); await click("MALL-21");
    expect(host.querySelector('[aria-labelledby="outbound-detail-title"]')?.textContent).toContain("商城买家公司");
    expect(button("重试")).toBeUndefined(); expect(host.textContent).not.toContain("重新核验");
    expect(api.markDisplayed).not.toHaveBeenCalled();
    // Observe only the actual detail: leave the native list offscreen/unobserved.
    await act(async () => Observer.all.filter(o => [...o.targets].some(el => el.getAttribute("aria-labelledby") === "outbound-detail-title")).forEach(o => o.fire()));
    await tick(); expect(api.markDisplayed).toHaveBeenCalledOnce();
  });
  it("商城详情失败后显式取得fresh receipt，不自动重放或mark-all", async () => {
    vi.mocked(api.markDisplayed).mockRejectedValueOnce(new Error("expired"));
    await render({ mode: "mall" }); await click("MALL-21");
    const fireDetail = async () => { await act(async () => Observer.all.filter(o => [...o.targets].some(el => el.getAttribute("aria-labelledby") === "outbound-detail-title")).forEach(o => o.fire())); await tick(); };
    await fireDetail(); expect(host.textContent).toContain("新信息确认失败"); await tick(1500); expect(api.markDisplayed).toHaveBeenCalledOnce();
    const detailRetry = host.querySelector<HTMLButtonElement>('[aria-labelledby="outbound-detail-title"] [role="alert"] button')!;
    expect(detailRetry.textContent).toBe("重试");
    expect(host.textContent).not.toContain("重新核验");
    receiptEpoch = 2; await act(async () => detailRetry.click()); await tick(); await fireDetail();
    expect(vi.mocked(api.markDisplayed).mock.calls[1][0]).toEqual({ receipts: ["native-receipt-2:order:21"] });
    expect(host.querySelector(".sales-order-information-error")).toBeNull();
    expect(button("重试")).toBeUndefined();
  });
  it("商城读取error提供retry且不确认；原admin身份不匹配拒绝", async () => {
    runtime.mallError = new Error("NetworkError"); await render({ mode: "mall" }); await visible();
    expect(api.markDisplayed).not.toHaveBeenCalled(); expect(host.textContent).toContain("订单读取失败");
    runtime.mallError = null; await click("重新读取订单"); await visible(); expect(api.markDisplayed).toHaveBeenCalledOnce();
    vi.mocked(api.inspect).mockClear(); vi.mocked(api.markDisplayed).mockClear();
    await render({ mode: "mall", admin: 102 }); await visible(); expect(api.inspect).not.toHaveBeenCalled(); expect(api.markDisplayed).not.toHaveBeenCalled();
  });
});
