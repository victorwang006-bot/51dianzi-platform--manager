import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { initTRPC } from "@trpc/server";
import { createFinanceEquityRouter } from "./financeEquityRouter";
import { payrollSalesFixture, payrollSourceSnapshot } from "./financePayrollFixtures.test-support";
import {
  FINANCE_EQUITY_COMPANY_ID as COMPANY,
  financeEntryInputSchema,
  financeEquityActionSchema,
  type FinanceEquityWorkspace,
  type FinanceEntryInput,
} from "../shared/financeEquity";
import {
  createFinanceEquityService,
  type FinanceDatabase,
} from "./financeEquityService";

// Isolate only the unrelated post-commit live business-order projection.
// The real payroll service, schemas, permission checks, revision, audits and
// transitions run unchanged against the rollback-capable offline adapter below.
vi.mock("./financeEquityAutoSync", () => ({
  loadLiveFinanceAutoLedger: vi.fn().mockResolvedValue(undefined),
  mergeFinanceAutoLedger: (workspace: FinanceEquityWorkspace) => workspace,
}));

const dialect = new MySqlDialect();
type MemoryRow = Record<string, any>;
class PayrollMemoryTransactions {
  tables: Record<string, MemoryRow[]> = {
    finance_equity_years: [],
    finance_equity_grants: [
      {
        companyId: COMPANY,
        adminUserId: 103,
        canWrite: true,
        canReview: false,
      },
      {
        companyId: COMPANY,
        adminUserId: 104,
        canWrite: false,
        canReview: true,
      },
    ],
    finance_equity_audits: [],
    admin_users: [
      {
        id: 101,
        name: "超级经办",
        status: "active",
        adminRole: "super_admin",
        sessionVersion: 1,
      },
      {
        id: 102,
        name: "超级复核",
        status: "active",
        adminRole: "super_admin",
        sessionVersion: 1,
      },
      {
        id: 103,
        name: "授权经办",
        status: "active",
        adminRole: "finance",
        sessionVersion: 1,
      },
      {
        id: 104,
        name: "授权复核",
        status: "active",
        adminRole: "auditor",
        sessionVersion: 1,
      },
      {
        id: 105,
        name: "员工",
        status: "active",
        adminRole: "merchant_mgr",
        sessionVersion: 1,
      },
      {
        id: 106,
        name: "历史员工",
        status: "active",
        adminRole: "merchant_mgr",
        sessionVersion: 1,
      },
    ],
    admin_staff_archives: [{ adminUserId: 106 }],
  };
  options: unknown[] = [];
  events: string[] = [];
  failAudit = false;
  commits = 0;
  rollbacks = 0;
  private tail: Promise<void> = Promise.resolve();
  sourceBindings = new Map([[105, { frontUserId: 501, bindingVersion: 1 }], [103, { frontUserId: 503, bindingVersion: 1 }]]);
  sourceSales: any[] = [];
  sourceProcurements: any[] = [];
  sourceFailure = false;
  sourceQueries: string[] = [];

  async transaction<T>(
    work: (tx: this) => Promise<T>,
    options: unknown
  ): Promise<T> {
    // Models the existing global year=0 FOR UPDATE fence, not real MySQL locking.
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise(resolve => {
      release = resolve;
    });
    await previous;
    this.options.push(options);
    const before = structuredClone(this.tables);
    try {
      const tx = Object.create(this) as this;
      tx.execute = async (statement: SQL) => {
        const query = dialect.sqlToQuery(statement).sql;
        if (query.includes("FROM admin_business_staff_bindings b") || query.includes(".crm_sales_orders") || query.includes(".inbound_orders"))
          throw new Error("LIVE_BUSINESS_SQL_MUST_NOT_USE_SERIALIZABLE_TX");
        return this.execute(statement);
      };
      const result = await work(tx);
      this.commits++;
      return result;
    } catch (error) {
      this.tables = before;
      this.rollbacks++;
      throw error;
    } finally {
      release();
    }
  }

  private matches(where: SQL, row: MemoryRow): boolean {
    const { sql, params } = dialect.sqlToQuery(where);
    const clauses = [...sql.matchAll(/`\w+`\.`(\w+)`\s*(=|<>|>)\s*(\?|\d+)/g)];
    if (!clauses.length)
      throw new Error(`Unsupported fixture predicate: ${sql}`);
    let parameter = 0;
    return clauses
      .map(([, field, operator, token]) => {
        const value = token === "?" ? params[parameter++] : Number(token);
        if (operator === "=") return row[field] === value;
        if (operator === "<>") return row[field] !== value;
        return row[field] > value!;
      })
      .every(Boolean);
  }

