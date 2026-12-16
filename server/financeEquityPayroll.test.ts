import { describe, expect, it } from "vitest";
import {
  financeEquityActionSchema,
  financeEntryInputSchema,
  MONEY_LIMIT,
  type FinanceEntryInput,
  type FinanceEmployee,
  type FinanceYearState,
} from "../shared/financeEquity";
import {
  applyFinanceAction,
  emptyFinanceYear,
  financeCapabilities,
  financeMine,
  financeWorkspace,
  validateFinanceYear,
} from "./financeEquityService";

const employees: FinanceEmployee[] = [
  { id: 101, name: "经办", status: "active" },
  { id: 102, name: "复核", status: "active" },
  { id: 105, name: "员工", status: "active" },
  { id: 106, name: "历史员工", status: "archived" },
];
let sequence = 0;
const payroll = (
  sourceKey = "payroll-105-01",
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
    paidCents: 1300,
    paidDate: "2026-02-01",
    description: "月度工资",
    proof: "隔离工资表",
  });
const row = (data = payroll(), id?: string) => ({ id, data });
function run(
  state: FinanceYearState,
  action: unknown,
  actorId = 101,
  role = "super_admin",
  grant?: { adminUserId: number; canWrite: boolean; canReview: boolean }
) {
  return applyFinanceAction(state, financeEquityActionSchema.parse(action), {
    actorId,
    capabilities: financeCapabilities(role, grant),
    employees,
    now: "2026-12-14T03:00:00.000Z",
    newId: () => `payroll-test-${++sequence}`,
  });
}
function saved(data = payroll()) {
  return run(emptyFinanceYear(2026), {
    type: "payroll.save",
    rows: [row(data)],
  });
}
function approve(state: FinanceYearState, id = state.entries[0].id) {
  state = run(state, { type: "entry.submit", id });
  return run(state, { type: "entry.approve", id }, 102);
}

