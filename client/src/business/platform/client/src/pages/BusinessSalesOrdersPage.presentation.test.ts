// @vitest-environment jsdom
import * as React from "react";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({ order: null as any, revise: vi.fn(), payment: vi.fn(), shipment: vi.fn(), cancel: vi.fn() }));
vi.mock("../../../../api/business-auth", () => ({ useAuth: () => ({ user: { id: 7, name: "测试销售员" }, isAuthenticated: true, loading: false }) }));
vi.mock("../components/companyStock/useCompanyStockSession", () => ({ useCompanyStockScope: () => ({ ready: true, identityKey: "presentation-test", storageScope: "presentation-test" }) }));
vi.mock("../../../../BusinessScope", () => ({
  businessStorageScope: () => "presentation-test",
  useBusinessScope: () => ({ storageScope: "presentation-test", merchantId: 30061, frontUser: { id: 7 }, staffPrincipal: { status: "ready", frontendUserId: 7, adminAccountId: 101 }, contextVerification: { state: "verified", identity: "presentation-test" } }),
}));
vi.mock("../../../../../lib/adminNewInformation", () => ({ useAdminNewInformationContextRows: () => ({ query: { isError: false, isFetching: false }, getRow: () => ({ ref: () => {}, isNew: false }), retryDisplayed: vi.fn() }), useAdminNewInformationRowContext: () => undefined }));
vi.mock("../../../../api/business-trpc", () => {
  const query = (name: string) => ({
    useQuery: () => ({ data: name === "get" ? runtime.order : { items: [{ lotId: 1, availableQty: 54321 }], total: 1 }, isSuccess: true, isFetching: false, isError: false, refetch: vi.fn() }),
    useMutation: () => ({ mutateAsync: name === "revise" ? runtime.revise : name === "recordPayment" ? runtime.payment : name === "shipCompanyStock" ? runtime.shipment : name === "cancel" ? runtime.cancel : vi.fn().mockResolvedValue({}), isPending: false }),
    fetch: vi.fn(async () => runtime.order), invalidate: vi.fn(),
  });
  const api = new Proxy({}, { get: (_, name: string) => query(name) });
  return { trpc: { useUtils: () => ({ crmSalesOrder: api }), crmSalesOrder: api } };
});
vi.mock("../components/ui/dialog", () => ({ Dialog: ({ open, children }: any) => open ? children : null, DialogContent: ({ children, className }: any) => h("section", { role: "dialog", className }, children), DialogHeader: ({ children }: any) => h("div", {}, children), DialogTitle: ({ children }: any) => h("h2", {}, children) }));
vi.mock("../components/companyStock/SalesCustomerPicker", () => ({ SalesCustomerPicker: () => h("div", { "data-testid": "real-customer-picker" }, "客户选择器") }));
vi.mock("../components/customers/CustomerCreateForm", () => ({ CustomerCreateForm: () => null }));
vi.mock("../components/companyStock/CompanyStockShipmentForm", () => ({ CompanyStockShipmentForm: () => null }));
import { __sv2_Editor } from "./BusinessSalesOrdersPage";
import { __sv2_form, __sv2_localFinance, __sv2_money, __sv2_totals } from "../lib/businessSalesOrderMoney";

