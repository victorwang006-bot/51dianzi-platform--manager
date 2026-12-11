// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { FinanceEquityMeta, FinanceEquityMine, FinanceEquityMutation, FinanceEquityWorkspace, FinanceProfit } from "@shared/financeEquity";

const state = vi.hoisted(() => ({
  user: { id: 101, role: "admin", username: "synthetic-native-a", openId: "local:101", hasNativeAdminAccount: true },
  refresh: vi.fn(), success: vi.fn(),
  rpc: { meta: { query: vi.fn() }, workspace: { query: vi.fn() }, mine: { query: vi.fn() }, mutate: { mutate: vi.fn() }, grant: { mutate: vi.fn() } },
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: state.user, loading: false, error: null, refresh: state.refresh }) }));
vi.mock("@/lib/trpc", () => ({ trpc: { useUtils: () => ({ client: { financeEquity: state.rpc } }) } }));
vi.mock("@/components/DashboardLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => createElement("div", null, children) }));
vi.mock("sonner", () => ({ toast: { success: state.success } }));
import OperationsFinance from "../pages/OperationsFinance";
import ProfileEquityPanel from "../pages/ProfileEquityPanel";
import GrantsPanel from "./GrantsPanel";
const zeroProfit: FinanceProfit = { income: 0, salesCost: 0, payroll: 0, expense: 0, incomeTax: 0, otherIncome: 0, otherExpense: 0, profitShare: 0, netProfitCents: 0, distributionBaseCents: 0, poolCents: 0 };
function meta(read = false): FinanceEquityMeta { return { companyId: "51dianzi-platform", companyName: "合成测试账套", actorId: state.user.id, canRead: read, canWrite: read, canReview: read, isSuper: false, ...(read ? { employees: [{ id: 101, name: "测试员工甲", status: "active" }, { id: 202, name: "测试员工乙", status: "active" }] } : {}) }; }
function workspace(year = 2026): FinanceEquityWorkspace {
  return { companyId: "51dianzi-platform", year, revision: 7, store: { years: [], templates: [], entries: [{ id: "synthetic-entry-1", version: 1, data: { kind: "income", period: `${year}-01`, amountCents: 12300, paidCents: 10000, paidDate: `${year}-01-02`, sourceKey: "SYNTHETIC-SOURCE", description: "合成收入测试单据", proof: "合成归档凭证" }, workflow: { status: "draft", createdBy: 101, lastEditedBy: 101, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" } }] }, equity: { year, performanceRecords: [], allocationRecords: [], payments: [] }, profit: { ...zeroProfit, income: 987600, netProfitCents: 444400 }, totals: { ...zeroProfit }, cashInCents: 111100, cashOutCents: 222200, monthly: [{ month: 1, period: `${year}-01`, profit: { ...zeroProfit }, cashInCents: 0, cashOutCents: 0 }] };
}
function mine(year = 2026, actorId = 101): FinanceEquityMine {
  return { year, actorId, payroll: [{ id: "synthetic-pay-1", period: `${year}-01`, grossCents: 100000, commissionCents: 20000, taxCents: 10000, personalDeductionsCents: 5000, netCents: 85000, status: "confirmed" }], allocations: [], payments: [], pending: true };
}
let root: Root; let host: HTMLDivElement; let client: QueryClient;
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); }
async function render(element: React.ReactElement = createElement(OperationsFinance)) { await act(async () => root.render(createElement(QueryClientProvider, { client }, element))); await settle(); }
function text() { return document.body.textContent ?? ""; }
function button(label: string, parent: ParentNode = document.body) { const item = Array.from(parent.querySelectorAll("button")).find(item => item.textContent === label); if (!item) throw new Error(`BUTTON_NOT_FOUND:${label}`); return item; }
async function click(label: string) { await act(async () => button(label).click()); await settle(); }
async function fill(id: string, value: string) { const input = document.getElementById(id); if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) throw new Error(`INPUT_NOT_FOUND:${id}`); const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); }); }
async function submit(id: string) { const form = document.getElementById(id)?.closest("form"); if (!form) throw new Error("FORM_NOT_FOUND"); await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); await settle(); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { resolve, promise }; }
beforeEach(() => {
  vi.resetAllMocks(); Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  state.user = { id: 101, role: "admin", username: "synthetic-native-a", openId: "local:101", hasNativeAdminAccount: true };
  state.rpc.meta.query.mockImplementation(async () => meta(false));
  state.rpc.workspace.query.mockImplementation(async (input: { year: number }) => workspace(input.year));
  state.rpc.mine.query.mockImplementation(async (input: { year: number }) => mine(input.year, state.user.id));
  state.rpc.mutate.mutate.mockImplementation(async (input: FinanceEquityMutation) => ({ ...workspace(input.year), revision: 8 }));
  state.refresh.mockResolvedValue({ data: state.user, error: null });
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.restoreAllMocks(); });

