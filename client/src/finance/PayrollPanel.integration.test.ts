// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { FinanceEquityWorkspace, FinanceProfit } from "@shared/financeEquity";
const state = vi.hoisted(() => ({ meta: vi.fn(), workspace: vi.fn(), mutate: vi.fn() }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 1, role: "admin", username: "payroll-test", openId: "local:1", hasNativeAdminAccount: true }, loading: false, error: null, refresh: vi.fn() }) }));
vi.mock("@/lib/trpc", () => ({ trpc: { useUtils: () => ({ client: { financeEquity: { meta: { query: state.meta }, workspace: { query: state.workspace }, mutate: { mutate: state.mutate } } } }) } }));
vi.mock("@/components/DashboardLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => createElement("div", null, children) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
import OperationsFinance from "../pages/OperationsFinance";
const zero: FinanceProfit = { income: 0, salesCost: 0, payroll: 0, expense: 0, incomeTax: 0, otherIncome: 0, otherExpense: 0, profitShare: 0, netProfitCents: 0, distributionBaseCents: 0, poolCents: 0 };
function workspace(year: number): FinanceEquityWorkspace { return { companyId: "51dianzi-platform", year, revision: 7, store: { entries: [], years: [], templates: [] }, equity: { year, performanceRecords: [], allocationRecords: [], payments: [] }, profit: zero, totals: zero, cashInCents: 0, cashOutCents: 0, monthly: [] }; }
let root: Root; let host: HTMLDivElement; let client: QueryClient;
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); }
async function click(label: string, starts = false) { const found = Array.from(document.querySelectorAll("button")).find(button => starts ? button.textContent?.startsWith(label) : button.textContent === label); if (!found) throw new Error(label); await act(async () => found.click()); await settle(); }
async function fill(input: HTMLInputElement, value: string) { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); }); await settle(); }
beforeEach(async () => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks();
  state.meta.mockResolvedValue({ companyId: "51dianzi-platform", companyName: "测试账套", actorId: 1, canRead: true, canWrite: true, canReview: true, isSuper: false, employees: [{ id: 1, name: "测试甲", status: "active" }] });
  state.workspace.mockImplementation(async ({ year }: { year: number }) => workspace(year)); state.mutate.mockImplementation(async ({ year }: { year: number }) => ({ ...workspace(year), revision: 8 }));
  vi.spyOn(window, "confirm").mockReturnValue(false); host = document.createElement("div"); document.body.append(host); root = createRoot(host); client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(OperationsFinance)))); await settle();
  await click("工资记录"); await click("新增员工工资"); await fill(document.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!, "1000.29");
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.restoreAllMocks(); });
it("guards payroll dirty on tabs, year changes and refresh without losing input", async () => {
  const year = document.getElementById("fc-year") as HTMLInputElement; const previousYear = year.value; const queries = state.workspace.mock.calls.length;
  await click("费用记录"); expect(document.querySelector('[data-payroll-dirty="true"]')).not.toBeNull();
  await fill(year, String(Number(previousYear) - 1)); expect(year.value).toBe(previousYear);
  await click("刷新"); expect(state.workspace.mock.calls.length).toBe(queries); expect(document.querySelector<HTMLInputElement>('input[aria-label="测试甲固定工资"]')!.value).toBe("1000.29");
  expect(window.confirm).toHaveBeenCalledTimes(3); expect(Array.from(host.querySelectorAll('[role="tab"]')).map(tab => tab.textContent)).toEqual(["利润统计", "费用记录", "工资记录", "权益管理"]);
  vi.mocked(window.confirm).mockReturnValue(true); await click("费用记录"); expect(document.querySelector('.fc-payroll')).toBeNull(); expect(host.textContent).toContain("费用记录");
});
it("sends payroll.save with parent revision/request ID and no generic list action", async () => {
  await click("批量保存", true); expect(state.mutate).toHaveBeenCalledOnce();
  expect(state.mutate.mock.calls[0][0]).toMatchObject({ expectedRevision: 7, requestId: expect.stringMatching(/^[A-Za-z0-9_-]{16,64}$/), action: { type: "payroll.save", rows: [{ data: { kind: "payroll", beneficiaryId: 1, grossCents: 100029, personalSocialInsuranceCents: 48072, amountCents: 100029, paidCents: 0 } }] } });
  expect(document.querySelector('[data-payroll-dirty="true"]')).toBeNull();
});
