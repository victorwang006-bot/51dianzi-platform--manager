import { createFinanceEquityRouter } from "./financeEquityRouter";
import { staffOrganizationRouter } from "./routers/staffOrganization";
import { createAdminNewInformationRouterForSource } from "./routers/adminNewInformation";
import { createAdminNewInformationSourceForContext } from "./services/adminNewInformationSources";
import { businessRouter } from "./businessRouter";
import { officialTeamsRouter } from "./routers/officialTeams";
import { personalCenterRouter } from "./personalCenterRouter";
import { personalCenterService } from "./personalCenterService";
import { officialChannelInventoryRouter } from "./routers/officialChannelInventory";
import { officialChannelLegacyRouter } from "./routers/officialChannelLegacy";
import { officialMallRouter, officialMallPublicRouter } from "./routers/officialMall";
import { officialMallInquiryRouter } from "./routers/officialMallInquiry";
import { archiveStaff, previewStaffArchive } from "./staffArchive";
import { staffArchiveInput, staffArchivePreviewInput } from "./staffArchiveModel";
import { COOKIE_NAME } from "@shared/const";
import {
  ASSIGNABLE_ADMIN_PERMISSIONS,
  hasAdminPermission,
  isAssignableAdminPermission,
  normalizeAssignedAdminPermissions,
  resolveAdminPermissions,
  type AdminPermission,
  type AdminRole,
} from "@shared/adminPermissions";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  getResetChannels,
  hashPassword,
  loginWithPassword,
  recoverUsernameWithCode,
  requestPasswordReset,
  requestUsernameRecovery,
  resetPasswordWithCode,
} from "./adminAuth";
import type { TrpcContext } from "./_core/context";
import { getSessionCookieOptions } from "./_core/cookies";
import { ENV } from "./_core/env";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import * as db from "./db";
import {
  getCnRegistrationReviewDetail,
  getCnRegistrationReviewQueue,
  approveCnRegistrationAndEnableCrm,
  reviewCnRegistrationDraft,
} from "./cnRegistrationReview";
import { cnReviewCrmError } from "./services/cnReviewCrmError";
import { storageGetOssSignedUrl, storagePut } from "./storage";
import { ENV as hkStorageEnv } from "./_core/env";
import { removeLocalFile, saveLocalFile } from "./localUpload";
import {
  getPlatformOrderDetail,
  getPlatformOrderStats,
  listPlatformOrders,
} from "./platformOrderApi";
import {
  getPlatformUserForumMessages,
  getPlatformUserModerationHistory,
  getPlatformErpUserIds,
  getPlatformUserStats,
  hidePlatformForumMessage,
  listPlatformUsers,
  setPlatformUserForumMute,
  setPlatformUserLoginDisabled,
} from "./platformUserApi";
import { getPlatformAnalyticsOverview } from "./platformAnalyticsApi";
import { completePlatformCrmRebind, validatePlatformCrmRebindTarget } from "./platformCrmApi";
import {
  listPlatformEnterpriseMembers,
  setPlatformEnterpriseLoginDisabled,
  setPlatformEnterpriseMemberPermissions,
  setPlatformEnterpriseMemberScope,
  setPlatformEnterpriseMemberStatus,
} from "./platformEnterpriseApi";
import {
  getPlatformHomepageFeatureStatus,
  setPlatformHomepageFeatured,
  setPlatformHomepageShowcased,
} from "./platformCompanyMediaApi";
import {
  cancelPlatformAgencyCertification,
  getPlatformAgencyCertificationDocument,
  listPlatformAgencyCertifications,
  reviewPlatformAgencyCertification,
  upsertPlatformAgencyCertification,
} from "./platformAgencyCertificationApi";
import {
  approvePlatformSpotVerificationReview,
  cancelPlatformSpotVerification,
  listPlatformActiveSpotVerifications,
  listPlatformSpotVerificationReviews,
  rejectPlatformSpotVerificationReview,
} from "./platformSpotVerificationApi";
import { ERP_PERMISSION_KEYS } from "../shared/erpPermissions";
import { portalClientMessageIdSchema } from "./portalClientMessageId";
import { normalizeAdminUsername } from "../shared/adminUsername";
import { getAdminLoginHistory } from "./adminLoginSecurity";
import {
  ADMIN_NOTIFICATION_MODULES,
  type AdminNotificationModule,
} from "../shared/adminModuleNotifications";
import {
  COMPETITOR_DISPLAY_VALIDATION_MESSAGE,
  containsCompetitorDisplayName,
} from "../shared/competitorDisplayPolicy";
import {
  isValidCalendarDate,
  MERCHANT_CREATED_AT_PRESETS,
} from "../shared/merchantCreatedAtFilter";
import {
  ENTERPRISE_SERVICE_AGREEMENT_HASH,
  ENTERPRISE_SERVICE_AGREEMENT_VERSION,
} from "../shared/enterpriseServiceAgreementSummary";
import { hkRegistrationDataSchema } from "../shared/hongKongRegistration";
// 允许的上传类型与大小限制
const MAX_PDF_SIZE = 20 * 1024 * 1024; // 20MB
const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB
const IMAGE_MIME_MAP: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** 图片魔数校验：核对文件头是否与声明的 mimeType 匹配，拒绝伪装图片的垃圾数据 */
function isValidImageBuffer(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  switch (mimeType) {
    case "image/png":
      return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "image/jpeg":
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case "image/webp":
      return buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP";
    case "image/gif": {
      const head = buffer.subarray(0, 6).toString("latin1");
      return head === "GIF87a" || head === "GIF89a";
    }
    default:
      return false;
  }
}

const COMPANY_WALL_MIME_SCHEMA = z.enum(["image/jpeg", "image/png", "image/webp"]);
const COMPANY_WALL_CATEGORY_SCHEMA = z.enum(["storefront", "office", "warehouse", "production", "team", "other"]);
const COMPANY_WALL_MAX_BYTES = 8 * 1024 * 1024;
const COMPANY_WALL_THUMBNAIL_MAX_BYTES = 1024 * 1024;
const AGENCY_CERTIFICATION_MAX_BYTES = 10 * 1024 * 1024;
const AGENCY_CERTIFICATION_MAX_BASE64_LENGTH = Math.ceil(AGENCY_CERTIFICATION_MAX_BYTES / 3) * 4;
const AGENCY_CERTIFICATION_MIME_SCHEMA = z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** 代理品牌以用户可读名称保存；全角符号归一且按大小写去重，保留括号中的说明。 */
function normalizeAgencyCertificationBrands(values: string[]) {
  const brands: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    for (const part of value.normalize("NFKC").split(/[,;\n\r]+/)) {
      const brand = part.trim();
      if (!brand) continue;
      const dedupeKey = brand.toLocaleLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      brands.push(brand);
    }
  }
  return brands;
}

function isValidAgencyCertificationBuffer(buffer: Buffer, mimeType: string) {
  if (buffer.length < 4) return false;
  if (mimeType === "application/pdf") return buffer.subarray(0, 4).toString("latin1") === "%PDF";
  return isValidImageBuffer(buffer, mimeType);
}

const AGENCY_CERTIFICATION_BRANDS_SCHEMA = z.array(z.string().max(2_560))
  .min(1, "请至少填写一个代理品牌")
  .max(30, "代理品牌最多 30 项")
  .transform(normalizeAgencyCertificationBrands)
  .refine(brands => brands.length > 0, "请至少填写一个代理品牌")
  .refine(brands => brands.length <= 30, "代理品牌最多 30 项")
  .refine(brands => brands.every(brand => brand.length <= 80), "每个代理品牌最多 80 个字符");

const AGENCY_CERTIFICATION_FILE_SCHEMA = z.object({
  fileName: z.string().trim().min(1, "证件文件名不能为空").max(255),
  mimeType: AGENCY_CERTIFICATION_MIME_SCHEMA,
  base64: z.string().min(4, "代理证文件为空").max(AGENCY_CERTIFICATION_MAX_BASE64_LENGTH, "代理证不能超过 10MiB"),
}).superRefine((file, ctx) => {
  // 先校验字符和理论上限，再解码，避免恶意客户端让服务端分配无限大 Buffer。
  if (file.base64.length > AGENCY_CERTIFICATION_MAX_BASE64_LENGTH) return;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.base64)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["base64"], message: "代理证文件编码无效" });
    return;
  }
  const content = Buffer.from(file.base64, "base64");
  if (content.length > AGENCY_CERTIFICATION_MAX_BYTES) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["base64"], message: "代理证不能超过 10MiB" });
    return;
  }
  if (!isValidAgencyCertificationBuffer(content, file.mimeType)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["base64"], message: "代理证文件内容与类型不匹配" });
  }
});
function companyWallStorageUrl(relativeUrl: string) {
  if (/^https?:\/\//i.test(relativeUrl)) return relativeUrl;
  const configured = process.env.ADMIN_PUBLIC_ORIGIN?.trim() || "https://admin.51dianzi.com";
  let origin: URL;
  try {
    origin = new URL(configured);
  } catch {
    origin = new URL("https://admin.51dianzi.com");
  }
  if (!/^https?:$/.test(origin.protocol)) origin = new URL("https://admin.51dianzi.com");
  return new URL(relativeUrl.replace(/^\/+/, ""), `${origin.origin}/`).toString();
}

function companyWallThumbnailUrl(relativeUrl: string) {
  const path = relativeUrl.replace(/^\/+/, "").replace(/^uploads\/company-wall\//, "");
  const configured = process.env.PLATFORM_PUBLIC_ORIGIN?.trim() || "https://51dianzi.com";
  let origin: URL;
  try {
    origin = new URL(configured);
  } catch {
    origin = new URL("https://51dianzi.com");
  }
  if (!/^https?:$/.test(origin.protocol)) origin = new URL("https://51dianzi.com");
  return new URL(`company-uploads/${path}`, `${origin.origin}/`).toString();
}

// 管理员权限中间件：要求 role 为 admin
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "需要管理员权限" });
  }
  return next({ ctx });
});

/** 本地账号按 adminRole 校验；Manus OAuth 管理员兼容为 super_admin。 */
const adminPermissionProcedure = (permission: AdminPermission) =>
  adminProcedure.use(({ ctx, next }) => {
    const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
    if (!hasAdminPermission(role, permission, ctx.adminPermissions)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "当前角色无权执行此操作" });
    }
    return next({ ctx });
  });

const materialReadProcedure = adminPermissionProcedure("materials.read");
const materialWriteProcedure = adminPermissionProcedure("materials.write");
const merchantReadProcedure = adminPermissionProcedure("merchants.read");
const merchantWriteProcedure = adminPermissionProcedure("merchants.write");
const portalUserReadProcedure = adminPermissionProcedure("portalUsers.read");
const portalUserManageProcedure = adminPermissionProcedure("portalUsers.manage");
const messageReadProcedure = adminPermissionProcedure("messages.read");
const messageWriteProcedure = adminPermissionProcedure("messages.write");
/** 开户消息内查询客户归属时，同时要求消息读取和商户读取权限。 */
const messageMerchantReadProcedure = messageReadProcedure.use(({ ctx, next }) => {
  const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
  if (!hasAdminPermission(role, "merchants.read", ctx.adminPermissions)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "当前角色无权查询客户归属" });
  }
  return next({ ctx });
});
const orderReadProcedure = adminPermissionProcedure("orders.read");
const analyticsReadProcedure = adminPermissionProcedure("analytics.read");
const adminManageProcedure = adminPermissionProcedure("admins.manage");
const logsReadProcedure = adminPermissionProcedure("logs.read");
/** 操作记录同时要求商户读与日志读；不能仅因能看商户就获得审计轨迹。 */
const merchantOperationRecordsProcedure = merchantReadProcedure.use(({ ctx, next }) => {
  const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
  if (!hasAdminPermission(role, "logs.read", ctx.adminPermissions)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "当前角色无权查看操作记录" });
  }
  return next({ ctx });
});
/** 网站登录属于跨商户账号控制，必须同时具备商户写和前台用户管理权限。 */
const merchantUserLoginProcedure = merchantWriteProcedure.use(({ ctx, next }) => {
  const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
  if (!hasAdminPermission(role, "portalUsers.manage", ctx.adminPermissions)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "当前角色无权启停网站登录" });
  }
  return next({ ctx });
});
const crmRebindProcedure = adminProcedure.use(({ ctx, next }) => {
  const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
  if (role !== "super_admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "只有超级管理员可以执行 ERP 超级管理员换绑" });
  }
  return next({ ctx });
});
const salesOwnerAssignProcedure = adminProcedure.use(({ ctx, next }) => {
  const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
  if (role !== "super_admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "只有超级管理员可以分配销售负责人" });
  }
  return next({ ctx });
});

const adminPermissionInput = z
  .array(z.string().trim().max(64))
  // 旧版编辑弹窗会回传服务端自动附加的 profile.manage；兼容该固定权限，
  // 但继续拒绝 admins.manage、logs.read 等真正不可下放的系统权限。
  .max(ASSIGNABLE_ADMIN_PERMISSIONS.length + 1)
  .refine(
    values => values.every(value => isAssignableAdminPermission(value) || value === "profile.manage"),
    "包含不可分配的模块权限",
  )
  .transform(values => normalizeAssignedAdminPermissions(values));

function assertHasBusinessPermission(role: AdminRole, permissions?: AdminPermission[]) {
  if (role === "super_admin" || permissions === undefined) return;
  if (permissions.length === 0 || (permissions.length === 1 && permissions[0] === "profile.manage")) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "普通用户至少需要一个业务模块权限" });
  }
}

function permissionAuditFromContext(ctx: TrpcContext) {
  const actor = auditActorFromContext(ctx);
  return {
    operatorAdminUserId: ctx.adminAccount?.id ?? null,
    operatorName: actor.operatorName,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  };
}

function auditActorFromContext(ctx: TrpcContext) {
  const forwarded = ctx.req.headers["x-forwarded-for"];
  const forwardedIp = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(",")[0]?.trim();
  return {
    operatorId: ctx.user?.id ?? null,
    operatorName: ctx.user?.name ?? ctx.adminAccount?.username ?? "system",
    operatorRole: ctx.adminAccount?.adminRole ?? "super_admin",
    ipAddress: forwardedIp || ctx.req.ip || null,
    userAgent: ctx.req.headers["user-agent"] ?? null,
  };
}

/**
 * 本地 CRM owner 已成功持久化后才调用平台原子切换。任何失败均保留为
 * retryable，调用者绝不能报告成功；同一 requestId 重试只重放平台确认。
 */
async function confirmPlatformCrmOwnerRebind(record: {
  requestId: string;
  merchantId: number;
  expectedOwnerPortalUserId: string;
  nextOwnerPortalUserId: string;
  /** CN only; HK records intentionally keep this null. */
  creditCode: string | null;
  /** HK only; CN records intentionally keep this null. */
  registrationIdentifier: string | null;
  reason: string;
}) {
  let platform;
  try {
    const registrationIdentifier = record.registrationIdentifier?.trim().toUpperCase() || "";
    const creditCode = record.creditCode?.trim() || "";
    if (registrationIdentifier) {
      if (!/^HK:\d{8}$/.test(registrationIdentifier) || creditCode) {
        throw new Error("换绑账本香港企业身份异常，无法确认前台企业角色");
      }
      platform = await completePlatformCrmRebind({
        registrationIdentifier,
        expectedPortalUserId: record.expectedOwnerPortalUserId,
        newPortalUserId: record.nextOwnerPortalUserId,
        reason: record.reason,
        requestId: record.requestId,
      });
    } else {
      if (!creditCode) throw new Error("换绑账本缺少统一社会信用代码，无法确认前台企业角色");
      platform = await completePlatformCrmRebind({
        creditCode,
        expectedPortalUserId: record.expectedOwnerPortalUserId,
        newPortalUserId: record.nextOwnerPortalUserId,
        reason: record.reason,
        requestId: record.requestId,
      });
    }
    if (!platform.success) throw new Error("前台企业角色同步未确认成功");
    await db.completeCrmOwnerRebindPlatformSync(record.requestId);
  } catch (error) {
    await db.markCrmOwnerRebindPlatformSyncRetryable(record.requestId, error).catch(markError => {
      console.error("[crmRebind] 保存平台同步失败状态失败", markError);
    });
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `后台绑定已保存，但前台企业角色同步失败，已标记为可重试：${error instanceof Error ? error.message : "未知错误"}`,
      cause: error,
    });
  }
  return platform;
}

/** internalUser 只接受由已认证后台会话生成的操作人，禁止浏览器伪造管理员身份。 */
function platformUserOperatorFromContext(ctx: TrpcContext) {
  const actor = auditActorFromContext(ctx);
  if (!actor.operatorId || actor.operatorId <= 0) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "管理员身份无效，请重新登录" });
  }
  return {
    id: actor.operatorId,
    name: actor.operatorName,
    role: actor.operatorRole,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  };
}

/** 企业成员内部接口的 operator 同样只由已认证后台上下文生成，禁止浏览器代填。 */
function platformEnterpriseOperatorFromContext(ctx: TrpcContext) {
  return platformUserOperatorFromContext(ctx);
}

/**
 * 企业成员代理必须从销售范围内的本地商户记录派生信用代码和 owner 绑定。
 * 前端输入只允许 merchantId，不能提交或覆盖 creditCode、ownerUserId、operator。
 */
async function getPlatformEnterpriseBinding(ctx: TrpcContext, merchantId: number) {
  const merchant = await assertMerchantInSalesScope(ctx, merchantId);
  if (merchant.crmStatus !== "enabled") {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "该商户尚未启用 ERP，无法管理企业成员" });
  }
  const creditCode = merchant.businessLicense?.trim().replace(/\s+/g, "").toUpperCase() || "";
  const registrationIdentifier = merchant.registrationRegion === "HK"
    ? merchant.registrationIdentifier?.trim().toUpperCase() || ""
    : "";
  const ownerText = merchant.crmOwnerPortalUserId?.trim() || "";
  const ownerUserId = Number(ownerText);
  if ((!creditCode && !/^HK:\d{8}$/.test(registrationIdentifier)) || !/^\d+$/.test(ownerText)
    || !Number.isSafeInteger(ownerUserId) || ownerUserId <= 0) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户 ERP 企业绑定异常，请先核对企业身份与超级管理员" });
  }
  return merchant.registrationRegion === "HK"
    ? { registrationIdentifier, expectedOwnerUserId: ownerUserId }
    : { creditCode, expectedOwnerUserId: ownerUserId };
}

