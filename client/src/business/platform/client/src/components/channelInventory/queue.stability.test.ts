import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runBatch, type BatchEntry, type BatchOptions } from "./queue";

const payload = { channelId: 11, partNumber: "ONE", brand: "TI", qty: null, dateCode: null, price: null, currency: "CNY" as const, taxIncluded: null, leadTime: null, note: null };
const entries = (): BatchEntry[] => [1, 2, 3].map((n) => ({ row: n + 1, requestId: `${n}1111111-1111-4111-8111-111111111111`, payload: { ...payload, partNumber: `PART-${n}` }, status: n === 1 ? "success" : "pending" }));
const options = (overrides: Partial<BatchOptions> = {}): BatchOptions => ({ submit: vi.fn().mockResolvedValue({}), isCurrent: () => true, shouldStop: () => false, onProgress: vi.fn(), requestTimeoutMs: 1000, ...overrides });
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("bounded sequential inventory queue", () => {
  it("aborts a request that never settles and does not submit later rows", async () => {
    const aborted = vi.fn(); let signal!: AbortSignal;
    const submit = vi.fn((_p, _id, s) => { signal = s; s.addEventListener("abort", aborted); return new Promise(() => {}); });
    const source = entries(); const resultPromise = runBatch(source, options({ submit }));
    await vi.advanceTimersByTimeAsync(1000);
    const result = await resultPromise;
    expect(signal.aborted).toBe(true); expect(aborted).toHaveBeenCalledTimes(1); expect(submit).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ complete: false, reason: "error" });
    expect(result.entries[0].status).toBe("success"); expect(result.entries[1]).toMatchObject({ status: "unknown", requestId: source[1].requestId, payload: source[1].payload });
    expect(result.entries[2].status).toBe("pending"); expect(source[1].status).toBe("pending"); expect(vi.getTimerCount()).toBe(0);
  });
  it("handles transport rejection on abort without leaving timers or unhandled promises", async () => {
    const submit = vi.fn((_p, _id, signal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("AbortError")))));
    const pending = runBatch(entries(), options({ submit })); await vi.advanceTimersByTimeAsync(1000);
    expect((await pending).entries[1].status).toBe("unknown"); expect(vi.getTimerCount()).toBe(0);
  });
  it("pause clears within the 100ms watch bound even if the transport ignores abort", async () => {
    let stop = false; let signal!: AbortSignal;
    const submit = vi.fn((_p, _id, s) => { signal = s; return new Promise(() => {}); });
    const pending = runBatch(entries(), options({ submit, shouldStop: () => stop })); stop = true;
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toMatchObject({ complete: false, reason: "stopped" }); expect(signal.aborted).toBe(true); expect(submit).toHaveBeenCalledTimes(1);
  });
  it("never applies a late success after timeout, and a later attempt uses the original UUID/payload", async () => {
    let finish!: (value: unknown) => void; const progress = vi.fn();
    const submit = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    const pending = runBatch(entries(), options({ submit, onProgress: progress })); await vi.advanceTimersByTimeAsync(1000);
    const uncertain = await pending; finish({ item: "late" }); await Promise.resolve();
    expect(progress).toHaveBeenCalledTimes(1); expect(uncertain.entries[1].status).toBe("unknown");
    const retry = vi.fn().mockResolvedValue({}); await runBatch(uncertain.entries, options({ submit: retry }));
    expect(retry.mock.calls.map(call => call[1])).toEqual(uncertain.entries.slice(1).map(entry => entry.requestId));
    expect(retry.mock.calls[0][0]).toEqual(uncertain.entries[1].payload); expect(retry).toHaveBeenCalledTimes(2);
  });
  it.each(["timeout", "late-success"])("does not publish an old actor's result after identity changes: %s", async kind => {
    let current = true; let finish!: (value: unknown) => void; let signal!: AbortSignal;
    const publish = vi.fn(); const receipt = vi.fn();
    const submit = vi.fn((_p, _id, s) => { signal = s; return new Promise(resolve => { finish = resolve; }); });
    const pending = runBatch(entries(), options({ submit, isCurrent: () => current, onProgress: publish, receiptFromResult: receipt })); current = false;
    if (kind === "late-success") finish({}); else await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toMatchObject({ complete: false, reason: "context-changed" }); expect(publish).not.toHaveBeenCalled(); expect(receipt).not.toHaveBeenCalled(); expect(submit).toHaveBeenCalledTimes(1);
    if (kind === "timeout") expect(signal.aborted).toBe(true);
  });
  it("reports the active original row and elapsed waiting seconds without marking a success", async () => {
    const activity = vi.fn(); const submit = vi.fn(() => new Promise(() => {}));
    const pending = runBatch(entries(), options({ submit, requestTimeoutMs: 2500, onActivity: activity }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(activity).toHaveBeenCalledWith({ row: 3, elapsedMs: 1000 });
    await vi.advanceTimersByTimeAsync(1400); await pending; expect(activity.mock.calls.at(-1)).toEqual([null]);
  });
  it("retains falsey rejection as uncertainty instead of claiming success", async () => {
    const result = await runBatch(entries(), options({ submit: vi.fn().mockRejectedValue(null) }));
    expect(result.entries[1].status).toBe("unknown"); expect(result.complete).toBe(false);
  });
});