describe("payroll.save strict contract and accounting", () => {
  it("accepts 1..500 rows, optional record id and rejects wrong kinds/unknown fields", () => {
    const action = { type: "payroll.save", rows: [row()] };
    expect(financeEquityActionSchema.parse(action)).toMatchObject(action);
    expect(() =>
      financeEquityActionSchema.parse({ ...action, rows: [] })
    ).toThrow();
    expect(() =>
      financeEquityActionSchema.parse({
        ...action,
        rows: Array(501).fill(row()),
      })
    ).toThrow();
    expect(
      financeEquityActionSchema.parse({
        ...action,
        rows: Array(500).fill(row()),
      }).type
    ).toBe("payroll.save");
    for (const invalid of [
      { ...action, status: "confirmed" },
      { ...action, rows: [{ ...row(), workflow: { status: "confirmed" } }] },
      { ...action, rows: [row({ ...payroll(), kind: "income" })] },
      { ...action, rows: [row(payroll(), "bad id")] },
    ])
      expect(() => financeEquityActionSchema.parse(invalid)).toThrow();
  });

  it("saves the full 500-row limit against a real employee roster", () => {
    const roster: FinanceEmployee[] = Array.from(
      { length: 500 },
      (_, index) => ({
        id: 1000 + index,
        name: `隔离员工${index}`,
        status: "active",
      })
    );
    const input = emptyFinanceYear(2026);
    const state = applyFinanceAction(
      input,
      financeEquityActionSchema.parse({
        type: "payroll.save",
        rows: roster.map(employee =>
          row(payroll(`limit-${employee.id}`, employee.id))
        ),
      }),
      {
        actorId: 101,
        capabilities: financeCapabilities("super_admin"),
        employees: roster,
        now: "2026-12-14T03:00:00.000Z",
        newId: () => `payroll-test-${++sequence}`,
      }
    );
    expect(state.entries).toHaveLength(500);
    expect(input.entries).toHaveLength(0);
  });

  it.each([
    ["amountCents", 1300.5],
    ["grossCents", 1000.5],
    ["commissionCents", 200.5],
    ["employerCostCents", 300.5],
    ["taxCents", 100.5],
    ["personalDeductionsCents", 50.5],
    ["paidCents", 1300.5],
    ["amountCents", -1],
    ["amountCents", MONEY_LIMIT + 1],
    ["amountCents", Number.MAX_SAFE_INTEGER],
    ["amountCents", 1500], // Cannot add commission a second time.
    ["commissionCents", 1001],
    ["taxCents", 951],
    ["personalDeductionsCents", 901],
    ["paidCents", 1301],
    ["paidDate", undefined],
    ["paidDate", "2026-02-30"],
    ["period", "2026-13"],
    ["grossCents", undefined],
    ["beneficiaryId", undefined],
  ])("rejects invalid %s=%s without changing any input row", (field, value) => {
    const state = emptyFinanceYear(2026);
    const before = structuredClone(state);
    expect(() =>
      run(state, {
        type: "payroll.save",
        rows: [
          row(payroll("valid", 106)),
          row({ ...payroll(), [field]: value }),
        ],
      })
    ).toThrow();
    expect(state).toEqual(before);
  });

  it("requires a real employee and current-year period atomically", () => {
    const state = emptyFinanceYear(2026);
    for (const invalid of [
      payroll("missing", 999),
      payroll("wrong-year", 105, "2027-01"),
    ]) {
      expect(() =>
        run(state, {
          type: "payroll.save",
          rows: [row(payroll("good", 106)), row(invalid)],
        })
      ).toThrow(/真实后台员工|当前账套年度/);
      expect(state.entries).toEqual([]);
    }
    expect(saved(payroll("historical", 106)).entries).toHaveLength(1);
  });

  it("saves directly as confirmed and preserves company cost/cash and own net", () => {
    let state = saved();
    expect(state.entries[0]).toMatchObject({
      version: 1,
      workflow: {
        status: "confirmed",
        createdBy: 101,
        lastEditedBy: 101,
        submittedBy: 101,
        reviewedBy: 101,
      },
    });
    const workspace = financeWorkspace(state, 1);
    expect(workspace.profit.payroll).toBe(1300);
    expect(workspace.cashOutCents).toBe(1300);
    expect(workspace.monthly[0].profit.payroll).toBe(1300);
    expect(workspace.monthly[1].cashOutCents).toBe(1300);
    expect(financeMine(state, 105).payroll[0]).toMatchObject({
      netCents: 850,
      commissionCents: 200,
    });
  });
});

