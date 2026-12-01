import type { Payload } from "./import";

export type BatchReceipt = { item: unknown; idempotent: boolean; channelId: number; customerId: number; uploadBatchId?: number };

export type BatchEntry = {
  row: number;
  requestId: string;
  payload: Payload;
  status: "pending" | "success" | "unknown";
  error?: string;
  receipt?: BatchReceipt;
};

export type BatchOptions = {
  submit: (payload: Payload, requestId: string, signal?: AbortSignal) => Promise<unknown>;
  isCurrent: () => boolean;
  shouldStop: () => boolean;
  onProgress: (entries: BatchEntry[]) => void;
  receiptFromResult?: (response: unknown) => BatchReceipt;
  requestTimeoutMs?: number;
  onActivity?: (activity: { row: number; elapsedMs: number } | null) => void;
};

function copyEntries(entries: readonly BatchEntry[]): BatchEntry[] {
  return entries.map((entry) => ({ ...entry, payload: { ...entry.payload } }));
}

function result(entries: readonly BatchEntry[], complete: boolean, reason?: string): {
  entries: BatchEntry[];
  complete: boolean;
  reason?: string;
} {
  return reason === undefined
    ? { entries: copyEntries(entries), complete }
    : { entries: copyEntries(entries), complete, reason };
}

function failureMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  const message = String(error);
  return message === "" ? "提交失败" : message;
}

/** Sequential, bounded attempts. Unknown retries always retain UUID and payload. */
export async function runBatch(
  entries: BatchEntry[],
  options: BatchOptions,
): Promise<{ entries: BatchEntry[]; complete: boolean; reason?: string }> {
  const current = copyEntries(entries);
  // Kept in this leaf for the live native Yv function replacement.
  const submitBounded = (entry: BatchEntry): Promise<unknown> => {
    const abort = new AbortController();
    const started = Date.now();
    const timeout = Math.max(1, Math.min(options.requestTimeoutMs ?? 65_000, 120_000));
    return new Promise((resolve, reject) => {
      let settled = false;
      let lastSecond = -1;
      const finish = (ok: boolean, value: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline); clearInterval(watch);
        options.onActivity?.(null);
        if (ok) resolve(value); else reject(value);
      };
      const cancel = (message: string) => {
        // Stop the transport as well as settling this wait. Server outcome is unknown.
        const error = new Error(message);
        finish(false, error); abort.abort();
      };
      const deadline = setTimeout(() => cancel("当前行请求超时，结果待确认；请先核验原批次，再沿用原UUID继续。"), timeout);
      const watch = setInterval(() => {
        if (!options.isCurrent()) { cancel("当前企业或账号已变化，结果待原身份核实。"); return; }
        if (options.shouldStop()) { cancel("上传已暂停，当前行结果待确认；继续前将核验原批次。"); return; }
        const elapsedMs = Date.now() - started;
        const second = Math.floor(elapsedMs / 1000);
        if (second !== lastSecond) { lastSecond = second; options.onActivity?.({ row: entry.row, elapsedMs }); }
      }, 100);
      options.onActivity?.({ row: entry.row, elapsedMs: 0 });
      try {
        if (!options.isCurrent() || options.shouldStop()) throw new Error("上传会话已停止。");
        Promise.resolve(options.submit({ ...entry.payload }, entry.requestId, abort.signal))
          .then(response => finish(true, response), error => finish(false, error));
      } catch (error) { finish(false, error); }
    });
  };

  for (let index = 0; index < current.length; index += 1) {
    const entry = current[index];
    if (entry.status === "success") continue;
    if (!options.isCurrent()) return result(current, false, "context-changed");
    if (options.shouldStop()) return result(current, false, "stopped");

    let receipt: BatchReceipt | undefined;
    try {
      const response = await submitBounded(entry);
      if (options.isCurrent()) receipt = options.receiptFromResult?.(response);
    } catch (error) {
      if (!options.isCurrent()) return result(current, false, "context-changed");
      const withoutError = { ...entry };
      delete withoutError.error;
      current[index] = { ...withoutError, status: "unknown", error: failureMessage(error) };
      options.onProgress(copyEntries(current));
      return result(current, false, options.shouldStop() ? "stopped" : "error");
    }

    // A late response must not update a new actor or trigger another write.
    if (!options.isCurrent()) return result(current, false, "context-changed");
    const withoutError = { ...entry };
    delete withoutError.error;
    current[index] = { ...withoutError, status: "success", ...(receipt ? { receipt } : {}) };
    options.onProgress(copyEntries(current));
  }
  return result(current, true);
}
