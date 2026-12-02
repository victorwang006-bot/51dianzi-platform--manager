import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import mysql, { type Pool } from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./_core/context";
import { createFinanceEquityRouter } from "./financeEquityRouter";
import {
  createFinanceEquityService,
  type FinanceActorSession,
} from "./financeEquityService";
import {
  financeEquityActionSchema,
  financeEntryInputSchema,
  type FinanceEquityWorkspace,
  type FinanceEquityAction,
} from "../shared/financeEquity";
// @ts-expect-error ESM migration intentionally has no runtime dependency on TypeScript application.
import {
  applyFinanceEquitySchema,
  verifyFinanceEquitySchema,
} from "../scripts/apply-finance-equity-schema.mjs";

const dsn = process.env.FINANCE_EQUITY_TEST_DATABASE_URL;
const isolated = dsn ? describe : describe.skip;
const session = (adminUserId: number): FinanceActorSession => ({
  adminUserId,
  sessionVersion: 1,
});
const checks = {
  income: true,
  salesCost: true,
  payroll: true,
  expense: true,
  tax: true,
  cash: true,
  profitShare: true,
};
const entry = (
  sourceKey = "isolated-receipt",
  year = 2026,
  amountCents = 10000
) =>
  financeEntryInputSchema.parse({
    kind: "income",
    period: `${year}-01`,
    amountCents,
    description: "隔离数据库凭证",
    proof: "isolated-only-proof",
    sourceKey,
  });
let requestNumber = 0;
const request = () =>
  `isolated-request-${String(++requestNumber).padStart(12, "0")}`;

