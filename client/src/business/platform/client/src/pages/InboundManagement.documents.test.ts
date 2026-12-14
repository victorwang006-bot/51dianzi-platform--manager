// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({
  rows: [] as any[], buyers: {} as any, verified: true, storage: "account-a:enterprise-a", activeStorage: "account-a:enterprise-a", location: "/inbound",
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>, photoRead: vi.fn(), documentsRead: vi.fn(), access: vi.fn(), upload: vi.fn(), onAuthError: vi.fn(),
}));
vi.mock("../../../../BusinessContentFrame", () => ({ default: ({ children }: any) => children }));
vi.mock("../../../../BusinessScope", () => ({ businessStorageScope: () => runtime.activeStorage, useBusinessScope: () => ({ frontUser: { id: 201 }, merchantId: 301, staffPrincipal: { frontendUserId: 201 }, storageScope: runtime.storage, contextVerification: { state: runtime.verified ? "verified" : "revalidating", identity: runtime.storage, authorizationVersion: "synthetic-proof-1" }, onAuthorizationError: runtime.onAuthError }) }));
vi.mock("../../../../../lib/adminNewInformation", async importOriginal => ({ ...(await importOriginal<any>()), useAdminNewInformationContextRows: () => ({ getRow: () => ({ isNew: false, ref: undefined }) }) }));
vi.mock("wouter", () => ({ useLocation: () => [runtime.location, vi.fn()] }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../../../api/business-trpc", () => {
  const query = (name: string) => ({
    useQuery: (input: any) => ({ data: name === "context" ? { actorUserId: 201, salesOrderPicker: { scope: "team", teamId: 9 } } : name === "list" ? { items: [{ id: 99, name: input?.keyword || "合成供应商" }] } : name === "listDocuments" ? runtime.rows : name === "procurementBuyers" ? runtime.buyers : name === "photos" ? [] : name === "costs" ? {order: {revision: 0, costTotal: "6.78"}, costs: []} : name === "history" ? {events: []} : undefined, isLoading: false, isFetching: false, isError: false, isSuccess: true, refetch: vi.fn() }),
    useMutation: () => ({ mutate: runtime.mutations[name] ??= vi.fn(), mutateAsync: name === "uploadDocument" ? runtime.upload : (runtime.mutations[name] ??= vi.fn()), isPending: false }),
    invalidate: vi.fn(), cancel: vi.fn(),
    fetch: name === "getDocument" ? vi.fn(async ({ id }) => runtime.rows.find(row => row.id === id)) : name === "photos" ? runtime.photoRead : name === "documents" ? runtime.documentsRead : name === "documentAccess" ? runtime.access : vi.fn(),
  });
  const domain = new Proxy({}, { get: (_target, name: string) => query(name) });
  const utils = new Proxy({}, { get: () => domain });
  return { trpc: new Proxy({ useUtils: () => utils }, { get: (target, name: string) => name === "useUtils" ? target.useUtils : domain }) };
});
import InboundManagement from "./InboundManagement";
const contract = { kind: "contract", key: "synthetic-private/contract", name: "合成旧合同.pdf", mimeType: "application/pdf", size: 64, url: "https://files.invalid/private?signature=old", expiresIn: 300 };
const receipt = { kind: "bank_receipt", key: "synthetic-private/receipt", name: "合成旧水单.png", mimeType: "image/png", size: 32, url: "https://files.invalid/private?signature=old", expiresIn: 300 };
let host: HTMLDivElement, root: Root;
const wait = () => new Promise(resolve => setTimeout(resolve, 20));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks(); runtime.mutations = {};
  runtime.storage = "account-a:enterprise-a"; runtime.activeStorage = runtime.storage; runtime.verified = true; runtime.location = "/inbound";
  runtime.buyers = { actorUserId: 201, canChooseBuyer: true, teamId: 9, scope: "team", options: [{ userId: 201, name: "采购甲", username: "buyer-a" }, { userId: 202, name: "采购乙", username: "buyer-b" }] };
  runtime.rows = [{ id: 1, slipNo: "SYNTHETIC-ONLY-1", partNumber: "STM32", qty: 3, prodYear: "2026", status: "in_transit", unitCost: "2.26", unitCostTaxIncluded: "2.26", costTotal: "6.78", taxRate: "13", unitCostBasis: "CNY_TAX_INCLUDED", supplierName: "合成供应商", location: "A-01", inboundDate: "2026-11-17", operator: "采购甲", buyerUserId: 201, paymentCategory: "unpaid", paidAmount: "0.00", paymentTracked: true, paymentPercentage: null }];
  runtime.photoRead.mockResolvedValue([]); runtime.documentsRead.mockResolvedValue([contract, receipt]);
  runtime.access.mockImplementation(async ({ key }) => ({ ...(key === contract.key ? contract : receipt), url: "https://files.invalid/private?signature=current" }));
  runtime.upload.mockImplementation(async input => ({ kind: input.kind, key: `synthetic-private/${input.fileName}`, name: input.fileName, mimeType: input.mimeType, size: 64, url: "https://files.invalid/private?signature=upload", expiresIn: 300 }));
  runtime.mutations.create = vi.fn().mockRejectedValue(new Error("NetworkError"));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });
