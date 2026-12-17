// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({ order: null as any, orders: null as any[] | null, lots: [] as any[], enabled: true, create: vi.fn(), revise: vi.fn(), cancel: vi.fn(), fetch: vi.fn(), queries: [] as string[] }));
vi.mock("../../../../api/business-auth", () => ({ useAuth: () => ({ user: { id: 7, name: "合成销售员" }, isAuthenticated: true, loading: false }) }));
vi.mock("../components/companyStock/useCompanyStockSession", () => ({ useCompanyStockScope: () => ({ ready: runtime.enabled, identityKey: "synthetic-identity", storageScope: "synthetic-scope" }) }));
vi.mock("../../../../BusinessScope", () => ({
  businessStorageScope: () => "synthetic-scope",
  useBusinessScope: () => ({ storageScope: "synthetic-scope", merchantId: 30061,
    frontUser: { id: 7 }, staffPrincipal: { status: "ready", frontendUserId: 7, adminAccountId: 101 },
    contextVerification: { state: runtime.enabled ? "verified" : "revalidating", identity: "synthetic-scope", authorizationVersion: "v1" } }),
}));
vi.mock("../../../../../lib/adminNewInformation", () => ({ useAdminNewInformationContextRows: () => ({
  query: { isError: false, isFetching: false }, getRow: () => ({ ref: () => {}, isNew: false }), retryDisplayed: vi.fn(),
}), useAdminNewInformationRowContext: () => undefined }));
vi.mock("../../../../api/business-trpc", () => {
  const query = (name: string) => ({
    useQuery: (input: any, options: any = {}) => { runtime.queries.push(name); const listItems = runtime.orders ?? (runtime.order ? [runtime.order] : []); return { data: name === "list" ? { items: listItems, total: listItems.length } : name === "companyStockCandidates" ? { items: runtime.lots, total: runtime.lots.length } : name === "get" && input?.id ? runtime.order : { items: [], total: 0 }, isSuccess: true, isFetching: false, isError: false, refetch: vi.fn() }; },
    useMutation: () => ({ mutateAsync: name === "createCompanyStock" ? runtime.create : name === "revise" ? runtime.revise : name === "cancel" ? runtime.cancel : vi.fn().mockResolvedValue({}), isPending: false }),
    fetch: runtime.fetch, invalidate: vi.fn(),
  });
  const api = new Proxy({}, { get: (_, name: string) => query(name) });
  return { trpc: { useUtils: () => ({ crmSalesOrder: api }), crmSalesOrder: api } };
});
vi.mock("../components/ui/dialog", () => ({ Dialog: ({ open, children }: any) => open ? children : null, DialogContent: ({ children }: any) => createElement("section", { role: "dialog" }, children), DialogHeader: ({ children }: any) => children, DialogTitle: ({ children }: any) => createElement("h2", {}, children) }));
vi.mock("../components/companyStock/SalesCustomerPicker", () => ({ SalesCustomerPicker: ({ onQuickCreate }: any) => createElement("div", {}, onQuickCreate ? createElement("button", { type: "button", onClick: () => onQuickCreate("新客户") }, "录入") : null) }));
vi.mock("../components/customers/CustomerCreateForm", () => ({ CustomerCreateForm: ({ initialName, onSaved }: any) => createElement("div", {}, createElement("span", {}, "录入客户:" + (initialName ?? "")), createElement("button", { type: "button", onClick: () => onSaved({ id: 99, name: initialName || "新客户", mode: "close" }) }, "保存新客户")) }));
vi.mock("../components/companyStock/CompanyStockShipmentForm", () => ({ CompanyStockShipmentForm: () => null }));
import { BusinessSalesOrdersPage, __sv2_Editor } from "./BusinessSalesOrdersPage";
import { __sv2_payload } from "../lib/businessSalesOrderMoney";
const frozen = () => ({ customerId: 1, customerName: "合成客户", source: "company_stock", owner: "销售员", orderDate: "2026-11-26", dueDate: "2026-12-10", salesTaxMode: "tax_included", customerConfirmed: true, confirmationNote: "合成确认", demand: null, lines: [{ partNumber: "PN", brand: "TI", qty: "3", price: "12.3400", allocations: [{ lotId: 1, qty: "3", availableQty: 10 }] }], expenses: [{ title: "运费", amount: "1.2345", note: "合成费用" }] });
function order() { return { id: 11, customerId: 1, customerName: "合成客户", createdByName: "销售员", sourceType: "company_stock", status: "confirmed", orderNumber: "SYNTHETIC-11", createdAt: "2026-11-26", dueDate: "2026-12-10", salesTaxMode: "tax_included", confirmationNote: "合成确认", orderedQty: 3, shippedQty: 0, totalAmount: "37.0200", paidAmount: "0", monthlyAmount: "0", version: 1, items: [{ id: 21, partNumber: "PN", brand: "TI", orderedQty: 3, shippedQty: 0, unitPrice: "12.3400" }], companyStockAllocations: [{ orderItemId: 21, lotId: 1, qty: 3, releasedQty: 0, consumedQty: 0 }], expenseItems: [], salesExpenses: "0", payments: [], shipments: [], audits: [] }; }
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true, IntersectionObserver: class { constructor(_: any) {} observe() {} disconnect() {} } });
  vi.clearAllMocks(); sessionStorage.clear(); runtime.order = order(); runtime.orders = null; runtime.lots = []; runtime.enabled = true; runtime.queries = [];
  runtime.fetch.mockImplementation(async () => runtime.order); runtime.create.mockResolvedValue({ id: 11, orderNumber: "SYNTHETIC-11" }); runtime.revise.mockResolvedValue({}); runtime.cancel.mockResolvedValue({ id: 11, version: 2, status: "cancelled" });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render(session: any) { await act(async () => root.render(createElement(__sv2_Editor, { session, enabled: runtime.enabled, onClose: vi.fn(), onChanged: vi.fn() }))); }
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === text)!;
async function click(text: string) { await act(async () => button(text).click()); }
async function fill(label: string, text: string) { const input = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text); input.dispatchEvent(new Event("input", { bubbles: true })); }); }
function recovery() { const f = frozen(); return { new: true, recovery: { kind: "create", payload: __sv2_payload(f, "sv2_frozen_original"), frozen: f } }; }
describe("业务订单 v2 实际入口组件（仅合成传输）", () => {
  it("新建空表单没有利润占位或伪造成本，校验阻止创建", async () => {
    await render({ new: true }); await click("保存订单"); expect(runtime.create).not.toHaveBeenCalled(); expect(host.textContent).toContain("请选择客户"); expect(host.textContent).not.toContain("利润与提成");
  });
  it("已有订单无成本字段时隐藏整个利润面板，已发货仍支持更换客户并快捷录入", async () => {
    runtime.order.shippedQty = 1; runtime.order.items[0].shippedQty = 1; await render({ id: 11 });
    expect(host.textContent).not.toContain("利润与提成"); expect(host.textContent).not.toContain("采购成本"); expect(host.textContent).not.toContain("（锁定）");
    await click("更换"); await click("录入"); expect(host.textContent).toContain("录入客户:新客户");
    await click("保存新客户"); expect(host.textContent).toContain("客户：新客户");
  });
  it("已取消订单只读且没有保存/登记按钮", async () => {
    runtime.order.status = "cancelled"; await render({ id: 11 }); expect(button("保存修改")).toBeUndefined(); expect(button("收款")).toBeUndefined(); expect(button("出货")).toBeUndefined();
  });
  it("已完成订单支持再次编辑并可修改下单日期", async () => {
    runtime.order = order(); runtime.order.status = "completed"; runtime.order.shippedQty = 3; runtime.order.paidAmount = "37.0200";
    await render({ id: 11 }); expect(button("保存修改")).toBeDefined();
    expect(host.querySelector<HTMLInputElement>('[aria-label="下单日期"]')!.disabled).toBe(false);
  });
  it("冻结创建网络失败后重试的 payload 与 requestId 完全一致", async () => {
    runtime.create.mockRejectedValueOnce(new Error("NetworkError")); await render(recovery()); await click("重试原请求");
    expect(host.textContent).toContain("勿重复新建"); expect(button("关闭").disabled).toBe(true);
    await click("重试原请求"); expect(runtime.create).toHaveBeenCalledTimes(2); expect(runtime.create.mock.calls[1][0]).toEqual(runtime.create.mock.calls[0][0]);
  });
  it("创建成功费用失败转编辑且保留费用；补录成功不再 create", async () => {
    runtime.revise.mockRejectedValueOnce({ data: { code: "BAD_REQUEST" }, message: '[{"path":["expenses"]}]' });
    await render(recovery()); await click("重试原请求"); expect(runtime.create).toHaveBeenCalledOnce(); expect(host.textContent).toContain("订单已创建，费用未保存，请补录"); expect(host.querySelector<HTMLInputElement>('[aria-label="费用第1行金额"]')!.value).toBe("1.2345");
    await click("保存修改"); await fill("修改原因", "补录创建费用"); await click("确认保存");
    expect(runtime.create).toHaveBeenCalledOnce(); expect(runtime.revise).toHaveBeenCalledTimes(2); expect(runtime.revise.mock.calls[1][0].expenses).toEqual([{ title: "运费", amount: "1.2345", note: "合成费用" }]);
  });
  it("未核验身份不发写请求", async () => {
    runtime.enabled = false; await render(recovery()); expect(button("重试原请求").disabled).toBe(true); expect(runtime.create).not.toHaveBeenCalled();
  });
  it("实际新版列表为五页签且去除冗余汇总文案，利润保留在订单详情而非列表", async () => {
    await act(async () => root.render(createElement(BusinessSalesOrdersPage, { ready: true, state: {} })));
    expect([...host.querySelectorAll('[role="tab"]')].map(x => x.querySelector("span")?.textContent)).toEqual(["全部", "待收款", "待出货", "已完成", "已取消"]);
    expect(host.textContent).not.toContain("当前页 · 当前页签汇总（非全库）"); expect(host.textContent).not.toContain("页签筛选当前页数据");
    expect([...host.querySelectorAll("th")].some(x => x.textContent === "净利润")).toBe(false);
    runtime.order.profitBreakdown = { costAmount: "20.0000", netProfit: "14.8074" };
    runtime.order.commissionPreview = { rate: 15, estimatedAmount: "2.2200" };
    await act(async () => root.render(createElement(BusinessSalesOrdersPage, { ready: true, state: {} })));
    const ths = [...host.querySelectorAll("th")];
    const headers = ths.map(x => x.textContent);
    expect(headers).not.toContain("毛利"); expect(headers).not.toContain("净利润");
    expect(host.textContent).not.toContain("公司库存");
    for (const label of ["数量 / 单价", "订单金额"]) {
      expect(ths.find(x => x.textContent === label)?.classList.contains("__sv2_n")).toBe(true);
    }
    const cells = [...host.querySelectorAll("tbody tr:first-child td")];
    expect(cells[0].textContent).toContain("2026-11-26");
    expect(cells[0].textContent).not.toContain("进行中");
    expect(cells[3].textContent).toContain("¥12.3400 含税");
    expect(cells[4].textContent).not.toContain("人民币（含税）");
    expect(cells[cells.length - 1].textContent).toContain("编辑");
    expect(cells[cells.length - 1].textContent).toContain("收款");
    expect(cells[cells.length - 1].textContent).toContain("出货");
  });
  it("已完成订单隐藏首列状态后缀与已收款/已出货冗余副行", async () => {
    runtime.order = order();
    runtime.order.status = "completed";
    runtime.order.shipmentStatus = "shipped";
    runtime.order.shippedQty = 3;
    runtime.order.paidAmount = "37.0200";
    await act(async () => root.render(createElement(BusinessSalesOrdersPage, { ready: true, state: {} })));
    const cells = [...host.querySelectorAll("tbody tr:first-child td")];
    expect(cells[0].textContent).not.toContain("已完成");
    expect(host.textContent).not.toContain("待收 ¥0.00");
    expect(host.textContent).not.toContain("3/3");
  });
  it("已收款未出货且税务口径待核的订单支持取消并展示线下退款提示", async () => {
    runtime.order = order();
    runtime.order.salesTaxMode = null;
    runtime.order.paidAmount = "37.0200";
    runtime.order.shippedQty = 0;
    await render({ id: 11 });
    const cancelBtn = button("取消订单");
    expect(cancelBtn).toBeDefined();
    expect(cancelBtn.disabled).toBe(false);
    await click("取消订单");
    expect(host.textContent).toContain("本订单已登记收款 ¥37.02");
    expect(host.textContent).toContain("请在线下安排对应退款");
    expect(host.textContent).not.toContain("本订单已出货");
    await fill("取消原因", "客户临时取消订单");
    await click("确认取消订单");
    expect(runtime.cancel).toHaveBeenCalledWith({ id: 11, version: 1, reason: "客户临时取消订单" });
  });
  it("已出货且已收款的已完成订单支持取消并提示自动回补库存与线下退款", async () => {
    runtime.order = order();
    runtime.order.status = "completed";
    runtime.order.shippedQty = 3;
    runtime.order.items[0].shippedQty = 3;
    runtime.order.paidAmount = "37.0200";
    await render({ id: 11 });
    const cancelBtn = button("取消订单");
    expect(cancelBtn).toBeDefined();
    expect(cancelBtn.disabled).toBe(false);
    await click("取消订单");
    expect(host.textContent).toContain("本订单已出货 3 件");
    expect(host.textContent).toContain("自动把已出货数量回补至原入库批次与库存台账");
    expect(host.textContent).toContain("本订单已登记收款 ¥37.02");
    await fill("取消原因", "客户退货取消");
    await click("确认取消订单");
    expect(runtime.cancel).toHaveBeenCalledWith({ id: 11, version: 1, reason: "客户退货取消" });
  });
  it("列表页全部页签金额汇总排除已取消订单，并在已取消行展示退款与回补库存提示", async () => {
    const active = order();
    const cancelled = { ...order(), id: 12, orderNumber: "SYNTHETIC-12", status: "cancelled", totalAmount: "100.0000", paidAmount: "100.0000", shippedQty: 3, shipmentStatus: "shipped" };
    runtime.orders = [active, cancelled];
    await act(async () => root.render(createElement(BusinessSalesOrdersPage, { ready: true, state: {} })));
    const summaryText = host.querySelector(".__sv2_summary")?.textContent ?? "";
    expect(summaryText).toContain("¥37.02");
    expect(summaryText).not.toContain("¥137.02");
    expect(host.textContent).toContain("需线下退款");
    expect(host.textContent).toContain("已回补库存");
  });
  it("身份尚未就绪时不闪烁空态文案或¥0.00，列表已包含明细时不触发二次详情拉取", async () => {
    runtime.enabled = false;
    await act(async () => root.render(createElement(BusinessSalesOrdersPage, { ready: false, state: {} })));
    expect(host.textContent).toContain("正在读取订单…");
    expect(host.textContent).not.toContain("当前页暂无符合此页签的订单");
    expect(host.querySelector(".__sv2_summary")?.textContent).not.toContain("¥0.00");
    runtime.enabled = true;
    runtime.order = { ...order(), profitBreakdown: { costAmount: "20.0000", netProfit: "14.8074" } };
    await act(async () => root.render(createElement(BusinessSalesOrdersPage, { ready: true, state: {} })));
    expect(runtime.fetch).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("正在读取订单…");
    expect(host.textContent).toContain("PN");
    expect(host.querySelector(".__sv2_summary")?.textContent).toContain("订单金额¥37.02");
  });
  it("package recovery is details-only; list has no package/mixed badges", async () => {
    runtime.order.profitBreakdown = { costAmount: "20", netProfit: "14.8074", packageRecovery: { mode: "mixed", pools: [{ poolId: 1, poolCode: "TEST-POOL" }] } };
    await act(async () => root.render(createElement(BusinessSalesOrdersPage, { ready: true, state: {} })));
    expect(host.textContent).not.toContain("打包"); expect(host.textContent).not.toContain("混合"); expect(host.textContent).not.toContain("回本进度");
  });
  it("readOnlyView 模式下隐藏取消/保存/收款/出货/更换等写按钮，保留已收齐/已出齐状态且关联入库单号不跳转页面", async () => {
    runtime.order = order();
    runtime.order.status = "completed";
    runtime.order.shippedQty = 3;
    runtime.order.items[0].shippedQty = 3;
    runtime.order.items[0].inboundSlipNo = "RK202612140015";
    runtime.order.items[0].inboundOrderId = 502;
    runtime.order.paidAmount = "37.0200";
    const onInspectInbound = vi.fn();
    await act(async () =>
      root.render(
        createElement(__sv2_Editor, {
          session: { id: 11 },
          enabled: true,
          writeReady: false,
          readOnlyView: true,
          onInspectInbound,
          onClose: vi.fn(),
          onChanged: vi.fn(),
        })
      )
    );
    expect(button("取消订单")).toBeUndefined();
    expect(button("保存修改")).toBeUndefined();
    expect(button("收款")).toBeUndefined();
    expect(button("出货")).toBeUndefined();
    expect(button("更换")).toBeUndefined();
    expect(button("关闭")).toBeDefined();
    expect(host.textContent).toContain("已收齐");
    expect(host.textContent).toContain("已出齐");
    expect(host.textContent).toContain("只读查看");
    expect(host.querySelector("a.__sv2_slip_link")).toBeNull();
    const slipBtn = host.querySelector<HTMLButtonElement>("button.__sv2_slip_link");
    expect(slipBtn?.textContent).toContain("RK202612140015");
    await act(async () => slipBtn!.click());
    expect(onInspectInbound).toHaveBeenCalledWith(502, "RK202612140015");
  });
  it("新建业务订单隐藏已出列与右侧收款出货卡片，单批次仅保留右侧数量框，多批次自动合计，保存后原地展示收款出货", async () => {
    runtime.lots = [
      { lotId: 101, partNumber: "PN", brand: "TI", pkg: "QFN", dc: "25+", availableQty: 500, inboundSlipNo: "RK202612170001", unitCost: "1.5" },
      { lotId: 102, partNumber: "PN", brand: "TI", pkg: "QFN", dc: "25+", availableQty: 300, inboundSlipNo: "RK202612170002", unitCost: "1.6" },
    ];
    await render({ new: true });
    expect([...host.querySelectorAll("th")].map(x => x.textContent)).not.toContain("已出（件）");
    expect(button("收款")).toBeUndefined();
    expect(button("出货")).toBeUndefined();
    expect(host.querySelector(".__sv2_side")?.textContent).toContain("销售汇总");

    await click("选择客户");
    await click("录入");
    await click("保存新客户");
    await click("＋ 添加物料");
    const lotBtns1 = [...host.querySelectorAll<HTMLButtonElement>("button")].filter(b => b.textContent?.includes("RK202612170001"));
    await act(async () => lotBtns1[0].click());
    expect(host.textContent).toContain("RK202612170001");
    expect(host.querySelector('[aria-label="第1行批次1分配数量"]')).toBeNull();
    expect(host.querySelectorAll(".__sv2_allocation button").length).toBe(0);

    await fill("第1行销售数量", "200");
    expect(host.querySelector(".__sv2_total")?.textContent).toContain("合计 200 件");

    await click("＋ 加批次");
    const lotBtns2 = [...host.querySelectorAll<HTMLButtonElement>("button")].filter(b => b.textContent?.includes("RK202612170002"));
    await act(async () => lotBtns2[0].click());
    expect(host.querySelector<HTMLInputElement>('[aria-label="第1行批次1分配数量"]')?.value).toBe("200");
    expect(host.querySelector<HTMLInputElement>('[aria-label="第1行批次2分配数量"]')?.value).toBe("");
    expect(host.querySelector('input[aria-label="第1行销售数量"]')).toBeNull();
    expect(host.querySelector('[aria-label="第1行销售数量"]')?.textContent).toBe("200");
    await fill("第1行批次2分配数量", "50");
    expect(host.querySelector('[aria-label="第1行销售数量"]')?.textContent).toBe("250");
    expect(host.querySelector(".__sv2_total")?.textContent).toContain("合计 250 件");

    const removeBtns = [...host.querySelectorAll<HTMLButtonElement>(".__sv2_allocation button")].filter(b => b.textContent?.trim() === "移除");
    expect(removeBtns.length).toBe(2);
    await act(async () => removeBtns[1].click());
    expect(host.querySelector('[aria-label="第1行批次1分配数量"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('input[aria-label="第1行销售数量"]')?.value).toBe("200");

    await fill("第1行销售单价", "3.9");
    await click("保存订单");
    expect(runtime.create).toHaveBeenCalledOnce();
    expect(runtime.create.mock.calls[0][0].items[0]).toMatchObject({ qty: 200, agreedUnitPrice: "3.9", allocations: [{ lotId: 101, qty: 200 }] });
    expect([...host.querySelectorAll("th")].map(x => x.textContent)).toContain("已出（件）");
    expect(button("收款")).toBeDefined();
    expect(button("出货")).toBeDefined();
  });

});