function order() {
  return {
    id: 11, version: 1, customerId: 1, customerName: "呈现测试客户", responsibleName: "真实负责人", createdByName: "测试销售员", sourceType: "company_stock", status: "confirmed", orderNumber: "TEST-PRESENTATION-11", createdAt: "2026-11-26", dueDate: "2026-12-10", salesTaxMode: "tax_included", confirmationNote: "客户确认内容", orderedQty: 12345, shippedQty: 1234, totalAmount: "371873.3730", paidAmount: "1000", monthlyAmount: "0",
    items: [{ id: 21, partNumber: "TEST-PN", brand: "TEST", orderedQty: 12345, shippedQty: 1234, unitPrice: "30.1234", inboundSlipNo: "TEST-INBOUND-11" }],
    companyStockAllocations: [{ id: 31, orderItemId: 21, lotId: 1, qty: 12345, reservedQty: 11111, releasedQty: 0, consumedQty: 1234 }],
    expenseItems: [{ title: "运费", amount: "5.1234", note: "实际费用备注" }], salesExpenses: "5.1234",
    profitBreakdown: { costAmount: "280000", netProfit: "79924.7111", goodsAmount: "270000", procurementExpenseAmount: "10000" },
    payments: [{ id: 41, paymentDate: "2026-11-27", method: "bank", amount: "1000", note: "实际收款备注" }],
    shipments: [{ id: 51, createdAt: "2026-11-28", deliveryMethod: "pickup", items: [{ partNumber: "TEST-PN", qty: 1234 }] }],
    audits: [{ id: 61, action: "revised", actorName: "测试审核人", createdAt: "2026-11-29T10:00:00", changes: [{ field: "销售单价", before: "29", after: "30.1234" }], reason: "实际修改原因" }],
  };
}
let host: HTMLDivElement, root: Root;
let onClose: ReturnType<typeof vi.fn>, onChanged: ReturnType<typeof vi.fn>;
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks(); sessionStorage.clear(); runtime.order = order();
  runtime.revise.mockResolvedValue({}); runtime.payment.mockResolvedValue({}); runtime.shipment.mockResolvedValue({}); runtime.cancel.mockResolvedValue({});
  onClose = vi.fn(); onChanged = vi.fn(); host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render(props: any = {}) { await act(async () => root.render(h(__sv2_Editor, { session: { id: 11 }, enabled: true, onClose, onChanged, ...props }))); }
function button(text: string) { return [...host.querySelectorAll<HTMLButtonElement>("button")].find(el => el.textContent?.trim() === text); }
async function click(text: string) { await act(async () => button(text)!.click()); }
async function fill(label: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}