async function render() { await act(async () => root.render(createElement(InboundManagement))); }
function form() { return host.querySelector<HTMLElement>('[aria-label="新建采购入库单"],[aria-label="编辑入库单"]')!; }
function visibleSingle() { return form().querySelector<HTMLElement>('.i2-fields')!; }
function button(text: string, within: ParentNode = host) { const found = Array.from(within.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.trim() === text); if (!found) throw new Error(`Missing ${text}`); return found; }
async function click(text: string, within: ParentNode = host) { await act(async () => { button(text, within).click(); await wait(); }); }
async function fill(label: string, value: string) {
  const unified = !!form().querySelector('[data-testid="inbound-bulk-form"]');
  const aliases: Record<string, string> = unified ? {"料号/型号": "第1行料号", "计划到货数量": "第1行数量", "物料1 单价": "第1行采购单价"} : {"料号/型号": "物料1 料号/型号", "计划到货数量": "物料1 数量"};
  const input = form().querySelector<HTMLInputElement>(`input[aria-label="${aliases[label] || label}"]`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true })); });
  if (label === "供应商名称") {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)); });
    await click(value, form());
  }
}
async function choose(kind: string, name: string, type: string) {
  if (!form().querySelector(`[aria-label="选择${kind}"]`)) await click("照片与备注 · 单据附件展开 ↓", form());
  const input = Array.from(form().querySelectorAll<HTMLInputElement>(`[aria-label="选择${kind}"]`)).find(node => !node.closest('[hidden]'))!;
  await act(async () => { Object.defineProperty(input, "files", { configurable: true, value: [new File(["synthetic only"], name, { type })] }); input.dispatchEvent(new Event("change", { bubbles: true })); await wait(); });
}
async function openCreate() { await render(); await click("新建采购入库"); }
async function validCreate() { await fill("料号/型号", "stm32"); await fill("计划到货数量", "3"); await fill("物料1 单价", "2.26"); await fill("供应商名称", "合成供应商"); }
async function openEdit() { await render(); await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="操作 SYNTHETIC-ONLY-1"]')!.click()); await click("编辑"); await click("照片与备注 · 单据附件展开 ↓", form()); }

