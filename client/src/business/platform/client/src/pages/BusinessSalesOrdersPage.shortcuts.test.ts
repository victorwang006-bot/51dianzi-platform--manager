// @vitest-environment jsdom
import * as React from "react";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Only authentication, transport and unrelated child pickers are mocked. All save,
// review, retry and registration handlers below run in the actual page/editor.
const runtime = vi.hoisted(() => ({
  identity: "shortcut-identity", authorized: true, readError: false,
  details: new Map<number, any>(), list: [] as any[], previews: [] as any[],
  create: vi.fn(), createDemand: vi.fn(), revise: vi.fn(), payment: vi.fn(),
  shipment: vi.fn(), fetch: vi.fn(), refetch: vi.fn(),
}));
vi.mock("../../../../api/business-auth", () => ({ useAuth: () => ({ user: { id: 7, name: "测试销售" }, isAuthenticated: true, loading: false }) }));
vi.mock("../components/companyStock/useCompanyStockSession", () => ({ useCompanyStockScope: () => ({ ready: true, identityKey: runtime.identity, storageScope: "shortcut-scope" }) }));
vi.mock("../../../../BusinessScope", () => ({
  businessStorageScope: () => "shortcut-scope",
  useBusinessScope: () => ({ storageScope: "shortcut-scope", merchantId: 30061,
    frontUser: { id: 7 }, staffPrincipal: { status: "ready", frontendUserId: 7, adminAccountId: 101 },
    contextVerification: { identity: "shortcut-scope", state: "verified", authorizationVersion: runtime.authorized ? "allowed" : "revoked" } }),
}));
vi.mock("../../../../../lib/adminNewInformation", () => ({ useAdminNewInformationContextRows: () => ({
  query: { isError: false, isFetching: false }, getRow: () => ({ ref: () => {}, isNew: false }), retryDisplayed: vi.fn(),
}), useAdminNewInformationRowContext: () => undefined }));
vi.mock("../../../../api/business-trpc", () => {
  const query = (name: string) => ({
    useQuery: (input: any, options: any = {}) => {
      if (name === "previewCompanyStock") runtime.previews.push({ input, enabled: options.enabled });
      const data = name === "get" ? runtime.details.get(input.id)
        : name === "list" ? { items: runtime.list, total: runtime.list.length }
        : name === "companyStockCandidates" ? { items: [{ lotId: 1, partNumber: "SYN-PN", brand: "TI", availableQty: 20 }], total: 1 }
        : name === "candidates" ? { items: [{ id: 81, demandNo: "DEMAND-81", projectName: "合成需求", demandRevision: 2, items: [{ id: 91, partNumber: "SYN-PN", qty: 3, agreedUnitPrice: "10" }] }] }
        : {};
      return { data, isSuccess: name !== "get" || !runtime.readError, isError: name === "get" && runtime.readError,
        isFetching: false, isPlaceholderData: false, refetch: runtime.refetch };
    },
    useMutation: () => ({ mutateAsync: name === "createCompanyStock" ? runtime.create : name === "create" ? runtime.createDemand
      : name === "revise" ? runtime.revise : name === "recordPayment" ? runtime.payment : name === "shipCompanyStock" ? runtime.shipment : vi.fn(), isPending: false }),
    fetch: runtime.fetch, invalidate: vi.fn(),
  });
  const api = new Proxy({}, { get: (_, name: string) => query(name) });
  return { trpc: { useUtils: () => ({ crmSalesOrder: api }), crmSalesOrder: api } };
});
vi.mock("../components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) => open ? children : null,
  DialogContent: ({ children }: any) => h("section", { role: "dialog" }, children),
  DialogHeader: ({ children }: any) => children, DialogTitle: ({ children }: any) => h("h2", {}, children),
}));
vi.mock("../components/companyStock/SalesCustomerPicker", () => ({ SalesCustomerPicker: ({ onSelect }: any) => h("button", { onClick: () => onSelect({ id: 1, name: "合成客户" }) }, "选择合成客户") }));
vi.mock("../components/customers/CustomerCreateForm", () => ({ CustomerCreateForm: () => null }));
vi.mock("../components/companyStock/CompanyStockShipmentForm", () => ({ CompanyStockShipmentForm: ({ order }: any) => h("output", { "data-demand-shipment": order.id, "data-version": order.version }, "需求出货表单") }));
import { BusinessSalesOrdersPage, __sv2_Editor } from "./BusinessSalesOrdersPage";

