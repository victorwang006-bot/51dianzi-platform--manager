// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createHash, webcrypto } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { unzipSync, strFromU8 } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BatchUpload, type CustomerConfirmRows, type UploadSheetScope } from "./BatchUpload";
import { originalReview, type OriginalSheets } from "../customers/customerUploadHistory";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement;
const create = vi.fn(), prepare = vi.fn(), persistOriginal = vi.fn(), scopeSelected = vi.fn();
function required<T>(value: T | undefined | null): T { if (value == null) throw new Error("missing control"); return value; }
function button(text: string) { return required([...document.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent?.trim() === text)); }
function click(element: Element) { act(() => element.dispatchEvent(new MouseEvent("click", { bubbles: true }))); }
function select(label: string, value: string) {
  const element = required(document.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`));
  act(() => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(element, value); element.dispatchEvent(new Event("change", { bubbles: true })); });
}
function input(label: string, value: string) {
  const element = required(document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`));
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value); element.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); }); }
async function upload(file: File) {
  const element = required(document.querySelector<HTMLInputElement>('[aria-label="上传库存表格"]'));
  Object.defineProperty(element, "files", { configurable: true, value: [file] });
  await act(async () => { element.dispatchEvent(new Event("change", { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 60)); });
}
function fileFor(book: XLSX.WorkBook) {
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" });
  const file = new File([bytes], "公式缓存.xlsx"); Object.defineProperty(file, "arrayBuffer", { value: async () => bytes }); return file;
}
// Emulate the original-file service's null formula cells and immutable JSON evidence.
// Hashes are fixture identities, not a replacement implementation of the backend hash.
function manifestFor(book: XLSX.WorkBook, rawSheets: string[] = []): OriginalSheets {
  return book.SheetNames.map((sheetName, sheetIndex) => {
    const sheet = book.Sheets[sheetName];
    const range = XLSX.utils.decode_range(sheet["!ref"] ?? "A1");
    return { sheetIndex, sheetName, rows: Array.from({ length: range.e.r + 1 }, (_, index) => {
      const cells: (string | number | null)[] = [], evidence: unknown[] = [];
      for (let column = 0; column <= range.e.c; column++) {
        const cellName = XLSX.utils.encode_cell({ r: index, c: column }), cell = sheet[cellName];
        cells[column] = cell?.f || cell?.F ? null : typeof cell?.v === "number" || typeof cell?.v === "string" ? cell.v : null;
        if (!cell) continue;
        const rawXml = rawSheets[sheetIndex]?.match(new RegExp(`<c\\b[^>]*\\br="${cellName}"[^>]*>([\\s\\S]*?)<\\/c>`))?.[0];
        evidence.push({ cell: cellName, type: cell.t, value: cell.v ?? null, formulaPresent: Boolean(cell.f || cell.F || rawXml?.includes("<f")), formula: cell.f ?? null, rawXml: rawXml ?? null });
      }
      const originalContent = JSON.stringify({ sheetIndex, sheetName, rowNumber: index + 1, cells, evidence });
      return { rowNumber: index + 1, cells, originalContent, originalRowHash: createHash("sha256").update(originalContent).digest("hex") };
    }) };
  });
}
function configure(book: XLSX.WorkBook, original = manifestFor(book)) {
  persistOriginal.mockResolvedValue({ sessionData: { source: "persisted" }, rows: originalReview(original).map(row => ({ row: row.row, metadata: row })) });
  scopeSelected.mockImplementation(async (scope: UploadSheetScope) => ({ sessionData: { scope }, rows: originalReview(original, scope.sheets.map(sheet => sheet.sheetIndex)).map(row => ({ row: row.row, metadata: row })) }));
  return original;
}
function render(overrides: Partial<React.ComponentProps<typeof BatchUpload>> = {}) {
  act(() => root.render(React.createElement(BatchUpload, {
    channels: [{ id: 11, name: "授权客户", active: true }], channelTotal: 1, initialChannelId: 11, enterpriseId: 31, actorUserId: 7,
    customerSourceReady: true, fixedSource: true, storageKeySuffix: "formulas", dialogMode: "content", skipIssueRows: true,
    onCreate: create, onCreateCustomerBatch: prepare, onOriginalFilePersist: persistOriginal,
    onClose: vi.fn(), onComplete: vi.fn(), isCurrent: () => true, onDirtyChange: vi.fn(), onBusyChange: vi.fn(), onLoadMoreChannels: vi.fn(), loadingMoreChannels: false, ...overrides,
  })));
}
function synthetic(names = ["芯片"], sparse = false) {
  const book = XLSX.utils.book_new();
  for (const [index, name] of names.entries()) {
    const rows: (string | number | null)[][] = [["型号", "品牌", "品牌", "数量", "币种", "备注"]];
    if (sparse) for (let i = 0; i < 6; i++) rows.push([]);
    rows.push([`PART-${index}`, null, null, 258, "CNY", "保留附注"]);
    const sheet = XLSX.utils.aoa_to_sheet(rows), row = rows.length;
    sheet[`B${row}`] = { t: "str", f: 'VLOOKUP(A2,[1]Sheet1!A:F,6,0)', v: "国巨" };
    sheet[`C${row}`] = { t: "str", f: 'VLOOKUP(A2,[1]Sheet1!A:G,7,0)', v: ["YAGEO", "Nexperia", "SOLEPIN", "LEN"][index] };
    XLSX.utils.book_append_sheet(book, sheet, name);
  }
  return book;
}
beforeEach(() => {
  sessionStorage.clear(); vi.stubGlobal("crypto", webcrypto); vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("REAL_NETWORK_FORBIDDEN"); }));
  create.mockReset().mockResolvedValue({ idempotent: false }); prepare.mockReset().mockResolvedValue({ id: 81, channelId: 11, batchCode: "BATCH-81", revision: 1 });
  persistOriginal.mockReset(); scopeSelected.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.replaceChildren(); expect(fetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("formula cache candidates require human confirmation", () => {
  it("actually loads the selected duplicate-brand cache, confirms it and retains sparse original row 8/hash", async () => {
    const book = synthetic(["芯片"], true), original = configure(book), before = structuredClone(original);
    render(); await upload(fileFor(book));
    expect(document.body.textContent).toContain("缓存可能过期"); expect(document.body.textContent).toContain("不计算公式");
    expect(document.querySelector<HTMLSelectElement>('[aria-label="表头匹配品牌"]')?.value).toBe("-1");
    expect(document.querySelector<HTMLInputElement>('[aria-label="核对第8行品牌"]')?.value).toBe("");
    select("表头匹配品牌", "2");
    expect(document.querySelector<HTMLInputElement>('[aria-label="核对第8行品牌"]')?.value).toBe("YAGEO");
    expect(button("导入0条").disabled).toBe(true);
    click(required(document.querySelector('[aria-label="确认第8行品牌公式候选"]')));
    expect(button("导入1条").disabled).toBe(false); click(button("导入1条")); await settle();
    const confirmation: CustomerConfirmRows = prepare.mock.calls[0][1];
    expect(confirmation.confirmedDrafts[0].draft.brand).toBe("YAGEO");
    expect(confirmation.confirmedDrafts[0].metadata).toMatchObject({ sourceRefs: [{ sheetIndex: 0, sheetName: "芯片", rowNumber: 8, originalRowHash: original[0].rows[7].originalRowHash }] });
    expect(create.mock.calls[0][0].brand).toBe("YAGEO"); expect(original).toEqual(before);
  });
  it.each(["missing", "error"])("does not import a %s cache as blank or error text, and requires an explicit manual value", async status => {
    const book = synthetic(); book.Sheets["芯片"].C2 = status === "error" ? { t: "e", f: "VLOOKUP(A2,[1]Sheet1!A:F,6,0)", v: 42 } : { t: "str", f: "VLOOKUP(A2,[1]Sheet1!A:F,6,0)" };
    configure(book); render(); await upload(fileFor(book)); select("表头匹配品牌", "2");
    expect(document.querySelector<HTMLInputElement>('[aria-label="核对第2行品牌"]')?.value).toBe("");
    const confirm = required(document.querySelector<HTMLInputElement>('[aria-label="确认第2行品牌公式候选"]'));
    expect(confirm.disabled).toBe(true); expect(button("导入0条").disabled).toBe(true);
    input("核对第2行品牌", "人工核实品牌"); click(confirm); expect(button("导入1条").disabled).toBe(false);
    click(button("导入1条")); await settle(); expect(create.mock.calls[0][0].brand).toBe("人工核实品牌");
  });
  it("requires manual replacement even for optional formula fields with no cache, and reconfirms after edits/remapping", async () => {
    const book = synthetic(); book.Sheets["芯片"].D2 = { t: "n", f: "SUM([1]Sheet1!D:D)" };
    configure(book); render(); await upload(fileFor(book)); select("表头匹配品牌", "2"); click(required(document.querySelector('[aria-label="确认第2行品牌公式候选"]')));
    expect(document.querySelector<HTMLInputElement>('[aria-label="核对第2行可供数量"]')?.value).toBe("");
    expect(button("导入0条").disabled).toBe(true);
    input("核对第2行可供数量", "0"); click(required(document.querySelector('[aria-label="确认第2行可供数量公式候选"]')));
    expect(button("导入1条").disabled).toBe(false);
    input("核对第2行品牌", "人工更新品牌"); expect(button("导入0条").disabled).toBe(true);
    click(required(document.querySelector('[aria-label="确认第2行品牌公式候选"]'))); select("表头匹配品牌", "1");
    expect(document.querySelector<HTMLInputElement>('[aria-label="核对第2行品牌"]')?.value).toBe("国巨"); expect(button("导入0条").disabled).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });
});

describe("explicit multi-sheet scope and exact original metadata", () => {
  it("offers a selection/all-sheets entry only when opted in, and binds equal row numbers to their own source sheet", async () => {
    const book = synthetic(["芯片", "阻容感", "管子", "连接器"]), original = configure(book);
    render({ multiSheet: true, onSheetScopeSelected: scopeSelected }); await upload(fileFor(book));
    expect(document.querySelector('[aria-label="选择工作表导入范围"]')).not.toBeNull(); expect(document.querySelector("tbody")).toBeNull();
    expect(button("导入所选工作表").disabled).toBe(true); click(button("合并全部 4 张工作表")); await settle();
    expect(scopeSelected).toHaveBeenCalledWith({ sheets: book.SheetNames.map((sheetName, sheetIndex) => ({ sheetIndex, sheetName })) });
    expect(document.querySelectorAll("tbody tr")).toHaveLength(4);
    select("表头匹配品牌", "2");
    for (let row = 2; row <= 5; row++) click(required(document.querySelector(`[aria-label="确认第${row}行品牌公式候选"]`)));
    click(button("导入4条")); await settle();
    const confirmation: CustomerConfirmRows = prepare.mock.calls[0][1];
    expect(confirmation.sessionData).toEqual({ scope: scopeSelected.mock.calls[0][0] });
    expect(confirmation.confirmedDrafts.map(row => (row.metadata as { sourceRefs: unknown[] }).sourceRefs)).toEqual(original.map(sheet => [{ sheetIndex: sheet.sheetIndex, sheetName: sheet.sheetName, rowNumber: 2, originalRowHash: sheet.rows[1].originalRowHash }]));
    expect(confirmation.confirmedDrafts.map(row => row.draft.brand)).toEqual(["YAGEO", "Nexperia", "SOLEPIN", "LEN"]);
  });
  it("imports a selected non-first sparse sheet without replacing its source row 8 by display row 8 or the first sheet", async () => {
    const book = synthetic(["芯片", "阻容感"], true), original = configure(book);
    render({ multiSheet: true, onSheetScopeSelected: scopeSelected }); await upload(fileFor(book));
    click(required(document.querySelector('[aria-label="导入工作表阻容感"]'))); click(button("导入所选工作表")); await settle();
    expect(document.querySelector("tbody")?.textContent).toContain("阻容感 #8"); select("表头匹配品牌", "2");
    click(required(document.querySelector('[aria-label="确认第8行品牌公式候选"]'))); click(button("导入1条")); await settle();
    expect(prepare.mock.calls[0][1].confirmedDrafts[0].metadata).toMatchObject({ sourceRefs: [{ sheetIndex: 1, sheetName: "阻容感", rowNumber: 8, originalRowHash: original[1].rows[7].originalRowHash }] });
  });
  it("blocks missing scope integration and refuses ambiguous/missing source metadata instead of declaring multi-sheet success", async () => {
    const book = synthetic(["芯片", "阻容感"]); configure(book);
    render({ multiSheet: true }); await upload(fileFor(book)); click(button("合并全部 2 张工作表")); await settle();
    expect(document.body.textContent).toContain("范围确认回调"); expect(document.querySelector("tbody")).toBeNull(); expect(prepare).not.toHaveBeenCalled();
  });
  it("blocks the all-sheets merge if scope callback still returns only first-sheet metadata", async () => {
    const book = synthetic(["芯片", "阻容感"]), original = configure(book);
    scopeSelected.mockResolvedValue({ sessionData: {}, rows: originalReview(original).map(row => ({ row: row.row, metadata: row })) });
    render({ multiSheet: true, onSheetScopeSelected: scopeSelected }); await upload(fileFor(book)); click(button("合并全部 2 张工作表")); await settle();
    expect(document.body.textContent).toContain("缺少服务端原行证据"); expect(document.querySelector("tbody")).toBeNull(); expect(create).not.toHaveBeenCalled();
  });
});

const actualPath = "/home/ubuntu/upload/pasted_file_ZA3QSm_英博超算（南京）科技有限公司.xlsx";
it.runIf(existsSync(actualPath))("previews the user's actual 477 rows across all four sheets using F-column caches and retains every source identity", async () => {
  const bytes = readFileSync(actualPath), zipped = unzipSync(bytes), book = XLSX.read(bytes, { type: "array", cellFormula: true, sheetStubs: true });
  const rawSheets = [1, 2, 3, 4].map(index => strFromU8(zipped[`xl/worksheets/sheet${index}.xml`]));
  const original = configure(book, manifestFor(book, rawSheets)), before = structuredClone(original);
  const file = new File([bytes], "英博超算（南京）科技有限公司.xlsx"); Object.defineProperty(file, "arrayBuffer", { value: async () => bytes });
  render({ multiSheet: true, onSheetScopeSelected: scopeSelected }); await upload(file);
  expect(original.map(sheet => sheet.rows.length - 1)).toEqual([104, 269, 61, 43]);
  expect(original.every(sheet => sheet.rows.slice(1).every(row => row.cells[4] === null && row.cells[5] === null))).toBe(true);
  click(button("合并全部 4 张工作表")); await settle(); select("表头匹配品牌", "5");
  expect(document.querySelector<HTMLInputElement>('[aria-label="核对第2行品牌"]')?.value).toBe("LEN");
  select("核对表分页页码", "2"); expect(document.querySelector<HTMLInputElement>('[aria-label="核对第106行品牌"]')?.value).toBe("YAGEO");
  expect(document.querySelector("tbody")?.textContent).toContain("阻容感 #2");
  select("核对表分页页码", "4"); expect(document.querySelector<HTMLInputElement>('[aria-label="核对第375行品牌"]')?.value).toBe("Nexperia");
  select("核对表分页页码", "5"); expect(document.querySelector<HTMLInputElement>('[aria-label="核对第436行品牌"]')?.value).toBe("SOLEPIN");
  expect(document.querySelector("tbody")?.textContent).toContain("连接器 #2"); expect(document.querySelector('[aria-label="核对表分页"]')?.textContent).toContain("477");
  expect(original).toEqual(before); expect(fetch).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled(); expect(prepare).not.toHaveBeenCalled();
});

it("normalizes CSV's synthetic Sheet1 name to the archival CSV source before selecting scope", async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["型号", "品牌", "数量", "币种"], ["CSV-PART", "TI", 12, "CNY"]]), "CSV");
  const original = configure(book);
  const bytes = new TextEncoder().encode("型号,品牌,数量,币种\nCSV-PART,TI,12,CNY\n");
  const file = new File([bytes], "普通库存.csv"); Object.defineProperty(file, "arrayBuffer", { value: async () => bytes.buffer });
  render({ multiSheet: true, onSheetScopeSelected: scopeSelected });
  await upload(file);
  expect(document.body.textContent).toContain("CSV");
  click(button("合并全部 1 张工作表")); await settle();
  expect(scopeSelected).toHaveBeenCalledWith({ sheets: [{ sheetIndex: 0, sheetName: "CSV" }] });
  expect(document.body.textContent).toContain("CSV-PART");
  expect(document.body.textContent).not.toContain("缺少服务端原行证据");
  expect(original[0].rows[1].rowNumber).toBe(2);
});
