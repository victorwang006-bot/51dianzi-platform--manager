import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  FINANCE_EQUITY_COMPANY_ID as COMPANY,
  FINANCE_EQUITY_COMPANY_NAME,
  MONEY_LIMIT,
  financeEquityMutationSchema,
  financeEquityGrantSchema,
  financeYearStateSchema,
  financeEntryInputSchema,
  financeYearSchema,
  financeEmployeeSchema,
  financeEquityActionSchema,
  financePayrollSourcesInputSchema,
  type FinancePayrollCommissionSource,
  type FinancePayrollSources,
  type FinanceEquityAction,
  type FinanceEquityGrantInput,
  type FinanceEquityMeta,
  type FinanceMyPayroll,
  type FinanceEquityMutation,
  type FinanceEquityWorkspace,
  type FinanceEquityMine,
  type FinanceYearState,
  type FinanceEntry,
  type FinanceEntryInput,
  type FinanceWorkflow,
  type FinanceProfit,
  type FinancePerformance,
  type FinanceAllocation,
  type FinanceEmployee,
  type FinanceEquityGrant,
  type FinanceCertification,
} from "../shared/financeEquity";
import {
  financeEquityYears,
  financeEquityGrants,
  financeEquityAudits,
} from "../drizzle/financeEquitySchema";
import {
  loadLiveFinanceAutoLedger,
  mergeFinanceAutoLedger,
} from "./financeEquityAutoSync";
import {
  loadFinancePayrollSources,
  type FinancePayrollSourceInput,
} from "./financePayrollSources";
import {
  assertCommissionSourcePeriod,
  previousCommissionPeriod,
} from "../shared/payrollCommissionPeriod";

export type FinanceDatabase = MySql2Database<Record<string, unknown>>;
export type FinanceDatabaseProvider = () =>
  | FinanceDatabase
  | null
  | Promise<FinanceDatabase | null>;
type Tx = Parameters<Parameters<FinanceDatabase["transaction"]>[0]>[0];
/** Only trusted server context may produce this proof, never RPC input. */
export interface FinanceActorSession {
  adminUserId: number;
  sessionVersion: number;
}
export interface FinanceActor {
  id: number;
  name: string;
  adminRole: string;
  status: string;
  sessionVersion: number;
}
export interface FinanceCapabilities {
  canRead: boolean;
  canWrite: boolean;
  canReview: boolean;
  isSuper: boolean;
}
function fail(
  message: string,
  code:
    | "BAD_REQUEST"
    | "FORBIDDEN"
    | "CONFLICT"
    | "NOT_FOUND"
    | "UNAUTHORIZED"
    | "INTERNAL_SERVER_ERROR" = "BAD_REQUEST"
): never {
  throw new TRPCError({ code, message });
}
export function financeCapabilities(
  role: string,
  grant?: FinanceEquityGrant
): FinanceCapabilities {
  const isSuper = role === "super_admin";
  // Legacy roles never delegate module access or revive explicitly revoked grants.
  const canWrite = isSuper || grant?.canWrite === true;
  const canReview = isSuper || grant?.canReview === true;
  return { isSuper, canWrite, canReview, canRead: canWrite || canReview };
}
export function canonicalFinanceJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map(canonicalFinanceJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalFinanceJson(v)}`)
    .join(",")}}`;
}
export function financeSnapshotHash(value: unknown): string {
  return createHash("sha256").update(canonicalFinanceJson(value)).digest("hex");
}
function clone<T>(value: T): T {
  return structuredClone(value);
}
function decodeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  if (Buffer.byteLength(value) > 8 * 1024 * 1024)
    fail("持久化JSON超过8MiB限度", "INTERNAL_SERVER_ERROR");
  try {
    return JSON.parse(value);
  } catch {
    return fail("持久化JSON无效", "INTERNAL_SERVER_ERROR");
  }
}
function money(value: bigint): number {
  if (value > BigInt(MONEY_LIMIT) || value < -BigInt(MONEY_LIMIT))
    fail("金额汇总超过安全限度");
  return Number(value);
}
export function emptyFinanceYear(year: number): FinanceYearState {
  financeYearSchema.parse(year);
  return {
    schemaVersion: 1,
    year,
    entries: [],
    templates: [],
    certifications: [],
    performanceRecords: [],
    allocationRecords: [],
    payments: [],
  };
}
export function calculateFinanceProfit(entries: FinanceEntry[]): FinanceProfit {
  const totals = {
    income: 0n,
    salesCost: 0n,
    payroll: 0n,
    expense: 0n,
    incomeTax: 0n,
    otherIncome: 0n,
    otherExpense: 0n,
    profitShare: 0n,
  };
  for (const entry of entries) {
    if (entry.workflow.status !== "confirmed" || entry.supersededBy) continue;
    const k = entry.data.kind;
    if (k in totals)
      totals[k as keyof typeof totals] += BigInt(entry.data.amountCents);
  }
  const p =
    totals.income -
    totals.salesCost -
    totals.payroll -
    totals.expense -
    totals.incomeTax +
    totals.otherIncome -
    totals.otherExpense -
    totals.profitShare;
  const base = p + totals.profitShare;
  const converted = Object.fromEntries(
    Object.entries(totals).map(([k, v]) => [k, money(v)])
  ) as Omit<
    FinanceProfit,
    "netProfitCents" | "distributionBaseCents" | "poolCents"
  >;
  return {
    ...converted,
    netProfitCents: money(p),
    distributionBaseCents: money(base),
    poolCents: money(base > 0n ? (base * 20n) / 100n : 0n),
  };
}
/** Exact largest-remainder allocation: ties go to ascending, stable AdminUser.id, never row order/name. */
export function allocateFinancePool(
  poolCents: number,
  performance: FinancePerformance
): { rows: FinanceAllocation["snapshot"]["rows"]; totalPerformance: number } {
  if (
    !Number.isSafeInteger(poolCents) ||
    poolCents < 0 ||
    poolCents > MONEY_LIMIT
  )
    fail("分配池金额非法");
  const rows = [...performance.input.rows].sort(
    (a, b) => a.adminUserId - b.adminUserId
  );
  const total = rows.reduce(
    (n, r) => n + (r.eligible ? BigInt(r.performance) : 0n),
    0n
  );
  const totalPerformance = money(total);
  if (poolCents > 0 && total === 0n) fail("参与业绩总额为零，不能分配正分享池");
  const pool = BigInt(poolCents);
  const portions = rows.map(r => {
    const numerator = r.eligible ? pool * BigInt(r.performance) : 0n;
    return {
      r,
      amount: total > 0n ? numerator / total : 0n,
      remainder: total > 0n ? numerator % total : 0n,
    };
  });
  let residual = pool - portions.reduce((n, p) => n + p.amount, 0n);
  const ranked = portions
    .filter(p => p.r.eligible && p.r.performance > 0)
    .sort((a, b) =>
      a.remainder === b.remainder
        ? a.r.adminUserId - b.r.adminUserId
        : a.remainder > b.remainder
          ? -1
          : 1
    );
  for (const p of ranked) {
    if (residual === 0n) break;
    p.amount += 1n;
    residual -= 1n;
  }
  if (residual !== 0n) fail("分币尾差未能闭合");
  const names = new Map(performance.roster.map(e => [e.id, e.name]));
  return {
    totalPerformance,
    rows: portions
      .map(p => ({
        ...p.r,
        evidence: undefined,
        name: names.get(p.r.adminUserId) ?? "",
        grossCents: money(p.amount),
      }))
      .map(({ evidence: _unused, ...r }) => r),
  };
}
function latest<T>(items: T[]): T | undefined {
  return items[items.length - 1];
}
function workflow(actorId: number, now: string): FinanceWorkflow {
  return {
    status: "draft",
    createdBy: actorId,
    lastEditedBy: actorId,
    createdAt: now,
    updatedAt: now,
  };
}
function editWorkflow(w: FinanceWorkflow, actorId: number, now: string): void {
  if (w.status !== "draft") fail("仅草稿可编辑", "CONFLICT");
  w.lastEditedBy = actorId;
  w.updatedAt = now;
}
function confirmPayrollWorkflow(
  existing: FinanceWorkflow | undefined,
  actorId: number,
  now: string
): FinanceWorkflow {
  return {
    status: "confirmed",
    createdBy: existing?.createdBy ?? actorId,
    lastEditedBy: actorId,
    submittedBy: actorId,
    reviewedBy: actorId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    submittedAt: now,
    reviewedAt: now,
  };
}
function submit(w: FinanceWorkflow, actorId: number, now: string): void {
  if (w.status !== "draft") fail("仅草稿可提交", "CONFLICT");
  w.status = "review";
  w.submittedBy = actorId;
  w.submittedAt = now;
  w.updatedAt = now;
  delete w.returnReason;
  delete w.reviewedBy;
  delete w.reviewedAt;
}
export function assertFinanceIndependentReview(
  w: FinanceWorkflow,
  actorId: number,
  beneficiaryId?: number
): void {
  void actorId;
  void beneficiaryId;
  if (w.status !== "review") fail("仅待审核可复核", "CONFLICT");
}
function review(
  w: FinanceWorkflow,
  actorId: number,
  now: string,
  reason?: string,
  beneficiaryId?: number
): void {
  assertFinanceIndependentReview(w, actorId, beneficiaryId);
  w.status = reason ? "draft" : "confirmed";
  w.reviewedBy = actorId;
  w.reviewedAt = now;
  w.updatedAt = now;
  if (reason) w.returnReason = reason;
}
function validateWorkflow(w: FinanceWorkflow, beneficiaryId?: number): void {
  if (w.status !== "draft" && (w.submittedBy === undefined || !w.submittedAt))
    fail("持久化审批缺少提交元数据", "INTERNAL_SERVER_ERROR");
  if (w.status === "confirmed") {
    if (w.reviewedBy === undefined || !w.reviewedAt)
      fail("持久化审批缺少独立审核元数据", "INTERNAL_SERVER_ERROR");
    assertFinanceIndependentReview(
      { ...w, status: "review" },
      w.reviewedBy,
      beneficiaryId
    );
  }
}
function record<T extends { id: string }>(items: T[], id: string): T {
  return items.find(v => v.id === id) ?? fail("记录不存在", "NOT_FOUND");
}
function latestRecord<T extends { id: string }>(items: T[], id: string): T {
  const r = record(items, id);
  if (r !== latest(items))
    fail("只能操作当前版本，历史版本不可更改", "CONFLICT");
  return r;
}
function paymentLocked(state: FinanceYearState): boolean {
  return state.payments.some(
    p => p.workflow.status === "review" || p.workflow.status === "confirmed"
  );
}
function assertYearUnlocked(state: FinanceYearState): void {
  if (paymentLocked(state))
    fail("年度有待审核或已核定发放，财务来源与业绩/分配已锁定", "CONFLICT");
}
function invalidateFinance(state: FinanceYearState): void {
  assertYearUnlocked(state);
  if (latest(state.certifications)?.workflow.status === "review")
    fail("年度核定待审核期间财务单据被冻结", "CONFLICT");
  for (const r of state.certifications) r.stale = true;
  for (const r of state.allocationRecords) r.stale = true;
}
function validateEntryYear(
  data: FinanceEntryInput,
  year: number,
  employees: FinanceEmployee[]
): void {
  financeEntryInputSchema.parse(data);
  assertPayrollCommissionTotals(data);
  if (Number(data.period.slice(0, 4)) !== year)
    fail("归属period须属于当前账套年度（paidDate独立）");
  if (data.beneficiaryId && !employees.some(e => e.id === data.beneficiaryId))
    fail("工资受益人不是存在的真实后台员工");
}
function assertSourceUnique(
  state: FinanceYearState,
  sourceKey: string,
  excludeId?: string,
  replacesId?: string
): void {
  const excluded = new Set<string>();
  if (excludeId) excluded.add(excludeId);
  let cursor = replacesId;
  while (cursor) {
    excluded.add(cursor);
    cursor = state.entries.find(e => e.id === cursor)?.replacesId;
  }
  if (
    state.entries.some(
      e => e.data.sourceKey === sourceKey && !excluded.has(e.id)
    )
  )
    fail("单据来源重复，整批已拒绝", "CONFLICT");
}
interface EntryChange {
  data: FinanceEntryInput;
  /** 编辑时为自身；更正时为被更正的当前已审核版本。 */
  previous?: FinanceEntry;
}
function payrollKey(data: FinanceEntryInput): string | undefined {
  return data.kind === "payroll"
    ? `${data.beneficiaryId}:${data.period}`
    : undefined;
}
/** Only write-time checks: legacy duplicate rows must remain readable. */
function assertPayrollUnique(
  state: FinanceYearState,
  changes: EntryChange[],
  editedIds: Set<string> = new Set()
): void {
  const remaining = state.entries.filter(
    entry => !entry.supersededBy && !editedIds.has(entry.id)
  );
  for (const change of changes) {
    const key = payrollKey(change.data);
    if (!key) continue;
    // A pending correction deliberately coexists with its confirmed ancestors
    // until independent approval; it reserves the month but is not a new claim.
    const ancestors = new Set<string>();
    let cursor = change.previous;
    while (cursor && !ancestors.has(cursor.id)) {
      ancestors.add(cursor.id);
      const replacesId = cursor.replacesId;
      cursor = state.entries.find(entry => entry.id === replacesId);
    }
    for (const entry of remaining) {
      if (ancestors.has(entry.id) || payrollKey(entry.data) !== key) continue;
      // Grandfather an unchanged pre-existing conflict, never a new claim or
      // a move into an occupied month. This also permits correcting legacy rows.
      if (change.previous && payrollKey(change.previous.data) === key) continue;
      fail("同一员工同一月份工资记录重复，整批已拒绝", "CONFLICT");
    }
    for (const other of changes) {
      if (other === change || payrollKey(other.data) !== key) continue;
      if (
        change.previous &&
        other.previous &&
        payrollKey(change.previous.data) === key &&
        payrollKey(other.previous.data) === key
      )
        continue;
      fail("同一员工同一月份工资记录重复，整批已拒绝", "CONFLICT");
    }
  }
}
function assertPayrollEdit(entry: FinanceEntry, data: FinanceEntryInput): void {
  if (entry.supersededBy) fail("历史单据不可操作", "CONFLICT");
  if (entry.data.kind !== data.kind) fail("工资编辑不得更换单据种类");
  if (entry.replacesId && entry.data.beneficiaryId !== data.beneficiaryId)
    fail("工资更正草稿不得更换受益人");
  if (entry.data.sourceKey !== data.sourceKey)
    fail("工资编辑或更正不得更换来源标识", "CONFLICT");
  if (
    entry.data.personalSocialInsuranceCents !== undefined &&
    data.personalSocialInsuranceCents === undefined
  )
    fail(
      "工资包含个人社保，请刷新页面后再保存；清除个人社保须显式提交0",
      "CONFLICT"
    );
  for (const field of ["payrollOtherItems", "payrollNote", "payrollCommissionSources"] as const)
    if (entry.data[field] !== undefined && data[field] === undefined)
      fail("工资包含新明细，请刷新页面后再保存；清除明细或备注须显式提交空值", "CONFLICT");
}
/** Optional means optional: never materialise defaults into legacy JSON/request hashes. */
export function assertPayrollCommissionTotals(data: FinanceEntryInput): void {
  if (data.kind !== "payroll" || data.payrollCommissionSources === undefined) return;
  const sources = data.payrollCommissionSources;
  if (new Set(sources.map(s => s.key)).size !== sources.length)
    fail("工资订单提成来源重复，整批已拒绝", "CONFLICT");
  const total = sources.reduce((sum, s) => sum + BigInt(s.amountCents), 0n);
  if (total !== BigInt(data.commissionCents ?? 0))
    fail("工资提成必须等于所选订单来源合计，不能信任手工快照金额", "CONFLICT");
}
/** A pending correction reserves the union with its confirmed ancestors until
 * approval. Same-lineage snapshots are one claim, not two independent claims. */