/**
 * 公司照片墙及首页精选均由主站按企业身份处理。绑定只能由已获授权的本地商户
 * 记录派生，绝不接受浏览器提交的信用代码、企业所有者或操作人。
 */
async function getPlatformCompanyMediaBinding(ctx: TrpcContext, merchantId: number) {
  const merchant = await assertMerchantInSalesScope(ctx, merchantId);
  if (merchant.registrationRegion === "HK") {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "香港企业请使用支持香港企业身份的主站资料服务" });
  }
  const creditCode = merchant.businessLicense?.trim().replace(/\s+/g, "").toUpperCase() || "";
  const ownerText = merchant.crmOwnerPortalUserId?.trim() || "";
  const ownerUserId = Number(ownerText);
  if (!creditCode || !/^\d+$/.test(ownerText)
    || !Number.isSafeInteger(ownerUserId) || ownerUserId <= 0) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "商户前台企业绑定异常，请先核对统一社会信用代码与企业所有者",
    });
  }
  return { creditCode, expectedOwnerUserId: ownerUserId };
}

/** 代理认证支持 CN/HK；身份与 owner 仅从负责范围内商户派生，不借用拒绝 HK 的照片墙绑定。 */
async function getPlatformAgencyCertificationBinding(ctx: TrpcContext, merchantId: number) {
  const merchant = await assertMerchantInSalesScope(ctx, merchantId);
  const ownerText = merchant.crmOwnerPortalUserId?.trim() || "";
  const expectedOwnerUserId = Number(ownerText);
  if (!/^\d+$/.test(ownerText) || !Number.isSafeInteger(expectedOwnerUserId) || expectedOwnerUserId <= 0) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户前台企业绑定异常，请先核对企业身份与所有者" });
  }
  if (merchant.registrationRegion === "HK") {
    const registrationIdentifier = merchant.registrationIdentifier?.trim().toUpperCase() || "";
    if (!/^HK:\d{8}$/.test(registrationIdentifier)) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "香港企业绑定异常，请核对8位商业登记号码" });
    }
    return { registrationRegion: "HK" as const, registrationIdentifier, expectedOwnerUserId };
  }
  const creditCode = merchant.businessLicense?.trim().replace(/\s+/g, "").toUpperCase() || "";
  if (!/^[0-9A-HJ-NPQRTUWXY]{18}$/.test(creditCode)) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户前台企业绑定异常，请核对统一社会信用代码" });
  }
  return { creditCode, expectedOwnerUserId };
}

// 前台对接鉴权：请求头 x-portal-key 必须与 PORTAL_API_KEY 一致
function assertPortalKey(req: { headers: Record<string, unknown> }) {
  const expected = process.env.PORTAL_API_KEY;
  if (!expected) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "PORTAL_API_KEY 未配置，前台对接接口不可用" });
  }
  const provided = req.headers["x-portal-key"];
  if (typeof provided !== "string" || provided !== expected) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "无效的对接密钥" });
  }
}

/** 企业所有者换绑的审计身份来自经 portal-key 认证的站点服务端，而非浏览器会话。 */
function enterpriseOwnerRebindAuditActor(
  ctx: TrpcContext,
  expectedPortalUserId: string,
  actorName?: string,
): db.MaterialAuditActor {
  const forwarded = ctx.req.headers["x-forwarded-for"];
  const forwardedIp = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(",")[0]?.trim();
  const userAgent = ctx.req.headers["user-agent"];
  const parsedOperatorId = Number(expectedPortalUserId);
  return {
    // 审计 ID 列是数值型；超出安全整数范围、0 和其他非正值不能被错误截断后写入。
    operatorId: Number.isSafeInteger(parsedOperatorId) && parsedOperatorId > 0 ? parsedOperatorId : null,
    operatorName: actorName || "企业所有者",
    operatorRole: "enterprise_owner",
    ipAddress: forwardedIp || ctx.req.ip || ctx.req.socket?.remoteAddress || null,
    userAgent: Array.isArray(userAgent) ? userAgent[0] : userAgent ?? null,
  };
}

/**
 * 解析前台提交的销售负责人，输出待写入商户的 salesOwner / salesOwnerCode。
 *
 * 三种语义：
 *   - 两者均 undefined → 返回 {}，不改动现有归属（如前台本次未提交该字段）
 *   - staffCode 为 null/空串 → 显式清空归属
 *   - 否则必须命中后台启用名单，未命中直接报错
 *
 * 不允许将未校验的自由文本写入商户资料，否则后台拿到的姓名可能对不上任何真实销售。
 */
async function resolvePortalSalesOwner(
  staffCode?: string | null,
  legacyName?: string | null,
): Promise<{ salesOwner?: string | null; salesOwnerCode?: string | null }> {
  if (staffCode === undefined && legacyName === undefined) return {};
  if (staffCode === null || staffCode === "") {
    return { salesOwner: null, salesOwnerCode: null };
  }

  let staff = staffCode ? await db.getSalesStaffByCode(staffCode) : null;
  // 旧客户端兼容：仅传了姓名时按展示名不区分大小写匹配
  if (!staff && legacyName) {
    const target = legacyName.trim().toLowerCase();
    if (target) {
      const all = await db.listSalesStaff({ activeOnly: false });
      staff = all.find(item => item.displayName.trim().toLowerCase() === target) ?? null;
    }
  }
  if (!staff || staff.status !== "active") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "请选择有效的销售负责人" });
  }
  return { salesOwner: staff.displayName, salesOwnerCode: staff.staffCode };
}

/**
 * 取当前会话的销售可见范围。
 *
 * ⚠️ 返回 undefined 表示「不限制」（超级管理员），返回空数组表示「什么都看不到」。
 * 调用方必须将本函数结果原样传给 db 层，不得用 `?? []` 或 `|| undefined` 改写，
 * 否则会把两种截然相反的语义折叠成同一种，造成越权或误屏蔽。
 */
async function getAdminSalesStaffCodes(ctx: TrpcContext): Promise<string[] | undefined> {
  const account = ctx.adminAccount;
  // 非账号密码会话（Manus OAuth）按超级管理员兼容处理
  if (!account) return undefined;
  if (account.adminRole === "super_admin") return undefined;
  return db.getAdminUserSalesScopeCodes(account.id);
}

const notificationPermissionByModule: Record<AdminNotificationModule, AdminPermission> = {
  merchants: "merchants.read",
  orders: "orders.read",
  reviews: "logs.read",
  portalUsers: "portalUsers.read",
};

function adminNotificationViewerKey(ctx: TrpcContext) {
  if (ctx.adminAccount) return `local:${ctx.adminAccount.id}`;
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED", message: "请先登录后台" });
  return `oauth:${ctx.user.id}`;
}

function readableNotificationModules(ctx: TrpcContext): AdminNotificationModule[] {
  const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
  return ADMIN_NOTIFICATION_MODULES.filter(module =>
    hasAdminPermission(role, notificationPermissionByModule[module], ctx.adminPermissions)
  );
}

function assertNotificationModuleReadable(ctx: TrpcContext, module: AdminNotificationModule) {
  if (!readableNotificationModules(ctx).includes(module)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "当前角色无权查看该模块提醒" });
  }
}

/**
 * 把当前后台账号的销售范围转换为平台企业信用代码范围。
 *
 * `undefined` 是超级管理员的“不限制”，空数组则是普通账号无任何可见企业，
 * 这两个语义必须原样传到跨库库存接口，不能以空值合并。
 */
async function getPlatformInventoryCreditScope(ctx: TrpcContext): Promise<string[] | undefined> {
  const salesStaffCodes = await getAdminSalesStaffCodes(ctx);
  if (salesStaffCodes === undefined) return undefined;
  return db.getScopedMerchantCreditCodes(salesStaffCodes);
}

/**
 * 写操作前校验商户是否在当前账号的销售可见范围内。
 *
 * 为何必需：商户列表与详情虽已按范围过滤（看不到别人的），
 * 但写接口原先直接按 id 执行，知道 id 就能审核 / 开通 ERP / 发消息
 * 到别人名下的商户。前端看不见不等于接口拦得住。
 *
 * 返回已查到的商户，供调用方复用，避免重复查库。
 *
 * 无销售归属（salesOwnerCode 为空）的商户：
 * SQL 的 IN 列表永不匹配 NULL，因此这类商户对所有销售均不可见，
 * 仅超级管理员（范围为 undefined = 不限）可见可审。
 * 这是有意为之：前台开通 ERP 时销售负责人为选填（可选「暂不选择」），
 * 未选择属正常场景，这类商户统一由 admin 审核。
 */
async function assertMerchantInSalesScope(ctx: TrpcContext, merchantId: number) {
  const codes = await getAdminSalesStaffCodes(ctx);
  // undefined = 不限（超级管理员），直接取商户不做范围限定
  const merchant = await db.getOwnedMerchantById(merchantId, codes);
  if (!merchant) {
    /*
     * 统一返回 NOT_FOUND 而非 FORBIDDEN：
     * 若区分「不存在」与「无权限」，会泄露其他销售名下商户的存在与 id 范围。
     */
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "商户不存在或不在您负责的范围内",
    });
  }
  return merchant;
}

/**
 * 将 db 层销售范围相关错误映射为可读的 tRPC 错误。
 * 非目标错误原样抛出，避免屏蔽真正的故障。
 */
function mapAdminLifecycleError(error: unknown): unknown {
  const message = error instanceof Error ? error.message : "";
  if (message === "INVALID_SALES_STAFF_CODE") {
    return new TRPCError({ code: "BAD_REQUEST", message: "销售权限包含无效或已停用员工" });
  }
  if (message === "SALES_SCOPE_REQUIRED") {
    return new TRPCError({ code: "BAD_REQUEST", message: "请至少为该账号分配一个销售范围" });
  }
  if (message === "ADMIN_USERNAME_EMPTY") {
    return new TRPCError({ code: "BAD_REQUEST", message: "用户名不能为空或仅包含空格" });
  }
  if (message === "ADMIN_USERNAME_EXISTS") {
    return new TRPCError({ code: "CONFLICT", message: "用户名已存在" });
  }
  if (message === "ADMIN_USER_NOT_FOUND") {
    return new TRPCError({ code: "NOT_FOUND", message: "后台用户不存在" });
  }
  if (message === "LAST_SUPER_ADMIN_FORBIDDEN") {
    return new TRPCError({ code: "BAD_REQUEST", message: "至少必须保留一个启用的超级管理员" });
  }
  if (message === "ADMIN_SELF_DISABLE_FORBIDDEN") {
    return new TRPCError({ code: "BAD_REQUEST", message: "不能停用当前登录的账号" });
  }
  if (message === "ADMIN_SELF_DEMOTE_FORBIDDEN") {
    return new TRPCError({ code: "BAD_REQUEST", message: "不能降低自己的管理员角色" });
  }
  if (message === "ADMIN_SELF_REMOVE_FORBIDDEN") {
    return new TRPCError({ code: "BAD_REQUEST", message: "不能移除当前登录的账号" });
  }
  if (message === "ADMIN_USER_ARCHIVED") {
    return new TRPCError({ code: "PRECONDITION_FAILED", message: "用户已离职归档，不能重新启用或修改历史身份" });
  }
  if (message === "ADMIN_STATUS_EXPECTED_REQUIRED") {
    return new TRPCError({ code: "BAD_REQUEST", message: "请刷新读取账号当前状态后再操作" });
  }
  if (message === "ADMIN_STATUS_REASON_REQUIRED") {
    return new TRPCError({ code: "BAD_REQUEST", message: "请填写2至500字的启停原因" });
  }
  if (message === "ADMIN_STATUS_CONFLICT") {
    return new TRPCError({ code: "CONFLICT", message: "账号状态已被其他操作修改，请刷新核验后再操作" });
  }
  if (message === "ADMIN_USER_LOCKED") {
    return new TRPCError({ code: "PRECONDITION_FAILED", message: "锁定账号不能通过普通启用解锁，请使用专门的安全处理流程" });
  }
  if (message === "ADMIN_ACTOR_FORBIDDEN") {
    return new TRPCError({ code: "FORBIDDEN", message: "操作者账号已停用、归档或后台管理权限已变化，请重新登录核验" });
  }
  if (message === "ADMIN_ACTOR_SESSION_STALE") {
    return new TRPCError({ code: "UNAUTHORIZED", message: "操作者会话已撤销，请重新登录" });
  }
  return error;
}

// Existing callers/tests use this name; all admin mutations now use the broader mapper.
const mapSalesScopeError = mapAdminLifecycleError;

const pageInput = z.object({
  page: z.number().min(1).default(1),
  pageSize: z.number().min(1).max(100).default(20),
});

function getMaterialAuditActor(ctx: TrpcContext): db.MaterialAuditActor {
  const forwardedFor = ctx.req.headers["x-forwarded-for"];
  const userAgent = ctx.req.headers["user-agent"];
  return {
    operatorId: ctx.adminAccount?.id ?? ctx.user?.id ?? null,
    operatorName: ctx.adminAccount?.username ?? ctx.user?.name ?? "admin",
    operatorRole: ctx.adminAccount?.adminRole ?? "super_admin",
    ipAddress:
      (Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor?.split(",")[0]?.trim())
      ?? ctx.req.ip
      ?? ctx.req.socket?.remoteAddress
      ?? null,
    userAgent: Array.isArray(userAgent) ? userAgent[0] : userAgent ?? null,
  };
}

