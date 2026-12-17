import { z } from "zod";

/** 独立平台账套；任何 merchant/BFF identity 都不属于此服务域。金额单位一律整数分。 */
export const FINANCE_EQUITY_COMPANY_ID = "51dianzi-platform" as const;
export const FINANCE_EQUITY_COMPANY_NAME = "51电子平台";
export const MONEY_LIMIT = 9_000_000_000_000;
export const DEFAULT_PERSONAL_SOCIAL_INSURANCE_CENTS = 48072;
export const WORK_DAYS_MAX_HUNDREDTHS = 3100;
export const financeExpectedWorkDaysSchema = z.number().int().min(1).max(WORK_DAYS_MAX_HUNDREDTHS);
export const financeActualWorkDaysSchema = z.number().int().min(0).max(WORK_DAYS_MAX_HUNDREDTHS);
export const financeMoneySchema = z.number().int().min(0).max(MONEY_LIMIT);
export const financeSignedMoneySchema = z
  .number()
  .int()
  .min(-MONEY_LIMIT)
  .max(MONEY_LIMIT);
export const financeYearSchema = z.number().int().min(2000).max(2100);
const id = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9_.:-]+$/);
const employeeId = z.number().int().positive().max(2147483647);
const text = z.string().trim().min(1).max(2000);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(v => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === v;
  }, "无效日期");
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const financePayrollOtherItemSchema = z.object({
  id,
  kind: z.enum(["reimbursement", "bonus", "extra"]),
  label: z.string().trim().min(1).max(2000),
  amountCents: financeMoneySchema,
  note: z.string().max(2000),
}).strict();
export type FinancePayrollOtherItem = z.infer<typeof financePayrollOtherItemSchema>;
export const financePayrollOtherItemsSchema = z.array(financePayrollOtherItemSchema).max(100).refine(
  items => new Set(items.map(item => item.id)).size === items.length,
  "其他明细编号不能重复"
);
export const financePayrollCommissionSourceSchema = z.object({
  key: z.string().min(1).max(200),
  kind: z.enum(["sales", "procurement"]),
  enterpriseId: employeeId,
  orderId: employeeId,
  orderNo: z.string().min(1).max(128),
  amountCents: financeMoneySchema,
  policyVersion: z.string().min(1).max(128),
  financialAuditId: employeeId.optional(),
  /** Business creation month; optional only for reading unchanged historical JSON. */
  sourcePeriod: period.optional(),
}).strict();
export type FinancePayrollCommissionSource = z.infer<typeof financePayrollCommissionSourceSchema>;
export const financePayrollCommissionSourcesSchema = z.array(financePayrollCommissionSourceSchema).max(5000).refine(
  items => new Set(items.map(item => item.key)).size === items.length,
  "提成来源key不能重复"
);
export type FinancePayrollSourceScope = "current" | "arrears";
export interface FinancePayrollProcurementDocument {
  ownerUserId: number;
  packagePoolId: number | null;
  bulkBatchId: number | null;
  primaryInboundOrderId: number;
  primarySlipNo: string;
  memberCount: number;
  partNumber?: string;
}
export interface FinancePayrollSourceItem extends Omit<FinancePayrollCommissionSource, "amountCents" | "policyVersion"> {
  amountCents: number | null;
  policyVersion: string | null;
  party: string;
  paid: boolean;
  shipped: boolean;
  ruleReady: boolean;
  reason: string;
  claimed?: boolean;
  procurementDocument?: FinancePayrollProcurementDocument;
}
export interface FinancePayrollSources {
  status: "available" | "unavailable";
  period: string;
  employeeId: number;
  sourcePeriod?: string;
  scope?: FinancePayrollSourceScope;
  items: FinancePayrollSourceItem[];
  totalCents: number;
  reason?: string;
}
export const financePayrollSourcesInputSchema = z.object({ period, employeeId, scope: z.enum(["current", "arrears"]).optional() }).strict();
export type FinancePayrollSourcesInput = z.infer<typeof financePayrollSourcesInputSchema>;
/** 整数分求和；不把报销混入应税工资。旧单据没有明细时按零处理。 */
function payrollOtherSum(items: readonly FinancePayrollOtherItem[], include: (item: FinancePayrollOtherItem) => boolean): number {
  let total = 0n;
  for (const item of items) {
    if (!Number.isSafeInteger(item.amountCents) || item.amountCents < 0 || item.amountCents > MONEY_LIMIT) throw new Error("其他明细金额须为限额内的非负整数分");
    if (include(item)) total += BigInt(item.amountCents);
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("其他金额合计超出安全范围");
  return Number(total);
}
export function payrollOtherTotal(items: readonly FinancePayrollOtherItem[] = []): number { return payrollOtherSum(items, () => true); }
export function payrollReimbursement(items: readonly FinancePayrollOtherItem[] = []): number { return payrollOtherSum(items, item => item.kind === "reimbursement"); }
export function payrollTaxableOther(items: readonly FinancePayrollOtherItem[] = []): number { return payrollOtherSum(items, item => item.kind !== "reimbursement"); }
/** 按出勤比例折算固定工资（整数分，四舍五入 HALF_UP）；满勤直接返回标准固定工资。 */
export function payrollProratedFixedCents(
  baseFixedCents: number,
  expectedWorkDaysHundredths: number,
  actualWorkDaysHundredths: number
): number {
  if (!Number.isSafeInteger(baseFixedCents) || baseFixedCents < 0 || baseFixedCents > MONEY_LIMIT) {
    throw new Error("标准固定工资须为限额内的非负整数分");
  }
  if (!Number.isSafeInteger(expectedWorkDaysHundredths) || expectedWorkDaysHundredths < 1 || expectedWorkDaysHundredths > WORK_DAYS_MAX_HUNDREDTHS) {
    throw new Error("应出勤天数须在 0.01 至 31 天之间");
  }
  if (!Number.isSafeInteger(actualWorkDaysHundredths) || actualWorkDaysHundredths < 0 || actualWorkDaysHundredths > WORK_DAYS_MAX_HUNDREDTHS) {
    throw new Error("实际出勤天数须在 0 至 31 天之间");
  }
  if (actualWorkDaysHundredths > expectedWorkDaysHundredths) {
    throw new Error("实际出勤天数不能超过应出勤天数");
  }
  if (actualWorkDaysHundredths === expectedWorkDaysHundredths) return baseFixedCents;
  const num = BigInt(baseFixedCents) * BigInt(actualWorkDaysHundredths);
  const den = BigInt(expectedWorkDaysHundredths);
  return Number((num * 2n + den) / (den * 2n));
}
export function parseWorkDaysToHundredths(raw: string, label = "出勤天数"): number {
  const trimmed = raw.trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(trimmed)) {
    throw new Error(`${label}须为非负数字，最多2位小数`);
  }
  const [whole, frac = ""] = trimmed.split(".");
  const hundredths = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(hundredths) || hundredths > WORK_DAYS_MAX_HUNDREDTHS) {
    throw new Error(`${label}不能超过31天`);
  }
  return hundredths;
}
export function formatWorkDaysHundredths(hundredths: number): string {
  const whole = Math.floor(hundredths / 100);
  const rem = hundredths % 100;
  if (rem === 0) return String(whole);
  return `${whole}.${String(rem).padStart(2, "0").replace(/0+$/, "")}`;
}
export const financeEntryKindSchema = z.enum([
  "income",
  "salesCost",
  "payroll",
  "expense",
  "incomeTax",
  "otherIncome",
  "otherExpense",
  "profitShare",
  "asset",
  "deposit",
  "prepayment",
]);
export const financeEntryInputSchema = z
  .object({
    kind: financeEntryKindSchema,
    period,
    amountCents: financeMoneySchema,
    description: text,
    proof: text,
    sourceKey: id,
    /** 现金按公司账套实际收付金额：工资为公司gross+employer成本口径，不是个人net。 */
    paidCents: financeMoneySchema.default(0),
    paidDate: date.optional(),
    beneficiaryId: employeeId.optional(),
    grossCents: financeMoneySchema.optional(),
    commissionCents: financeMoneySchema.optional(),
    employerCostCents: financeMoneySchema.optional(),
    taxCents: financeMoneySchema.optional(),
    personalSocialInsuranceCents: financeMoneySchema.optional(),
    personalDeductionsCents: financeMoneySchema.optional(),
    // 必须保持optional，不默认补空数组/字符串，避免改变历史JSON与请求哈希。
    payrollOtherItems: financePayrollOtherItemsSchema.optional(),
    payrollNote: z.string().max(2000).optional(),
    payrollCommissionSources: financePayrollCommissionSourcesSchema.optional(),
    baseFixedSalaryCents: financeMoneySchema.optional(),
    expectedWorkDaysHundredths: financeExpectedWorkDaysSchema.optional(),
    actualWorkDaysHundredths: financeActualWorkDaysSchema.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.paidCents > v.amountCents || (v.paidCents > 0 && !v.paidDate))
      ctx.addIssue({
        code: "custom",
        message: "实际收付不得超过单据金额，非零必须有paidDate",
      });
    const payrollFields = [
      v.grossCents,
      v.commissionCents,
      v.employerCostCents,
      v.taxCents,
      v.personalSocialInsuranceCents,
      v.personalDeductionsCents,
      v.baseFixedSalaryCents,
      v.expectedWorkDaysHundredths,
      v.actualWorkDaysHundredths,
    ];
    if (v.kind !== "payroll") {
      if (
        v.beneficiaryId !== undefined ||
        payrollFields.some(x => x !== undefined) ||
        v.payrollOtherItems !== undefined || v.payrollNote !== undefined || v.payrollCommissionSources !== undefined
      )
        ctx.addIssue({ code: "custom", message: "非工资单不得携带工资字段" });
      return;
    }
    if (!v.beneficiaryId) {
      ctx.addIssue({
        code: "custom",
        message: "工资须包含真实员工",
      });
      return;
    }
    const gross = BigInt(v.grossCents ?? 0);
    const commission = BigInt(v.commissionCents ?? 0);
    const reimbursement = (v.payrollOtherItems ?? []).filter(item => item.kind === "reimbursement").reduce((sum, item) => sum + BigInt(item.amountCents), 0n);
    const taxableOther = (v.payrollOtherItems ?? []).filter(item => item.kind !== "reimbursement").reduce((sum, item) => sum + BigInt(item.amountCents), 0n);
    if (
      BigInt(v.amountCents) !==
      gross + BigInt(v.employerCostCents ?? 0) + reimbursement
    )
      ctx.addIssue({
        code: "custom",
        message: "工资公司成本=税前工资+雇主成本+报销",
      });
    if (commission + taxableOther > gross)
      ctx.addIssue({
        code: "custom",
        message: "提成及非报销其他为gross子项，不得重复计入或超过应发工资",
      });
    const hasAttendance =
      v.baseFixedSalaryCents !== undefined ||
      v.expectedWorkDaysHundredths !== undefined ||
      v.actualWorkDaysHundredths !== undefined;
    if (hasAttendance) {
      if (
        v.baseFixedSalaryCents === undefined ||
        v.expectedWorkDaysHundredths === undefined ||
        v.actualWorkDaysHundredths === undefined
      ) {
        ctx.addIssue({
          code: "custom",
          message: "出勤折算须同时提供标准固定工资、应出勤天数与实际出勤天数",
        });
      } else if (v.actualWorkDaysHundredths > v.expectedWorkDaysHundredths) {
        ctx.addIssue({
          code: "custom",
          message: "实际出勤天数不能超过应出勤天数",
        });
      } else {
        const expectedFixed = BigInt(
          payrollProratedFixedCents(
            v.baseFixedSalaryCents,
            v.expectedWorkDaysHundredths,
            v.actualWorkDaysHundredths
          )
        );
        if (gross !== expectedFixed + commission + taxableOther) {
          ctx.addIssue({
            code: "custom",
            message: "出勤折算后固定工资加提成及额外工资须等于应发工资",
          });
        }
      }
    }
    if (v.payrollCommissionSources !== undefined && v.payrollCommissionSources.reduce((sum, item) => sum + BigInt(item.amountCents), 0n) !== commission)
      ctx.addIssue({ code: "custom", message: "关联来源合计必须等于提成，不能手工覆盖" });
    if (
      BigInt(v.taxCents ?? 0) +
        BigInt(v.personalSocialInsuranceCents ?? 0) +
        BigInt(v.personalDeductionsCents ?? 0) >
      gross
    )
      ctx.addIssue({ code: "custom", message: "个人净工资不得为负" });
  });
