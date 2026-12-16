import { describe, expect, it } from "vitest";
import {
  financeEntryInputSchema,
  financeEquityMutationSchema,
  financeEquityActionSchema,
  financePerformanceInputSchema,
  MONEY_LIMIT,
  type FinanceEquityAction,
  type FinanceEntry,
  type FinanceYearState,
  type FinanceEmployee,
  type FinanceEquityGrant,
} from "../shared/financeEquity";
import {
  applyFinanceAction,
  allocateFinancePool,
  calculateFinanceProfit,
  calculateFinanceCash,
  financeCapabilities,
  financeMine,
  financeSnapshotHash,
  financeWorkspace,
  emptyFinanceYear,
  validateFinanceYear,
} from "./financeEquityService";

const roster: FinanceEmployee[] = [
  { id: 101, name: "隔离经办", status: "active" },
  { id: 102, name: "隔离复核", status: "active" },
  { id: 105, name: "隔离员工", status: "active" },
  { id: 106, name: "隔离历史员工", status: "archived" },
];
let next = 0;
function run(
  s: FinanceYearState,
  a: unknown,
  actorId = 101,
  role = "super_admin",
  grant?: FinanceEquityGrant
) {
  return applyFinanceAction(s, financeEquityActionSchema.parse(a), {
    actorId,
    capabilities: financeCapabilities(role, grant),
    employees: roster,
    now: "2026-12-02T01:00:00.000Z",
    newId: () => `isolated-${++next}`,
  });
}
const baseEntry = (sourceKey = "isolated-income", amountCents = 10000) =>
  financeEntryInputSchema.parse({
    kind: "income",
    period: "2026-01",
    amountCents,
    description: "隔离凭证",
    proof: "isolated-proof",
    sourceKey,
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
function confirmedEntry(data = baseEntry()): FinanceEntry {
  return {
    id: `isolated-${++next}`,
    version: 1,
    data,
    workflow: {
      status: "confirmed",
      createdBy: 101,
      lastEditedBy: 101,
      submittedBy: 101,
      reviewedBy: 102,
      submittedAt: "2026-12-02T01:00:00.000Z",
      reviewedAt: "2026-12-02T01:00:00.000Z",
      createdAt: "2026-12-02T01:00:00.000Z",
      updatedAt: "2026-12-02T01:00:00.000Z",
    },
  };
}
function ready(): FinanceYearState {
  let s = emptyFinanceYear(2026);
  s.entries.push(confirmedEntry());
  s = run(s, {
    type: "year.save",
    data: {
      checks,
      description: "全年已核对",
      proof: "隔离证据",
      taxNote: "企业所得税已核对",
    },
  });
  s = run(s, { type: "year.submit", id: s.certifications[0].id });
  s = run(s, { type: "year.approve", id: s.certifications[0].id }, 102);
  s = run(s, {
    type: "performance.save",
    data: {
      rows: roster.map(e => ({
        adminUserId: e.id,
        performance: e.id === 105 ? 10 : 0,
        eligible: e.id === 105,
        evidence: "本人全年业务依据",
      })),
      rosterComplete: true,
      annualScopeConfirmed: true,
      description: "年度全员核对",
      proof: "隔离业绩证据",
    },
  });
  s = run(s, { type: "performance.submit", id: s.performanceRecords[0].id });
  s = run(
    s,
    { type: "performance.approve", id: s.performanceRecords[0].id },
    102
  );
  s = run(s, { type: "allocation.save", description: "按核定年度分配" });
  s = run(s, { type: "allocation.submit", id: s.allocationRecords[0].id });
  return run(
    s,
    { type: "allocation.approve", id: s.allocationRecords[0].id },
    102
  );
}
function payment(s: FinanceYearState, amount = 1000, key = "isolated-payment") {
  return {
    type: "payment.save",
    data: {
      allocationId: s.allocationRecords[0].id,
      adminUserId: 105,
      grossCents: amount,
      taxCents: 10,
      paidDate: "2026-12-01",
      sourceKey: key,
      description: "已付款台账",
      proof: "隔离回单",
    },
  };
}

describe("financeEquity strict money and RPC input", () => {
  it("rejects decimals, negatives, unsafe amount, browser identity and unknown actions", () => {
    for (const amountCents of [
      0.1,
      -1,
      MONEY_LIMIT + 1,
      Number.MAX_SAFE_INTEGER,
    ])
      expect(() => baseEntry("x", amountCents)).toThrow();
    expect(() =>
      financeEquityMutationSchema.parse({
        year: 2026,
        expectedRevision: 0,
        requestId: "isolated-request-123",
        actorId: 101,
        action: { type: "entry.save", data: baseEntry() },
      })
    ).toThrow();
    expect(() =>
      financeEquityActionSchema.parse({ type: "anything" })
    ).toThrow();
  });
  it("requires company payroll cost and treats commission as a gross subset", () => {
    const data = {
      kind: "payroll",
      period: "2026-01",
      amountCents: 1300,
      grossCents: 1000,
      commissionCents: 200,
      employerCostCents: 300,
      taxCents: 100,
      personalDeductionsCents: 50,
      beneficiaryId: 105,
      description: "工资核对",
      proof: "隔离工资表",
      sourceKey: "payroll-test",
    };
    expect(financeEntryInputSchema.parse(data).paidCents).toBe(0);
    expect(() =>
      financeEntryInputSchema.parse({ ...data, amountCents: 1500 })
    ).toThrow();
    expect(() =>
      financeEntryInputSchema.parse({ ...data, commissionCents: 1001 })
    ).toThrow();
    expect(() =>
      financeEntryInputSchema.parse({ ...data, taxCents: 999 })
    ).toThrow();
    expect(() =>
      financeEntryInputSchema.parse({ ...baseEntry(), beneficiaryId: 105 })
    ).toThrow();
  });
  it("validates paid amounts and calendar dates independently of period", () => {
    expect(() =>
      financeEntryInputSchema.parse({ ...baseEntry(), paidCents: 1 })
    ).toThrow();
    expect(() =>
      financeEntryInputSchema.parse({
        ...baseEntry(),
        paidCents: 10001,
        paidDate: "2026-01-01",
      })
    ).toThrow();
    expect(() =>
      financeEntryInputSchema.parse({
        ...baseEntry(),
        paidCents: 1,
        paidDate: "2026-02-30",
      })
    ).toThrow();
    expect(
      financeEntryInputSchema.parse({
        ...baseEntry(),
        paidCents: 1,
        paidDate: "2027-01-01",
      }).paidDate
    ).toBe("2027-01-01");
    expect(() =>
      financeEquityActionSchema.parse({
        type: "payment.save",
        data: { ...payment(ready()).data, taxCents: 1001 },
      })
    ).toThrow();
  });
});

describe("financeEquity accounting and exact distribution", () => {
  it("counts confirmed only and excludes asset/deposit/prepayment from profit", () => {
    const amounts = {
      income: 100000,
      salesCost: 20000,
      payroll: 10000,
      expense: 5000,
      incomeTax: 2000,
      otherIncome: 5000,
      otherExpense: 1000,
      profitShare: 7000,
      asset: 9999,
      deposit: 9000,
      prepayment: 8000,
    };
    const entries = Object.entries(amounts).map(([kind, amountCents]) =>
      confirmedEntry(
        financeEntryInputSchema.parse({
          ...baseEntry(kind, amountCents),
          kind,
          ...(kind === "payroll"
            ? {
                grossCents: 9000,
                employerCostCents: 1000,
                commissionCents: 1000,
                taxCents: 0,
                personalDeductionsCents: 0,
                beneficiaryId: 105,
              }
            : {}),
        })
      )
    );
    const draft = confirmedEntry(baseEntry("draft", 999999));
    draft.workflow.status = "draft";
    entries.push(draft);
    const p = calculateFinanceProfit(entries);
    expect(p.netProfitCents).toBe(60000);
    expect(p.distributionBaseCents).toBe(67000);
    expect(p.poolCents).toBe(13400);
    expect(p.payroll).toBe(10000);
    expect(
      calculateFinanceProfit([
        confirmedEntry(
          financeEntryInputSchema.parse({
            ...baseEntry("loss", 1000),
            kind: "expense",
          })
        ),
      ]).poolCents
    ).toBe(0);
  });
  it("uses paid dates for cash and period for monthly profit, with asset cash out", () => {
    const s = emptyFinanceYear(2026);
    s.entries.push(
      confirmedEntry(
        financeEntryInputSchema.parse({
          ...baseEntry(),
          paidCents: 10000,
          paidDate: "2026-02-01",
        })
      )
    );
    s.entries.push(
      confirmedEntry(
        financeEntryInputSchema.parse({
          ...baseEntry("asset", 5000),
          kind: "asset",
          paidCents: 5000,
          paidDate: "2026-03-01",
        })
      )
    );
    const w = financeWorkspace(s, 1);
    expect(w.profit.netProfitCents).toBe(10000);
    expect(w.cashInCents).toBe(10000);
    expect(w.cashOutCents).toBe(5000);
    expect(w.monthly[0].profit.income).toBe(10000);
    expect(w.monthly[1].cashInCents).toBe(10000);
    expect(w.monthly[1].profit.income).toBe(0);
    expect(calculateFinanceCash(s.entries, "2027").cashInCents).toBe(0);
  });
  it("allocates exact integer cents by stable employee id even on ties and very large intermediates", () => {
    const s = ready(),
      p = structuredClone(s.performanceRecords[0]);
    p.input.rows = [105, 102, 101, 106].map(adminUserId => ({
      adminUserId,
      performance: MONEY_LIMIT / 4,
      eligible: adminUserId !== 106,
      evidence: "隔离核定",
    }));
    const split = allocateFinancePool(2, p);
    expect(split.rows.map(r => [r.adminUserId, r.grossCents])).toEqual([
      [101, 1],
      [102, 1],
      [105, 0],
      [106, 0],
    ]);
    const large = allocateFinancePool(MONEY_LIMIT, p);
    expect(large.rows.reduce((n, r) => n + BigInt(r.grossCents), 0n)).toBe(
      BigInt(MONEY_LIMIT)
    );
    p.input.rows.forEach(r => {
      r.performance = 0;
    });
    expect(() => allocateFinancePool(1, p)).toThrow(/总额为零/);
    expect(allocateFinancePool(0, p).rows.every(r => r.grossCents === 0)).toBe(
      true
    );
  });
  it("checks randomized largest-remainder sums and ordering with BigInt", () => {
    const p = ready().performanceRecords[0];
    for (let n = 1; n <= 80; n++) {
      const perf = structuredClone(p);
      perf.input.rows = roster
        .map((e, i) => ({
          adminUserId: e.id,
          eligible: true,
          performance: ((n * (i + 7)) % 97) + 1,
          evidence: "隔离性能核定",
        }))
        .reverse();
      const pool = n * 137;
      const r = allocateFinancePool(pool, perf);
      expect(r.rows.reduce((sum, e) => sum + BigInt(e.grossCents), 0n)).toBe(
        BigInt(pool)
      );
      expect(r.rows.map(e => e.adminUserId)).toEqual([101, 102, 105, 106]);
    }
  });
});

describe("financeEquity review, freezes, privacy and version correction", () => {
  it("only super automatically reads/writes/reviews, even with explicit false grants", () => {
    const full = {
      canRead: true,
      canWrite: true,
      canReview: true,
      isSuper: true,
    };
    expect(financeCapabilities("super_admin")).toEqual(full);
    expect(
      financeCapabilities("super_admin", {
        adminUserId: 105,
        canWrite: false,
        canReview: false,
      })
    ).toEqual(full);
  });
  it("all other roles use explicit grants only; false independently revokes each permission", () => {
    for (const role of [
      "finance",
      "auditor",
      "merchant_mgr",
      "admin",
      "unknown",
    ]) {
      expect(financeCapabilities(role)).toEqual({
        canRead: false,
        canWrite: false,
        canReview: false,
        isSuper: false,
      });
      for (const canWrite of [false, true])
        for (const canReview of [false, true])
          expect(
            financeCapabilities(role, { adminUserId: 105, canWrite, canReview })
          ).toEqual({
            canRead: canWrite || canReview,
            canWrite,
            canReview,
            isSuper: false,
          });
    }
  });
  it("ungranted or revoked finance/auditor roles cannot write or review domain actions", () => {
    let s = run(emptyFinanceYear(2026), {
      type: "entry.save",
      data: baseEntry(),
    });
    const id = s.entries[0].id;
    s = run(s, { type: "entry.submit", id });
    for (const role of ["finance", "auditor"]) {
      const fullGrant = { adminUserId: 102, canWrite: true, canReview: true };
      expect(
        run(s, { type: "entry.approve", id }, 102, role, fullGrant).entries[0]
          .workflow.status
      ).toBe("confirmed");
      expect(
        run(
          s,
          { type: "entry.save", data: baseEntry("granted") },
          102,
          role,
          fullGrant
        ).entries
      ).toHaveLength(2);
      for (const grant of [
        undefined,
        { ...fullGrant, canWrite: false, canReview: false },
      ]) {
        expect(() =>
          run(
            s,
            { type: "entry.save", data: baseEntry("denied") },
            102,
            role,
            grant
          )
        ).toThrow(/无本模块/);
        expect(() =>
          run(s, { type: "entry.approve", id }, 102, role, grant)
        ).toThrow(/无本模块/);
      }
      expect(() =>
        run(s, { type: "entry.save", data: baseEntry("denied") }, 102, role, {
          ...fullGrant,
          canWrite: false,
        })
      ).toThrow(/无本模块/);
      expect(() =>
        run(s, { type: "entry.approve", id }, 102, role, {
          ...fullGrant,
          canReview: false,
        })
      ).toThrow(/无本模块/);
    }
  });
  it("allows creator, final editor, submitter and own-payroll self-review when authorized", () => {
    let s = run(emptyFinanceYear(2026), {
      type: "entry.save",
      data: baseEntry(),
    });
    const id = s.entries[0].id;
    s = run(s, { type: "entry.save", id, data: baseEntry() }, 102);
    s = run(s, { type: "entry.submit", id }, 105);
    for (const actor of [101, 102, 105]) {
      const approved = run(s, { type: "entry.approve", id }, actor);
      expect(approved.entries[0].workflow.status).toBe("confirmed");
      expect(approved.entries[0].workflow.reviewedBy).toBe(actor);
    }
    let payroll = run(emptyFinanceYear(2026), {
      type: "entry.save",
      data: {
        ...baseEntry("wages", 1200),
        kind: "payroll",
        beneficiaryId: 102,
        grossCents: 1000,
        commissionCents: 100,
        employerCostCents: 200,
        taxCents: 100,
        personalDeductionsCents: 0,
      },
    });
    payroll = run(payroll, { type: "entry.submit", id: payroll.entries[0].id });
    const selfApprovedPayroll = run(
      payroll,
      { type: "entry.approve", id: payroll.entries[0].id },
      102
    );
    expect(selfApprovedPayroll.entries[0].workflow.status).toBe("confirmed");
    expect(selfApprovedPayroll.entries[0].workflow.reviewedBy).toBe(102);
  });
  it("returns to draft with reason and cannot skip review or overwrite confirmed", () => {
    let s = run(emptyFinanceYear(2026), {
      type: "entry.save",
      data: baseEntry(),
    });
    const id = s.entries[0].id;
    expect(() => run(s, { type: "entry.approve", id }, 102)).toThrow(/待审核/);
    s = run(s, { type: "entry.submit", id });
    s = run(s, { type: "entry.return", id, reason: "补充凭证" }, 102);
    expect(s.entries[0].workflow.returnReason).toBe("补充凭证");
    expect(s.entries[0].workflow.status).toBe("draft");
    s = run(s, { type: "entry.submit", id });
    s = run(s, { type: "entry.approve", id }, 102);
    expect(() => run(s, { type: "entry.save", id, data: baseEntry() })).toThrow(
      /草稿/
    );
  });
  it("requires all reviewed documents, seven checks, tax note and complete historical roster", () => {
    const s = run(emptyFinanceYear(2026), {
      type: "entry.save",
      data: baseEntry(),
    });
    const cert = {
      type: "year.save",
      data: {
        checks,
        description: "核定",
        proof: "隔离凭据",
        taxNote: "已核对",
      },
    };
    expect(() => run(s, cert)).toThrow(/全部单据/);
    expect(() =>
      run(emptyFinanceYear(2026), {
        ...cert,
        data: { ...cert.data, checks: { ...checks, cash: false } },
      })
    ).toThrow();
    expect(() =>
      financePerformanceInputSchema.parse({
        rows: [],
        rosterComplete: true,
        annualScopeConfirmed: true,
        description: "核对",
        proof: "隔离",
      })
    ).toThrow();
    expect(() =>
      run(emptyFinanceYear(2026), {
        type: "performance.save",
        data: {
          rows: [
            {
              adminUserId: 101,
              performance: 1,
              eligible: true,
              evidence: "隔离",
            },
          ],
          rosterComplete: true,
          annualScopeConfirmed: true,
          description: "核对",
          proof: "隔离",
        },
      })
    ).toThrow(/覆盖全部/);
  });
  it("keeps frozen snapshots unchanged and marks old equity stale before any confirmed payment", () => {
    let s = ready();
    const snapshot = structuredClone(s.certifications[0].snapshot),
      oldAllocation = s.allocationRecords[0].id;
    s = run(s, {
      type: "entry.correct",
      id: s.entries[0].id,
      reason: "补记真实收入",
      data: baseEntry("isolated-income", 20000),
    });
    expect(s.certifications[0].snapshot).toEqual(snapshot);
    expect(s.allocationRecords[0].stale).toBe(true);
    expect(s.entries[1].correctionReason).toBe("补记真实收入");
    expect(() =>
      run(s, {
        type: "payment.save",
        data: { ...payment(s).data, allocationId: oldAllocation },
      })
    ).toThrow(/失效/);
    s = run(s, { type: "entry.submit", id: s.entries[1].id });
    s = run(s, { type: "entry.approve", id: s.entries[1].id }, 102);
    expect(s.entries[0].supersededBy).toBe(s.entries[1].id);
    expect(calculateFinanceProfit(s.entries).income).toBe(20000);
    s = run(s, {
      type: "year.save",
      data: {
        checks,
        description: "更正核定",
        proof: "隔离凭证",
        taxNote: "已重新核对",
        correctionReason: "补记收入",
      },
    });
    expect(s.certifications[1].version).toBe(2);
    expect(s.certifications[0].snapshot).toEqual(snapshot);
  });
  it("payroll.save invalidates frozen financial/allocation snapshots and respects annual review freezes", () => {
    const state = ready();
    const before = structuredClone(state);
    const action = {
      type: "payroll.save",
      rows: [
        {
          data: {
            ...baseEntry("monthly-payroll", 1300),
            kind: "payroll",
            beneficiaryId: 105,
            grossCents: 1000,
            commissionCents: 200,
            employerCostCents: 300,
            taxCents: 100,
            personalDeductionsCents: 50,
          },
        },
      ],
    };
    const changed = run(state, action);
    expect(changed.certifications[0].stale).toBe(true);
    expect(changed.allocationRecords[0].stale).toBe(true);
    expect(changed.certifications[0].snapshot).toEqual(
      before.certifications[0].snapshot
    );
    expect(state).toEqual(before);
    let reviewing = run(state, {
      type: "year.save",
      data: { ...state.certifications[0].input, correctionReason: "核定更正" },
    });
    reviewing = run(reviewing, {
      type: "year.submit",
      id: reviewing.certifications[1].id,
    });
    const reviewBefore = structuredClone(reviewing);
    expect(() => run(reviewing, action)).toThrow(/财务单据被冻结/);
    expect(reviewing).toEqual(reviewBefore);
  });
  it("locks source and allocation at payment review; reserves review plus confirmed gross", () => {
    let s = ready();
    s = run(s, payment(s, 1500));
    const first = s.payments[0].id;
    s = run(s, { type: "payment.submit", id: first });
    expect(() =>
      run(s, { type: "entry.save", data: baseEntry("new") })
    ).toThrow(/锁定/);
    const payrollAction = {
      type: "payroll.save",
      rows: [
        {
          data: {
            ...baseEntry("locked-payroll", 1300),
            kind: "payroll",
            beneficiaryId: 105,
            grossCents: 1000,
            commissionCents: 200,
            employerCostCents: 300,
            taxCents: 100,
            personalDeductionsCents: 50,
          },
        },
      ],
    };
    expect(() => run(s, payrollAction)).toThrow(/锁定/);
    expect(() =>
      run(s, {
        type: "allocation.save",
        description: "试图替换",
        correctionReason: "更正",
      })
    ).toThrow(/锁定/);
    expect(() => run(s, payment(s, 600, "second"))).toThrow(/超过个人/);
    expect(
      run(s, { type: "payment.approve", id: first }, 105).payments[0].workflow
        .status
    ).toBe("confirmed");
    s = run(s, { type: "payment.approve", id: first }, 102);
    expect(s.payments[0].netCents).toBe(1490);
    expect(() => run(s, payrollAction)).toThrow(/锁定/);
    expect(() =>
      run(s, {
        type: "year.save",
        data: {
          checks,
          description: "更正",
          proof: "隔离",
          taxNote: "已核对",
          correctionReason: "修正",
        },
      })
    ).toThrow(/锁定/);
  });
  it("separates payment save from reservation and return releases reservation", () => {
    let s = ready();
    s = run(s, payment(s, 1500));
    s = run(s, payment(s, 1500, "second"));
    s = run(s, { type: "payment.submit", id: s.payments[0].id });
    expect(() =>
      run(s, { type: "payment.submit", id: s.payments[1].id })
    ).toThrow(/超过个人/);
    s = run(
      s,
      { type: "payment.return", id: s.payments[0].id, reason: "补回单" },
      102
    );
    s = run(s, { type: "payment.submit", id: s.payments[1].id });
    expect(s.payments[1].workflow.status).toBe("review");
  });
  it("mine gives only own net payroll, frozen performance/ratio and entitlement, no company data", () => {
    const s = ready();
    const mine = financeMine(s, 105);
    expect(mine.allocations[0]).toMatchObject({
      grossCents: 2000,
      performanceCents: 10,
      sharePercent: "100.000000",
      evidence: "本人全年业务依据",
      version: 1,
    });
    expect(mine.pending).toBe(false);
    const json = JSON.stringify(mine);
    for (const secret of [
      "poolCents",
      "totalPerformance",
      "distributionBaseCents",
      "income",
      "roster",
      "隔离经办",
    ])
      expect(json).not.toContain(secret);
    mine.allocations[0].grossCents = 999999;
    expect(financeMine(s, 105).allocations[0].grossCents).toBe(2000);
    expect(financeMine(s, 999).allocations).toEqual([]);
  });
  it("detects mutated cached JSON snapshots, invalid JSON fields and recomputed fake allocations", () => {
    const s = ready(),
      corrupted = structuredClone(s);
    corrupted.certifications[0].snapshot.profit.income++;
    expect(() => validateFinanceYear(corrupted)).toThrow(/完整性/);
    const forged = structuredClone(s);
    forged.allocationRecords[0].snapshot.rows[0].grossCents++;
    forged.allocationRecords[0].snapshotHash = financeSnapshotHash(
      forged.allocationRecords[0].snapshot
    );
    expect(() => validateFinanceYear(forged)).toThrow(/完整性/);
    expect(() => validateFinanceYear({ ...s, actorId: 101 })).toThrow();
    const out = financeWorkspace(s, 1);
    out.store.years[0].snapshot.profit.income++;
    expect(financeWorkspace(s, 1).profit.income).toBe(10000);
  });
  it("deduplicates templates by stable id/month and validates entire imports atomically", () => {
    let s = run(emptyFinanceYear(2026), {
      type: "template.save",
      name: "月租",
      entry: { ...baseEntry("rent"), kind: "expense" },
      active: true,
    });
    s = run(s, { type: "template.generate", month: 3 });
    const once = s.entries.length;
    s = run(s, { type: "template.generate", month: 3 });
    expect(s.entries.length).toBe(once);
    expect(s.entries[0].data.paidCents).toBe(0);
    const before = structuredClone(s);
    expect(() =>
      run(s, {
        type: "entry.import",
        rows: [baseEntry("same"), baseEntry("same")],
      })
    ).toThrow(/重复/);
    expect(s).toEqual(before);
    expect(() =>
      run(s, {
        type: "entry.import",
        rows: Array.from({ length: 501 }, (_, i) => baseEntry(`row-${i}`)),
      })
    ).toThrow();
    expect(() =>
      run(s, {
        type: "entry.save",
        data: { ...baseEntry(), period: "2027-01" },
      })
    ).toThrow(/当前账套年度/);
  });
  it("supports monthly manual delta adjustments with mandatory notes, history, clear, and certification invalidation", () => {
    let s = ready();
    expect(s.certifications[0].stale).toBe(false);
    expect(() =>
      run(s, {
        type: "monthly.adjust",
        period: "2025-09",
        field: "salesCost",
        deltaCents: 50000,
        note: "跨年应拒绝",
      })
    ).toThrow(/当前年度/);
    expect(() =>
      run(
        s,
        {
          type: "monthly.adjust",
          period: "2026-09",
          field: "salesCost",
          deltaCents: 50000,
          note: "无写权限应拒绝",
        },
        102,
        "finance",
        { adminUserId: 102, canWrite: false, canReview: true }
      )
    ).toThrow(/无本模块/);

    s = run(s, {
      type: "monthly.adjust",
      period: "2026-09",
      field: "salesCost",
      deltaCents: 425000,
      baseSnapshotCents: 14575000,
      note: "补录9月线下采购",
    });
    expect(s.certifications[0].stale).toBe(true);
    expect(s.allocationRecords[0].stale).toBe(true);
    expect(s.monthlyAdjustments).toHaveLength(1);
    expect(s.monthlyAdjustments![0]).toMatchObject({
      period: "2026-09",
      field: "salesCost",
      deltaCents: 425000,
      baseSnapshotCents: 14575000,
      note: "补录9月线下采购",
      updatedBy: 101,
    });
    expect(s.monthlyAdjustments![0].history).toHaveLength(1);

    s = run(s, {
      type: "monthly.adjust",
      period: "2026-09",
      field: "salesCost",
      deltaCents: -200000,
      baseSnapshotCents: 14575000,
      note: "供应商退差价",
    });
    expect(s.monthlyAdjustments![0].deltaCents).toBe(-200000);
    expect(s.monthlyAdjustments![0].history).toHaveLength(2);
    expect(s.monthlyAdjustments![0].history![1]).toMatchObject({
      action: "adjust",
      previousDeltaCents: 425000,
      deltaCents: -200000,
      note: "供应商退差价",
    });

    const ws = financeWorkspace(s, 3);
    expect(ws.store.monthlyAdjustments).toHaveLength(1);

    s = run(s, {
      type: "monthly.clear",
      period: "2026-09",
      field: "salesCost",
      note: "已补录正式入库单",
    });
    expect(s.monthlyAdjustments![0].deltaCents).toBe(0);
    expect(s.monthlyAdjustments![0].history).toHaveLength(3);
    expect(s.monthlyAdjustments![0].history![2].action).toBe("clear");
    expect(() =>
      run(s, {
        type: "monthly.clear",
        period: "2026-09",
        field: "salesCost",
      })
    ).toThrow(/无手工调整/);

    let locked = ready();
    locked = run(locked, payment(locked, 1500));
    locked = run(locked, { type: "payment.submit", id: locked.payments[0].id });
    expect(() =>
      run(locked, {
        type: "monthly.adjust",
        period: "2026-09",
        field: "income",
        deltaCents: 1000,
        note: "锁定年度不可调",
      })
    ).toThrow(/锁定/);
  });
});