describe("payroll atomic edits, permissions and uniqueness", () => {
  it("can replace its own id and swap months in a batch without transient conflicts", () => {
    let state = run(emptyFinanceYear(2026), {
      type: "payroll.save",
      rows: [row(), row(payroll("feb", 105, "2026-02"))],
    });
    const before = structuredClone(state);
    const [first, second] = state.entries;
    state = run(
      state,
      {
        type: "payroll.save",
        rows: [
          row({ ...first.data, period: "2026-02" }, first.id),
          row({ ...second.data, period: "2026-01" }, second.id),
        ],
      },
      106
    );
    expect(state.entries.map(entry => entry.id)).toEqual(
      before.entries.map(entry => entry.id)
    );
    expect(state.entries.map(entry => entry.data.period)).toEqual([
      "2026-02",
      "2026-01",
    ]);
    expect(
      state.entries.every(
        entry => entry.version === 1 && entry.workflow.lastEditedBy === 106
      )
    ).toBe(true);
    expect(before.entries[0].data.period).toBe("2026-01");
  });

  it("mixed creates/edits remain entirely unchanged on invalid id, status, kind or source", () => {
    const state = saved();
    const before = structuredClone(state);
    const existing = state.entries[0];
    for (const invalid of [
      row(existing.data, "missing-id"),
      row({ ...existing.data, sourceKey: "changed-source" }, existing.id),
      row(existing.data, existing.id), // Repeated id in the same batch.
    ]) {
      expect(() =>
        run(state, {
          type: "payroll.save",
          rows: [
            row({ ...existing.data, description: "不能部分写入" }, existing.id),
            row(payroll("new", 106)),
            invalid,
          ],
        })
      ).toThrow(/不存在|来源|id重复/);
      expect(state).toEqual(before);
    }
    const nonPayroll = run(emptyFinanceYear(2026), {
      type: "entry.save",
      data: {
        kind: "income",
        period: "2026-01",
        sourceKey: "income",
        amountCents: 1,
        description: "收入",
        proof: "凭证",
      },
    });
    expect(() =>
      run(nonPayroll, {
        type: "payroll.save",
        rows: [row(payroll("income"), nonPayroll.entries[0].id)],
      })
    ).toThrow(/种类/);
    for (const status of ["review", "confirmed"] as const) {
      let locked = run(emptyFinanceYear(2026), {
        type: "entry.save",
        data: existing.data,
      });
      const lockedId = locked.entries[0].id;
      locked = run(locked, { type: "entry.submit", id: lockedId });
      if (status === "confirmed")
        locked = run(locked, { type: "entry.approve", id: lockedId }, 102);
      const lockedBefore = structuredClone(locked);
      expect(() =>
        run(locked, { type: "entry.save", id: lockedId, data: existing.data })
      ).toThrow(/草稿/);
      expect(locked).toEqual(lockedBefore);
      const updated = run(locked, {
        type: "payroll.save",
        rows: [
          row(payroll("new", 106)),
          row({ ...existing.data, description: "直接修改并生效" }, lockedId),
        ],
      });
      expect(updated.entries).toHaveLength(2);
      expect(updated.entries.every(e => e.workflow.status === "confirmed")).toBe(
        true
      );
    }
  });

  it("requires write grants and allows creator, editor, submitter or beneficiary self-review", () => {
    const action = {
      type: "payroll.save",
      rows: [row(payroll("own-review", 106))],
    };
    for (const grant of [
      undefined,
      { adminUserId: 101, canWrite: false, canReview: true },
    ])
      expect(() =>
        run(emptyFinanceYear(2026), action, 101, "finance", grant)
      ).toThrow(/无本模块/);
    const direct = run(emptyFinanceYear(2026), action, 101, "finance", {
      adminUserId: 101,
      canWrite: true,
      canReview: false,
    });
    expect(direct.entries[0].workflow.status).toBe("confirmed");
    let state = run(
      emptyFinanceYear(2026),
      { type: "entry.save", data: payroll("own-review-entry", 106) },
      101,
      "finance",
      { adminUserId: 101, canWrite: true, canReview: false }
    );
    const id = state.entries[0].id;
    expect(() => run(state, { type: "entry.approve", id }, 102)).toThrow(
      /待审核/
    );
    state = run(
      state,
      { type: "entry.save", id, data: state.entries[0].data },
      102
    );
    state = run(state, { type: "entry.submit", id }, 105);
    for (const actor of [101, 102, 105, 106])
      expect(
        run(state, { type: "entry.approve", id }, actor).entries[0].workflow
          .status
      ).toBe("confirmed");
    const untouched = run(emptyFinanceYear(2026), {
      type: "entry.save",
      data: payroll("return"),
    });
    const submitted = run(untouched, {
      type: "entry.submit",
      id: untouched.entries[0].id,
    });
    const returned = run(
      submitted,
      { type: "entry.return", id: untouched.entries[0].id, reason: "补凭证" },
      102
    );
    expect(
      run(returned, {
        type: "payroll.save",
        rows: [row(returned.entries[0].data, returned.entries[0].id)],
      }).entries[0].workflow.status
    ).toBe("confirmed");
  });

  it.each(["draft", "review", "confirmed"] as const)(
    "rejects new employee/month conflicts against %s records through all save/import routes",
    status => {
      let state = run(emptyFinanceYear(2026), {
        type: "entry.save",
        data: payroll(),
      });
      if (status !== "draft")
        state = run(state, { type: "entry.submit", id: state.entries[0].id });
      if (status === "confirmed")
        state = run(
          state,
          { type: "entry.approve", id: state.entries[0].id },
          102
        );
      const before = structuredClone(state);
      for (const action of [
        {
          type: "payroll.save",
          rows: [row(payroll("good", 106)), row(payroll("different-source"))],
        },
        { type: "entry.save", data: payroll("different-source") },
        {
          type: "entry.import",
          rows: [payroll("good", 106), payroll("different-source")],
        },
      ]) {
        expect(() => run(state, action)).toThrow(/同一员工同一月份/);
        expect(state).toEqual(before);
      }
    }
  );

  it("rejects duplicate months/sources within batches and edits into occupied months", () => {
    for (const type of ["payroll.save", "entry.import"]) {
      for (const data of [
        [payroll("one"), payroll("two")],
        [payroll("same"), payroll("same", 106)],
      ])
        expect(() =>
          run(
            emptyFinanceYear(2026),
            type === "payroll.save"
              ? { type, rows: data.map(value => row(value)) }
              : { type, rows: data }
          )
        ).toThrow(/重复/);
    }
    const state = run(saved(), {
      type: "payroll.save",
      rows: [row(payroll("feb", 105, "2026-02"))],
    });
    const second = state.entries[1];
    for (const type of ["payroll.save", "entry.save"])
      expect(() =>
        run(
          state,
          type === "payroll.save"
            ? {
                type,
                rows: [row({ ...second.data, period: "2026-01" }, second.id)],
              }
            : {
                type,
                id: second.id,
                data: { ...second.data, period: "2026-01" },
              }
        )
      ).toThrow(/同一员工同一月份/);
    expect(() =>
      run(state, {
        type: "entry.save",
        id: state.entries[0].id,
        data: { ...state.entries[0].data, sourceKey: "new-key" },
      })
    ).toThrow(/来源/);
  });

  it("permits distinct employees or months and blocks payroll template generation bypass", () => {
    let state = run(saved(), {
      type: "entry.import",
      rows: [
        payroll("other-employee", 106),
        payroll("other-month", 105, "2026-02"),
      ],
    });
    expect(state.entries).toHaveLength(3);
    state = run(state, {
      type: "template.save",
      name: "工资模板",
      active: true,
      entry: payroll("template-input"),
    });
    const before = structuredClone(state);
    expect(() => run(state, { type: "template.generate", month: 1 })).toThrow(
      /同一员工同一月份/
    );
    expect(state).toEqual(before);
  });
});