export type FinanceEntryInput = z.infer<typeof financeEntryInputSchema>;
export const financeWorkflowSchema = z
  .object({
    status: z.enum(["draft", "review", "confirmed"]),
    createdBy: employeeId,
    lastEditedBy: employeeId,
    submittedBy: employeeId.optional(),
    reviewedBy: employeeId.optional(),
    createdAt: dateTime(),
    updatedAt: dateTime(),
    submittedAt: dateTime().optional(),
    reviewedAt: dateTime().optional(),
    returnReason: text.optional(),
  })
  .strict();
function dateTime() {
  return z.string().datetime();
}
export type FinanceWorkflow = z.infer<typeof financeWorkflowSchema>;
export const financeEntrySchema = z
  .object({
    id,
    version: z.number().int().positive(),
    replacesId: id.optional(),
    supersededBy: id.optional(),
    correctionReason: text.optional(),
    data: financeEntryInputSchema,
    workflow: financeWorkflowSchema,
  })
  .strict();
export type FinanceEntry = z.infer<typeof financeEntrySchema>;
export const FINANCE_CHECKS = [
  "income",
  "salesCost",
  "payroll",
  "expense",
  "tax",
  "cash",
  "profitShare",
] as const;
export const financeChecklistSchema = z
  .object({
    income: z.literal(true),
    salesCost: z.literal(true),
    payroll: z.literal(true),
    expense: z.literal(true),
    tax: z.literal(true),
    cash: z.literal(true),
    profitShare: z.literal(true),
  })
  .strict();
