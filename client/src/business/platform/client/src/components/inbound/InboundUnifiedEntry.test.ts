// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as XLSX from "xlsx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProcurementBuyerScope } from "./procurementBuyerSelection";
const runtime = vi.hoisted(() => ({ mutations: {} as Record<string, ReturnType<typeof vi.fn>>, dirty: vi.fn(), busy: vi.fn(), done: vi.fn(), close: vi.fn(), upload: vi.fn() }));
vi.mock("../../../../../api/business-trpc", () => {
  const api = new Proxy({}, { get: (_, name: string) => ({
    useQuery: () => ({ data: name === "costs" ? { order: { revision: 2 }, costs: [] } : name === "history" ? { events: [] } : [], isError: false, refetch: vi.fn().mockResolvedValue({}) }),
    useMutation: () => ({ mutate: vi.fn(), mutateAsync: runtime.mutations[name] ??= vi.fn().mockImplementation(async (payload: any) => name === "bulkCreate" ? { count: payload.rows.length, items: payload.rows.map((row: any, index: number) => ({ id: index + 101, sourceRow: row.sourceRow, status: payload.status, slipNo: `TEST-${index}` })) } : { status: "in_transit", slipNo: "TEST-SINGLE" }) }),
    invalidate: vi.fn().mockResolvedValue({}),
  }) });
  return { trpc: { inbound: api, customer: api, useUtils: () => ({ inbound: api, customer: api }) } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { BulkInboundForm } from "./BulkInboundForm";
import { InboundOrderEditor } from "./InboundOrderEditor";
import { useInboundDocumentDraft } from "./inboundDocumentDraft";
import { emptyForm } from "../../lib/inboundOrderEditorModel";
const team: ProcurementBuyerScope = { actorUserId: 7, canChooseBuyer: true, teamId: 1, scope: "team", options: [{ userId: 7, name: "采购甲", username: "buyer-a" }, { userId: 8, name: "采购乙", username: "buyer-b" }] };
const requestId = "unified-synthetic-request-123456";
let host: HTMLDivElement, root: Root;
const tick = () => new Promise(resolve => setTimeout(resolve, 25));
function Host({ scope = team, enabled = true, seed = {}, owner = "synthetic-owner" }: any) {
  const [form, setForm] = React.useState({ ...emptyForm(), supplierName: "顶部供应商", supplierContact: "联系人甲", buyerUserId: "7", operator: "采购甲", ...seed });
  const draft = useInboundDocumentDraft({ ownerScope: owner, responseFence: JSON.stringify({ scope, enabled }), clientRequestId: requestId, enabled, upload: runtime.upload, isCurrentScope: () => enabled });
  return createElement(InboundOrderEditor, {
    form, setForm, row: null, draft, buyerScope: scope, enabled, isCurrentScope: () => enabled, requestId, onDone: runtime.done, onClose: runtime.close,
    photoRef: { current: null }, photoBusy: false, uploadPhotos: vi.fn(),
    importer: createElement(BulkInboundForm, { buyerScope: scope, documentEnabled: enabled, onSuccess: runtime.done, onDirtyChange: runtime.dirty, onBusyChange: runtime.busy }),
  });
}
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  runtime.mutations = {}; vi.clearAllMocks();
  runtime.upload.mockImplementation(async (input: any) => ({ kind: input.kind, key: `synthetic/${input.clientRequestId}/${input.fileName}`, name: input.fileName, mimeType: input.mimeType, size: 32 }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });
async function render(extra: any = {}) { await act(async () => root.render(createElement(Host, extra))); }
function button(text: string) { const node = [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent?.trim() === text); if (!node) throw new Error(`Missing button ${text}`); return node; }
async function click(text: string) { await act(async () => { button(text).click(); await tick(); }); }
async function fill(label: string, value: string) {
  const node = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`); if (!node) throw new Error(`Missing input ${label}`);
  await act(async () => { Object.getOwnPropertyDescriptor(node.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true })); node.dispatchEvent(new Event("change", { bubbles: true })); });
}
async function select(label: string, value: string) { await act(async () => { const node = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!; node.value = value; node.dispatchEvent(new Event("change", { bubbles: true })); }); }
async function check(label: string) { await act(async () => host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!.click()); }
async function row(n = 1, pn = `PN${n}`, location = "") { await fill(`第${n}行料号`, pn); await fill(`第${n}行数量`, "10"); await fill(`第${n}行年份/DC`, "2026"); const price = host.querySelector(`[aria-label="第${n}行采购单价"]`); if (price) await fill(`第${n}行采购单价`, "1.13"); if (location) await fill(`第${n}行库房位置`, location); }
async function paste(text: string) { if (!host.querySelector('[aria-label="Excel TSV"]')) await click("粘贴表格"); await fill("Excel TSV", text); await click("读取粘贴"); await click("预览"); }
async function attachment() {
  if (!host.querySelector('[aria-label="选择合同"]')) await click("照片与备注 · 单据附件展开 ↓");
  await act(async () => { const node = host.querySelector<HTMLInputElement>('[aria-label="选择合同"]')!; Object.defineProperty(node, "files", { configurable: true, value: [new File(["synthetic"], "contract.pdf", { type: "application/pdf" })] }); node.dispatchEvent(new Event("change", { bubbles: true })); await tick(); });
}
async function workbook() {
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["料号", "数量", "年份/DC", "采购单价", "库房位置"], ["FROM-FILE", 3, "2026", 2, "F-3"]]), "采购");
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }); const file = new File([bytes], "synthetic.xlsx"); Object.defineProperty(file, "arrayBuffer", { value: async () => bytes });
  await act(async () => { const node = host.querySelector<HTMLInputElement>('[aria-label="选择 Excel"]')!; Object.defineProperty(node, "files", { configurable: true, value: [file] }); node.dispatchEvent(new Event("change", { bubbles: true })); await tick(); });
  await click("预览");
}

describe("真实父编辑器 + 统一采购明细表（无网络/数据库写入）", () => {
  it("始终只有一张可编辑明细表、一份税设置和一个父保存入口，默认一空行", async () => {
    await render();
    expect(host.querySelectorAll('[data-testid="inbound-bulk-form"]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-testid="inbound-bulk-preview"] tbody tr')).toHaveLength(1);
    expect(host.querySelectorAll('[aria-label="税率"]')).toHaveLength(1);
    expect(host.querySelector('[data-bulk-step="本批设置"]')).toBeNull();
    expect(host.querySelector('[aria-label="物料1 料号/型号"]')).toBeNull();
    expect(host.querySelector('[aria-label="第1行料号"]')?.getAttribute("value")).toBe("");
    expect(host.querySelector(".inbound-entry-actions")).toBeNull(); expect(button("保存为在途").disabled).toBe(false);
  });
  it("手工 → 粘贴 → Excel追加到同表，保留原库位、附件UUID和手工修改，重复预览不重复导入", async () => {
    await render(); await row(1, "MANUAL", "A-1"); await attachment();
    await paste("料号\t数量\t年份/DC\t采购单价\t库房位置\nFROM-PASTE\t2\t2026\t3\tP-2");
    await fill("第2行数量", "7"); await click("查看对应"); expect(button("已追加到明细").disabled).toBe(true);
    await workbook();
    expect(host.querySelectorAll('[data-testid="inbound-bulk-preview"] tbody tr')).toHaveLength(3);
    expect(host.querySelector<HTMLInputElement>('[aria-label="第1行库房位置"]')!.value).toBe("A-1");
    expect(host.querySelector<HTMLInputElement>('[aria-label="第2行数量"]')!.value).toBe("7");
    await click("保存为在途"); const payload = runtime.mutations.bulkCreate.mock.calls[0][0];
    expect(payload.rows.map((item: any) => item.partNumber)).toEqual(["MANUAL", "FROM-PASTE", "FROM-FILE"]);
    expect(payload.documents).toHaveLength(1); expect(payload.clientRequestId).toBe(runtime.upload.mock.calls[0][0].clientRequestId); expect(runtime.mutations.create).not.toHaveBeenCalled();
    expect(runtime.done).toHaveBeenCalledOnce();
  });
  it("更换表头映射不清空明细，重复读取同一粘贴不静默重复追加", async () => {
    await render(); await row(); const data = "料号\t数量\t年份/DC\t采购单价\nSECOND\t2\t2026\t1";
    await paste(data); await click("读取粘贴"); await select("品牌对应列", ""); await click("预览");
    expect(host.querySelectorAll('[data-testid="inbound-bulk-preview"] tbody tr')).toHaveLength(2); expect(host.textContent).toContain("未重复导入");
  });
  it("填空白/选中行默认保留已有值，覆盖必须明确二次确认", async () => {
    await render(); await row(1, "ONE", "OLD"); await click("新增行"); await row(2); await click("新增行"); await row(3);
    await fill("批量库房位置", "FILL"); await check("选择第2行"); await click("应用选中行（仅空白）");
    expect(host.querySelector<HTMLInputElement>('[aria-label="第1行库房位置"]')!.value).toBe("OLD");
    expect(host.querySelector<HTMLInputElement>('[aria-label="第2行库房位置"]')!.value).toBe("FILL");
    expect(host.querySelector<HTMLInputElement>('[aria-label="第3行库房位置"]')!.value).toBe("");
    await click("填充空白库位"); expect(host.querySelector<HTMLInputElement>('[aria-label="第3行库房位置"]')!.value).toBe("FILL");
    await check("选择第1行"); await fill("批量库房位置", "NEW"); const confirm = vi.spyOn(window, "confirm").mockReturnValue(false); await click("覆盖选中行库位…");
    expect(confirm).toHaveBeenCalledOnce(); expect(host.querySelector<HTMLInputElement>('[aria-label="第1行库房位置"]')!.value).toBe("OLD");
    confirm.mockReturnValue(true); await click("覆盖选中行库位…"); expect(host.querySelector<HTMLInputElement>('[aria-label="第1行库房位置"]')!.value).toBe("NEW");
    expect(host.querySelector<HTMLInputElement>('[aria-label="第3行库房位置"]')!.value).toBe("FILL");
  });
  it("直接入库逐行校验库位，在途允许空库位；两种状态进入同一父保存", async () => {
    await render(); await row(); await click("已入库"); await click("确认入库"); expect(runtime.mutations.create).not.toHaveBeenCalled(); expect(host.textContent).toContain("请填库房位置");
    await click("在途"); await click("保存为在途"); expect(runtime.mutations.create.mock.calls[0][0]).toMatchObject({ status: "in_transit", partNumber: "PN1" });
  });
  it("打包总价仅填一次，税切换与父汇总/费用/批量payload一致", async () => {
    await render(); await row(); await click("新增行"); await row(2); await click("整单打包价"); await fill("整单打包总价", "113"); await fill("税率", "9"); await click("未税"); await fill("费用1 金额", "10.25");
    expect(host.querySelectorAll('[aria-label="整单打包总价"]')).toHaveLength(1); expect(host.querySelector('[aria-label="整批打包总价"]')).toBeNull(); expect(host.querySelector('[aria-label="第1行采购单价"]')).toBeNull();
    expect(host.querySelector(".i2-summary")!.textContent).toContain("¥123.25"); expect(host.querySelector<HTMLInputElement>('[aria-label="税率"]')!.value).toBe("0");
    await click("含税"); expect(host.querySelector<HTMLInputElement>('[aria-label="税率"]')!.value).toBe("9"); await click("未税"); await click("保存为在途");
    const payload = runtime.mutations.bulkCreate.mock.calls[0][0]; expect(payload).toMatchObject({ pricingMode: "package", packageTotalCost: 113, unitCostBasis: "CNY_TAX_EXCLUDED", taxRate: 0, costs: [{ amount: "10.25", payee: "supplier" }] }); expect(payload.rows).toMatchObject([{ unitCost: null }, { unitCost: null }]); expect(payload.rows.every((item: any) => !("packageTotalCost" in item))).toBe(true);
  });
  it("单行沿用create：保留费用、供应商订单号、照片、付款及行供应商覆盖", async () => {
    await render({ seed: { photos: [{ key: "synthetic/photo", name: "photo.png", mimeType: "image/png", size: 12, url: "https://files.invalid/photo.png" }] } }); await row(); await fill("供应商订单号", "PO-SYNTHETIC"); await fill("费用1 金额", "2.50"); await fill("第1行供应商", "行覆盖供应商"); await click("已付全款"); await click("保存为在途");
    expect(runtime.mutations.bulkCreate).not.toHaveBeenCalled(); expect(runtime.mutations.create.mock.calls[0][0]).toMatchObject({ supplierOrderNo: "PO-SYNTHETIC", supplierName: "行覆盖供应商", payment: { mode: "paid" }, costs: [{ amount: "2.50" }], photos: [{ key: "synthetic/photo" }] });
  });
  it("缺价经过Bulk 0元确认再进父保存，父共享字段变化必须重新确认", async () => {
    await render(); await row(); await fill("第1行采购单价", ""); await click("保存为在途"); expect(host.querySelector('[role="alertdialog"]')).not.toBeNull(); expect(runtime.mutations.create).not.toHaveBeenCalled();
    await fill("供应商订单号", "CHANGED"); await click("保存为在途"); await click("按 0 元录入"); expect(runtime.mutations.create).toHaveBeenCalledOnce(); expect(runtime.mutations.create.mock.calls[0][0].supplierOrderNo).toBe("CHANGED");
  });
  it("采购员导入范围校验与单行覆盖保留，普通员工不能导入其他人", async () => {
    await render({ scope: { ...team, canChooseBuyer: false, scope: "self" } });
    await paste("料号\t数量\t年份/DC\t采购单价\t采购员\nIMPORTED\t2\t2026\t1\tbuyer-b"); await click("保存为在途");
    expect(runtime.mutations.create).not.toHaveBeenCalled(); expect(host.textContent).toContain("当前员工仅能归属本人"); expect(host.querySelector<HTMLSelectElement>('[aria-label="采购员"]')!.disabled).toBe(true);
  });
  it("顶部采购员修改作用于默认行，明确导入采购员不被顶部默认静默覆盖", async () => {
    await render(); await row(); await paste("料号\t数量\t年份/DC\t采购单价\t采购员\nSECOND\t2\t2026\t1\tbuyer-a"); await select("采购员", "8"); await click("保存为在途");
    expect(runtime.mutations.bulkCreate.mock.calls[0][0].rows).toMatchObject([{ buyerUserId: 8, operator: "采购乙" }, { buyerUserId: 7, operator: "采购甲" }]);
  });
  it("不确定结果冻结顶部/库位/附件/费用，候选刷新后仅重试原UUID及同一payload", async () => {
    await render(); await row(); runtime.mutations.create.mockRejectedValue(new Error("synthetic timeout")); await click("保存为在途"); const original = runtime.mutations.create.mock.calls[0][0];
    for (const label of ["税率", "供应商名称", "供应商订单号", "预计到货日期", "费用1 金额", "第1行料号", "批量库房位置"]) expect(host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!.disabled).toBe(true);
    expect(button("新增行").disabled).toBe(true); expect(runtime.busy).toHaveBeenCalledWith(true);
    await render({ scope: { ...team, options: [team.options[1]] } }); await click("重试原请求"); expect(runtime.mutations.create.mock.calls[1][0]).toBe(original);
  });
  it("多行资料补充失败冻结完整快照，重试使用原采购员并不重写已成功资料", async () => {
    await render(); await row(); await click("新增行"); await row(2); await fill("供应商订单号", "PO"); runtime.mutations.update.mockResolvedValueOnce({ success: true }).mockRejectedValueOnce(new Error("synthetic metadata timeout"));
    await click("保存为在途"); const original = runtime.mutations.bulkCreate.mock.calls[0][0]; expect(host.textContent).toContain("批量入库单已创建，但资料未保存");
    await render({ scope: { ...team, options: [team.options[1]] } }); runtime.mutations.update.mockResolvedValue({ success: true }); await click("重试原请求");
    expect(runtime.mutations.bulkCreate.mock.calls[1][0]).toBe(original); expect(runtime.mutations.update).toHaveBeenCalledTimes(3); expect(runtime.mutations.update.mock.calls[2][0]).toMatchObject({ id: 102, data: { supplierOrderNo: "PO", buyerUserId: 7, operator: "采购甲" } }); expect(runtime.done).toHaveBeenCalledOnce();
  });
  it("附件上传期间锁顶部和提交，完成后同一父请求可保存", async () => {
    let resolve!: (value: any) => void; runtime.upload.mockImplementation(() => new Promise(done => { resolve = done; }));
    await render(); await row(); await attachment(); expect(button("保存为在途").disabled).toBe(true); expect(host.querySelector<HTMLInputElement>('[aria-label="供应商订单号"]')!.disabled).toBe(true);
    const input = runtime.upload.mock.calls[0][0]; await act(async () => resolve({ kind: input.kind, key: "synthetic/upload", name: input.fileName, mimeType: input.mimeType, size: 12 })); await click("保存为在途"); expect(runtime.mutations.create.mock.calls[0][0].documents).toHaveLength(1);
  });
  it("统一表更多字段保留封装批次并进入原资料补充接口，不丢单据及行备注", async () => {
    await render(); await row(); await click("新增行"); await row(2); await click("显示更多字段");
    await fill("第2行封装", "QFN32"); await fill("第2行批次 / Lot No.", "LOT-SYNTHETIC"); await fill("第2行备注", "行备注");
    await click("照片与备注 · 单据附件展开 ↓"); await fill("备注", "单据备注"); await click("保存为在途");
    expect(runtime.mutations.bulkCreate.mock.calls[0][0].rows[1].note).toBe("单据备注\n行备注");
    expect(runtime.mutations.update.mock.calls[1][0]).toMatchObject({ id: 102, data: { packageType: "QFN32", lotNumber: "LOT-SYNTHETIC", note: "单据备注\n行备注" } });
  });
  it("只改了年份的默认行不能被导入当作空占位静默删除", async () => {
    await render(); await fill("第1行年份/DC", "2024"); await paste("料号\t数量\t年份/DC\t采购单价\nNEW\t1\t2026\t1");
    expect(host.querySelectorAll('[data-testid="inbound-bulk-preview"] tbody tr')).toHaveLength(2);
    expect(host.querySelector<HTMLInputElement>('[aria-label="第1行年份/DC"]')!.value).toBe("2024");
  });
  it("只修改父订单号也触发脏状态，修改共享字段会取消旧0元确认", async () => {
    await render(); await fill("供应商订单号", "ONLY-TOP-EDIT"); expect(runtime.dirty).toHaveBeenCalledWith(true);
    await row(); await fill("第1行采购单价", ""); await click("保存为在途"); expect(host.querySelector('[role="alertdialog"]')).not.toBeNull();
    await fill("供应商订单号", "NEW-TOP-EDIT"); expect(host.querySelector('[role="alertdialog"]')).toBeNull(); expect(runtime.mutations.create).not.toHaveBeenCalled();
  });
  it("父owner变化对迟到附件做fencing，不把旧附件带入新归属的提交", async () => {
    let resolve!: (value: any) => void; runtime.upload.mockImplementation(() => new Promise(done => { resolve = done; }));
    await render(); await row(); await attachment(); const input = runtime.upload.mock.calls[0][0]; await render({ owner: "another-synthetic-owner" });
    await act(async () => resolve({ kind: input.kind, key: "synthetic/old-owner", name: input.fileName, mimeType: input.mimeType, size: 12 }));
    await click("保存为在途"); expect(runtime.mutations.create.mock.calls[0][0].documents).toEqual([]);
  });
});
