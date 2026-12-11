// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({ mutate: vi.fn(), mutations: {} as Record<string, ReturnType<typeof vi.fn>>, fees: [] as any[], pool: null as any, salesInvalidation: vi.fn(), commissionInvalidation: vi.fn(), performanceInvalidation: vi.fn() }));
vi.mock("../../../../../api/business-trpc", () => {
  const api = new Proxy({}, { get: (_, name: string) => ({
    useQuery: () => ({ data: name === "costs" ? { order: { revision: 2, costTotal: "113.00" }, costs: runtime.fees, packagePool: runtime.pool } : name === "history" ? { events: [] } : [], isError: false, refetch: vi.fn().mockResolvedValue({}) }),
    useMutation: () => ({ mutate: runtime.mutate, mutateAsync: runtime.mutations[name] ??= vi.fn().mockResolvedValue(name === "bulkCreate" ? { count: 2, items: [] } : { status: "in_transit", slipNo: "TEST-ONLY" }) }),
    invalidate: vi.fn().mockResolvedValue({}),
  }) });
  return { trpc: { inbound: api, customer: api, useUtils: () => ({ inbound: api, crmSalesOrder: { invalidate: runtime.salesInvalidation }, personalCommission: { invalidate: runtime.commissionInvalidation }, personalPerformance: { invalidate: runtime.performanceInvalidation } }) } };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { BulkInboundForm } from "./BulkInboundForm";
import { InboundOrderEditor } from "./InboundOrderEditor";
import { emptyForm } from "../../lib/inboundOrderEditorModel";
import { inboundPackageFormValues } from "../../lib/inboundPackagePricing";
const scope = { actorUserId: 7, canChooseBuyer: true, scope: "team" as const, teamId: 1, options: [{ userId: 7, name: "测试采购员", username: "test" }] };
let root: Root, host: HTMLDivElement;
beforeEach(() => { Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true }); runtime.mutate.mockReset(); runtime.salesInvalidation.mockReset(); runtime.commissionInvalidation.mockReset(); runtime.performanceInvalidation.mockReset(); runtime.mutations = {}; runtime.fees = []; runtime.pool = null; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const button = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === name)!;
async function click(name: string) { await act(async () => button(name).click()); }
async function fill(label: string, value: string) { const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`)!; if (!field) throw new Error("Missing field " + label); await act(async () => { const proto = field.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); }); }
async function renderBulk(extra: any = {}) { await act(async () => root.render(createElement(BulkInboundForm, { buyerScope: scope, defaultSupplierName: "顶部供应商", onSuccess: vi.fn(), ...extra }))); }
async function bulkRow(n: number, supplier?: string) { await click("新增行"); await fill(`第${n}行料号`, `pn${n}`); await fill(`第${n}行数量`, "100"); await fill(`第${n}行年份/DC`, "2026"); if (supplier) await fill(`第${n}行供应商`, supplier); }
function EditorHost({ row, importer }: any) {
  const [form, setForm] = React.useState({ ...emptyForm(), supplierName: "顶部供应商", buyerUserId: "7", operator: "测试采购员", partNumber: "PN", qty: "100", unitCost: "1.13", location: "A", ...(row ? { status: row.status, ...inboundPackageFormValues(row) } : {}) });
  const draft = { documents: [], busy: false, documentsOnly: false, isBlocked: () => false, isDocumentsOnly: () => false };
  return createElement(InboundOrderEditor, { form, setForm, row, draft, buyerScope: scope, enabled: true, isCurrentScope: () => true, requestId: "test-only-request-123456", onClose: vi.fn(), onDone: vi.fn(), openPayment: vi.fn(), importer });
}
async function renderEditor(row: any = null, importer?: any) { await act(async () => root.render(createElement(EditorHost, { row, importer }))); }
function packageRow(status = "received", primary = true) { return { id: 1, slipNo: "TEST-ONLY", status, qty: 100, actualQty: 100, packagePoolId: 12, packagePoolCode: "TEST-POOL", packagePricingBasis: "CNY_TAX_INCLUDED", packageTaxRate: "13", packageTotalCostTaxIncluded: "113.00", packageTotalCostTaxExcluded: "100.00", packagePrimaryInboundOrderId: primary ? 1 : 2, isPackagePrimaryRow: primary, paidAmount: "0", paymentCategory: "unpaid", unitCost: null, unitCostTaxIncluded: null, costTotal: primary ? "113.00" : "0.00" }; }
async function confirmEdit() { await click("保存修改"); await fill("修改原因", "测试调整总价"); await click("确认保存"); }
describe("package entry actual components", () => {
  it("bulk package rows inherit supplier, allow overrides, omit row prices and submit one total", async () => {
    await renderBulk(); await click("整批打包价"); await fill("整批打包总价", "113"); await bulkRow(2); await bulkRow(3, "覆盖供应商");
    expect(host.querySelector('[aria-label="第2行采购单价"]')).toBeNull(); expect(host.querySelector<HTMLInputElement>('[aria-label="第2行供应商"]')!.value).toBe("顶部供应商");
    await click("确认录入"); const payload = runtime.mutate.mock.calls[0][0];
    expect(payload).toMatchObject({ pricingMode: "package", packageTotalCost: 113, acceptMissingPrices: false });
    expect(payload.rows).toMatchObject([{ unitCost: null, supplierName: "顶部供应商" }, { unitCost: null, supplierName: "覆盖供应商" }]);
    expect(payload.rows.every((r: any) => !("packageTotalCost" in r))).toBe(true);
  });
  it("ignores hidden invalid imported price, changing default supplier preserves explicit overrides", async () => {
    await renderBulk(); await click("整批打包价"); await fill("整批打包总价", "100"); await click("粘贴表格");
    await fill("Excel TSV", "料号\t数量\t年份/DC\t采购单价\t供应商\nPN\t2\t2026\tinvalid\t"); await click("读取粘贴"); await click("预览"); await fill("本批默认供应商", "新默认供应商"); await click("确认录入");
    expect(runtime.mutate.mock.calls[0][0].rows[0]).toMatchObject({ unitCost: null, supplierName: "新默认供应商" }); expect(host.querySelector('[role="alertdialog"]')).toBeNull();
  });
  it("bulk validates total and retry freezes exact package payload", async () => {
    await renderBulk(); await click("整批打包价"); await bulkRow(2); await click("确认录入"); expect(runtime.mutate).not.toHaveBeenCalled(); expect(host.textContent).toContain("打包总价须大于");
    runtime.mutate.mockImplementation((_p, callbacks) => callbacks.onError({ message: "NetworkError" })); await fill("整批打包总价", "100"); await click("确认录入"); const original = runtime.mutate.mock.calls[0][0];
    expect(host.querySelector<HTMLInputElement>('[aria-label="整批打包总价"]')!.disabled).toBe(true); await click("重试原请求"); expect(runtime.mutate.mock.calls[1][0]).toBe(original);
  });
  it("manual multi-item package hides price/subtotal, changes tax basis and submits one batch amount", async () => {
    await renderEditor(); await click("整单打包价"); await fill("整单打包总价", "113"); await fill("税率", "9"); await click("未税");
    expect(host.textContent).not.toContain("整单货款只计一次，不按物料重复应付。");
    expect(host.querySelector(".i2-package-controls .i2-note")).toBeNull();
    expect(host.querySelector(".i2-package-controls .i2-pricing-mode")).not.toBeNull();
    expect(host.querySelector(".i2-title .i2-tax")).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('[aria-label="整单打包总价"]')!.value).toBe("113");
    const taxInput = host.querySelector<HTMLInputElement>('[aria-label="税率"]')!;
    expect(taxInput.value).toBe("0");
    expect(taxInput.disabled).toBe(true);
    expect(host.querySelector(".i2-summary")?.textContent).toContain("整批货款（未税）");
    await click("含税");
    expect(taxInput.value).toBe("9");
    expect(taxInput.disabled).toBe(false);
    expect(host.querySelector(".i2-summary")?.textContent).toContain("整批货款（含税）");
    await click("未税");
    expect(taxInput.value).toBe("0");
    expect(taxInput.disabled).toBe(true);
    await click("＋ 添加物料"); await fill("物料2 料号/型号", "PN2"); await fill("物料2 数量", "20");
    expect(host.querySelector('[aria-label="物料1 单价"]')).toBeNull(); expect([...host.querySelectorAll("th")].some(th => th.textContent?.includes("小计"))).toBe(false);
    await click("保存为在途"); expect(runtime.mutations.bulkCreate.mock.calls[0][0]).toMatchObject({ pricingMode: "package", packageTotalCost: 113, unitCostBasis: "CNY_TAX_EXCLUDED", taxRate: 0, rows: [{ unitCost: null }, { unitCost: null }] });
    expect(runtime.mutations.create).not.toHaveBeenCalled();
  });
  it("bulk form sets tax rate to 0 and disabled on excluded basis, restores rate on included, and updates goods label", async () => {
    await renderBulk(); await click("整批打包价"); await fill("整批打包总价", "4000"); await fill("税率", "6"); await bulkRow(2);
    const taxInput = host.querySelector<HTMLInputElement>('[aria-label="税率"]')!;
    await click("未税");
    expect(taxInput.value).toBe("0");
    expect(taxInput.disabled).toBe(true);
    expect(host.querySelector<HTMLInputElement>('[aria-label="整批打包总价"]')!.value).toBe("4000");
    expect(host.querySelector(".inbound-bulk-summary")?.textContent).toContain("整批货款（未税）");
    await click("含税");
    expect(taxInput.value).toBe("6");
    expect(taxInput.disabled).toBe(false);
    expect(host.querySelector(".inbound-bulk-summary")?.textContent).toContain("整批货款（含税）");
    await click("未税");
    await click("确认录入");
    expect(runtime.mutate.mock.calls[0][0]).toMatchObject({ pricingMode: "package", packageTotalCost: 4000, unitCostBasis: "CNY_TAX_EXCLUDED", taxRate: 0 });
  });
  it("editing excluded package defaults to 13% when first switched to included and shows errors at top of modal without footer hint", async () => {
    const excludedRow = { ...packageRow("received", true), packagePricingBasis: "CNY_TAX_EXCLUDED", packageTaxRate: "0", packageTotalCostTaxExcluded: "4000.00", packageTotalCostTaxIncluded: "4000.00" };
    await renderEditor(excludedRow);
    const taxInput = host.querySelector<HTMLInputElement>('[aria-label="税率"]')!;
    expect(taxInput.value).toBe("0");
    expect(taxInput.disabled).toBe(true);
    expect(host.querySelector(".i2-summary")?.textContent).toContain("整批货款（未税）");
    expect(host.textContent).not.toContain("共用成本池");
    expect(host.textContent).not.toContain("共用一批总价，不按行重复应付");
    expect(host.querySelector(".i2-actions span")).toBeNull();
    await click("含税");
    expect(taxInput.value).toBe("13");
    expect(taxInput.disabled).toBe(false);
    expect(host.querySelector(".i2-summary")?.textContent).toContain("整批货款（含税）");
    await fill("整单打包总价", "0");
    await click("保存修改");
    expect(host.querySelector(".i2-top-banners .i2-banner-error")?.textContent).toContain("打包总价");
  });
  it.each(["received", "in_transit"])("editing %s package calls updatePackageTotal once, never row-price update", async status => {
    await renderEditor(packageRow(status)); await fill("整单打包总价", "150"); await confirmEdit();
    expect(runtime.mutations.updatePackageTotal).toHaveBeenCalledOnce(); expect(runtime.mutations.updatePackageTotal.mock.calls[0][0]).toMatchObject({ inboundOrderId: 1, packageTotalCost: 150, unitCostBasis: "CNY_TAX_INCLUDED", taxRate: 13, reason: "测试调整总价" });
    expect(runtime.mutations.revise).not.toHaveBeenCalled(); expect(runtime.mutations.update).not.toHaveBeenCalled();
    expect(runtime.salesInvalidation).toHaveBeenCalled(); expect(runtime.commissionInvalidation).toHaveBeenCalled(); expect(runtime.performanceInvalidation).toHaveBeenCalled();
  });
  it("non-primary package row does not repeat the package payable", async () => {
    await renderEditor(packageRow("received", false)); const payable = [...host.querySelectorAll(".i2-pay div")].find(d => d.textContent?.includes("应付供应商")); expect(payable?.textContent).toContain("¥0.00"); expect(host.textContent).toContain("整批货款在主单登记");
  });
  it("successful package revise plus failed details locks repeat save", async () => {
    runtime.mutations.updateDetails = vi.fn().mockRejectedValue(new Error("模拟失败")); await renderEditor(packageRow()); await fill("整单打包总价", "150"); await fill("供应商联系人", "更改联系人"); await confirmEdit();
    expect(host.textContent).toContain("打包总价修订已成功，但其他修改未保存"); expect(button("保存修改").disabled).toBe(true); expect(runtime.mutations.updatePackageTotal).toHaveBeenCalledOnce();
  });
  it("embedded importer updates the right-hand summary and blocks the manual save path", async () => {
    await renderEditor(null, createElement(BulkInboundForm, { buyerScope: scope, onSuccess: vi.fn() }));
    const importButton = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Excel 导入 / 粘贴批量入库"))!;
    await act(async () => importButton.click()); await click("整批打包价"); await fill("整批打包总价", "100"); await bulkRow(2);
    const summary = host.querySelector(".i2-summary")!; expect(summary.textContent).toContain("¥100.00"); expect(summary.textContent).not.toContain("¥113.00"); expect(button("保存为在途").disabled).toBe(true);
    expect(summary.textContent).toContain("整批货款（含税）");
    const bulkExcluded = [...host.querySelectorAll<HTMLButtonElement>('[data-testid="inbound-bulk-form"] button')].find(b => b.textContent?.trim() === "未税")!;
    await act(async () => bulkExcluded.click());
    expect(summary.textContent).toContain("整批货款（未税）");
    await click("确认录入"); expect(runtime.mutate.mock.calls[0][0].packageTotalCost).toBe(100);
  });
  it("package details remain editable without cost access and never send a price change", async () => {
    const row = packageRow(); for (const key of ["unitCostTaxIncluded", "costTotal", "packageTotalCostTaxIncluded", "packageTotalCostTaxExcluded"]) delete (row as any)[key];
    await renderEditor(row); expect(host.querySelector('[aria-label="整单打包总价"]')).toBeNull(); await fill("供应商联系人", "仅改资料"); await click("保存修改");
    expect(runtime.mutations.updateDetails).toHaveBeenCalledOnce(); expect(runtime.mutations.updatePackageTotal).not.toHaveBeenCalled();
  });

});