export const financeCertificationInputSchema = z
  .object({
    checks: financeChecklistSchema,
    description: text,
    proof: text,
    taxNote: text,
    correctionReason: text.optional(),
  })
  .strict();
export const financeProfitSchema = z
  .object({
    income: financeMoneySchema,
    salesCost: financeMoneySchema,
    payroll: financeMoneySchema,
    expense: financeMoneySchema,
    incomeTax: financeMoneySchema,
    otherIncome: financeMoneySchema,
    otherExpense: financeMoneySchema,
    profitShare: financeMoneySchema,
    netProfitCents: financeSignedMoneySchema,
    distributionBaseCents: financeSignedMoneySchema,
    poolCents: financeMoneySchema,
  })
  .strict();
export type FinanceProfit = z.infer<typeof financeProfitSchema>;
export const financeCertificationSchema = z
  .object({
    id,
    version: z.number().int().positive(),
    input: financeCertificationInputSchema,
    snapshot: z
      .object({
        year: financeYearSchema,
        entries: z.array(financeEntrySchema).max(5000),
        profit: financeProfitSchema,
      })
      .strict(),
    snapshotHash: z.string().regex(/^[a-f0-9]{64}$/),
    stale: z.boolean(),
    workflow: financeWorkflowSchema,
  })
  .strict();