describe("finance native real-RPC frontend", () => {
  it("ordinary native staff only query mine and never show company figures or employee lists", async () => {
    await render();
    expect(state.rpc.mine.query).toHaveBeenCalledOnce(); expect(state.rpc.workspace.query).not.toHaveBeenCalled();
    expect(text()).toContain("本人已确认工资"); expect(text()).toContain("850.00"); expect(text()).not.toContain("650.00");
    expect(host.querySelector('[role="tablist"]')).toBeNull(); expect(text()).not.toMatch(/利润统计|收入采购成本|测试员工乙|权益管理|年度权益管理/);
    expect(state.rpc.mine.query.mock.calls[0][0]).toEqual({ year: Number((document.getElementById("fc-year") as HTMLInputElement).value) });
  });
  it("virtual OAuth users never mount financial RPCs", async () => {
    state.user.hasNativeAdminAccount = false; await render();
    expect(state.rpc.meta.query).not.toHaveBeenCalled(); expect(state.rpc.mine.query).not.toHaveBeenCalled(); expect(state.rpc.workspace.query).not.toHaveBeenCalled();
    expect(text()).toContain("原生后台账号");
  });
  it("authorized handlers render server-only totals, four financial tabs and internal equity management", async () => {
    state.rpc.meta.query.mockImplementation(async () => meta(true)); await render();
    expect(state.rpc.workspace.query).toHaveBeenCalledOnce(); expect(state.rpc.mine.query).not.toHaveBeenCalled();
    expect(text()).toContain("9,876.00"); expect(text()).toContain("4,444.00"); expect(text()).toContain("待核定");
    expect(host.querySelector("h1")).toBeNull();
    expect(host.querySelector(".fc-top-bar .fc-tabs")).not.toBeNull();
    expect(host.querySelector(".fc-top-bar #fc-year")).not.toBeNull();
    expect(host.querySelector("tfoot")?.textContent).toContain("年度合计");
    const headings = Array.from(host.querySelectorAll("h2")).map(item => item.textContent);
    expect(headings.indexOf("年度利润统计")).toBe(0);
    expect(headings.indexOf("月度统计")).toBe(1);
    expect(text()).not.toContain("年度核定与更正版本");
    expect(text()).not.toContain("财务独立经办 / 复核委派");
    expect(text()).not.toContain("利润仅展示服务端已复核且来源未变化的年度快照");
    expect(text()).not.toContain("以下为服务端实时汇总，尚未代表年度核定");
    expect(text()).not.toContain("尚无真实年度核定，不展示假利润或分配数字");
    expect(text()).toContain("采购成本");
    expect(text()).not.toContain("销售成本");
    expect(Array.from(host.querySelectorAll('[role="tab"]')).slice(0, 4).map(item => item.textContent)).toEqual(["利润统计", "收入采购成本", "费用记录", "工资记录"]);
    await click("权益管理"); expect(text()).toContain("年度权益管理"); expect(text()).toContain("参与总业绩");
    expect(host.querySelector('a[href="/profile/equity/manage"]')).toBeNull();
    await click("本人工资"); expect(state.rpc.mine.query).toHaveBeenCalledOnce(); expect(text()).toContain("850.00");
  });
  it("sends contract-complete entry drafts with integer cents and optimistic revision", async () => {
    state.rpc.meta.query.mockImplementation(async () => meta(true)); await render(); await click("收入采购成本"); await click("新增单据");
    await fill("fc-entry-amount", "10.29"); await fill("fc-entry-source", "SYNTHETIC-NEW"); await fill("fc-entry-description", "合成测试新增说明"); await fill("fc-entry-proof", "合成凭证编号");
    await submit("fc-entry-amount");
    expect(state.rpc.mutate.mutate).toHaveBeenCalledOnce();
    const sent = state.rpc.mutate.mutate.mock.calls[0][0];
    expect(sent).toMatchObject({ year: 2026, expectedRevision: 7, action: { type: "entry.save", data: { amountCents: 1029, paidCents: 0, sourceKey: "SYNTHETIC-NEW", proof: "合成凭证编号" } } });
    expect(sent.requestId).toMatch(/^[A-Za-z0-9_-]{16,64}$/); expect(state.success).toHaveBeenCalledOnce();
  });
  it("sends submit and independent review/return actions, no frontend confirmation arithmetic", async () => {
    state.rpc.meta.query.mockImplementation(async () => meta(true));
    state.rpc.mutate.mutate.mockImplementation(async (input: FinanceEquityMutation) => {
      const next = workspace(input.year); next.revision = 8; next.store.entries[0].workflow.status = "review"; return next;
    });
    await render(); await click("收入采购成本"); await click("提交复核");
    expect(state.rpc.mutate.mutate.mock.calls[0][0].action).toEqual({ type: "entry.submit", id: "synthetic-entry-1" });
    await click("退回"); await fill("fc-return-reason", "合成测试凭证需补充"); await submit("fc-return-reason");
    expect(state.rpc.mutate.mutate.mock.calls[1][0]).toMatchObject({ expectedRevision: 8, action: { type: "entry.return", id: "synthetic-entry-1", reason: "合成测试凭证需补充" } });
  });
  it("clears company records after read permission is revoked and switches to mine", async () => {
    state.rpc.meta.query.mockImplementation(async () => meta(true)); await render(); expect(text()).toContain("9,876.00");
    state.rpc.meta.query.mockImplementation(async () => meta(false)); await click("刷新");
    expect(text()).not.toContain("9,876.00"); expect(host.querySelector('[role="tablist"]')).toBeNull(); expect(text()).toContain("本人已确认工资");
  });
  it("requires all seven evidence/tax checks and sends a complete server year.save draft", async () => {
    state.rpc.meta.query.mockImplementation(async () => meta(true)); await render(); await click("年度核对与核定");
    await submit("fc-check-income-description"); expect(state.rpc.mutate.mutate).not.toHaveBeenCalled();
    for (const key of ["income", "salesCost", "payroll", "expense", "tax", "cash", "profitShare"]) {
      const checkbox = document.getElementById(`fc-check-${key}-description`)?.closest("section")?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      if (!checkbox) throw new Error("CHECK_NOT_FOUND"); await act(async () => checkbox.click());
      await fill(`fc-check-${key}-description`, `${key}合成核对说明`); await fill(`fc-check-${key}-proof`, `${key}合成凭证编号`); await fill(`fc-check-${key}-tax`, `${key}无额外税费影响，已核实`);
    }
    await submit("fc-check-income-description");
    const action = state.rpc.mutate.mutate.mock.calls[0][0].action;
    expect(action.type).toBe("year.save"); expect(action.data.checks).toEqual({ income: true, salesCost: true, payroll: true, expense: true, tax: true, cash: true, profitShare: true });
    expect(action.data.description).toContain("profitShare合成核对说明"); expect(action.data.proof).toContain("cash合成凭证编号"); expect(action.data.taxNote).toContain("payroll无额外税费影响");
  });
  it("saves real expense templates and generates monthly drafts using only contract actions", async () => {
    state.rpc.meta.query.mockImplementation(async () => meta(true)); await render(); await click("费用记录"); await click("新增模板");
    await fill("fc-template-name", "合成房租模板"); await fill("fc-entry-amount", "123.45"); await fill("fc-entry-source", "SYNTHETIC-TEMPLATE"); await fill("fc-entry-description", "合成月度房租依据"); await fill("fc-entry-proof", "合成租赁凭证"); await submit("fc-entry-amount");
    expect(state.rpc.mutate.mutate.mock.calls[0][0].action).toMatchObject({ type: "template.save", name: "合成房租模板", active: true, entry: { kind: "expense", amountCents: 12345, paidCents: 0 } });
  });
  it("super-only delegation uses grantsRevision and never writes legacy RBAC", async () => {
    const onGrant = vi.fn().mockResolvedValue(true);
    await render(createElement(GrantsPanel, { meta: { ...meta(true), isSuper: true, grants: [], grantsRevision: 17 }, busy: false, grant: onGrant }));
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="委派真实员工"]'); if (!select) throw new Error("GRANT_SELECT_NOT_FOUND");
    await act(async () => { select.value = "202"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    const checkbox = Array.from(host.querySelectorAll("label")).find(item => item.textContent === "财务经办")?.querySelector("input"); if (!checkbox) throw new Error("GRANT_CHECK_NOT_FOUND"); await act(async () => checkbox.click()); await click("保存独立委派");
    expect(onGrant).toHaveBeenCalledWith(202, true, false); expect(state.rpc.mutate.mutate).not.toHaveBeenCalled();
  });
  it("reuses an identical failed write request ID and blocks synchronous duplicate submits", async () => {
    state.rpc.meta.query.mockImplementation(async () => meta(true)); state.rpc.mutate.mutate.mockRejectedValueOnce(new Error("合成网络异常")); await render(); await click("收入采购成本"); await click("提交复核");
    const first = state.rpc.mutate.mutate.mock.calls[0][0]; await click("提交复核"); expect(state.rpc.mutate.mutate.mock.calls[1][0].requestId).toBe(first.requestId);
  });
  it("displays live business/mall/procurement autoSync breakdown and filters auto-synced entries", async () => {
    state.rpc.meta.query.mockImplementation(async () => meta(true));
    state.rpc.workspace.query.mockImplementation(async (input: { year: number }) => ({
      ...workspace(input.year),
      profit: { ...zeroProfit, income: 50731703, salesCost: 58517100, netProfitCents: -7785397 },
      autoSync: {
        businessOrderCents: 45963750, businessOrderCount: 5,
        mallOrderCents: 4767953, mallOrderCount: 14,
        procurementCents: 58517100, procurementCount: 9,
        businessCashInCents: 45553750, mallCashInCents: 4767953, procurementCashOutCents: 58017100,
        inventoryValueCents: 21802050,
        regularInventoryCents: 21402050,
        inTransitInventoryCents: 0,
        packageResidualCents: 400000,
        packagePoolCount: 1,
        syncedAt: "2026-12-11T13:00:00.000Z",
      },
      autoEntries: [
        { id: "auto:biz:4", source: "business_order", kind: "income", period: "2026-11", orderNo: "XS20261118-4", counterparty: "客户甲", description: "业务订单 · 客户甲", status: "已确认", amountCents: 7070000, paidCents: 6660000, paidDate: "2026-11-18" },
        { id: "auto:inb:90050", source: "procurement_inbound", kind: "salesCost", period: "2026-11", orderNo: "RK202611190001", counterparty: "供应商A", description: "供应商A · MCU", status: "已入库", amountCents: 16628000, paidCents: 16128000, paidDate: "2026-11-19" },
      ],
    }));
    await render();
    expect(text()).toContain("507,317.03");
    expect(text()).toContain("585,171.00");
    expect(text()).toContain("业务 459,637.50 · 商城 47,679.53");
    expect(text()).toContain("采购入库 9 单");
    expect(text()).toContain("存货价值（元）");
    expect(text()).toContain("218,020.50");
    expect(text()).toContain("现货 214,020.50 · 打包残值 4,000.00");
    expect(host.querySelector(".fc-grid--4")).not.toBeNull();
    expect(text()).not.toContain("累计收入（元）");
    expect(text()).not.toContain("累计净利润（元）");
    await click("收入采购成本");
    expect(text()).toContain("XS20261118-4");
    expect(text()).toContain("RK202611190001");
    await click("采购入库（1）");
    expect(text()).toContain("RK202611190001");
    expect(text()).not.toContain("XS20261118-4");
  });
  it("supports clicking monthly overview cells to submit signed delta adjustment with note, inspect summary, and restore system value", async () => {
    state.rpc.meta.query.mockImplementation(async () => meta(true));
    let currentWs: FinanceEquityWorkspace = {
      ...workspace(2026),
      monthly: Array.from({ length: 12 }, (_, i) => ({
        month: i + 1,
        period: `2026-${String(i + 1).padStart(2, "0")}`,
        profit: i === 8 ? { ...zeroProfit, salesCost: 14575000, netProfitCents: -14575000 } : { ...zeroProfit },
        cashInCents: 0,
        cashOutCents: 0,
        base: {
          income: 0,
          salesCost: i === 8 ? 14575000 : 0,
          payroll: 0,
          expense: 0,
          cashInCents: 0,
          cashOutCents: 0,
        },
      })),
    };
    state.rpc.workspace.query.mockImplementation(async () => currentWs);
    state.rpc.mutate.mutate.mockImplementation(async (input: { action: Record<string, unknown> }) => {
      if (input.action.type === "monthly.adjust") {
        currentWs = {
          ...currentWs,
          revision: currentWs.revision + 1,
          store: {
            ...currentWs.store,
            monthlyAdjustments: [
              {
                period: "2026-09",
                field: "salesCost",
                deltaCents: 425000,
                baseSnapshotCents: 14575000,
                note: String(input.action.note),
                updatedBy: 101,
                updatedAt: "2026-12-11T14:30:00.000Z",
                history: [
                  {
                    action: "adjust",
                    previousDeltaCents: 0,
                    deltaCents: 425000,
                    baseSnapshotCents: 14575000,
                    targetSnapshotCents: 15000000,
                    note: String(input.action.note),
                    actorId: 101,
                    at: "2026-12-11T14:30:00.000Z",
                  },
                ],
              },
            ],
          },
          monthly: currentWs.monthly.map(row =>
            row.period === "2026-09"
              ? { ...row, profit: { ...row.profit, salesCost: 15000000, netProfitCents: -15000000 } }
              : row
          ),
        };
      } else if (input.action.type === "monthly.clear") {
        currentWs = {
          ...currentWs,
          revision: currentWs.revision + 1,
          store: {
            ...currentWs.store,
            monthlyAdjustments: [
              {
                period: "2026-09",
                field: "salesCost",
                deltaCents: 0,
                baseSnapshotCents: 14575000,
                note: "恢复系统值",
                updatedBy: 101,
                updatedAt: "2026-12-11T14:35:00.000Z",
              },
            ],
          },
          monthly: currentWs.monthly.map(row =>
            row.period === "2026-09"
              ? { ...row, profit: { ...row.profit, salesCost: 14575000, netProfitCents: -14575000 } }
              : row
          ),
        };
      }
      return currentWs;
    });

    await render();
    expect(text()).not.toContain("已调");
    const cell = host.querySelector('[data-adjust-cell="2026-09:salesCost"]') as HTMLElement | null;
    expect(cell).not.toBeNull();
    await act(async () => cell!.click());
    await settle();
    expect(text()).toContain("2026-09 · 采购成本");
    expect(text()).toContain("系统值 145,750.00 元");
    await fill("fc-adj-amount", "150000.00");
    expect(text()).toContain("+4,250.00");
    await fill("fc-adj-note", "补录9月线下现金采购");
    await submit("fc-adj-amount");

    expect(state.rpc.mutate.mutate).toHaveBeenCalledTimes(1);
    expect(state.rpc.mutate.mutate.mock.calls[0][0].action).toEqual({
      type: "monthly.adjust",
      period: "2026-09",
      field: "salesCost",
      deltaCents: 425000,
      baseSnapshotCents: 14575000,
      note: "补录9月线下现金采购",
    });
    expect(text()).toContain("已调 1 项");
    expect(host.querySelector('[data-adjust-cell="2026-09:salesCost"] .fc-adj-dot')).not.toBeNull();
    expect(host.querySelector('[data-adjust-cell="2026-09:salesCost"]')?.getAttribute("title")).toContain("补录9月线下现金采购");

    await click("已调 1 项");
    expect(text()).toContain("手工调整记录（1 项）");
    expect(text()).toContain("补录9月线下现金采购");
    await click("修改");
    expect(text()).toContain("恢复系统值");
    await click("恢复系统值");

    expect(state.rpc.mutate.mutate).toHaveBeenCalledTimes(2);
    expect(state.rpc.mutate.mutate.mock.calls[1][0].action).toEqual({
      type: "monthly.clear",
      period: "2026-09",
      field: "salesCost",
    });
    expect(text()).not.toContain("已调 1 项");
  });
  it("drops late old-session workspace responses and cached old-identity data", async () => {
    const pending = deferred<FinanceEquityWorkspace>(); state.rpc.meta.query.mockImplementation(async () => meta(true)); state.rpc.workspace.query.mockReturnValueOnce(pending.promise);
    await render(); const signal = state.rpc.workspace.query.mock.calls[0][1].signal;
    state.user = { ...state.user, id: 202, username: "synthetic-native-b", openId: "local:202" }; await render();
    await act(async () => pending.resolve({ ...workspace(), profit: { ...zeroProfit, income: 99999999 } })); await settle();
    expect(signal.aborted).toBe(true); expect(text()).not.toContain("999,999.99");
    expect(JSON.stringify(client.getQueryCache().getAll().map(query => query.queryKey))).not.toContain("synthetic-native-a");
  });
});

describe("profile mine-only equity selection fence", () => {
  function panel(prefix: readonly unknown[] = ["personal-center-self", "synthetic-a", 0], isCurrent: () => boolean = () => true, nativeAccount = true, actorId = 101) { return createElement(ProfileEquityPanel, { prefix, isCurrent, nativeAccount, actorId }); }
  function allocation(stale = false, allocationId = "SYNTHETIC-ALLOCATION"): FinanceEquityMine["allocations"][number] {
    return { allocationId, version: 2, financialVersion: 3, performanceVersion: 4, performanceCents: 12300, sharePercent: "12.345678", evidence: "本人合成业绩依据", grossCents: 45600, stale };
  }
  it("queries only mine with AbortSignal and shows no company denominator, pool or other persons", async () => {
    state.rpc.mine.query.mockImplementation(async (input: { year: number }) => ({ ...mine(input.year), allocations: [{ allocationId: "SYNTHETIC-ALLOCATION", version: 2, financialVersion: 3, performanceVersion: 4, performanceCents: 12300, sharePercent: "12.345678", evidence: "本人合成业绩依据", grossCents: 45600, stale: false }], pending: false, poolCents: 99999999, totalPerformance: 99999999 }));
    await render(panel());
    expect(state.rpc.mine.query).toHaveBeenCalledOnce(); expect(state.rpc.mine.query.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(state.rpc.meta.query).not.toHaveBeenCalled(); expect(state.rpc.workspace.query).not.toHaveBeenCalled();
    expect(text()).toContain("123.00"); expect(text()).toContain("12.345678%"); expect(text()).toContain("456.00"); expect(text()).not.toMatch(/999,999.99|参与总业绩|权益池|公司总基数|测试员工乙/);
    expect(text()).toContain("以下为服务端核定的本人权益，核定不等于已付款。"); expect(text()).not.toContain("尚无有效本人权益核定"); expect(text()).not.toContain("发放待复核");
    const query = client.getQueryCache().getAll()[0]; expect(query.gcTime).toBe(0);
  });
  it.each([false, true])("shows no valid determination for empty allocations regardless of pending=%s", async pending => {
    state.rpc.mine.query.mockImplementation(async (input: { year: number }) => ({ ...mine(input.year), pending }));
    await render(panel()); expect(text()).toContain("本年度尚无有效本人权益核定"); expect(text()).not.toContain("0.00"); expect(text()).not.toContain("发放待复核");
  });
  it.each([false, true])("shows no valid determination for all-stale allocations regardless of pending=%s", async pending => {
    state.rpc.mine.query.mockImplementation(async (input: { year: number }) => ({ ...mine(input.year), allocations: [allocation(true), allocation(true, "SYNTHETIC-STALE-2")], pending }));
    await render(panel()); expect(text()).toContain("本年度尚无有效本人权益核定"); expect(text()).toContain("来源变化，待更正核定"); expect(text()).toContain("456.00"); expect(text()).not.toContain("发放待复核");
  });
  it.each([false, true])("keeps an effective determination visible with a review payment, mixed stale=%s", async mixedStale => {
    state.rpc.mine.query.mockImplementation(async (input: { year: number }) => ({ ...mine(input.year), allocations: [allocation(), ...(mixedStale ? [allocation(true, "SYNTHETIC-STALE")] : [])], pending: true,
      payments: [{ id: "SYNTHETIC-REVIEW-PAYMENT", allocationId: "SYNTHETIC-ALLOCATION", paidDate: `${input.year}-01-02`, grossCents: 45600, taxCents: 100, netCents: 45500, status: "review" }] }));
    await render(panel()); expect(text()).toContain("发放待复核"); expect(text()).toContain("已有本人权益核定仍有效"); expect(text()).toContain("已核定"); expect(text()).toContain("456.00"); expect(text()).toContain("待复核付款"); expect(text()).not.toContain("尚无有效本人权益核定"); expect(text()).not.toContain("455.00");
  });
  it("does not query for virtual identities", async () => { await render(panel(undefined, undefined, false)); expect(state.rpc.mine.query).not.toHaveBeenCalled(); });
  it("rejects a response for another subject", async () => { state.rpc.mine.query.mockImplementation(async (input: { year: number }) => ({ ...mine(input.year, 202), allocations: [] })); await render(panel()); expect(text()).toContain("主体或年度不匹配"); });
  it("year switching synchronously aborts previous data and returning to the old year cannot revive it", async () => {
    const pending = deferred<FinanceEquityMine>(); state.rpc.mine.query.mockReturnValueOnce(pending.promise); await render(panel());
    const first = state.rpc.mine.query.mock.calls[0]; await fill("pc-equity-year", "2025"); await settle(); await fill("pc-equity-year", "2026"); await settle();
    await act(async () => pending.resolve({ ...mine(first[0].year), allocations: [{ allocationId: "OLD", version: 1, financialVersion: 1, performanceVersion: 1, performanceCents: 99999999, sharePercent: "99.9", evidence: "旧年不可复活", grossCents: 99999999, stale: false }], pending: false })); await settle();
    expect(first[1].signal.aborted).toBe(true); expect(state.rpc.mine.query).toHaveBeenCalledTimes(3); expect(text()).not.toContain("999,999.99"); expect(text()).not.toContain("旧年不可复活");
  });
  it("unmount cancels and removes the original personal prefix immediately", async () => {
    const pending = deferred<FinanceEquityMine>(); state.rpc.mine.query.mockReturnValueOnce(pending.promise); await render(panel()); const signal = state.rpc.mine.query.mock.calls[0][1].signal;
    await render(createElement("div")); expect(signal.aborted).toBe(true); expect(client.getQueryCache().getAll()).toHaveLength(0);
    await act(async () => pending.resolve(mine())); await settle(); expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
});