describe("payroll corrections and legacy duplicate compatibility", () => {
  it("preserves correct/submit/approve chain, edits correction drafts and excludes superseded ancestors", () => {
    let state = saved();
    const original = state.entries[0];
    state = run(state, {
      type: "entry.correct",
      id: original.id,
      reason: "补雇主成本",
      data: { ...original.data, employerCostCents: 400, amountCents: 1400 },
    });
    const correction = state.entries[1];
    expect(original.supersededBy).toBeUndefined();
    expect(state.entries[0].supersededBy).toBeUndefined();
    expect(() =>
      run(state, { type: "entry.save", data: payroll("bypass") })
    ).toThrow(/同一员工同一月份/);
    for (const type of ["payroll.save", "entry.save"])
      for (const invalid of [
        { ...correction.data, beneficiaryId: 106 },
        { ...correction.data, sourceKey: "correction-source-bypass" },
      ])
        expect(() =>
          run(
            state,
            type === "payroll.save"
              ? { type, rows: [row(invalid, correction.id)] }
              : { type, id: correction.id, data: invalid }
          )
        ).toThrow(/受益人|来源/);
    state = run(state, {
      type: "payroll.save",
      rows: [
        row({ ...correction.data, description: "补充核对" }, correction.id),
      ],
    });
    expect(state.entries[1].workflow.status).toBe("confirmed");
    expect(state.entries[0].supersededBy).toBe(correction.id);
    expect(financeWorkspace(state, 5).profit.payroll).toBe(1400);
    expect(financeMine(state, 105).payroll).toHaveLength(1);
    for (const type of ["payroll.save", "entry.save"])
      expect(() =>
        run(
          state,
          type === "payroll.save"
            ? { type, rows: [row(original.data, original.id)] }
            : { type, id: original.id, data: original.data }
        )
      ).toThrow(/历史/);
    state = run(state, {
      type: "entry.correct",
      id: correction.id,
      reason: "二次更正",
      data: state.entries[1].data,
    });
    state = approve(state, state.entries[2].id);
    expect(financeWorkspace(state, 8).profit.payroll).toBe(1400);
    expect(financeMine(state, 105).payroll).toHaveLength(1);
  });

  it("corrections cannot change beneficiary/source or move to another occupied month", () => {
    let state = run(saved(), {
      type: "entry.save",
      data: payroll("feb", 105, "2026-02"),
    });
    const original = state.entries[0];
    for (const data of [
      { ...original.data, beneficiaryId: 106 },
      { ...original.data, sourceKey: "bypass-source" },
      { ...original.data, period: "2026-02" },
    ])
      expect(() =>
        run(state, {
          type: "entry.correct",
          id: original.id,
          reason: "错误改动",
          data,
        })
      ).toThrow(/受益人|来源|同一员工同一月份/);
  });

  it("reads legacy duplicates, allows unchanged-key edits/corrections, but rejects additional conflicts", () => {
    let state = saved();
    const duplicate = structuredClone(state.entries[0]);
    duplicate.id = "legacy-duplicate";
    duplicate.data.sourceKey = "legacy-source";
    state.entries.push(duplicate);
    expect(validateFinanceYear(state).entries).toHaveLength(2);
    expect(financeWorkspace(state, 1).store.entries).toHaveLength(2);
    const edited = run(state, {
      type: "payroll.save",
      rows: state.entries.map(entry =>
        row({ ...entry.data, description: "不新增冲突" }, entry.id)
      ),
    });
    expect(edited.entries).toHaveLength(2);
    for (const action of [
      { type: "payroll.save", rows: [row(payroll("third"))] },
      { type: "entry.save", data: payroll("third") },
      { type: "entry.import", rows: [payroll("third")] },
    ])
      expect(() => run(edited, action)).toThrow(/同一员工同一月份/);
    state = edited;
    state = run(state, {
      type: "entry.correct",
      id: state.entries[0].id,
      reason: "历史工资更正",
      data: state.entries[0].data,
    });
    expect(state.entries).toHaveLength(3);
    state = approve(state, state.entries[2].id);
    expect(state.entries[0].supersededBy).toBe(state.entries[2].id);
    // Superseded versions do not occupy their former month after a valid move.
    const corrected = run(state, {
      type: "entry.correct",
      id: state.entries[2].id,
      reason: "纠正归属月",
      data: { ...state.entries[2].data, period: "2026-03" },
    });
    const final = approve(corrected, corrected.entries[3].id);
    expect(final.entries[2].supersededBy).toBe(final.entries[3].id);
    // The remaining unrelated legacy January row still blocks a new January claim.
    expect(() =>
      run(final, { type: "entry.save", data: payroll("january") })
    ).toThrow(/同一员工同一月份/);
  });

  it("superseded history does not block a new row after the active version moves month", () => {
    let state = saved();
    state = run(state, {
      type: "entry.correct",
      id: state.entries[0].id,
      reason: "归属月更正",
      data: { ...state.entries[0].data, period: "2026-02" },
    });
    state = approve(state, state.entries[1].id);
    expect(
      run(state, { type: "payroll.save", rows: [row(payroll("new-january"))] })
        .entries
    ).toHaveLength(3);
  });
});