export type FinanceCertification = z.infer<typeof financeCertificationSchema>;
export const financeEmployeeSchema = z
  .object({
    id: employeeId,
    name: z.string().max(128),
    status: z.enum(["active", "disabled", "locked", "archived"]),
  })
  .strict();
export type FinanceEmployee = z.infer<typeof financeEmployeeSchema>;
export const financePerformanceRowSchema = z
  .object({
    adminUserId: employeeId,
    performance: financeMoneySchema,
    eligible: z.boolean(),
    evidence: text,
  })
  .strict();
export const financePerformanceInputSchema = z
  .object({
    rows: z.array(financePerformanceRowSchema).min(1).max(5000),
    rosterComplete: z.literal(true),
    annualScopeConfirmed: z.literal(true),
    description: text,
    proof: text,
    correctionReason: text.optional(),
  })
  .strict();
export const financePerformanceSchema = z
  .object({
    id,
    version: z.number().int().positive(),
    input: financePerformanceInputSchema,
    roster: z.array(financeEmployeeSchema).max(5000),
    snapshotHash: z.string().regex(/^[a-f0-9]{64}$/),
    stale: z.boolean(),
    workflow: financeWorkflowSchema,
  })
  .strict();
export type FinancePerformance = z.infer<typeof financePerformanceSchema>;
export const financeAllocationRowSchema = z
  .object({
    adminUserId: employeeId,
    name: z.string().max(128),
    performance: financeMoneySchema,
    eligible: z.boolean(),
    grossCents: financeMoneySchema,
  })
  .strict();
