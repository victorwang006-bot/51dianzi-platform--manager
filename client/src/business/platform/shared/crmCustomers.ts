import { z } from "zod";
import { businessIndustryCodeSchema } from "./businessIndustry";
import type { ContactSummary } from "./customerContacts";

export const CUSTOMER_GRADES = ["A", "B", "C", "D"] as const;
export const CUSTOMER_STAGES = ["new", "following", "quoted", "won", "paused", "invalid"] as const;
export const CUSTOMER_SCALES = ["unknown", "1-20", "21-50", "51-100", "101-500", "500+"] as const;
export const CUSTOMER_FOLLOW_METHODS = ["phone", "wechat", "email", "visit", "other"] as const;
export const CUSTOMER_GRADE_LABELS = { A: "A · 重点客户", B: "B · 重点培育", C: "C · 普通线索", D: "D · 低优先级" };
export const CUSTOMER_STAGE_LABELS = { new: "新线索", following: "跟进中", quoted: "报价中", won: "已成交", paused: "暂缓", invalid: "无效" };
export const CUSTOMER_SCALE_LABELS = { unknown: "未知", "1-20": "1—20人", "21-50": "21—50人", "51-100": "51—100人", "101-500": "101—500人", "500+": "500人以上" };
export const CUSTOMER_FOLLOW_LABELS = { phone: "电话", wechat: "微信", email: "邮件", visit: "拜访", other: "其他" };
export const customerRequestIdSchema = z.string().min(16).max(80).regex(/^[A-Za-z0-9_-]+$/);
const optionalText = (length: number) => z.string().trim().max(length).default("");

