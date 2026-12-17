// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import type { FinanceEntry, FinanceEquityWorkspace, FinancePayrollCommissionSource, FinancePayrollSources, FinanceProfit } from "@shared/financeEquity";
const sourceRpc = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { useUtils: () => ({ client: { financeEquity: { payrollSources: { query: sourceRpc.query } } } }) } }));
import PayrollPanel from "./PayrollPanel";
import type { FinancePanelProps } from "./ui";
const zero: FinanceProfit = { income: 0, salesCost: 0, payroll: 0, expense: 0, incomeTax: 0, otherIncome: 0, otherExpense: 0, profitShare: 0, netProfitCents: 0, distributionBaseCents: 0, poolCents: 0 };
function entry(id: string, employee: number, status: FinanceEntry["workflow"]["status"] = "draft", period = "2026-12"): FinanceEntry {
  return { id, version: 2, data: { kind: "payroll", period, beneficiaryId: employee, grossCents: 100029, commissionCents: 10000, taxCents: 1000, personalDeductionsCents: 2000, employerCostCents: 30000, amountCents: 130029, paidCents: 0, sourceKey: `TEST-${id}`, description: "测试工资说明", proof: "测试凭证" }, workflow: { status, createdBy: 1, lastEditedBy: 1, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" } };
}
function workspace(entries: FinanceEntry[] = []): FinanceEquityWorkspace { return { companyId: "51dianzi-platform", year: 2026, revision: 1, store: { entries, years: [], templates: [] }, equity: { year: 2026, performanceRecords: [], allocationRecords: [], payments: [] }, profit: zero, totals: zero, cashInCents: 0, cashOutCents: 0, monthly: [] }; }
let root: Root; let host: HTMLDivElement; let props: FinancePanelProps;
async function render() { await act(async () => root.render(createElement(PayrollPanel, props))); }
function button(label: string, exact = true): HTMLButtonElement { const found = Array.from(document.querySelectorAll("button")).find(item => exact ? item.textContent === label : item.textContent?.startsWith(label)); if (!found) throw new Error(`missing button ${label}`); return found; }
async function click(label: string, exact = true) { await act(async () => button(label, exact).click()); }
async function fill(label: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`); if (!input) throw new Error(`missing input ${label}`);
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function month(value: string) { const select = document.querySelector<HTMLSelectElement>("#fc-payroll-month")!; await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); }); }
async function textarea(value: string) { const input = document.querySelector<HTMLTextAreaElement>("#fc-payroll-paste")!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); }); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { resolve, promise }; }
async function file(buffer: Promise<ArrayBuffer>, name = "test.xlsx", size = 100) {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="选择工资Excel文件"]')!;
  const file = new File([], name); Object.defineProperty(file, "size", { value: size }); Object.defineProperty(file, "arrayBuffer", { value: () => buffer }); Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}
function excelBuffer() { const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["员工", "应发工资"], ["测试甲", 100]]), "工资表"); return XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer; }
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  sourceRpc.query.mockReset().mockImplementation(async (input: { period: string; employeeId: number }) => ({ status: "unavailable", ...input, items: [], totalCents: 0, reason: "测试接口暂不可用" }));
  props = { workspace: workspace(), meta: { companyId: "51dianzi-platform", companyName: "测试账套", actorId: 1, canRead: true, canWrite: true, canReview: true, isSuper: false, employees: [{ id: 1, name: "测试甲", status: "active" }, { id: 2, name: "测试乙", status: "active" }, { id: 3, name: "测试丙", status: "active" }] }, send: vi.fn().mockResolvedValue(true), busy: false, onReturn: vi.fn() };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host); vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });
describe("PayrollPanel behavior", () => {
  it("shows concise empty state, not old gross/source/version columns or fabricated employees", async () => {
    await render(); expect(host.querySelector("h2")?.textContent).toMatch(/2026-\d{2}工资表/);
    expect(host.textContent).toContain("本月尚未录入工资"); expect(host.textContent).not.toMatch(/草稿不计入核定利润|gross已含|暂无真实单据|来源编号|版本 \/ 状态/);
    expect(host.querySelectorAll('[data-payroll-row]')).toHaveLength(0);
  });
  it("does not save a blank salary, but saves explicit zero as one atomic draft", async () => {
    await render(); await month("12"); await click("新增员工工资"); await click("批量保存", false);
    expect(props.send).not.toHaveBeenCalled(); expect(host.textContent).toContain("尚未录入");
    await fill("测试甲固定工资", "0"); await fill("测试甲个人社保", "0"); await click("批量保存", false);
    expect(props.send).toHaveBeenCalledOnce(); expect(props.send).toHaveBeenCalledWith({ type: "payroll.save", rows: [expect.objectContaining({ data: expect.objectContaining({ grossCents: 0, personalSocialInsuranceCents: 0, amountCents: 0, paidCents: 0, sourceKey: expect.stringMatching(/^PAY-202612-1-/), description: "2026-12工资", proof: "未归档" }) })] });
  });
  it("preserves a draft id/source, computes net automatically and keeps employer costs separate", async () => {
    props.workspace = workspace([entry("draft", 1)]); await render(); await month("12"); await fill("测试甲固定工资", "1100.29");
    expect(host.querySelector('[data-payroll-row="draft"]')?.textContent).toContain("1,170.29"); await click("详情"); await fill("测试甲公司承担费用", "400");
    expect(host.textContent).toContain("公司成本 1,600.29 元"); await click("批量保存", false);
    expect(props.send).toHaveBeenCalledWith({ type: "payroll.save", rows: [{ id: "draft", data: expect.objectContaining({ sourceKey: "TEST-draft", grossCents: 120029, amountCents: 160029, employerCostCents: 40000, paidCents: 0 }) }] });
  });
  it("filters histories, removes status column and multi-step buttons, allows direct edits and one-click activate for legacy unconfirmed rows", async () => {
    props.workspace = workspace([entry("confirmed", 1, "confirmed"), entry("review", 2, "review"), { ...entry("old", 3), supersededBy: "confirmed" }]);
    await render(); await month("12"); expect(host.querySelectorAll('[data-payroll-row]')).toHaveLength(2); expect(host.querySelectorAll('.fc-payroll-money')).toHaveLength(6);
    const headers = Array.from(host.querySelectorAll('table[aria-label="月度工资表"] thead th')).map(th => th.textContent);
    expect(headers).not.toContain("状态"); expect(host.textContent).not.toMatch(/提交复核|退回|更正版本|确认情况/); expect(host.textContent).toContain("公司成本（元）");
    expect(host.textContent).not.toContain("TEST-confirmed");
    await click("一键生效（1行）"); expect(props.send).toHaveBeenLastCalledWith({ type: "payroll.save", rows: [{ id: "review", data: expect.objectContaining({ sourceKey: "TEST-review" }) }] });
    await fill("测试甲固定工资", "1100.29"); await click("批量保存", false);
    expect(props.send).toHaveBeenLastCalledWith({ type: "payroll.save", rows: [{ id: "confirmed", data: expect.objectContaining({ sourceKey: "TEST-confirmed", grossCents: 120029 }) }] });
  });
  it("warns on month switch, rejects leaving when cancelled and discards only when accepted", async () => {
    await render(); await month("12"); await click("新增员工工资"); await fill("测试甲固定工资", "12.34");
    vi.mocked(window.confirm).mockReturnValue(false); await month("11"); expect(document.querySelector<HTMLSelectElement>("#fc-payroll-month")!.value).toBe("12"); expect(document.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("12.34");
    expect(host.querySelector('[data-payroll-dirty="true"]')).not.toBeNull(); vi.mocked(window.confirm).mockReturnValue(true); await month("11");
    expect(host.querySelectorAll('[data-payroll-row]')).toHaveLength(0); expect(props.send).not.toHaveBeenCalled();
  });
  it("renders twelve saved annual months with exact totals and opens a clicked month", async () => {
    props.workspace = workspace([entry("nov", 1, "confirmed", "2026-11"), entry("dec", 2, "review")]); await render(); await click("年度视图");
    expect(host.querySelectorAll('table[aria-label="年度工资汇总"] tbody tr')).toHaveLength(12); expect(host.querySelector("tfoot")?.textContent).toContain("2,000.58");
    await click("11月"); expect(host.querySelector("h2")?.textContent).toBe("2026-11工资表"); expect(host.querySelectorAll('[data-payroll-row]')).toHaveLength(1);
  });
  it("copies only previous fixed wages and excludes employees already in the current month", async () => {
    props.workspace = workspace([entry("prev-a", 1, "confirmed", "2026-11"), entry("prev-b", 2, "draft", "2026-11"), entry("current-b", 2)]); await render(); await month("12"); await click("复制上月固定工资");
    expect(host.querySelectorAll('[data-payroll-row]')).toHaveLength(2); expect(document.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("900.29");
    await click("批量保存", false); const sent = vi.mocked(props.send).mock.calls[0][0]; expect(sent).toMatchObject({ type: "payroll.save", rows: [{ data: { grossCents: 90029, commissionCents: 0, taxCents: 0, personalSocialInsuranceCents: 48072, personalDeductionsCents: 0, employerCostCents: 0, paidCents: 0 } }] });
  });
  it("previews Excel paste without writing and retains preview on failed save", async () => {
    vi.mocked(props.send).mockResolvedValue(false); await render(); await month("12"); await click("Excel导入 / 粘贴"); await textarea("测试甲\t1000.29\t100\t10\t20\n测试乙\t0\t0\t0\t0"); await click("校验粘贴并预览");
    expect(document.querySelectorAll('table[aria-label="工资导入预览"] tbody tr')).toHaveLength(2); expect(props.send).not.toHaveBeenCalled(); expect(document.body.textContent).toContain("实发合计 970.29 元");
    await click("全量保存"); expect(document.body.textContent).toContain("输入已保留"); expect(document.querySelector('table[aria-label="工资导入预览"]')).not.toBeNull();
    expect(props.send).toHaveBeenCalledWith({ type: "payroll.save", rows: expect.any(Array) }); vi.mocked(props.send).mockResolvedValue(true); await click("全量保存");
    expect(document.querySelector('[role="dialog"]')).toBeNull(); expect(vi.mocked(props.send).mock.calls.every(([action]) => action.type === "payroll.save")).toBe(true);
  });
  it("blocks synchronous duplicate submits and keeps edits on failure", async () => {
    const pending = deferred<boolean>(); vi.mocked(props.send).mockReturnValue(pending.promise); await render(); await month("12"); await click("新增员工工资"); await fill("测试甲固定工资", "1000.29");
    const save = button("批量保存", false); await act(async () => { save.click(); save.click(); }); expect(props.send).toHaveBeenCalledOnce(); expect(save.disabled).toBe(true);
    await act(async () => pending.resolve(false)); expect(document.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("1000.29"); expect(host.textContent).toContain("输入已保留");
  });
  it("invalidates late file reads on close and on replacement file selection", async () => {
    const old = deferred<ArrayBuffer>(); await render(); await month("12"); await click("Excel导入 / 粘贴"); await file(old.promise); await click("取消"); await click("Excel导入 / 粘贴");
    await act(async () => old.resolve(excelBuffer())); expect(document.querySelector('table[aria-label="工资导入预览"]')).toBeNull();
    const first = deferred<ArrayBuffer>(); await file(first.promise); await file(Promise.resolve(excelBuffer())); expect(document.querySelectorAll('table[aria-label="工资导入预览"] tbody tr')).toHaveLength(1);
    await act(async () => first.resolve(new ArrayBuffer(0))); expect(document.body.textContent).not.toContain("缺少中文表头"); expect(document.querySelectorAll('table[aria-label="工资导入预览"] tbody tr')).toHaveLength(1);
  });
  it("rejects oversized files before reading and allows updating existing confirmed payroll on import", async () => {
    props.workspace = workspace([entry("confirmed", 1, "confirmed")]); await render(); await month("12"); await click("Excel导入 / 粘贴"); await file(Promise.resolve(excelBuffer()), "test.xlsx", 2 * 1024 * 1024 + 1);
    expect(document.body.textContent).toContain("2MB"); await textarea("测试甲\t100"); await click("校验粘贴并预览"); expect(document.body.textContent).toContain("更新已有1行"); expect(props.send).not.toHaveBeenCalled();
  });
  it("allows native Tab navigation through row inputs in payroll order", async () => {
    await render(); await month("12"); await click("新增员工工资"); const inputs = Array.from(host.querySelectorAll<HTMLInputElement>('[data-payroll-row] input'));
    expect(inputs.map(input => input.getAttribute("aria-label"))).toEqual(["测试甲固定工资", "测试甲实际出勤天数", "测试甲应出勤天数", "测试甲个人社保", "测试甲个人扣款", "测试甲工资备注"]);
    expect(host.querySelector('button[aria-label="测试甲提成来源"]')).not.toBeNull();
    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }); inputs[0].focus(); inputs[0].dispatchEvent(event); expect(event.defaultPrevented).toBe(false); expect(inputs.every(input => input.tabIndex !== -1)).toBe(true);
  });
  it("pastes a numeric Excel block into editable cells including confirmed rows without writing", async () => {
    props.workspace = workspace([entry("draft", 1), entry("draft-b", 2)]); await render(); await month("12");
    async function paste(text: string) {
      const target = document.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!;
      const event = new Event("paste", { bubbles: true, cancelable: true }); Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
      await act(async () => target.dispatchEvent(event)); expect(event.defaultPrevented).toBe(true);
    }
    await paste("1500.29\t100\t10\t20\n600\t60\t6\t12");
    expect(document.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("1500.29"); expect(document.querySelector<HTMLInputElement>('input[aria-label="测试乙固定工资"]')!.value).toBe("600.00"); expect(props.send).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    props.workspace = workspace([entry("draft", 1), entry("locked", 2, "confirmed")]); await render();
    await paste("1000.29\t100\t10\t20\n500\t50\t5\t10");
    expect(document.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("1000.29"); expect(document.querySelector<HTMLInputElement>('input[aria-label="测试乙固定工资"]')!.value).toBe("500.00"); expect(props.send).not.toHaveBeenCalled();
  });
  it("read-only permissions remove edits, imports and new employee controls", async () => {
    props.meta.canWrite = false; props.meta.canReview = false; props.workspace = workspace([entry("draft", 1)]); await render(); await month("12");
    expect(host.querySelectorAll('.fc-payroll-money')).toHaveLength(0); expect(host.textContent).not.toMatch(/新增员工工资|批量保存|Excel导入 \/ 粘贴|提交复核/); expect(host.textContent).toContain("导出全年");
  });
});

function snapshot(amountCents = 20000, orderId = 10, sourcePeriod = "2026-11"): FinancePayrollCommissionSource { return { key: `sales:1:${orderId}`, kind: "sales", enterpriseId: 1, orderId, orderNo: `ORDER-${orderId}`, amountCents, policyVersion: "policy-v1", financialAuditId: 3, sourcePeriod }; }
function sources(employeeId = 1, amountCents = 20000, period = "2026-12", sourcePeriod = "2026-11"): FinancePayrollSources { return { status: "available", employeeId, period, sourcePeriod, scope: "current", totalCents: amountCents, items: [{ ...snapshot(amountCents, 10, sourcePeriod), party: "真实订单客户", paid: true, shipped: true, ruleReady: true, reason: "ready" }] }; }
async function labeledClick(label: string) { const target = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`); if (!target) throw new Error(label); await act(async () => target.click()); }
async function selectEmployee(id: string) { const target = host.querySelector<HTMLSelectElement>('select[aria-label="工资员工"]')!; await act(async () => { target.value = id; target.dispatchEvent(new Event("change", { bubbles: true })); }); }
async function selectOther(index: number, kind: string) { const target = document.querySelector<HTMLSelectElement>(`select[aria-label="其他项目${index}分类"]`)!; await act(async () => { target.value = kind; target.dispatchEvent(new Event("change", { bubbles: true })); }); }
async function pasteAtGross(text: string) { const target = host.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!; const event = new Event("paste", { bubbles: true, cancelable: true }); Object.defineProperty(event, "clipboardData", { value: { getData: () => text } }); await act(async () => target.dispatchEvent(event)); return event; }

describe("Payroll extensions with React events", () => {
  it("edits categorized others and main-sheet notes, keeps invalid drafts, saves without double-counting", async () => {
    props.workspace = workspace([entry("draft", 1)]); vi.mocked(props.send).mockResolvedValue(false); await render(); await month("12");
    await labeledClick("测试甲其他项目"); await click("新增其他项目"); await fill("其他项目1名称", "交通报销"); await fill("其他项目1金额", "50.29"); await fill("其他项目1备注", "车票归档");
    await click("新增其他项目"); await selectOther(2, "bonus"); await fill("其他项目2名称", "绩效奖金"); await fill("其他项目2金额", "oops"); await click("应用其他项目");
    expect(document.querySelector<HTMLInputElement>('input[aria-label="其他项目1金额"]')!.value).toBe("50.29"); expect(document.querySelector('[role="alert"]')).not.toBeNull();
    await fill("其他项目2金额", "100"); await click("应用其他项目"); await fill("测试甲工资备注", "本月报销及奖金已核对");
    expect(host.querySelector('[data-payroll-row="draft"]')?.textContent).toContain("1,120.58"); expect(host.querySelector('tfoot')?.textContent).toContain("150.29");
    await click("批量保存", false); expect(host.textContent).toContain("输入已保留");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="测试甲工资备注"]')!.value).toBe("本月报销及奖金已核对");
    expect(props.send).toHaveBeenCalledWith({ type: "payroll.save", rows: [{ id: "draft", data: expect.objectContaining({ grossCents: 110029, commissionCents: 10000, amountCents: 145058, payrollNote: "本月报销及奖金已核对", payrollOtherItems: [expect.objectContaining({ kind: "reimbursement", amountCents: 5029, note: "车票归档" }), expect.objectContaining({ kind: "bonus", amountCents: 10000 })] }) }] });
    await labeledClick("测试甲其他项目"); await click("删除项目2"); await click("应用其他项目"); expect(host.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("900.29");
    await click("详情"); expect(host.textContent).toContain("公司成本 1,350.58 元（应发工资 + 雇主费用 + 报销）");
  });
  it("uses every real employee option instead of a fixed list and preserves remove behavior", async () => {
    props.meta.employees = [...props.meta.employees!, { id: 947, name: "新增真实员工", status: "inactive" }]; await render(); await month("12"); await click("新增员工工资");
    const options = Array.from(host.querySelectorAll<HTMLSelectElement>('select[aria-label="工资员工"] option')).map(item => item.textContent); expect(options).toContain("新增真实员工（非在职）");
    await selectEmployee("947"); await fill("新增真实员工固定工资", "1000.34"); await fill("新增真实员工工资备注", "真实员工选择"); await click("批量保存", false);
    expect(props.send).toHaveBeenCalledWith({ type: "payroll.save", rows: [expect.objectContaining({ data: expect.objectContaining({ beneficiaryId: 947, grossCents: 100034, personalSocialInsuranceCents: 48072, payrollNote: "真实员工选择" }) })] });
    await click("新增员工工资"); await click("移除"); expect(host.querySelectorAll('[data-payroll-row]')).toHaveLength(0);
  });
  it("drops old employee responses, auto-applies new-row sources and never manufactures blank gross", async () => {
    const first = deferred<FinancePayrollSources>(); const second = deferred<FinancePayrollSources>(); sourceRpc.query.mockImplementation(({ employeeId }: { employeeId: number }) => employeeId === 1 ? first.promise : second.promise);
    await render(); await month("12"); await click("新增员工工资"); const oldSignal = sourceRpc.query.mock.calls[0][1].signal; await selectEmployee("2");
    expect(oldSignal.aborted).toBe(true); await act(async () => second.resolve(sources(2, 2000)));
    expect(host.querySelector<HTMLInputElement>('input[aria-label="测试乙固定工资"]')!.value).toBe("");
    await fill("测试乙固定工资", "500"); await act(async () => first.resolve(sources(1, 9000)));
    expect(host.querySelector<HTMLInputElement>('input[aria-label="测试乙固定工资"]')!.value).toBe("500"); expect(host.querySelector('button[aria-label="测试乙提成来源"]')?.textContent).toBe("20.00");
    await click("批量保存", false); expect(props.send).toHaveBeenCalledWith({ type: "payroll.save", rows: [expect.objectContaining({ data: expect.objectContaining({ beneficiaryId: 2, grossCents: 52000, commissionCents: 2000, payrollCommissionSources: [snapshot(2000)] }) })] });
  });
  it("rejects response subject mismatch and keeps existing commission when RPC is unavailable", async () => {
    const draft = entry("linked", 1); draft.data.payrollCommissionSources = [snapshot(10000)]; props.workspace = workspace([draft]); sourceRpc.query.mockResolvedValue(sources(2));
    await render(); await month("12"); expect(host.textContent).toContain("待核对"); expect(host.querySelector('button[aria-label="测试甲提成来源"]')?.textContent).toBe("100.00"); expect(host.querySelector('[data-payroll-dirty="true"]')).toBeNull();
    await labeledClick("测试甲提成来源"); expect(document.body.textContent).toContain("来源月份或员工不匹配"); expect(button("应用关联提成").disabled).toBe(true); await click("关闭");
    sourceRpc.query.mockResolvedValue({ status: "unavailable", period: "2026-12", employeeId: 1, items: [], totalCents: 0, reason: "绑定待核对" }); props.workspace = { ...props.workspace, revision: 2 }; await render();
    expect(host.querySelector('button[aria-label="测试甲提成来源"]')?.textContent).toBe("100.00"); expect(host.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("900.29");
  });
  it("requires legacy explicit conversion and shows full uncounted conditions including procurement rules", async () => {
    props.workspace = workspace([entry("legacy", 1)]); const data = sources(); data.items.push({ ...snapshot(0, 20), kind: "procurement", amountCents: null, policyVersion: null, party: "真实采购供应商", paid: false, shipped: false, ruleReady: false, reason: "采购规则待设定" }); sourceRpc.query.mockResolvedValue(data);
    await render(); await month("12"); expect(host.querySelector('button[aria-label="测试甲提成来源"]')?.textContent).toBe("100.00"); expect(host.querySelector('[data-payroll-dirty="true"]')).toBeNull();
    await labeledClick("测试甲提成来源"); expect(document.body.textContent).toContain("真实订单客户"); expect(document.body.textContent).toContain("真实采购供应商"); expect(document.body.textContent).toContain("待设规则"); expect(document.body.textContent).toContain("未计入");
    await click("应用关联提成"); expect(host.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("900.29"); await click("批量保存", false);
    expect(props.send).toHaveBeenCalledWith({ type: "payroll.save", rows: [{ id: "legacy", data: expect.objectContaining({ grossCents: 110029, commissionCents: 20000, payrollCommissionSources: [snapshot()] }) }] });
  });
  it("auto-reconciles linked drafts as unsaved and rejects rectangular paste into linked commission", async () => {
    const linked = entry("linked", 1); linked.data.payrollCommissionSources = [snapshot(10000)]; props.workspace = workspace([linked]); sourceRpc.query.mockResolvedValue(sources()); await render(); await month("12");
    expect(host.querySelector('[data-payroll-dirty="true"]')).not.toBeNull(); expect(host.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("900.29"); expect(linked.workflow.status).toBe("draft");
    await pasteAtGross("1500\t999\t10\t20"); expect(host.textContent).toContain("关联提成为只读"); expect(host.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("900.29");
    await labeledClick("测试甲提成来源"); expect(document.querySelector('input[aria-label="测试甲其中提成"]')).toBeNull(); await click("关闭");
    await click("批量保存", false); expect(props.send).toHaveBeenCalledWith({ type: "payroll.save", rows: [{ id: "linked", data: expect.objectContaining({ commissionCents: 20000, grossCents: 110029, payrollCommissionSources: [snapshot()] }) }] });
  });
  it("does not auto-dirty confirmed linked rows on view, and allows direct edits while preserving all fields", async () => {
    const confirmed = entry("confirmed", 1, "confirmed"); confirmed.data.payrollCommissionSources = [snapshot(10000)]; confirmed.data.payrollOtherItems = [{ id: "expense-1", kind: "reimbursement", label: "交通费", amountCents: 500, note: "保留凭证" }]; confirmed.data.payrollNote = "已确认备注"; confirmed.data.amountCents! += 500;
    props.workspace = workspace([confirmed]); sourceRpc.query.mockResolvedValue(sources()); await render(); await month("12");
    expect(host.querySelector('[data-payroll-dirty="true"]')).toBeNull(); expect(host.querySelector('button[aria-label="测试甲提成来源"]')?.textContent).toBe("100.00");
    await fill("测试甲工资备注", "直接更新备注"); await click("批量保存", false);
    expect(props.send).toHaveBeenCalledWith({ type: "payroll.save", rows: [{ id: "confirmed", data: expect.objectContaining({ commissionCents: 10000, payrollCommissionSources: [snapshot(10000)], payrollOtherItems: confirmed.data.payrollOtherItems, payrollNote: "直接更新备注" }) }] });
  });
  it("aborts source loading on row removal and ignores a late response after unmount", async () => {
    const pending = deferred<FinancePayrollSources>(); sourceRpc.query.mockReturnValue(pending.promise); await render(); await month("12"); await click("新增员工工资"); const signal = sourceRpc.query.mock.calls[0][1].signal; await click("移除"); expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve(sources())); expect(host.querySelectorAll('[data-payroll-row]')).toHaveLength(0); expect(props.send).not.toHaveBeenCalled();
  });
  it("keeps this row's claimed sources but excludes another payroll's claimed order", async () => {
    const linked = entry("linked", 1); linked.data.payrollCommissionSources = [snapshot(10000)]; props.workspace = workspace([linked]);
    const data = sources(1, 10000); data.totalCents = 0; data.items[0].claimed = true; data.items.push({ ...snapshot(9000, 99), party: "其他工资已关联", paid: true, shipped: true, ruleReady: true, claimed: true, reason: "ready" }); sourceRpc.query.mockResolvedValue(data);
    await render(); await month("12"); expect(host.querySelector('button[aria-label="测试甲提成来源"]')?.textContent).toBe("100.00"); expect(host.querySelector('[data-payroll-dirty="true"]')).toBeNull();
    await labeledClick("测试甲提成来源"); expect(document.body.textContent).toContain("已关联其他工资"); expect(document.body.textContent).toContain("合计 ¥100.00");
  });
  it("translates source reason codes instead of exposing backend codes", async () => {
    props.workspace = workspace([entry("legacy", 1)]); const data = sources(); data.totalCents = 0; data.items[0] = { ...data.items[0], amountCents: null, ruleReady: false, reason: "missing_cost_evidence" }; data.items.push({ ...snapshot(0, 30), kind: "procurement", party: "供应商", paid: false, shipped: false, ruleReady: false, amountCents: null, policyVersion: null, reason: "procurement_policy_pending" }); sourceRpc.query.mockResolvedValue(data);
    await render(); await month("12"); await labeledClick("测试甲提成来源"); expect(document.body.textContent).toContain("缺少成本凭据"); expect(document.body.textContent).toContain("采购提成规则待设定"); expect(document.body.textContent).not.toContain("missing_cost_evidence"); expect(document.body.textContent).not.toContain("procurement_policy_pending");
  });
  it("supports attendance days prorating, default monthly expected days fill, and blocks actual > expected", async () => {
    props.workspace = workspace([entry("draft", 1)]);
    vi.mocked(props.send).mockResolvedValue(true);
    await render(); await month("12");
    await fill("本月应出勤天数", "21");
    await click("填充全表");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="测试甲应出勤天数"]')!.value).toBe("21");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="测试甲实际出勤天数"]')!.value).toBe("21");
    await fill("测试甲固定工资", "6000");
    await fill("测试甲实际出勤天数", "22");
    await click("批量保存", false);
    expect(host.textContent).toContain("实际出勤天数不能超过应出勤天数");
    expect(props.send).not.toHaveBeenCalled();
    await fill("测试甲实际出勤天数", "20.5");
    expect(host.textContent).toContain("折算 ¥5,857.14");
    await click("批量保存", false);
    expect(props.send).toHaveBeenCalledWith({
      type: "payroll.save",
      rows: [{
        id: "draft",
        data: expect.objectContaining({
          baseFixedSalaryCents: 600000,
          expectedWorkDaysHundredths: 2100,
          actualWorkDaysHundredths: 2050,
          grossCents: 595714,
          commissionCents: 10000,
        }),
      }],
    });
  });
});
