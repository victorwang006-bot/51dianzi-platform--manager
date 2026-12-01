// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BatchUpload } from "./BatchUpload";
import type { ManagedBatchEntry } from "./management";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const storageKey = "d51-channel-inventory-batch-v1:7:31";
const queue = (): ManagedBatchEntry[] => [1, 2, 3].map(n => ({ row: n + 1, requestId: `${n}1111111-1111-4111-8111-111111111111`, uploadBatchId: 81,
  payload: { channelId: 11, partNumber: `PART-${n}`, brand: "TI", qty: null, dateCode: null, price: null, currency: "CNY", taxIncluded: null, leadTime: null, note: null }, status: n === 1 ? "success" : "pending",
  ...(n === 1 ? { receipt: { item: { id: 91, channelId: 11, uploadBatchId: 81 }, idempotent: true, channelId: 11, customerId: 801, uploadBatchId: 81 } } : {}) }));
const create = vi.fn(), reconcile = vi.fn(), cancel = vi.fn(), busy = vi.fn(), complete = vi.fn();
let root: Root; let host: HTMLDivElement;
function findButton(text: string) { return Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent?.trim() === text); }
function click(text: string) { const button = findButton(text); expect(button).toBeDefined(); act(() => button!.click()); }
async function flush(ms = 0) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
function render(entries = queue()) {
  act(() => root.render(React.createElement(BatchUpload, {
    dialogMode: "content", channels: [{ id: 11, name: "原客户渠道", active: true }], channelTotal: 1, initialChannelId: 11, enterpriseId: 31, actorUserId: 7, customerReview: true,
    initialRecovery: { channelId: 11, name: "source.xlsx", sessionData: { original: true }, entries, uploadBatch: { requestId: "81111111-1111-4111-8111-111111111111", id: 81, batchCode: "original-batch" } },
    onCreate: create, reconcileQueue: reconcile, cancelPendingRequests: cancel,
    onClose: vi.fn(), onDirtyChange: vi.fn(), onBusyChange: busy, onLoadMoreChannels: vi.fn(), loadingMoreChannels: false, isCurrent: () => true, onComplete: complete, onViewResults: vi.fn(),
  })));
}
beforeEach(() => {
  vi.useFakeTimers(); sessionStorage.clear(); create.mockReset().mockResolvedValue({}); reconcile.mockReset().mockImplementation(async (entries: ManagedBatchEntry[]) => entries); cancel.mockReset(); busy.mockReset(); complete.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

describe("bounded upload dialog and original receipt recovery", () => {
  it("restores stale progress by reconciling the original batch only, never recreating saved material", async () => {
    const original = queue(); reconcile.mockImplementation(async (entries: ManagedBatchEntry[]) => entries.map(entry => ({ ...entry, status: "success" })));
    render(original); click("恢复原批次"); await flush();
    expect(reconcile).toHaveBeenCalledTimes(1); expect(reconcile.mock.calls[0][0].map((entry: ManagedBatchEntry) => entry.requestId)).toEqual(original.map(entry => entry.requestId));
    expect(create).not.toHaveBeenCalled(); expect(host.textContent).toContain("原批次全部保存结果已核验"); expect(host.textContent).toContain("已确认保存 3 / 3 条");
    expect(sessionStorage.getItem(storageKey)).toBeNull(); expect(busy.mock.calls.at(-1)).toEqual([false]); expect(findButton("继续处理未完成（沿用原请求）")).toBeUndefined();
  });
  it("a never-settling submit pauses in bounded time, keeps UUIDs and hides conflicting actions while busy", async () => {
    const original = queue(); create.mockImplementation(() => new Promise(() => {})); render(original); click("恢复原批次"); await flush();
    click("继续处理未完成（沿用原请求）"); await flush();
    expect(create).toHaveBeenCalledTimes(1); expect(findButton("继续处理未完成（沿用原请求）")).toBeUndefined(); expect(findButton("查看物料")).toBeUndefined();
    await flush(1100); expect(host.textContent).toContain("正在处理原表第3行"); expect(host.textContent).toContain("请求等待 1 秒");
    click("暂停上传"); await flush(100);
    expect(cancel).toHaveBeenCalled(); expect(busy.mock.calls.at(-1)).toEqual([false]); expect(findButton("暂停上传")).toBeUndefined(); expect(findButton("继续处理未完成（沿用原请求）")).toBeDefined();
    const saved = JSON.parse(sessionStorage.getItem(storageKey)!); expect(saved.entries[1]).toMatchObject({ requestId: original[1].requestId, status: "unknown", payload: original[1].payload }); expect(saved.entries[0].status).toBe("success"); expect(create).toHaveBeenCalledTimes(1);
  });
  it("a continuation reconciles uncertainty before any write and uses the original UUID without repeating success rows", async () => {
    let finish!: (result: unknown) => void; create.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const original = queue(); render(original); click("恢复原批次"); await flush(); click("继续处理未完成（沿用原请求）"); await flush(); click("暂停上传"); await flush(100);
    const order: string[] = [];
    reconcile.mockImplementation(async (entries: ManagedBatchEntry[]) => { order.push("reconcile"); return entries.map((entry, index) => index === 1 ? { ...entry, status: "success" } : entry); });
    create.mockImplementation(async () => { order.push("create"); return {}; });
    click("继续处理未完成（沿用原请求）"); await flush(); finish({}); await flush();
    expect(order[0]).toBe("reconcile"); expect(create).toHaveBeenCalledTimes(2); expect(create.mock.calls.map(call => call[1])).toEqual([original[1].requestId, original[2].requestId]); expect(sessionStorage.getItem(storageKey)).toBeNull();
  });
  it("a submit deadline releases busy without automatically retrying or skipping the uncertain row", async () => {
    create.mockImplementation(() => new Promise(() => {})); render(); click("恢复原批次"); await flush(); click("继续处理未完成（沿用原请求）"); await flush(65_000);
    expect(create).toHaveBeenCalledTimes(1); expect(cancel).toHaveBeenCalled(); expect(busy.mock.calls.at(-1)).toEqual([false]); expect(host.textContent).toContain("超时");
    expect(JSON.parse(sessionStorage.getItem(storageKey)!).entries[1].status).toBe("unknown"); await flush(120_000); expect(create).toHaveBeenCalledTimes(1);
  });
  it("reconciliation timeout after acknowledged success preserves receipts and offers verification-only continuation", async () => {
    render(); click("恢复原批次"); await flush(); reconcile.mockImplementationOnce(() => new Promise(() => {}));
    click("继续处理未完成（沿用原请求）"); await flush(); expect(create).toHaveBeenCalledTimes(2); expect(findButton("查看物料")).toBeUndefined();
    await flush(45_000); expect(busy.mock.calls.at(-1)).toEqual([false]); expect(host.textContent).toContain("核验原批次结果超时"); expect(findButton("继续核验原批次")).toBeDefined();
    expect(JSON.parse(sessionStorage.getItem(storageKey)!).entries.every((entry: ManagedBatchEntry) => entry.status === "success")).toBe(true);
    click("继续核验原批次"); await flush(); expect(create).toHaveBeenCalledTimes(2); expect(sessionStorage.getItem(storageKey)).toBeNull();
  });
  it.each(["uuid", "payload", "success-downgrade"])("blocks a %s reconciliation mismatch before any continuation", async kind => {
    const original = queue(); reconcile.mockImplementation(async (entries: ManagedBatchEntry[]) => entries.map((entry, index) => index ? entry : kind === "uuid" ? { ...entry, requestId: "91111111-1111-4111-8111-111111111111" } : kind === "payload" ? { ...entry, payload: { ...entry.payload, brand: "changed" } } : { ...entry, status: "unknown" }));
    render(original); click("恢复原批次"); await flush(); expect(host.textContent).toContain("已阻止重建和后续上传"); expect(create).not.toHaveBeenCalled(); expect(busy.mock.calls.at(-1)).toEqual([false]);
    click("继续处理未完成（沿用原请求）"); await flush(); expect(create).not.toHaveBeenCalled();
  });
});
