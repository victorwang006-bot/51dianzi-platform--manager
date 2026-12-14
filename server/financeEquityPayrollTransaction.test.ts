import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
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
      const result = await work(this);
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