function order(id = 11, version = 1) {
  return { id, version, customerId: 1, customerName: "合成客户", sourceType: "company_stock", status: "confirmed",
    orderNumber: `SYN-${id}`, createdAt: "2026-12-14", dueDate: null, salesTaxMode: "tax_included", confirmationNote: "历史确认保留",
    orderedQty: 3, shippedQty: 0, totalAmount: "30", paidAmount: "0", monthlyAmount: "0", salesExpenses: "0",
    items: [{ id: 21, partNumber: "SYN-PN", orderedQty: 3, shippedQty: 0, unitPrice: "10" }],
    companyStockAllocations: [{ id: 31, orderItemId: 21, lotId: 1, qty: 3, reservedQty: 3, releasedQty: 0, consumedQty: 0 }],
    expenseItems: [], payments: [], shipments: [], audits: [] };
}
function createOrder(payload: any, demand = false) {
  const data = { ...order(41), confirmationNote: payload.confirmationNote, sourceType: demand ? "demand" : "company_stock" };
  runtime.details.set(data.id, data); runtime.list = [data];
  return { id: data.id, version: data.version, orderNumber: data.orderNumber };
}
function reviseOrder(payload: any) {
  const prev = runtime.details.get(payload.id);
  const items = payload.lines.map((line: any) => ({ ...prev.items.find((i: any) => i.id === line.orderItemId), orderedQty: line.orderedQty, unitPrice: line.unitPrice }));
  const data = { ...prev, version: prev.version + 1, confirmationNote: payload.confirmationNote,
    items, orderedQty: items.reduce((sum: number, i: any) => sum + i.orderedQty, 0),
    totalAmount: String(items.reduce((sum: number, i: any) => sum + i.orderedQty * Number(i.unitPrice), 0)),
    expenseItems: payload.expenses, companyStockAllocations: prev.companyStockAllocations.map((x: any) => ({ ...x, reservedQty: items[0].orderedQty, qty: items[0].orderedQty })),
  };
  runtime.details.set(data.id, data); runtime.list = [data];
  return { id: data.id, version: data.version };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(yes => { resolve = yes; });
  return { promise, resolve };
}
let host: HTMLDivElement, root: Root, onChanged: ReturnType<typeof vi.fn>, onClose: ReturnType<typeof vi.fn>;
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true, IntersectionObserver: class { observe() {} disconnect() {} } });
  vi.clearAllMocks(); sessionStorage.clear();
  Object.assign(runtime, { identity: "shortcut-identity", authorized: true, readError: false, details: new Map([[11, order()]]), list: [], previews: [] });
  runtime.create.mockImplementation(async payload => createOrder(payload));
  runtime.createDemand.mockImplementation(async payload => createOrder(payload, true));
  runtime.revise.mockImplementation(async payload => reviseOrder(payload));
  runtime.fetch.mockImplementation(async ({ id }) => runtime.details.get(id));
  runtime.payment.mockResolvedValue({}); runtime.shipment.mockResolvedValue({});
  onChanged = vi.fn(); onClose = vi.fn();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render(session: any = { id: 11 }, props: any = {}) {
  await act(async () => root.render(h(__sv2_Editor, { session, enabled: true, writeReady: runtime.authorized, onChanged, onClose, ...props })));
}
function button(text: string) {
  const selector = text === "收款" || text === "出货" ? ".__sv2_side .__sv2_registration_button" : "button";
  return [...host.querySelectorAll<HTMLButtonElement>(selector)].find(b => b.textContent?.trim() === text)!;
}
function expectShortcuts(needsSave = false, disabled = false) {
  expect(host.querySelectorAll(".__sv2_side .__sv2_registration_button")).toHaveLength(2);
  for (const text of ["收款", "出货"]) {
    const shortcut = button(text);
    expect(shortcut.tagName).toBe("BUTTON"); expect(shortcut.type).toBe("button");
    expect(shortcut.classList.contains("__sv2_link")).toBe(false);
    expect(shortcut.title).toBe(needsSave ? `保存订单后打开${text}登记` : `登记${text}`);
    expect(shortcut.disabled).toBe(disabled);
  }
  expect(host.querySelector(".__sv2_side")!.textContent).not.toMatch(/保存并登记|登记收款 ›|登记出货 ›/);
}
async function click(text: string) { await act(async () => button(text).click()); }
function field(label: string) { return host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`); }
async function fill(label: string, value: string) {
  const input = field(label)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function newForm(demand = false) {
  await act(async () => root.render(h(BusinessSalesOrdersPage, { ready: true, state: {} })));
  await click("新建业务订单"); await click("选择客户"); await click("选择合成客户");
  if (demand) {
    await click("需求采购"); await act(async () => host.querySelector<HTMLButtonElement>(".__sv2_demand")!.click());
  } else {
    await click("＋ 添加物料"); await act(async () => host.querySelector<HTMLButtonElement>(".__sv2_lot")!.click());
    await fill("第1行销售数量", "3"); await fill("第1行销售单价", "10");
  }
}
function noRegistrations() { expect(field("收款金额")).toBeNull(); expect(field("出货方式")).toBeNull(); expect(host.querySelector("[data-demand-shipment]")).toBeNull(); }
async function addExpense() { await click("＋ 添加费用"); await fill("费用第1行项目", "运费"); await fill("费用第1行金额", "1.2345"); }

describe("真实订单页面保存后登记快捷入口", () => {
  it.each(["payment", "shipment"] as const)("新建%s仅创建一次，外层刷新后打开返回同单并不自动记账/出货", async kind => {
    await newForm();
    expectShortcuts(true);
    expect(field("客户已确认")).toBeNull(); expect(field("客户确认说明")!.value).toBe("");
    await click(kind === "payment" ? "收款" : "出货");
    expect(runtime.create).toHaveBeenCalledOnce(); expect(runtime.createDemand).not.toHaveBeenCalled();
    expect(runtime.create.mock.calls[0][0]).toMatchObject({ customerConfirmed: false, confirmationNote: "" });
    expect(runtime.refetch).toHaveBeenCalled(); expect(host.textContent).toContain("SYN-41");
    expect(kind === "payment" ? field("收款金额")!.value : field("批次1出货数量")!.value).toBe(kind === "payment" ? "30" : "3");
    expect(runtime.payment).not.toHaveBeenCalled(); expect(runtime.shipment).not.toHaveBeenCalled();
    await click(kind === "payment" ? "确认收款" : "确认出货");
    expect((kind === "payment" ? runtime.payment : runtime.shipment).mock.calls[0][0]).toMatchObject({ id: 41, version: 1 });
    expect(runtime.create).toHaveBeenCalledOnce();
  });

  it.each(["payment", "shipment"] as const)("需求转单%s复用createDemand并打开同单登记表单", async kind => {
    await newForm(true); await click(kind === "payment" ? "收款" : "出货");
    expect(runtime.createDemand).toHaveBeenCalledOnce(); expect(runtime.create).not.toHaveBeenCalled();
    expect(runtime.createDemand.mock.calls[0][0]).toMatchObject({ customerConfirmed: false, confirmationNote: "", demandId: 81 });
    if (kind === "payment") expect(field("收款金额")!.value).toBe("30");
    else expect(host.querySelector("[data-demand-shipment]")?.getAttribute("data-demand-shipment")).toBe("41");
    expect(runtime.payment).not.toHaveBeenCalled(); expect(runtime.shipment).not.toHaveBeenCalled();
  });

  it.each(["payment", "shipment"] as const)("已有未保存修改%s在同流程填原因，先保存并以返回版本/最新待收待出初始化", async kind => {
    await render(); expectShortcuts();
    await fill("第1行销售数量", "5"); expectShortcuts(true); await click(kind === "payment" ? "收款" : "出货");
    noRegistrations(); expect(runtime.revise).not.toHaveBeenCalled(); expect(field("修改原因")).not.toBeNull();
    expect(button("确认保存").disabled).toBe(true); await fill("修改原因", "客户增加数量");
    await click("确认保存"); expect(runtime.revise).toHaveBeenCalledOnce();
    expectShortcuts();
    expect(runtime.revise.mock.calls[0][0]).toMatchObject({ id: 11, version: 1, reason: "客户增加数量" });
    expect(kind === "payment" ? field("收款金额")!.value : field("批次1出货数量")!.value).toBe(kind === "payment" ? "50" : "5");
    expect(runtime.payment).not.toHaveBeenCalled(); expect(runtime.shipment).not.toHaveBeenCalled();
    await click(kind === "payment" ? "确认收款" : "确认出货");
    expect((kind === "payment" ? runtime.payment : runtime.shipment).mock.calls[0][0]).toMatchObject({ id: 11, version: 2 });
  });

  it("已有订单无改动直接打开，不要求修改原因、不先保存，也不限制未收款出货", async () => {
    await render(); expect(field("客户确认说明")!.value).toBe("历史确认保留");
    expectShortcuts();
    await click("收款"); expect(field("收款金额")!.value).toBe("30");
    await click("出货"); expect(field("批次1出货数量")!.value).toBe("3");
    expect(field("修改原因")).toBeNull(); expect(runtime.revise).not.toHaveBeenCalled();
    expect(runtime.create).not.toHaveBeenCalled(); expect(runtime.payment).not.toHaveBeenCalled(); expect(runtime.shipment).not.toHaveBeenCalled();
  });

  it("新建费用全部保存后才打开，以费用保存后的最新版本登记", async () => {
    await newForm(); await addExpense(); await click("出货");
    expect(runtime.create).toHaveBeenCalledOnce(); expect(runtime.revise).toHaveBeenCalledOnce();
    expect(field("批次1出货数量")!.value).toBe("3"); expect(field("费用第1行金额")!.value).toBe("1.2345");
    await click("确认出货"); expect(runtime.shipment.mock.calls[0][0]).toMatchObject({ id: 41, version: 2 });
  });

  it.each(["payment", "shipment"] as const)("新建费用失败%s不打开，保留已创建订单和待补录费用，不重复创建", async kind => {
    runtime.revise.mockRejectedValueOnce({ data: { code: "BAD_REQUEST" } });
    await newForm(); await addExpense(); await click(kind === "payment" ? "收款" : "出货");
    noRegistrations(); expect(runtime.create).toHaveBeenCalledOnce(); expect(field("费用第1行金额")!.value).toBe("1.2345");
    await click(kind === "payment" ? "收款" : "出货");
    await fill("修改原因", "补录创建费用"); await click("确认保存");
    expect(runtime.create).toHaveBeenCalledOnce(); expect(runtime.revise).toHaveBeenCalledTimes(2);
    expect(kind === "payment" ? field("收款金额") : field("出货方式")).not.toBeNull();
  });

  it.each(["payment", "shipment"] as const)("创建%s结果未知冻结输入，原请求精确重试成功后恢复同单意图", async kind => {
    runtime.create.mockImplementationOnce(async payload => { createOrder(payload); throw new Error("NetworkError"); });
    runtime.create.mockResolvedValueOnce({ id: 41, version: 1, orderNumber: "SYN-41", replayed: true });
    await newForm(); await click(kind === "payment" ? "收款" : "出货");
    noRegistrations(); expect(field("第1行销售数量")!.disabled).toBe(true); expect(button("关闭").disabled).toBe(true);
    expectShortcuts(true, true);
    await click("重试原请求");
    expect(runtime.create).toHaveBeenCalledTimes(2); expect(runtime.create.mock.calls[1][0]).toEqual(runtime.create.mock.calls[0][0]);
    expect(kind === "payment" ? field("收款金额") : field("出货方式")).not.toBeNull(); expect(host.textContent).toContain("SYN-41");
    expect(runtime.payment).not.toHaveBeenCalled(); expect(runtime.shipment).not.toHaveBeenCalled();
  });

  it("已有修改未知按原revise请求精确重试，确认成功后才打开", async () => {
    runtime.revise.mockImplementationOnce(async payload => { reviseOrder(payload); throw new Error("NetworkError"); });
    runtime.revise.mockResolvedValueOnce({ id: 11, version: 2, replayed: true });
    await render(); await fill("第1行销售单价", "20"); await click("收款");
    await fill("修改原因", "调价"); await click("确认保存"); noRegistrations();
    await click("重试原请求"); expect(runtime.revise.mock.calls[1][0]).toEqual(runtime.revise.mock.calls[0][0]);
    expect(field("收款金额")!.value).toBe("60"); expect(runtime.create).not.toHaveBeenCalled();
  });

  it("新建费用结果未知精确重试费用请求，不重建订单且成功后保留原登记意图", async () => {
    runtime.revise.mockImplementationOnce(async payload => { reviseOrder(payload); throw new Error("NetworkError"); });
    runtime.revise.mockResolvedValueOnce({ id: 41, version: 2, replayed: true });
    await newForm(); await addExpense(); await click("收款"); noRegistrations();
    expect(field("费用第1行金额")!.disabled).toBe(true); await click("重试原请求");
    expect(runtime.create).toHaveBeenCalledOnce(); expect(runtime.revise.mock.calls[1][0]).toEqual(runtime.revise.mock.calls[0][0]);
    expect(field("收款金额")!.value).toBe("30");
  });

  it.each(["payment", "shipment"] as const)("反复点击%s和另一入口，在同一React批次及请求进行中都只创建一次", async kind => {
    const gate = deferred(); runtime.create.mockImplementationOnce(async payload => { await gate.promise; return createOrder(payload); });
    await newForm();
    const first = button(kind === "payment" ? "收款" : "出货");
    const second = button(kind === "payment" ? "出货" : "收款");
    await act(async () => { first.click(); first.click(); second.click(); });
    expect(runtime.create).toHaveBeenCalledOnce(); noRegistrations();
    expectShortcuts(true, true);
    await act(async () => { gate.resolve(); });
    expect(runtime.create).toHaveBeenCalledOnce();
    expect(kind === "payment" ? field("收款金额") : field("出货方式")).not.toBeNull();
    expect(kind === "payment" ? field("出货方式") : field("收款金额")).toBeNull();
  });

  it.each(["identity", "permission", "permission-restored"])("保存过程中%s切换不能续开登记或发送额外写请求", async mode => {
    const gate = deferred(); runtime.revise.mockImplementationOnce(async payload => { await gate.promise; return reviseOrder(payload); });
    await render(); await fill("第1行销售数量", "5"); await click("收款"); await fill("修改原因", "改数量"); await click("确认保存");
    if (mode === "identity") runtime.identity = "another-identity";
    else runtime.authorized = false;
    await render();
    if (mode === "permission-restored") { runtime.authorized = true; await render(); }
    await act(async () => { gate.resolve(); });
    noRegistrations(); expect(runtime.revise).toHaveBeenCalledOnce(); expect(runtime.payment).not.toHaveBeenCalled(); expect(runtime.shipment).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it.each(["BAD_REQUEST", "FORBIDDEN", "CONFLICT"])("保存%s失败不打开登记，修改仍保留", async code => {
    runtime.revise.mockRejectedValueOnce({ data: { code } });
    await render(); await fill("第1行销售数量", "5"); await click("出货"); await fill("修改原因", "改数量"); await click("确认保存");
    noRegistrations(); expect(field("第1行销售数量")!.value).toBe("5"); expect(runtime.shipment).not.toHaveBeenCalled(); expect(onChanged).not.toHaveBeenCalled();
  });

  it.each(["id", "version"])("保存后详情%s不匹配不能打开或使用旧order闭包", async mismatch => {
    runtime.fetch.mockImplementation(async () => ({ ...runtime.details.get(11), ...(mismatch === "id" ? { id: 99 } : { version: 1 }) }));
    await render(); await fill("第1行销售数量", "5"); await click("收款"); await fill("修改原因", "改数量"); await click("确认保存");
    noRegistrations(); expect(runtime.payment).not.toHaveBeenCalled(); expect(onChanged).not.toHaveBeenCalled();
  });

  it("新建预览和保存均不伪造customerConfirmed，空说明保持为空", async () => {
    await newForm(); await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
    const requests = runtime.previews.filter(p => p.enabled).map(p => p.input);
    expect(requests.length).toBeGreaterThan(0); expect(requests.every(p => p.customerConfirmed === false && p.confirmationNote === "")).toBe(true);
    expect(runtime.create).not.toHaveBeenCalled();
  });

  it.each(["create-unknown", "detail-unknown", "expense-unknown"])("%s重挂页面仍精确重试原请求与登记意图，不另建请求", async stage => {
    if (stage === "create-unknown") {
      runtime.create.mockImplementationOnce(async payload => { createOrder(payload); throw new Error("NetworkError"); });
      runtime.create.mockResolvedValueOnce({ id: 41, version: 1, orderNumber: "SYN-41", replayed: true });
    } else if (stage === "detail-unknown") {
      runtime.fetch.mockRejectedValueOnce(new Error("NetworkError"));
      runtime.create.mockImplementationOnce(async payload => createOrder(payload));
      runtime.create.mockResolvedValueOnce({ id: 41, version: 1, orderNumber: "SYN-41", replayed: true });
    } else {
      runtime.revise.mockImplementationOnce(async payload => { reviseOrder(payload); throw new Error("NetworkError"); });
      runtime.revise.mockResolvedValueOnce({ id: 41, version: 2, replayed: true });
    }
    await newForm(); if (stage === "expense-unknown") await addExpense();
    await click("出货"); noRegistrations();
    const transport = stage === "expense-unknown" ? runtime.revise : runtime.create;
    const original = transport.mock.calls[0][0];
    await act(async () => root.unmount()); root = createRoot(host);
    await act(async () => root.render(h(BusinessSalesOrdersPage, { ready: true, state: {} })));
    noRegistrations(); await click("重试原请求");
    expect(transport.mock.calls[1][0]).toEqual(original);
    expect(runtime.create).toHaveBeenCalledTimes(stage === "expense-unknown" ? 1 : 2);
    expect(field("批次1出货数量")!.value).toBe("3"); expect(runtime.shipment).not.toHaveBeenCalled();
  });

  it("创建完成但费用仍在保存时不开登记，保存后才打开且不重复创建", async () => {
    const gate = deferred(); runtime.revise.mockImplementationOnce(async payload => { await gate.promise; return reviseOrder(payload); });
    await newForm(); await addExpense(); await click("收款");
    expect(runtime.create).toHaveBeenCalledOnce(); expect(runtime.revise).toHaveBeenCalledOnce(); noRegistrations();
    await act(async () => { gate.resolve(); });
    expect(field("收款金额")!.value).toBe("30"); expect(runtime.create).toHaveBeenCalledOnce();
  });

  it("收款按保存后最新已收+月结计算due，出货只使用返回的新分配批次", async () => {
    runtime.revise.mockImplementationOnce(async payload => {
      const result = reviseOrder(payload), data = runtime.details.get(11);
      runtime.details.set(11, { ...data, paidAmount: "7", monthlyAmount: "3",
        companyStockAllocations: [{ id: 99, orderItemId: 21, lotId: 2, qty: 5, reservedQty: 4, consumedQty: 1, releasedQty: 0 }] });
      return result;
    });
    await render(); await fill("第1行销售数量", "5"); await click("收款"); await fill("修改原因", "换批次及数量"); await click("确认保存");
    expect(field("收款金额")!.value).toBe("40");
    await click("出货"); expect(field("批次1出货数量")).toBeNull(); expect(field("批次2出货数量")!.value).toBe("4");
    await click("确认出货"); expect(runtime.shipment.mock.calls[0][0]).toMatchObject({ id: 11, version: 2,
      items: [{ orderItemId: 21, lotId: 2, qty: 4 }] });
  });

  it("列表直开出货按最新待出初始化，已打开入口不重置人工输入", async () => {
    await render({ id: 11, action: "shipment" }); expect(field("批次1出货数量")!.value).toBe("3");
    await fill("批次1出货数量", "1"); await click("出货"); expect(field("批次1出货数量")!.value).toBe("1");
    await click("收款"); await fill("收款金额", "12"); await click("收款"); expect(field("收款金额")!.value).toBe("12");
    expect(runtime.create).not.toHaveBeenCalled(); expect(runtime.revise).not.toHaveBeenCalled();
  });
});