  select(projection?: Record<string, { name: string }>) {
    let table = "";
    let where: SQL | undefined;
    let limit: number | undefined;
    const read = () => {
      let values = this.tables[table].filter(
        row => !where || this.matches(where, row)
      );
      if (limit !== undefined) values = values.slice(0, limit);
      return structuredClone(
        values.map(row =>
          projection
            ? Object.fromEntries(
                Object.entries(projection).map(([key, column]) => [
                  key,
                  row[column.name],
                ])
              )
            : row
        )
      );
    };
    const query: any = {
      from: (value: any) => {
        table = getTableName(value);
        return query;
      },
      where: (value: SQL) => {
        where = value;
        return query;
      },
      limit: (value: number) => {
        limit = value;
        return query;
      },
      orderBy: () => query,
      for: (kind: string) => {
        this.events.push(`lock:${table}:${kind}`);
        return Promise.resolve().then(read);
      },
      then: (resolve: any, reject: any) =>
        Promise.resolve().then(read).then(resolve, reject),
    };
    return query;
  }

  insert(value: any) {
    const table = getTableName(value);
    return {
      values: (values: MemoryRow) => {
        const insert = (upsert = false) => {
          this.events.push(`insert:${table}`);
          if (table === "finance_equity_audits" && this.failAudit)
            throw new Error("PAYROLL_AUDIT_FAILED");
          const rows = this.tables[table];
          if (
            table === "finance_equity_years" &&
            rows.some(
              row =>
                row.companyId === values.companyId && row.year === values.year
            )
          ) {
            if (upsert) return [{ affectedRows: 0 }];
            throw new Error("Duplicate company/year in fixture");
          }
          if (
            table === "finance_equity_audits" &&
            rows.some(row => row.requestId === values.requestId)
          )
            throw new Error("Duplicate audit requestId in fixture");
          rows.push({ id: rows.length + 1, ...structuredClone(values) });
          return [{ affectedRows: 1 }];
        };
        return {
          onDuplicateKeyUpdate: () =>
            Promise.resolve().then(() => insert(true)),
          then: (resolve: any, reject: any) =>
            Promise.resolve()
              .then(() => insert())
              .then(resolve, reject),
        };
      },
    };
  }

  update(value: any) {
    const table = getTableName(value);
    return {
      set: (values: MemoryRow) => ({
        where: async (where: SQL) => {
          this.events.push(`update:${table}`);
          const matching = this.tables[table].filter(row =>
            this.matches(where, row)
          );
          matching.forEach(row => Object.assign(row, structuredClone(values)));
          return [{ affectedRows: matching.length }];
        },
      }),
    };
  }

  async execute(statement: SQL) {
    const { sql, params } = dialect.sqlToQuery(statement);
    if (sql.includes("FROM admin_business_staff_bindings b")) {
      this.sourceQueries.push(sql);
      this.events.push("source-read:pool");
      if (this.sourceFailure) throw new Error("SYNTHETIC_SOURCE_UNAVAILABLE");
      const employeeId = Number(/b.adminUserId=(\d+)/.exec(sql)?.[1]);
      const target = this.tables.admin_users.find(u => u.id === employeeId && u.status === "active");
      const binding = this.sourceBindings.get(employeeId);
      return [target && binding && !this.tables.admin_staff_archives.some(a => a.adminUserId === employeeId) ? [structuredClone(binding)] : []];
    }
    if (sql.includes("/* payroll_procurement_linked_sales */")) {
      this.sourceQueries.push(sql);
      this.events.push("source-read:pool");
      if (this.sourceFailure) throw new Error("SYNTHETIC_SOURCE_UNAVAILABLE");
      const ids = (/o\.id IN \(([\d,]+)\)/.exec(sql)?.[1] ?? "").split(",").filter(Boolean).map(Number);
      return [structuredClone(this.sourceSales.filter(row => ids.includes(row.id) && row.enterpriseId === 1 && row.status === "confirmed" && row.currency === "CNY"))];
    }
    if (sql.includes(".crm_sales_orders o INNER JOIN")) {
      this.sourceQueries.push(sql);
      this.events.push("source-read:pool");
      if (this.sourceFailure) throw new Error("SYNTHETIC_SOURCE_UNAVAILABLE");
      const frontId = Number(/o.createdByUserId=(\d+)/.exec(sql)?.[1]);
      const period = /o.createdAt>='(\d{4}-\d{2})/.exec(sql)?.[1];
      const before = /o.createdAt<'(\d{4}-\d{2})/.exec(sql)?.[1];
      return [structuredClone(this.sourceSales.filter(row => row.frontUserId === frontId && (period ? row.period === period : before ? row.period < before : false) && row.enterpriseId === 1 && row.status === "confirmed" && row.currency === "CNY"))];
    }
    if (sql.includes(".inbound_orders io INNER JOIN")) {
      this.sourceQueries.push(sql);
      this.events.push("source-read:pool");
      if (this.sourceFailure) throw new Error("SYNTHETIC_SOURCE_UNAVAILABLE");
      const frontId = Number(/ipo.buyerUserId=(\d+)/.exec(sql)?.[1]);
      const period = /io.createdAt>='(\d{4}-\d{2})/.exec(sql)?.[1];
      const before = /io.createdAt<'(\d{4}-\d{2})/.exec(sql)?.[1];
      return [structuredClone(this.sourceProcurements.filter(row => row.frontUserId === frontId && (period ? row.period === period : before ? row.period < before : false)))];
    }
    if (sql.includes("FROM admin_users u LEFT JOIN admin_staff_archives"))
      return [
        this.tables.admin_users.map(account => ({
          id: account.id,
          name: account.name,
          status: this.tables.admin_staff_archives.some(
            row => row.adminUserId === account.id
          )
            ? "archived"
            : account.status,
        })),
      ];
    if (sql.includes("FROM admin_users WHERE id IN"))
      return [
        structuredClone(
          this.tables.admin_users.filter(row => params.includes(row.id))
        ),
      ];
    if (sql.includes("FROM admin_staff_archives WHERE adminUserId IN"))
      return [
        structuredClone(
          this.tables.admin_staff_archives.filter(row =>
            params.includes(row.adminUserId)
          )
        ),
      ];
    throw new Error(`Unsupported fixture execute: ${sql}`);
  }