export const financeAllocationSchema = z
  .object({
    id,
    version: z.number().int().positive(),
    certificationId: id,
    certificationHash: z.string().length(64),
    performanceId: id,
    performanceHash: z.string().length(64),
    snapshot: z
      .object({
        year: financeYearSchema,
        distributionBaseCents: financeSignedMoneySchema,
        poolCents: financeMoneySchema,
        totalPerformance: financeMoneySchema,
        rows: z.array(financeAllocationRowSchema).max(5000),
      })
      .strict(),
    snapshotHash: z.string().regex(/^[a-f0-9]{64}$/),
    stale: z.boolean(),
    description: text,
    correctionReason: text.optional(),
    workflow: financeWorkflowSchema,
  })
  .strict();
export type FinanceAllocation = z.infer<typeof financeAllocationSchema>;
export const financePaymentInputSchema = z
  .object({
    allocationId: id,
    adminUserId: employeeId,
    grossCents: financeMoneySchema.refine(x => x > 0),
    taxCents: financeMoneySchema,
    paidDate: date,
    sourceKey: id,
    description: text,
    proof: text,
  })
  .strict()
  .refine(x => x.taxCents <= x.grossCents, "tax不得超过gross");
export const financePaymentSchema = z
  .object({
    id,
    data: financePaymentInputSchema,
    netCents: financeMoneySchema,
    workflow: financeWorkflowSchema,
  })
  .strict();
export type FinancePayment = z.infer<typeof financePaymentSchema>;
export const financeTemplateSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(128),
    entry: financeEntryInputSchema,
    active: z.boolean(),
  })
  .strict();
export type FinanceTemplate = z.infer<typeof financeTemplateSchema>;
export const financeMonthlyAdjustmentFieldSchema = z.enum([
  "income",
  "salesCost",
  "payroll",
  "expense",
  "cashInCents",
  "cashOutCents",
]);
export type FinanceMonthlyAdjustmentField = z.infer<
  typeof financeMonthlyAdjustmentFieldSchema
>;
export const financeMonthlyAdjustmentLogSchema = z
  .object({
    action: z.enum(["adjust", "clear"]),
    previousDeltaCents: financeSignedMoneySchema,
    deltaCents: financeSignedMoneySchema,
    baseSnapshotCents: financeMoneySchema.optional(),
    targetSnapshotCents: financeMoneySchema.optional(),
    note: text,
    actorId: employeeId,
    at: dateTime(),
  })
  .strict();
