// @vitest-environment jsdom
import React, { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { webcrypto, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BatchUpload } from "../channelInventory/BatchUpload";
import type { HistoryDetail } from "./customerUploadHistory";
const rt = vi.hoisted(() => ({ current: true, context: vi.fn(), create: vi.fn(), detail: vi.fn(), reconcile: vi.fn(), channel: vi.fn(), upload: vi.fn(), close: vi.fn(), auth: vi.fn() }));
vi.mock("wouter", () => ({ useLocation: () => ["/customers", vi.fn()] }));
vi.mock("../../../../../api/business-trpc", () => ({ trpc: { useUtils: () => ({ client: { channelInventory: {
  customerSupplyContext: { query: rt.context }, createCustomerMaterial: { mutate: rt.create }, customerUploadHistoryGet: { query: rt.detail }, customerUploadReconcileBatch: { mutate: rt.reconcile }, getChannel: { query: rt.channel },
} } }) } }));
vi.mock("../channelInventory/BatchUpload", () => ({ batchUploadDialogStyle: {}, BatchUpload: (props: ComponentProps<typeof BatchUpload>) => { rt.upload(props); return React.createElement("div", null, props.sourceDetails); } }));
import { CustomerSupplyUploadDialog } from "./CustomerSupplyUploadDialog";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const identity = { enterpriseId: 31, actorUserId: 7, key: "stability-auth" };
const context = () => ({ customer: { id: 801, name: "原客户", version: 4, industryCode: "electronic_components", archivedAt: null }, channel: { id: 411, active: true, revision: 8, type: "agent" }, canUpload: true, disabledReason: null });
function history(): HistoryDetail {
  const rowRequestId = randomUUID();
  const payload = { expectedEnterpriseId: 31, expectedActorUserId: 7, customerId: 801, expectedCustomerVersion: 4, channelId: 411,
    uploadBatchId: 501, requestId: rowRequestId, partNumber: "ONE", brand: "TI", qty: null, price: null, currency: "CNY", taxIncluded: null, dateCode: null, leadTime: null, note: null };
  return { history: { historyId: randomUUID(), customerId: 801, revision: 4, originalFile: { fileName: "source.xlsx" }, capabilities: { canConfirm: true }, latestVersionId: null }, selectedVersion: null, originalSheets: [], versions: [],
    confirmation: { confirmationId: randomUUID(), batchRequestId: randomUUID(), batch: { id: 501, batchCode: randomUUID(), customerId: 801, channelId: 411, revision: 1 }, entries: [{ rowRequestId, uploadBatchId: 501, status: "unknown", rowId: randomUUID(), logicalRowId: randomUUID(), payload }], excludedRows: [] } } as unknown as HistoryDetail;
}
let root: Root | undefined; let host: HTMLDivElement;
function upload(): ComponentProps<typeof BatchUpload> { return rt.upload.mock.calls.at(-1)![0]; }
async function flush(ms = 0) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
async function setup(d = history()) {
  act(() => root!.render(React.createElement(CustomerSupplyUploadDialog, { customerId: 801, identity, initialHistory: d, isCurrent: () => rt.current, onClose: rt.close, onComplete: vi.fn(), onAuthorizationError: rt.auth })));
  await flush();
  if (rt.upload.mock.calls.length) act(() => { const p = upload(); p.onRestoreSession!(p.sessionData, p.initialRecovery!.entries, p.initialRecovery!.uploadBatch); });
  return d;
}
async function beginCreate() {
  const p = upload(), entry = p.initialRecovery!.entries[0];
  let result!: Promise<{ value?: unknown; error?: unknown }>;
  act(() => { result = p.onCreate(entry.payload, entry.requestId, entry.uploadBatchId).then(value => ({ value }), error => ({ error })); });
  await flush(); return { result, entry };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("crypto", webcrypto); Object.values(rt).forEach(value => { if (typeof value !== "boolean") value.mockReset(); }); rt.current = true; rt.context.mockResolvedValue(context());
  rt.create.mockResolvedValue({ item: { id: 901, channelId: 411, uploadBatchId: 501 }, idempotent: true, customerId: 801, channelId: 411 }); sessionStorage.clear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root?.unmount()); root = undefined; host.remove(); document.body.replaceChildren(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("customer upload per-stage deadline and authority isolation", () => {
  it("initial permission read never finishes: aborts at 20s and exposes retry rather than infinite loading", async () => {
    rt.context.mockImplementation(() => new Promise(() => {})); await setup(); const signal = rt.context.mock.calls[0][1].signal as AbortSignal;
    await flush(21_000); expect(signal.aborted).toBe(true); expect(document.body.textContent).toContain("核验上传权限等待超过20秒"); expect(document.body.textContent).toContain("重试核验"); expect(rt.upload).not.toHaveBeenCalled(); expect(rt.create).not.toHaveBeenCalled();
  });
  it("row permission read times out before material write, retaining the frozen UUID", async () => {
    await setup(); rt.context.mockImplementationOnce(() => new Promise(() => {})); const { result, entry } = await beginCreate();
    const signal = rt.context.mock.calls.at(-1)![1].signal as AbortSignal; await flush(20_000);
    expect(await result).toMatchObject({ error: expect.any(Error) }); expect(signal.aborted).toBe(true); expect(rt.create).not.toHaveBeenCalled(); expect(upload().initialRecovery!.entries[0].requestId).toBe(entry.requestId);
  });
  it("write deadline aborts the actual mutation, ignores its late success and retries only the original complete CAS payload", async () => {
    await setup(); let finish!: (value: unknown) => void; rt.create.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { result, entry } = await beginCreate(); const first = rt.create.mock.calls[0][0]; const signal = rt.create.mock.calls[0][1].signal as AbortSignal;
    await flush(1100); expect(document.body.textContent).toContain("保存当前物料 · 请求等待 1 秒"); await flush(43_900);
    expect(await result).toMatchObject({ error: expect.objectContaining({ message: expect.stringContaining("等待超过45秒") }) }); expect(signal.aborted).toBe(true);
    finish({ item: { id: 901, channelId: 411, uploadBatchId: 501 }, customerId: 801, channelId: 411, idempotent: false }); await flush();
    const retry = await beginCreate(); expect(await retry.result).toHaveProperty("value"); expect(rt.create).toHaveBeenCalledTimes(2); expect(rt.create.mock.calls[1][0]).toEqual(first); expect(first.requestId).toBe(entry.requestId); expect(first).toMatchObject({ expectedCustomerVersion: 4, expectedEnterpriseId: 31, expectedActorUserId: 7, uploadBatchId: 501 });
  });
  it("pause callback really aborts the active row transport even if it never rejects itself", async () => {
    await setup(); rt.create.mockImplementation(() => new Promise(() => {})); const { result } = await beginCreate(); const signal = rt.create.mock.calls[0][1].signal as AbortSignal;
    act(() => upload().cancelPendingRequests!()); await flush(); expect(signal.aborted).toBe(true); expect(await result).toMatchObject({ error: expect.any(Error) }); expect(rt.create).toHaveBeenCalledTimes(1);
  });
  it.each(["permission", "write"])("late %s response after identity changes cannot write or apply a receipt", async stage => {
    await setup(); let finish!: (value: unknown) => void;
    (stage === "permission" ? rt.context : rt.create).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { result } = await beginCreate(); rt.current = false; await flush(100);
    finish(stage === "permission" ? context() : { item: { id: 901, channelId: 411, uploadBatchId: 501 }, customerId: 801, channelId: 411, idempotent: false }); await flush();
    expect(await result).toMatchObject({ error: expect.any(Error) }); expect(rt.create).toHaveBeenCalledTimes(stage === "permission" ? 0 : 1); expect(rt.auth).not.toHaveBeenCalled();
  });
  it("a fresh revoked permission blocks all writes and closes the old session", async () => {
    await setup(); rt.context.mockResolvedValueOnce({ ...context(), canUpload: false }); const { result } = await beginCreate();
    expect(await result).toMatchObject({ error: expect.any(Error) }); expect(rt.create).not.toHaveBeenCalled(); expect(rt.close).toHaveBeenCalledTimes(1);
  });
  it("reconcile mutation times out and remains cancellable after its preceding history read", async () => {
    const d = await setup(); rt.detail.mockResolvedValue(d); rt.reconcile.mockImplementation(() => new Promise(() => {}));
    let result!: Promise<unknown>; act(() => { result = upload().reconcileQueue!(upload().initialRecovery!.entries).catch(error => error); }); await flush();
    const signal = rt.reconcile.mock.calls[0][1].signal as AbortSignal; await flush(30_000);
    expect(await result).toBeInstanceOf(Error); expect(signal.aborted).toBe(true); expect(rt.create).not.toHaveBeenCalled(); expect(upload().initialRecovery!.entries[0].requestId).toBe(d.confirmation!.entries[0].rowRequestId);
  });
  it("abort cancels the second reconcile phase, not just the first already completed history request", async () => {
    const d = await setup(); rt.detail.mockResolvedValue(d); rt.reconcile.mockImplementation(() => new Promise(() => {}));
    let result!: Promise<unknown>; act(() => { result = upload().reconcileQueue!(upload().initialRecovery!.entries).catch(error => error); }); await flush();
    const signal = rt.reconcile.mock.calls[0][1].signal as AbortSignal; act(() => upload().cancelPendingRequests!()); await flush();
    expect(signal.aborted).toBe(true); expect(await result).toBeInstanceOf(Error); expect(rt.create).not.toHaveBeenCalled();
  });
});
