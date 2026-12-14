// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinanceEntry, FinanceEntryInput, FinanceEquityWorkspace, FinanceProfit, FinanceTemplate } from "@shared/financeEquity";
import EntriesPanel from "./EntriesPanel";
import TemplatesPanel from "./TemplatesPanel";
import type { FinancePanelProps } from "./ui";

const expenseKinds = ["expense", "otherExpense", "asset", "deposit", "prepayment"] as const;
const zero: FinanceProfit = { income: 0, salesCost: 0, payroll: 0, expense: 0, incomeTax: 0, otherIncome: 0, otherExpense: 0, profitShare: 0, netProfitCents: 0, distributionBaseCents: 0, poolCents: 0 };
function entry(id: string, status: FinanceEntry["workflow"]["status"] = "draft", kind: FinanceEntryInput["kind"] = "expense"): FinanceEntry {
  return { id, version: 2, data: { kind, period: "2026-12", amountCents: 12345, paidCents: 10000, paidDate: "2026-12-01", sourceKey: `SYNTHETIC-${id}`, description: `合成费用-${id}`, proof: `合成凭证-${id}` }, workflow: { status, createdBy: 101, lastEditedBy: 101, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" } };
}
function template(active = true): FinanceTemplate { return { id: "synthetic-template", name: "合成月度房租模板", entry: entry("rent").data, active }; }
function workspace(entries: FinanceEntry[] = [], templates: FinanceTemplate[] = []): FinanceEquityWorkspace {
  return { companyId: "51dianzi-platform", year: 2026, revision: 7, store: { entries, years: [], templates }, equity: { year: 2026, performanceRecords: [], allocationRecords: [], payments: [] }, profit: zero, totals: zero, cashInCents: 0, cashOutCents: 0, monthly: [] };
}
let root: Root; let host: HTMLDivElement; let props: FinancePanelProps;
async function render(kinds: readonly FinanceEntryInput["kind"][] = expenseKinds, includeTemplates = true) {
  await act(async () => root.render(createElement(React.Fragment, null, createElement(EntriesPanel, { ...props, kinds }), includeTemplates && createElement(TemplatesPanel, props))));
}
function text() { return document.body.textContent ?? ""; }
function button(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find(item => item.textContent === label);
  if (!found) throw new Error(`BUTTON_NOT_FOUND:${label}`);
  return found;
}
async function click(label: string) { await act(async () => button(label).click()); }
async function fill(id: string, value: string) {
  const input = document.getElementById(id);
  if (!(input instanceof HTMLInputElement)) throw new Error(`INPUT_NOT_FOUND:${id}`);
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function submit() {
  const form = document.getElementById("fc-entry-amount")?.closest("form");
  if (!form) throw new Error("FORM_NOT_FOUND");
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
}
async function fillNewEntry() {
  await fill("fc-entry-amount", "10.29"); await fill("fc-entry-source", "SYNTHETIC-NEW"); await fill("fc-entry-description", "合成手工费用"); await fill("fc-entry-proof", "合成归档凭证");
}
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  props = { workspace: workspace(), meta: { companyId: "51dianzi-platform", companyName: "合成测试账套", actorId: 101, canRead: true, canWrite: true, canReview: true, isSuper: false, employees: [] }, send: vi.fn().mockResolvedValue(true), busy: false, onReturn: vi.fn() };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe("expense-only copy and CSV cleanup in real React DOM", () => {
  it("removes exactly the four expense descriptions and CSV UI while retaining both empty tables and the template title note", async () => {
    await render();
    expect(Array.from(host.querySelectorAll("h2")).map(item => item.textContent)).toEqual(["费用记录", "固定费用模板"]);
    expect(text()).not.toMatch(/共 \d+ 条 · 草稿不计入核定利润|资产、押金和预付款保留独立记录|暂无真实单据。录入并复核后才参与年度核定。|暂无固定费用模板。可录入房租/);
    expect(text()).not.toContain("固定月度费用请在下方模板中配置");
    expect(text()).not.toContain("生成单据后仍须逐笔提交复核");
    expect(text()).not.toContain("CSV全量导入草稿");
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(document.querySelector('[aria-label="选择CSV文件"]')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelectorAll("table")).toHaveLength(2);
    expect(host.querySelectorAll("tbody tr")).toHaveLength(0);
    expect(Array.from(host.querySelectorAll("table")[0].querySelectorAll("th")).map(item => item.textContent)).toEqual(["月份 / 来源编号", "类型 / 业务说明", "金额（元）", "凭证 / 支付日期", "版本 / 状态", "操作"]);
    expect(Array.from(host.querySelectorAll("table")[1].querySelectorAll("th")).map(item => item.textContent)).toEqual(["模板名称", "月度金额（元）", "来源 / 凭证", "状态", "操作"]);
    expect(text()).toContain("服务端保存，不默认填造费用");
    expect(button("新增单据").disabled).toBe(false); expect(button("新增模板").disabled).toBe(false);
    expect(button("生成当月草稿").disabled).toBe(true);
    expect(host.querySelectorAll('select[aria-label="生成模板月份"] option')).toHaveLength(12);
    expect(props.send).not.toHaveBeenCalled();
  });

  it("opens the existing manual editor with all expense kinds and sends entry.save unchanged", async () => {
    await render(); await click("新增单据");
    expect(text()).toContain("新增财务单据");
    expect(Array.from(document.querySelectorAll<HTMLSelectElement>("#fc-entry-kind option")).map(item => item.value)).toEqual(expenseKinds);
    expect(document.querySelector('[aria-label="选择CSV文件"]')).toBeNull();
    await fillNewEntry(); await submit();
    expect(props.send).toHaveBeenCalledOnce();
    expect(props.send).toHaveBeenCalledWith({ type: "entry.save", data: { kind: "expense", period: "2026-01", amountCents: 1029, paidCents: 0, sourceKey: "SYNTHETIC-NEW", description: "合成手工费用", proof: "合成归档凭证" } });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps real expense records, all expense categories and draft editing/submission visible", async () => {
    props.workspace = workspace(expenseKinds.map(kind => entry(kind, "draft", kind)).concat(entry("income-hidden", "draft", "income")));
    await render();
    expect(host.querySelectorAll("tbody tr")).toHaveLength(expenseKinds.length);
    for (const kind of expenseKinds) expect(host.textContent).toContain(`合成费用-${kind}`);
    expect(host.textContent).toContain("123.45"); expect(host.textContent).toContain("实际收付 100.00元 · 2026-12-01");
    expect(host.textContent).toContain("v2"); expect(host.textContent).toContain("草稿");
    expect(host.textContent).not.toContain("合成费用-income-hidden"); expect(host.textContent).not.toContain("草稿不计入核定利润");
    await click("编辑草稿"); expect(text()).toContain("编辑草稿");
    await fill("fc-entry-description", "合成更新说明"); await submit();
    expect(props.send).toHaveBeenLastCalledWith({ type: "entry.save", id: "expense", data: { ...entry("expense").data, description: "合成更新说明" } });
    await click("提交复核"); expect(props.send).toHaveBeenLastCalledWith({ type: "entry.submit", id: "expense" });
    expect(text()).not.toContain("CSV全量导入草稿");
  });

  it("preserves review/return and confirmed-version correction handlers", async () => {
    props.workspace = workspace([entry("review", "review"), entry("confirmed", "confirmed")]);
    await render(); await click("确认"); expect(props.send).toHaveBeenLastCalledWith({ type: "entry.approve", id: "review" });
    await click("退回"); expect(props.onReturn).toHaveBeenCalledOnce();
    expect(vi.mocked(props.onReturn).mock.calls[0][0]("合成退回原因")).toEqual({ type: "entry.return", id: "review", reason: "合成退回原因" });
    await click("更正版本"); expect(text()).toContain("更正已确认单据");
    await fill("fc-entry-reason", "合成凭证更正"); await submit();
    expect(props.send).toHaveBeenLastCalledWith({ type: "entry.correct", id: "confirmed", reason: "合成凭证更正", data: entry("confirmed").data });
  });

  it("keeps template creation, month selection, generation, editing and active toggles on existing send actions", async () => {
    await render(); await click("新增模板"); expect(text()).toContain("新增固定费用模板");
    await fill("fc-template-name", "合成月度房租模板"); await fillNewEntry(); await submit();
    expect(props.send).toHaveBeenLastCalledWith({ type: "template.save", name: "合成月度房租模板", active: true, entry: { kind: "expense", period: "2026-01", amountCents: 1029, paidCents: 0, sourceKey: "SYNTHETIC-NEW", description: "合成手工费用", proof: "合成归档凭证" } });
    const saved = template(); props.workspace = workspace([], [saved]); await render();
    expect(host.textContent).toContain(saved.name); expect(host.textContent).toContain("123.45");
    const month = host.querySelector<HTMLSelectElement>('select[aria-label="生成模板月份"]')!;
    await act(async () => { month.value = "12"; month.dispatchEvent(new Event("change", { bubbles: true })); });
    await click("生成当月草稿"); expect(props.send).toHaveBeenLastCalledWith({ type: "template.generate", month: 12 });
    await click("编辑"); expect(text()).toContain("编辑固定费用模板"); await fill("fc-template-name", "合成房租更新"); await submit();
    expect(props.send).toHaveBeenLastCalledWith({ type: "template.save", id: saved.id, name: "合成房租更新", entry: saved.entry, active: true });
    await click("停用"); expect(props.send).toHaveBeenLastCalledWith({ type: "template.save", id: saved.id, name: saved.name, entry: saved.entry, active: false });
    props.workspace = workspace([], [template(false)]); await render();
    expect(button("生成当月草稿").disabled).toBe(true);
    await click("启用"); expect(props.send).toHaveBeenLastCalledWith({ type: "template.save", id: saved.id, name: saved.name, entry: saved.entry, active: true });
  });

  it("retains read-only, reviewer-only and busy permission gates without hiding records", async () => {
    props.workspace = workspace([entry("draft"), entry("review", "review"), entry("confirmed", "confirmed")], [template()]);
    props.meta = { ...props.meta, canWrite: false, canReview: false }; await render();
    expect(host.querySelectorAll("tbody tr")).toHaveLength(4);
    expect(text()).not.toMatch(/新增单据|编辑草稿|提交复核|更正版本|新增模板|生成当月草稿|CSV全量导入草稿/);
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(host.querySelector('select[aria-label="生成模板月份"]')).toBeNull();
    props.meta = { ...props.meta, canReview: true }; await render();
    expect(Array.from(host.querySelectorAll("button")).map(item => item.textContent)).toEqual(["确认", "退回"]);
    await click("确认"); expect(props.send).toHaveBeenLastCalledWith({ type: "entry.approve", id: "review" });
    props.meta = { ...props.meta, canWrite: true, canReview: false }; await render();
    expect(text()).not.toContain("退回"); expect(button("新增单据").disabled).toBe(false); expect(button("提交复核").disabled).toBe(false);
    props.meta.canReview = true; props.busy = true; await render();
    const actions = Array.from(host.querySelectorAll("button")); expect(actions.length).toBeGreaterThan(0);
    expect(actions.every(item => item.disabled)).toBe(true);
    vi.mocked(props.send).mockClear(); await click("新增单据"); await click("提交复核"); await click("确认"); await click("生成当月草稿"); await click("新增模板");
    expect(props.send).not.toHaveBeenCalled(); expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("shared non-expense EntriesPanel remains unchanged", () => {
  it.each([
    { label: "income", kinds: ["income"] },
    { label: "salesCost", kinds: ["salesCost"] },
    { label: "income and salesCost", kinds: ["income", "salesCost"] },
    { label: "incomeTax", kinds: ["incomeTax"] },
  ] as const)("retains summary, empty hint and working CSV import for $label", async ({ kinds }) => {
    await render(kinds, false);
    expect(text()).toContain("共 0 条 · 草稿不计入核定利润");
    expect(text()).toContain("暂无真实单据。录入并复核后才参与年度核定。");
    await click("CSV全量导入草稿");
    const input = document.querySelector<HTMLInputElement>('input[aria-label="选择CSV文件"]'); expect(input).not.toBeNull();
    expect(input!.type).toBe("file"); expect(input!.accept).toBe(".csv,text/csv");
    const data: FinanceEntryInput = { kind: kinds[0], period: "2026-12", amountCents: 12345, paidCents: 0, description: "合成CSV说明", proof: "合成CSV凭证", sourceKey: "SYNTHETIC-CSV" };
    const file = new File([], "synthetic.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: async () => `kind,period,amountCents,paidCents,description,proof,sourceKey\n${data.kind},${data.period},${data.amountCents},${data.paidCents},${data.description},${data.proof},${data.sourceKey}` });
    Object.defineProperty(input!, "files", { configurable: true, value: [file] });
    await act(async () => input!.dispatchEvent(new Event("change", { bubbles: true })));
    expect(text()).toContain("全部 1 条草稿预览（未写入账套）"); expect(props.send).not.toHaveBeenCalled();
    await click("全量保存为草稿"); expect(props.send).toHaveBeenCalledOnce(); expect(props.send).toHaveBeenCalledWith({ type: "entry.import", rows: [data] });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("retains auto-sync counts and source filters for income/cost, and unmounts an open CSV dialog when switching to expense", async () => {
    props.workspace.autoEntries = [{ id: "synthetic-auto", source: "business_order", kind: "income", period: "2026-12", orderNo: "SYNTHETIC-ORDER", counterparty: "合成客户", description: "合成自动收入", status: "已确认", amountCents: 12345, paidCents: 0 }];
    props.workspace.store.entries = [entry("manual-income", "draft", "income")];
    await render(["income", "salesCost"], false);
    expect(text()).toContain("自动同步 1 条 · 手工调整 1 条");
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2);
    await click("手工调整（1）"); expect(host.querySelectorAll("tbody tr")).toHaveLength(1); expect(text()).not.toContain("合成自动收入");
    await click("CSV全量导入草稿"); expect(document.querySelector('[aria-label="选择CSV文件"]')).not.toBeNull();
    await render(expenseKinds, false);
    expect(text()).not.toContain("CSV全量导入草稿"); expect(document.querySelector('input[type="file"]')).toBeNull(); expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps the legacy shared payroll note and non-expense write permission gates", async () => {
    await render(["payroll"], false);
    expect(text()).toContain("gross已含提成；个人净工资仅扣个人税费和个人扣款，不能再次扣提成。");
    expect(text()).toContain("共 0 条 · 草稿不计入核定利润"); expect(button("CSV全量导入草稿").disabled).toBe(false);
    props.busy = true; await render(["payroll"], false); expect(button("CSV全量导入草稿").disabled).toBe(true);
    props.busy = false; props.meta.canWrite = false; await render(["income", "salesCost"], false);
    expect(text()).not.toMatch(/CSV全量导入草稿|新增单据/); expect(text()).toContain("暂无真实单据");
  });
});
