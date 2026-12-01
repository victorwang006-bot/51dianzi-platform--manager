// @vitest-environment jsdom
import React, { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { webcrypto, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BatchUpload } from "../channelInventory/BatchUpload";
import type { CustomerParseUpload } from "./CustomerParseUpload";
import { CustomerParseUpload as ParseUpload } from "./CustomerParseUpload";
import type { History } from "./customerUploadHistory";

const rt = vi.hoisted(() => ({ current: true, context: vi.fn(), original: vi.fn(), detail: vi.fn(), upload: vi.fn(), close: vi.fn(), auth: vi.fn() }));
vi.mock("wouter", () => ({ useLocation: () => ["/customers", vi.fn()] }));
vi.mock("../../../../../BusinessScope", () => ({ useBusinessScope: () => ({ storageScope: "retry-safety", officialInventoryPermissions: { read: true, write: true, note: true } }) }));
vi.mock("../../../../../api/business-trpc", () => ({ trpc: { useUtils: () => ({ client: { channelInventory: {
  customerSupplyContext: { query: rt.context }, customerUploadOriginal: { mutate: rt.original },
  customerUploadHistoryGet: { query: rt.detail },
} } }) } }));
vi.mock("../channelInventory/BatchUpload", () => ({ batchUploadDialogStyle: {}, BatchUpload: (props: ComponentProps<typeof BatchUpload>) => { rt.upload(props); return React.createElement("div"); } }));
import { CustomerSupplyUploadDialog } from "./CustomerSupplyUploadDialog";
import { customerSupplySessionSuffix } from "./customerSupply";
import { __customerUploadRetry20261119_isReleasedOriginalRejection, originalFileRetryState } from "./customerUploadOriginalRetry";
import { originalRecoveryKey, type OriginalLock } from "./customerUploadOriginalRecovery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const identity = { enterpriseId: 31, actorUserId: 7, key: "retry-safety-auth" };
const key = `customer-upload-original:${customerSupplySessionSuffix(identity, 801)}`;
const context = () => ({ customer: { id: 801, name: "绑定客户", version: 4, industryCode: "electronic_components", archivedAt: null }, channel: null, canUpload: true, disabledReason: null });
const history = (mode: "standard" | "parse" = "parse") => ({ historyId: randomUUID(), customerId: 801, mode, revision: 1, originalFile: { fileName: "source.csv" }, latestVersionId: null }) as History;
function file(name = "source.csv", text = "型号,品牌\nONE,TI") {
  const bytes = new TextEncoder().encode(text);
  const value = new File([bytes], name);
  Object.defineProperty(value, "arrayBuffer", { value: vi.fn(async () => bytes.buffer) });
  return value;
}
async function lockFor(value = file(), mode: "parse" | "standard" = "parse"): Promise<OriginalLock> {
  const bytes = new Uint8Array(await value.arrayBuffer());
  const base64 = btoa(String.fromCharCode(...bytes));
  const hash = Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(base64))).toString("hex");
  return { requestId: randomUUID(), hash, mode, fileName: value.name, customerVersion: 4 };
}
let root: Root | undefined;
let parseRoot: Root | undefined;
let send: ComponentProps<typeof CustomerParseUpload>["persistOriginal"];
async function setup() {
  const host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => { root!.render(React.createElement(CustomerSupplyUploadDialog, { customerId: 801, identity, isCurrent: () => rt.current, onClose: rt.close, onComplete: vi.fn(), onAuthorizationError: rt.auth })); });
  const props = rt.upload.mock.calls.at(-1)![0] as ComponentProps<typeof BatchUpload>;
  const parse = props.renderParseEntry!({} as Parameters<NonNullable<typeof props.renderParseEntry>>[0]) as React.ReactElement<ComponentProps<typeof CustomerParseUpload>>;
  send = parse.props.persistOriginal;
}
async function tick() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); }
async function started(value = file(), mode: "parse" | "standard" = "parse") {
  let finish!: (result: { history: History }) => void;
  let fail!: (error: unknown) => void;
  const count = rt.original.mock.calls.length;
  rt.original.mockImplementationOnce(() => new Promise((resolve, reject) => { finish = resolve; fail = reject; }));
  const promise = send(value, mode); const outcome = promise.then(result => ({ result }), error => ({ error }));
  await vi.waitFor(() => expect(rt.original).toHaveBeenCalledTimes(count + 1));
  const requestId = rt.original.mock.calls.at(-1)![0].requestId;
  const localKey = Object.keys(sessionStorage).find(k => k.startsWith(`${key}:file:`) && JSON.parse(sessionStorage.getItem(k)!).requestId === requestId)!;
  const raw = sessionStorage.getItem(localKey)!;
  return { promise, outcome, finish, fail, raw, value, localKey };
}
beforeEach(() => {
  Object.values(rt).forEach(value => { if (typeof value !== "boolean") value.mockReset(); });
  rt.current = true; rt.context.mockResolvedValue(context()); sessionStorage.clear();
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Real network forbidden in retry-safety tests"); }));
});
afterEach(async () => { await act(async () => { parseRoot?.unmount(); root?.unmount(); }); parseRoot = undefined; root = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("native original upload retry safety", () => {
  it("shares the exact Promise for same file object/mode and sends one API UUID", async () => {
    await setup(); const f = file();
    const first = send(f, "parse"); const second = send(f, "parse"); expect(second).toBe(first);
    rt.original.mockResolvedValue({ history: history() });
    await expect(first).resolves.toMatchObject({ customerId: 801 });
    expect(rt.original).toHaveBeenCalledTimes(1); expect(rt.original.mock.calls[0][0].requestId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(f.arrayBuffer).toHaveBeenCalledTimes(1); expect(sessionStorage.length).toBe(0);
  });
  it("rejects a different object or mode only while the original is in flight", async () => {
    await setup(); const run = await started();
    await expect(send(file(), "parse")).rejects.toThrow("不能并发");
    await expect(send(run.value, "standard")).rejects.toThrow("不能并发");
    run.finish({ history: history() }); await run.outcome; expect(rt.original).toHaveBeenCalledTimes(1);
    rt.original.mockResolvedValue({ history: history() }); await send(file("new.csv", "cleaned"), "parse");
    expect(rt.original).toHaveBeenCalledTimes(2);
  });
  it.each(["silent", "mismatch", "throws"])("blocks API after %s storage write and retains that file's unknown UUID", async kind => {
    await setup(); const nativeSet = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function(this: Storage, k, raw) {
      if (kind === "throws") throw new Error("storage denied");
      if (kind === "mismatch") nativeSet.call(this, k, JSON.stringify({ ...JSON.parse(raw), requestId: randomUUID() }));
    });
    const f = file(); await expect(send(f, "parse")).rejects.toThrow(); expect(rt.original).not.toHaveBeenCalled();
    vi.restoreAllMocks(); sessionStorage.clear();
    rt.context.mockResolvedValue(context());
    await expect(send(f, "parse")).rejects.toThrow("恢复锁无法确认"); expect(rt.original).not.toHaveBeenCalled();
    rt.original.mockResolvedValue({ history: history() }); await send(file("new.csv"), "parse");
    expect(rt.original).toHaveBeenCalledTimes(1);
  });
  it.each(["foreign", "raw-change"])("never removes a %s local lock swapped during response, without locking other files", async kind => {
    await setup(); const run = await started(); const remove = vi.spyOn(Storage.prototype, "removeItem");
    const foreign = kind === "foreign" ? JSON.stringify({ ...JSON.parse(run.raw), requestId: randomUUID() }) : ` ${run.raw}`;
    sessionStorage.setItem(run.localKey, foreign); run.finish({ history: history() });
    expect(await run.outcome).toMatchObject({ error: expect.any(Error) }); expect(remove).not.toHaveBeenCalled(); expect(sessionStorage.getItem(run.localKey)).toBe(foreign);
    rt.original.mockResolvedValue({ history: history() }); await send(file("other.csv"), "parse");
    expect(sessionStorage.getItem(run.localKey)).toBe(foreign);
    await expect(send(run.value, "parse")).rejects.toThrow("恢复锁已变化"); expect(rt.original).toHaveBeenCalledTimes(2);
  });
  it.each(["throws", "silent", "reinsert"])("does not report success after cleanup %s", async kind => {
    await setup(); const run = await started(); const nativeRemove = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function(this: Storage, k) {
      if (kind === "throws") throw new Error("remove denied");
      if (kind === "reinsert") { nativeRemove.call(this, k); this.setItem(k, run.raw); }
    });
    run.finish({ history: history() }); expect(await run.outcome).toMatchObject({ error: expect.any(Error) }); expect(sessionStorage.getItem(run.localKey)).toBe(run.raw);
  });
  it.each([
    "原文件未保存：文件格式不支持",
    "拒绝宏、外链、加密或嵌入可执行内容",
    "该文件包含外部链接，当前不支持外链公式。请先在 Excel 中断开链接，将公式粘贴为值后重新上传；完整原文件未能保存。",
    "原文件未保存：   ", "原文件未保存:失败", "未知错误",
  ])("releases owned BAD_REQUEST by structured code, not wording: %s", async message => {
    await setup(); const run = await started(); const error = Object.assign(new Error(message), { data: { code: "BAD_REQUEST" } });
    run.fail(error); const outcome = await run.outcome;
    expect(outcome).toMatchObject({ error: expect.objectContaining({ message }) });
    expect(originalFileRetryState("error" in outcome ? outcome.error : null)).toBe("not-saved");
    expect(__customerUploadRetry20261119_isReleasedOriginalRejection(error)).toBe(false);
    expect(sessionStorage.getItem(run.localKey)).toBeNull();
    rt.original.mockResolvedValue({ history: history() }); await send(file("cleaned.csv", "型号,品牌\nCLEAN,TI"), "parse");
    expect(rt.original.mock.calls[1][0].requestId).not.toBe(JSON.parse(run.raw).requestId);
  });
  it.each([
    { data: { code: "CONFLICT" }, message: "原文件未保存：冲突" },
    { code: "BAD_REQUEST", message: "原文件未保存：没有后端data" },
    new Error("network lost"), null,
  ])("retains UUID for unknown rejection %# but permits another original and return to the first", async error => {
    await setup(); const run = await started(); run.fail(error); const outcome = await run.outcome;
    expect(sessionStorage.getItem(run.localKey)).toBe(run.raw);
    expect(originalFileRetryState("error" in outcome ? outcome.error : null)).toBe("isolated");
    rt.original.mockResolvedValue({ history: history() }); await send(file("clean.csv", "clean"), "parse");
    expect(sessionStorage.getItem(run.localKey)).toBe(run.raw);
    expect(rt.original.mock.calls[1][0].requestId).not.toBe(JSON.parse(run.raw).requestId);
    await send(file(), "parse");
    expect(rt.original.mock.calls[2][0].requestId).toBe(JSON.parse(run.raw).requestId);
  });
  it.each(["success", "notSaved"])("does not clean a late %s after identity closes", async kind => {
    await setup(); const run = await started(); const remove = vi.spyOn(Storage.prototype, "removeItem"); rt.current = false;
    await act(async () => root?.unmount()); root = undefined;
    if (kind === "success") run.finish({ history: history() });
    else run.fail(Object.assign(new Error("原文件未保存：拒绝"), { data: { code: "BAD_REQUEST" } }));
    expect(await run.outcome).toMatchObject({ error: expect.any(Error) }); expect(remove).not.toHaveBeenCalled(); expect(sessionStorage.getItem(run.localKey)).toBe(run.raw);
  });
  it("a late old-session standard response cannot replace the new operation/history or its lock", async () => {
    await setup(); const old = await started(file(), "standard");
    await act(async () => root?.unmount()); root = undefined;
    await setup(); const next = await started(file("clean.csv", "clean"), "standard");
    const oldHistory = history("standard"); old.finish({ history: oldHistory }); await old.outcome;
    expect(sessionStorage.getItem(old.localKey)).toBe(old.raw); expect(sessionStorage.getItem(next.localKey)).toBe(next.raw);
    expect(rt.upload.mock.calls.at(-1)![0].sessionData.history).toBeUndefined();
    const nextHistory = history("standard");
    await act(async () => { next.finish({ history: nextHistory }); await next.outcome; });
    expect(rt.upload.mock.calls.at(-1)![0].sessionData.history.historyId).toBe(nextHistory.historyId);
  });
  it("rejects fresh UUID for the same file when a known operation loses its stored lock", async () => {
    await setup(); const run = await started(); run.fail(new Error("lost response")); await run.outcome; sessionStorage.removeItem(run.localKey);
    await expect(send(file(), "parse")).rejects.toThrow("恢复锁无法确认"); expect(rt.original).toHaveBeenCalledTimes(1);
  });
  it.each(["bytes", "filename", "mode"])("isolates a different %s after an unknown original, and preserves first UUID", async kind => {
    await setup(); const run = await started(); run.fail(new Error("unknown")); await run.outcome;
    const f = kind === "bytes" ? file("source.csv", "different") : kind === "filename" ? file("other.csv") : run.value;
    const mode = kind === "mode" ? "standard" : "parse";
    rt.original.mockResolvedValue({ history: history(mode) });
    await act(async () => { await send(f, mode); });
    expect(sessionStorage.getItem(run.localKey)).toBe(run.raw);
    rt.original.mockResolvedValue({ history: history() }); await send(file(), "parse");
    expect(rt.original.mock.calls[2][0].requestId).toBe(JSON.parse(run.raw).requestId);
  });
  it("does not bypass a changed customer version", async () => {
    await setup(); const run = await started(); run.fail(new Error("unknown")); await run.outcome;
    const props = rt.upload.mock.calls.at(-1)![0] as ComponentProps<typeof BatchUpload>;
    (props.sessionData as { customerVersion: number }).customerVersion = 5;
    await expect(send(file("new.csv"), "parse")).rejects.toThrow("客户版本已变化");
    expect(sessionStorage.getItem(run.localKey)).toBe(run.raw); expect(rt.original).toHaveBeenCalledTimes(1);
  });
  it.each(["UNAUTHORIZED", "FORBIDDEN", "PRECONDITION_FAILED"])("preserves authorization handling for %s", async code => {
    await setup(); const run = await started(); const error = Object.assign(new Error("authorization rejected"), { data: { code } });
    run.fail(error); expect(await run.outcome).toEqual({ error }); expect(rt.auth).toHaveBeenCalledWith(error);
    expect(sessionStorage.getItem(run.localKey)).toBe(run.raw); expect(originalFileRetryState(error)).toBeNull();
  });
  it("rechecks fresh customer/channel/upload permission before original API", async () => {
    await setup(); rt.context.mockResolvedValue({ ...context(), canUpload: false });
    await expect(send(file(), "parse")).rejects.toThrow("上传权限已变化"); expect(rt.original).not.toHaveBeenCalled();
  });
  it.each(["customer", "mode", "uuid", "absent"])("holds local lock for malformed success %s", async kind => {
    await setup(); const run = await started(); const h = history();
    if (kind === "customer") h.customerId = 802;
    if (kind === "mode") h.mode = "standard";
    if (kind === "uuid") h.historyId = "invalid";
    run.finish({ history: kind === "absent" ? undefined as unknown as History : h });
    expect(await run.outcome).toMatchObject({ error: expect.any(Error) }); expect(sessionStorage.getItem(run.localKey)).toBe(run.raw);
  });
  it.each(["uuid", "hash", "mode", "filename", "version", "json"])("blocks malformed LOCAL lock %s without deleting it or blocking another file", async kind => {
    await setup(); const valid = await lockFor(); const localKey = originalRecoveryKey(key, valid); const lock = { ...valid };
    if (kind === "uuid") lock.requestId = "00000000-0000-0000-0000-000000000000";
    if (kind === "hash") lock.hash = "A".repeat(64);
    if (kind === "mode") (lock as { mode: string }).mode = "unknown";
    if (kind === "filename") lock.fileName = " ";
    if (kind === "version") lock.customerVersion = -1;
    const raw = kind === "json" ? "{" : JSON.stringify(lock); sessionStorage.setItem(localKey, raw);
    const set = vi.spyOn(Storage.prototype, "setItem");
    await expect(send(file(), "parse")).rejects.toThrow(); expect(rt.original).not.toHaveBeenCalled(); expect(set).not.toHaveBeenCalled(); expect(sessionStorage.getItem(localKey)).toBe(raw);
    rt.original.mockResolvedValue({ history: history() }); await send(file("clean.csv"), "parse");
    expect(sessionStorage.getItem(localKey)).toBe(raw);
  });
  it.each(["before-remove", "after-remove"])("does not release ownership lost %s", async kind => {
    await setup(); const run = await started();
    const nativeGet = Storage.prototype.getItem; const nativeRemove = Storage.prototype.removeItem;
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function(this: Storage, k) {
      nativeRemove.call(this, k); if (kind === "after-remove") rt.current = false;
    });
    const get = kind === "before-remove" ? vi.spyOn(Storage.prototype, "getItem").mockImplementation(function(this: Storage, k) {
      const raw = nativeGet.call(this, k); rt.current = false; return raw;
    }) : undefined;
    run.finish({ history: history() }); expect(await run.outcome).toMatchObject({ error: expect.any(Error) });
    expect(remove).toHaveBeenCalledTimes(kind === "before-remove" ? 0 : 1);
    remove.mockRestore(); get?.mockRestore(); rt.current = true;
    if (kind === "after-remove") await expect(send(run.value, "parse")).rejects.toThrow("恢复锁无法确认");
    else expect(sessionStorage.getItem(run.localKey)).toBe(run.raw);
    expect(rt.original).toHaveBeenCalledTimes(1);
  });
  it("success clears owned standard lock and updates real history session", async () => {
    await setup(); const run = await started(file(), "standard"); const h = history("standard");
    await act(async () => { run.finish({ history: h }); await run.outcome; }); await tick();
    expect(await run.outcome).toEqual({ result: h }); expect(sessionStorage.getItem(run.localKey)).toBeNull();
    expect(rt.upload.mock.calls.at(-1)![0].sessionData.history.historyId).toBe(h.historyId);
  });
  it.each(["same", "different"])("migrates a valid legacy global lock before %s file upload, preserving the original UUID", async kind => {
    const original = file(); const lock = await lockFor(original); const raw = JSON.stringify(lock); sessionStorage.setItem(key, raw);
    await setup(); const selected = kind === "same" ? original : file("clean.csv", "clean");
    const run = await started(selected);
    expect(sessionStorage.getItem(key)).toBeNull();
    if (kind === "same") expect(rt.original.mock.calls[0][0].requestId).toBe(lock.requestId);
    else {
      expect(sessionStorage.getItem(originalRecoveryKey(key, lock))).toBe(raw);
      expect(rt.original.mock.calls[0][0].requestId).not.toBe(lock.requestId);
    }
    run.fail(new Error("network unknown")); await run.outcome;
    rt.original.mockResolvedValue({ history: history() }); await send(file(), "parse");
    expect(rt.original.mock.calls[1][0].requestId).toBe(lock.requestId);
  });
  it.each(["{", JSON.stringify({ requestId: "invalid", hash: "a".repeat(64), mode: "parse", fileName: "old.xlsx", customerVersion: 4 })])("keeps malformed legacy global raw %s while allowing new originals", async raw => {
    sessionStorage.setItem(key, raw); await setup(); rt.original.mockResolvedValue({ history: history() }); await send(file("clean.csv"), "parse");
    expect(sessionStorage.getItem(key)).toBe(raw); expect(rt.original).toHaveBeenCalledTimes(1);
  });
  it("recovers the old unknown file with the same UUID after remount and another upload", async () => {
    await setup(); const run = await started(); run.fail(new Error("network lost")); await run.outcome;
    await act(async () => root?.unmount()); root = undefined; await setup();
    rt.original.mockResolvedValue({ history: history() }); await send(file("clean.csv", "clean"), "parse"); await send(file(), "parse");
    expect(rt.original.mock.calls[2][0].requestId).toBe(JSON.parse(run.raw).requestId);
  });
  it.each(["BAD_REQUEST", "network"])("real parse file chooser permits replacement after %s without dropping old recovery", async kind => {
    await setup(); const host = document.createElement("div"); document.body.append(host); parseRoot = createRoot(host);
    await act(async () => { parseRoot!.render(React.createElement(ParseUpload, { persistOriginal: send, isCurrent: () => rt.current, onDirtyChange: vi.fn(), onBusyChange: vi.fn() })); });
    const input = host.querySelector<HTMLInputElement>("input[type=file]")!;
    const select = async (value: File) => {
      Object.defineProperty(input, "files", { configurable: true, value: [value] });
      await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    };
    await select(file());
    rt.original.mockRejectedValueOnce(kind === "BAD_REQUEST" ? Object.assign(new Error("拒绝宏、外链、加密或嵌入可执行内容"), { data: { code: "BAD_REQUEST" } }) : new Error("network lost"));
    const submit = () => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent?.includes("提交，等待解析"))!;
    await act(async () => { submit().click(); await vi.waitFor(() => expect(rt.original).toHaveBeenCalledTimes(1)); });
    await vi.waitFor(() => expect(host.querySelector("[role=alert]")).not.toBeNull());
    expect(input.disabled).toBe(false);
    const replace = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent === "替换文件")!;
    expect(replace.disabled).toBe(false);
    const oldRaw = Object.keys(sessionStorage).map(k => sessionStorage.getItem(k)).filter(Boolean);
    expect(oldRaw).toHaveLength(kind === "network" ? 1 : 0);
    rt.original.mockResolvedValue({ history: history() }); await select(file("clean.csv", "clean"));
    await act(async () => { submit().click(); await vi.waitFor(() => expect(rt.original).toHaveBeenCalledTimes(2)); });
    await vi.waitFor(() => expect(host.textContent).toContain("已提交，等待解析"));
    expect(rt.original.mock.calls[1][0].requestId).not.toBe(rt.original.mock.calls[0][0].requestId);
    if (kind === "network") expect(Object.keys(sessionStorage).map(k => sessionStorage.getItem(k))).toEqual(oldRaw);
  });
});