export type FinanceMonthlyAdjustmentLog = z.infer<
  typeof financeMonthlyAdjustmentLogSchema
>;
export const financeMonthlyAdjustmentSchema = z
  .object({
    period,
    field: financeMonthlyAdjustmentFieldSchema,
    /** 有符号差额（分）：最终生效值 = max(0, 系统原值 + deltaCents) */
    deltaCents: financeSignedMoneySchema,
    /** 最近一次调整时的系统原值快照 */
    baseSnapshotCents: financeMoneySchema.optional(),
    note: text,
    updatedBy: employeeId,
    updatedAt: dateTime(),
    history: z.array(financeMonthlyAdjustmentLogSchema).max(50).optional(),
  })
  .strict();
export type FinanceMonthlyAdjustment = z.infer<
  typeof financeMonthlyAdjustmentSchema
>;
export const financeYearStateSchema = z
  .object({
    schemaVersion: z.literal(1),
    year: financeYearSchema,
    entries: z.array(financeEntrySchema).max(5000),
    templates: z.array(financeTemplateSchema).max(100),
    certifications: z.array(financeCertificationSchema).max(50),
    performanceRecords: z.array(financePerformanceSchema).max(50),
    allocationRecords: z.array(financeAllocationSchema).max(50),
    payments: z.array(financePaymentSchema).max(5000),
    monthlyAdjustments: z
      .array(financeMonthlyAdjustmentSchema)
      .max(200)
      .optional(),
  })
  .strict();
export type FinanceYearState = z.infer<typeof financeYearStateSchema>;
export const financeEquityActionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("payroll.save"),
      rows: z
        .array(
          z
            .object({
              id: id.optional(),
              data: financeEntryInputSchema.refine(
                data => data.kind === "payroll",
                "工资批量保存仅接受payroll单据"
              ),
            })
            .strict()
        )
        .min(1)
        .max(500),
    })
    .strict(),
  z
    .object({
      type: z.literal("entry.save"),
      id: id.optional(),
      data: financeEntryInputSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("entry.correct"),
      id,
      reason: text,
      data: financeEntryInputSchema,
    })
    .strict(),
  z.object({ type: z.literal("entry.submit"), id }).strict(),
  z.object({ type: z.literal("entry.approve"), id }).strict(),
  z.object({ type: z.literal("entry.return"), id, reason: text }).strict(),
  z
    .object({
      type: z.literal("entry.import"),
      rows: z.array(financeEntryInputSchema).min(1).max(500),
    })
    .strict(),
  z
    .object({
      type: z.literal("template.save"),
      id: id.optional(),
      name: z.string().trim().min(1).max(128),
      entry: financeEntryInputSchema,
      active: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal("template.generate"),
      month: z.number().int().min(1).max(12),
    })
    .strict(),
  z
    .object({
      type: z.literal("year.save"),
      data: financeCertificationInputSchema,
    })
    .strict(),
  z.object({ type: z.literal("year.submit"), id }).strict(),
  z.object({ type: z.literal("year.approve"), id }).strict(),
  z.object({ type: z.literal("year.return"), id, reason: text }).strict(),
  z
    .object({
      type: z.literal("performance.save"),
      data: financePerformanceInputSchema,
    })
    .strict(),
  z.object({ type: z.literal("performance.submit"), id }).strict(),
  z.object({ type: z.literal("performance.approve"), id }).strict(),
  z
    .object({ type: z.literal("performance.return"), id, reason: text })
    .strict(),
  z
    .object({
      type: z.literal("allocation.save"),
      description: text,
      correctionReason: text.optional(),
    })
    .strict(),
  z.object({ type: z.literal("allocation.submit"), id }).strict(),
  z.object({ type: z.literal("allocation.approve"), id }).strict(),
  z.object({ type: z.literal("allocation.return"), id, reason: text }).strict(),
  z
    .object({
      type: z.literal("payment.save"),
      id: id.optional(),
      data: financePaymentInputSchema,
    })
    .strict(),
  z.object({ type: z.literal("payment.submit"), id }).strict(),
  z.object({ type: z.literal("payment.approve"), id }).strict(),
  z.object({ type: z.literal("payment.return"), id, reason: text }).strict(),
  z
    .object({
      type: z.literal("monthly.adjust"),
      period,
      field: financeMonthlyAdjustmentFieldSchema,
      deltaCents: financeSignedMoneySchema,
      baseSnapshotCents: financeMoneySchema.optional(),
      note: text,
    })
    .strict(),
  z
    .object({
      type: z.literal("monthly.clear"),
      period,
      field: financeMonthlyAdjustmentFieldSchema,
      note: text.optional(),
    })
    .strict(),
]);
export type FinanceEquityAction = z.infer<typeof financeEquityActionSchema>;
export const financeEquityQuerySchema = z
  .object({ year: financeYearSchema })
  .strict();