describe("真实业务订单详情呈现层", () => {
  it("保留真实客户/交付、可售库存、入库链接、只读千分位已出和完整税口径", async () => {
    await render();
    expect(host.textContent).toContain("客户：呈现测试客户"); expect(host.textContent).toContain("真实负责人");
    expect(host.querySelector<HTMLInputElement>('[aria-label="约定交付日期"]')!.value).toBe("2026-12-10");
    const tax = host.querySelector<HTMLSelectElement>('[aria-label="销售含税口径"]')!;
    expect([...tax.options].map(el => [el.value, el.textContent])).toEqual([["tax_included", "含税销售"], ["tax_excluded", "不含税销售"]]);
    const rate = host.querySelector('[aria-label="销售税率"]')!;
    expect(rate.tagName).toBe("SPAN"); expect(rate.textContent).toBe("税率 13%"); expect(rate.querySelector("input")).toBeNull();
    const shipped = host.querySelector('[aria-label="第1行已出数量"]')!;
    expect(shipped.textContent).toBe("1,234"); expect(shipped.tagName).toBe("SPAN");
    const table = host.querySelector(".__sv2_items")!;
    expect([...table.querySelectorAll("th")].map(el => el.textContent)).toEqual(["型号 / 入库单号", "可售（件）", "已出（件）", "销售数量（件）", "销售单价（元）", "金额（元）", "操作"]);
    expect(table.querySelector("tbody tr td:nth-child(2)")!.textContent).toBe("54321");
    expect(table.querySelector<HTMLAnchorElement>("a")!.getAttribute("href")).toBe("/workbench/inbound?slipNo=TEST-INBOUND-11");
    expect(host.querySelector<HTMLInputElement>('[aria-label="第1行销售数量"]')!.value).toBe("12345");
    expect(host.querySelector<HTMLInputElement>('[aria-label="第1行销售单价"]')!.value).toBe("30.1234");
    await click("更换"); expect(host.querySelector('[data-testid="real-customer-picker"]')).not.toBeNull();
    expect(host.textContent).not.toMatch(/不扣销售提成|恢复原订单|演示修改|高保真预览|已隐藏|编辑模式/);
  });

  it("费用总额只接收父级totals.expense，四位小数有效且非法输入显示未知", async () => {
    await render();
    expect(host.querySelector(".__sv2_expense_summary")!.textContent).toContain(__sv2_money(__sv2_totals(__sv2_form(runtime.order)).expense));
    expect(host.querySelector<HTMLInputElement>('[aria-label="费用第1行备注"]')!.value).toBe("实际费用备注");
    await fill("费用第1行金额", "42.1234"); expect(host.querySelector(".__sv2_expense_summary")!.textContent).toBe("费用总额 ¥42.12");
    await fill("费用第1行金额", "42.12345"); expect(host.querySelector(".__sv2_expense_summary")!.textContent).toBe("费用总额 —");
    await click("保存修改"); expect(host.textContent).toContain("金额须为非负数，最多4位小数"); expect(runtime.revise).not.toHaveBeenCalled();
  });

  it("订单利润沿用既有成本/税扣/货款费用分解和费用后利润算法", async () => {
    await render();
    const finance = __sv2_localFinance(runtime.order, __sv2_form(runtime.order))!;
    const panel = host.querySelector(".__sv2_profit_card")!;
    expect(panel.querySelector("strong")!.textContent).toBe("订单利润");
    expect(panel.textContent).toContain("采购成本¥280,000.00");
    expect(panel.textContent).toContain("货款 ¥270,000.00 + 采购费用 ¥10,000.00");
    expect(panel.textContent).toContain("税扣" + __sv2_money(-finance.tax));
    expect(panel.querySelector(".__sv2_gross")!.textContent).toBe("毛利" + __sv2_money(finance.gross));
    expect(panel.querySelector(".__sv2_net")!.textContent).toBe("费用后利润" + __sv2_money(finance.net));
    expect(panel.textContent).not.toMatch(/提成|固定成本/);
  });

  it("四位小数单价仍经过保存改单确认和原API，数量仍执行原整数校验", async () => {
    await render(); await fill("第1行销售数量", "12345.1"); await click("保存修改");
    expect(host.textContent).toContain("数量须为1至999999999的整数"); expect(runtime.revise).not.toHaveBeenCalled();
    await fill("第1行销售数量", "12345"); await fill("第1行销售单价", "31.1234"); await click("保存修改");
    expect(host.textContent).toContain("确认修改业务订单"); expect(runtime.revise).not.toHaveBeenCalled();
    await fill("修改原因", "测试确认原保存流程"); await click("确认保存");
    expect(runtime.revise).toHaveBeenCalledOnce();
    expect(runtime.revise.mock.calls[0][0]).toMatchObject({ id: 11, version: 1, reason: "测试确认原保存流程", lines: [{ orderItemId: 21, orderedQty: 12345, unitPrice: "31.1234" }], expenses: [{ title: "运费", amount: "5.1234", note: "实际费用备注" }] });
    expect(onChanged).toHaveBeenCalled();
  });

  it("收款/出货实际记录与审计回调保留，不对未完成订单编造完成标记", async () => {
    await render(); expect(host.querySelectorAll(".__sv2_complete_label")).toHaveLength(0);
    expect(host.textContent).toContain("2026-11-27 对公转账 ¥1,000.00 · 实际收款备注");
    expect(host.textContent).toContain("TEST-PN×1234");
    expect(host.querySelectorAll(".__sv2_side button.__sv2_registration_button")).toHaveLength(2);
    for (const text of ["收款", "出货"]) {
      expect(button(text)!.type).toBe("button"); expect(button(text)!.title).toBe(`登记${text}`);
      expect(button(text)!.classList.contains("__sv2_link")).toBe(false);
    }
    expect(button("取消订单")).toBeDefined();
    await click("收款"); expect(host.querySelector('[aria-label="收款金额"]')).not.toBeNull();
    await click("出货"); expect(host.querySelector('[aria-label="出货方式"]')).not.toBeNull();
    await click("记录 1"); const timeline = host.querySelector('[aria-label="记录时间线"]')!;
    expect(timeline.textContent).toContain("测试审核人"); expect(timeline.textContent).toContain("销售单价：29 → 30.1234"); expect(timeline.textContent).toContain("实际修改原因");
    expect(runtime.payment).not.toHaveBeenCalled(); expect(runtime.shipment).not.toHaveBeenCalled();
  });

  it("完成标记来自实际收款及已出数量，已完成仍可改单", async () => {
    runtime.order.paidAmount = runtime.order.totalAmount; runtime.order.shippedQty = runtime.order.orderedQty; runtime.order.items[0].shippedQty = runtime.order.orderedQty;
    await render(); expect([...host.querySelectorAll(".__sv2_complete_label")].map(el => el.textContent)).toEqual(["已收齐", "已出齐"]);
    expect([...host.querySelectorAll(".__sv2_registration_button")].map(el => el.textContent?.trim())).toEqual(["收款", "出货"]);
    expect(button("保存修改")).toBeDefined(); expect(host.querySelector<HTMLInputElement>('[aria-label="第1行销售单价"]')!.disabled).toBe(false);
  });

  it("已取消只读和嵌入只读权限不受呈现改造影响", async () => {
    runtime.order.status = "cancelled"; await render();
    expect(button("保存修改")).toBeUndefined(); expect(button("取消订单")).toBeUndefined(); expect(host.querySelectorAll(".__sv2_complete_label")).toHaveLength(0);
    expect(host.querySelectorAll(".__sv2_registration_button")).toHaveLength(0);
    expect(host.querySelector<HTMLInputElement>('[aria-label="第1行销售单价"]')!.disabled).toBe(true);
    expect(host.querySelector(".__sv2_items a")).not.toBeNull();
    runtime.order.status = "confirmed"; await act(async () => root.unmount()); root = createRoot(host);
    await render({ writeReady: false, embedded: { customer: { id: 1 }, canRead: true, canWrite: false, readOnly: true } });
    expect(button("保存修改")!.disabled).toBe(true); expect(button("取消订单")!.disabled).toBe(true);
    expect(button("收款")!.disabled).toBe(true); expect(button("出货")!.disabled).toBe(true);
    await click("收款"); await click("出货");
    expect(host.querySelector('[aria-label="收款金额"]')).toBeNull(); expect(host.querySelector('[aria-label="出货方式"]')).toBeNull();
    expect(runtime.payment).not.toHaveBeenCalled(); expect(runtime.shipment).not.toHaveBeenCalled();
    await click("保存修改"); expect(runtime.revise).not.toHaveBeenCalled();
  });

  it("新增订单为空白真实表单，不带Demo数据或固定成本", async () => {
    await render({ session: { new: true } }); expect(host.textContent).toContain("新建业务订单");
    expect(host.textContent).toContain("请选择客户"); expect(host.querySelector(".__sv2_profit_card")!.textContent).not.toContain("采购成本");
    expect(host.querySelector(".__sv2_expense_summary")!.textContent).toBe("费用总额 ¥0.00");
    expect(host.textContent).not.toContain("TEST-PN"); expect(host.querySelectorAll(".__sv2_complete_label")).toHaveLength(0);
  });

  it("新增CSS只scope订单详情，保持1100px弹层、290px右栏、20px间距和32px控件", () => {
    const css = readFileSync("client/src/business/platform/client/src/pages/BusinessSalesOrdersPage.css", "utf8");
    const additions = css.split("/* Order detail presentation:")[1]!;
    const rules = postcss.parse("/* Order detail presentation:" + additions);
    rules.walkRules(rule => { expect(rule.selectors.every(selector => selector.startsWith(".__sv2_dialog") || selector.startsWith(".__sv2_scope.__sv2_dialog"))).toBe(true); });
    expect(css).toContain("max-width: 1100px !important");
    expect(additions).toMatch(/grid-template-columns: minmax\(0, 1fr\) 290px;\s+gap: 20px/);
    expect(additions).toMatch(/width: 122px;\s+height: 32px/);
    expect(additions).toMatch(/\.__sv2_dialog \.__sv2_net b \{[\s\S]*?font-size: 24px/);
    const declarations = (selector: string) => {
      const values: Record<string, string> = {};
      rules.walkRules(selector, rule => { rule.walkDecls(decl => { values[decl.prop] = decl.value; }); });
      return values;
    };
    const shortcut = ".__sv2_dialog .__sv2_registration_button";
    expect(declarations(shortcut)).toMatchObject({ display: "inline-flex", "min-height": "32px", "max-width": "100%", border: "1px solid #bfdbfe", background: "#eff6ff", color: "#185fa5", "border-radius": "6px", "white-space": "nowrap" });
    expect(declarations(`${shortcut}:hover:not(:disabled)`)).toMatchObject({ background: "#dbeafe", "border-color": "#93c5fd" });
    expect(declarations(`${shortcut}:focus-visible`)).toMatchObject({ outline: "2px solid #185fa5", "outline-offset": "2px" });
    expect(declarations(`${shortcut}:disabled`)).toMatchObject({ background: "#f8fafc", color: "#94a3b8", cursor: "not-allowed", opacity: "1" });
    expect(declarations(".__sv2_dialog .__sv2_registration_heading")).toMatchObject({ "flex-wrap": "wrap" });
  });
});