describe("standard original explicit sheet scope wiring", () => {
  function originalSheets() {
    return ["芯片", "阻容感", "管子", "连接器"].map((sheetName, sheetIndex) => ({ sheetIndex, sheetName, rows: [1, 2, 3].map(rowNumber => ({ rowNumber, cells: rowNumber === 1 ? ["型号", "品牌", "数量"] : [`PART-${sheetIndex}-${rowNumber}`, "TI", 10], originalContent: JSON.stringify({ sheetIndex, sheetName, rowNumber, evidence: [] }), originalRowHash: `${sheetIndex}${rowNumber}`.padEnd(64, "0") })) }));
  }
  async function standard() {
    await setup();
    const h = history("standard"), sheets = originalSheets();
    rt.original.mockResolvedValue({ history: h }); rt.detail.mockResolvedValue({ history: h, originalSheets: sheets });
    const props = rt.upload.mock.calls.at(-1)![0] as ComponentProps<typeof BatchUpload>;
    let archival!: Awaited<ReturnType<NonNullable<typeof props.onOriginalFilePersist>>>;
    await act(async () => { archival = await props.onOriginalFilePersist!(file()); });
    expect(props.multiSheet).toBe(true);
    expect(archival.rows).toEqual([]);
    expect((archival.sessionData as { history: { sourceExclusions: unknown[]; sourceScopeConfirmed: boolean } }).history).toMatchObject({ sourceExclusions: [], sourceScopeConfirmed: false });
    return { props: rt.upload.mock.calls.at(-1)![0] as ComponentProps<typeof BatchUpload>, sheets };
  }
  it("selects all four sheets with only their headers excluded and true flat/source row identities", async () => {
    const { props, sheets } = await standard();
    let result!: Awaited<ReturnType<NonNullable<typeof props.onSheetScopeSelected>>>;
    await act(async () => { result = await props.onSheetScopeSelected!({ sheets: sheets.map(({ sheetIndex, sheetName }) => ({ sheetIndex, sheetName })) }); });
    expect(result.rows.map(row => row.row)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect(result.rows.map(row => (row.metadata as { sourceRefs: { sheetIndex: number; rowNumber: number }[] }).sourceRefs[0])).toEqual(sheets.flatMap(sheet => sheet.rows.slice(1).map(row => expect.objectContaining({ sheetIndex: sheet.sheetIndex, rowNumber: row.rowNumber, originalRowHash: row.originalRowHash }))));
    const data = result.sessionData as { history: { sourceScopeConfirmed: boolean; sourceExclusions: { sourceRefs: { rowNumber: number }[] }[] } };
    expect(data.history.sourceScopeConfirmed).toBe(true); expect(data.history.sourceExclusions).toHaveLength(4);
    expect(data.history.sourceExclusions.every(row => row.sourceRefs[0].rowNumber === 1)).toBe(true);
  });
  it("selected later sheets retain actual indexes, while every unselected original row is explicitly excluded", async () => {
    const { props, sheets } = await standard();
    const selected = sheets.slice(2).map(({ sheetIndex, sheetName }) => ({ sheetIndex, sheetName }));
    let result!: Awaited<ReturnType<NonNullable<typeof props.onSheetScopeSelected>>>;
    await act(async () => { result = await props.onSheetScopeSelected!({ sheets: selected }); });
    expect(result.rows).toHaveLength(4);
    expect(result.rows.map(row => (row.metadata as { sourceRefs: { sheetIndex: number }[] }).sourceRefs[0].sheetIndex)).toEqual([2, 2, 3, 3]);
    const excluded = (result.sessionData as { history: { sourceExclusions: { sourceRefs: { sheetIndex: number; rowNumber: number }[] }[] } }).history.sourceExclusions;
    expect(excluded).toHaveLength(8); expect(excluded.filter(row => row.sourceRefs[0].sheetIndex < 2)).toHaveLength(6);
    await expect(props.onSheetScopeSelected!({ sheets: [{ sheetIndex: 2, sheetName: "其他文件同名行" }] })).rejects.toThrow("不一致");
    await expect(props.onSheetScopeSelected!({ sheets: [selected[0], selected[0]] })).rejects.toThrow("不一致");
  });
});