isolated(
  "financeEquity localhost-only transactional integration (never production)",
  () => {
    let pool: Pool;
    let service: ReturnType<typeof createFinanceEquityService>;
    const roster = [101, 102, 103, 104, 105, 106, 107, 108];
    async function count(table: string) {
      if (!/^finance_equity_(years|grants|audits)$/.test(table))
        throw new Error("bad fixture table");
      const [r] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT COUNT(*) AS n FROM ${table}`
      );
      return Number(r[0].n);
    }
    // Explicit per-test delegation, not a migration seed or a default legacy-role permission.
    // These two real service calls create two grant audits and control revision 2.
    async function delegateOperators() {
      for (const [adminUserId, canWrite, canReview] of [
        [103, true, false],
        [104, false, true],
      ] as const) {
        const meta = await service.meta(session(101));
        await service.grant(session(101), {
          adminUserId,
          canWrite,
          canReview,
          expectedRevision: meta.grantsRevision!,
          requestId: request(),
        });
      }
    }
    async function mutate(
      action: unknown,
      expectedRevision: number,
      actorId = 103,
      year = 2026,
      requestId = request()
    ) {
      return service.mutate(session(actorId), {
        year,
        expectedRevision,
        requestId,
        action: financeEquityActionSchema.parse(action),
      });
    }
    async function seededReviewedIncome(
      year = 2026
    ): Promise<FinanceEquityWorkspace> {
      let w = await mutate(
        { type: "entry.save", data: entry(`isolated-${year}`, year) },
        0,
        103,
        year
      );
      const id = w.store.entries[0].id;
      w = await mutate({ type: "entry.submit", id }, w.revision, 103, year);
      return mutate({ type: "entry.approve", id }, w.revision, 104, year);
    }
    async function ready(): Promise<FinanceEquityWorkspace> {
      await delegateOperators();
      let w = await seededReviewedIncome();
      w = await mutate(
        {
          type: "year.save",
          data: {
            checks,
            description: "全年凭证已核对",
            proof: "隔离年度凭据",
            taxNote: "隔离所得税已核对",
          },
        },
        w.revision
      );
      const certId = w.store.years[0].id;
      w = await mutate({ type: "year.submit", id: certId }, w.revision);
      w = await mutate({ type: "year.approve", id: certId }, w.revision, 104);
      w = await mutate(
        {
          type: "performance.save",
          data: {
            rows: roster.map(adminUserId => ({
              adminUserId,
              performance: adminUserId === 105 ? 10000 : 0,
              eligible: adminUserId === 105,
              evidence: `员工${adminUserId}全年隔离核对依据`,
            })),
            rosterComplete: true,
            annualScopeConfirmed: true,
            description: "全员及历史账号已核对",
            proof: "隔离业绩凭证",
          },
        },
        w.revision
      );
      const perfId = w.equity.performanceRecords[0].id;
      w = await mutate({ type: "performance.submit", id: perfId }, w.revision);
      w = await mutate(
        { type: "performance.approve", id: perfId },
        w.revision,
        104
      );
      w = await mutate(
        { type: "allocation.save", description: "全年独立核定分配" },
        w.revision
      );
      const allocationId = w.equity.allocationRecords[0].id;
      w = await mutate(
        { type: "allocation.submit", id: allocationId },
        w.revision
      );
      return mutate(
        { type: "allocation.approve", id: allocationId },
        w.revision,
        104
      );
    }
    const payment = (
      w: FinanceEquityWorkspace,
      grossCents = 1000,
      sourceKey = "isolated-bank-receipt"
    ) => ({
      type: "payment.save",
      data: {
        allocationId: w.equity.allocationRecords[0].id,
        adminUserId: 105,
        grossCents,
        taxCents: 10,
        paidDate: "2026-12-01",
        sourceKey,
        description: "仅已付款台账不调用银行",
        proof: "隔离已付款回单",
      },
    });
    beforeAll(async () => {
      // This guard is before any socket/credential access. Never reads generic DATABASE_URL.
      const url = new URL(dsn!);
      if (
        url.protocol !== "mysql:" ||
        url.hostname !== "127.0.0.1" ||
        url.port !== "13306" ||
        !/^\/finance_equity_isolated_[0-9]+$/.test(url.pathname)
      )
        throw new Error(
          "Finance integration requires explicit exclusive localhost isolated DSN"
        );
      pool = mysql.createPool({ uri: dsn!, connectionLimit: 10 });
      const connection = await pool.getConnection();
      try {
        await applyFinanceEquitySchema(connection);
        await connection.query(
          `CREATE TABLE IF NOT EXISTS admin_users (id INT PRIMARY KEY, status ENUM('active','disabled','locked') NOT NULL, sessionVersion INT NOT NULL, adminRole VARCHAR(32) NOT NULL, username VARCHAR(64) NOT NULL, displayName VARCHAR(128)) ENGINE=InnoDB`
        );
        await connection.query(
          `CREATE TABLE IF NOT EXISTS admin_staff_archives (id INT AUTO_INCREMENT PRIMARY KEY, adminUserId INT NOT NULL UNIQUE) ENGINE=InnoDB`
        );
      } finally {
        connection.release();
      }
      service = createFinanceEquityService(() => drizzle(pool));
    });
    beforeEach(async () => {
      await pool.query("DROP TRIGGER IF EXISTS isolated_finance_audit_fail");
      for (const table of [
        "finance_equity_audits",
        "finance_equity_grants",
        "finance_equity_years",
        "admin_staff_archives",
        "admin_users",
      ])
        await pool.query(`TRUNCATE TABLE ${table}`);
      for (const [id, role, status] of [
        [101, "super_admin", "active"],
        [102, "super_admin", "active"],
        [103, "finance", "active"],
        [104, "auditor", "active"],
        [105, "merchant_mgr", "active"],
        [106, "merchant_mgr", "active"],
        [107, "merchant_mgr", "disabled"],
        [108, "merchant_mgr", "locked"],
      ]) {
        await pool.query(
          "INSERT INTO admin_users(id,status,sessionVersion,adminRole,username,displayName) VALUES(?,?,1,?,?,?)",
          [id, status, role, `isolated-${id}`, `隔离员工${id}`]
        );
      }
      await pool.query(
        "INSERT INTO admin_staff_archives(adminUserId) VALUES(106)"
      );
    });
    afterAll(async () => {
      if (pool) {
        await pool.query("DROP TRIGGER IF EXISTS isolated_finance_audit_fail");
        await pool.end();
      }
    });

    it("migration is idempotent, exact and has no grants or business seeds", async () => {
      const connection = await pool.getConnection();
      try {
        expect(await applyFinanceEquitySchema(connection)).toMatchObject({
          seeds: 0,
        });
        expect(await applyFinanceEquitySchema(connection)).toMatchObject({
          engine: "InnoDB",
        });
      } finally {
        connection.release();
      }
      expect(await count("finance_equity_years")).toBe(0);
      expect(await count("finance_equity_grants")).toBe(0);
      expect(await count("finance_equity_audits")).toBe(0);
    });
    it("meta and mine for unprivileged staff never leak employee/grant/company data or create state", async () => {
      expect(await service.meta(session(105))).toEqual({
        companyId: "51dianzi-platform",
        companyName: "51电子平台",
        actorId: 105,
        isSuper: false,
        canRead: false,
        canWrite: false,
        canReview: false,
      });
      expect(await service.mine(session(105), 2026)).toEqual({
        year: 2026,
        actorId: 105,
        payroll: [],
        allocations: [],
        payments: [],
        pending: true,
      });
      await expect(service.workspace(session(105), 2026)).rejects.toMatchObject(
        { code: "FORBIDDEN" }
      );
      expect(await count("finance_equity_years")).toBe(0);
      for (const actorId of [103, 104]) {
        const meta = await service.meta(session(actorId));
        expect(meta).toMatchObject({
          isSuper: false,
          canRead: false,
          canWrite: false,
          canReview: false,
        });
        expect(meta.grants).toBeUndefined();
        expect(meta.employees).toBeUndefined();
        await expect(
          service.workspace(session(actorId), 2026)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      const superMeta = await service.meta(session(101));
      expect(superMeta).toMatchObject({
        isSuper: true,
        canRead: true,
        canWrite: true,
        canReview: true,
      });
      expect(superMeta.grants).toEqual([]);
      expect(superMeta.grantsRevision).toBe(0);
      expect(superMeta.employees?.find(e => e.id === 106)?.status).toBe(
        "archived"
      );
      expect(await count("finance_equity_years")).toBe(0);
      expect(await count("finance_equity_grants")).toBe(0);
      expect(await count("finance_equity_audits")).toBe(0);
    });
    it("rechecks real actor/session/archives in every transaction, including idempotent replay", async () => {
      await delegateOperators();
      const input = {
        year: 2026,
        expectedRevision: 0,
        requestId: request(),
        action: { type: "entry.save" as const, data: entry() },
      };
      await service.mutate(session(103), input);
      await pool.query("UPDATE admin_users SET sessionVersion=2 WHERE id=103");
      await expect(service.mutate(session(103), input)).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
      await expect(service.meta(session(106))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(service.mine(session(107), 2026)).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
      await expect(service.workspace(session(108), 2026)).rejects.toMatchObject(
        { code: "UNAUTHORIZED" }
      );
      await expect(
        service.meta({ adminUserId: 999, sessionVersion: 1 })
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      expect(await count("finance_equity_audits")).toBe(3);
    });
    it("accepts verified version zero only when database is also zero, rejects negative version", async () => {
      await pool.query("UPDATE admin_users SET sessionVersion=0 WHERE id=101");
      expect(
        (await service.meta({ adminUserId: 101, sessionVersion: 0 })).actorId
      ).toBe(101);
      await expect(service.meta(session(101))).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
      await expect(
        service.meta({ adminUserId: 101, sessionVersion: -1 })
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    });
    it("only real super delegates standalone grants, never writes legacy roles, and revoke is immediate", async () => {
      const [before] = await pool.query(
        "SELECT * FROM admin_users ORDER BY id"
      );
      const input = {
        adminUserId: 105,
        canWrite: true,
        canReview: true,
        expectedRevision: 0,
        requestId: request(),
      };
      await expect(service.grant(session(103), input)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const response = await service.grant(session(101), input);
      expect(response.revision).toBe(1);
      expect(await service.grant(session(101), input)).toEqual(response);
      const meta = await service.meta(session(105));
      expect(meta).toMatchObject({
        canRead: true,
        canWrite: true,
        canReview: true,
        isSuper: false,
      });
      expect(meta.grants).toBeUndefined();
      await mutate({ type: "entry.save", data: entry() }, 0, 105);
      await service.grant(session(102), {
        ...input,
        canWrite: false,
        canReview: false,
        expectedRevision: 1,
        requestId: request(),
      });
      await expect(
        mutate({ type: "entry.save", data: entry("new") }, 1, 105)
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const [after] = await pool.query("SELECT * FROM admin_users ORDER BY id");
      expect(after).toEqual(before);
      await expect(
        service.grant(session(101), {
          ...input,
          adminUserId: 106,
          expectedRevision: 2,
          requestId: request(),
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        service.grant(session(101), {
          ...input,
          adminUserId: 107,
          expectedRevision: 2,
          requestId: request(),
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
    it.each([
      { actorId: 103, role: "finance" },
      { actorId: 104, role: "auditor" },
    ])(
      "$role requires explicit delegation; partial/full false revokes immediately and replay never revives roles",
      async ({ actorId, role }) => {
        const [accountsBefore] = await pool.query(
          "SELECT * FROM admin_users ORDER BY id"
        );
        expect(await service.meta(session(actorId))).toMatchObject({
          canRead: false,
          canWrite: false,
          canReview: false,
          isSuper: false,
        });
        await expect(
          mutate({ type: "entry.save", data: entry() }, 0, actorId)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          mutate({ type: "entry.approve", id: "not-created" }, 0, actorId)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(await count("finance_equity_years")).toBe(0);
        expect(await count("finance_equity_grants")).toBe(0);
        expect(await count("finance_equity_audits")).toBe(0);

        const originalGrant = {
          adminUserId: actorId,
          canWrite: true,
          canReview: true,
          expectedRevision: 0,
          requestId: request(),
        };
        const delegated = await service.grant(session(101), originalGrant);
        expect(delegated.revision).toBe(1);
        expect(await service.meta(session(actorId))).toMatchObject({
          canRead: true,
          canWrite: true,
          canReview: true,
          isSuper: false,
        });
        const writeInput = {
          year: 2026,
          expectedRevision: 0,
          requestId: request(),
          action: { type: "entry.save" as const, data: entry() },
        };
        let w = await service.mutate(session(actorId), writeInput);
        const ownId = w.store.entries[0].id;
        w = await mutate(
          { type: "entry.submit", id: ownId },
          w.revision,
          actorId
        );
        w = await mutate({ type: "entry.approve", id: ownId }, w.revision, 102);
        w = await mutate(
          { type: "entry.save", data: entry("super-created-for-review") },
          w.revision,
          101
        );
        const reviewId = w.store.entries[1].id;
        w = await mutate(
          { type: "entry.submit", id: reviewId },
          w.revision,
          101
        );

        await service.grant(session(102), {
          ...originalGrant,
          canWrite: false,
          expectedRevision: 1,
          requestId: request(),
        });
        expect(await service.meta(session(actorId))).toMatchObject({
          canRead: true,
          canWrite: false,
          canReview: true,
          isSuper: false,
        });
        await expect(
          mutate(
            { type: "entry.save", data: entry("write-revoked") },
            w.revision,
            actorId
          )
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          service.mutate(session(actorId), writeInput)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect((await service.workspace(session(actorId), 2026)).revision).toBe(
          w.revision
        );
        const reviewInput = {
          year: 2026,
          expectedRevision: w.revision,
          requestId: request(),
          action: { type: "entry.approve" as const, id: reviewId },
        };
        w = await service.mutate(session(actorId), reviewInput);
        expect(w.store.entries[1].workflow.status).toBe("confirmed");

        await service.grant(session(101), {
          ...originalGrant,
          canReview: false,
          expectedRevision: 2,
          requestId: request(),
        });
        expect(await service.meta(session(actorId))).toMatchObject({
          canRead: true,
          canWrite: true,
          canReview: false,
          isSuper: false,
        });
        await expect(
          service.mutate(session(actorId), reviewInput)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          mutate(
            { type: "entry.return", id: reviewId, reason: "复核已撤销" },
            w.revision,
            actorId
          )
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        w = await mutate(
          { type: "entry.save", data: entry("write-still-delegated") },
          w.revision,
          actorId
        );

        const revoked = await service.grant(session(102), {
          ...originalGrant,
          canWrite: false,
          canReview: false,
          expectedRevision: 3,
          requestId: request(),
        });
        expect(revoked).toEqual({
          revision: 4,
          grants: [{ adminUserId: actorId, canWrite: false, canReview: false }],
        });
        const auditCount = await count("finance_equity_audits");
        // Replaying the original grant response is idempotent, not a re-grant.
        expect(await service.grant(session(101), originalGrant)).toEqual(
          delegated
        );
        const meta = await service.meta(session(actorId));
        expect(meta).toMatchObject({
          canRead: false,
          canWrite: false,
          canReview: false,
          isSuper: false,
        });
        expect(meta.employees).toBeUndefined();
        expect(meta.grants).toBeUndefined();
        await expect(
          service.workspace(session(actorId), 2026)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          service.mutate(session(actorId), writeInput)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          service.mutate(session(actorId), reviewInput)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          mutate(
            { type: "entry.save", data: entry("fully-revoked") },
            w.revision,
            actorId
          )
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          mutate({ type: "entry.approve", id: reviewId }, w.revision, actorId)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect((await service.workspace(session(102), 2026)).revision).toBe(
          w.revision
        );
        expect(await count("finance_equity_audits")).toBe(auditCount);
        const [persisted] = await pool.query<mysql.RowDataPacket[]>(
          "SELECT canWrite,canReview FROM finance_equity_grants WHERE adminUserId=?",
          [actorId]
        );
        expect(Number(persisted[0].canWrite)).toBe(0);
        expect(Number(persisted[0].canReview)).toBe(0);
        const [accountsAfter] = await pool.query(
          "SELECT * FROM admin_users ORDER BY id"
        );
        expect(accountsAfter).toEqual(accountsBefore);
        const [account] = await pool.query<mysql.RowDataPacket[]>(
          "SELECT adminRole FROM admin_users WHERE id=?",
          [actorId]
        );
        expect(account[0].adminRole).toBe(role);
      }
    );
    it("global requestId replays exact normalized payload across revisions and rejects reuse across years/actors", async () => {
      await delegateOperators();
      const requestId = request();
      const action = { type: "entry.save", data: entry() };
      const first = await mutate(action, 0, 103, 2026, requestId);
      first.store.entries[0].data.amountCents = 999;
      const second = await mutate(action, 0, 103, 2026, requestId);
      expect(second.store.entries[0].data.amountCents).toBe(10000);
      expect(second.revision).toBe(1);
      await expect(
        mutate(
          { type: "entry.save", data: entry("other", 2027) },
          0,
          103,
          2027,
          requestId
        )
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(
        mutate(action, 0, 101, 2026, requestId)
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(
        mutate({ ...action, data: entry("changed") }, 0, 103, 2026, requestId)
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await count("finance_equity_audits")).toBe(3);
      const [rows] = await pool.query<mysql.RowDataPacket[]>(
        "SELECT companyId,year,revision FROM finance_equity_years ORDER BY year"
      );
      expect(rows).toEqual([
        { companyId: "51dianzi-platform", year: 0, revision: 2 },
        { companyId: "51dianzi-platform", year: 2026, revision: 1 },
      ]);
    });
    it("rejects a repeated source in another accounting year atomically", async () => {
      await delegateOperators();
      await mutate(
        { type: "entry.save", data: entry("cross-year-source", 2025) },
        0,
        103,
        2025
      );
      await expect(
        mutate(
          {
            type: "entry.import",
            rows: [
              entry("new-good-source", 2026),
              entry("cross-year-source", 2026),
            ],
          },
          0,
          103,
          2026
        )
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(
        (await service.workspace(session(104), 2026)).store.entries
      ).toEqual([]);
      expect(await count("finance_equity_audits")).toBe(3);
    });
    it("serializes year revisions: concurrent commands produce one success and one conflict", async () => {
      await delegateOperators();
      await mutate({ type: "entry.save", data: entry() }, 0);
      const outcomes = await Promise.allSettled([
        mutate({ type: "entry.save", data: entry("parallel-1") }, 1, 103),
        mutate({ type: "entry.save", data: entry("parallel-2") }, 1, 101),
      ]);
      expect(outcomes.filter(r => r.status === "fulfilled")).toHaveLength(1);
      const rejected = outcomes.find(
        r => r.status === "rejected"
      ) as PromiseRejectedResult;
      expect(rejected.reason.code).toBe("CONFLICT");
      expect((await service.workspace(session(104), 2026)).revision).toBe(2);
      expect(await count("finance_equity_audits")).toBe(4);
    });
    it("concurrent same request gets one durable command and same response", async () => {
      await delegateOperators();
      const requestId = request();
      const action = { type: "entry.save", data: entry() };
      const responses = await Promise.all([
        mutate(action, 0, 103, 2026, requestId),
        mutate(action, 0, 103, 2026, requestId),
      ]);
      expect(responses[0]).toEqual(responses[1]);
      expect(await count("finance_equity_audits")).toBe(3);
    });
    it("audit and business writes roll back together on database audit failure", async () => {
      await delegateOperators();
      const first = await mutate({ type: "entry.save", data: entry() }, 0);
      await pool.query(
        "CREATE TRIGGER isolated_finance_audit_fail BEFORE INSERT ON finance_equity_audits FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='isolated audit failure'"
      );
      await expect(
        mutate({ type: "entry.save", data: entry("rollback") }, first.revision)
      ).rejects.toThrow();
      await pool.query("DROP TRIGGER isolated_finance_audit_fail");
      expect((await service.workspace(session(104), 2026)).revision).toBe(1);
      expect(await count("finance_equity_audits")).toBe(3);
      expect(
        (await service.workspace(session(104), 2026)).store.entries
      ).toHaveLength(1);
    });
    it("requires independent super review, and own-payroll beneficiary cannot approve", async () => {
      await delegateOperators();
      let w = await mutate({ type: "entry.save", data: entry() }, 0, 101);
      const id = w.store.entries[0].id;
      w = await mutate({ type: "entry.submit", id }, w.revision, 101);
      await expect(
        mutate({ type: "entry.approve", id }, w.revision, 101)
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      w = await mutate({ type: "entry.approve", id }, w.revision, 102);
      w = await mutate(
        {
          type: "entry.save",
          data: {
            ...entry("payroll", 2026, 1200),
            kind: "payroll",
            beneficiaryId: 104,
            grossCents: 1000,
            commissionCents: 100,
            employerCostCents: 200,
            taxCents: 100,
            personalDeductionsCents: 50,
          },
        },
        w.revision
      );
      const payrollId = w.store.entries[1].id;
      w = await mutate({ type: "entry.submit", id: payrollId }, w.revision);
      await expect(
        mutate({ type: "entry.approve", id: payrollId }, w.revision, 104)
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await mutate({ type: "entry.approve", id: payrollId }, w.revision, 102);
      const mine = await service.mine(session(104), 2026);
      expect(mine.payroll[0].netCents).toBe(850);
      expect(JSON.stringify(mine)).not.toContain("income");
    });
    it("runs year/performance/allocation/payment independently, preserves review reserve and locks confirmed source", async () => {
      let w = await ready();
      expect(w.profit).toMatchObject({
        income: 10000,
        distributionBaseCents: 10000,
        poolCents: 2000,
      });
      const mine = await service.mine(session(105), 2026);
      expect(mine.allocations[0]).toMatchObject({
        grossCents: 2000,
        sharePercent: "100.000000",
        performanceCents: 10000,
      });
      expect(JSON.stringify(mine)).not.toMatch(
        /poolCents|distributionBaseCents|totalPerformance|隔离员工101/
      );
      w = await mutate(payment(w, 1500), w.revision);
      const first = w.equity.payments[0].id;
      expect((await service.mine(session(105), 2026)).payments).toEqual([]);
      w = await mutate({ type: "payment.submit", id: first }, w.revision);
      expect((await service.mine(session(105), 2026)).payments[0].status).toBe(
        "review"
      );
      await expect(
        mutate(payment(w, 600, "overflow"), w.revision)
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(
        mutate(
          {
            type: "entry.correct",
            id: w.store.entries[0].id,
            reason: "替换来源",
            data: entry("isolated-2026", 2026, 20000),
          },
          w.revision
        )
      ).rejects.toMatchObject({ code: "CONFLICT" });
      w = await mutate({ type: "payment.approve", id: first }, w.revision, 104);
      expect(w.equity.payments[0].netCents).toBe(1490);
      await expect(
        mutate(
          {
            type: "performance.save",
            data: {
              ...w.equity.performanceRecords[0].input,
              correctionReason: "不准更换",
            },
          },
          w.revision
        )
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect((await service.mine(session(105), 2026)).payments[0].status).toBe(
        "confirmed"
      );
      const [audits] = await pool.query<mysql.RowDataPacket[]>(
        "SELECT action,beforeData,afterData,requestHash FROM finance_equity_audits ORDER BY id"
      );
      expect(audits[audits.length - 1].action).toBe("payment.approve");
      expect(audits[audits.length - 1].requestHash).toMatch(/^[a-f0-9]{64}$/);
    });
    it("reserves concurrent payment submissions without overpaying", async () => {
      let w = await ready();
      w = await mutate(payment(w, 1500, "reserve-1"), w.revision);
      w = await mutate(payment(w, 1500, "reserve-2"), w.revision);
      const ids = w.equity.payments.map(p => p.id);
      const outcomes = await Promise.allSettled(
        ids.map(id => mutate({ type: "payment.submit", id }, w.revision))
      );
      expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1);
      const latest = await service.workspace(session(104), 2026);
      const pending = latest.equity.payments.find(
        p => p.workflow.status === "draft"
      )!;
      await expect(
        mutate({ type: "payment.submit", id: pending.id }, latest.revision)
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
    it("cash uses paid date across accounting years without moving profit period", async () => {
      await delegateOperators();
      let w = await mutate(
        {
          type: "entry.save",
          data: {
            ...entry("previous-income", 2025, 9000),
            paidCents: 8000,
            paidDate: "2026-02-02",
          },
        },
        0,
        103,
        2025
      );
      const id = w.store.entries[0].id;
      w = await mutate({ type: "entry.submit", id }, w.revision, 103, 2025);
      await mutate({ type: "entry.approve", id }, w.revision, 104, 2025);
      const current = await service.workspace(session(104), 2026);
      expect(current.cashInCents).toBe(8000);
      expect(current.profit.income).toBe(0);
      expect(current.monthly[1].cashInCents).toBe(8000);
      const prior = await service.workspace(session(104), 2025);
      expect(prior.profit.income).toBe(9000);
      expect(prior.cashInCents).toBe(0);
    });
    it("factory rejects BFF-only identity/browser actor and uses real injected procedures without importing root", async () => {
      const t = initTRPC
        .context<TrpcContext>()
        .create({ transformer: superjson });
      const procedure = t.procedure.use(({ ctx, next }) => {
        if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
        return next({ ctx: { ...ctx, user: ctx.user } });
      });
      const router = createFinanceEquityRouter({
        router: t.router,
        procedure,
        database: () => drizzle(pool),
      });
      const context = (id: number, adminAccount: unknown) =>
        ({
          req: {},
          res: {},
          user: { id, role: "admin" },
          adminAccount,
        }) as unknown as TrpcContext;
      await expect(
        router.createCaller(context(105, null)).meta()
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      await expect(
        router
          .createCaller({
            ...context(105, { id: 101, sessionVersion: 1 }),
            user: { id: 105, role: "user" } as never,
          })
          .meta()
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      const caller = router.createCaller(
        context(99999, { id: 105, sessionVersion: 1, adminRole: "super_admin" })
      );
      expect((await caller.meta()).actorId).toBe(105);
      expect((await caller.meta()).canWrite).toBe(false);
      await expect(
        caller.mine({ year: 2026, actorId: 101 } as never)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      const superCaller = router.createCaller(
        context(99999, {
          id: 101,
          sessionVersion: 1,
          adminRole: "merchant_mgr",
        })
      );
      expect((await superCaller.meta()).isSuper).toBe(true);
    });
    it("validates persisted JSON and rejects schema column/index mismatches instead of repairing old tables", async () => {
      let w = await ready();
      const [rows] = await pool.query<mysql.RowDataPacket[]>(
        "SELECT data FROM finance_equity_years WHERE year=2026"
      );
      const state =
        typeof rows[0].data === "string"
          ? JSON.parse(rows[0].data)
          : rows[0].data;
      state.certifications[0].snapshot.profit.income++;
      await pool.query(
        "UPDATE finance_equity_years SET data=? WHERE year=2026",
        [JSON.stringify(state)]
      );
      await expect(service.workspace(session(104), 2026)).rejects.toMatchObject(
        { code: "INTERNAL_SERVER_ERROR" }
      );
      const connection = await pool.getConnection();
      try {
        await connection.query(
          "CREATE INDEX isolated_unexpected_index ON finance_equity_grants(updatedBy)"
        );
        await expect(verifyFinanceEquitySchema(connection)).rejects.toThrow(
          /indexes/
        );
        await connection.query(
          "DROP INDEX isolated_unexpected_index ON finance_equity_grants"
        );
        expect(await verifyFinanceEquitySchema(connection)).toMatchObject({
          seeds: 0,
        });
      } finally {
        connection.release();
      }
    });
  }
);