export const financeEquityMutationSchema = z
  .object({
    year: financeYearSchema,
    expectedRevision: z.number().int().min(0).max(4294967294),
    requestId: z
      .string()
      .min(16)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/),
    action: financeEquityActionSchema,
  })
  .strict();
export type FinanceEquityMutation = z.infer<typeof financeEquityMutationSchema>;
export const financeEquityGrantSchema = z
  .object({
    adminUserId: employeeId,
    canWrite: z.boolean(),
    canReview: z.boolean(),
    requestId: z
      .string()
      .min(16)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/),
    expectedRevision: z.number().int().min(0).max(4294967294),
  })
  .strict();
export type FinanceEquityGrantInput = z.infer<typeof financeEquityGrantSchema>;
export interface FinanceEquityGrant {
  adminUserId: number;
  canWrite: boolean;
  canReview: boolean;
}
export interface FinanceEquityMeta {
  companyId: typeof FINANCE_EQUITY_COMPANY_ID;
  companyName: string;
  actorId: number;
  canRead: boolean;
  canWrite: boolean;
  canReview: boolean;
  isSuper: boolean;
  employees?: FinanceEmployee[];
  grants?: FinanceEquityGrant[];
  grantsRevision?: number;
}
export type FinanceAutoEntrySource =
  | "business_order"
  | "mall_order"
  | "procurement_inbound";