  year(year = 2026) {
    return this.tables.finance_equity_years.find(row => row.year === year);
  }
  get audits() {
    return this.tables.finance_equity_audits;
  }
}

const payroll = (
  sourceKey = "payroll-105",
  beneficiaryId = 105,
  period = "2026-01"
): FinanceEntryInput =>
  financeEntryInputSchema.parse({
    kind: "payroll",
    period,
    sourceKey,
    beneficiaryId,
    amountCents: 1300,
    grossCents: 1000,
    commissionCents: 200,
    employerCostCents: 300,
    taxCents: 100,
    personalDeductionsCents: 50,
    description: "隔离工资",
    proof: "内存测试凭据",
  });
const batch = (...data: FinanceEntryInput[]) => ({
  type: "payroll.save",
  rows: data.map(value => ({ data: value })),
});
const proof = (adminUserId = 103) => ({ adminUserId, sessionVersion: 1 });
let memory: PayrollMemoryTransactions;
let service: ReturnType<typeof createFinanceEquityService>;
let request = 0;
function mutate(
  action: unknown,
  revision = 0,
  actorId = 103,
  year = 2026,
  requestId = `payroll-request-${++request}`
) {
  return service.mutate(proof(actorId), {
    year,
    expectedRevision: revision,
    requestId,
    action: financeEquityActionSchema.parse(action),
  });
}
beforeEach(() => {
  memory = new PayrollMemoryTransactions();
  service = createFinanceEquityService(
    () => memory as unknown as FinanceDatabase
  );
});

