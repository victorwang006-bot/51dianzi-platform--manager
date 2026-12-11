// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { renderToString } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import fs from "node:fs";
import ts from "typescript";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { patchNative } from "../../../../../../../../deploy/inbound-package-20261210/patch_native.mjs";
import * as money from "../../lib/inboundOrderMoney";
import * as buyer from "./procurementBuyerSelection";
import * as bulkTypes from "../../../../shared/inboundBulk";
import * as bulkImport from "../../../../shared/inboundBulkImport";
import { emptyForm } from "../../lib/inboundOrderEditorModel";
import { ErpHelperText, ErpSegmentedControl } from "../erp/ErpFormControls";
const baseline = "/home/ubuntu/work/live/BusinessWorkbenchPage-inbound-supplier-20261210-269237a7e9073260ee531ad2.js";
const scope = { actorUserId: 7, canChooseBuyer: true, scope: "team" as const, teamId: 1, options: [{ userId: 7, name: "测试采购员", username: "test" }] };
let components: any, patched: string, host: HTMLDivElement, root: Root;
const mutate = vi.fn(), mutations: Record<string, ReturnType<typeof vi.fn>> = {};
const api = new Proxy({}, { get: (_, name: string) => ({ useQuery: () => ({ data: name === "costs" ? { order: { revision: 2 }, costs: [] } : { events: [] }, isError: false, refetch: vi.fn().mockResolvedValue({}) }), useMutation: () => ({ mutate, mutateAsync: mutations[name] ??= vi.fn().mockResolvedValue({ count: 2, items: [] }) }), invalidate: vi.fn().mockResolvedValue({}) }) });
const rpc = { inbound: api, customer: api, useUtils: () => ({ inbound: api, customer: api }) };
function nativeFunctions(source: string, names: string[]) { const ast = ts.createSourceFile("native.js", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS); const found: string[] = []; function walk(n: ts.Node) { if (ts.isFunctionDeclaration(n) && names.includes(n.name?.text || "")) found.push(n.getText(ast)); ts.forEachChild(n, walk); } walk(ast); return found; }
beforeAll(() => {
  if (!fs.existsSync(baseline)) return;
  patched = patchNative(fs.readFileSync(baseline, "utf8"));
  const wrappers = nativeFunctions(patched, ["go", "__i2_Dialog"]).filter(s => s.includes("__ip_BulkComponent") || s.includes("__ip_DialogComponent")); expect(wrappers).toHaveLength(2);
  const bindings: any = { ...money, d: React, Xn: ErpHelperText, Yn: ErpSegmentedControl, Kn: rpc, Ue: rpc, Hn: () => null, Oe: (d: any) => d,
    Qn: () => ({ documents: [], uploads: [], busy: false, blocked: false, reset: vi.fn(), isBlocked: () => false }), jr: { success: vi.fn() }, p: { success: vi.fn(), error: vi.fn() },
    qr: buyer.attachImportedProcurementBuyer, Xr: buyer.defaultProcurementBuyer, Vn: buyer.procurementBuyerDraftError, Yr: buyer.procurementBuyerOptionLabel, Gt: buyer.selectedProcurementBuyer,
    Ot: bulkTypes.INBOUND_BULK_FIELDS, Kr: bulkTypes.INBOUND_BULK_FILE_MAX_BYTES, be: bulkTypes.INBOUND_BULK_MAX_ROWS, Qr: bulkTypes.validInboundDate,
    Hr: bulkImport.emptyInboundBulkRow, Vr: bulkImport.mapInboundBulkRows, Wr: bulkImport.parseInboundPaste, Zt: bulkImport.suggestInboundBulkMapping, Jr: bulkImport.validateInboundBulkDraft, Gr: bulkImport.validateInboundBulkMapping,
    Zr: "CNY_TAX_EXCLUDED", en: "CNY_TAX_INCLUDED", ea: 13, rn: 999999999, mr: 2026, yo: emptyForm, Nt: () => "native-test-request-123456", Be: () => "2026-12-10", lr: (s: string) => s.toUpperCase(), __piLive: {} };
  const helpers = fs.readFileSync("/home/ubuntu/work/manager/deploy/inbound-package-20261210/native-inbound.js", "utf8");
  components = new Function(...Object.keys(bindings), helpers + "\nvar __ip_BulkComponent, __ip_DialogComponent;\n" + wrappers.join("\n") + "\nreturn { Bulk: go, Editor: __i2_Dialog };")(...Object.values(bindings));
}, 60000);
beforeEach(() => { Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true }); mutate.mockReset(); for (const k of Object.keys(mutations)) delete mutations[k]; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const suite = fs.existsSync(baseline) ? describe : describe.skip;
suite("real BWP source-compiled native wrappers", () => {
  it("SSR manual package wrapper renders actual controls without missing aliases", () => {
    const form = { ...emptyForm(), supplierName: "测试供应商", buyerUserId: "7", partNumber: "PN", qty: "100", pricingMode: "package", packageTotalCost: "113" };
    const html = renderToString(createElement(components.Editor, { form, setForm: vi.fn(), row: null, draft: { documents: [], busy: false, isBlocked: () => false }, buyerScope: scope, enabled: true, isCurrentScope: () => true }));
    expect(html).toContain("整单打包总价"); expect(html).not.toContain('aria-label="物料1 单价"'); expect(html).toContain("¥113.00");
    expect(html).toContain('aria-label="供应商名称"'); expect(html).toContain('role="combobox"');
    expect(html).not.toContain("整单货款只计一次，不按物料重复应付。");
  });
  it("actual native bulk toggles package mode, preserves hooks and submits exactly one package total", async () => {
    await act(async () => root.render(createElement(components.Bulk, { buyerScope: scope, defaultSupplierName: "测试供应商", onSuccess: vi.fn() })));
    const click = async (name: string) => { const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === name)!; await act(async () => button.click()); };
    const fill = async (label: string, value: string) => { const f = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(f, value); f.dispatchEvent(new Event("input", { bubbles: true })); }); };
    await click("整批打包价"); await fill("整批打包总价", "113"); await click("新增行"); await fill("第2行料号", "PN"); await fill("第2行数量", "100"); await fill("第2行年份/DC", "2026"); await click("确认录入");
    expect(mutate).toHaveBeenCalledOnce(); expect(mutate.mock.calls[0][0]).toMatchObject({ pricingMode: "package", packageTotalCost: 113, rows: [{ unitCost: null, supplierName: "测试供应商" }] });
  });
});