export function financePayrollCommissionClaims(states: FinanceYearState[]): Map<string, string> {
  const claimed = new Map<string, string>();
  for (const state of states) {
    const byId = new Map(state.entries.map(e => [e.id, e]));
    for (const entry of state.entries) {
      if (entry.supersededBy || entry.data.kind !== "payroll") continue;
      let root = entry;
      const seen = new Set<string>();
      while (root.replacesId) {
        if (seen.has(root.id)) fail("工资更正链循环", "INTERNAL_SERVER_ERROR");
        seen.add(root.id);
        root = byId.get(root.replacesId) ?? fail("工资更正链缺失", "INTERNAL_SERVER_ERROR");
      }
      const owner = `${state.year}:${root.id}`;
      const sources = entry.data.payrollCommissionSources ?? [];
      if (new Set(sources.map(s => s.key)).size !== sources.length)
        fail("工资订单提成来源重复", "CONFLICT");
      for (const source of sources) {
        const existing = claimed.get(source.key);
        if (existing !== undefined && existing !== owner)
          fail("订单提成来源已被活动工资占用（含其他年度及待审核工资），整批已拒绝", "CONFLICT");
        claimed.set(source.key, owner);
      }
    }
  }
  return claimed;
}
function checkAllEntriesReviewed(state: FinanceYearState): void {
  if (state.entries.some(e => e.workflow.status !== "confirmed"))
    fail("年度全部单据须已审核，不能核定含草稿或待审单据的年度", "CONFLICT");
}
function certificationSnapshot(
  state: FinanceYearState
): FinanceCertification["snapshot"] {
  checkAllEntriesReviewed(state);
  return {
    year: state.year,
    entries: clone(state.entries),
    profit: calculateFinanceProfit(state.entries),
  };
}
function performanceSnapshot(r: FinancePerformance): unknown {
  return { input: r.input, roster: r.roster };
}
function assertRoster(
  inputRows: FinancePerformance["input"]["rows"],
  employees: FinanceEmployee[]
): void {
  const ids = inputRows.map(r => r.adminUserId);
  if (new Set(ids).size !== ids.length) fail("业绩名单员工重复");
  const expected = employees.map(e => e.id).sort((a, b) => a - b);
  if (
    canonicalFinanceJson([...ids].sort((a, b) => a - b)) !==
    canonicalFinanceJson(expected)
  )
    fail(
      "业绩名单必须覆盖全部真实后台员工（含历史账号），不参与者设置eligible=false并提供证据"
    );
  money(
    inputRows.reduce(
      (sum, r) => sum + (r.eligible ? BigInt(r.performance) : 0n),
      0n
    )
  );
}
function assertAllocationSources(
  state: FinanceYearState,
  allocation: FinanceAllocation
): void {
  const cert = record(state.certifications, allocation.certificationId);
  const perf = record(state.performanceRecords, allocation.performanceId);
  if (
    allocation.stale ||
    cert.stale ||
    perf.stale ||
    cert !== latest(state.certifications) ||
    perf !== latest(state.performanceRecords) ||
    cert.workflow.status !== "confirmed" ||
    perf.workflow.status !== "confirmed" ||
    cert.snapshotHash !== allocation.certificationHash ||
    perf.snapshotHash !== allocation.performanceHash
  )
    fail("旧权益已失效，须使用当前已审核财务/业绩重新生成并审核", "CONFLICT");
}
function assertPaymentCapacity(
  state: FinanceYearState,
  p: FinanceYearState["payments"][number]
): void {
  const allocation = record(state.allocationRecords, p.data.allocationId);
  assertAllocationSources(state, allocation);
  if (
    allocation !== latest(state.allocationRecords) ||
    allocation.workflow.status !== "confirmed"
  )
    fail("付款仅可引用当前已核定分配", "CONFLICT");
  const entitlement = allocation.snapshot.rows.find(
    r => r.adminUserId === p.data.adminUserId
  )?.grossCents;
  if (entitlement === undefined) fail("受益人不在核定分配名单中");
  const reserved = state.payments
    .filter(
      x =>
        x.id !== p.id &&
        x.data.allocationId === p.data.allocationId &&
        x.data.adminUserId === p.data.adminUserId &&
        x.workflow.status !== "draft"
    )
    .reduce((n, x) => n + BigInt(x.data.grossCents), 0n);
  if (reserved + BigInt(p.data.grossCents) > BigInt(entitlement))
    fail("付款超过个人核定权益（含待审核和已核定预留）", "CONFLICT");
  const companyReserved = state.payments
    .filter(
      x =>
        x.id !== p.id &&
        x.data.allocationId === p.data.allocationId &&
        x.workflow.status !== "draft"
    )
    .reduce((n, x) => n + BigInt(x.data.grossCents), 0n);
  if (
    companyReserved + BigInt(p.data.grossCents) >
    BigInt(allocation.snapshot.poolCents)
  )
    fail("付款超过公司核定池", "CONFLICT");
}
/** Runtime JSON validation plus semantic/digest checks on every load. All callers receive isolated clones. */
export function validateFinanceYear(value: unknown): FinanceYearState {
  const parsed = financeYearStateSchema.safeParse(clone(decodeJson(value)));
  if (!parsed.success)
    fail("年度JSON运行时结构校验失败", "INTERNAL_SERVER_ERROR");
  const state = parsed.data;
  if (Buffer.byteLength(canonicalFinanceJson(state)) > 8 * 1024 * 1024)
    fail("年度完整单据JSON超过8MiB限度");
  for (const list of [
    state.entries,
    state.templates,
    state.certifications,
    state.performanceRecords,
    state.allocationRecords,
    state.payments,
  ]) {
    if (new Set(list.map(r => r.id)).size !== list.length)
      fail("持久化记录id重复", "INTERNAL_SERVER_ERROR");
  }
  for (const e of state.entries) {
    validateWorkflow(
      e.workflow,
      e.data.kind === "payroll" ? e.data.beneficiaryId : undefined
    );
    if (Number(e.data.period.slice(0, 4)) !== state.year)
      fail("持久化单据年度错误", "INTERNAL_SERVER_ERROR");
    if (e.replacesId) {
      const old = record(state.entries, e.replacesId);
      if (old.version + 1 !== e.version || old.workflow.status !== "confirmed")
        fail("单据更正链错误", "INTERNAL_SERVER_ERROR");
    }
    if (
      e.supersededBy &&
      record(state.entries, e.supersededBy).replacesId !== e.id
    )
      fail("更正关联错误", "INTERNAL_SERVER_ERROR");
  }
  for (const c of state.certifications) {
    validateWorkflow(c.workflow);
    if (
      c.snapshot.year !== state.year ||
      c.snapshotHash !== financeSnapshotHash(c.snapshot) ||
      canonicalFinanceJson(c.snapshot.profit) !==
        canonicalFinanceJson(calculateFinanceProfit(c.snapshot.entries))
    )
      fail("财务快照完整性校验失败", "INTERNAL_SERVER_ERROR");
    if (c.snapshot.entries.some(e => e.workflow.status !== "confirmed"))
      fail("财务快照含未审核单据", "INTERNAL_SERVER_ERROR");
    for (const e of c.snapshot.entries)
      validateWorkflow(
        e.workflow,
        e.data.kind === "payroll" ? e.data.beneficiaryId : undefined
      );
  }
  for (const p of state.performanceRecords) {
    validateWorkflow(p.workflow);
    assertRoster(p.input.rows, p.roster);
    if (p.snapshotHash !== financeSnapshotHash(performanceSnapshot(p)))
      fail("业绩快照完整性校验失败", "INTERNAL_SERVER_ERROR");
  }
  for (const a of state.allocationRecords) {
    validateWorkflow(a.workflow);
    const cert = record(state.certifications, a.certificationId),
      perf = record(state.performanceRecords, a.performanceId);
    const split = allocateFinancePool(cert.snapshot.profit.poolCents, perf);
    const expected = {
      year: state.year,
      distributionBaseCents: cert.snapshot.profit.distributionBaseCents,
      poolCents: cert.snapshot.profit.poolCents,
      ...split,
    };
    if (
      a.certificationHash !== cert.snapshotHash ||
      a.performanceHash !== perf.snapshotHash ||
      a.snapshotHash !== financeSnapshotHash(a.snapshot) ||
      canonicalFinanceJson(a.snapshot) !== canonicalFinanceJson(expected)
    )
      fail("权益快照完整性校验失败", "INTERNAL_SERVER_ERROR");
  }
  for (const p of state.payments) {
    validateWorkflow(p.workflow, p.data.adminUserId);
    if (
      BigInt(p.netCents) !==
      BigInt(p.data.grossCents) - BigInt(p.data.taxCents)
    )
      fail("付款净额校验失败", "INTERNAL_SERVER_ERROR");
    if (p.workflow.status !== "draft") assertPaymentCapacity(state, p);
  }
  if (state.monthlyAdjustments) {
    const seen = new Set<string>();
    for (const adj of state.monthlyAdjustments) {
      if (Number(adj.period.slice(0, 4)) !== state.year)
        fail("月度手工调整归属年度错误", "INTERNAL_SERVER_ERROR");
      const key = `${adj.period}:${adj.field}`;
      if (seen.has(key))
        fail("月度手工调整存在重复项", "INTERNAL_SERVER_ERROR");
      seen.add(key);
    }
  }
  return state;
}
export interface FinanceTransitionContext {
  actorId: number;
  capabilities: FinanceCapabilities;
  employees: FinanceEmployee[];
  now?: string;
  newId?: () => string;
}
/** Pure deterministic state transition used by transaction service and isolated tests; never mutates input. */
export function applyFinanceAction(
  inputState: FinanceYearState,
  action: FinanceEquityAction,
  ctx: FinanceTransitionContext
): FinanceYearState {
  action = financeEquityActionSchema.parse(action);
  const state = validateFinanceYear(inputState);
  const now = ctx.now ?? new Date().toISOString();
  const actorId = ctx.actorId;
  const newId = ctx.newId ?? randomUUID;
  const isReview =
    action.type.endsWith(".approve") || action.type.endsWith(".return");
  if (isReview ? !ctx.capabilities.canReview : !ctx.capabilities.canWrite)
    fail("无本模块经办/复核权限", "FORBIDDEN");
  if (action.type === "payroll.save") {
    invalidateFinance(state);
    const editedIds = new Set<string>();
    const changes: EntryChange[] = action.rows.map(row => {
      validateEntryYear(row.data, state.year, ctx.employees);
      const previous = row.id ? record(state.entries, row.id) : undefined;
      if (previous) {
        if (editedIds.has(previous.id)) fail("批次编辑记录id重复", "CONFLICT");
        editedIds.add(previous.id);
        assertPayrollEdit(previous, row.data);
        if (state.entries.some(e => e.replacesId === previous.id))
          fail("该工资存在更正记录，请操作最新版本", "CONFLICT");
      }
      assertSourceUnique(
        state,
        row.data.sourceKey,
        row.id,
        previous?.replacesId
      );
      return { data: row.data, previous };
    });
    const sources = changes.map(change => change.data.sourceKey);
    if (new Set(sources).size !== sources.length)
      fail("批次来源重复", "CONFLICT");
    assertPayrollUnique(state, changes, editedIds);
    // All rows have passed validation before applying any row. The service
    // persists this isolated clone and its single audit in the existing tx.
    for (const { data, previous } of changes) {
      if (previous) {
        previous.workflow = confirmPayrollWorkflow(
          previous.workflow,
          actorId,
          now
        );
        previous.data = clone(data);
        if (previous.replacesId)
          record(state.entries, previous.replacesId).supersededBy = previous.id;
      } else
        state.entries.push({
          id: newId(),
          version: 1,
          data: clone(data),
          workflow: confirmPayrollWorkflow(undefined, actorId, now),
        });
    }
  } else if (action.type.startsWith("entry.")) {
    invalidateFinance(state);
    if (action.type === "entry.save") {
      validateEntryYear(action.data, state.year, ctx.employees);
      const entry = action.id ? record(state.entries, action.id) : undefined;
      if (
        entry &&
        (entry.data.kind === "payroll" || action.data.kind === "payroll")
      )
        assertPayrollEdit(entry, action.data);
      assertSourceUnique(
        state,
        action.data.sourceKey,
        action.id,
        entry?.replacesId
      );
      assertPayrollUnique(
        state,
        [{ data: action.data, previous: entry }],
        new Set(entry ? [entry.id] : [])
      );
      if (entry) {
        editWorkflow(entry.workflow, actorId, now);
        entry.data = clone(action.data);
      } else
        state.entries.push({
          id: newId(),
          version: 1,
          data: clone(action.data),
          workflow: workflow(actorId, now),
        });
    } else if (action.type === "entry.correct") {
      const old = record(state.entries, action.id);
      if (
        old.workflow.status !== "confirmed" ||
        old.supersededBy ||
        state.entries.some(e => e.replacesId === old.id)
      )
        fail("只能更正当前已审核单据，不能重复更正", "CONFLICT");
      validateEntryYear(action.data, state.year, ctx.employees);
      if (
        action.data.kind !== old.data.kind ||
        action.data.beneficiaryId !== old.data.beneficiaryId
      )
        fail("更正不得更换单据种类或工资受益人");
      if (old.data.kind === "payroll") assertPayrollEdit(old, action.data);
      assertSourceUnique(state, action.data.sourceKey, undefined, old.id);
      assertPayrollUnique(state, [{ data: action.data, previous: old }]);
      state.entries.push({
        id: newId(),
        version: old.version + 1,
        replacesId: old.id,
        correctionReason: action.reason,
        data: clone(action.data),
        workflow: workflow(actorId, now),
      });
    } else if (action.type === "entry.import") {
      const seen = new Set<string>();
      for (const row of action.rows) {
        validateEntryYear(row, state.year, ctx.employees);
        assertSourceUnique(state, row.sourceKey);
        if (seen.has(row.sourceKey)) fail("批次来源重复");
        seen.add(row.sourceKey);
      }
      assertPayrollUnique(
        state,
        action.rows.map(data => ({ data }))
      );
      for (const row of action.rows)
        state.entries.push({
          id: newId(),
          version: 1,
          data: clone(row),
          workflow: workflow(actorId, now),
        });
    } else if (
      action.type === "entry.submit" ||
      action.type === "entry.approve" ||
      action.type === "entry.return"
    ) {
      const e = record(state.entries, action.id);
      if (e.supersededBy) fail("历史单据不可操作", "CONFLICT");
      if (action.type === "entry.submit") submit(e.workflow, actorId, now);
      else {
        review(
          e.workflow,
          actorId,
          now,
          action.type === "entry.return" ? action.reason : undefined,
          e.data.kind === "payroll" ? e.data.beneficiaryId : undefined
        );
        if (action.type === "entry.approve" && e.replacesId)
          record(state.entries, e.replacesId).supersededBy = e.id;
      }
    }
  } else if (action.type === "template.save") {
    validateEntryYear(action.entry, state.year, ctx.employees);
    const template = {
      id: action.id ?? newId(),
      name: action.name,
      entry: clone(action.entry),
      active: action.active,
    };
    if (action.id) Object.assign(record(state.templates, action.id), template);
    else state.templates.push(template);
  } else if (action.type === "template.generate") {
    invalidateFinance(state);
    const period = `${state.year}-${String(action.month).padStart(2, "0")}`;
    for (const t of state.templates.filter(t => t.active)) {
      const sourceKey = `template:${t.id}:${period}`;
      if (state.entries.some(e => e.data.sourceKey === sourceKey)) continue;
      const data = { ...clone(t.entry), period, sourceKey, paidCents: 0 };
      delete data.paidDate;
      validateEntryYear(data, state.year, ctx.employees);
      assertPayrollUnique(state, [{ data }]);
      state.entries.push({
        id: newId(),
        version: 1,
        data,
        workflow: workflow(actorId, now),
      });
    }
  } else if (action.type.startsWith("year.")) {
    assertYearUnlocked(state);
    if (action.type === "year.save") {
      const prior = latest(state.certifications);
      if (prior?.workflow.status === "review")
        fail("待审核核定不可改写", "CONFLICT");
      if (
        state.certifications.some(c => c.workflow.status === "confirmed") &&
        !action.data.correctionReason
      )
        fail("年度更正必须说明reason");
      const snapshot = certificationSnapshot(state);
      if (prior?.workflow.status === "draft") {
        editWorkflow(prior.workflow, actorId, now);
        prior.input = clone(action.data);
        prior.snapshot = snapshot;
        prior.snapshotHash = financeSnapshotHash(snapshot);
        prior.stale = false;
      } else
        state.certifications.push({
          id: newId(),
          version: (prior?.version ?? 0) + 1,
          input: clone(action.data),
          snapshot,
          snapshotHash: financeSnapshotHash(snapshot),
          stale: false,
          workflow: workflow(actorId, now),
        });
      for (const a of state.allocationRecords) a.stale = true;
    } else if (
      action.type === "year.submit" ||
      action.type === "year.approve" ||
      action.type === "year.return"
    ) {
      const c = latestRecord(state.certifications, action.id);
      if (
        c.stale ||
        c.snapshotHash !== financeSnapshotHash(certificationSnapshot(state))
      )
        fail("财务核定快照已过时，请重新保存", "CONFLICT");
      if (action.type === "year.submit") submit(c.workflow, actorId, now);
      else
        review(
          c.workflow,
          actorId,
          now,
          action.type === "year.return" ? action.reason : undefined
        );
    }
  } else if (action.type.startsWith("performance.")) {
    assertYearUnlocked(state);
    if (action.type === "performance.save") {
      const prior = latest(state.performanceRecords);
      if (prior?.workflow.status === "review")
        fail("待审核业绩不可改写", "CONFLICT");
      if (
        state.performanceRecords.some(p => p.workflow.status === "confirmed") &&
        !action.data.correctionReason
      )
        fail("业绩更正必须说明reason");
      assertRoster(action.data.rows, ctx.employees);
      const p: FinancePerformance =
        prior?.workflow.status === "draft"
          ? prior
          : {
              id: newId(),
              version: (prior?.version ?? 0) + 1,
              input: clone(action.data),
              roster: clone(ctx.employees),
              snapshotHash: "",
              stale: false,
              workflow: workflow(actorId, now),
            };
      if (p === prior) editWorkflow(p.workflow, actorId, now);
      p.input = clone(action.data);
      p.roster = clone(ctx.employees);
      p.stale = false;
      p.snapshotHash = financeSnapshotHash(performanceSnapshot(p));
      if (p !== prior) state.performanceRecords.push(p);
      for (const a of state.allocationRecords) a.stale = true;
    } else if (
      action.type === "performance.submit" ||
      action.type === "performance.approve" ||
      action.type === "performance.return"
    ) {
      const p = latestRecord(state.performanceRecords, action.id);
      assertRoster(p.input.rows, ctx.employees);
      if (p.stale) fail("业绩快照失效", "CONFLICT");
      if (action.type === "performance.submit")
        submit(p.workflow, actorId, now);
      else
        review(
          p.workflow,
          actorId,
          now,
          action.type === "performance.return" ? action.reason : undefined
        );
    }
  } else if (action.type.startsWith("allocation.")) {
    assertYearUnlocked(state);
    if (action.type === "allocation.save") {
      const cert = latest(state.certifications),
        perf = latest(state.performanceRecords),
        prior = latest(state.allocationRecords);
      if (
        !cert ||
        !perf ||
        cert.stale ||
        perf.stale ||
        cert.workflow.status !== "confirmed" ||
        perf.workflow.status !== "confirmed"
      )
        fail("须先独立审核年度财务与全员业绩", "CONFLICT");
      assertRoster(perf.input.rows, ctx.employees);
      if (prior?.workflow.status === "review")
        fail("待审核分配不可改写", "CONFLICT");
      if (
        state.allocationRecords.some(a => a.workflow.status === "confirmed") &&
        !action.correctionReason
      )
        fail("分配更正必须说明reason");
      const snapshot = {
        year: state.year,
        distributionBaseCents: cert.snapshot.profit.distributionBaseCents,
        poolCents: cert.snapshot.profit.poolCents,
        ...allocateFinancePool(cert.snapshot.profit.poolCents, perf),
      };
      const allocation: FinanceAllocation = {
        id: prior?.workflow.status === "draft" ? prior.id : newId(),
        version:
          prior?.workflow.status === "draft"
            ? prior.version
            : (prior?.version ?? 0) + 1,
        certificationId: cert.id,
        certificationHash: cert.snapshotHash,
        performanceId: perf.id,
        performanceHash: perf.snapshotHash,
        snapshot,
        snapshotHash: financeSnapshotHash(snapshot),
        description: action.description,
        correctionReason: action.correctionReason,
        stale: false,
        workflow:
          prior?.workflow.status === "draft"
            ? prior.workflow
            : workflow(actorId, now),
      };
      for (const old of state.allocationRecords) old.stale = true;
      if (prior?.workflow.status === "draft") {
        editWorkflow(allocation.workflow, actorId, now);
        Object.assign(prior, allocation);
      } else state.allocationRecords.push(allocation);
    } else if (
      action.type === "allocation.submit" ||
      action.type === "allocation.approve" ||
      action.type === "allocation.return"
    ) {
      const a = latestRecord(state.allocationRecords, action.id);
      assertAllocationSources(state, a);
      if (action.type === "allocation.submit") submit(a.workflow, actorId, now);
      else
        review(
          a.workflow,
          actorId,
          now,
          action.type === "allocation.return" ? action.reason : undefined
        );
    }
  } else if (action.type === "payment.save") {
    if (!ctx.employees.some(e => e.id === action.data.adminUserId))
      fail("付款受益人不存在");
    const p = action.id
      ? record(state.payments, action.id)
      : {
          id: newId(),
          data: clone(action.data),
          netCents: 0,
          workflow: workflow(actorId, now),
        };
    if (action.id) editWorkflow(p.workflow, actorId, now);
    if (
      state.payments.some(
        x => x.id !== p.id && x.data.sourceKey === action.data.sourceKey
      )
    )
      fail("付款来源重复", "CONFLICT");
    p.data = clone(action.data);
    p.netCents = money(BigInt(p.data.grossCents) - BigInt(p.data.taxCents));
    assertPaymentCapacity(state, p);
    if (!action.id) state.payments.push(p);
  } else if (
    action.type === "payment.submit" ||
    action.type === "payment.approve" ||
    action.type === "payment.return"
  ) {
    const p = record(state.payments, action.id);
    assertPaymentCapacity(state, p);
    if (action.type === "payment.submit") submit(p.workflow, actorId, now);
    else
      review(
        p.workflow,
        actorId,
        now,
        action.type === "payment.return" ? action.reason : undefined,
        p.data.adminUserId
      );
  } else if (action.type === "monthly.adjust") {
    invalidateFinance(state);
    if (Number(action.period.slice(0, 4)) !== state.year)
      fail("月度调整必须归属当前年度");
    const list = state.monthlyAdjustments ?? (state.monthlyAdjustments = []);
    const existing = list.find(
      item => item.period === action.period && item.field === action.field
    );
    const previousDeltaCents = existing?.deltaCents ?? 0;
    const baseSnap = action.baseSnapshotCents ?? existing?.baseSnapshotCents;
    const targetSnap =
      baseSnap !== undefined
        ? money(
            BigInt(baseSnap) + BigInt(action.deltaCents) > 0n
              ? BigInt(baseSnap) + BigInt(action.deltaCents)
              : 0n
          )
        : undefined;
    const logEntry = {
      action: "adjust" as const,
      previousDeltaCents,
      deltaCents: action.deltaCents,
      ...(baseSnap !== undefined ? { baseSnapshotCents: baseSnap } : {}),
      ...(targetSnap !== undefined ? { targetSnapshotCents: targetSnap } : {}),
      note: action.note,
      actorId,
      at: now,
    };
    if (existing) {
      existing.deltaCents = action.deltaCents;
      if (baseSnap !== undefined) existing.baseSnapshotCents = baseSnap;
      existing.note = action.note;
      existing.updatedBy = actorId;
      existing.updatedAt = now;
      existing.history = [...(existing.history ?? []), logEntry].slice(-50);
    } else {
      list.push({
        period: action.period,
        field: action.field,
        deltaCents: action.deltaCents,
        ...(baseSnap !== undefined ? { baseSnapshotCents: baseSnap } : {}),
        note: action.note,
        updatedBy: actorId,
        updatedAt: now,
        history: [logEntry],
      });
    }
  } else if (action.type === "monthly.clear") {
    invalidateFinance(state);
    if (Number(action.period.slice(0, 4)) !== state.year)
      fail("月度调整必须归属当前年度");
    const list = state.monthlyAdjustments ?? [];
    const existing = list.find(
      item => item.period === action.period && item.field === action.field
    );
    if (!existing || existing.deltaCents === 0)
      fail("该单元格当前无手工调整", "NOT_FOUND");
    const previousDeltaCents = existing.deltaCents;
    const clearNote = action.note ?? "恢复系统值";
    const logEntry = {
      action: "clear" as const,
      previousDeltaCents,
      deltaCents: 0,
      ...(existing.baseSnapshotCents !== undefined
        ? {
            baseSnapshotCents: existing.baseSnapshotCents,
            targetSnapshotCents: existing.baseSnapshotCents,
          }
        : {}),
      note: clearNote,
      actorId,
      at: now,
    };
    existing.deltaCents = 0;
    existing.note = clearNote;
    existing.updatedBy = actorId;
    existing.updatedAt = now;
    existing.history = [...(existing.history ?? []), logEntry].slice(-50);
  }
  if (
    state.entries.length > 5000 ||
    state.payments.length > 5000 ||
    state.templates.length > 100 ||
    state.certifications.length > 50 ||
    state.performanceRecords.length > 50 ||
    state.allocationRecords.length > 50 ||
    (state.monthlyAdjustments?.length ?? 0) > 200
  )
    fail("年度完整单据/版本数量超过安全上限，整次操作未写入", "CONFLICT");
  financePayrollCommissionClaims([state]);
  return validateFinanceYear(state);
}
export function calculateFinanceCash(
  entries: FinanceEntry[],
  paidPeriod: string
): { cashInCents: number; cashOutCents: number } {
  let cashIn = 0n,
    cashOut = 0n;
  for (const e of entries) {
    if (
      e.workflow.status !== "confirmed" ||
      e.supersededBy ||
      !e.data.paidDate?.startsWith(paidPeriod)
    )
      continue;
    if (e.data.kind === "income" || e.data.kind === "otherIncome")
      cashIn += BigInt(e.data.paidCents);
    else cashOut += BigInt(e.data.paidCents);
  }
  return { cashInCents: money(cashIn), cashOutCents: money(cashOut) };
}
export function financeWorkspace(
  state: FinanceYearState,
  revision: number,
  cashEntries?: FinanceEntry[]
): FinanceEquityWorkspace {
  const safe = validateFinanceYear(state);
  const profit = calculateFinanceProfit(safe.entries),
    cash = cashEntries ?? safe.entries;
  return {
    companyId: COMPANY,
    year: safe.year,
    revision,
    store: {
      entries: safe.entries,
      years: safe.certifications,
      templates: safe.templates,
      ...(safe.monthlyAdjustments && safe.monthlyAdjustments.length > 0
        ? { monthlyAdjustments: safe.monthlyAdjustments }
        : {}),
    },
    equity: {
      year: safe.year,
      performanceRecords: safe.performanceRecords,
      allocationRecords: safe.allocationRecords,
      payments: safe.payments,
    },
    profit,
    totals: clone(profit),
    ...calculateFinanceCash(cash, String(safe.year)),
    monthly: Array.from({ length: 12 }, (_, i) => {
      const period = `${safe.year}-${String(i + 1).padStart(2, "0")}`;
      return {
        month: i + 1,
        period,
        profit: calculateFinanceProfit(
          safe.entries.filter(e => e.data.period === period)
        ),
        ...calculateFinanceCash(cash, period),
      };
    }),
  };
}
export function financeMine(
  state: FinanceYearState,
  actorId: number
): FinanceEquityMine {
  const safe = validateFinanceYear(state);
  const allocations = safe.allocationRecords
    .filter(a => a.workflow.status === "confirmed")
    .flatMap(a => {
      const r = a.snapshot.rows.find(r => r.adminUserId === actorId);
      if (!r) return [];
      const perf = record(safe.performanceRecords, a.performanceId),
        cert = record(safe.certifications, a.certificationId);
      const ratio =
        a.snapshot.totalPerformance > 0 && r.eligible
          ? (BigInt(r.performance) * 100_000_000n +
              BigInt(a.snapshot.totalPerformance) / 2n) /
            BigInt(a.snapshot.totalPerformance)
          : 0n;
      const sharePercent = `${ratio / 1_000_000n}.${String(ratio % 1_000_000n).padStart(6, "0")}`;
      return [
        {
          allocationId: a.id,
          version: a.version,
          financialVersion: cert.version,
          performanceVersion: perf.version,
          performanceCents: r.performance,
          sharePercent,
          evidence: perf.input.rows.find(p => p.adminUserId === actorId)!
            .evidence,
          grossCents: r.grossCents,
          stale: a.stale,
        },
      ];
    });
  return {
    year: safe.year,
    actorId,
    payroll: safe.entries
      .filter(
        e =>
          e.data.kind === "payroll" &&
          e.data.beneficiaryId === actorId &&
          e.workflow.status === "confirmed" &&
          !e.supersededBy
      )
      .map(e => ({
        id: e.id,
        period: e.data.period,
        grossCents: e.data.grossCents ?? 0,
        commissionCents: e.data.commissionCents ?? 0,
        taxCents: e.data.taxCents ?? 0,
        ...(e.data.personalSocialInsuranceCents !== undefined
          ? {
              personalSocialInsuranceCents:
                e.data.personalSocialInsuranceCents,
            }
          : {}),
        personalDeductionsCents: e.data.personalDeductionsCents ?? 0,
        netCents: money(
          BigInt(e.data.grossCents ?? 0) -
            BigInt(e.data.taxCents ?? 0) -
            BigInt(e.data.personalSocialInsuranceCents ?? 0) -
            BigInt(e.data.personalDeductionsCents ?? 0) +
            (e.data.payrollOtherItems ?? []).reduce(
              (sum, item) => sum + (item.kind === "reimbursement" ? BigInt(item.amountCents) : 0n),
              0n
            )
        ),
        status: "confirmed" as const,
        ...(e.data.paidDate ? { paidDate: e.data.paidDate } : {}),
      })),
    allocations,
    payments: safe.payments
      .filter(
        p => p.data.adminUserId === actorId && p.workflow.status !== "draft"
      )
      .map(p => ({
        id: p.id,
        allocationId: p.data.allocationId,
        grossCents: p.data.grossCents,
        taxCents: p.data.taxCents,
        netCents: p.netCents,
        paidDate: p.data.paidDate,
        status: p.workflow.status as "review" | "confirmed",
      })),
    pending:
      !allocations.some(a => !a.stale) ||
      safe.payments.some(
        p => p.data.adminUserId === actorId && p.workflow.status === "review"
      ),
  };
}
export function financeMyPayroll(
  state: FinanceYearState,
  actorId: number
): FinanceMyPayroll {
  const safe = validateFinanceYear(state);
  const yearPrefix = `${safe.year}-`;
  const records = safe.entries
    .filter(
      e =>
        e.data.kind === "payroll" &&
        e.data.beneficiaryId === actorId &&
        !e.supersededBy &&
        e.data.period.startsWith(yearPrefix)
    )
    .map(e => {
      const grossCents = e.data.grossCents ?? 0;
      const commissionCents = e.data.commissionCents ?? 0;
      const taxCents = e.data.taxCents ?? 0;
      const personalSocialInsuranceCents =
        e.data.personalSocialInsuranceCents ?? 0;
      const personalDeductionsCents = e.data.personalDeductionsCents ?? 0;
      const rawOther = Array.isArray(e.data.payrollOtherItems)
        ? e.data.payrollOtherItems
        : [];
      let reimbursement = 0n;
      let taxableOther = 0n;
      const otherItems = rawOther.map(item => {
        if (item.kind === "reimbursement") {
          reimbursement += BigInt(item.amountCents);
        } else {
          taxableOther += BigInt(item.amountCents);
        }
        return {
          id: item.id,
          kind: item.kind,
          label: item.label,
          amountCents: item.amountCents,
        };
      });
      const rawFixed =
        BigInt(grossCents) - BigInt(commissionCents) - taxableOther;
      const fixedCents = money(rawFixed > 0n ? rawFixed : 0n);
      const otherTotalCents = money(reimbursement + taxableOther);
      const netCents = money(
        BigInt(grossCents) +
          reimbursement -
          BigInt(taxCents) -
          BigInt(personalSocialInsuranceCents) -
          BigInt(personalDeductionsCents)
      );
      const commissionLinked = Array.isArray(e.data.payrollCommissionSources);
      const commissionSources = commissionLinked
        ? e.data.payrollCommissionSources!.map(src => ({
            key: src.key,
            kind: src.kind,
            orderNo: src.orderNo,
            amountCents: src.amountCents,
          }))
        : [];
      return {
        id: e.id,
        period: e.data.period,
        status: e.workflow.status,
        fixedCents,
        ...(e.data.baseFixedSalaryCents !== undefined
          ? { baseFixedCents: e.data.baseFixedSalaryCents }
          : {}),
        ...(e.data.expectedWorkDaysHundredths !== undefined
          ? { expectedWorkDaysHundredths: e.data.expectedWorkDaysHundredths }
          : {}),
        ...(e.data.actualWorkDaysHundredths !== undefined
          ? { actualWorkDaysHundredths: e.data.actualWorkDaysHundredths }
          : {}),
        grossCents,
        commissionCents,
        commissionLinked,
        commissionSources,
        personalSocialInsuranceCents,
        personalDeductionsCents,
        taxCents,
        otherTotalCents,
        otherItems,
        netCents,
      };
    })
    .sort((a, b) => a.period.localeCompare(b.period));
  return {
    year: safe.year,
    actorId,
    records,
  };
}