describe("actual inbound documents UI, synthetic provider/transport only", () => {
  it("new create uploads bind the original UUID and submit stable refs without changing unpaid/amount fields", async () => {
    await openCreate(); await validCreate(); await choose("合同", "contract.pdf", "application/pdf"); await choose("银行付款水单", "receipt.png", "image/png"); await click("保存为在途", form());
    const payload = runtime.mutations.create.mock.calls[0][0]; expect(payload.clientRequestId).toBe(runtime.upload.mock.calls[0][0].clientRequestId); expect(payload.clientRequestId).toBe(runtime.upload.mock.calls[1][0].clientRequestId);
    expect(payload.documents.map((item: any) => item.kind)).toEqual(["contract", "bank_receipt"]); expect(payload.documents[0]).not.toHaveProperty("url"); expect(payload.photos).toEqual([]);
    expect(payload.payment).toMatchObject({ mode: "unpaid", amount: undefined, paymentDate: undefined }); expect(runtime.mutations.recordDocumentPayment).not.toHaveBeenCalled();
    expect(form().querySelectorAll('.i2-header')).toHaveLength(1);
  });
  it("optional attachments allow ordinary create, and a failed/unknown create retains its UUID", async () => {
    await openCreate(); await validCreate(); await click("保存为在途", form()); await click("重试原请求", form());
    const [first, second] = runtime.mutations.create.mock.calls; expect(first[0].documents).toEqual([]); expect(first[0].clientRequestId).toBe(second[0].clientRequestId); expect(runtime.mutations.create).toHaveBeenCalledTimes(2);
  });
  it("editing rereads old refs with photos, supplies orderId on new upload, and updates stable documents only", async () => {
    await openEdit(); expect(runtime.photoRead).toHaveBeenCalledWith({ id: 1 }); expect(runtime.documentsRead).toHaveBeenCalledWith({ id: 1 }, { staleTime: 0 }); expect(form().textContent).toContain(contract.name);
    await choose("银行付款水单", "new-receipt.png", "image/png"); expect(runtime.upload.mock.calls[0][0].orderId).toBe(1);
    await click("保存修改", form()); const payload = runtime.mutations.update.mock.calls[0][0]; expect(payload.id).toBe(1); expect(payload.data.documents).toHaveLength(3); expect(payload.data.documents.every((item: any) => !("url" in item))).toBe(true); expect(runtime.mutations.create).not.toHaveBeenCalled();
  });
  it("received-order edit keeps immutable fields and supports clearing document references via updateDetails", async () => {
    runtime.rows[0].status = "received"; await openEdit(); expect(form().textContent).toContain("日期/DC 暂由后端锁定");
    await act(async () => { form().querySelector<HTMLButtonElement>(`[aria-label="删除合同 ${contract.name}"]`)!.click(); form().querySelector<HTMLButtonElement>(`[aria-label="删除银行付款水单 ${receipt.name}"]`)!.click(); });
    await click("保存修改", form()); expect(runtime.mutations.updateDetails.mock.calls[0][0]).toMatchObject({ id: 1, documents: [], photos: [], location: "A-01" }); expect(runtime.mutations.update).not.toHaveBeenCalled();
  });
  it("detail reopen rereads old refs and each class downloads only by id/key documentAccess", async () => {
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await render(); await click("SYNTHETIC-ONLY-1"); expect(runtime.documentsRead).toHaveBeenCalledWith({ id: 1 }, { staleTime: 0 });
    await act(async () => { host.querySelector<HTMLButtonElement>(`[aria-label="下载合同 ${contract.name}"]`)!.click(); await wait(); }); expect(runtime.access).toHaveBeenCalledWith({ id: 1, key: contract.key, mode: "download" }, { staleTime: 0 });
    await act(async () => { host.querySelector<HTMLButtonElement>(`[aria-label="下载银行付款水单 ${receipt.name}"]`)!.click(); await wait(); }); expect(runtime.access).toHaveBeenCalledWith({ id: 1, key: receipt.key, mode: "download" }, { staleTime: 0 }); expect(anchorClick).toHaveBeenCalledTimes(2);
    await click("关闭", host.querySelector('[aria-label="入库单详情"]')!); await click("SYNTHETIC-ONLY-1"); expect(runtime.documentsRead).toHaveBeenCalledTimes(2);
  });
  it("late upload after authorization/enterprise changes never associates the wrong draft; upload prevents submit/close", async () => {
    const pending = deferred<any>(); runtime.upload.mockImplementation(() => pending.promise);
    await openCreate(); await validCreate(); await choose("合同", "contract.pdf", "application/pdf"); expect(button("保存为在途", form()).disabled).toBe(true); await act(async () => form().querySelector<HTMLButtonElement>('[aria-label="关闭入库单"]')!.click()); expect(form()).not.toBeNull();
    expect(form().querySelector<HTMLSelectElement>('select[aria-label="采购员"]')!.disabled).toBe(true);
    runtime.verified = false; await render();
    await act(async () => pending.resolve({ ...contract, name: "contract.pdf" })); expect(form().textContent).not.toContain("contract.pdf");
    runtime.activeStorage = "account-b:enterprise-b"; await render(); expect(button("保存为在途", form()).disabled).toBe(true);
  });
  it("late old edit read cannot replace a newly opened create draft", async () => {
    const pending = deferred<any[]>(); runtime.documentsRead.mockImplementation(() => pending.promise);
    await render(); await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="操作 SYNTHETIC-ONLY-1"]')!.click()); await click("编辑"); await click("新建采购入库");
    await act(async () => pending.resolve([contract])); expect(form().getAttribute("aria-label")).toBe("新建采购入库单"); expect(form().textContent).not.toContain(contract.name);
  });
});