describe("payroll service offline transaction boundary (no network or real data)", () => {
  it("writes the entire batch at one revision with one complete audit and preserved serializable transaction", async () => {
    const workspace = await mutate(
      batch(payroll(), payroll("historical", 106))
    );
    expect(workspace.revision).toBe(1);
    expect(workspace.store.entries).toHaveLength(2);
    expect(memory.year().revision).toBe(1);
    expect(memory.audits).toHaveLength(1);
    expect(memory.audits[0]).toMatchObject({
      actorId: 103,
      action: "payroll.save",
      companyId: COMPANY,
      beforeData: { revision: 0, data: { entries: [] } },
      afterData: { revision: 1, data: { entries: workspace.store.entries } },
      responseData: workspace,
    });
    expect(memory.options[0]).toEqual({
      isolationLevel: "serializable",
      accessMode: "read write",
    });
    expect(
      memory.events.indexOf("lock:finance_equity_years:update")
    ).toBeLessThan(memory.events.indexOf("update:finance_equity_years"));
    const [existing] = workspace.store.entries;
    const edited = await mutate(
      {
        type: "payroll.save",
        rows: [
          {
            id: existing.id,
            data: { ...existing.data, description: "批次编辑" },
          },
          { data: payroll("february", 105, "2026-02") },
        ],
      },
      1
    );
    expect(edited.revision).toBe(2);
    expect(edited.store.entries).toHaveLength(3);
    expect(edited.store.entries[0].id).toBe(existing.id);
    expect(edited.store.entries[0].data.sourceKey).toBe(
      existing.data.sourceKey
    );
    expect(memory.audits).toHaveLength(2);
    expect(memory.audits[0].afterData.data.entries[0].data.description).toBe(
      "隔离工资"
    );
  });

  it("rolls back initial control/year creation and never writes a partial batch when a later row is invalid", async () => {
    const before = structuredClone(memory.tables);
    await expect(
      mutate(batch(payroll(), payroll("missing-employee", 999)))
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(memory.tables).toEqual(before);
    expect(memory.audits).toEqual([]);
    expect(memory.rollbacks).toBe(1);
    expect(memory.events).not.toContain("update:finance_equity_years");
  });

  it("rolls back mixed edits/creates, revision and audits on duplicate or invalid existing record", async () => {
    const first = await mutate(batch(payroll()));
    const existing = first.store.entries[0];
    const before = structuredClone(memory.tables);
    for (const extra of [
      { data: payroll("duplicate") },
      { id: "missing-id", data: payroll("missing", 106) },
      {
        id: existing.id,
        data: { ...existing.data, sourceKey: "changed-source" },
      },
    ]) {
      await expect(
        mutate(
          {
            type: "payroll.save",
            rows: [
              {
                id: existing.id,
                data: { ...existing.data, description: "不应写入" },
              },
              { data: payroll("good", 106) },
              extra,
            ],
          },
          1
        )
      ).rejects.toMatchObject({
        code: extra.id === "missing-id" ? "NOT_FOUND" : "CONFLICT",
      });
      expect(memory.tables).toEqual(before);
    }
    expect(memory.year().revision).toBe(1);
    expect(memory.audits).toHaveLength(1);
  });

  it("rolls business and revision back when the audit insert fails after the year update", async () => {
    const first = await mutate(batch(payroll()));
    const before = structuredClone(memory.tables);
    memory.failAudit = true;
    await expect(
      mutate(batch(payroll("new", 106)), first.revision)
    ).rejects.toThrow("PAYROLL_AUDIT_FAILED");
    expect(memory.tables).toEqual(before);
    expect(memory.rollbacks).toBe(1);
    expect(memory.events).toContain("update:finance_equity_years");
    memory.failAudit = false;
    expect(
      (await mutate(batch(payroll("new", 106)), first.revision)).revision
    ).toBe(2);
  });

  it("rejects ungranted/review-only/revoked writers and checks current actor/session on replay", async () => {
    for (const actorId of [104, 105, 106, 999]) {
      const before = structuredClone(memory.tables);
      await expect(mutate(batch(payroll()), 0, actorId)).rejects.toMatchObject({
        code: actorId === 999 ? "UNAUTHORIZED" : "FORBIDDEN",
      });
      expect(memory.tables).toEqual(before);
    }
    const requestId = "payroll-replay-permission";
    const action = batch(payroll());
    await mutate(action, 0, 103, 2026, requestId);
    memory.tables.finance_equity_grants.find(
      row => row.adminUserId === 103
    )!.canWrite = false;
    await expect(mutate(action, 0, 103, 2026, requestId)).rejects.toMatchObject(
      { code: "FORBIDDEN" }
    );
    memory.tables.finance_equity_grants.find(
      row => row.adminUserId === 103
    )!.canWrite = true;
    memory.tables.admin_users.find(row => row.id === 103)!.sessionVersion = 2;
    await expect(mutate(action, 0, 103, 2026, requestId)).rejects.toMatchObject(
      { code: "UNAUTHORIZED" }
    );
    expect(memory.audits).toHaveLength(1);
  });

  it("two concurrent batches with the same expected revision have one success and one conflict", async () => {
    const outcomes = await Promise.allSettled([
      mutate(batch(payroll("concurrent-1"))),
      mutate(batch(payroll("concurrent-2", 106)), 0, 101),
    ]);
    expect(
      outcomes.filter(outcome => outcome.status === "fulfilled")
    ).toHaveLength(1);
    expect(
      (
        outcomes.find(
          outcome => outcome.status === "rejected"
        ) as PromiseRejectedResult
      ).reason.code
    ).toBe("CONFLICT");
    expect(memory.year().revision).toBe(1);
    expect(memory.year().data.entries).toHaveLength(1);
    expect(memory.audits).toHaveLength(1);
    const before = structuredClone(memory.tables);
    await expect(mutate(batch(payroll("stale", 106)), 0)).rejects.toThrow(
      /版本已变化/
    );
    expect(memory.tables).toEqual(before);
  });

  it("replays a concurrent identical request once and rejects changed payload or actor requestId reuse", async () => {
    const action = batch(payroll(), payroll("second", 106));
    const requestId = "payroll-concurrent-replay";
    const responses = await Promise.all([
      mutate(action, 0, 103, 2026, requestId),
      mutate(action, 0, 103, 2026, requestId),
    ]);
    expect(responses[0]).toEqual(responses[1]);
    expect(memory.audits).toHaveLength(1);
    responses[0].store.entries[0].data.amountCents = 999;
    expect(
      (await mutate(action, 0, 103, 2026, requestId)).store.entries[0].data
        .amountCents
    ).toBe(1300);
    await expect(
      mutate(batch(payroll("different")), 0, 103, 2026, requestId)
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(mutate(action, 0, 101, 2026, requestId)).rejects.toMatchObject(
      { code: "CONFLICT" }
    );
    expect(memory.year().revision).toBe(1);
  });

  it("checks source uniqueness across years for every payroll row before saving any row", async () => {
    await mutate(batch(payroll("cross-year", 105, "2025-01")), 0, 103, 2025);
    const before = structuredClone(memory.tables);
    await expect(
      mutate(batch(payroll("good", 106), payroll("cross-year")))
    ).rejects.toThrow(/其他年度/);
    expect(memory.tables).toEqual(before);
    expect(memory.year(2026)).toBeUndefined();
    expect(memory.audits).toHaveLength(1);
  });

  it("does not permit direct review/confirmed edits and retains independent and own-beneficiary review restrictions", async () => {
    let workspace = await mutate(batch(payroll("own-beneficiary", 104)));
    const existing = workspace.store.entries[0];
    workspace = await mutate(
      { type: "entry.submit", id: existing.id },
      workspace.revision
    );
    const edit = {
      type: "payroll.save",
      rows: [
        { id: existing.id, data: existing.data },
        { data: payroll("new", 106) },
      ],
    };
    let before = structuredClone(memory.tables);
    await expect(mutate(edit, workspace.revision)).rejects.toThrow(/草稿/);
    await expect(
      mutate(
        { type: "entry.approve", id: existing.id },
        workspace.revision,
        104
      )
    ).rejects.toThrow(/禁止自审/);
    await expect(
      mutate(
        { type: "entry.approve", id: existing.id },
        workspace.revision,
        103
      )
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(memory.tables).toEqual(before);
    workspace = await mutate(
      { type: "entry.approve", id: existing.id },
      workspace.revision,
      102
    );
    expect(workspace.store.entries[0].workflow.status).toBe("confirmed");
    before = structuredClone(memory.tables);
    await expect(mutate(edit, workspace.revision)).rejects.toThrow(/草稿/);
    expect(memory.tables).toEqual(before);
    expect(memory.audits).toHaveLength(3);
  });
});

const linkedPayroll = (sourceKey = "linked-payroll", beneficiaryId = 105, period = "2026-01") =>
  financeEntryInputSchema.parse({
    ...payroll(sourceKey, beneficiaryId, period), amountCents: 200300, grossCents: 200000,
    commissionCents: 88500, payrollCommissionSources: [payrollSourceSnapshot()],
  });
const linkedAction = (type: string, data = linkedPayroll()) => type === "payroll.save"
  ? { type, rows: [{ data }] } : type === "entry.import" ? { type, rows: [data] } : { type, data };
async function confirmLinked() {
  memory.sourceSales = [payrollSalesFixture()];
  let workspace = await mutate(batch(linkedPayroll()));
  const id = workspace.store.entries[0].id;
  workspace = await mutate({ type: "entry.submit", id }, workspace.revision);
  workspace = await mutate({ type: "entry.approve", id }, workspace.revision, 104);
  return { workspace, id };
}

describe("linked payroll authority in offline rollback transactions", () => {
  it.each(["payroll.save", "entry.save", "entry.import"])("%s persists server-verifiable snapshots using the pool, never locking live business SQL in finance tx", async type => {
    memory.sourceSales = [payrollSalesFixture()];
    const result = await mutate(linkedAction(type));
    expect(result.store.entries[0].data.payrollCommissionSources).toEqual([payrollSourceSnapshot()]);
    expect(memory.sourceQueries).toHaveLength(4); // binding, complete sale proof, procurement, binding version recheck
    expect(memory.events.indexOf("lock:finance_equity_years:update")).toBeLessThan(memory.events.indexOf("source-read:pool"));
    expect(memory.events.indexOf("source-read:pool")).toBeLessThan(memory.events.indexOf("update:finance_equity_years"));
    expect(memory.audits).toHaveLength(1);
    expect(memory.audits[0].afterData.data.entries[0].data.payrollCommissionSources).toEqual([payrollSourceSnapshot()]);
    const refresh = await service.payrollSources(proof(), { period: "2026-01", employeeId: 105 });
    expect(refresh).toMatchObject({ status: "available", totalCents: 0 });
    expect(refresh.items).toHaveLength(1);
    expect(refresh.items[0].claimed).toBe(true);
    expect(memory.year().revision).toBe(1);
    expect(memory.audits).toHaveLength(1);
  });
  it("rejects forged snapshot fields, employee, month and monetary amounts without partial batch writes", async () => {
    memory.sourceSales = [payrollSalesFixture()];
    const original = linkedPayroll();
    const variants = [
      { ...original, beneficiaryId: 103 },
      ...[
        { key: "sales:1:999" }, { enterpriseId: 2 }, { orderId: 999 }, { orderNo: "forged" },
        { policyVersion: "fake" }, { financialAuditId: 72 }, { financialAuditId: undefined },
        { sourcePeriod: "2026-01" }, { sourcePeriod: "2025-11" }, { sourcePeriod: undefined },
      ].map(change => ({ ...original, payrollCommissionSources: [{ ...payrollSourceSnapshot(), ...change }] })),
      { ...original, commissionCents: 88501, payrollCommissionSources: [{ ...payrollSourceSnapshot(), amountCents: 88501 }] },
    ];
    for (const data of variants) {
      const before = structuredClone(memory.tables);
      await expect(mutate({ type: "payroll.save", rows: [{ data: payroll("valid-first", 106) }, { data }] }))
        .rejects.toMatchObject({ code: "CONFLICT" });
      expect(memory.tables).toEqual(before);
    }
    expect(memory.audits).toEqual([]);
  });
  it.each(["payroll.save", "entry.save", "entry.import"])("%s fails closed when paid/shipped/cost/policy/query qualification is missing", async type => {
    for (const modify of [
      (r: any) => { r.bankCashPaidAmount = "0.000000"; },
      (r: any) => { r.orderItems[0].shippedQty = 0; },
      (r: any) => { r.profitPolicyVersion = "unknown"; },
      (r: any) => { r.audits = []; },
      (r: any) => { r.packageRelated = 1; },
      (r: any) => { r.frontUserId = 999; },
      () => { memory.sourceFailure = true; },
    ]) {
      memory.sourceFailure = false;
      memory.sourceSales = [payrollSalesFixture()];
      modify(memory.sourceSales[0]);
      const before = structuredClone(memory.tables);
      await expect(mutate(linkedAction(type))).rejects.toMatchObject({ code: "CONFLICT" });
      expect(memory.tables).toEqual(before);
    }
    expect(memory.audits).toEqual([]);
  });
  it("submit and approve revalidate latest actual eligibility, audit and ownership; confirmed history remains untouched", async () => {
    memory.sourceSales = [payrollSalesFixture()];
    let w = await mutate(batch(linkedPayroll()));
    const id = w.store.entries[0].id;
    memory.sourceSales[0].orderItems[0].shippedQty = 0;
    let before = structuredClone(memory.tables);
    await expect(mutate({ type: "entry.submit", id }, w.revision)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(memory.tables).toEqual(before);
    memory.sourceSales = [payrollSalesFixture()];
    w = await mutate({ type: "entry.submit", id }, w.revision);
    memory.sourceSales[0].audits[0].id = 72;
    before = structuredClone(memory.tables);
    await expect(mutate({ type: "entry.approve", id }, w.revision, 104)).rejects.toThrow(/快照已变化/);
    expect(memory.tables).toEqual(before);
    memory.sourceSales = [payrollSalesFixture()];
    w = await mutate({ type: "entry.approve", id }, w.revision, 104);
    before = structuredClone(memory.tables);
    memory.sourceFailure = true;
    const mine = await service.mine(proof(105), 2026);
    expect(mine.payroll[0].commissionCents).toBe(88500);
    expect(memory.tables).toEqual(before);
    expect(w.store.entries[0].data.payrollCommissionSources).toEqual([payrollSourceSnapshot()]);
    // Historical no-source wages retain the original path even during a source outage.
    await mutate(batch(payroll("legacy-other", 106)), w.revision);
  });
  it("keeps order claims across years and rejects concurrent duplicate claims under the global fence", async () => {
    memory.sourceSales = [payrollSalesFixture()];
    const outcomes = await Promise.allSettled([
      mutate(batch(linkedPayroll("claim-2026"))),
      mutate(batch(linkedPayroll("claim-2027", 105, "2027-01")), 0, 101, 2027),
    ]);
    expect(outcomes.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter(r => r.status === "rejected")).toHaveLength(1);
    expect((outcomes.find(r => r.status === "rejected") as PromiseRejectedResult).reason.message).toMatch(/其他年度|来源.*占用/);
    expect(memory.audits).toHaveLength(1);
    expect(memory.year(2027)).toBeUndefined();
  });
  it("draft/review/confirmed reserve sources and correction lineage shares rather than duplicates its ancestor claim", async () => {
    const { workspace, id } = await confirmLinked();
    const corrected = await mutate({ type: "entry.correct", id, reason: "合成工资更正",
      data: { ...workspace.store.entries[0].data, description: "补充凭据" } }, workspace.revision);
    const correction = corrected.store.entries[1];
    expect(correction.replacesId).toBe(id);
    expect(corrected.store.entries[0].supersededBy).toBeUndefined();
    const before = structuredClone(memory.tables);
    await expect(mutate(batch(linkedPayroll("other-year", 105, "2027-01")), 0, 103, 2027))
      .rejects.toThrow(/来源.*占用/);
    expect(memory.tables).toEqual(before);
    let w = await mutate({ type: "entry.submit", id: correction.id }, corrected.revision);
    w = await mutate({ type: "entry.approve", id: correction.id }, w.revision, 104);
    expect(w.store.entries[0].supersededBy).toBe(correction.id);
    expect((await service.payrollSources(proof(), { employeeId: 105, period: "2026-01" })).items).toHaveLength(1);
    expect((await service.mine(proof(105), 2026)).payroll).toHaveLength(1);
    // A correction that CHANGES the inherited evidence requires fresh authority immediately.
    memory.sourceFailure = true;
    const stable = structuredClone(memory.tables);
    await expect(mutate({ type: "entry.correct", id: correction.id, reason: "再次更正",
      data: { ...correction.data, payrollCommissionSources: [{ ...payrollSourceSnapshot(), financialAuditId: 999 }] } }, w.revision))
      .rejects.toMatchObject({ code: "CONFLICT" });
    expect(memory.tables).toEqual(stable);
  });
  it("an explicit clearing correction reserves its confirmed ancestor until approval, then releases only the superseded claim", async () => {
    const { workspace, id } = await confirmLinked();
    const corrected = await mutate({ type: "entry.correct", id, reason: "明确取消该订单提成",
      data: { ...workspace.store.entries[0].data, commissionCents: 0, payrollCommissionSources: [] } }, workspace.revision);
    const correction = corrected.store.entries[1];
    expect((await service.payrollSources(proof(), { period: "2026-01", employeeId: 105 })).items[0].claimed).toBe(true);
    let w = await mutate({ type: "entry.submit", id: correction.id }, corrected.revision);
    w = await mutate({ type: "entry.approve", id: correction.id }, w.revision, 104);
    const result = await service.payrollSources(proof(), { period: "2026-01", employeeId: 105 });
    expect(result.items[0].claimed).toBeUndefined();
    expect(result.totalCents).toBe(88500);
    expect(w.store.entries[0].supersededBy).toBe(correction.id);
  });
  it("audit failure rolls a newly linked source, year, revision and audit back; same request replays without requerying changed sources", async () => {
    memory.sourceSales = [payrollSalesFixture()];
    memory.failAudit = true;
    const before = structuredClone(memory.tables);
    await expect(mutate(batch(linkedPayroll()))).rejects.toThrow("PAYROLL_AUDIT_FAILED");
    expect(memory.tables).toEqual(before);
    memory.failAudit = false;
    const action = batch(linkedPayroll());
    const requestId = "linked-replay-immutable";
    const first = await mutate(action, 0, 103, 2026, requestId);
    const queryCount = memory.sourceQueries.length;
    memory.sourceFailure = true;
    expect(await mutate(action, 0, 103, 2026, requestId)).toEqual(first);
    expect(memory.sourceQueries).toHaveLength(queryCount);
    expect(memory.audits).toHaveLength(1);
  });
  it("gross includes bonus/extra once while personal net and company cost add reimbursement once", async () => {
    memory.sourceSales = [payrollSalesFixture()];
    const data = financeEntryInputSchema.parse({ ...linkedPayroll(), amountCents: 205300,
      payrollOtherItems: [
        { id: "r", kind: "reimbursement", label: "报销", amountCents: 5000, note: "合成回单" },
        { id: "b", kind: "bonus", label: "奖金", amountCents: 1000, note: "已在gross内" },
        { id: "e", kind: "extra", label: "额外工资", amountCents: 2000, note: "已在gross内" },
      ], payrollNote: "合成月度备注" });
    let w = await mutate(batch(data));
    const id = w.store.entries[0].id;
    w = await mutate({ type: "entry.submit", id }, w.revision);
    w = await mutate({ type: "entry.approve", id }, w.revision, 104);
    const mine = await service.mine(proof(105), 2026);
    expect(mine.payroll[0].netCents).toBe(200000 + 5000 - 100 - 50);
    expect(w.profit.payroll).toBe(200000 + 5000 + 300);
    expect(w.store.entries[0].data.payrollNote).toBe("合成月度备注");
  });
});

describe("rolling deployment protects persisted new payroll fields from old forms", () => {
  it.each(["personalSocialInsuranceCents", "payrollOtherItems", "payrollNote", "payrollCommissionSources"] as const)("omitting persisted %s rejects payroll.save, entry.save, import and confirmed correction without data loss", async field => {
    const data = financeEntryInputSchema.parse({ ...payroll(), grossCents: 100000, amountCents: 100300, commissionCents: 0,
      personalSocialInsuranceCents: 48072, payrollOtherItems: [], payrollNote: "新备注", payrollCommissionSources: [] });
    let w = await mutate(batch(data));
    const id = w.store.entries[0].id;
    const omitted = { ...data };
    delete omitted[field];
    for (const action of [
      { type: "payroll.save", rows: [{ id, data: omitted }] },
      { type: "entry.save", id, data: omitted },
      { type: "entry.import", rows: [omitted] },
    ]) {
      const before = structuredClone(memory.tables);
      await expect(mutate(action, w.revision)).rejects.toMatchObject({ code: "CONFLICT" });
      expect(memory.tables).toEqual(before);
    }
    w = await mutate({ type: "entry.submit", id }, w.revision);
    w = await mutate({ type: "entry.approve", id }, w.revision, 104);
    const before = structuredClone(memory.tables);
    await expect(mutate({ type: "entry.correct", id, reason: "旧页面漏字段", data: omitted }, w.revision))
      .rejects.toThrow(/请刷新页面后再保存/);
    expect(memory.tables).toEqual(before);
    expect(memory.year().data.entries[0].data[field]).toEqual(data[field]);
  });
  it("explicit [] and empty note clear draft fields; legacy inputs never gain new optional defaults", async () => {
    const data = financeEntryInputSchema.parse({ ...payroll(), commissionCents: 0,
      payrollOtherItems: [{ id: "b", kind: "bonus", label: "额外", amountCents: 1, note: "合成" }],
      payrollNote: "备注", payrollCommissionSources: [] });
    let w = await mutate(batch(data));
    w = await mutate({ type: "entry.save", id: w.store.entries[0].id,
      data: { ...data, payrollOtherItems: [], payrollNote: "", payrollCommissionSources: [] } }, w.revision);
    expect(w.store.entries[0].data).toMatchObject({ payrollOtherItems: [], payrollNote: "", payrollCommissionSources: [] });
    const legacy = await mutate(batch(payroll("legacy-untouched", 106)), w.revision);
    const saved = legacy.store.entries.find(e => e.data.sourceKey === "legacy-untouched")!.data;
    expect(saved).not.toHaveProperty("payrollOtherItems");
    expect(saved).not.toHaveProperty("payrollNote");
    expect(saved).not.toHaveProperty("payrollCommissionSources");
  });
});

describe("actual payrollSources router calls (no root application, auth or real DB imports)", () => {
  function caller(userRole: string | null, adminAccount?: { id: number; sessionVersion: number }, userId = 99999) {
    const t = initTRPC.context<any>().create();
    const router = createFinanceEquityRouter({ router: t.router as any, procedure: t.procedure as any,
      database: () => memory as unknown as FinanceDatabase });
    return router.createCaller({ user: userRole ? { role: userRole, id: userId } : null, adminAccount });
  }
  it("uses only verified adminAccount/session and cap.canRead, never BFF user identity or browser actor", async () => {
    memory.sourceSales = [payrollSalesFixture()];
    for (const client of [caller("admin"), caller("user", { id: 101, sessionVersion: 1 }),
      caller("admin", { id: 101, sessionVersion: 0 })])
      await expect(client.payrollSources({ employeeId: 105, period: "2026-01" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller("admin", { id: 105, sessionVersion: 1 }, 101).payrollSources({ employeeId: 105, period: "2026-01" }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(memory.sourceQueries).toEqual([]);
    const authorized = caller("admin", { id: 103, sessionVersion: 1 }, 105);
    expect(await authorized.payrollSources({ employeeId: 105, period: "2026-01" })).toMatchObject({ status: "available", totalCents: 88500 });
    expect(await caller("admin", { id: 104, sessionVersion: 1 }).payrollSources({ employeeId: 105, period: "2026-01" }))
      .toMatchObject({ status: "available", totalCents: 88500 });
    await expect(authorized.payrollSources({ employeeId: 105, period: "2026-01", actorId: 101 } as never))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(authorized.payrollSources({ employeeId: 9999, period: "2026-01" }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    memory.tables.finance_equity_grants.find(g => g.adminUserId === 103)!.canWrite = false;
    await expect(authorized.payrollSources({ employeeId: 105, period: "2026-01" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("returns an unavailable source response without modifying wages when live SQL fails", async () => {
    await mutate(batch(payroll()));
    const before = structuredClone(memory.tables);
    memory.sourceFailure = true;
    const result = await caller("admin", { id: 103, sessionVersion: 1 }).payrollSources({ employeeId: 105, period: "2026-01" });
    expect(result).toMatchObject({ status: "unavailable", items: [], totalCents: 0 });
    expect(result).not.toHaveProperty("payroll");
    expect(result).not.toHaveProperty("employees");
    expect(memory.tables).toEqual(before);
  });
});

describe("stale confirmed source correction refresh loop", () => {
  it("permits only identical inherited snapshots as an unapproved draft, blocks stale submit/save, then accepts a fresh source and independent approval", async () => {
    const { workspace, id } = await confirmLinked();
    memory.sourceSales[0].audits[0].id = 72; // Same economics, newer real financial event.
    const queriesBefore = memory.sourceQueries.length;
    let w = await mutate({ type: "entry.correct", id, reason: "更正并刷新来源",
      data: { ...workspace.store.entries[0].data, payrollNote: "待月表重新核对" } }, workspace.revision);
    const correction = w.store.entries[1];
    expect(correction.workflow.status).toBe("draft");
    expect(correction.data.payrollCommissionSources![0].financialAuditId).toBe(71);
    expect(memory.sourceQueries).toHaveLength(queriesBefore); // Inheritance alone adds no new entitlement.
    expect(w.store.entries[0].supersededBy).toBeUndefined();
    const before = structuredClone(memory.tables);
    await expect(mutate({ type: "entry.submit", id: correction.id }, w.revision)).rejects.toThrow(/快照已变化/);
    await expect(mutate({ type: "entry.save", id: correction.id, data: correction.data }, w.revision)).rejects.toThrow(/快照已变化/);
    expect(memory.tables).toEqual(before);
    const sources = await service.payrollSources(proof(), { period: "2026-01", employeeId: 105 });
    expect(sources.items[0]).toMatchObject({ financialAuditId: 72, claimed: true, amountCents: 88500 });
    w = await mutate({ type: "payroll.save", rows: [{ id: correction.id,
      data: { ...correction.data, payrollCommissionSources: [{ ...payrollSourceSnapshot(), financialAuditId: 72 }] } }] }, w.revision);
    w = await mutate({ type: "entry.submit", id: correction.id }, w.revision);
    w = await mutate({ type: "entry.approve", id: correction.id }, w.revision, 104);
    expect(w.store.entries[0].supersededBy).toBe(correction.id);
    expect(w.store.entries[1].workflow.status).toBe("confirmed");
    expect((await service.mine(proof(105), 2026)).payroll).toHaveLength(1);
  });
  it("also allows inherited drafts during a temporary outage, but cannot submit or approve stale qualification", async () => {
    const { workspace, id } = await confirmLinked();
    memory.sourceFailure = true;
    const w = await mutate({ type: "entry.correct", id, reason: "先建立更正草稿",
      data: workspace.store.entries[0].data }, workspace.revision);
    const correction = w.store.entries[1];
    const before = structuredClone(memory.tables);
    await expect(mutate({ type: "entry.submit", id: correction.id }, w.revision)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(memory.tables).toEqual(before);
    expect((await service.mine(proof(105), 2026)).payroll).toHaveLength(1);
  });
});