export const materialInput = z.object({
  partNumber: z.string().min(1, "型号不能为空"),
  name: z.string().min(1, "名称不能为空"),
  brand: z.string().optional(),
  category: z.string().optional(),
  package: z.string().optional(),
  description: z.string().optional(),
  specs: z.record(z.string(), z.string()).optional(),
  referencePrice: z.string().optional(),
  unit: z.string().optional(),
  rohs: z.enum(["compliant", "non_compliant", "unknown"]).optional(),
  lifecycle: z.enum(["active", "nrnd", "eol", "obsolete"]).optional(),
  datasheetUrl: z.string().optional(),
  datasheetFileKey: z.string().optional().nullable(),
  datasheetFileName: z.string().optional().nullable(),
  datasheetFileSize: z.number().optional().nullable(),
  coverImageUrl: z.string().optional().nullable(),
  images: z.array(z.object({
    url: z.string(),
    key: z.string(),
    name: z.string().optional(),
  })).optional().nullable(),
}).superRefine((value, ctx) => {
  for (const field of ["name", "brand", "category", "description"] as const) {
    if (containsCompetitorDisplayName(value[field])) {
      ctx.addIssue({
        code: "custom",
        message: COMPETITOR_DISPLAY_VALIDATION_MESSAGE,
        path: [field],
      });
    }
  }
});
export const appRouter = router({
  financeEquity: createFinanceEquityRouter({ router, procedure: protectedProcedure, database: db.getDb }),
  newInformation: createAdminNewInformationRouterForSource({ source: createAdminNewInformationSourceForContext }),
  business: businessRouter,
  personalCenter: personalCenterRouter,
  staffOrganization: staffOrganizationRouter,
  officialTeams: officialTeamsRouter,
  officialChannelInventory: officialChannelInventoryRouter,
  officialChannelLegacy: officialChannelLegacyRouter,
  officialMall: officialMallRouter,
  officialMallPublic: officialMallPublicRouter,
  officialMallInquiry: officialMallInquiryRouter,
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => {
      if (!opts.ctx.user) return null;
      // 附带账号密码登录会话的后台角色（Manus OAuth 会话则为 super_admin 兼容显示）
      const hasNativeAdminAccount = Boolean(opts.ctx.adminAccount) && opts.ctx.user.role === "admin";
      return {
        ...opts.ctx.user,
        adminRole: opts.ctx.adminAccount?.adminRole ?? ("super_admin" as const),
        username: opts.ctx.adminAccount?.username ?? null,
        hasNativeAdminAccount,
        permissions: resolveAdminPermissions(
          opts.ctx.adminAccount?.adminRole ?? "super_admin",
          opts.ctx.adminPermissions,
        ).filter(permission => hasNativeAdminAccount || !permission.startsWith("official")),
      };
    }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
    /** 账号密码登录（admin_users 表账号） */
    login: publicProcedure
      .input(z.object({
        username: z.string().min(1, "请输入用户名").max(64),
        password: z.string().min(1, "请输入密码").max(128),
      }))
      .mutation(async ({ ctx, input }) => {
        const account = await loginWithPassword(ctx.req, ctx.res, input.username, input.password);
        const permissions = await db.getAdminUserPermissions(account.id);
        return {
          success: true,
          account: {
            ...account,
            permissions: resolveAdminPermissions(account.adminRole, permissions),
          },
        } as const;
      }),
    /** 读取当前登录账号的个人信息（个人信息页使用） */
    profile: adminProcedure.query(async ({ ctx }) => {
      const account = ctx.adminAccount;
      if (!account) {
        throw new TRPCError({ code: "FORBIDDEN", message: "当前会话不支持编辑个人信息" });
      }
      return {
        username: account.username,
        displayName: account.displayName ?? "",
        phone: account.phone ?? "",
        email: account.email ?? "",
        adminRole: account.adminRole === "super_admin" ? ("super_admin" as const) : ("merchant_mgr" as const),
      };
    }),
    /** 本人修改显示名称、手机号和邮箱；直接更新后台用户管理使用的同一记录。 */
    updateProfile: adminProcedure
      .input(z.object({
        displayName: z.string().trim().min(1, "请输入用户名称").max(128),
        phone: z.string().trim().max(32).refine(
          value => value === "" || /^\+?\d{7,20}$/.test(value),
          "请输入有效手机号",
        ),
        email: z.string().trim().max(255).refine(
          value => value === "" || z.string().email().safeParse(value).success,
          "请输入有效邮箱",
        ),
      }))
      .mutation(async ({ ctx, input }) => {
        const account = ctx.adminAccount;
        if (!account) {
          throw new TRPCError({ code: "FORBIDDEN", message: "当前会话不支持编辑个人信息" });
        }
        const fresh = await personalCenterService.profile(account);
        const equivalentPhone = (phone: string) => phone.trim().replace(/^(?:\+86|0086)/, "");
        if (equivalentPhone(input.phone) !== equivalentPhone(fresh.phone)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "请在个人中心验证手机号后绑定或更换" });
        }
        await db.updateAdminUser(account.id, {
          displayName: input.displayName,
          // Never rewrite phone: a stale legacy form must not overwrite a newly verified binding.
          email: input.email ? input.email.toLowerCase() : null,
        });
        const updated = await db.getAdminUserById(account.id);
        if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "后台用户不存在" });
        return {
          username: updated.username,
          displayName: updated.displayName ?? "",
          phone: updated.phone ?? "",
          email: updated.email ?? "",
          adminRole: updated.adminRole === "super_admin" ? ("super_admin" as const) : ("merchant_mgr" as const),
        };
      }),
    /** 当前登录账号修改自己的密码（仅账号密码登录会话可用） */
    changePassword: protectedProcedure
      .input(z.object({
        oldPassword: z.string().min(1),
        newPassword: z.string().min(8, "新密码至少 8 位").max(128),
      }))
      .mutation(async ({ ctx, input }) => {
        const account = ctx.adminAccount;
        if (!account || !account.passwordHash) {
          throw new TRPCError({ code: "FORBIDDEN", message: "当前会话不支持修改密码" });
        }
        if (input.oldPassword.length > 128) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "原密码最多128位" });
        }
        const result = await personalCenterService.changePassword(account, input);
        ctx.res.clearCookie(COOKIE_NAME, { ...getSessionCookieOptions(ctx.req), maxAge: -1 });
        return result;
      }),
    /** 找回密码：查询账号可用的验证渠道（脱敏手机号/邮箱） */
    resetChannels: publicProcedure
      .input(z.object({ username: z.string().min(1).max(64) }))
      .query(async ({ input }) => {
        return getResetChannels(input.username);
      }),
    /** 找回密码：发送验证码到绑定的手机/邮箱 */
    requestReset: publicProcedure
      .input(z.object({
        username: z.string().min(1).max(64),
        channel: z.enum(["sms", "email"]),
      }))
      .mutation(async ({ input }) => {
        return requestPasswordReset(input.username, input.channel);
      }),
    /** 找回密码：校验验证码并设置新密码 */
    resetPassword: publicProcedure
      .input(z.object({
        username: z.string().min(1).max(64),
        code: z.string().length(6, "请输入 6 位验证码"),
        newPassword: z.string().min(8, "新密码至少 8 位").max(128),
      }))
      .mutation(async ({ input }) => {
        return resetPasswordWithCode(input.username, input.code, input.newPassword);
      }),
    /** 找回用户名：向绑定的手机号/邮箱发送验证码 */
    requestUsernameRecovery: publicProcedure
      .input(z.object({
        channel: z.enum(["sms", "email"]),
        target: z.string().min(4).max(320),
      }))
      .mutation(async ({ input }) => {
        return requestUsernameRecovery(input.channel, input.target);
      }),
    /** 找回用户名：校验验证码并返回绑定的用户名 */
    recoverUsername: publicProcedure
      .input(z.object({
        channel: z.enum(["sms", "email"]),
        target: z.string().min(4).max(320),
        code: z.string().length(6, "请输入 6 位验证码"),
      }))
      .mutation(async ({ input }) => {
        return recoverUsernameWithCode(input.channel, input.target, input.code);
      }),
  }),

  // ─── 前台注册用户（主站用户表为唯一事实源，后台仅做代理）──────────────────
  frontendUser: router({
    stats: portalUserReadProcedure.query(async ({ ctx }) => {
      const platformStats = await getPlatformUserStats();
      const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
      if (role !== "super_admin") {
        return { ...platformStats, erpBindingMismatch: null };
      }
      const [platformErpUserIds, erpUserIds] = await Promise.all([
        getPlatformErpUserIds(),
        db.getEnabledErpPortalUserIds(),
      ]);
      const platformErpSet = new Set(platformErpUserIds);
      const managerErpSet = new Set(erpUserIds);
      const managerOnly = erpUserIds.filter(id => !platformErpSet.has(id)).length;
      const platformOnly = platformErpUserIds.filter(id => !managerErpSet.has(id)).length;
      return {
        ...platformStats,
        erpBindingMismatch: {
          total: managerOnly + platformOnly,
          managerOnly,
          platformOnly,
        },
      };
    }),
    list: portalUserReadProcedure
      .input(pageInput.extend({ keyword: z.string().trim().max(100).optional() }))
      .query(async ({ input }) => {
        return listPlatformUsers(input);
      }),
    setLoginDisabled: portalUserManageProcedure
      .input(z.object({
        userId: z.number().int().positive(),
        disabled: z.boolean(),
        reason: z.string().trim().min(1, "请输入操作原因").max(500),
      }))
      .mutation(({ ctx, input }) => setPlatformUserLoginDisabled({
        ...input,
        operator: platformUserOperatorFromContext(ctx),
      })),
    setForumMute: portalUserManageProcedure
      .input(z.object({
        userId: z.number().int().positive(),
        durationHours: z.union([
          z.literal(3),
          z.literal(6),
          z.literal(24),
          z.literal(72),
          z.literal(168),
          z.null(),
        ]),
        reason: z.string().trim().min(1, "请输入操作原因").max(500),
      }))
      .mutation(({ ctx, input }) => setPlatformUserForumMute({
        ...input,
        operator: platformUserOperatorFromContext(ctx),
      })),
    moderationHistory: portalUserManageProcedure
      .input(z.object({
        userId: z.number().int().positive(),
        limit: z.number().int().min(1).max(100),
      }))
      .query(({ input }) => getPlatformUserModerationHistory(input)),
    forumMessages: portalUserManageProcedure
      .input(z.object({
        userId: z.number().int().positive(),
        limit: z.number().int().min(1).max(100),
      }))
      .query(({ input }) => getPlatformUserForumMessages(input)),
    hideForumMessage: portalUserManageProcedure
      .input(z.object({
        messageId: z.number().int().positive(),
        reason: z.string().trim().min(1, "请输入撤回原因").max(500),
      }))
      .mutation(({ ctx, input }) => hidePlatformForumMessage({
        ...input,
        operator: platformUserOperatorFromContext(ctx),
      })),
  }),

  // ─── 商城运营数据（仅后台登录账号可见，后台服务端经内部密钥读取）────────
  analytics: router({
    overview: analyticsReadProcedure
      .input(z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]) }))
      .query(({ input }) => getPlatformAnalyticsOverview(input.days)),
  }),

  // ─── 商城真实订单（后台仅做代理，不读取/写入本地 SO 订单表）──────────────
  order: router({
    /*
     * 三个接口均需传入 getAdminSalesStaffCodes(ctx)。
     *
     * 改动前它们未传任何范围，而商户管理已做隔离，形成越权：
     * 任何能进订单页的后台账号都能看到全平台订单
     * （含他人客户的采购明细、收货人与手机号）。
     * 详情同样必须传，否则遍历 orderId 即可绕过列表过滤。
     * 返回值三态语义请见 getAdminSalesStaffCodes 注释，切勿折叠。
     */
    stats: orderReadProcedure.query(async ({ ctx }) =>
      getPlatformOrderStats(await getAdminSalesStaffCodes(ctx))),
    list: orderReadProcedure
      .input(pageInput.extend({
        keyword: z.string().trim().max(100).optional(),
        /* 必须与前台 ORDER_STATUSES 全集一致：漏值会让该状态无法被筛选 */
        status: z.enum(["pending", "paid", "shipped", "done", "refund", "cancel", "refunded"]).optional(),
        buyerId: z.number().int().positive().optional(),
        sellerId: z.number().int().positive().optional(),
        createdFrom: z.number().int().nonnegative().optional(),
        createdTo: z.number().int().nonnegative().optional(),
      }))
      .query(async ({ ctx, input }) =>
        listPlatformOrders(input, await getAdminSalesStaffCodes(ctx))),
    detail: orderReadProcedure
      .input(z.object({ orderId: z.number().int().positive() }))
      .query(async ({ ctx, input }) =>
        getPlatformOrderDetail(input.orderId, await getAdminSalesStaffCodes(ctx))),
  }),

  // ─── 物料数据库 ──────────────────────────────────────────────────────────
  material: router({
    // ── 公开 API（前台调用，无需登录）──────────────────────────────────────
    /** 型号模糊搜索：前台商户上传商品时输入型号触发，返回匹配的候选列表 */
    lookup: publicProcedure
      .input(z.object({ keyword: z.string().min(1).max(64) }))
      .query(async ({ input }) => {
        return db.lookupMaterials(input.keyword);
      }),
    /** 获取指定型号的完整参数：前台搜索结果页展示参数时调用 */
    getSpecs: publicProcedure
      .input(z.object({ partNumber: z.string().min(1).max(128) }))
      .query(async ({ input }) => {
        return db.getMaterialSpecsByPartNumber(input.partNumber);
      }),
    /** 前台综合搜索：关键词 + 分类/品牌 + 参数筛选，返回参数、图片、PDF 规格书 URL */
    search: publicProcedure
      .input(z.object({
        keyword: z.string().max(128).optional(),
        category: z.string().max(64).optional(),
        brand: z.string().max(128).optional(),
        specFilters: z.record(z.string(), z.string()).optional(),
        page: z.number().min(1).default(1),
        pageSize: z.number().min(1).max(50).default(20),
      }))
      .query(async ({ input }) => {
        return db.searchMaterialsPublic(input);
      }),
    // ── 后台管理 API（需要管理员权限）──────────────────────────────────────
    list: materialReadProcedure
      .input(pageInput.extend({
        search: z.string().optional(),
        category: z.string().optional(),
        brand: z.string().optional(),
        lifecycle: z.string().optional(),
        status: z.string().optional(),
      }))
      .query(async ({ input }) => {
        return db.getMaterials(input);
      }),
    detail: materialReadProcedure.input(z.object({ id: z.number() })).query(async ({ input }) => {
      const material = await db.getMaterialById(input.id);
      if (!material) throw new TRPCError({ code: "NOT_FOUND", message: "物料不存在" });
      return material;
    }),
    categories: materialReadProcedure.query(async () => {
      return db.getMaterialCategories();
    }),
    brands: materialReadProcedure.query(async () => {
      return db.getMaterialBrands();
    }),
    create: materialWriteProcedure.input(materialInput).mutation(async ({ ctx, input }) => {
      const material = await db.createMaterial(input, getMaterialAuditActor(ctx));
      return { success: true, material };
    }),
    update: materialWriteProcedure
      .input(materialInput.partial().extend({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const { id, ...data } = input;
        try {
          await db.updateMaterial(id, data, {
            ...getMaterialAuditActor(ctx),
            action: "material.update",
            note: "物料业务属性更新；平台物料码保持不变",
          });
        } catch (e) {
          if (e instanceof Error && e.message === "MATERIAL_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "物料不存在" });
          }
          throw e;
        }
        return { success: true };
      }),
    toggleStatus: materialWriteProcedure
      .input(z.object({ id: z.number(), status: z.enum(["enabled", "disabled"]) }))
      .mutation(async ({ ctx, input }) => {
        try {
          await db.updateMaterial(input.id, { status: input.status }, {
            ...getMaterialAuditActor(ctx),
            action: input.status === "disabled" ? "material.disable" : "material.enable",
            note: input.status === "disabled"
              ? "物料已停用；平台物料码永久保留"
              : "物料已重新启用；沿用原平台物料码",
          });
        } catch (e) {
          if (e instanceof Error && e.message === "MATERIAL_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "物料不存在" });
          }
          throw e;
        }
        return { success: true };
      }),
    /** 向后兼容旧客户端的 remove 调用，但只执行软归档，绝不物理删除主档。 */
    remove: materialWriteProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
      try {
        await db.archiveMaterial(input.id, getMaterialAuditActor(ctx));
      } catch (e) {
        if (e instanceof Error && e.message === "MATERIAL_NOT_FOUND") {
          throw new TRPCError({ code: "NOT_FOUND", message: "物料不存在" });
        }
        throw e;
      }
      return { success: true, archived: true };
    }),
    /** 上传 PDF 规格书：base64 → S3，返回 key/url/文件名/大小（不直接写库，由 create/update 保存） */
    uploadDatasheet: materialWriteProcedure
      .input(z.object({
        fileName: z.string().min(1).max(256),
        /** base64 编码的文件内容（不含 data: 前缀） */
        base64: z.string().min(1),
      }))
      .mutation(async ({ input }) => {
        if (!input.fileName.toLowerCase().endsWith(".pdf")) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "仅支持 PDF 文件" });
        }
        const buffer = Buffer.from(input.base64, "base64");
        if (buffer.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "文件内容为空" });
        if (buffer.length > MAX_PDF_SIZE) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "PDF 文件不能超过 20MB" });
        }
        // %PDF- 魔数校验，防止伪装文件
        if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "文件不是有效的 PDF" });
        }
        const safeName = input.fileName.replace(/[^\w.\-\u4e00-\u9fa5]/g, "_");
        const fileKey = `datasheets/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
        const { key, url } = await storagePut(fileKey, buffer, "application/pdf");
        return { key, url, fileName: input.fileName, fileSize: buffer.length };
      }),
    /** 上传产品图片：base64 → S3，返回 key/url（不直接写库，由 create/update 保存） */
    uploadImage: materialWriteProcedure
      .input(z.object({
        fileName: z.string().min(1).max(256),
        mimeType: z.string(),
        /** base64 编码的文件内容（不含 data: 前缀） */
        base64: z.string().min(1),
      }))
      .mutation(async ({ input }) => {
        const ext = IMAGE_MIME_MAP[input.mimeType];
        if (!ext) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "仅支持 PNG/JPG/WebP/GIF 图片" });
        }
        const buffer = Buffer.from(input.base64, "base64");
        if (buffer.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "文件内容为空" });
        if (buffer.length > MAX_IMAGE_SIZE) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "图片不能超过 5MB" });
        }
        const fileKey = `material-images/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const { key, url } = await storagePut(fileKey, buffer, input.mimeType);
        return { key, url, fileName: input.fileName };
      }),
  }),

  // ─── 商户管理 ────────────────────────────────────────────────────────────
  merchant: router({
    list: merchantReadProcedure
      .input(pageInput.extend({
        status: z.string().optional(),
        search: z.string().optional(),
        salesOwnerCode: z.union([
          z.literal("$unassigned"),
          z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,64}$/),
        ]).optional(),
        createdAtPreset: z.enum(MERCHANT_CREATED_AT_PRESETS).optional(),
        createdFrom: z.string().refine(isValidCalendarDate, "开始日期无效").optional(),
        createdTo: z.string().refine(isValidCalendarDate, "结束日期无效").optional(),
      }).superRefine((input, ctx) => {
        if (input.createdAtPreset === "custom" && (!input.createdFrom || !input.createdTo)) {
          ctx.addIssue({ code: "custom", message: "请选择完整的开始和结束日期" });
        }
        if (input.createdFrom && input.createdTo && input.createdFrom > input.createdTo) {
          ctx.addIssue({ code: "custom", message: "开始日期不能晚于结束日期" });
        }
      }))
      .query(async ({ ctx, input }) => {
        // 非超级管理员仅可见自己销售范围内的商户（三态语义，勿改写）
        return db.getMerchants(input, await getAdminSalesStaffCodes(ctx));
      }),
    salesOwnerFilterOptions: merchantReadProcedure.query(async ({ ctx }) => {
      return db.getMerchantSalesOwnerFilterOptions(await getAdminSalesStaffCodes(ctx));
    }),
    listCnRegistrationReviewQueue: merchantReadProcedure
      .input(z.object({
        page: z.number().int().positive().optional(),
        pageSize: z.number().int().positive().max(100).optional(),
      }))
      .query(async ({ ctx, input }) =>
        getCnRegistrationReviewQueue(input, await getAdminSalesStaffCodes(ctx)),
      ),
    getCnRegistrationReviewDetail: merchantReadProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        await assertMerchantInSalesScope(ctx, input.id);
        try {
          return await getCnRegistrationReviewDetail(input.id);
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "MERCHANT_NOT_FOUND") throw new TRPCError({ code: "NOT_FOUND", message: "商户不存在" });
          if (message === "CN_REGISTRATION_REQUIRED") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "该商户不是中国内地注册企业" });
          if (["CN_REVIEW_SUBJECT_MISMATCH", "CN_REVIEW_OWNER_OR_SUBJECT_INVALID", "CN_REVIEW_PLATFORM_SUBJECT_NOT_FOUND"].includes(message)) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "企业主体或负责人绑定不一致，请使用既有合法变更流程" });
          }
          if (["CN_REVIEW_CANDIDATE_INVALID", "CN_REVIEW_UNSUPPORTED_DRAFT_FIELD", "CN_REVIEW_DOCUMENT_REFERENCE_INVALID", "CN_REVIEW_DOCUMENT_MIGRATION_REQUIRED"].includes(message)) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "待审核企业资料无效，无法安全覆盖有效资料" });
          }
          throw error;
        }
      }),
    /**
     * 客户开发前跨销售范围查重。仅返回公司、负责人、内部联系方式和状态，
     * 不返回客户手机号、邮箱、营业执照等资料；查询按账号限流并写摘要审计。
     */
    ownershipSearch: merchantReadProcedure
      .input(z.object({ query: z.string().trim().min(2, "至少输入 2 个字符").max(64) }))
      .query(async ({ ctx, input }) => {
        try {
          return await db.searchMerchantOwnership({
            query: input.query,
            adminUserId: ctx.adminAccount?.id ?? ctx.user.id,
            localAdminUserId: ctx.adminAccount?.id,
            salesStaffCodes: await getAdminSalesStaffCodes(ctx),
            ipAddress: auditActorFromContext(ctx).ipAddress,
          });
        } catch (error) {
          if (error instanceof Error && error.message === "OWNERSHIP_QUERY_RATE_LIMITED") {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "查询过于频繁，请稍后再试" });
          }
          throw error;
        }
      }),
    myOwnershipRequests: merchantReadProcedure.query(({ ctx }) =>
      db.listMerchantOwnershipRequests({ requesterAdminUserId: ctx.adminAccount?.id ?? ctx.user.id }),
    ),
    pendingOwnershipRequests: salesOwnerAssignProcedure.query(() =>
      db.listMerchantOwnershipRequests({ status: "pending", limit: 100 }),
    ),
    createOwnershipRequest: merchantReadProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        requestType: z.enum(["claim", "collaborate", "transfer"]),
        reason: z.string().trim().min(5, "申请原因至少需要 5 个字符").max(500),
        verificationToken: z.string().min(1),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          return await db.createMerchantOwnershipRequest({
            ...input,
            requesterAdminUserId: ctx.adminAccount?.id ?? ctx.user.id,
            requesterName: ctx.adminAccount?.displayName?.trim() || ctx.user.name || ctx.adminAccount?.username || "后台员工",
            actor: auditActorFromContext(ctx),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          const readable: Record<string, string> = {
            REQUESTER_HAS_NO_ACTIVE_SALES_IDENTITY: "当前账号未关联启用中的销售身份，无法提交申请",
            MERCHANT_NOT_FOUND: "客户记录不存在",
            ALREADY_OWNER: "您已经是该客户负责人",
            MERCHANT_ALREADY_ASSIGNED: "该客户已有负责人，请申请协作或转交",
            MERCHANT_UNASSIGNED: "该客户未分配负责人，请提交认领申请",
            ALREADY_COLLABORATOR: "您已经拥有该客户的协作查看权限",
            OWNERSHIP_LOOKUP_REQUIRED: "查重凭证无效或已过期，请重新查询客户归属",
          };
          if (readable[message]) throw new TRPCError({ code: "BAD_REQUEST", message: readable[message] });
          throw error;
        }
      }),
    reviewOwnershipRequest: salesOwnerAssignProcedure
      .input(z.object({
        requestId: z.number().int().positive(),
        decision: z.enum(["approved", "rejected"]),
        reviewNote: z.string().trim().max(500).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          return await db.reviewMerchantOwnershipRequest({
            ...input,
            reviewerAdminUserId: ctx.adminAccount?.id ?? ctx.user.id,
            reviewerName: ctx.adminAccount?.displayName?.trim() || ctx.user.name || ctx.adminAccount?.username || "超级管理员",
            actor: auditActorFromContext(ctx),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "OWNERSHIP_REQUEST_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "申请不存在" });
          }
          if (message === "OWNERSHIP_REQUEST_ALREADY_REVIEWED") {
            throw new TRPCError({ code: "CONFLICT", message: "该申请已经处理" });
          }
          if (message === "SALES_OWNER_CHANGED") {
            throw new TRPCError({ code: "CONFLICT", message: "客户负责人已发生变化，请重新核对后处理" });
          }
          if (message === "PLATFORM_COMPANY_NOT_FOUND") {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "主站未找到对应企业，负责人未变更" });
          }
          if (message === "PLATFORM_COMPANY_DUPLICATE") {
            throw new TRPCError({ code: "CONFLICT", message: "主站存在重复企业资料，请先处理数据异常" });
          }
          throw mapAdminLifecycleError(error);
        }
      }),
    detail: merchantReadProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
      const salesStaffCodes = await getAdminSalesStaffCodes(ctx);
      const merchant = await db.getMerchantById(input.id, salesStaffCodes);
      if (!merchant) return null;
      const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
      const canManage = salesStaffCodes === undefined
        || salesStaffCodes.includes(merchant.salesOwnerCode?.trim().toLowerCase() || "");
      // Pending HK data includes account numbers and is deliberately a stricter
      // reviewer-only DTO than the normal merchant-detail allowlist.
      const isHkRegistrationReviewer = canManage
        && hasAdminPermission(role, "merchants.write", ctx.adminPermissions);
      const hkRegistrationPending = isHkRegistrationReviewer
        ? db.toMerchantHkRegistrationPendingDetail(merchant)
        : null;
      const canManageLogin = canManage
        && hasAdminPermission(role, "merchants.write", ctx.adminPermissions)
        && hasAdminPermission(role, "portalUsers.manage", ctx.adminPermissions);
      return {
        ...db.toMerchantReadDto(merchant),
        // Generic DTO deliberately excludes raw registrationData and object keys; this is a field-level allowlist for detail only.
        hkRegistration: db.toMerchantHkRegistrationDetail(merchant),
        hkRegistrationPending,
        hasPendingHkRegistration: isHkRegistrationReviewer && Boolean(hkRegistrationPending),
        canManage,
        canManageLogin,
        canOverrideOwnerLogin: canManageLogin && role === "super_admin",
      };
    }),
    /**
     * 营业执照属于敏感资料：先复用商户只读范围校验，再从主站稳定对象键实时签发
     * 15 分钟访问 URL。客户端永远拿不到对象键，也不会继续复用数据库中的过期 URL。
     */
    licenseAccess: merchantReadProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const merchant = await db.getMerchantById(input.id, await getAdminSalesStaffCodes(ctx));
        if (!merchant) throw new TRPCError({ code: "NOT_FOUND", message: "未找到该商户" });
        let source;
        try {
          source = await db.getMerchantLicenseSource(merchant);
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "PLATFORM_COMPANY_DUPLICATE") {
            throw new TRPCError({ code: "CONFLICT", message: "主站存在重复企业资料，暂时无法确认营业执照" });
          }
          if (message === "PLATFORM_COMPANY_NOT_FOUND") {
            throw new TRPCError({ code: "CONFLICT", message: "商户与主站企业绑定不一致，请联系管理员核对" });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "营业执照暂时无法读取，请稍后重试" });
        }
        if (!source) {
          throw new TRPCError({ code: "NOT_FOUND", message: "该商户尚未上传营业执照" });
        }

        let url: string;
        let expiresAt: string | null = null;
        let auditSource: "private_object" | "legacy_url";
        if (source.objectKey) {
          if (!source.objectKey.startsWith("licenses/")) {
            throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "营业执照存储标识异常，请联系管理员" });
          }
          url = await storageGetOssSignedUrl(source.objectKey, 15 * 60);
          expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
          auditSource = "private_object";
        } else {
          const legacyUrl = source.legacyUrl ?? "";
          let parsed: URL;
          try {
            parsed = new URL(legacyUrl);
          } catch {
            throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "历史营业执照地址无效，请联系管理员" });
          }
          const expectedHost = `${ENV.ossBucket}.${ENV.ossRegion}.aliyuncs.com`.toLowerCase();
          if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== expectedHost || parsed.search) {
            throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "历史营业执照需迁移后才能查看，请联系管理员" });
          }
          url = parsed.toString();
          auditSource = "legacy_url";
        }

        await db.recordMerchantLicenseView(input.id, auditSource, auditActorFromContext(ctx));
        return { url, expiresAt, fileName: source.fileName };
      }),
    /** HK 私有 BR / CI / 银行证明预览：仅正式负责人或审核管理员可签发 15 分钟 URL。 */
    hkDocumentAccess: merchantReadProcedure
      .input(z.object({
        id: z.number().int().positive(),
        kind: z.enum(["BR", "CI", "BANK"]),
        // Existing callers receive the effective registration document by default.
        source: z.enum(["effective", "pending"]).default("effective"),
        // Required only for a pending draft. They bind a short-lived URL to the
        // exact candidate the reviewer is currently viewing.
        expectedSubmissionId: z.string().uuid("香港提交号无效").optional(),
        expectedPayloadHash: z.string().trim().regex(/^[a-f0-9]{64}$/i, "香港提交版本校验值无效").optional(),
      }).superRefine((value, context) => {
        if (value.source !== "pending") return;
        if (!value.expectedSubmissionId) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ["expectedSubmissionId"], message: "查看待审核香港原件必须提供提交版本" });
        }
        if (!value.expectedPayloadHash) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ["expectedPayloadHash"], message: "查看待审核香港原件必须提供资料版本" });
        }
      }))
      .mutation(async ({ ctx, input }) => {
        const merchant = await assertMerchantInSalesScope(ctx, input.id);
        if (input.source === "pending") {
          const role: AdminRole = ctx.adminAccount?.adminRole ?? "super_admin";
          if (!hasAdminPermission(role, "merchants.write", ctx.adminPermissions)) {
            throw new TRPCError({ code: "FORBIDDEN", message: "当前角色无权查看待审核的香港注册原件" });
          }
        }
        let source;
        try {
          source = await db.getMerchantHkDocumentSource(
            merchant,
            input.kind,
            input.source,
            input.source === "pending"
              ? {
                expectedSubmissionId: input.expectedSubmissionId!,
                expectedPayloadHash: input.expectedPayloadHash!,
              }
              : undefined,
          );
        } catch (error) {
          if (error instanceof Error && error.message === "HK_REVIEW_VERSION_CHANGED") {
            throw new TRPCError({ code: "CONFLICT", message: "待审核香港注册资料已变化，请刷新后重新查看原件" });
          }
          throw error;
        }
        if (!source) throw new TRPCError({ code: "NOT_FOUND", message: "该香港商户尚未上传此审核材料" });
        try {
          db.assertStoredHkDocumentObjectKey(source.objectKey, input.kind);
        } catch {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "香港审核材料存储标识异常，请联系管理员" });
        }
        const url = await storageGetOssSignedUrl(source.objectKey, 15 * 60);
        await db.recordMerchantHkDocumentView(input.id, input.kind, auditActorFromContext(ctx));
        return { url, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), fileName: source.fileName };
      }),
    /** 当前销售范围内商户的公司信息墙；超管不受范围限制。 */
    companyWall: merchantReadProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        const merchant = await assertMerchantInSalesScope(ctx, input.id);
        if (!merchant.businessLicense?.trim()) {
          return { available: true as const, companyId: null, photos: [] };
        }
        return db.getMerchantCompanyWall(merchant.businessLicense);
      }),
    /**
     * 首页精选资格由主站统一判定（审核照片、已发布库存及其他主站规则）。
     * 浏览器只提供后台 merchantId；企业信用代码和 owner 均由服务端绑定派生。
     */
    homepageFeatureStatus: merchantReadProcedure
      .input(z.object({ merchantId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        const binding = await getPlatformCompanyMediaBinding(ctx, input.merchantId);
        return getPlatformHomepageFeatureStatus(binding);
      }),
    /** 销售在其负责范围内且拥有既有商户写权限时，可设置或取消首页精选。 */
    setHomepageFeatured: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        featured: z.boolean(),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformCompanyMediaBinding(ctx, input.merchantId);
        const result = await setPlatformHomepageFeatured({
          ...binding,
          featured: input.featured,
          operator: platformUserOperatorFromContext(ctx),
        });
        await db.recordMerchantHomepageFeatureAudit({
          merchantId: input.merchantId,
          featured: input.featured,
          result,
          actor: auditActorFromContext(ctx),
        });
        return result;
      }),
    setHomepageShowcased: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        showcased: z.boolean(),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformCompanyMediaBinding(ctx, input.merchantId);
        const result = await setPlatformHomepageShowcased({
          ...binding,
          showcased: input.showcased,
          operator: platformUserOperatorFromContext(ctx),
        });
        await db.recordMerchantHomepageFeatureAudit({
          merchantId: input.merchantId,
          featured: input.showcased,
          result,
          actor: auditActorFromContext(ctx),
        });
        return result;
      }),
    /**
     * 代理认证列表只允许当前销售范围内的后台只读用户查询；主站不会返回私有
     * 原件 key 或 URL。主站是认证记录、版本和有效状态的唯一权威来源。
     */
    agencyCertifications: merchantReadProcedure
      .input(z.object({ merchantId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        const binding = await getPlatformAgencyCertificationBinding(ctx, input.merchantId);
        return listPlatformAgencyCertifications({
          ...binding,
          operator: platformUserOperatorFromContext(ctx),
        });
      }),
    /** 后台人工认定保留立即生效；编辑已通过记录由主站新建版本，不覆盖旧审核结果和原件。 */
    saveAgencyCertification: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        id: z.number().int().positive().optional(),
        expectedRevision: z.number().int().min(0).optional(),
        brands: AGENCY_CERTIFICATION_BRANDS_SCHEMA,
        authorizationIssuer: z.string().trim().max(200).nullable().optional(),
        validFrom: z.string().refine(isValidCalendarDate, "有效起始日期无效").nullable().optional(),
        validUntil: z.string().refine(isValidCalendarDate, "有效截止日期无效").nullable().optional(),
        supplementalNote: z.string().trim().max(2_000).nullable().optional(),
        file: AGENCY_CERTIFICATION_FILE_SCHEMA.optional(),
        requestId: z.string().uuid("代理认证请求号无效"),
      }).superRefine((value, ctx) => {
        if (!value.id && !value.file) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["file"], message: "新建代理认证必须上传代理证" });
        }
        if (!value.id && value.expectedRevision !== undefined) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["expectedRevision"], message: "新建代理认证不能提供版本号" });
        }
        if (value.id && value.expectedRevision === undefined) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["expectedRevision"], message: "编辑代理认证必须提供版本号" });
        }
        if (value.validFrom && value.validUntil && value.validFrom > value.validUntil) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["validUntil"], message: "有效截止日期不能早于起始日期" });
        }
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformAgencyCertificationBinding(ctx, input.merchantId);
        const result = await upsertPlatformAgencyCertification({
          ...binding,
          id: input.id,
          expectedRevision: input.expectedRevision,
          brands: input.brands,
          authorizationIssuer: input.authorizationIssuer,
          validFrom: input.validFrom,
          validUntil: input.validUntil,
          supplementalNote: input.supplementalNote,
          file: input.file,
          requestId: input.requestId,
          operator: platformUserOperatorFromContext(ctx),
        });
        await db.recordMerchantAgencyCertificationAudit({
          merchantId: input.merchantId,
          certificationId: result.id,
          action: input.id ? "update" : "create",
          brands: input.brands,
          replacedDocument: Boolean(input.file),
          expectedRevision: input.expectedRevision,
          requestId: input.requestId,
          actor: auditActorFromContext(ctx),
        });
        return result;
      }),
    /** 撤销仅变更业务状态：不删除主站记录或私有原件，取消当前认证展示。 */
    cancelAgencyCertification: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        id: z.number().int().positive(),
        expectedRevision: z.number().int().min(0),
        requestId: z.string().uuid("代理认证请求号无效"),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformAgencyCertificationBinding(ctx, input.merchantId);
        const result = await cancelPlatformAgencyCertification({
          ...binding,
          id: input.id,
          expectedRevision: input.expectedRevision,
          requestId: input.requestId,
          operator: platformUserOperatorFromContext(ctx),
        });
        await db.recordMerchantAgencyCertificationAudit({
          merchantId: input.merchantId,
          certificationId: input.id,
          action: "cancel",
          expectedRevision: input.expectedRevision,
          requestId: input.requestId,
          actor: auditActorFromContext(ctx),
        });
        return result;
      }),
    /** 前台申请必须由负责范围内具备商户写权限的后台人员人工审核，主站权威事务留审核记录。 */
    reviewAgencyCertification: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        id: z.number().int().positive(),
        expectedRevision: z.number().int().min(0),
        decision: z.enum(["approve", "reject"]),
        reviewReason: z.string().trim().max(2_000, "审核意见最多2000字"),
        requestId: z.string().uuid("代理认证请求号无效"),
      }).superRefine((value, ctx) => {
        if (value.decision === "reject" && !value.reviewReason) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reviewReason"], message: "驳回原因不能为空" });
        }
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformAgencyCertificationBinding(ctx, input.merchantId);
        return reviewPlatformAgencyCertification({
          ...binding,
          id: input.id,
          expectedRevision: input.expectedRevision,
          decision: input.decision,
          reviewReason: input.reviewReason,
          requestId: input.requestId,
          operator: platformUserOperatorFromContext(ctx),
        });
      }),
    /** 原件仅供商户写权限审核人员按点击实时签发短时链接，撤销后仍保留原件。 */
    agencyCertificationDocument: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        id: z.number().int().positive(),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformAgencyCertificationBinding(ctx, input.merchantId);
        const document = await getPlatformAgencyCertificationDocument({
          ...binding,
          id: input.id,
          operator: platformUserOperatorFromContext(ctx),
        });
        await db.recordMerchantAgencyCertificationAudit({
          merchantId: input.merchantId,
          certificationId: input.id,
          action: "document_view",
          fileName: document.fileName,
          expiresAt: document.expiresAt,
          actor: auditActorFromContext(ctx),
        });
        return document;
      }),
    spotVerificationReviews: merchantReadProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        status: z.enum(["pending", "approved", "rejected", "cancelled", "all"]).optional(),
      }))
      .query(async ({ ctx, input }) => {
        const binding = await getPlatformCompanyMediaBinding(ctx, input.merchantId);
        return listPlatformSpotVerificationReviews({ ...binding, status: input.status ?? "pending" });
      }),
    activeSpotVerifications: merchantReadProcedure
      .input(z.object({ merchantId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        const binding = await getPlatformCompanyMediaBinding(ctx, input.merchantId);
        return listPlatformActiveSpotVerifications(binding);
      }),
    approveSpotVerification: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        reviewId: z.number().int().positive(),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformCompanyMediaBinding(ctx, input.merchantId);
        return approvePlatformSpotVerificationReview({
          ...binding,
          reviewId: input.reviewId,
          operator: platformUserOperatorFromContext(ctx),
        });
      }),
    rejectSpotVerification: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        reviewId: z.number().int().positive(),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformCompanyMediaBinding(ctx, input.merchantId);
        return rejectPlatformSpotVerificationReview({
          ...binding,
          reviewId: input.reviewId,
          operator: platformUserOperatorFromContext(ctx),
        });
      }),
    cancelSpotVerification: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        verificationId: z.number().int().positive(),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformCompanyMediaBinding(ctx, input.merchantId);
        return cancelPlatformSpotVerification({
          ...binding,
          verificationId: input.verificationId,
          operator: platformUserOperatorFromContext(ctx),
        });
      }),
    /** 为销售范围内商户设置首页主图或搜索展示图；两个用途保持独立。 */
    setCompanyWallDisplay: merchantWriteProcedure
      .input(z.object({
        id: z.number().int().positive(),
        kind: z.enum(["home", "search"]),
        photoId: z.number().int().positive().nullable(),
        expectedPhotoId: z.number().int().positive().nullable(),
        displayMode: z.enum(["logo", "photo"]).optional(),
        crop: z.object({
          zoom: z.number().min(1).max(2),
          offsetX: z.number().int().min(-100).max(100),
          offsetY: z.number().int().min(-100).max(100),
        }).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const merchant = await assertMerchantInSalesScope(ctx, input.id);
        if (!merchant.businessLicense?.trim()) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户缺少统一社会信用代码" });
        }
        try {
          return await db.setMerchantCompanyDisplayPhoto({
            merchantId: input.id,
            creditCode: merchant.businessLicense,
            kind: input.kind,
            photoId: input.photoId,
            expectedPhotoId: input.expectedPhotoId,
            displayMode: input.displayMode,
            crop: input.crop,
            actor: auditActorFromContext(ctx),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "COMPANY_DISPLAY_PHOTO_CHANGED") {
            throw new TRPCError({ code: "CONFLICT", message: "展示图已被其他员工修改，请刷新后重试" });
          }
          if (message === "COMPANY_DISPLAY_PHOTO_INVALID") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "只能选择该企业已公开的照片" });
          }
          if (message === "PLATFORM_COMPANY_NOT_FOUND") {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "该商户尚未关联前台企业资料" });
          }
          throw error;
        }
      }),
    /** 负责销售或超级管理员代企业上传公司信息墙照片。 */
    uploadCompanyWallPhoto: merchantWriteProcedure
      .input(z.object({
        id: z.number().int().positive(),
        fileName: z.string().trim().min(1).max(255),
        mimeType: COMPANY_WALL_MIME_SCHEMA,
        base64: z.string().min(1),
        thumbnailBase64: z.string().min(1),
        category: COMPANY_WALL_CATEGORY_SCHEMA.default("other"),
        caption: z.string().trim().max(120).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const merchant = await assertMerchantInSalesScope(ctx, input.id);
        if (!merchant.businessLicense?.trim()) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户未登记统一社会信用代码，无法关联前台企业" });
        }
        const wall = await db.getMerchantCompanyWall(merchant.businessLicense);
        if (!wall.available || !wall.companyId) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "前台企业资料尚未建立，暂不能管理信息墙" });
        }
        if (wall.photos.length >= 9) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "公司信息墙最多上传 9 张照片" });
        }
        const buffer = Buffer.from(input.base64, "base64");
        if (!buffer.length || buffer.length > COMPANY_WALL_MAX_BYTES) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "单张照片不能超过 8MB" });
        }
        if (!isValidImageBuffer(buffer, input.mimeType)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "图片内容与文件格式不一致" });
        }
        const thumbnailBuffer = Buffer.from(input.thumbnailBase64, "base64");
        if (!thumbnailBuffer.length || thumbnailBuffer.length > COMPANY_WALL_THUMBNAIL_MAX_BYTES) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "图片缩略图生成失败，请重新选择图片" });
        }
        if (!isValidImageBuffer(thumbnailBuffer, "image/webp")) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "图片缩略图格式无效，请重新选择图片" });
        }
        const extension = IMAGE_MIME_MAP[input.mimeType];
        let stored: ReturnType<typeof saveLocalFile> | null = null;
        let thumbnailStored: ReturnType<typeof saveLocalFile> | null = null;
        try {
          stored = saveLocalFile(`company-wall/${wall.companyId}`, extension, buffer);
          thumbnailStored = saveLocalFile(`company-wall/${wall.companyId}/thumbs`, "webp", thumbnailBuffer);
        } catch (error) {
          for (const saved of [stored, thumbnailStored]) {
            if (!saved) continue;
            try { removeLocalFile(saved.filePath); } catch { /* 日志由上传失败统一记录。 */ }
          }
          console.error("[company-wall] 本地图片写入失败", {
            merchantId: input.id,
            companyId: wall.companyId,
            error,
          });
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "图片上传失败，请稍后重试" });
        }

        try {
          const created = await db.createMerchantCompanyWallPhoto({
            merchantId: input.id,
            creditCode: merchant.businessLicense,
            objectKey: stored.key,
            url: companyWallStorageUrl(stored.url),
            thumbnailObjectKey: thumbnailStored.key,
            thumbnailUrl: companyWallThumbnailUrl(thumbnailStored.url),
            name: input.fileName,
            mimeType: input.mimeType,
            category: input.category,
            caption: input.caption,
            actor: auditActorFromContext(ctx),
          });
          return { success: true as const, ...created };
        } catch (error) {
          for (const saved of [stored, thumbnailStored]) {
            try {
              removeLocalFile(saved.filePath);
            } catch (cleanupError) {
              console.error("[company-wall] 数据库失败后的图片清理失败", {
                merchantId: input.id,
                filePath: saved.filePath,
                cleanupError,
              });
            }
          }
          const message = error instanceof Error ? error.message : "";
          if (message === "COMPANY_PHOTO_LIMIT_REACHED") {
            throw new TRPCError({ code: "CONFLICT", message: "公司信息墙最多上传 9 张图片" });
          }
          if (message === "PLATFORM_COMPANY_NOT_FOUND") {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "该商户尚未关联企业资料，暂不能上传图片" });
          }
          console.error("[company-wall] 图片记录写入失败", {
            merchantId: input.id,
            companyId: wall.companyId,
            error,
          });
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "图片上传失败，请稍后重试" });
        }
      }),
    /** 修改说明、分类、排序与公开状态；仍需商户销售范围权限。 */
    updateCompanyWallPhoto: merchantWriteProcedure
      .input(z.object({
        id: z.number().int().positive(),
        photoId: z.number().int().positive(),
        category: COMPANY_WALL_CATEGORY_SCHEMA,
        caption: z.string().trim().max(120).optional().nullable(),
        sortOrder: z.number().int().min(0).max(99),
        status: z.enum(["approved", "rejected"]),
      }))
      .mutation(async ({ ctx, input }) => {
        const merchant = await assertMerchantInSalesScope(ctx, input.id);
        if (!merchant.businessLicense?.trim()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户缺少统一社会信用代码" });
        try {
          return await db.updateMerchantCompanyWallPhoto({
            merchantId: input.id,
            creditCode: merchant.businessLicense,
            photoId: input.photoId,
            category: input.category,
            caption: input.caption,
            sortOrder: input.sortOrder,
            status: input.status,
            actor: auditActorFromContext(ctx),
          });
        } catch (error) {
          if (error instanceof Error && error.message === "COMPANY_PHOTO_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "照片不存在或不属于该商户" });
          }
          throw error;
        }
      }),
    /** 软删除公司信息墙照片，保留操作审计。 */
    deleteCompanyWallPhoto: merchantWriteProcedure
      .input(z.object({ id: z.number().int().positive(), photoId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const merchant = await assertMerchantInSalesScope(ctx, input.id);
        if (!merchant.businessLicense?.trim()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户缺少统一社会信用代码" });
        try {
          return await db.deleteMerchantCompanyWallPhoto({
            merchantId: input.id,
            creditCode: merchant.businessLicense,
            photoId: input.photoId,
            actor: auditActorFromContext(ctx),
          });
        } catch (error) {
          if (error instanceof Error && error.message === "COMPANY_PHOTO_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "照片不存在或不属于该商户" });
          }
          throw error;
        }
      }),
    /** 以完整照片 ID 顺序原子更新排序，避免两位销售同时编辑造成错位。 */
    reorderCompanyWallPhotos: merchantWriteProcedure
      .input(z.object({
        id: z.number().int().positive(),
        photoIds: z.array(z.number().int().positive()).min(1).max(9).refine(ids => new Set(ids).size === ids.length, "照片 ID 不能重复"),
      }))
      .mutation(async ({ ctx, input }) => {
        const merchant = await assertMerchantInSalesScope(ctx, input.id);
        if (!merchant.businessLicense?.trim()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户缺少统一社会信用代码" });
        try {
          return await db.reorderMerchantCompanyWallPhotos({
            merchantId: input.id,
            creditCode: merchant.businessLicense,
            photoIds: input.photoIds,
            actor: auditActorFromContext(ctx),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "COMPANY_PHOTO_ORDER_STALE") {
            throw new TRPCError({ code: "CONFLICT", message: "照片列表已变化，请刷新后重新排序" });
          }
          if (message === "COMPANY_PHOTO_ORDER_INVALID" || message === "COMPANY_PHOTO_NOT_FOUND") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "照片排序数据无效" });
          }
          throw error;
        }
      }),
    review: merchantWriteProcedure
      .input(z.object({
        id: z.number(),
        action: z.enum(["approve", "supplement", "suspend", "reactivate"]),
        note: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        /*
         * 先校验归属：销售只能审自己跟进的商家，
         * 主管可审范围内全部，超级管理员不限（含无归属商家）。
         */
        const merchant = await assertMerchantInSalesScope(ctx, input.id);
        // HK registration candidates must be promoted by the dedicated, original-document
        // review flow. Generic approval/reactivation cannot turn a draft into valid data.
        if (merchant.registrationRegion === "HK" && (input.action === "approve" || input.action === "reactivate")) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "香港注册企业必须先完成注册资料人工审核，不能通过通用商户审核直接通过或恢复",
          });
        }
        const statusMap: Record<string, string> = {
          approve: "approved",
          supplement: "supplement",
          suspend: "suspended",
          reactivate: "approved",
        };
        try {
          await db.reviewMerchantStatus({
            merchantId: input.id,
            status: statusMap[input.action],
            reviewNote: input.note,
            reviewedBy: ctx.user.id,
            actor: auditActorFromContext(ctx),
            // Rechecked after the merchant row is locked; the preliminary
            // router lookup remains only for non-enumerating UX semantics.
            allowedSalesStaffCodes: await getAdminSalesStaffCodes(ctx),
          });
        } catch (error) {
          if (error instanceof Error && error.message === "CN_REGISTRATION_REVIEW_PENDING") {
            throw new TRPCError({
              code: "PRECONDITION_FAILED",
              message: "中国内地企业资料必须通过版本化资料审核",
            });
          }
          if (error instanceof Error && error.message === "MERCHANT_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "商户不存在或不在您负责的范围内" });
          }
          throw error;
        }
        return { success: true };
      }),
    /** 修改后台用户名；仅影响管理后台，空值表示恢复显示前台原用户名。 */
    setInternalContactName: merchantWriteProcedure
      .input(z.object({
        id: z.number().int().positive(),
        expectedInternalContactName: z.string().trim().max(64).nullable(),
        internalContactName: z.string().trim().max(64).nullable(),
      }))
      .mutation(async ({ ctx, input }) => {
        await assertMerchantInSalesScope(ctx, input.id);
        const allowedSalesStaffCodes = await getAdminSalesStaffCodes(ctx);
        try {
          return await db.setMerchantInternalContactName({
            merchantId: input.id,
            expectedInternalContactName: input.expectedInternalContactName,
            internalContactName: input.internalContactName,
            allowedSalesStaffCodes,
            actor: auditActorFromContext(ctx),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "MERCHANT_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "商户不存在" });
          }
          if (message === "INTERNAL_CONTACT_NAME_CHANGED") {
            throw new TRPCError({ code: "CONFLICT", message: "用户名已被其他人员修改，请刷新后重试" });
          }
          if (message === "INTERNAL_CONTACT_NAME_TOO_LONG") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "用户名不能超过64个字符" });
          }
          throw error;
        }
      }),
    /** 分配、变更或清空销售负责人；提交当前工号用于防止多人同时覆盖。 */
    setSalesOwner: salesOwnerAssignProcedure
      .input(z.object({
        id: z.number().int().positive(),
        expectedSalesOwnerCode: z.string().trim().toLowerCase().max(64).nullable(),
        salesOwnerCode: z.string().trim().toLowerCase().max(64).nullable(),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          return await db.setMerchantSalesOwner({
            merchantId: input.id,
            expectedSalesOwnerCode: input.expectedSalesOwnerCode,
            salesOwnerCode: input.salesOwnerCode,
            actor: auditActorFromContext(ctx),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "MERCHANT_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "商户不存在" });
          }
          if (message === "SALES_OWNER_CHANGED") {
            throw new TRPCError({ code: "CONFLICT", message: "销售负责人已被其他管理员修改，请刷新后重试" });
          }
          if (message === "INVALID_SALES_STAFF_CODE") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "请选择仍在职且启用的销售负责人" });
          }
          throw error;
        }
      }),

    /** 设置商户 ERP 开通状态（enabled=通过 rejected=拒绝 disabled=暂停） */
    setCrmStatus: merchantWriteProcedure
      .input(z.object({
        id: z.number(),
        crmStatus: z.enum(["none", "pending", "enabled", "disabled", "rejected"]),
        portalUserId: z.string().trim().min(1, "前台用户 ID 不能为空").max(64).optional().nullable(),
        note: z.string().max(1000).optional().nullable(),
      }))
      .mutation(async ({ ctx, input }) => {
        // ERP 开通/拒绝/暂停同属商户写操作，需同样的归属校验
        await assertMerchantInSalesScope(ctx, input.id);
        const allowedSalesStaffCodes = await getAdminSalesStaffCodes(ctx);
        try {
          return await db.setMerchantCrmStatus({
            merchantId: input.id,
            crmStatus: input.crmStatus,
            portalUserId: input.portalUserId,
            note: input.note,
            actor: auditActorFromContext(ctx),
            allowedSalesStaffCodes,
          });
        } catch (error) {
          throw cnReviewCrmError(error) ?? error;
        }
      }),
    approveCnRegistrationAndEnableCrm: merchantWriteProcedure
      .input(z.object({
        id: z.number().int().positive(),
        expectedVersion: z.string().trim().regex(/^[a-f0-9]{64}$/i, "审核版本无效"),
        confirmed: z.literal(true, { error: "请确认同时审核企业资料并开通 ERP" }),
        portalUserId: z.string().trim().min(1, "前台用户 ID 不能为空").max(64).optional().nullable(),
        note: z.string().trim().max(1000).optional().nullable(),
      }))
      .mutation(async ({ ctx, input }) => {
        await assertMerchantInSalesScope(ctx, input.id);
        const allowedSalesStaffCodes = await getAdminSalesStaffCodes(ctx);
        try {
          return await approveCnRegistrationAndEnableCrm({
            merchantId: input.id,
            expectedVersion: input.expectedVersion,
            confirmed: input.confirmed,
            portalUserId: input.portalUserId,
            note: input.note,
            actor: auditActorFromContext(ctx),
            allowedSalesStaffCodes,
          });
        } catch (error) {
          throw cnReviewCrmError(error) ?? error;
        }
      }),
    reviewCnRegistrationDraft: merchantWriteProcedure
      .input(z.object({
        id: z.number().int().positive(),
        decision: z.enum(["approved", "rejected"]),
        expectedVersion: z.string().trim().regex(/^[a-f0-9]{64}$/i, "审核版本无效"),
        note: z.string().trim().max(1000).optional().nullable(),
        confirmed: z.boolean().optional(),
      }).superRefine((value, context) => {
        if (value.decision === "rejected" && !value.note?.trim()) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ["note"], message: "拒绝企业资料必须填写原因" });
        }
        if (value.decision === "approved" && value.confirmed !== true) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ["confirmed"], message: "通过企业资料前必须确认已人工核对" });
        }
      }))
      .mutation(async ({ ctx, input }) => {
        await assertMerchantInSalesScope(ctx, input.id);
        const allowedSalesStaffCodes = await getAdminSalesStaffCodes(ctx);
        try {
          return await reviewCnRegistrationDraft({
            merchantId: input.id,
            decision: input.decision,
            expectedVersion: input.expectedVersion,
            note: input.note,
            confirmed: input.confirmed,
            actor: auditActorFromContext(ctx),
            allowedSalesStaffCodes,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "MERCHANT_NOT_FOUND") throw new TRPCError({ code: "NOT_FOUND", message: "商户不存在" });
          if (message === "CN_REGISTRATION_REQUIRED") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "该商户不是中国内地注册企业" });
          if (["CN_REVIEW_VERSION_CHANGED", "CN_REVIEW_CANDIDATE_NOT_FOUND"].includes(message)) {
            throw new TRPCError({ code: "CONFLICT", message: "待审核企业资料已变化，请刷新后重新核对" });
          }
          if (message === "CN_REVIEW_ALREADY_DECIDED") {
            throw new TRPCError({ code: "CONFLICT", message: "该版本已由其他审核员完成不同决定" });
          }
          if (["CN_REVIEW_SUBJECT_MISMATCH", "CN_REVIEW_OWNER_OR_SUBJECT_INVALID"].includes(message)) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "企业主体或负责人绑定不一致，请使用既有合法变更流程" });
          }
          if (message === "CN_REVIEW_MERCHANT_STATE_INVALID") {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "待审核企业资料已变化，请刷新后重新核对" });
          }
          if (["CN_REVIEW_CANDIDATE_INVALID", "CN_REVIEW_UNSUPPORTED_DRAFT_FIELD", "CN_REVIEW_DOCUMENT_REFERENCE_INVALID", "CN_REVIEW_DOCUMENT_MIGRATION_REQUIRED"].includes(message)) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "待审核企业资料无效，无法安全覆盖有效资料" });
          }
          throw error;
        }
      }),
    /** HK registration review is separate from ERP enablement and only promotes a pending private draft. */
    reviewHkRegistrationDraft: merchantWriteProcedure
      .input(z.object({
        id: z.number().int().positive(),
        decision: z.enum(["approved", "rejected"]),
        note: z.string().trim().max(1000).optional().nullable(),
        expectedSubmissionId: z.string().uuid("香港提交号无效"),
        expectedPayloadHash: z.string().trim().regex(/^[a-f0-9]{64}$/i, "香港提交版本校验值无效"),
        // This is an internal human-workflow acknowledgement, not a claim of
        // external official attestation.
        confirmed: z.boolean().optional(),
      }).superRefine((value, context) => {
        if (value.decision === "rejected" && !value.note?.trim()) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ["note"], message: "拒绝香港注册资料必须填写原因" });
        }
        if (value.decision === "approved" && value.confirmed !== true) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ["confirmed"], message: "通过香港注册资料前必须确认已人工核对三份原件" });
        }
      }))
      .mutation(async ({ ctx, input }) => {
        await assertMerchantInSalesScope(ctx, input.id);
        const allowedSalesStaffCodes = await getAdminSalesStaffCodes(ctx);
        try {
          return await db.reviewHkRegistrationDraft({
            merchantId: input.id,
            decision: input.decision,
            note: input.note,
            expectedSubmissionId: input.expectedSubmissionId,
            expectedPayloadHash: input.expectedPayloadHash,
            confirmed: input.confirmed,
            actor: auditActorFromContext(ctx),
            allowedSalesStaffCodes,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "HK_PENDING_REGISTRATION_NOT_FOUND") {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "该香港企业没有待审核的注册资料" });
          }
          if (message === "HK_PLATFORM_DRAFT_PROMOTION_FAILED") {
            throw new TRPCError({ code: "CONFLICT", message: "主站香港企业待审资料已变化，请刷新后重新核对" });
          }
          if (message === "HK_REVIEW_VERSION_CHANGED") {
            throw new TRPCError({ code: "CONFLICT", message: "待审核香港注册资料已变化，请刷新后重新查看三份原件" });
          }
          if (message === "HK_REGISTRATION_REQUIRED") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "该商户不是香港注册企业" });
          }
          throw error;
        }
      }),
    /** 专用换绑：只变更 ERP 超级管理员绑定，不改变企业、ERP 状态或既有业务数据。 */
    rebindCrmOwner: crmRebindProcedure
      .input(z.object({
        id: z.number().int().positive(),
        expectedPortalUserId: z.string().trim().min(1, "当前超级管理员用户 ID 不能为空").max(64),
        newPortalUserId: z.string().trim().min(1, "新超级管理员用户 ID 不能为空").max(64),
        reason: z.string().trim().min(2, "换绑原因至少需要 2 个字符").max(1000),
        requestId: z.string().trim().min(8, "换绑请求号无效").max(64),
      }))
      .mutation(async ({ ctx, input }) => {
        /*
         * 本接口已限超级管理员（crmRebindProcedure），
         * 仍走统一的归属校验以保持商户写操作口径一致：
         * 超级管理员范围为 undefined，行为与原来的无限制查询完全相同，
         * 不会收窄现有权限。
         */
        const merchant = await assertMerchantInSalesScope(ctx, input.id);
        const hkRegistrationIdentifier = merchant.registrationRegion === "HK"
          ? merchant.registrationIdentifier?.trim().toUpperCase() || ""
          : "";
        const creditCode = merchant.businessLicense?.trim().replace(/\s+/g, "").toUpperCase() || "";
        if (merchant.registrationRegion === "HK" ? !/^HK:\d{8}$/.test(hkRegistrationIdentifier) : !creditCode) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "商户企业身份异常，无法校验换绑目标",
          });
        }
        const existingRequest = await db.getCrmOwnerRebindLog(input.requestId);
        if (!existingRequest) {
          await validatePlatformCrmRebindTarget({
            ...(merchant.registrationRegion === "HK" ? { registrationIdentifier: hkRegistrationIdentifier } : { creditCode }),
            expectedPortalUserId: input.expectedPortalUserId,
            newPortalUserId: input.newPortalUserId,
          });
        }
        const local = await db.rebindMerchantCrmOwner({
          merchantId: input.id,
          expectedPortalUserId: input.expectedPortalUserId,
          newPortalUserId: input.newPortalUserId,
          reason: input.reason,
          requestId: input.requestId,
          actor: auditActorFromContext(ctx),
        });
        const record = await db.getCrmOwnerRebindLog(local.requestId);
        if (!record) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "换绑账本写入失败" });
        const platform = await confirmPlatformCrmOwnerRebind(record);
        return { ...local, success: true as const, platformEnterpriseId: platform.enterpriseId };
      }),
    /** 重试已保存的后台负责人换绑；只允许超级管理员且仅重放同一 requestId。 */
    retryCrmOwnerRebind: crmRebindProcedure
      .input(z.object({ requestId: z.string().trim().min(8, "换绑请求号无效").max(64) }))
      .mutation(async ({ input }) => {
        const record = await db.getCrmOwnerRebindLog(input.requestId);
        if (!record) throw new TRPCError({ code: "NOT_FOUND", message: "换绑请求不存在" });
        if (record.platformSyncStatus === "completed") {
          return { success: true as const, idempotent: true as const, requestId: record.requestId };
        }
        const platform = await confirmPlatformCrmOwnerRebind(record);
        return {
          success: true as const,
          idempotent: false as const,
          requestId: record.requestId,
          platformEnterpriseId: platform.enterpriseId,
        };
      }),
    /**
     * 给商户"发信"：发送平台消息到该商户关联的前台客服会话（首次自动建会话并复用）。
     * 前台"联系客服"按钮通过 portal.getUnread 轮询该会话显示红点提醒。
     */
    sendMessage: messageWriteProcedure
      .input(z.object({
        id: z.number(),
        content: z.string().min(1, "消息内容不能为空").max(5000),
      }))
      .mutation(async ({ ctx, input }) => {
        /*
         * 发信是以平台客服身份向商户发消息，
         * 销售给别人的客户发消息属于业务风险，同样需归属校验。
         */
        await assertMerchantInSalesScope(ctx, input.id);
        return db.sendMerchantMessage({
          merchantId: input.id,
          content: input.content,
          adminId: ctx.user.id,
          adminName: ctx.user.name ?? "平台客服",
        });
      }),
    /** 当前商户绑定企业的成员列表；上游只接收服务端派生的企业身份。 */
    enterpriseMembers: merchantReadProcedure
      .input(z.object({ merchantId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        const binding = await getPlatformEnterpriseBinding(ctx, input.merchantId);
        return listPlatformEnterpriseMembers(binding);
      }),
    setEnterpriseMemberStatus: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        targetUserId: z.number().int().positive(),
        status: z.enum(["active", "suspended"]),
        reason: z.string().trim().min(1).max(500),
        requestId: z.string().trim().min(8).max(64),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformEnterpriseBinding(ctx, input.merchantId);
        return setPlatformEnterpriseMemberStatus({
          ...binding,
          targetUserId: input.targetUserId,
          status: input.status,
          reason: input.reason,
          requestId: input.requestId,
          operator: platformEnterpriseOperatorFromContext(ctx),
        });
      }),
    setEnterpriseMemberPermissions: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        targetUserId: z.number().int().positive(),
        permissionKeys: z.array(z.enum(ERP_PERMISSION_KEYS)).min(1).max(ERP_PERMISSION_KEYS.length)
          .refine(values => new Set(values).size === values.length, "ERP 权限不能重复"),
        reason: z.string().trim().min(1).max(500),
        requestId: z.string().trim().min(8).max(64),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformEnterpriseBinding(ctx, input.merchantId);
        return setPlatformEnterpriseMemberPermissions({
          ...binding,
          targetUserId: input.targetUserId,
          permissionKeys: input.permissionKeys,
          reason: input.reason,
          requestId: input.requestId,
          operator: platformEnterpriseOperatorFromContext(ctx),
        });
      }),
    setEnterpriseMemberScope: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        targetUserId: z.number().int().positive(),
        inventoryDataScope: z.enum(["own", "enterprise"]),
        reason: z.string().trim().min(1).max(500),
        requestId: z.string().trim().min(8).max(64),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformEnterpriseBinding(ctx, input.merchantId);
        return setPlatformEnterpriseMemberScope({
          ...binding,
          targetUserId: input.targetUserId,
          inventoryDataScope: input.inventoryDataScope,
          reason: input.reason,
          requestId: input.requestId,
          operator: platformEnterpriseOperatorFromContext(ctx),
        });
      }),
    setEnterpriseMemberLoginDisabled: merchantUserLoginProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        targetUserId: z.number().int().positive(),
        disabled: z.boolean(),
        reason: z.string().trim().min(1).max(500),
        requestId: z.string().trim().min(8).max(64),
      }))
      .mutation(async ({ ctx, input }) => {
        const binding = await getPlatformEnterpriseBinding(ctx, input.merchantId);
        return setPlatformEnterpriseLoginDisabled({
          ...binding,
          targetUserId: input.targetUserId,
          disabled: input.disabled,
          reason: input.reason,
          requestId: input.requestId,
          operator: platformEnterpriseOperatorFromContext(ctx),
        });
      }),
    operationRecords: merchantOperationRecordsProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
      }))
      .query(async ({ ctx, input }) => {
        await assertMerchantInSalesScope(ctx, input.merchantId);
        return db.listMerchantOperationRecords(input);
      }),
  }),

  // ─── 前台对接（商家入驻资料提交）──────────────────────────────────────────
  portal: router({
    /** HK 主站必须先完成此受保护的协议握手，才可结合本地开关与 OCR 能力开放香港申请。 */
    hkRegistrationCapabilities: publicProcedure.query(({ ctx }) => {
      assertPortalKey(ctx.req);
      // This is a pure readiness gate: capability discovery must never run DDL
      // or try to repair a database. Private-document signing must also be ready.
      const hkPrivateStorageReady = Boolean(
        (hkStorageEnv.forgeApiUrl.trim() && hkStorageEnv.forgeApiKey.trim())
        || (hkStorageEnv.ossAccessKeyId.trim() && hkStorageEnv.ossAccessKeySecret.trim() && hkStorageEnv.ossBucket.trim() && hkStorageEnv.ossRegion.trim()),
      );
      const enabled = process.env.HK_REGISTRATION_ENABLED === "1" && hkPrivateStorageReady;
      return enabled
        ? { version: 1, enabled: true } as const
        : { version: 0, enabled: false } as const;
    }),
    /** 只读协议能力探针；供主站发布前确认后台已完成兼容接口与数据库迁移。 */
    capabilities: publicProcedure.query(({ ctx }) => {
      assertPortalKey(ctx.req);
      return {
        onboardingMessages: {
          version: 1,
          threadType: "onboarding" as const,
          authority: "admin_transaction" as const,
        },
      };
    }),

    /**
     * 前台上报异常日志。鉴权：x-portal-key。
     *
     * 设计为批量接口并且**永不抛错**：日志上报属于旁路能力，
     * 若因参数问题让前台收到异常，反而会污染前台的错误处理链路，
     * 甚至递归触发新的异常上报。故失败时静默返回 accepted:0。
     */
    reportException: publicProcedure
      .input(
        z.object({
          logs: z
            .array(
              z.object({
                category: z.enum([
                  "server_error",
                  "attack_probe",
                  "auth_failure",
                  "rate_limit",
                  "slow_request",
                  "integration",
                ]),
                severity: z.enum(["critical", "warning", "info"]).optional(),
                summary: z.string().max(256),
                fingerprint: z.string().max(128),
                method: z.string().max(8).optional().nullable(),
                path: z.string().max(512).optional().nullable(),
                statusCode: z.number().int().optional().nullable(),
                ipAddress: z.string().max(64).optional().nullable(),
                userAgent: z.string().max(2048).optional().nullable(),
                userId: z.number().int().optional().nullable(),
                userName: z.string().max(128).optional().nullable(),
                durationMs: z.number().int().optional().nullable(),
                detail: z.unknown().optional(),
              }),
            )
            .max(50),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        const accepted = await db.writeExceptionLogs(
          input.logs.map(log => ({ ...log, source: "portal" as const })),
        );
        return { accepted };
      }),
    /**
     * 前台「销售负责人」下拉的数据源。鉴权：x-portal-key。
     * 仅对外输出工号与展示名，不泄露 adminUserId / status / sortOrder 等内部字段。
     */
    listSalesStaff: publicProcedure.query(async ({ ctx }) => {
      assertPortalKey(ctx.req);
      const staff = await db.listSalesStaff();
      return staff.map(item => ({ staffCode: item.staffCode, displayName: item.displayName }));
    }),

    /**
     * 前台商家提交入驻资料。鉴权：请求头 x-portal-key 必须等于 PORTAL_API_KEY 环境变量。
     * 文件类字段（营业执照图、协议文件）传前台已上传好的可访问 URL。
     */
    submitMerchant: publicProcedure
      .input(z.object({
        companyName: z.string().min(2).max(256),
        contactName: z.string().min(1).max(64),
        contactPhone: z.string().min(5).max(20),
        contactEmail: z.string().email().max(320),
        businessLicense: z.string().min(5).max(64),
        licenseImageUrl: z.string().url().max(512).optional().nullable(),
        licenseExpiry: z.coerce.date().optional().nullable(),
        agreementFileUrl: z.string().url().max(512).optional().nullable(),
        agreementSigned: z.boolean().optional().default(false),
        registeredCapital: z.string().max(64).optional().nullable(),
        registeredAddress: z.string().max(512).optional().nullable(),
        businessScope: z.string().max(4000).optional().nullable(),
        establishedDate: z.coerce.date().optional().nullable(),
        legalPersonName: z.string().max(64).optional().nullable(),
        legalPersonIdNo: z.string().max(32).optional().nullable(),
        legalPersonPhone: z.string().max(20).optional().nullable(),
        /**
         * 销售负责人。旧客户端仅传姓名（salesOwner），仅用于兼容；
         * 新客户端提交稳定工号（salesOwnerCode），两者均经后台名单校验。
         */
        salesOwner: z.string().max(64).optional().nullable(),
        salesOwnerCode: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,64}$/).optional().nullable(),
      }))
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        const owner = await resolvePortalSalesOwner(input.salesOwnerCode, input.salesOwner);
        const { agreementSigned, salesOwner: _legacyOwner, salesOwnerCode: _ownerCode, ...rest } = input;
        const result = await db.upsertPortalMerchant({ ...rest, ...owner, agreementSigned });
        return result;
      }),

    /**
     * 前台"联系我们"提交留言。鉴权：x-portal-key。
     * 首次提交不传 threadNo（返回新会话编号）；追加留言时带上 threadNo。
     */
    submitMessage: publicProcedure
      .input(z.object({
        threadNo: z.string().max(32).optional().nullable(),
        /** 前台可靠重试幂等键；旧调用可不传。 */
        clientMessageId: portalClientMessageIdSchema,
        subject: z.string().max(256).optional().nullable(),
        contactName: z.string().max(128).optional().nullable(),
        contactPhone: z.string().max(32).optional().nullable(),
        contactEmail: z.string().email().max(320).optional().nullable(),
        portalUserId: z.string().max(64).optional().nullable(),
        /** 会话类型：order_consultation=首页订货咨询；crm_apply=正式申请 */
        threadType: z.enum(["general", "inquiry", "service", "onboarding", "zhuomuniao_cooperation", "order_consultation", "crm_apply", "complaint"]).optional().nullable(),
        /** 客户公司资料快照（已提交公司资料的用户，前台附带传入，后台会话详情展示） */
        companyProfile: z.object({
          companyName: z.string().max(256).optional().nullable(),
          creditCode: z.string().max(64).optional().nullable(),
          companyType: z.string().max(128).optional().nullable(),
          legalPerson: z.string().max(64).optional().nullable(),
          companyRole: z.string().max(64).optional().nullable(),
          regAddress: z.string().max(512).optional().nullable(),
          certLevel: z.string().max(32).optional().nullable(),
        }).optional().nullable(),
        content: z.string().min(1, "留言内容不能为空").max(5000),
      }))
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        // 订货咨询必须首次独立建线程，不能通过已存在 service/inquiry 线程伪装或改类。
        if (input.threadType === "order_consultation" && input.threadNo) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "订货咨询必须创建独立会话" });
        }
        return db.createPortalMessage(input);
      }),

    /**
     * 首页“立即免费入驻”开通意向。ERP状态判断与消息写入在后台权威库原子完成，
     * 返回 already_enabled 时前台不得再生成本地客服消息。
     */
    submitOnboardingLead: publicProcedure
      .input(z.object({
        clientMessageId: z.string()
          .min(1, "消息幂等键不能为空")
          .max(64, "消息幂等键不能超过64个字符")
          .regex(/^onboarding-[A-Za-z0-9_-]+$/, "开通消息幂等键格式不正确"),
        portalUserId: z.string().trim().min(1).max(64),
        /** 企业成员使用超级管理员的ERP绑定账号核对权威状态。 */
        crmPortalUserId: z.string().trim().min(1).max(64).optional().nullable(),
        contactName: z.string().trim().min(1).max(128),
        contactPhone: z.string().max(32).optional().nullable(),
        contactEmail: z.string().email().max(320).optional().nullable(),
        companyProfile: z.object({
          companyName: z.string().max(256).optional().nullable(),
          creditCode: z.string().max(64).optional().nullable(),
          companyType: z.string().max(128).optional().nullable(),
          legalPerson: z.string().max(64).optional().nullable(),
          companyRole: z.string().max(64).optional().nullable(),
          regAddress: z.string().max(512).optional().nullable(),
          certLevel: z.string().max(32).optional().nullable(),
        }).optional().nullable(),
        content: z.string().min(1).max(5000),
      }))
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        return db.createPortalOnboardingLead(input);
      }),

    /** 小程序“聊一聊”举报投诉；仅内部PORTAL密钥可调用。 */
    submitComplaint: publicProcedure
      .input(z.object({
        reportId: z.number().int().positive(),
        reason: z.enum(["fraud", "harassment", "false_inventory", "illegal", "other"]),
        detail: z.string().trim().max(300).optional().nullable(),
        conversationId: z.number().int().positive(),
        reporter: z.object({
          userId: z.number().int().positive(),
          name: z.string().min(1).max(128),
          phone: z.string().max(32).optional().nullable(),
          wechatId: z.string().max(20).optional().nullable(),
          companyName: z.string().max(256).optional().nullable(),
        }),
        reported: z.object({
          userId: z.number().int().positive(),
          name: z.string().min(1).max(128),
          phone: z.string().max(32).optional().nullable(),
          wechatId: z.string().max(20).optional().nullable(),
          companyName: z.string().max(256).optional().nullable(),
        }),
      }))
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        return db.createPortalComplaint(input);
      }),

    /**
     * 前台企业开通 ERP 申请。鉴权：x-portal-key。
     * 按统一社会信用代码幂等：直接创建/更新商户记录（crmStatus=pending），落后台商户管理页面。
     */
    submitCrmApplication: publicProcedure
      .input(z.object({
        companyName: z.string().min(2).max(256),
        creditCode: z.string().min(5).max(64),
        companyType: z.string().trim().min(1, "企业类型为必填项").max(128),
        companyRole: z.string().trim().max(64).optional().nullable(),
        contactName: z.string().max(64).optional().nullable(),
        contactPhone: z.string().max(20).optional().nullable(),
        contactEmail: z.string().email().max(320).optional().nullable(),
        legalPersonName: z.string().trim().min(1, "法定代表人为必填项").max(64),
        registeredAddress: z.string().trim().min(1, "注册地址为必填项").max(512),
        settlementAccountName: z.string().trim().min(1, "账户名称为必填项").max(128),
        settlementAccount: z.string().trim().min(1, "账户号码为必填项").max(64),
        settlementBank: z.string().trim().min(1, "开户行为必填项").max(128),
        businessScope: z.string().max(4000).optional().nullable(),
        licenseObjectKey: z.string().trim().max(512)
          .regex(/^licenses\/[A-Za-z0-9._/-]+$/, "营业执照对象标识无效")
          .optional().nullable(),
        licenseImageUrl: z.string().url().max(512).optional().nullable(),
        portalUserId: z.string().max(64).optional().nullable(),
        note: z.string().max(1000).optional().nullable(),
        /** 前台企业服务协议接受凭据；缺失或版本不一致时必须拒绝申请。 */
        agreementAccepted: z.literal(true),
        agreementVersion: z.literal(ENTERPRISE_SERVICE_AGREEMENT_VERSION),
        agreementHash: z.literal(ENTERPRISE_SERVICE_AGREEMENT_HASH),
        /**
         * 销售负责人。与 portal.submitMerchant 保持一致的双字段语义：
         * 新客户端传稳定工号（salesOwnerCode），旧客户端仅传姓名作兼容。
         *
         * 历史缺陷（2026-08-17 修复）：本接口原先没有这两个字段，
         * 前台只能把销售姓名塞进 note 文本，工号完全丢失，
         * 导致 merchants.salesOwnerCode 为空、销售在后台看不到名下客户。
         */
        salesOwner: z.string().max(64).optional().nullable(),
        salesOwnerCode: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,64}$/).optional().nullable(),
      }))
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        // 必须走统一校验，不得将未校验的自由文本当作归属写入商户。
        const owner = await resolvePortalSalesOwner(input.salesOwnerCode, input.salesOwner);
        const { salesOwner: _legacyOwner, salesOwnerCode: _ownerCode, ...rest } = input;
        return db.submitCrmApplication({ ...rest, ...owner });
      }),

    /**
     * 香港注册公司 ERP 申请。主站必须先按私有证据表核验 objectKey 的 owner 与 document role；
     * 后台再校验 HK 身份、日期、协议和固定对象命名空间，初次提交永远只进入 pending。
     */
    submitHkCrmApplication: publicProcedure
      .input(z.object({
        registrationIdentifier: z.string().trim().regex(/^HK:\d{8}$/i, "香港企业身份必须为 HK:8位BRN"),
        registrationData: hkRegistrationDataSchema,
        documents: z.object({
          BR: z.object({ objectKey: z.string().trim().min(1).max(512), fileName: z.string().trim().min(1).max(255) }),
          CI: z.object({ objectKey: z.string().trim().min(1).max(512), fileName: z.string().trim().min(1).max(255) }).optional(),
          BANK: z.object({ objectKey: z.string().trim().min(1).max(512), fileName: z.string().trim().min(1).max(255) }),
        }).strict(),
        // BR/BANK always have verification records. CI has one only when its
        // optional file is included; no placeholder OCR record is permitted.
        documentVerification: z.object({
          BR: z.object({
            documentId: z.string().uuid("BR 证件记录 ID 无效"),
            ocrStatus: z.enum(["recognized", "failed"]),
            recognizedType: z.enum(["BR", "CI", "BANK"]).nullable(),
            classification: z.enum(["ocr-assisted", "manual-classification-required"]),
          }).strict(),
          CI: z.object({
            documentId: z.string().uuid("CI 证件记录 ID 无效"),
            ocrStatus: z.enum(["recognized", "failed"]),
            recognizedType: z.enum(["BR", "CI", "BANK"]).nullable(),
            classification: z.enum(["ocr-assisted", "manual-classification-required"]),
          }).strict().optional(),
          BANK: z.object({
            documentId: z.string().uuid("银行证明记录 ID 无效"),
            ocrStatus: z.enum(["recognized", "failed"]),
            recognizedType: z.enum(["BR", "CI", "BANK"]).nullable(),
            classification: z.enum(["ocr-assisted", "manual-classification-required"]),
          }).strict(),
        }).strict(),
        submissionId: z.string().uuid("香港提交号无效"),
        payloadHash: z.string().trim().regex(/^[a-f0-9]{64}$/i, "香港提交载荷哈希必须为64位十六进制字符"),
        portalUserId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, "前台用户 ID 无效"),
        contactName: z.string().trim().max(64).optional().nullable(),
        contactPhone: z.string().trim().max(20).optional().nullable(),
        contactEmail: z.string().trim().email().max(320).optional().nullable(),
        agreementAccepted: z.literal(true),
        agreementVersion: z.literal(ENTERPRISE_SERVICE_AGREEMENT_VERSION),
        agreementHash: z.literal(ENTERPRISE_SERVICE_AGREEMENT_HASH),
        salesOwner: z.string().max(64).optional().nullable(),
        salesOwnerCode: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,64}$/).optional().nullable(),
      }).superRefine((value, context) => {
        if (value.documents.CI && !value.documentVerification.CI) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ["documentVerification", "CI"], message: "上传公司注册证时必须提供CI识别记录" });
        }
        if (!value.documents.CI && value.documentVerification.CI) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ["documentVerification", "CI"], message: "未上传公司注册证时不得提供CI识别记录" });
        }
      }))
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        const owner = await resolvePortalSalesOwner(input.salesOwnerCode, input.salesOwner);
        const { salesOwner: _legacyOwner, salesOwnerCode: _ownerCode, ...rest } = input;
        try {
          return await db.submitHkCrmApplication({ ...rest, ...owner });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "HK_DOCUMENT_OBJECT_KEY_INVALID" || message === "HK_PORTAL_USER_ID_INVALID") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "香港私有证件标识无效或不属于当前申请账号" });
          }
          if (message === "HK_REGISTRATION_IDENTIFIER_MISMATCH") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "香港企业身份必须与 BRN 一致" });
          }
          if (message === "HK_ENTERPRISE_AGREEMENT_INVALID") {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "企业服务协议凭据无效，请重新确认协议" });
          }
          throw error;
        }
      }),

    /**
     * 前台按会话编号拉取全部消息（含后台回复），拉取后前台未读数清零。鉴权：x-portal-key。
     */
    getMessages: publicProcedure
      .input(z.object({ threadNo: z.string().min(1).max(32) }))
      .query(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        const result = await db.getPortalThreadMessages(input.threadNo);
        if (!result) {
          throw new TRPCError({ code: "NOT_FOUND", message: "会话不存在" });
        }
        return result;
      }),

    /**
     * 前台查询会话未读回复数（不清零），供"联系客服"按钮红点角标轮询。鉴权：x-portal-key。
     */
    getUnread: publicProcedure
      .input(z.object({ threadNo: z.string().min(1).max(32) }))
      .query(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        const result = await db.getPortalThreadUnread(input.threadNo);
        if (!result) {
          throw new TRPCError({ code: "NOT_FOUND", message: "会话不存在" });
        }
        return result;
      }),

    /**
     * 前台校验企业 ERP 访问权限。鉴权：x-portal-key。
     * 入参：统一社会信用代码。返回 allowed / crmStatus / message：
     * enabled → allowed=true；disabled → "您的ERP权限已经被暂停，请联系客服"；
     * pending/rejected/none → 对应提示文案。附带 crmThreadNo（后台发信会话编号，用于前台联系客服红点轮询）。
     */
    getCrmAccess: publicProcedure
      .input(z.object({
        creditCode: z.string().min(5).max(64),
        portalUserId: z.string().max(64).optional().nullable(),
      }))
      .query(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        return db.getCrmAccessByCreditCode(input.creditCode, input.portalUserId);
      }),
    /** 香港 ERP 门禁仅使用 HK:<8位BRN> union identity；主站不得为 HK 传入 creditCode。 */
    getHkCrmAccess: publicProcedure
      .input(z.object({
        registrationIdentifier: z.string().trim().regex(/^HK:\d{8}$/i, "香港企业身份必须为 HK:8位BRN"),
        portalUserId: z.string().trim().max(64).optional().nullable(),
      }))
      .query(({ ctx, input }) => {
        assertPortalKey(ctx.req);
        return db.getHkCrmAccessByRegistrationIdentifier(input.registrationIdentifier, input.portalUserId);
      }),
    /**
     * 企业所有者发起 ERP 负责人换绑。商户仅通过统一社会信用代码定位，绝不接受
     * merchantId；新请求必须先核验后台当前绑定与前台目标成员，之后复用后台的
     * CAS 账本和单向平台确认闭环。
     */
    rebindCrmOwnerByEnterpriseOwner: publicProcedure
      .input(z.object({
        creditCode: z.string().trim().toUpperCase()
          .regex(/^[0-9A-HJ-NPQRTUWXY]{18}$/, "统一社会信用代码必须为 18 位有效字符"),
        expectedPortalUserId: z.string().trim().max(64)
          .regex(/^\d+$/, "当前企业所有者用户 ID 必须为数字字符串"),
        newPortalUserId: z.string().trim().max(64)
          .regex(/^\d+$/, "新企业所有者用户 ID 必须为数字字符串"),
        reason: z.string().trim().min(2, "换绑原因至少需要 2 个字符").max(1000),
        requestId: z.string().trim().min(8, "换绑请求号无效").max(64),
        actorName: z.string().trim().max(128).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);

        /*
         * 同一请求号已经落账后，当前绑定已是新负责人，因此不再以“当前 owner”做
         * 前置校验或调用 validateRebindTarget。必须逐项核对账本身份，防止已知
         * requestId 被挪作另一企业/另一负责人请求；完成的账本只做幂等返回。
         */
        const existingRequest = await db.getCrmOwnerRebindLog(input.requestId);
        if (existingRequest) {
          const sameRequest = existingRequest.creditCode?.trim().toUpperCase() === input.creditCode
            && existingRequest.expectedOwnerPortalUserId === input.expectedPortalUserId
            && existingRequest.nextOwnerPortalUserId === input.newPortalUserId
            && existingRequest.reason === input.reason;
          if (!sameRequest) {
            throw new TRPCError({ code: "CONFLICT", message: "换绑请求号已用于其他操作" });
          }
          if (existingRequest.platformSyncStatus === "completed") {
            return { success: true as const, idempotent: true as const, requestId: existingRequest.requestId };
          }
          const platform = await confirmPlatformCrmOwnerRebind(existingRequest);
          return {
            success: true as const,
            idempotent: true as const,
            requestId: existingRequest.requestId,
            platformEnterpriseId: platform.enterpriseId,
          };
        }

        // 新请求只能按信用代码获得本企业的后台商户；绝不信任调用方的 merchantId。
        const binding = await db.getCrmBindingByCreditCode(input.creditCode);
        if (!binding.found) {
          throw new TRPCError({ code: "NOT_FOUND", message: "未找到对应企业的 ERP 绑定" });
        }
        if (binding.crmStatus !== "enabled" && binding.crmStatus !== "disabled") {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "只有已开通或已暂停的 ERP 企业可以换绑负责人" });
        }
        if (binding.crmOwnerPortalUserId !== input.expectedPortalUserId) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "当前企业所有者绑定已变化，请刷新页面后重试" });
        }

        // 仅在本地绑定仍未变更前预检目标是否为同一企业的 active member。
        await validatePlatformCrmRebindTarget({
          creditCode: input.creditCode,
          expectedPortalUserId: input.expectedPortalUserId,
          newPortalUserId: input.newPortalUserId,
        });
        const local = await db.rebindMerchantCrmOwner({
          merchantId: binding.merchantId,
          expectedPortalUserId: input.expectedPortalUserId,
          newPortalUserId: input.newPortalUserId,
          reason: input.reason,
          requestId: input.requestId,
          actor: enterpriseOwnerRebindAuditActor(ctx, input.expectedPortalUserId, input.actorName),
        });
        const record = await db.getCrmOwnerRebindLog(local.requestId);
        if (!record) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "换绑账本写入失败" });
        const platform = await confirmPlatformCrmOwnerRebind(record);
        return { ...local, success: true as const, platformEnterpriseId: platform.enterpriseId };
      }),
    /**
     * 香港企业所有者换绑：HK:<8位BRN> 是唯一企业身份，不接受 merchantId 或伪造 creditCode。
     * 新请求预检同企业 active target 后才落本地 CAS 账本；失败保留同一 requestId 可重试。
     */
    rebindHkCrmOwnerByEnterpriseOwner: publicProcedure
      .input(z.object({
        registrationIdentifier: z.string().trim().toUpperCase()
          .regex(/^HK:\d{8}$/, "香港企业身份必须为 HK:8位BRN"),
        expectedPortalUserId: z.string().trim().max(64)
          .regex(/^\d+$/, "当前企业所有者用户 ID 必须为数字字符串"),
        newPortalUserId: z.string().trim().max(64)
          .regex(/^\d+$/, "新企业所有者用户 ID 必须为数字字符串"),
        reason: z.string().trim().min(2, "换绑原因至少需要 2 个字符").max(1000),
        requestId: z.string().trim().min(8, "换绑请求号无效").max(64),
        actorName: z.string().trim().max(128).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        const existingRequest = await db.getCrmOwnerRebindLog(input.requestId);
        if (existingRequest) {
          const sameRequest = existingRequest.registrationIdentifier?.trim().toUpperCase() === input.registrationIdentifier
            && existingRequest.creditCode === null
            && existingRequest.expectedOwnerPortalUserId === input.expectedPortalUserId
            && existingRequest.nextOwnerPortalUserId === input.newPortalUserId
            && existingRequest.reason === input.reason;
          if (!sameRequest) {
            throw new TRPCError({ code: "CONFLICT", message: "换绑请求号已用于其他操作" });
          }
          if (existingRequest.platformSyncStatus === "completed") {
            return { success: true as const, idempotent: true as const, requestId: existingRequest.requestId };
          }
          const platform = await confirmPlatformCrmOwnerRebind(existingRequest);
          return {
            success: true as const,
            idempotent: true as const,
            requestId: existingRequest.requestId,
            platformEnterpriseId: platform.enterpriseId,
          };
        }

        const binding = await db.getHkCrmBindingByRegistrationIdentifier(input.registrationIdentifier);
        if (!binding.found) {
          throw new TRPCError({ code: "NOT_FOUND", message: "未找到对应香港企业的 ERP 绑定" });
        }
        if (binding.crmStatus !== "enabled" && binding.crmStatus !== "disabled") {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "只有已开通或已暂停的 ERP 企业可以换绑负责人" });
        }
        if (binding.crmOwnerPortalUserId !== input.expectedPortalUserId) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "当前企业所有者绑定已变化，请刷新页面后重试" });
        }
        await validatePlatformCrmRebindTarget({
          registrationIdentifier: input.registrationIdentifier,
          expectedPortalUserId: input.expectedPortalUserId,
          newPortalUserId: input.newPortalUserId,
        });
        const local = await db.rebindMerchantCrmOwner({
          merchantId: binding.merchantId,
          expectedPortalUserId: input.expectedPortalUserId,
          newPortalUserId: input.newPortalUserId,
          reason: input.reason,
          requestId: input.requestId,
          actor: enterpriseOwnerRebindAuditActor(ctx, input.expectedPortalUserId, input.actorName),
        });
        const record = await db.getCrmOwnerRebindLog(local.requestId);
        if (!record) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "换绑账本写入失败" });
        const platform = await confirmPlatformCrmOwnerRebind(record);
        return { ...local, success: true as const, platformEnterpriseId: platform.enterpriseId };
      }),
    /**
     * 前台服务端对账 ERP 企业绑定。仅 x-portal-key 可访问；用于专用换绑后同步企业超级管理员，
     * 不直接暴露给浏览器。
     */
    getCrmBinding: publicProcedure
      .input(z.object({ creditCode: z.string().min(5).max(64) }))
      .query(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        return db.getCrmBindingByCreditCode(input.creditCode);
      }),
    /** HK owner/member service binding lookup.  This intentionally has no creditCode field. */
    getHkCrmBinding: publicProcedure
      .input(z.object({ registrationIdentifier: z.string().trim().regex(/^HK:\d{8}$/i, "香港企业身份必须为 HK:8位BRN") }))
      .query(({ ctx, input }) => {
        assertPortalKey(ctx.req);
        return db.getHkCrmBindingByRegistrationIdentifier(input.registrationIdentifier);
      }),
    /**
     * 上传物料图片并按型号回写 materials 表。鉴权：x-portal-key。
     * 用途：外部任务批量导入物料图片（文件名=型号场景）。
     * 行为：按 partNumber 大小写不敏感精确匹配物料 → 图片存本地磁盘（Nginx/Express 静态服务）→
     *       追加到 images 图集（按 URL 去重，最多 9 张）；asCover=true 或封面为空时设为封面。
     */
    uploadMaterialImage: publicProcedure
      .input(z.object({
        /** 制造商型号，如 STM32F103C8T6（大小写不敏感） */
        partNumber: z.string().min(1).max(128),
        /** 原始文件名（仅记录用） */
        fileName: z.string().min(1).max(256),
        /** image/png | image/jpeg | image/webp | image/gif */
        mimeType: z.string(),
        /** base64 编码图片内容（不含 data: 前缀），≤5MB */
        base64: z.string().min(1),
        /** 是否设为封面图（默认 true；false 时仅当封面为空才设） */
        asCover: z.boolean().optional().default(true),
      }))
      .mutation(async ({ ctx, input }) => {
        assertPortalKey(ctx.req);
        const ext = IMAGE_MIME_MAP[input.mimeType];
        if (!ext) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "仅支持 PNG/JPG/WebP/GIF 图片" });
        }
        const buffer = Buffer.from(input.base64, "base64");
        if (buffer.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "文件内容为空" });
        if (buffer.length > MAX_IMAGE_SIZE) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "图片不能超过 5MB" });
        }
        if (!isValidImageBuffer(buffer, input.mimeType)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "文件内容不是有效的图片（文件头校验失败）" });
        }
        const material = await db.getMaterialByPartNumber(input.partNumber);
        if (!material) {
          throw new TRPCError({ code: "NOT_FOUND", message: `型号 ${input.partNumber} 不存在` });
        }
        const stored = saveLocalFile("material-images", ext, buffer);
        let result: Awaited<ReturnType<typeof db.appendMaterialImage>>;
        try {
          result = await db.appendMaterialImage(material.id, {
            url: stored.url,
            name: input.fileName,
            asCover: input.asCover,
          });
        } catch (error) {
          // 文件已落盘但图集事务未提交时，补偿删除，避免留下无法引用的孤儿文件。
          try {
            removeLocalFile(stored.filePath);
          } catch (cleanupError) {
            console.error("[Material image upload] Failed to remove orphaned file:", cleanupError);
          }
          throw error;
        }
        return {
          partNumber: material.partNumber,
          url: stored.url,
          coverImageUrl: result.coverImageUrl,
          imageCount: result.imageCount,
        };
      }),
  }),

  // ─── 业务模块新增提醒（每个后台账号独立游标）──────────────────────────────
  moduleNotification: router({
    summary: adminProcedure.query(async ({ ctx }) => {
      const modules = readableNotificationModules(ctx);
      const needsSalesScope = modules.includes("merchants") || modules.includes("orders");
      return db.getAdminModuleNotificationSummary({
        viewerKey: adminNotificationViewerKey(ctx),
        modules,
        ...(needsSalesScope ? { salesStaffCodes: await getAdminSalesStaffCodes(ctx) } : {}),
      });
    }),
    markSeen: adminProcedure
      .input(z.object({ module: z.enum(ADMIN_NOTIFICATION_MODULES) }))
      .mutation(async ({ ctx, input }) => {
        assertNotificationModuleReadable(ctx, input.module);
        const needsSalesScope = input.module === "merchants" || input.module === "orders";
        return db.markAdminModuleNotificationsSeen({
          viewerKey: adminNotificationViewerKey(ctx),
          module: input.module,
          ...(needsSalesScope ? { salesStaffCodes: await getAdminSalesStaffCodes(ctx) } : {}),
        });
      }),
  }),

  // ─── 消息中心（后台管理）──────────────────────────────────────────────────
  message: router({
    /** 会话列表 */
    threads: messageReadProcedure
      .input(pageInput.extend({
        status: z.enum(["open", "closed"]).optional(),
        threadType: z.enum(["inquiry", "service", "onboarding", "zhuomuniao_cooperation", "order_consultation", "complaint"]).optional(),
        keyword: z.string().max(128).optional(),
      }))
      .query(async ({ input }) => {
        return db.getMessageThreads({
          page: input.page,
          pageSize: input.pageSize,
          status: input.status,
          threadType: input.threadType,
          keyword: input.keyword,
        });
      }),

    /** 会话详情（打开后后台未读清零） */
    detail: messageReadProcedure
      .input(z.object({ threadId: z.number() }))
      .query(async ({ input }) => {
        const result = await db.getMessageThreadDetail(input.threadId);
        if (!result) {
          throw new TRPCError({ code: "NOT_FOUND", message: "会话不存在" });
        }
        return result;
      }),

    /** 仅按当前开户消息内的用户ID和手机号查询归属，不接受客户端自报身份字段。 */
    ownershipSearch: messageMerchantReadProcedure
      .input(z.object({ threadId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        try {
          return await db.searchMerchantOwnership({
            messageThreadId: input.threadId,
            adminUserId: ctx.adminAccount?.id ?? ctx.user.id,
            localAdminUserId: ctx.adminAccount?.id,
            salesStaffCodes: await getAdminSalesStaffCodes(ctx),
            ipAddress: auditActorFromContext(ctx).ipAddress,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "OWNERSHIP_QUERY_RATE_LIMITED") {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "查询过于频繁，请稍后再试" });
          }
          if (message === "OWNERSHIP_MESSAGE_THREAD_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "会话不存在" });
          }
          if (message === "OWNERSHIP_LOOKUP_REQUIRES_ONBOARDING_THREAD") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "仅开通消息支持客户归属查询" });
          }
          if (message === "OWNERSHIP_MESSAGE_HAS_NO_LOOKUP_EVIDENCE") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "当前消息缺少用户ID和手机号，无法查询归属" });
          }
          throw error;
        }
      }),

    /** 回复会话 */
    reply: messageWriteProcedure
      .input(z.object({
        threadId: z.number(),
        content: z.string().min(1, "回复内容不能为空").max(5000),
      }))
      .mutation(async ({ ctx, input }) => {
        return db.replyMessageThread({
          threadId: input.threadId,
          content: input.content,
          adminId: ctx.user.id,
          adminName: ctx.user.name ?? "平台客服",
        });
      }),

    /** 关闭/重开会话 */
    setStatus: messageWriteProcedure
      .input(z.object({
        threadId: z.number(),
        status: z.enum(["open", "closed"]),
      }))
      .mutation(async ({ input }) => {
        return db.setMessageThreadStatus(input.threadId, input.status);
      }),

    /** 未读总数（侧边栏角标轮询） */
    unreadCount: messageReadProcedure.query(async () => {
      return { total: await db.getAdminUnreadTotal() };
    }),
  }),

  // ─── 客户物料管理（前台发布物料，跨库） ──────────────────────────────────
  platformMaterial: router({
    /** 列表：销售范围内按信用代码、发布者、关键词和状态筛选，并返回发布者最小选项。 */
    list: merchantReadProcedure
      .input(z.object({
        creditCode: z.string().max(64).optional(),
        publisherUserId: z.number().int().positive().optional(),
        keyword: z.string().max(128).optional(),
        status: z.enum(["published", "draft", "offshelf", "all"]).optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
      }).optional())
      .query(async ({ ctx, input }) => {
        return db.listMerchantInventories(input ?? {}, await getPlatformInventoryCreditScope(ctx));
      }),
    /** 单条下架复用批量事务核心，不改变“已下架”状态语义。 */
    offshelf: merchantWriteProcedure
      .input(z.object({
        id: z.number().int().positive(),
        reason: z.string().trim().min(1, "请填写下架原因").max(255, "下架原因不能超过255字"),
      }))
      .mutation(async ({ ctx, input }) => {
        return db.offshelfPlatformInventory(
          input.id,
          input.reason,
          await getPlatformInventoryCreditScope(ctx),
          auditActorFromContext(ctx),
        );
      }),
    /** 批量下架：最多 50 个不重复 ID，逐项返回成功或范围/状态失败。 */
    bulkOffshelf: merchantWriteProcedure
      .input(z.object({
        ids: z.array(z.number().int().positive()).min(1).max(50)
          .refine(ids => new Set(ids).size === ids.length, "物料 ID 不能重复"),
        reason: z.string().trim().min(1, "请填写下架原因").max(255, "下架原因不能超过255字"),
      }))
      .mutation(async ({ ctx, input }) => db.bulkOffshelfPlatformInventories(
        input.ids,
        input.reason,
        await getPlatformInventoryCreditScope(ctx),
        auditActorFromContext(ctx),
      )),
    /** 发布人整批下架预览：商户信用代码只从服务端商户记录派生。 */
    publisherOffshelfPreview: merchantReadProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        publisherUserId: z.number().int().positive(),
      }))
      .query(async ({ ctx, input }) => {
        const merchant = await assertMerchantInSalesScope(ctx, input.merchantId);
        const creditCode = merchant.businessLicense?.trim();
        if (!creditCode) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户未登记统一社会信用代码" });
        }
        return db.getPublisherPublishedInventoryCount({
          creditCode,
          publisherUserId: input.publisherUserId,
          allowedCreditCodes: await getPlatformInventoryCreditScope(ctx),
        });
      }),
    /** 按发布人下架当前商户全部已发布库存；不受当前分页和关键词筛选影响。 */
    bulkOffshelfByPublisher: merchantWriteProcedure
      .input(z.object({
        merchantId: z.number().int().positive(),
        publisherUserId: z.number().int().positive(),
        reason: z.string().trim().min(1, "请填写下架原因").max(255, "下架原因不能超过255字"),
      }))
      .mutation(async ({ ctx, input }) => {
        const merchant = await assertMerchantInSalesScope(ctx, input.merchantId);
        const creditCode = merchant.businessLicense?.trim();
        if (!creditCode) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "商户未登记统一社会信用代码" });
        }
        return db.bulkOffshelfPublisherInventories({
          merchantId: input.merchantId,
          creditCode,
          publisherUserId: input.publisherUserId,
          reason: input.reason,
          allowedCreditCodes: await getPlatformInventoryCreditScope(ctx),
          actor: auditActorFromContext(ctx),
        });
      }),
    /** 选中导出：服务端重新按销售范围读取，CSV 不包含手机号。 */
    exportSelected: merchantReadProcedure
      .input(z.object({
        ids: z.array(z.number().int().positive()).min(1).max(50)
          .refine(ids => new Set(ids).size === ids.length, "物料 ID 不能重复"),
      }))
      .query(async ({ ctx, input }) => db.exportSelectedPlatformInventories(
        input.ids,
        await getPlatformInventoryCreditScope(ctx),
      )),
  }),

  // ─── 管理员管理 ──────────────────────────────────────────────────────────
  admin: router({
    list: adminManageProcedure.input(pageInput).query(async ({ input }) => {
      return db.getAdminUsers(input);
    }),
  }),

  /**
   * 销售身份（只读）。
   *
   * 有意不提供 create/update/delete：销售身份完全由后台用户生命周期驱动，
   * 否则会出现「销售身份存在但对应后台用户已停用/已删除」的幽灵记录，
   * 其名下商户将成为无人可见的孤岛。
   */
  salesStaff: router({
    list: adminManageProcedure
      .input(z.object({ includeInactive: z.boolean().optional() }).optional())
      .query(async ({ input }) => {
        const includeInactive = input?.includeInactive ?? true;
        return db.listSalesStaff({ activeOnly: !includeInactive });
      }),
  }),

  adminUser: router({
    list: adminManageProcedure.input(pageInput.extend({ archiveStatus: z.enum(["current", "deleted"]).default("current") })).query(async ({ input }) => {
      return db.getAdminUsers(input);
    }),
    archivePreview: adminManageProcedure.input(staffArchivePreviewInput).query(({ ctx, input }) => previewStaffArchive(ctx, input)),
    archive: adminManageProcedure.input(staffArchiveInput).mutation(({ ctx, input }) => archiveStaff(ctx, input)),
    loginHistory: adminManageProcedure
      .input(z.object({ id: z.number().int().positive(), limit: z.number().int().min(1).max(100).default(50) }))
      .query(({ input }) => getAdminLoginHistory(input.id, input.limit)),
    revokeSessions: adminManageProcedure
      .input(z.object({
        id: z.number().int().positive(),
        reason: z.string().trim().min(2, "请填写至少2个字的操作原因").max(500),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          return await db.revokeAdminUserSessions(input.id, input.reason, auditActorFromContext(ctx));
        } catch (error) {
          throw mapAdminLifecycleError(error);
        }
      }),
    create: adminManageProcedure.input(z.object({
      username: z.string().trim().min(2, "用户名至少 2 位").max(64),
      displayName: z.string().max(128).optional().nullable(),
      email: z.string().email().optional().nullable(),
      phone: z.string().max(20).optional().nullable(),
      adminRole: z.enum(["super_admin", "operation", "merchant_mgr", "customer_svc", "risk_control", "finance", "auditor"]),
      /** 追加的销售可见范围工号（本人工号由后端自动并入） */
      salesStaffCodes: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,64}$/)).max(100).optional().default([]),
      /** 普通用户的模块权限；超级管理员忽略该字段并由代码授予全部权限 */
      permissions: adminPermissionInput.optional(),
      password: z.string().min(8, "初始密码至少 8 位").max(128),
    })).mutation(async ({ ctx, input }) => {
      const { password, username: rawUsername, ...rest } = input;
      const username = normalizeAdminUsername(rawUsername);
      if (!username) throw new TRPCError({ code: "BAD_REQUEST", message: "用户名不能为空或仅包含空格" });
      assertHasBusinessPermission(rest.adminRole, rest.permissions);
      try {
        return await db.createAdminUser({
          ...rest,
          username,
          permissionAudit: permissionAuditFromContext(ctx),
          passwordHash: await hashPassword(password),
        });
      } catch (error) {
        throw mapAdminLifecycleError(error);
      }
    }),
    update: adminManageProcedure.input(z.object({
      id: z.number(),
      displayName: z.string().max(128).optional().nullable(),
      email: z.string().email().optional().nullable(),
      phone: z.string().max(20).optional().nullable(),
      adminRole: z.enum(["super_admin", "operation", "merchant_mgr", "customer_svc", "risk_control", "finance", "auditor"]).optional(),
      salesStaffCodes: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,64}$/)).max(100).optional(),
      permissions: adminPermissionInput.optional(),
      status: z.enum(["active", "disabled", "locked"]).optional(),
      expectedStatus: z.enum(["active", "disabled", "locked"]).optional(),
      reason: z.string().trim().min(2).max(500).optional(),
      /** 传入则重置该账号的登录密码 */
      password: z.string().min(8, "密码至少 8 位").max(128).optional(),
    }).refine(input => input.status === undefined || (input.expectedStatus !== undefined && input.reason !== undefined), {
      message: "启停账号必须提交读取时的状态和操作原因", path: ["expectedStatus"],
    })).mutation(async ({ ctx, input }) => {
      const { id, password, ...rest } = input;
      if (rest.permissions !== undefined) {
        const target = await db.getAdminUserById(id);
        if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "后台用户不存在" });
        assertHasBusinessPermission(rest.adminRole ?? target.adminRole, rest.permissions);
      }
      try {
        await db.updateAdminUser(id, {
          ...rest,
          ...(password ? { passwordHash: await hashPassword(password) } : {}),
          actorAdminUserId: ctx.adminAccount?.id ?? null,
          actorSessionVersion: ctx.adminAccount?.sessionVersion,
          statusAudit: auditActorFromContext(ctx),
          permissionAudit: permissionAuditFromContext(ctx),
        });
      } catch (error) {
        throw mapAdminLifecycleError(error);
      }
      return { success: true };
    }),
    toggleStatus: adminManageProcedure.input(z.object({
      id: z.number().int().positive(),
      status: z.enum(["active", "disabled"]),
      // Optional in the inferred DTO only for old out-of-scope editors; runtime
      // refinement deliberately rejects their unsafe baseline-free status writes.
      expectedStatus: z.enum(["active", "disabled", "locked"]).optional(),
      reason: z.string().trim().min(2).max(500).optional(),
    }).refine(input => input.expectedStatus !== undefined && input.reason !== undefined, {
      message: "启停账号必须提交读取时的状态和操作原因", path: ["expectedStatus"],
    })).mutation(async ({ ctx, input }) => {
      try {
        await db.toggleAdminUserStatus(input.id, input.status, ctx.adminAccount?.id ?? null, {
          expectedStatus: input.expectedStatus,
          reason: input.reason,
          actorSessionVersion: ctx.adminAccount?.sessionVersion,
          statusAudit: auditActorFromContext(ctx),
        });
      } catch (error) {
        throw mapAdminLifecycleError(error);
      }
      return { success: true } as const;
    }),
    remove: adminManageProcedure.input(z.object({ id: z.number() })).mutation(() => {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "物理删除已停用，请在员工列表使用离职归档删除，历史数据保留。" });
    }),
  }),

  // ─── 公开评价管理 ─────────────────────────────────────────────────────────
  reviewManagement: router({
    /** 评价含实名企业、图片、回复及删除记录，仅超级管理员可查看。 */
    list: logsReadProcedure
      .input(z.object({
        status: z.enum(["published", "user_deleted", "platform_hidden", "all"]).default("all"),
        keyword: z.string().trim().max(128).optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(30),
      }))
      .query(async ({ input }) => db.listPlatformPublicReviews(input)),
    stats: logsReadProcedure.query(async () => db.getPlatformPublicReviewStats()),
    hide: logsReadProcedure
      .input(z.object({
        reviewId: z.number().int().positive(),
        reason: z.string().trim().min(2, "请填写至少2个字的隐藏原因").max(255),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          return await db.hidePlatformPublicReview({ ...input, actor: auditActorFromContext(ctx) });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "REVIEW_NOT_FOUND") throw new TRPCError({ code: "NOT_FOUND", message: "评价不存在" });
          if (message === "REVIEW_NOT_PUBLISHED") throw new TRPCError({ code: "CONFLICT", message: "该评价已不再公开" });
          throw error;
        }
      }),
    restore: logsReadProcedure
      .input(z.object({ reviewId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        try {
          return await db.restorePlatformPublicReview({ ...input, actor: auditActorFromContext(ctx) });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "REVIEW_NOT_FOUND") throw new TRPCError({ code: "NOT_FOUND", message: "评价不存在" });
          if (message === "REVIEW_NOT_PLATFORM_HIDDEN") throw new TRPCError({ code: "CONFLICT", message: "仅平台隐藏的评价可以恢复" });
          throw error;
        }
      }),
  }),

  // ─── 异常日志 ────────────────────────────────────────────
  exceptionLogs: router({
    /** 分页查询异常日志。仅 super_admin（logs.read）可访问。 */
    list: logsReadProcedure
      .input(
        z.object({
          category: z
            .enum([
              "server_error",
              "attack_probe",
              "auth_failure",
              "rate_limit",
              "slow_request",
              "integration",
            ])
            .optional(),
          severity: z.enum(["critical", "warning", "info"]).optional(),
          source: z.enum(["portal", "admin"]).optional(),
          ipAddress: z.string().max(64).optional(),
          search: z.string().max(128).optional(),
          /** 最近 N 小时；与 from/to 二选一，优先级更高 */
          withinHours: z.number().int().min(1).max(24 * 30).optional(),
          page: z.number().int().min(1).optional(),
          pageSize: z.number().int().min(1).max(200).optional(),
        }),
      )
      .query(async ({ input }) => {
        const { withinHours, ...rest } = input;
        const from = withinHours
          ? new Date(Date.now() - withinHours * 60 * 60 * 1000)
          : undefined;
        return db.listExceptionLogs({ ...rest, from });
      }),

    /** 页面顶部态势卡片：近 24 小时分类计数与高频攻击源 IP。 */
    stats: logsReadProcedure.query(async () => {
      return db.getExceptionLogStats();
    }),
  }),
});

export type AppRouter = typeof appRouter;