export interface FinanceAutoEntry {
  id: string;
  source: FinanceAutoEntrySource;
  kind: "income" | "salesCost";
  period: string;
  orderNo: string;
  counterparty: string;
  description: string;
  status: string;
  amountCents: number;
  paidCents: number;
  paidDate?: string;
}
export interface FinancePackageResidualDetail {
  poolId: number;
  poolCode: string;
  costCents: number;
  salesCents: number;
  residualCents: number;
}
export interface FinanceAutoSyncSummary {
  businessOrderCents: number;
  businessOrderCount: number;
  mallOrderCents: number;
  mallOrderCount: number;
  procurementCents: number;
  procurementCount: number;
  businessCashInCents: number;
  mallCashInCents: number;
  procurementCashOutCents: number;
  inventoryValueCents: number;
  regularInventoryCents: number;
  inTransitInventoryCents: number;
  packageResidualCents: number;
  packagePoolCount: number;
  packagePools?: FinancePackageResidualDetail[];
  syncedAt: string;
}
export interface FinanceEquityWorkspace {
  companyId: typeof FINANCE_EQUITY_COMPANY_ID;
  year: number;
  revision: number;
  store: {
    entries: FinanceEntry[];
    years: FinanceCertification[];
    templates: FinanceTemplate[];
    monthlyAdjustments?: FinanceMonthlyAdjustment[];
  };
  equity: {
    year: number;
    performanceRecords: FinancePerformance[];
    allocationRecords: FinanceAllocation[];
    payments: FinancePayment[];
  };
  /** 服务器计算；现金按paidDate年度跨归属period汇总，利润只按period与confirmed计算。 */
  profit: FinanceProfit;
  totals: FinanceProfit;
  cashInCents: number;
  cashOutCents: number;
  monthly: Array<{
    month: number;
    period: string;
    profit: FinanceProfit;
    cashInCents: number;
    cashOutCents: number;
    base?: Record<FinanceMonthlyAdjustmentField, number>;
  }>;
  autoSync?: FinanceAutoSyncSummary;
  autoEntries?: FinanceAutoEntry[];
}
/** 本人响应不含企业利润、基数、分享池、业绩分母、完整名单或他人工资。 */
export interface FinanceEquityMine {
  year: number;
  actorId: number;
  payroll: Array<{
    id: string;
    period: string;
    grossCents: number;
    commissionCents: number;
    taxCents: number;
    personalSocialInsuranceCents?: number;
    personalDeductionsCents: number;
    netCents: number;
    status: "confirmed";
    paidDate?: string;
  }>;
  allocations: Array<{
    allocationId: string;
    version: number;
    financialVersion: number;
    performanceVersion: number;
    performanceCents: number;
    sharePercent: string;
    evidence: string;
    grossCents: number;
    stale: boolean;
  }>;
  payments: Array<{
    id: string;
    allocationId: string;
    grossCents: number;
    taxCents: number;
    netCents: number;
    paidDate: string;
    status: "review" | "confirmed";
  }>;
  pending: boolean;
}
/** 个人中心工资条只读返回，严格按当前登录员工隔离，不含公司成本、财务内部备注或他人信息。 */
export interface FinanceMyPayrollOtherItem {
  id: string;
  kind: "reimbursement" | "bonus" | "extra";
  label: string;
  amountCents: number;
}
export interface FinanceMyPayrollCommissionSource {
  key: string;
  kind: "sales" | "procurement";
  orderNo: string;
  amountCents: number;
}
export interface FinanceMyPayrollRecord {
  id: string;
  period: string;
  status: "draft" | "review" | "confirmed";
  fixedCents: number;
  baseFixedCents?: number;
  expectedWorkDaysHundredths?: number;
  actualWorkDaysHundredths?: number;
  grossCents: number;
  commissionCents: number;
  commissionLinked: boolean;
  commissionSources: FinanceMyPayrollCommissionSource[];
  personalSocialInsuranceCents: number;
  personalDeductionsCents: number;
  taxCents: number;
  otherTotalCents: number;
  otherItems: FinanceMyPayrollOtherItem[];
  netCents: number;
}
export interface FinanceMyPayroll {
  year: number;
  actorId: number;
  records: FinanceMyPayrollRecord[];
}
/** meta(undefined), workspace({year}), mine({year}), mutate(envelope), grant(envelope).
 * 每次写入返回新 workspace；grant expectedRevision 使用 meta.grantsRevision（与年度 revision 独立）。
 * requestId 全模块全局唯一：相同操作者/规范化 payload 重放原结果，任何不同内容冲突。
 * CSV/Excel由前端解析后 entry.import 或 payroll.save；后端全量≤500行校验、原子写入，不执行任意公式。
 * payroll.save rows={id?,data}：活动工资记录可直接编辑并立即确认生效，保留sourceKey；同员工月份不得新增活动记录冲突。
 * 财务中心允许同一授权人自审；工资记录保存即生效。
 */
export type FinanceEquityRpcContract = {
  meta: { input: undefined; output: FinanceEquityMeta };
  workspace: { input: { year: number }; output: FinanceEquityWorkspace };
  mine: { input: { year: number }; output: FinanceEquityMine };
  myPayroll?: { input: { year: number }; output: FinanceMyPayroll };
  payrollSources?: { input: FinancePayrollSourcesInput; output: FinancePayrollSources };
  mutate: { input: FinanceEquityMutation; output: FinanceEquityWorkspace };
  grant: {
    input: FinanceEquityGrantInput;
    output: { revision: number; grants: FinanceEquityGrant[] };
  };
};