async function rows<T>(tx: Tx, query: ReturnType<typeof sql>): Promise<T[]> {
  const result = await tx.execute(query);
  return result[0] as unknown as T[];
}
async function lockActor(
  tx: Tx,
  proof: FinanceActorSession,
  additionalId?: number
): Promise<FinanceActor> {
  if (
    !proof ||
    !Number.isSafeInteger(proof.adminUserId) ||
    proof.adminUserId < 1 ||
    !Number.isSafeInteger(proof.sessionVersion) ||
    proof.sessionVersion < 0
  )
    fail("必须使用真实本地后台会话", "UNAUTHORIZED");
  const accounts = await rows<FinanceActor>(
    tx,
    sql`SELECT id, COALESCE(displayName, username) AS name, adminRole, status, sessionVersion FROM admin_users WHERE id IN (${proof.adminUserId}, ${additionalId ?? proof.adminUserId}) ORDER BY id FOR UPDATE`
  );
  const actor = accounts.find(a => a.id === proof.adminUserId);
  if (
    !actor ||
    actor.status !== "active" ||
    actor.sessionVersion !== proof.sessionVersion
  )
    fail("账号状态或sessionVersion已变化，请重新登录", "UNAUTHORIZED");
  const archives = await rows<{ adminUserId: number }>(
    tx,
    sql`SELECT adminUserId FROM admin_staff_archives WHERE adminUserId IN (${proof.adminUserId}, ${additionalId ?? proof.adminUserId}) ORDER BY adminUserId FOR UPDATE`
  );
  if (archives.some(a => a.adminUserId === actor.id))
    fail("已归档员工不能访问", "FORBIDDEN");
  if (
    additionalId !== undefined &&
    (!accounts.some(a => a.id === additionalId && a.status === "active") ||
      archives.some(a => a.adminUserId === additionalId))
  )
    fail("授权目标必须为现役真实后台员工", "BAD_REQUEST");
  return actor;
}
async function grants(tx: Tx): Promise<FinanceEquityGrant[]> {
  const list = await tx
    .select({
      adminUserId: financeEquityGrants.adminUserId,
      canWrite: financeEquityGrants.canWrite,
      canReview: financeEquityGrants.canReview,
    })
    .from(financeEquityGrants)
    .where(eq(financeEquityGrants.companyId, COMPANY))
    .orderBy(asc(financeEquityGrants.adminUserId));
  return list;
}
async function actorCapabilities(
  tx: Tx,
  actor: FinanceActor
): Promise<FinanceCapabilities> {
  const [grant] = await tx
    .select()
    .from(financeEquityGrants)
    .where(
      and(
        eq(financeEquityGrants.companyId, COMPANY),
        eq(financeEquityGrants.adminUserId, actor.id)
      )
    )
    .limit(1)
    .for("update");
  return financeCapabilities(actor.adminRole, grant);
}
async function employees(tx: Tx): Promise<FinanceEmployee[]> {
  const roster = await rows<FinanceEmployee>(
    tx,
    sql`SELECT u.id, COALESCE(u.displayName,u.username) AS name, CASE WHEN a.id IS NOT NULL THEN 'archived' ELSE u.status END AS status FROM admin_users u LEFT JOIN admin_staff_archives a ON a.adminUserId=u.id ORDER BY u.id LIMIT 5001`
  );
  if (roster.length > 5000) fail("员工名单超过5000上限", "CONFLICT");
  return z.array(financeEmployeeSchema).parse(roster);
}
async function loadYear(tx: Tx, year: number, create: boolean) {
  if (create)
    await tx
      .insert(financeEquityYears)
      .values({
        companyId: COMPANY,
        year,
        revision: 0,
        data: year === 0 ? { schemaVersion: 1 } : emptyFinanceYear(year),
      })
      .onDuplicateKeyUpdate({ set: { companyId: COMPANY } });
  const [row] = await tx
    .select()
    .from(financeEquityYears)
    .where(
      and(
        eq(financeEquityYears.companyId, COMPANY),
        eq(financeEquityYears.year, year)
      )
    )
    .limit(1)
    .for("update");
  if (row) {
    if (
      row.companyId !== COMPANY ||
      row.year !== year ||
      !Number.isInteger(row.revision) ||
      row.revision < 0 ||
      row.revision > 4294967295
    )
      fail("账套控制列无效", "INTERNAL_SERVER_ERROR");
    if (
      year === 0 &&
      !z
        .object({ schemaVersion: z.literal(1) })
        .strict()
        .safeParse(decodeJson(row.data)).success
    )
      fail("授权修订控制行JSON无效", "INTERNAL_SERVER_ERROR");
  }
  return row;
}
function stateFromRow(
  row: Awaited<ReturnType<typeof loadYear>>,
  year: number
): FinanceYearState {
  const state = row ? validateFinanceYear(row.data) : emptyFinanceYear(year);
  if (state.year !== year) fail("账套年度JSON不匹配", "INTERNAL_SERVER_ERROR");
  return state;
}
async function workspaceWithCash(
  tx: Tx,
  state: FinanceYearState,
  revision: number
): Promise<FinanceEquityWorkspace> {
  const all = await tx
    .select({ year: financeEquityYears.year, data: financeEquityYears.data })
    .from(financeEquityYears)
    .where(
      and(
        eq(financeEquityYears.companyId, COMPANY),
        sql`${financeEquityYears.year} > 0`
      )
    )
    .orderBy(asc(financeEquityYears.year));
  const cashEntries = all
    .filter(r => r.year !== state.year)
    .flatMap(r => validateFinanceYear(r.data).entries)
    .concat(state.entries);
  return financeWorkspace(state, revision, cashEntries);
}
async function assertGlobalSources(
  tx: Tx,
  year: number,
  action: FinanceEquityAction
): Promise<void> {
  const sources =
    action.type === "payroll.save"
      ? action.rows.map(r => r.data.sourceKey)
      : action.type === "entry.import"
        ? action.rows.map(r => r.sourceKey)
        : action.type === "entry.save" || action.type === "entry.correct"
          ? [action.data.sourceKey]
          : action.type === "payment.save"
            ? [action.data.sourceKey]
            : [];
  if (!sources.length) return;
  const others = await tx
    .select({ data: financeEquityYears.data })
    .from(financeEquityYears)
    .where(
      and(
        eq(financeEquityYears.companyId, COMPANY),
        sql`${financeEquityYears.year} > 0 AND ${financeEquityYears.year} <> ${year}`
      )
    )
    .orderBy(asc(financeEquityYears.year));
  for (const other of others) {
    const state = validateFinanceYear(other.data);
    const keys =
      action.type === "payment.save"
        ? state.payments.map(p => p.data.sourceKey)
        : state.entries.map(e => e.data.sourceKey);
    if (keys.some(k => sources.includes(k)))
      fail("来源已存在于账套其他年度，整批拒绝", "CONFLICT");
  }
}
async function payrollClaimStates(tx: Tx, current?: FinanceYearState): Promise<FinanceYearState[]> {
  const stored = await tx
    .select({ year: financeEquityYears.year, data: financeEquityYears.data })
    .from(financeEquityYears)
    .where(and(eq(financeEquityYears.companyId, COMPANY), sql`${financeEquityYears.year} > 0`))
    .orderBy(asc(financeEquityYears.year));
  return stored.filter(row => row.year !== current?.year).map(row => validateFinanceYear(row.data))
    .concat(current ? [current] : []);
}
function payrollEntriesForSourceValidation(
  before: FinanceYearState,
  after: FinanceYearState,
  action: FinanceEquityAction
): FinanceEntry[] {
  const prior = new Set(before.entries.map(e => e.id));
  const affected = new Set<string>();
  if (action.type === "payroll.save") action.rows.forEach(row => { if (row.id) affected.add(row.id); });
  else if (["entry.save", "entry.submit", "entry.approve"].includes(action.type) && "id" in action && action.id)
    affected.add(action.id);
  return after.entries.filter(e => e.data.kind === "payroll" && e.data.payrollCommissionSources !== undefined &&
    (!prior.has(e.id) || affected.has(e.id)));
}
/** Called while the existing global finance row is locked. Business queries MUST
 * use the pool-level executor, not tx: MySQL SERIALIZABLE SELECT would otherwise
 * place shared locks on live business orders. The entire sales financial proof
 * (payments, shipments, items, audits, current costs) is one external SELECT snapshot. */