describe("v2 server-authorized documents-only legacy edit", () => {
  it("received legacy with listed server flag disables other controls and saves strict metadata only", async () => {
    runtime.rows[0].status = "received"; runtime.rows[0].buyerUserId = null;
    runtime.documentsRead.mockResolvedValue([{ ...contract, documentsOnly: true }, receipt]);
    await openEdit(); expect(form().querySelector<HTMLInputElement>('[aria-label="供应商名称"]')!.disabled).toBe(true);
    expect(form().querySelector<HTMLInputElement>('[aria-label="物料1 单价"]')!.matches(":disabled")).toBe(true);
    expect(form().querySelector<HTMLTextAreaElement>('textarea')!.matches(":disabled")).toBe(true);
    await choose("银行付款水单", "legacy-receipt.png", "image/png");
    await click("保存修改", form()); const payload = runtime.mutations.saveDocuments.mock.calls[0][0];
    expect(Object.keys(payload).sort()).toEqual(["documents", "id"]); expect(payload.id).toBe(1); expect(payload.documents).toHaveLength(3);
    payload.documents.forEach((ref: any) => expect(Object.keys(ref).sort()).toEqual(["key", "kind", "mimeType", "name", "size"]));
    for (const name of ["update", "updateDetails", "create", "recordDocumentPayment", "receiveDocument"]) expect(runtime.mutations[name]).not.toHaveBeenCalled();
  });
  it("empty old list does not guess financial permission; successful new upload server flag enables metadata-only save", async () => {
    runtime.rows[0].status = "received"; runtime.rows[0].buyerUserId = null; runtime.documentsRead.mockResolvedValue([]);
    runtime.upload.mockImplementation(async input => ({ ...contract, kind: input.kind, name: input.fileName, mimeType: input.mimeType, documentsOnly: true }));
    await openEdit(); expect(form().querySelector<HTMLInputElement>('[aria-label="供应商名称"]')!.disabled).toBe(false); await choose("合同", "legacy.pdf", "application/pdf");
    expect(form().querySelector<HTMLInputElement>('[aria-label="供应商名称"]')!.disabled).toBe(true); await click("保存修改", form());
    expect(runtime.mutations.saveDocuments).toHaveBeenCalledOnce(); expect(runtime.mutations.updateDetails).not.toHaveBeenCalled();
    const dto = runtime.mutations.saveDocuments.mock.calls[0][0]; expect(dto.documents[0]).not.toHaveProperty("documentsOnly"); expect(dto.documents[0]).not.toHaveProperty("url");
  });
  it("online v2 flag discovered after editing switches to strict documents-only payload (previous metadata is not sent)", async () => {
    runtime.rows[0].status = "received"; runtime.documentsRead.mockResolvedValue([]); await openEdit(); await fill("供应商名称", "不可静默丢失的修改");
    runtime.upload.mockImplementation(async input => ({ ...contract, kind: input.kind, name: input.fileName, mimeType: input.mimeType, documentsOnly: true }));
    await choose("合同", "legacy.pdf", "application/pdf"); await click("保存修改", form());
    expect(runtime.mutations.saveDocuments).toHaveBeenCalledOnce(); expect(runtime.mutations.update).not.toHaveBeenCalled(); expect(runtime.mutations.updateDetails).not.toHaveBeenCalled(); expect(runtime.mutations.saveDocuments.mock.calls[0][0]).not.toHaveProperty("supplierName");
  });
  it("server access flag can select documents-only without propagating mode/flag/url into save refs", async () => {
    runtime.rows[0].status = "received"; runtime.access.mockImplementation(async ({ key }) => ({ ...(key === contract.key ? contract : receipt), documentsOnly: true, url: "https://files.invalid/private-current" }));
    await openEdit(); await act(async () => { form().querySelector<HTMLButtonElement>(`[aria-label="预览合同 ${contract.name}"]`)!.click(); await wait(); });
    expect(form().querySelector<HTMLInputElement>('[aria-label="供应商名称"]')!.disabled).toBe(true); await click("关闭预览", form()); await act(async () => form().querySelector<HTMLButtonElement>(`[aria-label="删除合同 ${contract.name}"]`)!.click()); await click("保存修改", form());
    const payload = runtime.mutations.saveDocuments.mock.calls[0][0]; expect(payload.documents).toEqual([receipt].map(({ kind, key, name, mimeType, size }) => ({ kind, key, name, mimeType, size }))); expect(runtime.mutations.update).not.toHaveBeenCalled();
  });
  it("buyerless or flagged-false row never locally infers documents-only, modern original transaction stays intact", async () => {
    runtime.rows[0].buyerUserId = null; runtime.documentsRead.mockResolvedValue([{ ...contract, documentsOnly: false }]);
    await openEdit(); await fill("供应商名称", "合成供应商更新"); await click("保存修改", form()); expect(runtime.mutations.update).toHaveBeenCalledOnce(); expect(runtime.mutations.saveDocuments).not.toHaveBeenCalled();
  });
  it("metadata-only clearing persists [] and never changes stock, price or payment", async () => {
    runtime.rows[0].status = "received"; runtime.documentsRead.mockResolvedValue([{ ...contract, documentsOnly: true }]); await openEdit();
    await act(async () => form().querySelector<HTMLButtonElement>(`[aria-label="删除合同 ${contract.name}"]`)!.click()); await click("保存修改", form());
    expect(runtime.mutations.saveDocuments.mock.calls[0][0]).toEqual({ id: 1, documents: [] }); expect(runtime.mutations.update).not.toHaveBeenCalled(); expect(runtime.mutations.updateDetails).not.toHaveBeenCalled();
  });
});
