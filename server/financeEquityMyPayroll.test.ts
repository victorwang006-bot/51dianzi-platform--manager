import { describe, expect, it } from "vitest";
import type { FinanceYearState } from "../shared/financeEquity";
import { financeMyPayroll } from "./financeEquityService";

function makeState(): FinanceYearState {
  const wf = (status: "draft" | "review" | "confirmed") => ({
    status,
    createdBy: 1,
    lastEditedBy: 1,
    ...(status !== "draft"
      ? { submittedBy: 1, submittedAt: "2026-12-14T10:05:00.000Z" }
      : {}),
    ...(status === "confirmed"
      ? { reviewedBy: 2, reviewedAt: "2026-12-14T10:10:00.000Z" }
      : {}),
    createdAt: "2026-12-14T10:00:00.000Z",
    updatedAt: "2026-12-14T10:00:00.000Z",
  });
  return {
    schemaVersion: 1,
    year: 2026,
    entries: [
      {
        id: "pay-jean-old",
        version: 1,
        supersededBy: "pay-jean-2026-12",
        data: {
          kind: "payroll",
          period: "2026-12",
          amountCents: 600_000,
          description: "旧版本",
          proof: "内部凭证001",
          sourceKey: "payroll:2026-12:10",
          paidCents: 0,
          beneficiaryId: 10,
          grossCents: 600_000,
          commissionCents: 0,
          employerCostCents: 0,
          taxCents: 0,
          personalSocialInsuranceCents: 48_072,
          personalDeductionsCents: 0,
        },
        workflow: wf("confirmed"),
      },
      {
        id: "pay-jean-2026-12",
        version: 2,
        replacesId: "pay-jean-old",
        data: {
          kind: "payroll",
          period: "2026-12",
          amountCents: 1_654_119,
          description: "2026-12工资",
          proof: "内部凭证002",
          sourceKey: "payroll:2026-12:10",
          paidCents: 0,
          beneficiaryId: 10,
          grossCents: 1_514_119,
          commissionCents: 914_119,
          employerCostCents: 140_000,
          taxCents: 0,
          personalSocialInsuranceCents: 48_072,
          personalDeductionsCents: 0,
          payrollNote: "财务内部备注不可外泄",
          payrollCommissionSources: [
            {
              key: "sales:1:101",
              kind: "sales",
              enterpriseId: 1,
              orderId: 101,
              orderNo: "XS20261214-9",
              amountCents: 521_869,
              policyVersion: "v1",
            },
            {
              key: "sales:1:102",
              kind: "sales",
              enterpriseId: 1,
              orderId: 102,
              orderNo: "XS20261208-6",
              amountCents: 392_250,
              policyVersion: "v1",
            },
          ],
        },
        workflow: wf("draft"),
      },
      {
        id: "pay-jack-2026-12",
        version: 1,
        data: {
          kind: "payroll",
          period: "2026-12",
          amountCents: 902_823,
          description: "2026-12工资",
          proof: "内部凭证003",
          sourceKey: "payroll:2026-12:11",
          paidCents: 0,
          beneficiaryId: 11,
          grossCents: 650_000,
          commissionCents: 0,
          employerCostCents: 120_000,
          taxCents: 0,
          personalSocialInsuranceCents: 48_072,
          personalDeductionsCents: 0,
          payrollCommissionSources: [],
          payrollOtherItems: [
            {
              id: "oth-1",
              kind: "reimbursement",
              label: "差旅报销",
              amountCents: 132_823,
              note: "内部单据号",
            },
            {
              id: "oth-2",
              kind: "extra",
              label: "专项补贴",
              amountCents: 50_000,
              note: "",
            },
          ],
        },
        workflow: wf("draft"),
      },
      {
        id: "pay-mark-2026-12",
        version: 1,
        data: {
          kind: "payroll",
          period: "2026-12",
          amountCents: 652_200,
          description: "2026-12工资",
          proof: "内部凭证004",
          sourceKey: "payroll:2026-12:12",
          paidCents: 0,
          beneficiaryId: 12,
          grossCents: 652_200,
          commissionCents: 52_200,
          employerCostCents: 0,
          taxCents: 0,
          personalSocialInsuranceCents: 48_072,
          personalDeductionsCents: 0,
          payrollNote: "提成由VICTOR录入",
        },
        workflow: wf("draft"),
      },
    ],
    templates: [],
    certifications: [],
    performanceRecords: [],
    allocationRecords: [],
    payments: [],
  };
}

describe("financeMyPayroll", () => {
  it("computes Jean payroll accurately, skips superseded entries, and hides internal fields", () => {
    const res = financeMyPayroll(makeState(), 10);
    expect(res.year).toBe(2026);
    expect(res.actorId).toBe(10);
    expect(res.records).toHaveLength(1);
    const r = res.records[0];
    expect(r.id).toBe("pay-jean-2026-12");
    expect(r.fixedCents).toBe(600_000);
    expect(r.commissionCents).toBe(914_119);
    expect(r.commissionLinked).toBe(true);
    expect(r.commissionSources).toHaveLength(2);
    expect(r.personalSocialInsuranceCents).toBe(48_072);
    expect(r.personalDeductionsCents).toBe(0);
    expect(r.otherTotalCents).toBe(0);
    expect(r.netCents).toBe(1_466_047);
    expect(JSON.stringify(r)).not.toContain("employerCostCents");
    expect(JSON.stringify(r)).not.toContain("财务内部备注不可外泄");
    expect(JSON.stringify(r)).not.toContain("内部凭证002");
  });

  it("computes Jack fixed salary, reimbursement + extra other items, and linked zero commission", () => {
    const res = financeMyPayroll(makeState(), 11);
    expect(res.records).toHaveLength(1);
    const r = res.records[0];
    expect(r.fixedCents).toBe(600_000);
    expect(r.commissionCents).toBe(0);
    expect(r.commissionLinked).toBe(true);
    expect(r.otherTotalCents).toBe(182_823);
    expect(r.otherItems).toHaveLength(2);
    expect(r.netCents).toBe(734_751);
  });

  it("marks Mark unlinked manual commission as pending and strips internal note", () => {
    const res = financeMyPayroll(makeState(), 12);
    expect(res.records).toHaveLength(1);
    const r = res.records[0];
    expect(r.fixedCents).toBe(600_000);
    expect(r.commissionCents).toBe(52_200);
    expect(r.commissionLinked).toBe(false);
    expect(r.netCents).toBe(604_128);
    expect(JSON.stringify(r)).not.toContain("提成由VICTOR录入");
  });

  it("returns empty array for employees without payroll entries", () => {
    const res = financeMyPayroll(makeState(), 999);
    expect(res.records).toEqual([]);
  });

  it("exposes attendance days and standard base salary when recorded on payroll entry", () => {
    const state = makeState();
    const mark = state.entries.find(e => e.id === "pay-mark-2026-12")!;
    mark.data.baseFixedSalaryCents = 600_000;
    mark.data.expectedWorkDaysHundredths = 2100;
    mark.data.actualWorkDaysHundredths = 2050;
    mark.data.grossCents = 585_714 + 52_200;
    mark.data.amountCents = mark.data.grossCents;
    const res = financeMyPayroll(state, 12);
    expect(res.records[0]).toMatchObject({
      fixedCents: 585_714,
      baseFixedCents: 600_000,
      expectedWorkDaysHundredths: 2100,
      actualWorkDaysHundredths: 2050,
      commissionCents: 52_200,
    });
  });
});