/** Format plausibility only, not verification of ownership or reachability. */
export function isCustomerPhone(value: string): boolean {
  const normalized = value.normalize("NFKC").trim();
  const main = normalized.replace(/\s*(?:ext\.?|x|#|转|分机)\s*\d{1,6}\s*$/i, "");
  if (!/^(?:\+|\(|\d)[\d() .-]*$/.test(main)) return false;
  const digits = main.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return false;
  let balance = 0;
  for (const char of main) {
    if (char === "(") balance++;
    if (char === ")" && --balance < 0) return false;
  }
  return balance === 0;
}
type CustomerCompletionRecord = { name?: string | null; contactName?: string | null; phone?: string | null };
/** Omitted summary keeps old read compatibility; explicit undefined means unverified,
 * not complete/incomplete. A verified summary contains only active contacts/methods. */
export function customerNeedsCompletion(record: CustomerCompletionRecord): boolean;
export function customerNeedsCompletion(record: CustomerCompletionRecord, summary: ContactSummary | null | undefined): boolean | undefined;
export function customerNeedsCompletion(record: CustomerCompletionRecord, summary?: ContactSummary | null): boolean | undefined {
  if (!record.name?.trim()) return true;
  if (arguments.length < 2) return !record.contactName?.trim() || !record.phone?.trim();
  if (summary === undefined) return undefined;
  const primary = summary?.primaryContact;
  if (!primary?.name?.trim()) return true;
  return !primary.methods.some(method => {
    const value = method.value.trim();
    if (!value || value.length > 254) return false;
    // Match contactMethodSchema without a runtime import cycle: it imports this
    // module. Historical phone text is intentionally represented as `other`.
    switch (method.type) {
      case "mobile":
      case "landline": return isCustomerPhone(value);
      case "email": return z.string().email().safeParse(value).success;
      case "wechat":
      case "qq":
      case "other": return true;
      default: return false;
    }
  });
}

/** Query status alone is insufficient: caller must prove current scope/customer.
 * A cached success is never verification for this mount. No UI/data side effects. */
export function customerContactSummaryQueryVerified(query: {
  isSuccess?: boolean;
  isError?: boolean;
  isPending?: boolean;
  isFetching?: boolean;
  isPlaceholderData?: boolean;
  isFetchedAfterMount?: boolean;
}, scopeReady: boolean): boolean {
  return scopeReady && query.isSuccess === true && query.isFetchedAfterMount === true
    && !query.isError && !query.isPending && !query.isFetching && !query.isPlaceholderData;
}

export const customerDataSchema = z.object({
  name: z.string().trim().min(1, "请输入客户名称").max(128, "客户名称不能超过128字"),
  industryCode: businessIndustryCodeSchema,
  contactName: z.string({ error: "请输入联系人" }).trim().min(1, "请输入联系人").max(64, "联系人不能超过64字"),
  phone: z.string({ error: "请输入电话" }).trim().min(1, "请输入电话").max(64, "电话不能超过64字").refine(value => !value || isCustomerPhone(value), "请输入有效电话，可填写手机、座机或国际号码"),
  email: z.string().trim().max(254).refine(value => !value || z.string().email().safeParse(value).success, "请输入有效邮箱").default(""),
  province: optionalText(64), city: optionalText(64), district: optionalText(64), address: optionalText(500),
  scale: z.enum(CUSTOMER_SCALES).default("unknown"),
  grade: z.enum(CUSTOMER_GRADES).default("C"),
  stage: z.enum(CUSTOMER_STAGES).default("new"),
  source: optionalText(128),
  nextFollowUpAt: z.string().datetime({ offset: true }).nullable().default(null),
  assignedUserId: z.number().int().positive().optional(),
});
export type CustomerData = z.infer<typeof customerDataSchema>;
export type CustomerRecord = Omit<CustomerData, "assignedUserId" | "industryCode"> & {
  /** Read compatibility only: legacy NULL and unknown historical codes are not guessed. */
  industryCode: string | null;
  id: number; enterpriseId: number; assignedUserId: number; assignedName: string;
  createdByUserId: number; createdByName: string; createdAt: string; updatedAt: string;
  version: number; archivedAt: string | null; archiveReason: string | null; lastFollowUpAt: string | null;
  /** Per-row server-authoritative transfer permission (original owner, active team leader, or enterprise manager/super admin). */
  canTransfer?: boolean;
  /** Only picker reads attach immutable creation/frozen-team evidence; source remains business text. */
  pickerProvenance?: {
    teamId: number | null; teamName: string | null;
    creationOrigin: "backend" | "unverified"; createdAdminAccountId: number | null;
  };
};
export type CustomerFollowUp = {
  id: number; customerId: number; authorUserId: number; authorName: string;
  method: typeof CUSTOMER_FOLLOW_METHODS[number]; content: string; occurredAt: string; createdAt: string;
  correctionOfId: number | null;
};
export type CustomerAudit = {
  id: number; action: string; actorUserId: number; actorName: string; note: string; createdAt: string;
};
export type CustomerMember = { userId: number; name: string };
export type CustomerTeam = { teamId: number; name: string; members: CustomerMember[] };
export type CustomerContext = {
  actorUserId: number; canManageAll: boolean; canReadAll: boolean; members: CustomerMember[];
  canReadEnterprise: boolean; canReadTeam: boolean; teams: CustomerTeam[]; defaultTeamId: number | null;
  /** Active enterprise members with customer read+write permission eligible as transfer recipients. */
  transferTargets?: CustomerMember[];
  /** Additive rollout guard: never infer the order-picker default from canManageAll. */
  salesOrderPicker?: {
    scope: "mine" | "team"; teamId: number | null; teamName: string | null;
    creationOrigin: "backend";
  };
};
export const customerCreateSchema = z.object({
  data: customerDataSchema, requestId: customerRequestIdSchema,
  initialFollowUp: z.string().trim().max(4000).default(""),
  confirmDuplicate: z.boolean().default(false),
});
export const customerUpdateSchema = z.object({
  id: z.number().int().positive(), data: customerDataSchema, version: z.number().int().positive(),
  confirmDuplicate: z.boolean().default(false),
});
export const customerBatchTransferSchema = z.object({
  items: z.array(z.object({
    id: z.number().int().positive(),
    version: z.number().int().positive(),
  })).min(1, "请至少选择一个客户").max(100, "单次最多转移100个客户")
    .refine(items => new Set(items.map(item => item.id)).size === items.length, "存在重复的客户记录"),
  assignedUserId: z.number().int().positive("请选择新的销售负责人"),
  reason: z.string().trim().min(1, "请输入转移原因").max(500),
});
export type CustomerBatchTransferInput = z.infer<typeof customerBatchTransferSchema>;
/** Real calendar dates only; CRM uses MySQL DATETIME's 1000–9999 year domain. */
const customerUpdatedDateSchema = z.iso.date({ error: "请输入有效日期（YYYY-MM-DD）" })
  .refine(value => value >= "1000-01-01", "日期不能早于1000-01-01");
export const customerUpdatedRangeSchema = z.object({
  updatedFrom: customerUpdatedDateSchema.optional(),
  // Reject overflow instead of producing an invalid SQL boundary or widening the range.
  updatedTo: customerUpdatedDateSchema.refine(value => value < "9999-12-31", "结束日期不能晚于9999-12-30").optional(),
}).refine(value => value.updatedFrom === undefined || value.updatedTo === undefined || value.updatedFrom <= value.updatedTo, {
  message: "开始日期不能晚于结束日期", path: ["updatedTo"],
});

/** Beijing natural days: inclusive local midnight, exclusive midnight after the end day.
 * UTC arithmetic is only calendar arithmetic; these strings are Beijing DATETIME wall clocks. */
export function customerUpdatedSqlBounds(input: z.input<typeof customerUpdatedRangeSchema>) {
  const range = customerUpdatedRangeSchema.parse(input);
  let updatedBefore: string | undefined;
  if (range.updatedTo !== undefined) {
    const nextDay = new Date(`${range.updatedTo}T00:00:00.000Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    updatedBefore = `${nextDay.toISOString().slice(0, 10)} 00:00:00`;
  }
  return {
    updatedFrom: range.updatedFrom === undefined ? undefined : `${range.updatedFrom} 00:00:00`,
    updatedBefore,
  };
}

const validCustomerTeamScope = (input: { scope: string; teamId?: number }) =>
  input.scope === "team" ? input.teamId !== undefined : input.teamId === undefined;
const customerTeamScopeRefinement = { message: "团队范围必须选择团队，其他范围不能携带团队", path: ["teamId"] };
/** Shape is shared with the list; the service also checks this refinement for direct calls. */
export const customerListScopeSchema = z.object({
  scope: z.enum(["mine", "team", "all"]).default("mine"),
  teamId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
}).refine(validCustomerTeamScope, customerTeamScopeRefinement);

/** A narrowing list predicate only; undefined preserves the original query, [] matches none. */
export const customerListIdsSchema = z.array(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)).max(2000).optional();
export const customerListSchema = customerUpdatedRangeSchema.safeExtend({
  keyword: optionalText(128), grade: z.enum(CUSTOMER_GRADES).optional(), stage: z.enum(CUSTOMER_STAGES).optional(),
  customerIds: customerListIdsSchema,
  // Existing list API, not a new CRM store. Omission preserves native workbench behavior.
  salesOrderPicker: z.enum(["current_team", "enterprise"]).optional(),
  ...customerListScopeSchema.shape, assignedUserId: z.number().int().positive().optional(),
  starUserId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  starMode: z.literal("assignee").optional(),
  expectedEnterpriseId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  expectedActorUserId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  archived: z.boolean().default(false), due: z.enum(["all", "today", "overdue"]).default("all"),
  page: z.number().int().min(1).max(100000).default(1), pageSize: z.number().int().min(1).max(100).default(20),
}).refine(validCustomerTeamScope, customerTeamScopeRefinement);
export const customerFollowUpSchema = z.object({
  customerId: z.number().int().positive(), requestId: customerRequestIdSchema,
  method: z.enum(CUSTOMER_FOLLOW_METHODS).default("phone"),
  content: z.string().trim().min(1, "请输入跟进内容").max(4000),
  occurredAt: z.string().datetime({ offset: true }),
  nextFollowUpAt: z.string().datetime({ offset: true }).nullable(),
  stage: z.enum(CUSTOMER_STAGES).optional(),
  correctionOfId: z.number().int().positive().optional(),
});