async function assertLatestPayrollSources(
  tx: Tx,
  sourceDb: FinanceDatabase | null,
  before: FinanceYearState,
  after: FinanceYearState,
  action: FinanceEquityAction
): Promise<void> {
  const entries = payrollEntriesForSourceValidation(before, after, action);
  if (!entries.length) return; // Original path for historical/manual payroll without sources.
  financePayrollCommissionClaims(await payrollClaimStates(tx, after));
  const snapshots = new Map<string, FinancePayrollSources>();
  for (const entry of entries) {
    const data = entry.data;
    assertPayrollCommissionTotals(data);
    // A stale confirmed snapshot must be copyable into an UNAPPROVED correction
    // draft so the monthly editor can refresh it. This creates no new claim:
    // cross-year/lineage checks already ran above, and the confirmed ancestor
    // continues reserving its keys. Every later save/submit/approve revalidates.
    if (action.type === "entry.correct" && entry.replacesId === action.id) {
      const original = record(before.entries, action.id);
      if (original.workflow.status === "confirmed" && original.data.period === data.period && canonicalFinanceJson({
        sources: original.data.payrollCommissionSources,
        commissionCents: original.data.commissionCents,
      }) === canonicalFinanceJson({ sources: data.payrollCommissionSources, commissionCents: data.commissionCents }))
        continue;
    }
    if (!data.payrollCommissionSources!.length) continue;
    for (const source of data.payrollCommissionSources!) {
      if (source.sourcePeriod === undefined)
        fail("提成来源缺少业务创建月份，请刷新来源后重新保存/提交/批准", "CONFLICT");
      try {
        assertCommissionSourcePeriod(data.period, source.sourcePeriod);
      } catch {
        fail("提成来源月份必须合法且早于工资发放月份，请刷新来源", "CONFLICT");
      }
    }
    if (!sourceDb || typeof sourceDb.execute !== "function")
      fail("提成来源不可用，工资未写入", "CONFLICT");
    for (const source of data.payrollCommissionSources!) {
      const scope = source.sourcePeriod === previousCommissionPeriod(data.period) ? "current" : "arrears";
      const cacheKey = `${data.beneficiaryId}:${data.period}:${scope}`;
      let current = snapshots.get(cacheKey);
      if (!current) {
        current = await loadFinancePayrollSources(sourceDb, { period: data.period, employeeId: data.beneficiaryId!, scope });
        snapshots.set(cacheKey, current);
      }
      if (current.status !== "available") fail("提成来源不可用，工资未写入", "CONFLICT");
      const latest = current.items.find(item => item.key === source.key);
      if (!latest || latest.amountCents === null || !latest.paid || !latest.shipped || !latest.ruleReady || !latest.policyVersion)
        fail("所选提成来源不再满足员工归属、创建月份、实际足额到账/全量出货或历史财务证据条件，请刷新", "CONFLICT");
      const trusted: FinancePayrollCommissionSource = {
        key: latest.key, kind: latest.kind, enterpriseId: latest.enterpriseId,
        orderId: latest.orderId, orderNo: latest.orderNo, amountCents: latest.amountCents,
        policyVersion: latest.policyVersion,
        sourcePeriod: latest.sourcePeriod,
        ...(latest.financialAuditId !== undefined ? { financialAuditId: latest.financialAuditId } : {}),
      };
      if (canonicalFinanceJson(source) !== canonicalFinanceJson(trusted))
        fail("订单提成快照已变化或金额/归属被修改，请刷新后重新核对", "CONFLICT");
    }
  }
}
function assertAuditSize(
  before: unknown,
  after: unknown,
  response: unknown
): void {
  if (
    Buffer.byteLength(canonicalFinanceJson({ before, after, response })) >
    8 * 1024 * 1024
  )
    fail("完整业务与审计快照合计超过8MiB安全上限，未写入任何数据", "CONFLICT");
}
const revisionSchema = z.number().int().min(0).max(4294967295);
function expectedRevision(current: number, expected: number): void {
  revisionSchema.parse(current);
  if (current !== expected) fail("版本已变化，请刷新后重试", "CONFLICT");
}
async function replay(
  tx: Tx,
  requestId: string,
  requestHash: string,
  actorId: number
) {
  const [audit] = await tx
    .select()
    .from(financeEquityAudits)
    .where(eq(financeEquityAudits.requestId, requestId))
    .limit(1)
    .for("update");
  if (!audit) return undefined;
  if (
    audit.requestHash !== requestHash ||
    audit.actorId !== actorId ||
    audit.companyId !== COMPANY
  )
    fail("requestId已用于不同请求", "CONFLICT");
  return clone(decodeJson(audit.responseData));
}
function replayWorkspace(value: unknown): FinanceEquityWorkspace {
  const r = value as FinanceEquityWorkspace;
  if (
    !r ||
    r.companyId !== COMPANY ||
    !r.store ||
    !r.equity ||
    r.equity.year !== r.year
  )
    fail("审计重放响应错误", "INTERNAL_SERVER_ERROR");
  revisionSchema.parse(r.revision);
  const verified = financeWorkspace(
    validateFinanceYear({
      schemaVersion: 1,
      year: r.year,
      entries: r.store.entries,
      templates: r.store.templates,
      certifications: r.store.years,
      performanceRecords: r.equity.performanceRecords,
      allocationRecords: r.equity.allocationRecords,
      payments: r.equity.payments,
      ...(r.store.monthlyAdjustments
        ? { monthlyAdjustments: r.store.monthlyAdjustments }
        : {}),
    }),
    r.revision
  );
  const cashSchema = z.object({
    cashInCents: z.number().int().min(0).max(MONEY_LIMIT),
    cashOutCents: z.number().int().min(0).max(MONEY_LIMIT),
  });
  Object.assign(verified, cashSchema.parse(r));
  if (!Array.isArray(r.monthly) || r.monthly.length !== 12)
    fail("月度审计响应错误", "INTERNAL_SERVER_ERROR");
  verified.monthly = verified.monthly.map((m, i) => ({
    ...m,
    ...cashSchema.parse(r.monthly[i]),
  }));
  return verified;
}
/** Inject the application's real getDb. This module never imports db/businessAccess/_core/trpc at runtime. */
export function createFinanceEquityService(database: FinanceDatabaseProvider) {
  async function transact<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    const db = await database();
    if (!db) fail("独立财务数据库不可用", "INTERNAL_SERVER_ERROR");
    for (let attempt = 0; ; attempt++) {
      try {
        return await db.transaction(work, {
          isolationLevel: "serializable",
          accessMode: "read write",
        });
      } catch (error) {
        // Existing account lifecycle transactions need not share this module's global lock.
        // Drizzle rolls the whole failed transaction back; retry only an actual deadlock, never validation/audit errors.
        let cause: unknown = error;
        let deadlock = false;
        for (
          let depth = 0;
          depth < 4 && cause && typeof cause === "object";
          depth++
        ) {
          const detail = cause as {
            code?: unknown;
            errno?: unknown;
            cause?: unknown;
          };
          if (detail.code === "ER_LOCK_DEADLOCK" || detail.errno === 1213)
            deadlock = true;
          cause = detail.cause;
        }
        if (!deadlock || attempt >= 2) throw error;
        await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 10));
      }
    }
  }
  return {
    async meta(proof: FinanceActorSession): Promise<FinanceEquityMeta> {
      return transact(async tx => {
        const control = await loadYear(tx, 0, false);
        const actor = await lockActor(tx, proof);
        const cap = await actorCapabilities(tx, actor);
        const result: FinanceEquityMeta = {
          companyId: COMPANY,
          companyName: FINANCE_EQUITY_COMPANY_NAME,
          actorId: actor.id,
          ...cap,
        };
        if (cap.canRead) result.employees = await employees(tx);
        if (cap.isSuper) {
          result.grants = await grants(tx);
          result.grantsRevision = control?.revision ?? 0;
        }
        return result;
      });
    },
    async workspace(
      proof: FinanceActorSession,
      year: number
    ): Promise<FinanceEquityWorkspace> {
      financeYearSchema.parse(year);
      const base = await transact(async tx => {
        await loadYear(tx, 0, false);
        const actor = await lockActor(tx, proof);
        const cap = await actorCapabilities(tx, actor);
        if (!cap.canRead) fail("无公司财务读取权限", "FORBIDDEN");
        const row = await loadYear(tx, year, false);
        return workspaceWithCash(
          tx,
          stateFromRow(row, year),
          row?.revision ?? 0
        );
      });
      const auto = await loadLiveFinanceAutoLedger(await database(), year);
      return mergeFinanceAutoLedger(base, auto);
    },
    async payrollSources(
      proof: FinanceActorSession,
      raw: FinancePayrollSourceInput
    ): Promise<FinancePayrollSources> {
      const input = financePayrollSourcesInputSchema.parse(raw);
      const sourceDb = await database(); // Pool executor, never SERIALIZABLE tx.
      return transact(async tx => {
        await loadYear(tx, 0, false);
        const actor = await lockActor(tx, proof);
        const cap = await actorCapabilities(tx, actor);
        if (!cap.canRead) fail("无公司财务读取权限", "FORBIDDEN");
        const roster = await employees(tx);
        if (!roster.some(employee => employee.id === input.employeeId))
          fail("工资受益人不是存在的真实后台员工");
        if (!sourceDb) fail("独立财务数据库不可用", "INTERNAL_SERVER_ERROR");
        const claimed = financePayrollCommissionClaims(await payrollClaimStates(tx));
        return loadFinancePayrollSources(sourceDb, input, new Set(claimed.keys()));
      });
    },
    async mine(
      proof: FinanceActorSession,
      year: number
    ): Promise<FinanceEquityMine> {
      financeYearSchema.parse(year);
      return transact(async tx => {
        await loadYear(tx, 0, false);
        const actor = await lockActor(tx, proof);
        const row = await loadYear(tx, year, false);
        return financeMine(stateFromRow(row, year), actor.id);
      });
    },
    async myPayroll(
      proof: FinanceActorSession,
      year: number
    ): Promise<FinanceMyPayroll> {
      financeYearSchema.parse(year);
      return transact(async tx => {
        await loadYear(tx, 0, false);
        const actor = await lockActor(tx, proof);
        const row = await loadYear(tx, year, false);
        return financeMyPayroll(stateFromRow(row, year), actor.id);
      });
    },
    async mutate(
      proof: FinanceActorSession,
      raw: FinanceEquityMutation
    ): Promise<FinanceEquityWorkspace> {
      const input = financeEquityMutationSchema.parse(raw);
      const sourceDb = await database(); // Independent non-locking business reads only.
      const base = await transact(async tx => {
        // Global row before actor/year locks gives cross-year requestId replay a single serial order.
        await loadYear(tx, 0, true);
        const actor = await lockActor(tx, proof);
        const cap = await actorCapabilities(tx, actor);
        const isReview =
          input.action.type.endsWith(".approve") ||
          input.action.type.endsWith(".return");
        if (isReview ? !cap.canReview : !cap.canWrite)
          fail("无本模块经办/复核权限", "FORBIDDEN");
        const hash = financeSnapshotHash({
          companyId: COMPANY,
          actorId: actor.id,
          ...input,
        });
        const replayed = await replay(tx, input.requestId, hash, actor.id);
        if (replayed !== undefined) return replayWorkspace(replayed);
        const row = (await loadYear(tx, input.year, true))!;
        expectedRevision(row.revision, input.expectedRevision);
        await assertGlobalSources(tx, input.year, input.action);
        const before = stateFromRow(row, input.year);
        const after = applyFinanceAction(before, input.action, {
          actorId: actor.id,
          capabilities: cap,
          employees: await employees(tx),
        });
        await assertLatestPayrollSources(tx, sourceDb, before, after, input.action);
        const revision = row.revision + 1;
        const response = await workspaceWithCash(tx, after, revision);
        assertAuditSize(before, after, response);
        await tx
          .update(financeEquityYears)
          .set({ data: after, revision, updatedAt: new Date() })
          .where(eq(financeEquityYears.id, row.id));
        await tx.insert(financeEquityAudits).values({
          companyId: COMPANY,
          year: input.year,
          actorId: actor.id,
          requestId: input.requestId,
          requestHash: hash,
          action: input.action.type,
          beforeData: { revision: row.revision, data: before },
          afterData: { revision, data: after },
          responseData: response,
        });
        return response;
      });
      const auto = await loadLiveFinanceAutoLedger(
        await database(),
        input.year
      );
      return mergeFinanceAutoLedger(base, auto);
    },
    async grant(
      proof: FinanceActorSession,
      raw: FinanceEquityGrantInput
    ): Promise<{ revision: number; grants: FinanceEquityGrant[] }> {
      const input = financeEquityGrantSchema.parse(raw);
      return transact(async tx => {
        const control = (await loadYear(tx, 0, true))!;
        const actor = await lockActor(tx, proof, input.adminUserId);
        if (actor.adminRole !== "super_admin")
          fail("仅真实super_admin可委派独立财务权限", "FORBIDDEN");
        const hash = financeSnapshotHash({
          companyId: COMPANY,
          actorId: actor.id,
          action: "grant",
          ...input,
        });
        const replayed = await replay(tx, input.requestId, hash, actor.id);
        if (replayed !== undefined)
          return z
            .object({
              revision: revisionSchema,
              grants: z.array(
                z
                  .object({
                    adminUserId: z.number().int().positive(),
                    canWrite: z.boolean(),
                    canReview: z.boolean(),
                  })
                  .strict()
              ),
            })
            .strict()
            .parse(replayed);
        expectedRevision(control.revision, input.expectedRevision);
        const before = await grants(tx);
        await tx
          .insert(financeEquityGrants)
          .values({
            companyId: COMPANY,
            adminUserId: input.adminUserId,
            canWrite: input.canWrite,
            canReview: input.canReview,
            updatedBy: actor.id,
          })
          .onDuplicateKeyUpdate({
            set: {
              canWrite: input.canWrite,
              canReview: input.canReview,
              updatedBy: actor.id,
              updatedAt: new Date(),
            },
          });
        const revision = control.revision + 1;
        await tx
          .update(financeEquityYears)
          .set({ revision, updatedAt: new Date() })
          .where(eq(financeEquityYears.id, control.id));
        const response = { revision, grants: await grants(tx) };
        assertAuditSize(before, response, response);
        await tx.insert(financeEquityAudits).values({
          companyId: COMPANY,
          year: 0,
          actorId: actor.id,
          requestId: input.requestId,
          requestHash: hash,
          action: "grant",
          beforeData: { revision: control.revision, grants: before },
          afterData: response,
          responseData: response,
        });
        return response;
      });
    },
  };
}
