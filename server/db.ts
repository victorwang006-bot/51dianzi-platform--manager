import { officialTechnicalPreparation, finishOfficialTechnicalSourceCommit } from "./services/officialTechnicalPreparation";
import {
  notifyPlatformCrmAccessChanged,
  type PlatformCrmAccessSyncInput,
} from "./platformCrmApi";
import type { OfficialTechnicalPreparationTicket } from "./services/officialTechnicalPreparedStore";
import {
  effectiveHkChineseCompanyName,
  merchantEffectiveHkChineseNameSql,
} from "./services/merchantDisplayName";
export { merchantEffectiveHkChineseNameSql } from "./services/merchantDisplayName";
import {
  CRM_DUPLICATE_OPENING_CODE,
  CRM_DUPLICATE_OPENING_MESSAGE,
  CRM_LICENSE_REQUIRED_CODE,
  assertCrmLicenseEvidence,
  crmDuplicateNamesFromMerchant,
  crmDuplicateOpeningResult,
  crmLicenseRequiredResult,
  findCrmDuplicateRegistrationConflict,
  withCrmDuplicateRegistrationLock,
} from "./services/crmDuplicateRegistration";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { validateBusinessCommandResourceCorrelation, type BusinessCommandResourceCorrelation } from "./businessCommandAudit";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  notInArray,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { withBusinessAuthorizationFence } from "./businessAuthorizationFence";
export { withBusinessAuthorizationFence } from "./businessAuthorizationFence";
import {
  adminBusinessMerchantScopeAudits,
  adminBusinessMerchantScopes,
  adminBusinessStaffBindingAudits,
  adminBusinessStaffBindings,
  adminModuleNotificationCursors,
  adminUserPermissionAudits,
  adminUserPermissions,
  adminUsers,
  adminStaffArchives,
  adminUserSalesScopes,
  auditLogs,
  crmOwnerRebindLogs,
  exceptionLogs,
  InsertMaterial,
  InsertUser,
  materialNumberSequences,
  materials,
  merchantOwnershipQueryAudits,
  merchantOwnershipRequests,
  merchantSalesCollaborators,
  merchants,
  messages,
  messageThreads,
  onboardingLeadGuards,
  passwordResetCodes,
  salesStaff,
  users,
} from "../drizzle/schema";
import type { AdminNotificationModule } from "../shared/adminModuleNotifications";
import { ENV } from "./_core/env";
import { hasAdminPermission, normalizeAssignedAdminPermissions } from "../shared/adminPermissions";
import {
  canonicalAdminUsername,
  normalizeAdminUsername,
} from "../shared/adminUsername";
import { toAdminUserDto } from "./adminUserDto";
import {
  formatMaterialNo,
  PLATFORM_MATERIAL_SEQUENCE_KEY,
} from "./materialCode";
import { getBeijingDateParts } from "../shared/beijingTime";
import {
  resolveMerchantCreatedAtBounds,
  type MerchantCreatedAtPreset,
} from "../shared/merchantCreatedAtFilter";
import {
  expandShortPartNumber,
  isPackageSuffixExpansion,
} from "../shared/partNumberFallback";
import {
  LOG_RETENTION_DAYS,
  type ExceptionCategory,
  type ExceptionSeverity,
} from "../shared/exceptionRules";
import { sanitizeCompetitorDisplayText } from "../shared/competitorDisplayPolicy";
import {
  assertMerchantCrmStatusTransition,
  crmStatusAction,
  decideMerchantCrmGrant,
  isEquivalentEnabledBinding,
  normalizeCrmPortalUserId,
  type MerchantCrmStatus,
} from "./crmGrantPolicy";
import {
  hkRegistrationDataSchema,
  hkRegistrationIdentifier,
  normalizeHkBrCertificateNumber,
  normalizeHkDate,
  type HkDocumentKind,
  type HkRegistrationData,
} from "../shared/hongKongRegistration";
import {
  ENTERPRISE_SERVICE_AGREEMENT_HASH,
  ENTERPRISE_SERVICE_AGREEMENT_VERSION,
} from "../shared/enterpriseServiceAgreementSummary";
import {
  cnReviewOwnerInScope,
  platformDatabaseIdentifier,
} from "./cnRegistrationPolicy";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

/** 兼容 TiDB 返回对象与 MariaDB 返回 JSON 字符串的差异。 */
function decodeJsonValue<T>(
  value: unknown,
  fallback: T | null = null
): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function normalizeMaterialJson<T extends object>(row: T): T {
  const normalized = { ...row } as Record<string, unknown>;
  for (const field of ["name", "brand", "category", "description"] as const) {
    if (Object.prototype.hasOwnProperty.call(normalized, field)) {
      normalized[field] = sanitizeCompetitorDisplayText(normalized[field]);
    }
  }
  if (Object.prototype.hasOwnProperty.call(normalized, "specs")) {
    normalized.specs = decodeJsonValue<Record<string, string>>(
      normalized.specs
    );
  }
  if (Object.prototype.hasOwnProperty.call(normalized, "images")) {
    normalized.images = decodeJsonValue<
      { url: string; key: string; name?: string }[]
    >(normalized.images);
  }
  return normalized as T;
}

function normalizeMessageThreadJson<T extends object>(row: T): T {
  const normalized = { ...row } as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(normalized, "companyProfile")) {
    normalized.companyProfile = decodeJsonValue<Record<string, string | null>>(
      normalized.companyProfile
    );
  }
  if (Object.prototype.hasOwnProperty.call(normalized, "complaintContext")) {
    normalized.complaintContext = decodeJsonValue<Record<string, unknown>>(
      normalized.complaintContext
    );
  }
  return normalized as T;
}

function normalizeCreditCode(value: string) {
  return value.replace(/\s+/g, "").toUpperCase();
}

function normalizePortalUserId(value?: string | null) {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

type HkRegistrationDocument = {
  objectKey: string;
  fileName: string;
};

/** BR and bank evidence are mandatory; a CI document is optional. */
export type HkRegistrationDocuments = {
  BR: HkRegistrationDocument;
  BANK: HkRegistrationDocument;
  CI?: HkRegistrationDocument;
};

type HkDocumentVerificationEntry = {
  documentId: string;
  ocrStatus: "recognized" | "failed";
  recognizedType: string | null;
  classification: "ocr-assisted" | "manual-classification-required";
};

/** An OCR record may only exist for CI when the optional CI file was supplied. */
export type HkDocumentVerification = {
  BR: HkDocumentVerificationEntry;
  BANK: HkDocumentVerificationEntry;
  CI?: HkDocumentVerificationEntry;
};

type StoredHkRegistrationData = {
  registration: HkRegistrationData;
  documents: {
    BR: { fileName: string };
    BANK: { fileName: string };
    CI?: { fileName: string };
  };
  submittedAt: string;
  /** Present for all submissions created after the HK submission-ledger rollout. */
  submissionId?: string;
  payloadHash?: string;
};

/** Pending values are private server-side data: object keys are never included in a merchant DTO. */
type StoredPendingHkRegistrationData = StoredHkRegistrationData & {
  documentObjectKeys: {
    BR: string;
    BANK: string;
    CI?: string;
  };
  documentVerification?: HkDocumentVerification;
  submissionId: string;
  payloadHash: string;
};

function normalizeHkSubmissionId(value: unknown) {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    text
  )
    ? text
    : null;
}

function normalizeHkPayloadHash(value: unknown) {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  return /^[0-9a-f]{64}$/.test(text) ? text : null;
}

/** HK 私有证据必须由主站 owner 表确认后才调用本后台；后台仍严格限制可接受的命名空间。 */
export function assertHkDocumentObjectKey(
  objectKey: string,
  portalUserId: string,
  kind: HkDocumentKind
) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(portalUserId)) {
    throw new Error("HK_PORTAL_USER_ID_INVALID");
  }
  const key = objectKey.trim();
  const escapedUserId = portalUserId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `^hk-registration/user-${escapedUserId}/${kind}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[A-Za-z0-9][A-Za-z0-9_-]{0,127}\\.(?:jpg|png|pdf)$`,
    "i"
  );
  if (
    !pattern.test(key) ||
    key.split("/").some(part => part === "." || part === "..")
  ) {
    throw new Error("HK_DOCUMENT_OBJECT_KEY_INVALID");
  }
  return key;
}

/**
 * A reviewer may approve a document submitted by the original data owner after
 * a later ERP owner rebind. Re-derive and validate that immutable creator from
 * the key instead of incorrectly comparing it to the current CRM owner.
 */
export function assertStoredHkDocumentObjectKey(
  objectKey: string,
  kind: HkDocumentKind
) {
  const match =
    /^hk-registration\/user-([A-Za-z0-9_-]{1,64})\/(BR|CI|BANK)\//i.exec(
      objectKey.trim()
    );
  if (!match || match[2].toUpperCase() !== kind)
    throw new Error("HK_DOCUMENT_OBJECT_KEY_INVALID");
  return assertHkDocumentObjectKey(objectKey, match[1], kind);
}

/**
 * Historical effective data remains readable even when its BR later expires.
 * This deliberately performs only structural / identity validation; the
 * time-sensitive shared schema is still used at review and ERP-enable time.
 */
function parseStoredHkRegistrationData(
  value: unknown
): HkRegistrationData | null {
  const raw = decodeJsonValue<Record<string, unknown>>(value, null);
  const data =
    raw?.registration && typeof raw.registration === "object"
      ? (raw.registration as Record<string, unknown>)
      : raw;
  if (!data || typeof data !== "object") return null;
  const required = (field: string, max: number) => {
    const value = data[field];
    return typeof value === "string" &&
      value.trim() &&
      value.trim().length <= max
      ? value.trim()
      : null;
  };
  const optional = (field: string, max: number) => {
    const value = data[field];
    return typeof value === "string" && value.trim().length <= max
      ? value.trim()
      : null;
  };
  const companyName = required("companyName", 128);
  const businessNature = required("businessNature", 128);
  const legalStatus = required("legalStatus", 64);
  const brn = required("brn", 8);
  const storedCertificateNumber = required("registrationNumber", 32);
  // The former schema stored four groups. Preserve historical reads only;
  // new submissions/reviews use the strict full 16-digit shared schema.
  const registrationNumber =
    normalizeHkBrCertificateNumber(storedCertificateNumber) ??
    (storedCertificateNumber &&
    /^\d{8}[-\s]\d{3}[-\s]\d{2}[-\s]\d$/.test(storedCertificateNumber)
      ? storedCertificateNumber
      : null);
  const brStartDate = normalizeHkDate(data.brStartDate);
  const brExpiryDate = normalizeHkDate(data.brExpiryDate);
  // CI became optional after historical data already existed.  Preserve a
  // missing value as an empty string, but do not make malformed stored data
  // silently valid.
  const ciNumber = data.ciNumber === undefined ? "" : optional("ciNumber", 32);
  const regAddress = required("regAddress", 255);
  const bankAccountName = required("bankAccountName", 128);
  const bankAccountNumber = required("bankAccountNumber", 64);
  const bankName = required("bankName", 128);
  const establishedAtRaw = optional("establishedAt", 10);
  const establishedAt =
    establishedAtRaw === null
      ? null
      : establishedAtRaw
        ? normalizeHkDate(establishedAtRaw)
        : "";
  if (
    !companyName ||
    !businessNature ||
    !legalStatus ||
    !brn ||
    !registrationNumber ||
    !brStartDate ||
    !brExpiryDate ||
    ciNumber === null ||
    !regAddress ||
    !bankAccountName ||
    !bankAccountNumber ||
    !bankName ||
    establishedAt === null ||
    !/^\d{8}$/.test(brn) ||
    registrationNumber.slice(0, 8) !== brn ||
    brStartDate > brExpiryDate ||
    !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(bankAccountNumber) ||
    /SOLE|PARTNERSHIP|独资|獨資|合伙|合夥/i.test(legalStatus)
  )
    return null;
  const optionalText = (field: string, max: number) =>
    optional(field, max) ?? "";
  return {
    companyName,
    chineseName: optionalText("chineseName", 128),
    businessNature,
    legalStatus,
    brn,
    registrationNumber,
    brStartDate,
    brExpiryDate,
    ciNumber,
    establishedAt,
    regAddress,
    bankAccountName,
    bankAccountNumber,
    bankName,
    bankAddress: optionalText("bankAddress", 255),
    swift: optionalText("swift", 32),
    bankCode: optionalText("bankCode", 32),
    companyRole: optionalText("companyRole", 64),
    salesOwner: optionalText("salesOwner", 64),
    salesOwnerCode: optionalText("salesOwnerCode", 64),
  };
}

/** Stable canonical representation for cross-system HK registration comparisons. */
function canonicalHkRegistration(data: HkRegistrationData) {
  return JSON.stringify({
    companyName: data.companyName,
    chineseName: data.chineseName,
    businessNature: data.businessNature,
    legalStatus: data.legalStatus,
    brn: data.brn,
    registrationNumber: data.registrationNumber,
    brStartDate: data.brStartDate,
    brExpiryDate: data.brExpiryDate,
    ciNumber: data.ciNumber,
    establishedAt: data.establishedAt,
    regAddress: data.regAddress,
    bankAccountName: data.bankAccountName,
    bankAccountNumber: data.bankAccountNumber,
    bankName: data.bankName,
    bankAddress: data.bankAddress,
    swift: data.swift,
    bankCode: data.bankCode,
    companyRole: data.companyRole,
    salesOwner: data.salesOwner,
    salesOwnerCode: data.salesOwnerCode,
  });
}

function parseStoredHkRegistration(
  value: unknown
): StoredHkRegistrationData | null {
  const raw = decodeJsonValue<Record<string, unknown>>(value, null);
  if (!raw || typeof raw !== "object") return null;
  const registration = parseStoredHkRegistrationData(raw.registration ?? raw);
  if (!registration) return null;
  const documents = raw.documents as Record<string, unknown> | undefined;
  const names = (kind: "BR" | "BANK") => {
    const fileName =
      documents?.[kind] && typeof documents[kind] === "object"
        ? (documents[kind] as { fileName?: unknown }).fileName
        : undefined;
    return typeof fileName === "string" && fileName.trim()
      ? fileName.trim().slice(0, 255)
      : `${kind} 文件`;
  };
  const ciFileName =
    documents?.CI && typeof documents.CI === "object"
      ? (documents.CI as { fileName?: unknown }).fileName
      : undefined;
  const ci =
    typeof ciFileName === "string" && ciFileName.trim()
      ? { fileName: ciFileName.trim().slice(0, 255) }
      : undefined;
  return {
    registration,
    documents: {
      BR: { fileName: names("BR") },
      BANK: { fileName: names("BANK") },
      ...(ci ? { CI: ci } : {}),
    },
    submittedAt: typeof raw.submittedAt === "string" ? raw.submittedAt : "",
    ...(normalizeHkSubmissionId(raw.submissionId)
      ? { submissionId: normalizeHkSubmissionId(raw.submissionId)! }
      : {}),
    ...(normalizeHkPayloadHash(raw.payloadHash)
      ? { payloadHash: normalizeHkPayloadHash(raw.payloadHash)! }
      : {}),
  };
}

function buildStoredHkRegistration(
  registration: HkRegistrationData,
  documents: HkRegistrationDocuments,
  ledger: { submissionId: string; payloadHash: string }
): StoredHkRegistrationData {
  return {
    registration,
    documents: {
      BR: { fileName: documents.BR.fileName.trim().slice(0, 255) },
      BANK: { fileName: documents.BANK.fileName.trim().slice(0, 255) },
      ...(documents.CI
        ? { CI: { fileName: documents.CI.fileName.trim().slice(0, 255) } }
        : {}),
    },
    submittedAt: new Date().toISOString(),
    submissionId: ledger.submissionId,
    payloadHash: ledger.payloadHash,
  };
}

function buildPendingHkRegistration(
  registration: HkRegistrationData,
  documents: HkRegistrationDocuments,
  ledger: { submissionId: string; payloadHash: string }
): StoredPendingHkRegistrationData {
  return {
    ...buildStoredHkRegistration(registration, documents, ledger),
    submissionId: ledger.submissionId,
    payloadHash: ledger.payloadHash,
    documentObjectKeys: {
      BR: documents.BR.objectKey,
      BANK: documents.BANK.objectKey,
      ...(documents.CI ? { CI: documents.CI.objectKey } : {}),
    },
  };
}

function parsePendingHkRegistration(
  value: unknown
): StoredPendingHkRegistrationData | null {
  const stored = parseStoredHkRegistration(value);
  const raw = decodeJsonValue<Record<string, unknown>>(value, null);
  const keys = raw?.documentObjectKeys;
  const submissionId = normalizeHkSubmissionId(raw?.submissionId);
  const payloadHash = normalizeHkPayloadHash(raw?.payloadHash);
  if (
    !stored ||
    !keys ||
    typeof keys !== "object" ||
    !submissionId ||
    !payloadHash
  )
    return null;
  const read = (kind: HkDocumentKind) =>
    (keys as Record<string, unknown>)[kind];
  if (
    !["BR", "BANK"].every(
      kind => typeof read(kind as HkDocumentKind) === "string"
    )
  )
    return null;
  const ciObjectKey = read("CI");
  if (
    ciObjectKey !== undefined &&
    (typeof ciObjectKey !== "string" || !ciObjectKey.trim())
  )
    return null;
  // A CI key must always have its matching non-secret display metadata, and
  // vice versa. This keeps a document-less candidate from acquiring a forged
  // CI record when read by a reviewer.
  if (Boolean(ciObjectKey) !== Boolean(stored.documents.CI)) return null;
  const verification = raw?.documentVerification as
    | HkDocumentVerification
    | undefined;
  if (verification?.CI && !ciObjectKey) return null;
  try {
    return {
      ...stored,
      submissionId,
      payloadHash,
      documentVerification: verification,
      documentObjectKeys: {
        BR: assertStoredHkDocumentObjectKey(read("BR") as string, "BR"),
        BANK: assertStoredHkDocumentObjectKey(read("BANK") as string, "BANK"),
        ...(ciObjectKey
          ? { CI: assertStoredHkDocumentObjectKey(ciObjectKey, "CI") }
          : {}),
      },
    };
  } catch {
    return null;
  }
}

function merchantRegistrationIdentity(
  merchant: Pick<
    typeof merchants.$inferSelect,
    "registrationRegion" | "registrationIdentifier" | "businessLicense"
  >
) {
  if (merchant.registrationRegion === "HK") {
    const identity =
      merchant.registrationIdentifier?.trim().toUpperCase() || "";
    return /^HK:\d{8}$/.test(identity) ? identity : null;
  }
  const creditCode = merchant.businessLicense?.trim();
  return creditCode ? `CN:${normalizeCreditCode(creditCode)}` : null;
}

export const CRM_COMPANY_ALREADY_ENABLED_MESSAGE =
  "该公司已经开通ERP,请联系管理员";

export function getCrmCompanyConflictMessage(
  crmStatus: string,
  fallbackMessage: string
) {
  if (crmStatus === "pending") return "该企业的 ERP 开通申请正在审核中";
  if (crmStatus === "enabled") return CRM_COMPANY_ALREADY_ENABLED_MESSAGE;
  return fallbackMessage;
}

export type MaterialAuditActor = {
  operatorId?: number | null;
  operatorName?: string | null;
  operatorRole?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

type MaterialMutationAudit = MaterialAuditActor & {
  action?: string;
  note?: string | null;
};

// ─── 用户 ─────────────────────────────────────────────────────────────────────

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }
  try {
    const values: InsertUser = { openId: user.openId };
    const updateSet: Record<string, unknown> = {};
    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];
    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };
    textFields.forEach(assignNullable);
    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = "admin";
      updateSet.role = "admin";
    }
    if (!values.lastSignedIn) values.lastSignedIn = new Date();
    if (Object.keys(updateSet).length === 0)
      updateSet.lastSignedIn = new Date();
    await db
      .insert(users)
      .values(values)
      .onDuplicateKeyUpdate({ set: updateSet });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// ─── 物料数据库 ───────────────────────────────────────────────────────────────

const COMPETITOR_MATERIAL_TERMS = [
  "%立创%",
  "%szlcsc%",
  "%lcsc%",
  "%jlcpcb%",
  "%jlcsmt%",
  "%jlc3dp%",
  "%jlcmc%",
  "%jlceda%",
];

function safeMaterialMetadataCondition() {
  return and(
    ...[
      materials.name,
      materials.brand,
      materials.category,
      materials.description,
    ].flatMap(column =>
      COMPETITOR_MATERIAL_TERMS.map(
        term => sql`LOWER(COALESCE(${column}, '')) NOT LIKE ${term}`
      )
    )
  )!;
}

export async function getMaterials(params: {
  search?: string;
  category?: string;
  brand?: string;
  lifecycle?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}) {
  const db = await getDb();
  if (!db) return { data: [], total: 0 };
  const {
    search,
    category,
    brand,
    lifecycle,
    status,
    page = 1,
    pageSize = 20,
  } = params;
  const conditions = [safeMaterialMetadataCondition()];
  if (search) {
    conditions.push(
      or(
        like(materials.partNumber, `%${search}%`),
        like(materials.name, `%${search}%`),
        like(materials.materialNo, `%${search}%`),
        like(materials.brand, `%${search}%`),
        sql`EXISTS (
          SELECT 1
          FROM material_code_aliases AS material_alias
          WHERE material_alias.materialId = ${materials.id}
            AND material_alias.aliasCode LIKE ${`%${search}%`}
        )`
      )!
    );
  }
  if (category) conditions.push(eq(materials.category, category));
  if (brand) conditions.push(eq(materials.brand, brand));
  if (lifecycle) conditions.push(eq(materials.lifecycle, lifecycle as any));
  if (status) conditions.push(eq(materials.status, status as any));
  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(materials)
    .where(where);
  const data = await db
    .select()
    .from(materials)
    .where(where)
    .orderBy(desc(materials.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { data: data.map(normalizeMaterialJson), total: Number(count) };
}

export async function getMaterialById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .select()
    .from(materials)
    .where(and(eq(materials.id, id), safeMaterialMetadataCondition()))
    .limit(1);
  return result[0] ? normalizeMaterialJson(result[0]) : null;
}

export async function getMaterialCategories() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .selectDistinct({ category: materials.category })
    .from(materials)
    .where(
      and(
        sql`${materials.category} IS NOT NULL AND ${materials.category} != ''`,
        safeMaterialMetadataCondition()
      )
    );
  return rows
    .map(r => sanitizeCompetitorDisplayText(r.category))
    .filter(Boolean) as string[];
}

export async function getMaterialBrands() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .selectDistinct({ brand: materials.brand })
    .from(materials)
    .where(
      and(
        sql`${materials.brand} IS NOT NULL AND ${materials.brand} != ''`,
        safeMaterialMetadataCondition()
      )
    );
  return rows
    .map(r => sanitizeCompetitorDisplayText(r.brand))
    .filter(Boolean) as string[];
}

/**
 * 型号模糊搜索（公开 API，供前台商户上传商品时输入型号触发）
 * 返回匹配的候选列表，最多 20 条，仅返回 enabled 状态的物料
 */
export async function lookupMaterials(keyword: string) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      id: materials.id,
      materialNo: materials.materialNo,
      partNumber: materials.partNumber,
      name: materials.name,
      brand: materials.brand,
      category: materials.category,
      package: materials.package,
      coverImageUrl: materials.coverImageUrl,
    })
    .from(materials)
    .where(
      and(
        eq(materials.status, "enabled"),
        safeMaterialMetadataCondition(),
        or(
          like(materials.materialNo, `%${keyword}%`),
          like(materials.partNumber, `%${keyword}%`),
          like(materials.name, `%${keyword}%`),
          like(materials.brand, `%${keyword}%`),
          sql`EXISTS (
            SELECT 1
            FROM material_code_aliases AS material_alias
            WHERE material_alias.materialId = ${materials.id}
              AND material_alias.aliasCode LIKE ${`%${keyword}%`}
          )`
        )
      )
    )
    .orderBy(materials.partNumber)
    .limit(20);
  return rows;
}

/**
 * 获取指定型号的完整参数（公开 API，供前台搜索结果页展示参数）
 * 按制造商型号、正式平台码或历史旧码精确匹配，返回统一主档。
 */
export async function getMaterialSpecsByPartNumber(partNumber: string) {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .select({
      materialNo: materials.materialNo,
      partNumber: materials.partNumber,
      name: materials.name,
      brand: materials.brand,
      category: materials.category,
      package: materials.package,
      description: materials.description,
      specs: materials.specs,
      datasheetUrl: materials.datasheetUrl,
      datasheetFileKey: materials.datasheetFileKey,
      datasheetFileName: materials.datasheetFileName,
      coverImageUrl: materials.coverImageUrl,
      images: materials.images,
      lifecycle: materials.lifecycle,
      rohs: materials.rohs,
    })
    .from(materials)
    .where(
      and(
        eq(materials.status, "enabled"),
        safeMaterialMetadataCondition(),
        or(
          sql`UPPER(${materials.partNumber}) = UPPER(${partNumber.trim()})`,
          sql`UPPER(${materials.materialNo}) = UPPER(${partNumber.trim()})`,
          sql`EXISTS (
            SELECT 1
            FROM material_code_aliases AS material_alias
            WHERE material_alias.materialId = ${materials.id}
              AND UPPER(material_alias.aliasCode) = UPPER(${partNumber.trim()})
          )`
        )
      )
    )
    .limit(1);
  return result[0] ? normalizeMaterialJson(result[0]) : null;
}

/**
 * 前台综合搜索（公开 API）：按关键词 + 分类/品牌 + 参数值筛选，分页返回
 * 返回参数、封面图、图集与 PDF 规格书 URL，供前台搜索结果页与详情页直接调用
 */
export async function searchMaterialsPublic(params: {
  keyword?: string;
  category?: string;
  brand?: string;
  /** 参数筛选：如 { "CPU内核": "ARM Cortex-M0+" }，基于 specs JSON 匹配 */
  specFilters?: Record<string, string>;
  page?: number;
  pageSize?: number;
}) {
  const db = await getDb();
  if (!db) return { data: [], total: 0 };
  const {
    keyword,
    category,
    brand,
    specFilters,
    page = 1,
    pageSize = 20,
  } = params;
  const conditions = [
    eq(materials.status, "enabled"),
    safeMaterialMetadataCondition(),
  ];
  if (keyword) {
    conditions.push(
      or(
        like(materials.materialNo, `%${keyword}%`),
        like(materials.partNumber, `%${keyword}%`),
        like(materials.name, `%${keyword}%`),
        like(materials.brand, `%${keyword}%`),
        like(materials.description, `%${keyword}%`),
        sql`EXISTS (
          SELECT 1
          FROM material_code_aliases AS material_alias
          WHERE material_alias.materialId = ${materials.id}
            AND material_alias.aliasCode LIKE ${`%${keyword}%`}
        )`
      )!
    );
  }
  if (category) conditions.push(eq(materials.category, category));
  if (brand) conditions.push(eq(materials.brand, brand));
  if (specFilters) {
    for (const [key, value] of Object.entries(specFilters)) {
      // JSON_EXTRACT 按键取值后模糊匹配，键名通过 JSON_QUOTE 防注入
      conditions.push(
        sql`JSON_UNQUOTE(JSON_EXTRACT(${materials.specs}, CONCAT('$.', JSON_QUOTE(${key})))) LIKE ${`%${value}%`}`
      );
    }
  }
  const where = and(...conditions);
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(materials)
    .where(where);
  const data = await db
    .select({
      id: materials.id,
      materialNo: materials.materialNo,
      partNumber: materials.partNumber,
      name: materials.name,
      brand: materials.brand,
      category: materials.category,
      package: materials.package,
      description: materials.description,
      specs: materials.specs,
      coverImageUrl: materials.coverImageUrl,
      images: materials.images,
      datasheetUrl: materials.datasheetUrl,
      datasheetFileKey: materials.datasheetFileKey,
      datasheetFileName: materials.datasheetFileName,
      lifecycle: materials.lifecycle,
      rohs: materials.rohs,
    })
    .from(materials)
    .where(where)
    .orderBy(materials.partNumber)
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { data: data.map(normalizeMaterialJson), total: Number(count) };
}

export async function createMaterial(
  data: Omit<InsertMaterial, "materialNo">,
  actor: MaterialAuditActor = {}
) {
  const db = await getDb();
  if (!db) throw new Error("数据库不可用");
  const sourceParts = [data.partNumber];
  let preparationTicket: OfficialTechnicalPreparationTicket = {};
  const committed = await db.transaction(async tx => {
    // 新库自动从 1 起步；生产迁移会把 nextValue 初始化为历史物料数 + 1。
    await tx
      .insert(materialNumberSequences)
      .values({ sequenceKey: PLATFORM_MATERIAL_SEQUENCE_KEY, nextValue: 1 })
      .onDuplicateKeyUpdate({
        set: { sequenceKey: PLATFORM_MATERIAL_SEQUENCE_KEY },
      });

    const [sequenceRow] = await tx
      .select({ nextValue: materialNumberSequences.nextValue })
      .from(materialNumberSequences)
      .where(
        eq(materialNumberSequences.sequenceKey, PLATFORM_MATERIAL_SEQUENCE_KEY)
      )
      .for("update");
    if (!sequenceRow) throw new Error("MATERIAL_SEQUENCE_NOT_INITIALIZED");

    const materialNo = formatMaterialNo(sequenceRow.nextValue);
    await tx
      .update(materialNumberSequences)
      .set({ nextValue: sequenceRow.nextValue + 1 })
      .where(
        eq(materialNumberSequences.sequenceKey, PLATFORM_MATERIAL_SEQUENCE_KEY)
      );

    preparationTicket = await officialTechnicalPreparation.beforeSourceMutation(sourceParts);
    await tx.insert(materials).values({ ...data, materialNo });
    const result = await tx
      .select()
      .from(materials)
      .where(eq(materials.materialNo, materialNo))
      .limit(1);
    const material = result[0] ?? null;
    if (material) {
      await tx.insert(auditLogs).values({
        operatorId: actor.operatorId ?? null,
        operatorName: actor.operatorName ?? "system",
        operatorRole: actor.operatorRole ?? "system",
        action: "material.create",
        module: "materials",
        targetType: "material",
        targetId: String(material.id),
        beforeValue: null,
        afterValue: material,
        ipAddress: actor.ipAddress ?? null,
        userAgent: actor.userAgent ?? null,
        result: "success",
        note: "平台物料码由全局序列自动分配，分配后不可修改或复用",
      });
    }
    return material;
  }).catch(async error => {
    await officialTechnicalPreparation.abortSourceMutation(preparationTicket).catch(() => {
      console.warn("[officialTechnical] source transaction rejected; pending cleanup unavailable; explicit repair required");
    });
    throw error;
  });
  await finishOfficialTechnicalSourceCommit(db, sourceParts, preparationTicket);
  return committed;
}

export async function updateMaterial(
  id: number,
  data: Partial<InsertMaterial>,
  audit: MaterialMutationAudit = {}
) {
  const db = await getDb();
  if (!db) return;
  let sourceParts: string[] = [];
  let preparationTicket: OfficialTechnicalPreparationTicket = {};
  const committed = await db.transaction(async tx => {
    const [existing] = await tx
      .select()
      .from(materials)
      .where(eq(materials.id, id))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("MATERIAL_NOT_FOUND");
    if (Object.prototype.hasOwnProperty.call(data, "materialNo")) {
      throw new Error("MATERIAL_CODE_IMMUTABLE");
    }
    sourceParts = Array.from(new Set([existing.partNumber, data.partNumber ?? existing.partNumber]));
    preparationTicket = await officialTechnicalPreparation.beforeSourceMutation(sourceParts);
    await tx.update(materials).set(data).where(eq(materials.id, id));
    const [updated] = await tx
      .select()
      .from(materials)
      .where(eq(materials.id, id))
      .limit(1);
    await tx.insert(auditLogs).values({
      operatorId: audit.operatorId ?? null,
      operatorName: audit.operatorName ?? "system",
      operatorRole: audit.operatorRole ?? "system",
      action: audit.action ?? "material.update",
      module: "materials",
      targetType: "material",
      targetId: String(id),
      beforeValue: existing,
      afterValue: updated ?? null,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      result: "success",
      note: audit.note ?? null,
    });
    return updated;
  }).catch(async error => {
    await officialTechnicalPreparation.abortSourceMutation(preparationTicket).catch(() => {
      console.warn("[officialTechnical] source transaction rejected; pending cleanup unavailable; explicit repair required");
    });
    throw error;
  });
  await finishOfficialTechnicalSourceCommit(db, sourceParts, preparationTicket);
  return committed;
}

/** 对外“移除”只能软归档；主档行和平台码永久保留，避免历史业务引用失效。 */
export async function archiveMaterial(
  id: number,
  actor: MaterialAuditActor = {}
) {
  return updateMaterial(
    id,
    { status: "disabled" },
    {
      ...actor,
      action: "material.archive",
      note: "物料已停用归档；平台物料码永久保留且不可复用",
    }
  );
}

/** 生产代码无条件禁止物理删除物料主档。 */
export async function deleteMaterial(_id: number): Promise<never> {
  throw new Error("MATERIAL_PHYSICAL_DELETE_FORBIDDEN");
}

/** 仅供 Vitest 隔离数据库清理夹具，部署进程无法调用。 */
export async function deleteMaterialFixture(id: number) {
  if (process.env.VITEST !== "true")
    throw new Error("MATERIAL_FIXTURE_PURGE_FORBIDDEN");
  const db = await getDb();
  if (!db) return;
  const existing = await getMaterialById(id);
  if (!existing) throw new Error("MATERIAL_NOT_FOUND");
  await db.delete(materials).where(eq(materials.id, id));
}

/**
 * 按制造商型号精确匹配物料（大小写不敏感），供图片上传接口按文件名回写。
 *
 * 精确匹配失败时会回退尝试「库内短号」写法，详见 shared/partNumberFallback.ts。
 * 背景：2026-08 将 464 条 ST 物料的 partNumber 由短号补全为完整型号，
 * 而图片上传 API 文档长期记载「库内型号不含封装后缀」，运营脚本按短号上传。
 * 若无回退，补全后全部上传都会报「型号不存在」，图片链路中断。
 */
export async function getMaterialByPartNumber(partNumber: string) {
  const db = await getDb();
  if (!db) return null;
  const columns = {
    id: materials.id,
    partNumber: materials.partNumber,
    coverImageUrl: materials.coverImageUrl,
    images: materials.images,
  };
  const result = await db
    .select(columns)
    .from(materials)
    .where(sql`UPPER(${materials.partNumber}) = UPPER(${partNumber.trim()})`)
    .limit(1);
  if (result[0]) return normalizeMaterialJson(result[0]);

  const candidates = expandShortPartNumber(partNumber);
  if (candidates.length === 0) return null;

  /**
   * 安全约束：必须【唯一命中】才采用。
   * 命中多条时宁可返回 null 让运营收到「型号不存在」去人工确认，
   * 也绝不猜测——否则可能把图片挂到另一颗真实存在的料上，造成错图。
   */
  const fallback = await db
    .select(columns)
    .from(materials)
    .where(inArray(sql`UPPER(${materials.partNumber})`, candidates))
    .limit(2);
  if (fallback.length !== 1) return null;
  if (!isPackageSuffixExpansion(partNumber, fallback[0].partNumber))
    return null;
  return normalizeMaterialJson(fallback[0]);
}

/**
 * 向物料图集追加一张图片并按需设置封面
 * - images 按 URL 去重，最多保留 9 张（超出时丢弃最旧的）
 * - asCover=true 时设为封面；asCover=false 时仅当封面为空才设
 */
export async function appendMaterialImage(
  id: number,
  image: { url: string; name?: string; asCover: boolean }
) {
  const db = await getDb();
  if (!db) throw new Error("DB_NOT_AVAILABLE");
  let sourceParts: string[] = [];
  let preparationTicket: OfficialTechnicalPreparationTicket = {};
  const committed = await db.transaction(async tx => {
    // `images` 是 JSON 数组；事务外读后覆写会在多 PM2 实例并发上传时丢失更新。
    // 锁住物料行，确保每次追加都以已提交的最新图集为基准。
    const [existing] = await tx
      .select({
        partNumber: materials.partNumber,
        images: materials.images,
        coverImageUrl: materials.coverImageUrl,
      })
      .from(materials)
      .where(eq(materials.id, id))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("MATERIAL_NOT_FOUND");

    const currentImages = decodeJsonValue<
      { url: string; key: string; name?: string }[]
    >(existing.images, []);
    const list = Array.isArray(currentImages) ? [...currentImages] : [];
    if (!list.some(item => item.url === image.url)) {
      list.push({ url: image.url, key: image.url, name: image.name });
    }
    while (list.length > 9) list.shift();
    const coverImageUrl =
      image.asCover || !existing.coverImageUrl
        ? image.url
        : existing.coverImageUrl;
    sourceParts = [existing.partNumber];
    preparationTicket = await officialTechnicalPreparation.beforeSourceMutation(sourceParts);
    await tx
      .update(materials)
      .set({ images: list, coverImageUrl })
      .where(eq(materials.id, id));
    return { coverImageUrl, imageCount: list.length };
  }).catch(async error => {
    await officialTechnicalPreparation.abortSourceMutation(preparationTicket).catch(() => {
      console.warn("[officialTechnical] source transaction rejected; pending cleanup unavailable; explicit repair required");
    });
    throw error;
  });
  await finishOfficialTechnicalSourceCommit(db, sourceParts, preparationTicket);
  return committed;
}

// ─── 商户 ─────────────────────────────────────────────────────────────────────

/**
 * 生成商户编号 `M` + 年月 + 时间戳后 6 位。
 *
 * 年月必须取北京时间：若用 `now.getFullYear()` 等本地时区方法，
 * 一旦服务器时区被误改或应用迁移到非 UTC+8 环境，
 * 跨月边界生成的编号会落到错误月份，影响按编号归档与对账。
 */
function genMerchantNo(now: Date): string {
  const parts = getBeijingDateParts(now);
  const ym = parts
    ? `${parts.year}${String(parts.month).padStart(2, "0")}`
    : "000000";
  return `M${ym}${String(Date.now()).slice(-6)}`;
}

/** 权威ERP用户集合：仅统计已开通且已绑定前台账号的不同用户ID。 */
export async function getEnabledErpPortalUserIds() {
  const db = await getDb();
  if (!db) return [] as string[];
  const rows = await db
    .selectDistinct({ portalUserId: merchants.crmOwnerPortalUserId })
    .from(merchants)
    .where(
      and(
        eq(merchants.crmStatus, "enabled"),
        sql`${merchants.crmOwnerPortalUserId} IS NOT NULL`,
        sql`TRIM(${merchants.crmOwnerPortalUserId}) <> ''`
      )
    );
  return rows
    .map(row => row.portalUserId?.trim() ?? "")
    .filter((value): value is string => value.length > 0);
}

function merchantReadScopeCondition(salesStaffCodes?: string[]) {
  if (salesStaffCodes === undefined) return undefined;
  if (salesStaffCodes.length === 0) return sql`1 = 0`;
  const staffCodes = sql.join(
    salesStaffCodes.map(code => sql`${code}`),
    sql`, `
  );
  return or(
    inArray(merchants.salesOwnerCode, salesStaffCodes),
    sql`EXISTS (
      SELECT 1 FROM merchant_sales_collaborators collaborator
       WHERE collaborator.merchantId = ${merchants.id}
         AND collaborator.staffCode IN (${staffCodes})
         AND collaborator.revokedAt IS NULL
    )`
  );
}

/** 客户端读取商户时不得获得私有对象键或可复用的历史 URL。 */
export function toMerchantReadDto(row: typeof merchants.$inferSelect) {
  const { licenseObjectKey, licenseImageUrl, ...merchant } = row;
  const {
    ciObjectKey,
    bankDocumentObjectKey,
    registrationData,
    registrationPendingData,
    ...safeMerchant
  } = merchant;
  const registeredCompanyName = safeMerchant.companyName;
  const displayCompanyName =
    effectiveHkChineseCompanyName({
      registrationRegion: safeMerchant.registrationRegion,
      registrationData,
      status: safeMerchant.status,
      crmStatus: safeMerchant.crmStatus,
    }) ?? registeredCompanyName;
  return {
    ...safeMerchant,
    // Keep the persisted English/registered value independently auditable.
    companyName: displayCompanyName,
    registeredCompanyName,
    // HK account numbers are only necessary inside the dedicated reviewer DTO.
    // Do not accidentally leak a first-submit pending account through generic detail/list fields.
    ...(safeMerchant.registrationRegion === "HK"
      ? { settlementAccount: null }
      : {}),
    hasLicenseDocument:
      Boolean(licenseObjectKey || licenseImageUrl) || Boolean(ciObjectKey),
    hasHkBrDocument:
      safeMerchant.registrationRegion === "HK" && Boolean(licenseObjectKey),
    hasHkCiDocument:
      safeMerchant.registrationRegion === "HK" && Boolean(ciObjectKey),
    hasHkBankDocument:
      safeMerchant.registrationRegion === "HK" &&
      Boolean(bankDocumentObjectKey),
    hasPendingHkRegistration:
      safeMerchant.registrationRegion === "HK" &&
      Boolean(parsePendingHkRegistration(registrationPendingData)),
  };
}

/**
 * Field-level HK detail allowlist. Pending draft information is exposed only to
 * a formal reviewer; it never includes account numbers, object keys or draft
 * JSON itself.
 */
export function toMerchantHkRegistrationDetail(
  row: typeof merchants.$inferSelect
) {
  if (row.registrationRegion !== "HK") return null;
  const effective = parseStoredHkRegistration(row.registrationData);
  if (!effective) return null;
  const data = effective.registration;
  const activeKeys = {
    BR: row.licenseObjectKey,
    CI: row.ciObjectKey,
    BANK: row.bankDocumentObjectKey,
  };
  return {
    identity: merchantRegistrationIdentity(row),
    companyName: data.companyName,
    chineseName: data.chineseName || null,
    businessNature: data.businessNature,
    legalStatus: data.legalStatus,
    brn: data.brn,
    registrationNumber: data.registrationNumber,
    brStartDate: data.brStartDate,
    brExpiryDate: data.brExpiryDate,
    ciNumber: data.ciNumber,
    establishedAt: data.establishedAt || null,
    regAddress: data.regAddress,
    bankAccountName: data.bankAccountName,
    bankName: data.bankName,
    bankAddress: data.bankAddress || null,
    documents: {
      BR: {
        available: Boolean(activeKeys.BR),
        fileName: effective.documents.BR.fileName,
      },
      CI: {
        available: Boolean(activeKeys.CI && effective.documents.CI),
        fileName: effective.documents.CI?.fileName ?? null,
      },
      BANK: {
        available: Boolean(activeKeys.BANK),
        fileName: effective.documents.BANK.fileName,
      },
    },
  };
}

/**
 * Full candidate data for a formal HK reviewer only. It intentionally exposes
 * fields needed to compare a submission (including bank number/SWIFT/code),
 * but never private object keys or raw pending JSON.
 */
export function toMerchantHkRegistrationPendingDetail(
  row: typeof merchants.$inferSelect
) {
  if (row.registrationRegion !== "HK") return null;
  const pending = parsePendingHkRegistration(row.registrationPendingData);
  if (!pending) return null;
  const data = pending.registration;
  return {
    identity: merchantRegistrationIdentity(row),
    // These are opaque optimistic-concurrency values, not document object keys.
    // A reviewer must return the exact version they inspected before any action
    // can affect this candidate.
    submissionId: pending.submissionId,
    payloadHash: pending.payloadHash,
    manualClassificationRequired:
      !pending.documentVerification ||
      Object.values(pending.documentVerification).some(
        value => value.classification === "manual-classification-required"
      ),
    documentVerification: pending.documentVerification ?? null,
    submittedAt: pending.submittedAt || null,
    companyName: data.companyName,
    chineseName: data.chineseName || null,
    businessNature: data.businessNature,
    legalStatus: data.legalStatus,
    brn: data.brn,
    registrationNumber: data.registrationNumber,
    brStartDate: data.brStartDate,
    brExpiryDate: data.brExpiryDate,
    ciNumber: data.ciNumber,
    establishedAt: data.establishedAt || null,
    regAddress: data.regAddress,
    bankAccountName: data.bankAccountName,
    bankAccountNumber: data.bankAccountNumber,
    bankName: data.bankName,
    bankAddress: data.bankAddress || null,
    swift: data.swift || null,
    bankCode: data.bankCode || null,
    companyRole: data.companyRole || null,
    salesOwner: data.salesOwner || null,
    salesOwnerCode: data.salesOwnerCode || null,
    documents: {
      BR: { available: true, fileName: pending.documents.BR.fileName },
      CI: {
        available: Boolean(
          pending.documentObjectKeys.CI && pending.documents.CI
        ),
        fileName: pending.documents.CI?.fileName ?? null,
      },
      BANK: { available: true, fileName: pending.documents.BANK.fileName },
    },
  };
}

/**
 * 商户分页列表，支持销售负责人及已批准协作者的数据范围隔离。
 *
 * ⚠️ `salesStaffCodes` 三态语义不可简化：
 *   - `undefined` → 超级管理员，不过滤
 *   - `[]`        → 无任何范围，直接返回空结果（不查库）
 *   - `[...]`     → 仅返回 salesOwnerCode 在范围内的商户
 * 若将 undefined 与 [] 混同处理，无范围的普通用户将看到全部商户，权限完全反转。
 */
export async function getMerchants(
  params: {
    status?: string;
    search?: string;
    salesOwnerCode?: string;
    createdAtPreset?: MerchantCreatedAtPreset;
    createdFrom?: string;
    createdTo?: string;
    page?: number;
    pageSize?: number;
  },
  salesStaffCodes?: string[]
) {
  const db = await getDb();
  if (!db) return { data: [], total: 0 };
  if (salesStaffCodes !== undefined && salesStaffCodes.length === 0)
    return { data: [], total: 0 };
  const { status, search, page = 1, pageSize = 20 } = params;
  const salesOwnerCode = params.salesOwnerCode?.trim().toLowerCase();
  const conditions = [];
  if (status) conditions.push(eq(merchants.status, status as any));
  if (search) {
    const keyword = `%${search}%`;
    conditions.push(
      or(
        like(merchants.companyName, keyword),
        like(merchantEffectiveHkChineseNameSql(), keyword),
        like(merchants.merchantNo, keyword)
      )!
    );
  }
  const createdAtBounds = resolveMerchantCreatedAtBounds(params);
  if (createdAtBounds) {
    conditions.push(gte(merchants.createdAt, createdAtBounds.from));
    conditions.push(lt(merchants.createdAt, createdAtBounds.to));
  }
  if (salesOwnerCode === "$unassigned") {
    // 未分配商户不属于任何销售范围，仅超级管理员可以查看。
    if (salesStaffCodes !== undefined) return { data: [], total: 0 };
    conditions.push(
      or(isNull(merchants.salesOwnerCode), eq(merchants.salesOwnerCode, ""))
    );
  } else if (salesOwnerCode) {
    // 伪造范围外工号时返回空结果，不泄露该工号是否存在或是否名下有商户。
    if (
      salesStaffCodes !== undefined &&
      !salesStaffCodes.includes(salesOwnerCode)
    ) {
      return { data: [], total: 0 };
    }
    conditions.push(eq(merchants.salesOwnerCode, salesOwnerCode));
  } else if (salesStaffCodes !== undefined) {
    conditions.push(merchantReadScopeCondition(salesStaffCodes)!);
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(merchants)
    .where(where);
  const data = await db
    .select()
    .from(merchants)
    .where(where)
    .orderBy(desc(merchants.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    data: data.map(row => ({
      ...toMerchantReadDto(row),
      canManage:
        salesStaffCodes === undefined ||
        salesStaffCodes.includes(
          row.salesOwnerCode?.trim().toLowerCase() || ""
        ),
    })),
    total: Number(count),
  };
}

/**
 * 商户页负责人筛选选项。超级管理员看到全部销售和未分配；普通账号只看到
 * 自己的数据范围，避免借筛选项枚举其他销售身份。
 */
export async function getMerchantSalesOwnerFilterOptions(
  salesStaffCodes?: string[]
) {
  const db = await getDb();
  if (!db || (salesStaffCodes !== undefined && salesStaffCodes.length === 0)) {
    return { options: [], canViewUnassigned: salesStaffCodes === undefined };
  }

  const scopeCondition =
    salesStaffCodes === undefined
      ? undefined
      : inArray(salesStaff.staffCode, salesStaffCodes);
  const conditions = and(
    scopeCondition,
    or(
      eq(salesStaff.status, "active"),
      sql`EXISTS (SELECT 1 FROM merchants m WHERE m.salesOwnerCode = ${salesStaff.staffCode})`
    )
  );
  const rows = await db
    .select({
      staffCode: salesStaff.staffCode,
      displayName: salesStaff.displayName,
      status: salesStaff.status,
    })
    .from(salesStaff)
    .where(conditions)
    .orderBy(
      sql`CASE WHEN ${salesStaff.status} = 'active' THEN 0 ELSE 1 END`,
      asc(salesStaff.sortOrder),
      asc(salesStaff.id)
    );

  return {
    options: rows.map(row => ({
      staffCode: row.staffCode,
      displayName: row.displayName,
      active: row.status === "active",
    })),
    canViewUnassigned: salesStaffCodes === undefined,
  };
}

const OWNERSHIP_QUERY_MINUTE_LIMIT = 30;
const OWNERSHIP_QUERY_DAY_LIMIT = 300;
const OWNERSHIP_REQUEST_TOKEN_TTL_MS = 10 * 60_000;

function ownershipRequestToken(
  merchantId: number,
  adminUserId: number,
  expiresAt: number
) {
  const secret =
    ENV.cookieSecret ||
    (ENV.isProduction ? "" : "development-merchant-ownership");
  if (!secret) throw new Error("JWT_SECRET 未配置，无法生成客户归属申请凭证");
  const signature = createHmac("sha256", secret)
    .update(`${merchantId}:${adminUserId}:${expiresAt}`)
    .digest("hex");
  return `${expiresAt}.${signature}`;
}

function verifyOwnershipRequestToken(
  token: string,
  merchantId: number,
  adminUserId: number
) {
  const [expiresText, signature, extra] = token.split(".");
  if (
    extra !== undefined ||
    !/^\d{13}$/.test(expiresText ?? "") ||
    !/^[0-9a-f]{64}$/.test(signature ?? "")
  ) {
    return false;
  }
  const expiresAt = Number(expiresText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt < Date.now()) return false;
  const expectedSignature = ownershipRequestToken(
    merchantId,
    adminUserId,
    expiresAt
  ).split(".")[1];
  return timingSafeEqual(
    Buffer.from(signature, "hex"),
    Buffer.from(expectedSignature, "hex")
  );
}

function ownershipQueryKind(query: string) {
  const compact = query.replace(/\s+/g, "").toUpperCase();
  if (/^M\d{6,}$/.test(compact)) return "merchant_no";
  if (/^[0-9A-Z]{18}$/.test(compact)) return "credit_code";
  if (/^1\d{10}$/.test(compact)) return "phone";
  return "company_or_contact";
}

function escapeLike(value: string) {
  return value.replace(/[!%_]/g, match => `!${match}`);
}

/**
 * 跨销售范围客户归属查重。返回值刻意限制为公司、归属和更新时间；
 * 不返回客户电话、邮箱、营业执照或经营资料，避免借查询枚举客户库。
 */
export async function searchMerchantOwnership(input: {
  query?: string;
  messageThreadId?: number;
  adminUserId: number;
  localAdminUserId?: number;
  salesStaffCodes?: string[];
  ipAddress?: string | null;
}) {
  const db = await getDb();
  if (!db) return { results: [] };
  return db.transaction(async tx => {
    if (input.localAdminUserId !== undefined) {
      const [rateLimitAdmin] = await tx
        .select({ id: adminUsers.id })
        .from(adminUsers)
        .where(eq(adminUsers.id, input.localAdminUserId))
        .limit(1)
        .for("update");
      if (!rateLimitAdmin) throw new Error("OWNERSHIP_QUERY_USER_NOT_FOUND");
    } else {
      const [rateLimitUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, input.adminUserId))
        .limit(1)
        .for("update");
      if (!rateLimitUser) throw new Error("OWNERSHIP_QUERY_USER_NOT_FOUND");
    }

    let portalUserId: string | null = null;
    let messagePhone: string | null = null;
    if (input.messageThreadId !== undefined) {
      const [thread] = await tx
        .select({
          threadType: messageThreads.threadType,
          subject: messageThreads.subject,
          portalUserId: messageThreads.portalUserId,
          contactPhone: messageThreads.contactPhone,
        })
        .from(messageThreads)
        .where(eq(messageThreads.id, input.messageThreadId))
        .limit(1);
      if (!thread) throw new Error("OWNERSHIP_MESSAGE_THREAD_NOT_FOUND");
      if (resolvePortalMessageThreadType(thread) !== "onboarding") {
        throw new Error("OWNERSHIP_LOOKUP_REQUIRES_ONBOARDING_THREAD");
      }
      portalUserId = normalizePortalUserId(thread.portalUserId);
      messagePhone = thread.contactPhone?.trim() || null;
      if (!portalUserId && !messagePhone) {
        throw new Error("OWNERSHIP_MESSAGE_HAS_NO_LOOKUP_EVIDENCE");
      }
    }

    const query = messagePhone ?? input.query?.trim() ?? portalUserId ?? "";
    if (input.messageThreadId === undefined && query.length < 2) {
      throw new Error("OWNERSHIP_QUERY_TOO_SHORT");
    }
    const compact = query.replace(/\s+/g, "").toUpperCase();
    const now = new Date();
    const minuteAgo = new Date(now.getTime() - 60_000);
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60_000);
    const [usage] = await tx
      .select({
        minuteCount: sql<number>`SUM(CASE WHEN ${merchantOwnershipQueryAudits.createdAt} >= ${minuteAgo} THEN 1 ELSE 0 END)`,
        dayCount: sql<number>`COUNT(*)`,
      })
      .from(merchantOwnershipQueryAudits)
      .where(
        and(
          eq(merchantOwnershipQueryAudits.adminUserId, input.adminUserId),
          gte(merchantOwnershipQueryAudits.createdAt, dayAgo)
        )
      );
    if (
      Number(usage?.minuteCount ?? 0) >= OWNERSHIP_QUERY_MINUTE_LIMIT ||
      Number(usage?.dayCount ?? 0) >= OWNERSHIP_QUERY_DAY_LIMIT
    ) {
      throw new Error("OWNERSHIP_QUERY_RATE_LIMITED");
    }

    const kind =
      input.messageThreadId !== undefined
        ? "message_thread"
        : ownershipQueryKind(query);
    const pattern = `%${escapeLike(query)}%`;
    const compactPattern = `%${escapeLike(compact)}%`;
    const queryKind = ownershipQueryKind(query);
    const queryConditions =
      queryKind === "merchant_no"
        ? [eq(merchants.merchantNo, compact)]
        : queryKind === "credit_code"
          ? [
              sql`UPPER(REPLACE(${merchants.businessLicense}, ' ', '')) = ${compact}`,
            ]
          : queryKind === "phone"
            ? [eq(merchants.contactPhone, compact)]
            : [
                sql`${merchants.companyName} LIKE ${pattern} ESCAPE '!'`,
                sql`${merchants.contactName} LIKE ${pattern} ESCAPE '!'`,
                sql`${merchants.merchantNo} LIKE ${compactPattern} ESCAPE '!'`,
              ];
    const matchPriority = sql`CASE
    WHEN ${merchants.merchantNo} = ${compact} THEN 0
    WHEN UPPER(REPLACE(${merchants.businessLicense}, ' ', '')) = ${compact} THEN 0
    WHEN ${merchants.contactPhone} = ${compact} THEN 0
    WHEN ${merchants.companyName} = ${query} THEN 1
    ELSE 2
  END`;
    const scopeExpression =
      input.salesStaffCodes === undefined
        ? sql<number>`1`
        : input.salesStaffCodes.length === 0
          ? sql<number>`0`
          : sql<number>`CASE WHEN ${merchantReadScopeCondition(input.salesStaffCodes)} THEN 1 ELSE 0 END`;

    const selectRows = (condition: SQL<unknown>, priority: SQL<unknown>) =>
      tx
        .select({
          id: merchants.id,
          companyName: merchants.companyName,
          status: merchants.status,
          salesOwner: merchants.salesOwner,
          salesOwnerCode: merchants.salesOwnerCode,
          updatedAt: merchants.updatedAt,
          ownerEmail: adminUsers.email,
          ownerPhone: adminUsers.phone,
          inScope: scopeExpression,
        })
        .from(merchants)
        .leftJoin(
          salesStaff,
          eq(salesStaff.staffCode, merchants.salesOwnerCode)
        )
        .leftJoin(adminUsers, eq(adminUsers.id, salesStaff.adminUserId))
        .where(condition)
        .orderBy(priority, desc(merchants.updatedAt))
        .limit(10);

    let rows;
    if (input.messageThreadId !== undefined) {
      rows = portalUserId
        ? await selectRows(
            eq(merchants.crmOwnerPortalUserId, portalUserId),
            sql`0`
          )
        : [];
      if (rows.length === 0 && messagePhone) {
        rows = await selectRows(eq(merchants.contactPhone, compact), sql`0`);
      }
    } else {
      const condition = or(...queryConditions);
      if (!condition) throw new Error("OWNERSHIP_QUERY_TOO_SHORT");
      rows = await selectRows(condition, matchPriority);
    }

    await tx.insert(merchantOwnershipQueryAudits).values({
      adminUserId: input.adminUserId,
      queryHash: createHash("sha256")
        .update(
          input.messageThreadId !== undefined
            ? `thread:${input.messageThreadId}:${portalUserId ?? ""}:${compact}`
            : compact
        )
        .digest("hex"),
      queryKind: kind,
      resultCount: rows.length,
      ipAddress: input.ipAddress ?? null,
    });

    const requestTokenExpiresAt = Date.now() + OWNERSHIP_REQUEST_TOKEN_TTL_MS;

    return {
      results: rows.map(row => ({
        id: row.id,
        companyName: row.companyName,
        status: row.status,
        ownerName: row.salesOwner?.trim() || null,
        ownerCode: row.salesOwnerCode?.trim().toLowerCase() || null,
        ownerEmail: row.ownerEmail?.trim() || null,
        ownerPhone: row.ownerPhone?.trim() || null,
        updatedAt: row.updatedAt,
        inScope: Number(row.inScope) === 1,
        requestToken: ownershipRequestToken(
          row.id,
          input.adminUserId,
          requestTokenExpiresAt
        ),
      })),
    };
  });
}

export async function createMerchantOwnershipRequest(input: {
  merchantId: number;
  requestType: "claim" | "collaborate" | "transfer";
  requesterAdminUserId: number;
  requesterName: string;
  reason: string;
  verificationToken: string;
  actor?: MaterialAuditActor;
}) {
  if (
    !verifyOwnershipRequestToken(
      input.verificationToken,
      input.merchantId,
      input.requesterAdminUserId
    )
  ) {
    throw new Error("OWNERSHIP_LOOKUP_REQUIRED");
  }
  const db = await getDb();
  if (!db) throw new Error("数据库不可用");
  return db.transaction(async tx => {
    const [staff] = await tx
      .select()
      .from(salesStaff)
      .where(
        and(
          eq(salesStaff.adminUserId, input.requesterAdminUserId),
          eq(salesStaff.status, "active")
        )
      )
      .limit(1);
    if (!staff) throw new Error("REQUESTER_HAS_NO_ACTIVE_SALES_IDENTITY");
    const [merchant] = await tx
      .select()
      .from(merchants)
      .where(eq(merchants.id, input.merchantId))
      .limit(1)
      .for("update");
    if (!merchant) throw new Error("MERCHANT_NOT_FOUND");
    const ownerCode = merchant.salesOwnerCode?.trim().toLowerCase() || null;
    if (ownerCode === staff.staffCode) throw new Error("ALREADY_OWNER");
    if (input.requestType === "claim" && ownerCode)
      throw new Error("MERCHANT_ALREADY_ASSIGNED");
    if (input.requestType !== "claim" && !ownerCode)
      throw new Error("MERCHANT_UNASSIGNED");
    if (input.requestType === "collaborate") {
      const [existingCollaborator] = await tx
        .select({ id: merchantSalesCollaborators.id })
        .from(merchantSalesCollaborators)
        .where(
          and(
            eq(merchantSalesCollaborators.merchantId, merchant.id),
            eq(merchantSalesCollaborators.staffCode, staff.staffCode),
            isNull(merchantSalesCollaborators.revokedAt)
          )
        )
        .limit(1);
      if (existingCollaborator) throw new Error("ALREADY_COLLABORATOR");
    }
    const [pending] = await tx
      .select({ id: merchantOwnershipRequests.id })
      .from(merchantOwnershipRequests)
      .where(
        and(
          eq(merchantOwnershipRequests.merchantId, merchant.id),
          eq(
            merchantOwnershipRequests.requesterAdminUserId,
            input.requesterAdminUserId
          ),
          eq(merchantOwnershipRequests.status, "pending")
        )
      )
      .limit(1);
    if (pending)
      return {
        success: true as const,
        idempotent: true as const,
        requestId: pending.id,
      };

    const result = await tx.insert(merchantOwnershipRequests).values({
      merchantId: merchant.id,
      requestType: input.requestType,
      requesterAdminUserId: input.requesterAdminUserId,
      requesterStaffCode: staff.staffCode,
      requesterName: input.requesterName,
      expectedOwnerCode: ownerCode,
      reason: input.reason.trim(),
    });
    const requestId = Number(result[0].insertId);
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? input.requesterAdminUserId,
      operatorName: input.actor?.operatorName ?? input.requesterName,
      operatorRole: input.actor?.operatorRole ?? null,
      action: `merchant.ownership-request.${input.requestType}`,
      module: "merchants",
      targetType: "merchant_ownership_request",
      targetId: String(requestId),
      afterValue: {
        merchantId: merchant.id,
        expectedOwnerCode: ownerCode,
        requesterStaffCode: staff.staffCode,
      },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      result: "success",
    });
    return { success: true as const, idempotent: false as const, requestId };
  });
}

export async function listMerchantOwnershipRequests(input: {
  requesterAdminUserId?: number;
  status?: "pending" | "approved" | "rejected" | "cancelled";
  limit?: number;
}) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [];
  if (input.requesterAdminUserId !== undefined) {
    conditions.push(
      eq(
        merchantOwnershipRequests.requesterAdminUserId,
        input.requesterAdminUserId
      )
    );
  }
  if (input.status)
    conditions.push(eq(merchantOwnershipRequests.status, input.status));
  return db
    .select({
      id: merchantOwnershipRequests.id,
      merchantId: merchantOwnershipRequests.merchantId,
      companyName: merchants.companyName,
      requestType: merchantOwnershipRequests.requestType,
      requesterName: merchantOwnershipRequests.requesterName,
      requesterStaffCode: merchantOwnershipRequests.requesterStaffCode,
      status: merchantOwnershipRequests.status,
      reason: merchantOwnershipRequests.reason,
      ownerName: merchants.salesOwner,
      ownerCode: merchants.salesOwnerCode,
      reviewNote: merchantOwnershipRequests.reviewNote,
      createdAt: merchantOwnershipRequests.createdAt,
      reviewedAt: merchantOwnershipRequests.reviewedAt,
    })
    .from(merchantOwnershipRequests)
    .innerJoin(
      merchants,
      eq(merchants.id, merchantOwnershipRequests.merchantId)
    )
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(merchantOwnershipRequests.createdAt))
    .limit(Math.min(input.limit ?? 50, 100));
}

export async function reviewMerchantOwnershipRequest(input: {
  requestId: number;
  decision: "approved" | "rejected";
  reviewNote?: string | null;
  reviewerAdminUserId: number;
  reviewerName: string;
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("数据库不可用");
  return db.transaction(async tx => {
    const [request] = await tx
      .select()
      .from(merchantOwnershipRequests)
      .where(eq(merchantOwnershipRequests.id, input.requestId))
      .limit(1)
      .for("update");
    if (!request) throw new Error("OWNERSHIP_REQUEST_NOT_FOUND");
    if (request.status !== "pending")
      throw new Error("OWNERSHIP_REQUEST_ALREADY_REVIEWED");
    const [merchant] = await tx
      .select()
      .from(merchants)
      .where(eq(merchants.id, request.merchantId))
      .limit(1)
      .for("update");
    if (!merchant) throw new Error("MERCHANT_NOT_FOUND");
    const currentOwnerCode =
      merchant.salesOwnerCode?.trim().toLowerCase() || null;

    if (
      input.decision === "approved" &&
      currentOwnerCode !== (request.expectedOwnerCode || null)
    ) {
      throw new Error("SALES_OWNER_CHANGED");
    }
    let platformCompanyId: number | null = null;
    if (input.decision === "approved") {
      if (request.requestType === "collaborate") {
        await tx
          .insert(merchantSalesCollaborators)
          .values({
            merchantId: merchant.id,
            staffCode: request.requesterStaffCode,
            grantedByAdminUserId: input.reviewerAdminUserId,
            sourceRequestId: request.id,
            revokedAt: null,
          })
          .onDuplicateKeyUpdate({
            set: {
              grantedByAdminUserId: input.reviewerAdminUserId,
              sourceRequestId: request.id,
              revokedAt: null,
            },
          });
      } else {
        const [staff] = await tx
          .select()
          .from(salesStaff)
          .where(
            and(
              eq(salesStaff.staffCode, request.requesterStaffCode),
              eq(salesStaff.status, "active")
            )
          )
          .limit(1);
        if (!staff) throw new Error("INVALID_SALES_STAFF_CODE");
        await tx
          .update(merchants)
          .set({
            salesOwner: staff.displayName,
            salesOwnerCode: staff.staffCode,
          })
          .where(eq(merchants.id, merchant.id));
        const identity = merchantRegistrationIdentity(merchant);
        if (!identity) throw new Error("PLATFORM_COMPANY_NOT_FOUND");
        const platformIdentityWhere =
          merchant.registrationRegion === "HK"
            ? sql`registrationRegion = 'HK' AND registrationIdentifier = ${identity}`
            : sql`registrationRegion = 'CN' AND UPPER(REPLACE(creditCode, ' ', '')) = ${normalizeCreditCode(merchant.businessLicense || "")}`;
        const platformResult = (await tx.execute(sql`
          SELECT id
            FROM ${sql.raw(PLATFORM_DB)}.companies
           WHERE ${platformIdentityWhere}
           LIMIT 2
           FOR UPDATE
        `)) as unknown as [{ id: number }[], unknown];
        if (platformResult[0].length === 0)
          throw new Error("PLATFORM_COMPANY_NOT_FOUND");
        if (platformResult[0].length > 1)
          throw new Error("PLATFORM_COMPANY_DUPLICATE");
        platformCompanyId = Number(platformResult[0][0].id);
        await tx.execute(sql`
          UPDATE ${sql.raw(PLATFORM_DB)}.companies
             SET salesOwner = ${staff.displayName}, salesOwnerCode = ${staff.staffCode}
           WHERE id = ${platformCompanyId}
        `);
      }
    }

    await tx
      .update(merchantOwnershipRequests)
      .set({
        status: input.decision,
        reviewerAdminUserId: input.reviewerAdminUserId,
        reviewerName: input.reviewerName,
        reviewNote: input.reviewNote?.trim() || null,
        reviewedAt: new Date(),
      })
      .where(eq(merchantOwnershipRequests.id, request.id));
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? input.reviewerAdminUserId,
      operatorName: input.actor?.operatorName ?? input.reviewerName,
      operatorRole: input.actor?.operatorRole ?? "super_admin",
      action: `merchant.ownership-request.${input.decision}`,
      module: "merchants",
      targetType: "merchant_ownership_request",
      targetId: String(request.id),
      beforeValue: { status: request.status, ownerCode: currentOwnerCode },
      afterValue: {
        status: input.decision,
        requestType: request.requestType,
        requesterStaffCode: request.requesterStaffCode,
        platformCompanyId,
      },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      result: "success",
      note: input.reviewNote?.trim() || null,
    });
    return { success: true as const };
  });
}
/** 按 ID 取商户；负责人和已批准协作者均可只读查看。 */
export async function getMerchantById(id: number, salesStaffCodes?: string[]) {
  const db = await getDb();
  if (!db) return null;
  if (salesStaffCodes !== undefined && salesStaffCodes.length === 0)
    return null;
  const conditions = [eq(merchants.id, id)];
  if (salesStaffCodes !== undefined)
    conditions.push(merchantReadScopeCondition(salesStaffCodes)!);
  const result = await db
    .select()
    .from(merchants)
    .where(and(...conditions))
    .limit(1);
  return result[0] ?? null;
}

/**
 * Workbench-only tenant lookup. Its caller has already checked the exact
 * source-controlled/configured allowlist. Do not add native admin sales-owner
 * or collaborator predicates here: those scopes remain for native admin routes
 * and would incorrectly block a bound staff member's original front enterprise.
 */
export async function getBusinessWorkbenchMerchantById(
  id: number,
): Promise<typeof merchants.$inferSelect | null> {
  const db = await getDb();
  if (!db) return null;
  const [merchant] = await db
    .select()
    .from(merchants)
    .where(eq(merchants.id, id))
    .limit(1);
  return merchant ?? null;
}

/** Exact allowlist list query, deliberately separate from getMerchants native scope semantics. */
export async function getBusinessWorkbenchMerchants(
  params: { page?: number; pageSize?: number; search?: string },
  merchantIds: readonly number[],
) {
  const db = await getDb();
  if (!db || merchantIds.length === 0) {
    return { data: [] as Array<typeof merchants.$inferSelect>, total: 0 };
  }
  const { page = 1, pageSize = 20, search } = params;
  const conditions = [inArray(merchants.id, [...merchantIds])];
  if (search) {
    const keyword = `%${search}%`;
    conditions.push(or(
      like(merchants.companyName, keyword),
      like(merchantEffectiveHkChineseNameSql(), keyword),
      like(merchants.merchantNo, keyword),
    )!);
  }
  const where = and(...conditions);
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(merchants)
    .where(where);
  const data = await db
    .select()
    .from(merchants)
    .where(where)
    .orderBy(desc(merchants.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { data, total: Number(count) };
}

/** 写操作只认正式负责人范围，协作者不得审核、开通 ERP 或向客户发信。 */
export async function getOwnedMerchantById(
  id: number,
  salesStaffCodes?: string[]
) {
  const db = await getDb();
  if (!db) return null;
  if (salesStaffCodes !== undefined && salesStaffCodes.length === 0)
    return null;
  const conditions = [eq(merchants.id, id)];
  if (salesStaffCodes !== undefined)
    conditions.push(inArray(merchants.salesOwnerCode, salesStaffCodes));
  const result = await db
    .select()
    .from(merchants)
    .where(and(...conditions))
    .limit(1);
  return result[0] ?? null;
}

type MerchantLicenseSource = {
  objectKey: string | null;
  legacyUrl: string | null;
  fileName: string | null;
};

/**
 * 通过商户已绑定的前台账号和统一社会信用代码读取私有执照稳定键。
 * 对象键仅在服务端流转，绝不返回列表或详情客户端。
 */
export async function getMerchantLicenseSource(
  merchant: Pick<
    typeof merchants.$inferSelect,
    | "registrationRegion"
    | "businessLicense"
    | "crmOwnerPortalUserId"
    | "licenseObjectKey"
    | "licenseImageUrl"
  >
): Promise<MerchantLicenseSource | null> {
  // HK BR/CI/BANK documents are separately stored and must only pass through getMerchantHkDocumentSource.
  if (merchant.registrationRegion === "HK") return null;
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const creditCode = merchant.businessLicense?.trim().toUpperCase() || "";
  if (!creditCode) return null;
  const portalUserId = merchant.crmOwnerPortalUserId?.trim() || null;
  try {
    const result = (await db.execute(sql`
      SELECT licenseObjectKey, licenseUrl, licenseFileName
        FROM ${sql.raw(PLATFORM_DB)}.companies
       WHERE UPPER(REPLACE(creditCode, ' ', '')) = ${creditCode.replace(/\s+/g, "")}
         ${portalUserId ? sql`AND CAST(userId AS CHAR) = ${portalUserId}` : sql``}
       LIMIT 2
    `)) as unknown as [
      Array<{
        licenseObjectKey: string | null;
        licenseUrl: string | null;
        licenseFileName: string | null;
      }>,
      unknown,
    ];
    const rows = result[0] ?? [];
    if (rows.length > 1) throw new Error("PLATFORM_COMPANY_DUPLICATE");
    const company = rows[0];
    if (portalUserId && !company) throw new Error("PLATFORM_COMPANY_NOT_FOUND");
    const objectKey =
      company?.licenseObjectKey?.trim() ||
      (!portalUserId ? merchant.licenseObjectKey?.trim() : "") ||
      null;
    const legacyUrl = objectKey
      ? null
      : company?.licenseUrl?.trim() ||
        (!portalUserId ? merchant.licenseImageUrl?.trim() : "") ||
        null;
    return objectKey || legacyUrl
      ? {
          objectKey,
          legacyUrl,
          fileName: company?.licenseFileName?.trim() || null,
        }
      : null;
  } catch (error) {
    if (
      error instanceof Error &&
      ["PLATFORM_COMPANY_DUPLICATE", "PLATFORM_COMPANY_NOT_FOUND"].includes(
        error.message
      )
    )
      throw error;
    console.error("[merchant.license] 跨库读取营业执照失败", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    throw new Error("PLATFORM_LICENSE_LOOKUP_FAILED");
  }
}

/** 记录敏感营业执照的成功查看，不记录对象键或签名 URL。 */
export async function recordMerchantLicenseView(
  merchantId: number,
  source: "private_object" | "legacy_url",
  actor: MaterialAuditActor = {}
) {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  await db.insert(auditLogs).values({
    operatorId: actor.operatorId ?? null,
    operatorName: actor.operatorName ?? "system",
    operatorRole: actor.operatorRole ?? "system",
    action: "merchant.license.view",
    module: "merchants",
    targetType: "merchant",
    targetId: String(merchantId),
    beforeValue: null,
    afterValue: { source },
    ipAddress: actor.ipAddress ?? null,
    userAgent: actor.userAgent ?? null,
    result: "success",
    note: "授权查看营业执照",
  });
}

/**
 * Record a successful BFF tenant-context resolution without persisting the
 * credit code, portal owner, service key, or any returned business data.
 * Domain mutations retain their own transactional audits in the portal service.
 */
export async function recordBusinessContextAccess(
  merchantId: number,
  actor: BusinessStaffBindingActor,
  linearization?: {
    requestId: string;
    bindingVersion: number;
    scopeVersion: number;
  },
) {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const verifiedActor = bindingActor(actor);
  if (linearization && (
    !/^[A-Za-z0-9_-]{8,64}$/.test(linearization.requestId)
    || !Number.isSafeInteger(linearization.bindingVersion)
    || linearization.bindingVersion <= 0
    || !Number.isSafeInteger(linearization.scopeVersion)
    || linearization.scopeVersion <= 0
  )) {
    throw new Error("BUSINESS_CONTEXT_AUDIT_INPUT_INVALID");
  }
  await db.insert(auditLogs).values({
    operatorId: verifiedActor.operatorId,
    operatorName: verifiedActor.operatorName,
    operatorRole: verifiedActor.operatorRole,
    action: "business.context.view",
    module: "business_bff",
    targetType: "merchant",
    targetId: String(merchantId),
    beforeValue: null,
    afterValue: {
      resolved: true,
      requestId: linearization?.requestId ?? null,
      bindingVersion: linearization?.bindingVersion ?? null,
      scopeVersion: linearization?.scopeVersion ?? null,
      authorizationFence: linearization ? "held" : "legacy",
    },
    ipAddress: verifiedActor.ipAddress,
    userAgent: verifiedActor.userAgent,
    result: "success",
    note: "后台工作人员查看已授权业务上下文",
  });
}

export type BusinessStaffBindingActor = {
  operatorId: number;
  operatorName: string;
  operatorRole: string;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export type ActiveBusinessStaffBinding = {
  id: number;
  adminUserId: number;
  frontUserId: number;
  bindingVersion: number;
};

function bindingActor(actor: BusinessStaffBindingActor) {
  if (!Number.isSafeInteger(actor.operatorId) || actor.operatorId <= 0) {
    throw new Error("BUSINESS_BINDING_ACTOR_REQUIRED");
  }
  return {
    operatorId: actor.operatorId,
    operatorName: actor.operatorName.trim().slice(0, 128) || "unknown",
    operatorRole: actor.operatorRole.trim().slice(0, 64) || "unknown",
    ipAddress: actor.ipAddress ?? null,
    userAgent: actor.userAgent ?? null,
  };
}

function bindingAuditPayload(input: {
  adminUserId: number;
  frontUserId: number | null;
  expectedVersion: number;
  resultingVersion: number;
  requestId: string;
  action: "bound" | "rebound" | "revoked" | "unchanged";
  actor: BusinessStaffBindingActor;
}) {
  const actor = bindingActor(input.actor);
  return {
    adminUserId: input.adminUserId,
    frontUserId: input.frontUserId,
    action: input.action,
    expectedVersion: input.expectedVersion,
    resultingVersion: input.resultingVersion,
    requestId: input.requestId,
    operatorAdminUserId: actor.operatorId,
    operatorName: actor.operatorName,
    operatorRole: actor.operatorRole,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  };
}

function assertBusinessBindingRequest(input: {
  adminUserId: number;
  expectedVersion: number;
  requestId: string;
}) {
  if (!Number.isSafeInteger(input.adminUserId) || input.adminUserId <= 0) {
    throw new Error("BUSINESS_BINDING_ADMIN_INVALID");
  }
  if (
    !Number.isSafeInteger(input.expectedVersion) ||
    input.expectedVersion < 0
  ) {
    throw new Error("BUSINESS_BINDING_VERSION_INVALID");
  }
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(input.requestId)) {
    throw new Error("BUSINESS_BINDING_REQUEST_ID_INVALID");
  }
}

/** Return only a current active mapping. Revoked history is deliberately not usable as a principal. */
export async function getActiveBusinessStaffBinding(
  adminUserId: number
): Promise<ActiveBusinessStaffBinding | null> {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const [row] = await db
    .select({
      id: adminBusinessStaffBindings.id,
      adminUserId: adminBusinessStaffBindings.adminUserId,
      frontUserId: adminBusinessStaffBindings.frontUserId,
      bindingVersion: adminBusinessStaffBindings.bindingVersion,
    })
    .from(adminBusinessStaffBindings)
    .where(
      and(
        eq(adminBusinessStaffBindings.adminUserId, adminUserId),
        eq(adminBusinessStaffBindings.status, "active"),
        isNotNull(adminBusinessStaffBindings.frontUserId)
      )
    )
    .limit(1);
  const frontUserId = row?.frontUserId;
  if (
    !row ||
    typeof frontUserId !== "number" ||
    !Number.isSafeInteger(frontUserId) ||
    frontUserId <= 0
  )
    return null;
  return {
    id: row.id,
    adminUserId: row.adminUserId,
    frontUserId,
    bindingVersion: row.bindingVersion,
  };
}

type BusinessStaffBindingMutation = {
  bindingId: number;
  adminUserId: number;
  frontUserId: number | null;
  status: "active" | "revoked";
  bindingVersion: number;
  action: "bound" | "rebound" | "revoked" | "unchanged";
  idempotent: boolean;
};

function mysqlDuplicateKeyMessage(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const duplicate =
    ("code" in error && error.code === "ER_DUP_ENTRY") ||
    ("errno" in error && error.errno === 1062);
  if (duplicate) {
    if ("sqlMessage" in error && typeof error.sqlMessage === "string")
      return error.sqlMessage;
    if ("message" in error && typeof error.message === "string")
      return error.message;
    return "";
  }
  return "cause" in error ? mysqlDuplicateKeyMessage(error.cause) : null;
}

function mysqlErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  if ("code" in error && typeof error.code === "string") return error.code;
  return "cause" in error ? mysqlErrorCode(error.cause) : null;
}

function rethrowBusinessBindingUniqueConflict(error: unknown): never {
  // Two first-time bindings for the same front user can contend on the unique
  // index's absent-key gap. InnoDB rolls one transaction back with a deadlock
  // before the winner commits; no loser mutation exists, so surface the same
  // non-enumerating one-to-one conflict rather than leaking a driver error.
  if (mysqlErrorCode(error) === "ER_LOCK_DEADLOCK") {
    throw new Error("BUSINESS_BINDING_FRONT_USER_ALREADY_BOUND");
  }
  const message = mysqlDuplicateKeyMessage(error);
  if (message?.includes("admin_business_staff_binding_audits_request_unique")) {
    throw new Error("BUSINESS_BINDING_REQUEST_ID_REUSED");
  }
  if (message?.includes("admin_business_staff_bindings_front_user_unique")) {
    throw new Error("BUSINESS_BINDING_FRONT_USER_ALREADY_BOUND");
  }
  throw error;
}

/**
 * Establish or replace a current mapping only after the BFF has independently
 * confirmed the candidate through the platform's service-key-only endpoint.
 */
export async function bindBusinessStaffPrincipal(input: {
  adminUserId: number;
  frontUserId: number;
  expectedVersion: number;
  requestId: string;
  actor: BusinessStaffBindingActor;
}): Promise<BusinessStaffBindingMutation> {
  assertBusinessBindingRequest(input);
  if (!Number.isSafeInteger(input.frontUserId) || input.frontUserId <= 0) {
    throw new Error("BUSINESS_BINDING_FRONT_USER_INVALID");
  }
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const actor = bindingActor(input.actor);
  try {
    return await withBusinessAuthorizationFence({ adminUserId: input.adminUserId }, () => db.transaction(async tx => {
      // Lock the actual target account first; this serializes all changes to one admin principal.
      const [targetAccount] = await tx
        .select({ id: adminUsers.id, status: adminUsers.status })
        .from(adminUsers)
        .where(eq(adminUsers.id, input.adminUserId))
        .limit(1)
        .for("update");
      if (!targetAccount) throw new Error("BUSINESS_BINDING_ADMIN_NOT_FOUND");
      const archived = await tx.select({ id: adminStaffArchives.id }).from(adminStaffArchives)
        .where(eq(adminStaffArchives.adminUserId, input.adminUserId)).limit(1).for("update");
      if (archived.length) throw new Error("ADMIN_USER_ARCHIVED");
      if (targetAccount.status !== "active")
        throw new Error("BUSINESS_BINDING_ADMIN_INACTIVE");

      const [replayed] = await tx
        .select()
        .from(adminBusinessStaffBindingAudits)
        .where(eq(adminBusinessStaffBindingAudits.requestId, input.requestId))
        .limit(1)
        .for("update");
      if (replayed) {
        const samePayload =
          replayed.adminUserId === input.adminUserId &&
          replayed.frontUserId === input.frontUserId &&
          replayed.expectedVersion === input.expectedVersion &&
          replayed.action !== "revoked";
        if (!samePayload) throw new Error("BUSINESS_BINDING_REQUEST_ID_REUSED");
        return {
          bindingId: replayed.bindingId,
          adminUserId: replayed.adminUserId,
          frontUserId: replayed.frontUserId,
          status:
            replayed.action === "unchanged" ||
            replayed.action === "bound" ||
            replayed.action === "rebound"
              ? "active"
              : "revoked",
          bindingVersion: replayed.resultingVersion,
          action: replayed.action,
          idempotent: true,
        };
      }

      const [current] = await tx
        .select()
        .from(adminBusinessStaffBindings)
        .where(eq(adminBusinessStaffBindings.adminUserId, input.adminUserId))
        .limit(1)
        .for("update");
      const currentVersion = current?.bindingVersion ?? 0;
      if (input.expectedVersion !== currentVersion)
        throw new Error("BUSINESS_BINDING_VERSION_CONFLICT");

      const [occupied] = await tx
        .select({
          id: adminBusinessStaffBindings.id,
          adminUserId: adminBusinessStaffBindings.adminUserId,
        })
        .from(adminBusinessStaffBindings)
        .where(
          and(
            eq(adminBusinessStaffBindings.frontUserId, input.frontUserId),
            eq(adminBusinessStaffBindings.status, "active")
          )
        )
        .limit(1)
        .for("update");
      if (occupied && occupied.adminUserId !== input.adminUserId) {
        throw new Error("BUSINESS_BINDING_FRONT_USER_ALREADY_BOUND");
      }

      let bindingId: number;
      let resultingVersion: number;
      let action: BusinessStaffBindingMutation["action"];
      if (!current) {
        const [inserted] = await tx
          .insert(adminBusinessStaffBindings)
          .values({
            adminUserId: input.adminUserId,
            frontUserId: input.frontUserId,
            status: "active",
            bindingVersion: 1,
            createdByAdminUserId: actor.operatorId,
            updatedByAdminUserId: actor.operatorId,
            revokedByAdminUserId: null,
            revokedAt: null,
          })
          .$returningId();
        if (
          !inserted ||
          !Number.isSafeInteger(inserted.id) ||
          inserted.id <= 0
        ) {
          throw new Error("BUSINESS_BINDING_CREATE_FAILED");
        }
        bindingId = inserted.id;
        resultingVersion = 1;
        action = "bound";
      } else if (
        current.status === "active" &&
        current.frontUserId === input.frontUserId
      ) {
        bindingId = current.id;
        resultingVersion = current.bindingVersion;
        action = "unchanged";
      } else {
        bindingId = current.id;
        resultingVersion = current.bindingVersion + 1;
        action = current.status === "active" ? "rebound" : "bound";
        await tx
          .update(adminBusinessStaffBindings)
          .set({
            frontUserId: input.frontUserId,
            status: "active",
            bindingVersion: resultingVersion,
            updatedByAdminUserId: actor.operatorId,
            revokedByAdminUserId: null,
            revokedAt: null,
          })
          .where(
            and(
              eq(adminBusinessStaffBindings.id, bindingId),
              eq(
                adminBusinessStaffBindings.bindingVersion,
                current.bindingVersion
              )
            )
          );
      }

      await tx.insert(adminBusinessStaffBindingAudits).values({
        bindingId,
        ...bindingAuditPayload({
          adminUserId: input.adminUserId,
          frontUserId: input.frontUserId,
          expectedVersion: input.expectedVersion,
          resultingVersion,
          requestId: input.requestId,
          action,
          actor,
        }),
      });
      await tx.insert(auditLogs).values({
        operatorId: actor.operatorId,
        operatorName: actor.operatorName,
        operatorRole: actor.operatorRole,
        action: `business.staff-binding.${action}`,
        module: "business_bff",
        targetType: "admin_user",
        targetId: String(input.adminUserId),
        beforeValue: current
          ? {
              frontUserId: current.frontUserId,
              status: current.status,
              bindingVersion: current.bindingVersion,
            }
          : null,
        afterValue: {
          frontUserId: input.frontUserId,
          status: "active",
          bindingVersion: resultingVersion,
          requestId: input.requestId,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        result: "success",
        note: "后台账号绑定真实前台业务员工主体",
      });
      return {
        bindingId,
        adminUserId: input.adminUserId,
        frontUserId: input.frontUserId,
        status: "active",
        bindingVersion: resultingVersion,
        action,
        idempotent: action === "unchanged",
      };
    }));
  } catch (error) {
    return rethrowBusinessBindingUniqueConflict(error);
  }
}

export async function revokeBusinessStaffPrincipal(input: {
  adminUserId: number;
  expectedVersion: number;
  requestId: string;
  actor: BusinessStaffBindingActor;
}): Promise<BusinessStaffBindingMutation> {
  assertBusinessBindingRequest(input);
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const actor = bindingActor(input.actor);
  try {
    return await withBusinessAuthorizationFence({ adminUserId: input.adminUserId }, () => db.transaction(async tx => {
      const [targetAccount] = await tx
        .select({ id: adminUsers.id })
        .from(adminUsers)
        .where(eq(adminUsers.id, input.adminUserId))
        .limit(1)
        .for("update");
      if (!targetAccount) throw new Error("BUSINESS_BINDING_ADMIN_NOT_FOUND");
      const archived = await tx.select({ id: adminStaffArchives.id }).from(adminStaffArchives)
        .where(eq(adminStaffArchives.adminUserId, input.adminUserId)).limit(1);
      if (archived.length) throw new Error("ADMIN_USER_ARCHIVED");
      const [replayed] = await tx
        .select()
        .from(adminBusinessStaffBindingAudits)
        .where(eq(adminBusinessStaffBindingAudits.requestId, input.requestId))
        .limit(1)
        .for("update");
      if (replayed) {
        if (
          replayed.adminUserId !== input.adminUserId ||
          replayed.expectedVersion !== input.expectedVersion ||
          replayed.action !== "revoked"
        ) {
          throw new Error("BUSINESS_BINDING_REQUEST_ID_REUSED");
        }
        return {
          bindingId: replayed.bindingId,
          adminUserId: replayed.adminUserId,
          frontUserId: null,
          status: "revoked",
          bindingVersion: replayed.resultingVersion,
          action: "revoked",
          idempotent: true,
        };
      }
      const [current] = await tx
        .select()
        .from(adminBusinessStaffBindings)
        .where(eq(adminBusinessStaffBindings.adminUserId, input.adminUserId))
        .limit(1)
        .for("update");
      if (!current) throw new Error("BUSINESS_BINDING_NOT_FOUND");
      if (current.bindingVersion !== input.expectedVersion)
        throw new Error("BUSINESS_BINDING_VERSION_CONFLICT");
      if (current.status !== "active" || !current.frontUserId)
        throw new Error("BUSINESS_BINDING_NOT_ACTIVE");
      const frontUserId = current.frontUserId;
      const resultingVersion = current.bindingVersion + 1;
      await tx
        .update(adminBusinessStaffBindings)
        .set({
          frontUserId: null,
          status: "revoked",
          bindingVersion: resultingVersion,
          updatedByAdminUserId: actor.operatorId,
          revokedByAdminUserId: actor.operatorId,
          revokedAt: new Date(),
        })
        .where(
          and(
            eq(adminBusinessStaffBindings.id, current.id),
            eq(
              adminBusinessStaffBindings.bindingVersion,
              current.bindingVersion
            )
          )
        );
      await tx.insert(adminBusinessStaffBindingAudits).values({
        bindingId: current.id,
        ...bindingAuditPayload({
          adminUserId: input.adminUserId,
          frontUserId,
          expectedVersion: input.expectedVersion,
          resultingVersion,
          requestId: input.requestId,
          action: "revoked",
          actor,
        }),
      });
      await tx.insert(auditLogs).values({
        operatorId: actor.operatorId,
        operatorName: actor.operatorName,
        operatorRole: actor.operatorRole,
        action: "business.staff-binding.revoked",
        module: "business_bff",
        targetType: "admin_user",
        targetId: String(input.adminUserId),
        beforeValue: {
          frontUserId,
          status: current.status,
          bindingVersion: current.bindingVersion,
        },
        afterValue: {
          frontUserId: null,
          status: "revoked",
          bindingVersion: resultingVersion,
          requestId: input.requestId,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        result: "success",
        note: "撤销后台账号的前台业务员工主体绑定",
      });
      return {
        bindingId: current.id,
        adminUserId: input.adminUserId,
        frontUserId: null,
        status: "revoked",
        bindingVersion: resultingVersion,
        action: "revoked",
        idempotent: false,
      };
    }));
  } catch (error) {
    return rethrowBusinessBindingUniqueConflict(error);
  }
}

export type ActiveBusinessMerchantScope = {
  id: number;
  adminUserId: number;
  merchantId: number;
  scopeVersion: number;
  modulePermissions: string[];
};

export type BusinessMerchantScopeMutation = {
  scopeId: number;
  adminUserId: number;
  merchantId: number;
  status: "active" | "revoked";
  scopeVersion: number;
  modulePermissions: string[];
  action: "granted" | "updated" | "revoked" | "unchanged";
  idempotent: boolean;
};

function normalizedBusinessScopeModules(input: readonly string[]) {
  const values = input.map(value => value.trim()).filter(Boolean);
  if (values.length === 0 || values.length > 32 || new Set(values).size !== values.length) {
    throw new Error("BUSINESS_SCOPE_MODULES_INVALID");
  }
  if (values.some(value => !/^business\.(context|inventory|inquiries|customers|procurement|users|orders)\.(read|write)$/.test(value))) {
    throw new Error("BUSINESS_SCOPE_MODULES_INVALID");
  }
  return [...values].sort();
}

function assertBusinessScopeRequest(input: {
  adminUserId: number;
  merchantId: number;
  expectedVersion: number;
  requestId: string;
}) {
  if (!Number.isSafeInteger(input.adminUserId) || input.adminUserId <= 0) {
    throw new Error("BUSINESS_SCOPE_ADMIN_INVALID");
  }
  if (!Number.isSafeInteger(input.merchantId) || input.merchantId <= 0) {
    throw new Error("BUSINESS_SCOPE_MERCHANT_INVALID");
  }
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) {
    throw new Error("BUSINESS_SCOPE_VERSION_INVALID");
  }
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(input.requestId)) {
    throw new Error("BUSINESS_SCOPE_REQUEST_ID_INVALID");
  }
}

function businessScopeAuditActor(actor: BusinessStaffBindingActor) {
  return bindingActor(actor);
}

function scopeModules(row: { modulePermissions: unknown }) {
  return normalizedBusinessScopeModules(decodeJsonValue<string[]>(row.modulePermissions, []) ?? []);
}

function scopeMutationFromAudit(row: typeof adminBusinessMerchantScopeAudits.$inferSelect): BusinessMerchantScopeMutation {
  const modulePermissions = row.action === "revoked"
    ? []
    : normalizedBusinessScopeModules(decodeJsonValue<string[]>(row.afterModulePermissions, []) ?? []);
  return {
    scopeId: row.scopeId,
    adminUserId: row.adminUserId,
    merchantId: row.merchantId,
    status: row.action === "revoked" ? "revoked" : "active",
    scopeVersion: row.resultingVersion,
    modulePermissions,
    action: row.action,
    idempotent: true,
  };
}

/** No super-admin bypass: callers must hold an active exact BFF scope row. */
export async function getActiveBusinessMerchantScope(
  adminUserId: number,
  merchantId: number,
): Promise<ActiveBusinessMerchantScope | null> {
  const db = await getDb();
  if (!db) return null;
  const [scope] = await db
    .select()
    .from(adminBusinessMerchantScopes)
    .where(and(
      eq(adminBusinessMerchantScopes.adminUserId, adminUserId),
      eq(adminBusinessMerchantScopes.merchantId, merchantId),
      eq(adminBusinessMerchantScopes.status, "active"),
    ))
    .limit(1);
  if (!scope) return null;
  try {
    return {
      id: scope.id,
      adminUserId: scope.adminUserId,
      merchantId: scope.merchantId,
      scopeVersion: scope.scopeVersion,
      modulePermissions: scopeModules(scope),
    };
  } catch {
    // Corrupt scope JSON fails closed rather than granting a partial module set.
    return null;
  }
}

/** Used only for merchant selection/navigation; native sales scopes are never consulted. */
export async function listActiveBusinessMerchantScopes(adminUserId: number): Promise<ActiveBusinessMerchantScope[]> {
  const db = await getDb();
  if (!db) return [];
  const scopes = await db
    .select()
    .from(adminBusinessMerchantScopes)
    .where(and(
      eq(adminBusinessMerchantScopes.adminUserId, adminUserId),
      eq(adminBusinessMerchantScopes.status, "active"),
    ))
    .orderBy(asc(adminBusinessMerchantScopes.merchantId));
  return scopes.flatMap(scope => {
    try {
      return [{
        id: scope.id,
        adminUserId: scope.adminUserId,
        merchantId: scope.merchantId,
        scopeVersion: scope.scopeVersion,
        modulePermissions: scopeModules(scope),
      }];
    } catch {
      return [];
    }
  });
}

/**
 * Grant or replace the approved BFF module projection for one exact merchant.
 * It does not call, read, or modify admin_user_permissions or sales scopes.
 */
export async function grantBusinessMerchantScope(input: {
  adminUserId: number;
  merchantId: number;
  modulePermissions: readonly string[];
  expectedVersion: number;
  requestId: string;
  actor: BusinessStaffBindingActor;
}): Promise<BusinessMerchantScopeMutation> {
  assertBusinessScopeRequest(input);
  const modulePermissions = normalizedBusinessScopeModules(input.modulePermissions);
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const actor = businessScopeAuditActor(input.actor);
  return withBusinessAuthorizationFence({ adminUserId: input.adminUserId, merchantId: input.merchantId }, () => db.transaction(async tx => {
    const [targetAccount] = await tx
      .select({ id: adminUsers.id, status: adminUsers.status })
      .from(adminUsers)
      .where(eq(adminUsers.id, input.adminUserId))
      .limit(1)
      .for("update");
    if (!targetAccount) throw new Error("BUSINESS_SCOPE_ADMIN_NOT_FOUND");
    if (targetAccount.status !== "active") throw new Error("BUSINESS_SCOPE_ADMIN_INACTIVE");
    const [replayed] = await tx
      .select()
      .from(adminBusinessMerchantScopeAudits)
      .where(eq(adminBusinessMerchantScopeAudits.requestId, input.requestId))
      .limit(1)
      .for("update");
    if (replayed) {
      const samePayload = replayed.adminUserId === input.adminUserId
        && replayed.merchantId === input.merchantId
        && replayed.expectedVersion === input.expectedVersion
        && JSON.stringify(normalizedBusinessScopeModules(decodeJsonValue<string[]>(replayed.afterModulePermissions, []) ?? [])) === JSON.stringify(modulePermissions)
        && replayed.action !== "revoked";
      if (!samePayload) throw new Error("BUSINESS_SCOPE_REQUEST_ID_REUSED");
      return scopeMutationFromAudit(replayed);
    }
    const [current] = await tx
      .select()
      .from(adminBusinessMerchantScopes)
      .where(and(
        eq(adminBusinessMerchantScopes.adminUserId, input.adminUserId),
        eq(adminBusinessMerchantScopes.merchantId, input.merchantId),
      ))
      .limit(1)
      .for("update");
    const currentVersion = current?.scopeVersion ?? 0;
    if (currentVersion !== input.expectedVersion) throw new Error("BUSINESS_SCOPE_VERSION_CONFLICT");
    const beforeModules = current && current.status === "active" ? scopeModules(current) : [];
    let scopeId: number;
    let scopeVersion: number;
    let action: BusinessMerchantScopeMutation["action"];
    if (!current) {
      const [created] = await tx.insert(adminBusinessMerchantScopes).values({
        adminUserId: input.adminUserId,
        merchantId: input.merchantId,
        status: "active",
        scopeVersion: 1,
        modulePermissions,
        createdByAdminUserId: actor.operatorId,
        updatedByAdminUserId: actor.operatorId,
        revokedByAdminUserId: null,
        revokedAt: null,
      }).$returningId();
      if (!created?.id) throw new Error("BUSINESS_SCOPE_CREATE_FAILED");
      scopeId = created.id;
      scopeVersion = 1;
      action = "granted";
    } else if (current.status === "active" && JSON.stringify(beforeModules) === JSON.stringify(modulePermissions)) {
      scopeId = current.id;
      scopeVersion = current.scopeVersion;
      action = "unchanged";
    } else {
      scopeId = current.id;
      scopeVersion = current.scopeVersion + 1;
      action = current.status === "active" ? "updated" : "granted";
      await tx.update(adminBusinessMerchantScopes).set({
        status: "active",
        scopeVersion,
        modulePermissions,
        updatedByAdminUserId: actor.operatorId,
        revokedByAdminUserId: null,
        revokedAt: null,
      }).where(and(
        eq(adminBusinessMerchantScopes.id, current.id),
        eq(adminBusinessMerchantScopes.scopeVersion, current.scopeVersion),
      ));
    }
    await tx.insert(adminBusinessMerchantScopeAudits).values({
      scopeId,
      adminUserId: input.adminUserId,
      merchantId: input.merchantId,
      action,
      expectedVersion: input.expectedVersion,
      resultingVersion: scopeVersion,
      beforeModulePermissions: beforeModules,
      afterModulePermissions: modulePermissions,
      requestId: input.requestId,
      operatorAdminUserId: actor.operatorId,
      operatorName: actor.operatorName,
      operatorRole: actor.operatorRole,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    await tx.insert(auditLogs).values({
      operatorId: actor.operatorId,
      operatorName: actor.operatorName,
      operatorRole: actor.operatorRole,
      action: `business.merchant-scope.${action}`,
      module: "business_bff",
      targetType: "merchant",
      targetId: String(input.merchantId),
      beforeValue: current ? { status: current.status, scopeVersion: current.scopeVersion, modulePermissions: beforeModules } : null,
      afterValue: { adminUserId: input.adminUserId, status: "active", scopeVersion, modulePermissions, requestId: input.requestId },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      result: "success",
      note: "更新后台账号继承工作台的精确 BFF 商户范围",
    });
    return { scopeId, adminUserId: input.adminUserId, merchantId: input.merchantId, status: "active", scopeVersion, modulePermissions, action, idempotent: action === "unchanged" };
  }));
}

export async function revokeBusinessMerchantScope(input: {
  adminUserId: number;
  merchantId: number;
  expectedVersion: number;
  requestId: string;
  actor: BusinessStaffBindingActor;
}): Promise<BusinessMerchantScopeMutation> {
  assertBusinessScopeRequest(input);
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const actor = businessScopeAuditActor(input.actor);
  return withBusinessAuthorizationFence({ adminUserId: input.adminUserId, merchantId: input.merchantId }, () => db.transaction(async tx => {
    // Match grant's lock order. A disabled target may still be revoked, but its
    // row remains the shared first lock so audit-gap and scope locks cannot cycle.
    const [targetAccount] = await tx.select({ id: adminUsers.id })
      .from(adminUsers)
      .where(eq(adminUsers.id, input.adminUserId))
      .limit(1)
      .for("update");
    if (!targetAccount) throw new Error("BUSINESS_SCOPE_ADMIN_NOT_FOUND");
    const [replayed] = await tx.select().from(adminBusinessMerchantScopeAudits)
      .where(eq(adminBusinessMerchantScopeAudits.requestId, input.requestId)).limit(1).for("update");
    if (replayed) {
      if (replayed.adminUserId !== input.adminUserId || replayed.merchantId !== input.merchantId
        || replayed.expectedVersion !== input.expectedVersion || replayed.action !== "revoked") {
        throw new Error("BUSINESS_SCOPE_REQUEST_ID_REUSED");
      }
      return scopeMutationFromAudit(replayed);
    }
    const [current] = await tx.select().from(adminBusinessMerchantScopes).where(and(
      eq(adminBusinessMerchantScopes.adminUserId, input.adminUserId),
      eq(adminBusinessMerchantScopes.merchantId, input.merchantId),
    )).limit(1).for("update");
    if (!current) throw new Error("BUSINESS_SCOPE_NOT_FOUND");
    if (current.scopeVersion !== input.expectedVersion) throw new Error("BUSINESS_SCOPE_VERSION_CONFLICT");
    if (current.status !== "active") throw new Error("BUSINESS_SCOPE_NOT_ACTIVE");
    const beforeModules = scopeModules(current);
    const scopeVersion = current.scopeVersion + 1;
    await tx.update(adminBusinessMerchantScopes).set({
      status: "revoked", scopeVersion, modulePermissions: [], updatedByAdminUserId: actor.operatorId,
      revokedByAdminUserId: actor.operatorId, revokedAt: new Date(),
    }).where(and(eq(adminBusinessMerchantScopes.id, current.id), eq(adminBusinessMerchantScopes.scopeVersion, current.scopeVersion)));
    await tx.insert(adminBusinessMerchantScopeAudits).values({
      scopeId: current.id, adminUserId: input.adminUserId, merchantId: input.merchantId,
      action: "revoked", expectedVersion: input.expectedVersion, resultingVersion: scopeVersion,
      beforeModulePermissions: beforeModules, afterModulePermissions: [], requestId: input.requestId,
      operatorAdminUserId: actor.operatorId, operatorName: actor.operatorName, operatorRole: actor.operatorRole,
      ipAddress: actor.ipAddress, userAgent: actor.userAgent,
    });
    await tx.insert(auditLogs).values({
      operatorId: actor.operatorId, operatorName: actor.operatorName, operatorRole: actor.operatorRole,
      action: "business.merchant-scope.revoked", module: "business_bff", targetType: "merchant", targetId: String(input.merchantId),
      beforeValue: { adminUserId: input.adminUserId, status: "active", scopeVersion: current.scopeVersion, modulePermissions: beforeModules },
      afterValue: { adminUserId: input.adminUserId, status: "revoked", scopeVersion, requestId: input.requestId },
      ipAddress: actor.ipAddress, userAgent: actor.userAgent, result: "success", note: "撤销后台账号继承工作台的精确 BFF 商户范围",
    });
    return { scopeId: current.id, adminUserId: input.adminUserId, merchantId: input.merchantId, status: "revoked", scopeVersion, modulePermissions: [], action: "revoked", idempotent: false };
  }));
}

/** Successful calls retain both the real backend actor and the independently verified front staff ID. */
export async function recordBusinessCommandAccess(input: {
  merchantId: number;
  staffUserId: number;
  bindingVersion: number;
  /** Every BFF-forwarded command supplies the exact scope version held by its fence. */
  scopeVersion?: number;
  method: string;
  requestId: string;
  actor: BusinessStaffBindingActor;
  /** Versioned narrow resource correlation; never raw browser params/results. */
  resourceCorrelation?: BusinessCommandResourceCorrelation;
}) {
  if (
    !Number.isSafeInteger(input.merchantId) ||
    input.merchantId <= 0 ||
    !Number.isSafeInteger(input.staffUserId) ||
    input.staffUserId <= 0 ||
    !Number.isSafeInteger(input.bindingVersion) ||
    input.bindingVersion <= 0 ||
    (input.scopeVersion !== undefined && (
      !Number.isSafeInteger(input.scopeVersion) || input.scopeVersion <= 0
    )) ||
    !/^[A-Za-z0-9._*-]{1,96}$/.test(input.method) ||
    !/^[A-Za-z0-9_-]{8,64}$/.test(input.requestId)
  ) {
    throw new Error("BUSINESS_COMMAND_AUDIT_INPUT_INVALID");
  }
  const resourceCorrelation = input.resourceCorrelation === undefined ? undefined
    : validateBusinessCommandResourceCorrelation(input.resourceCorrelation);
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const actor = bindingActor(input.actor);
  await db.insert(auditLogs).values({
    operatorId: actor.operatorId,
    operatorName: actor.operatorName,
    operatorRole: actor.operatorRole,
    action: `business.command.${input.method.slice(0, 96)}`,
    module: "business_bff",
    targetType: "merchant",
    targetId: String(input.merchantId),
    beforeValue: null,
    afterValue: {
      staffUserId: input.staffUserId,
      bindingVersion: input.bindingVersion,
      scopeVersion: input.scopeVersion ?? null,
      requestId: input.requestId,
      authorizationFence: input.scopeVersion === undefined ? "legacy" : "held",
      canonicalActor: { kind: "admin_account", adminAccountId: actor.operatorId },
      ...(resourceCorrelation ? { resourceCorrelation } : {}),
    },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
    result: "success",
    note: "后台 BFF 以已绑定真实前台员工主体执行受控业务方法",
  });
}

/** HK BR/CI/BANK source is read only from backend-effective data or reviewer-only first draft. */
export async function getMerchantHkDocumentSource(
  merchant: Pick<
    typeof merchants.$inferSelect,
    | "registrationRegion"
    | "registrationData"
    | "registrationPendingData"
    | "hkSubmissionId"
    | "hkPayloadHash"
    | "licenseObjectKey"
    | "ciObjectKey"
    | "bankDocumentObjectKey"
  >,
  kind: HkDocumentKind,
  source: "effective" | "pending" = "effective",
  expectedPendingVersion?: {
    expectedSubmissionId: string;
    expectedPayloadHash: string;
  }
): Promise<{ objectKey: string; fileName: string } | null> {
  if (merchant.registrationRegion !== "HK") return null;
  if (source === "effective") {
    const effective = parseStoredHkRegistration(merchant.registrationData);
    if (!effective) return null;
    const objectKey =
      kind === "BR"
        ? merchant.licenseObjectKey
        : kind === "CI"
          ? merchant.ciObjectKey
          : merchant.bankDocumentObjectKey;
    const document = effective.documents[kind];
    if (!objectKey?.trim() || !document) return null;
    return {
      objectKey: assertStoredHkDocumentObjectKey(objectKey, kind),
      fileName: document.fileName,
    };
  }
  const pending = parsePendingHkRegistration(merchant.registrationPendingData);
  if (!pending) return null;
  // Do not let a stale detail page sign URLs for a later resubmission. The
  // version must agree with both the stored candidate and its local ledger.
  if (
    !expectedPendingVersion ||
    pending.submissionId !== expectedPendingVersion.expectedSubmissionId ||
    pending.payloadHash !== expectedPendingVersion.expectedPayloadHash ||
    merchant.hkSubmissionId !== expectedPendingVersion.expectedSubmissionId ||
    merchant.hkPayloadHash !== expectedPendingVersion.expectedPayloadHash
  ) {
    throw new Error("HK_REVIEW_VERSION_CHANGED");
  }
  const objectKey = pending.documentObjectKeys[kind];
  const document = pending.documents[kind];
  return objectKey && document
    ? { objectKey, fileName: document.fileName }
    : null;
}

/** 成功预览留审计痕迹，但审计值从不保存对象键或可复用签名 URL。 */
export async function recordMerchantHkDocumentView(
  merchantId: number,
  kind: HkDocumentKind,
  actor: MaterialAuditActor = {}
) {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  await db.insert(auditLogs).values({
    operatorId: actor.operatorId ?? null,
    operatorName: actor.operatorName ?? "system",
    operatorRole: actor.operatorRole ?? "system",
    action: "merchant.hk-document.view",
    module: "merchants",
    targetType: "merchant",
    targetId: String(merchantId),
    beforeValue: null,
    afterValue: { kind },
    ipAddress: actor.ipAddress ?? null,
    userAgent: actor.userAgent ?? null,
    result: "success",
    note: "授权查看香港私有注册材料",
  });
}

/**
 * 超级管理员分配或更换商户销售负责人。
 * 商户后台与前台企业资料位于同一 RDS，必须在同一事务内同步，任一侧失败整体回滚。
 */
export async function setMerchantSalesOwner(input: {
  merchantId: number;
  expectedSalesOwnerCode: string | null;
  salesOwnerCode: string | null;
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("数据库不可用");
  const expectedCode =
    input.expectedSalesOwnerCode?.trim().toLowerCase() || null;
  const requestedCode = input.salesOwnerCode?.trim().toLowerCase() || null;

  return db.transaction(async tx => {
    const [merchant] = await tx
      .select()
      .from(merchants)
      .where(eq(merchants.id, input.merchantId))
      .limit(1)
      .for("update");
    if (!merchant) throw new Error("MERCHANT_NOT_FOUND");

    const currentCode = merchant.salesOwnerCode?.trim().toLowerCase() || null;
    if (currentCode !== expectedCode) throw new Error("SALES_OWNER_CHANGED");

    let nextCode: string | null = null;
    let nextName: string | null = null;
    if (requestedCode) {
      const [staff] = await tx
        .select()
        .from(salesStaff)
        .where(
          and(
            eq(salesStaff.staffCode, requestedCode),
            eq(salesStaff.status, "active")
          )
        )
        .limit(1);
      if (!staff) throw new Error("INVALID_SALES_STAFF_CODE");
      nextCode = staff.staffCode;
      nextName = staff.displayName;
    }

    if (
      currentCode === nextCode &&
      (merchant.salesOwner?.trim() || null) === nextName
    ) {
      return {
        success: true as const,
        idempotent: true as const,
        merchantId: merchant.id,
        salesOwner: nextName,
        salesOwnerCode: nextCode,
        platformRowsUpdated: 0,
      };
    }

    await tx
      .update(merchants)
      .set({ salesOwner: nextName, salesOwnerCode: nextCode })
      .where(eq(merchants.id, merchant.id));

    let platformRowsUpdated = 0;
    const identity = merchantRegistrationIdentity(merchant);
    if (!identity) throw new Error("PLATFORM_COMPANY_NOT_FOUND");
    const platformIdentityWhere =
      merchant.registrationRegion === "HK"
        ? sql`registrationRegion = 'HK' AND registrationIdentifier = ${identity}`
        : sql`registrationRegion = 'CN' AND UPPER(REPLACE(creditCode, ' ', '')) = ${normalizeCreditCode(merchant.businessLicense || "")}`;
    const result = (await tx.execute(sql`
      UPDATE ${sql.raw(PLATFORM_DB)}.companies
      SET salesOwner = ${nextName}, salesOwnerCode = ${nextCode}
      WHERE ${platformIdentityWhere}
    `)) as unknown as [{ affectedRows?: number }, unknown];
    platformRowsUpdated = Number(result[0]?.affectedRows ?? 0);
    if (merchant.registrationRegion === "HK" && platformRowsUpdated !== 1) {
      throw new Error("PLATFORM_COMPANY_NOT_FOUND");
    }

    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: "merchant.sales-owner.assign",
      module: "merchants",
      targetType: "merchant",
      targetId: String(merchant.id),
      beforeValue: {
        salesOwner: merchant.salesOwner,
        salesOwnerCode: currentCode,
      },
      afterValue: {
        salesOwner: nextName,
        salesOwnerCode: nextCode,
        platformRowsUpdated,
      },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      result: "success",
    });

    return {
      success: true as const,
      idempotent: false as const,
      merchantId: merchant.id,
      salesOwner: nextName,
      salesOwnerCode: nextCode,
      platformRowsUpdated,
    };
  });
}

/**
 * 修改仅供后台业务人员使用的用户名。
 *
 * 该字段与前台企业资料 contactName 完全分离：本函数只更新后台 merchants 表，
 * 不写入平台 companies 表。传 null 表示恢复显示原用户名。
 */
export async function setMerchantInternalContactName(input: {
  merchantId: number;
  expectedInternalContactName: string | null;
  internalContactName: string | null;
  /** undefined 表示超级管理员不限范围；数组表示当前后台账号获授的正式销售范围。 */
  allowedSalesStaffCodes?: string[];
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("数据库不可用");
  const normalizeName = (value: string | null | undefined) =>
    value?.normalize("NFKC").trim() || null;
  const expectedName = normalizeName(input.expectedInternalContactName);
  const nextName = normalizeName(input.internalContactName);
  if (nextName && nextName.length > 64)
    throw new Error("INTERNAL_CONTACT_NAME_TOO_LONG");

  return db.transaction(async tx => {
    const [merchant] = await tx
      .select()
      .from(merchants)
      .where(eq(merchants.id, input.merchantId))
      .limit(1)
      .for("update");
    if (!merchant) throw new Error("MERCHANT_NOT_FOUND");

    if (input.allowedSalesStaffCodes !== undefined) {
      const currentOwnerCode =
        merchant.salesOwnerCode?.trim().toLowerCase() || "";
      if (
        !currentOwnerCode ||
        !input.allowedSalesStaffCodes.includes(currentOwnerCode)
      ) {
        throw new Error("MERCHANT_NOT_FOUND");
      }
    }

    const currentName = normalizeName(merchant.internalContactName);
    if (currentName !== expectedName)
      throw new Error("INTERNAL_CONTACT_NAME_CHANGED");
    if (currentName === nextName) {
      return {
        success: true as const,
        idempotent: true as const,
        merchantId: merchant.id,
        internalContactName: nextName,
        effectiveContactName: nextName || merchant.contactName?.trim() || null,
      };
    }

    await tx
      .update(merchants)
      .set({ internalContactName: nextName })
      .where(eq(merchants.id, merchant.id));

    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: "merchant.internal-contact.update",
      module: "merchants",
      targetType: "merchant",
      targetId: String(merchant.id),
      beforeValue: { internalContactName: currentName },
      afterValue: { internalContactName: nextName },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      result: "success",
      note: nextName ? "更新后台用户名" : "恢复原用户名",
    });

    return {
      success: true as const,
      idempotent: false as const,
      merchantId: merchant.id,
      internalContactName: nextName,
      effectiveContactName: nextName || merchant.contactName?.trim() || null,
    };
  });
}

export async function updateMerchantStatus(
  id: number,
  status: string,
  reviewNote?: string,
  reviewedBy?: number
) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(merchants)
    .set({
      status: status as any,
      reviewNote,
      reviewedBy,
      reviewedAt: new Date(),
    })
    .where(eq(merchants.id, id));
}

type MerchantReviewStatus = NonNullable<
  (typeof merchants.$inferInsert)["status"]
>;

function isMerchantReviewStatus(
  status: string
): status is MerchantReviewStatus {
  return [
    "draft",
    "pending",
    "supplement",
    "approved",
    "suspended",
    "terminated",
  ].includes(status);
}

type PendingCnCompanyRow = {
  id: number;
};

type CnCrmPlatformCompanyRow = {
  superAdminUserId: string | null;
  dataOwnerUserId: string | null;
  companyUserId: string | null;
  reviewStatus: string | null;
  pendingDraft: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNullableString(value: unknown): value is string | null {
  return typeof value === "string" || value === null;
}

function mysqlRawRows<T>(
  result: unknown,
  isRow: (value: unknown) => value is T
): T[] {
  if (!Array.isArray(result)) return [];
  const [first] = result;
  if (!Array.isArray(first)) return [];
  const rows: T[] = [];
  for (const candidate of first) {
    if (isRow(candidate)) rows.push(candidate);
  }
  return rows;
}

function isPendingCnCompanyRow(value: unknown): value is PendingCnCompanyRow {
  return isRecord(value) && typeof value.id === "number";
}

function isCnCrmPlatformCompanyRow(
  value: unknown
): value is CnCrmPlatformCompanyRow {
  return (
    isRecord(value) &&
    isNullableString(value.superAdminUserId) &&
    isNullableString(value.dataOwnerUserId) &&
    isNullableString(value.companyUserId) &&
    isNullableString(value.reviewStatus) &&
    "pendingDraft" in value
  );
}

/**
 * The retired generic review route still exists for legacy operations. CN
 * registration candidates must never be moved out of their dedicated review
 * queue by that route, so lock local merchant + matching platform company
 * before any local status mutation.
 */
export async function reviewMerchantStatus(input: {
  merchantId: number;
  status: string;
  reviewNote?: string;
  reviewedBy?: number;
  /** undefined is super-admin; collaborators are intentionally not writers. */
  allowedSalesStaffCodes?: string[];
  actor?: MaterialAuditActor;
}) {
  const status = input.status;
  if (!isMerchantReviewStatus(status))
    throw new Error("MERCHANT_STATUS_INVALID");
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  return db.transaction(async tx => {
    const [merchant] = await tx
      .select()
      .from(merchants)
      .where(eq(merchants.id, input.merchantId))
      .limit(1)
      .for("update");
    if (!merchant) throw new Error("MERCHANT_NOT_FOUND");
    // Recheck the formal-owner authorization under this row lock. `undefined`
    // remains super-admin while an empty array intentionally authorizes nobody.
    if (
      !cnReviewOwnerInScope(
        merchant.salesOwnerCode,
        input.allowedSalesStaffCodes
      )
    ) {
      throw new Error("MERCHANT_NOT_FOUND");
    }
    if (merchant.registrationRegion === "CN") {
      const creditCode =
        merchant.businessLicense?.replace(/\s+/g, "").toUpperCase() || "";
      if (creditCode) {
        const pending = mysqlRawRows(
          await tx.execute(sql`
            SELECT company.id
            FROM ${sql.raw(PLATFORM_DB)}.companies AS company
           WHERE company.registrationRegion = 'CN'
             AND UPPER(REPLACE(company.creditCode, ' ', '')) = ${creditCode}
             AND company.reviewStatus = 'pending'
           LIMIT 1
           FOR UPDATE
          `),
          isPendingCnCompanyRow
        );
        if (pending.length > 0)
          throw new Error("CN_REGISTRATION_REVIEW_PENDING");
      }
    }
    const [updateResult] = await tx
      .update(merchants)
      .set({
        status,
        reviewNote: input.reviewNote,
        reviewedBy: input.reviewedBy,
        reviewedAt: new Date(),
      })
      .where(
        and(
          eq(merchants.id, merchant.id),
          eq(merchants.status, merchant.status)
        )
      );
    if (updateResult.affectedRows !== 1)
      throw new Error("MERCHANT_STATUS_CONFLICT");

    // Keep the privileged decision auditable without serializing the full
    // merchant/registration record or any material/document payload.
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: `merchant.review.${status}`,
      module: "merchants",
      targetType: "merchant",
      targetId: String(merchant.id),
      beforeValue: { merchantId: merchant.id, status: merchant.status },
      afterValue: { merchantId: merchant.id, status },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      result: "success",
      note: null,
    });
  });
}

/** 前台商家提交的入驻资料字段 */
export interface PortalMerchantSubmission {
  companyName: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  businessLicense: string;
  licenseImageUrl?: string | null;
  licenseExpiry?: Date | null;
  agreementFileUrl?: string | null;
  agreementSigned?: boolean;
  registeredCapital?: string | null;
  registeredAddress?: string | null;
  businessScope?: string | null;
  establishedDate?: Date | null;
  legalPersonName?: string | null;
  legalPersonIdNo?: string | null;
  legalPersonPhone?: string | null;
  salesOwner?: string | null;
  /** 已由 portal 路由解析并校验为 active staff 的稳定销售工号。 */
  salesOwnerCode?: string | null;
}

/**
 * 前台商家提交入驻资料：按营业执照号幂等 upsert。
 * 已存在 → 更新资料并将状态重置为 pending 重新进入审核（除非已 approved，approved 时仅更新资料）；
 * 不存在 → 创建新商户记录，生成商户编号，status=pending。
 */
export async function upsertPortalMerchant(input: PortalMerchantSubmission) {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");

  const businessLicense = normalizeCreditCode(input.businessLicense);
  const now = new Date();
  const baseFields = {
    companyName: input.companyName,
    contactName: input.contactName,
    contactPhone: input.contactPhone,
    contactEmail: input.contactEmail,
    licenseImageUrl: input.licenseImageUrl ?? null,
    licenseExpiry: input.licenseExpiry ?? null,
    agreementFileUrl: input.agreementFileUrl ?? null,
    agreementStatus: (input.agreementSigned ? "signed" : "unsigned") as
      | "signed"
      | "unsigned",
    registeredCapital: input.registeredCapital ?? null,
    registeredAddress: input.registeredAddress ?? null,
    businessScope: input.businessScope ?? null,
    establishedDate: input.establishedDate ?? null,
    legalPersonName: input.legalPersonName ?? null,
    legalPersonIdNo: input.legalPersonIdNo ?? null,
    legalPersonPhone: input.legalPersonPhone ?? null,
    ...(input.salesOwner !== undefined
      ? { salesOwner: input.salesOwner ?? null }
      : {}),
    ...(input.salesOwnerCode !== undefined
      ? { salesOwnerCode: input.salesOwnerCode ?? null }
      : {}),
    submittedAt: now,
    source: "portal",
  };

  // submitMerchant predates CRM and carries no portal enterprise owner. It is
  // still able to create a merchants row, so it joins the same carrier lock
  // and guard rather than remaining a bypass into the CRM registry.
  return withCrmDuplicateRegistrationLock(() =>
    db.transaction(async tx => {
      const existing = await tx
        .select()
        .from(merchants)
        .where(eq(merchants.businessLicense, businessLicense))
        .limit(1)
        .for("update");
      const current = existing[0];
      const mayUpdateUnboundNonCrmRecord =
        current?.crmStatus === "none" &&
        !normalizePortalUserId(current.crmOwnerPortalUserId);
      const duplicate = await findCrmDuplicateRegistrationConflict(tx, {
        identity: /^[0-9A-HJ-NPQRTUWXY]{18}$/.test(businessLicense)
          ? `CN:${businessLicense}`
          : null,
        companyNames: [input.companyName],
        crmOwnerPortalUserId: null,
        currentMerchantId: mayUpdateUnboundNonCrmRecord
          ? current.id
          : undefined,
      });
      if (duplicate) {
        const error = new Error(CRM_DUPLICATE_OPENING_MESSAGE) as Error & {
          code?: string;
        };
        error.code = CRM_DUPLICATE_OPENING_CODE;
        throw error;
      }

      if (current) {
        // 已入驻商户资料变更仅更新资料；其余状态重置为 pending 重新审核
        const nextStatus =
          current.status === "approved" ? current.status : ("pending" as const);
        await tx
          .update(merchants)
          .set({ ...baseFields, status: nextStatus })
          .where(eq(merchants.id, current.id));
        return {
          merchantId: current.id,
          merchantNo: current.merchantNo,
          created: false,
          status: nextStatus,
        };
      }

      const merchantNo = genMerchantNo(now);
      const result = await tx.insert(merchants).values({
        merchantNo,
        businessLicense,
        status: "pending",
        ...baseFields,
      });
      const insertId =
        (result as unknown as [{ insertId: number }])[0]?.insertId ?? 0;
      return {
        merchantId: insertId,
        merchantNo,
        created: true,
        status: "pending" as const,
      };
    })
  );
}

/** 前台企业开通 ERP 申请入参 */
export interface CrmApplicationInput {
  companyName: string;
  creditCode: string;
  companyType: string;
  companyRole?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  legalPersonName: string;
  registeredAddress: string;
  settlementAccountName: string;
  settlementAccount: string;
  settlementBank: string;
  businessScope?: string | null;
  licenseObjectKey?: string | null;
  licenseImageUrl?: string | null;
  portalUserId?: string | null;
  note?: string | null;
  /** 前台已完成版本化协议存证；后台仅保存供审核列表展示的摘要状态。 */
  agreementAccepted?: true;
  agreementVersion?: string;
  agreementHash?: string;
  /**
   * 销售负责人姓名（展示用）与工号（归属唯一依据）。
   *
   * 必须由调用方先经 `resolvePortalSalesOwner()` 校验，本层不再修正。
   * 两者均为 undefined 时不改动现有归属；为 null 时显式清空。
   * 注意：历史上本接口缺失这两个字段，导致前台 ERP 开通时选的销售
   * 无法写入 merchants.salesOwnerCode，销售在自己后台看不到名下客户。
   */
  salesOwner?: string | null;
  salesOwnerCode?: string | null;
}

/**
 * 前台企业开通 ERP 申请：按统一社会信用代码（businessLicense）幂等 upsert 商户记录。
 * 已存在商户 → 补充资料并将 crmStatus 置为 pending（已开通 enabled 的不降级）；
 * 不存在 → 创建新商户记录（source=portal，status=pending，crmStatus=pending）。
 */
export async function submitCrmApplication(
  input: CrmApplicationInput,
  retryAttempt = 0
) {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");

  const creditCode = normalizeCreditCode(input.creditCode);
  if (!/^[0-9A-HJ-NPQRTUWXY]{18}$/.test(creditCode))
    throw new Error("CRM_CREDIT_CODE_INVALID");
  const portalUserId = normalizePortalUserId(input.portalUserId);
  if (!portalUserId) {
    return {
      accepted: false,
      created: false,
      code: "CRM_ACCOUNT_REQUIRED" as const,
      crmStatus: "none" as const,
      message: "请先登录前台账号后再提交企业开通申请",
    };
  }

  const now = new Date();
  const licenseObjectKey = input.licenseObjectKey?.trim() || null;
  const profileFields = {
    companyName: input.companyName,
    companyType: input.companyType,
    companyRole: input.companyRole?.trim() || null,
    legalPersonName: input.legalPersonName,
    registeredAddress: input.registeredAddress,
    settlementAccountName: input.settlementAccountName,
    settlementAccount: input.settlementAccount,
    settlementBank: input.settlementBank,
    ...(input.contactName ? { contactName: input.contactName } : {}),
    ...(input.contactPhone ? { contactPhone: input.contactPhone } : {}),
    ...(input.contactEmail ? { contactEmail: input.contactEmail } : {}),
    ...(input.businessScope ? { businessScope: input.businessScope } : {}),
    ...(licenseObjectKey ? { licenseObjectKey, licenseImageUrl: null } : {}),
    /**
     * 销售归属。用 `!== undefined` 而非真值判定，
     * 否则无法表达「显式清空归属」（null）与「本次不改动」（undefined）的差别。
     */
    ...(input.salesOwner !== undefined ? { salesOwner: input.salesOwner } : {}),
    ...(input.salesOwnerCode !== undefined
      ? { salesOwnerCode: input.salesOwnerCode }
      : {}),
    ...(input.agreementAccepted ? { agreementStatus: "signed" as const } : {}),
  };
  try {
    return await withCrmDuplicateRegistrationLock(() =>
      db.transaction(async tx => {
        const existing = await tx
          .select()
          .from(merchants)
          .where(eq(merchants.businessLicense, creditCode))
          .limit(1)
          .for("update");

        const current = existing[0];
        const currentOwner = current
          ? normalizePortalUserId(current.crmOwnerPortalUserId)
          : null;
        const ownExistingPrivateLicense =
          currentOwner === portalUserId
            ? current?.licenseObjectKey?.trim() || null
            : null;
        const ownExistingLegacyLicense =
          currentOwner === portalUserId
            ? current?.licenseImageUrl?.trim() || null
            : null;
        const duplicate = await findCrmDuplicateRegistrationConflict(tx, {
          identity: `CN:${creditCode}`,
          companyNames: [input.companyName],
          crmOwnerPortalUserId: portalUserId,
          // Only an exact same-owner identity may reuse its existing private
          // evidence. A changed code/name candidate cannot inherit another row.
          licenseObjectKey: licenseObjectKey,
          // An exact self update remains permitted (including rejected
          // re-submission); every other legacy duplicate is examined by the
          // detector and remains a safe enablement blocker.
          currentMerchantId:
            current &&
            (currentOwner === portalUserId ||
              (!currentOwner && current.crmStatus === "none"))
              ? current.id
              : undefined,
        });
        if (duplicate)
          return crmDuplicateOpeningResult(current?.crmStatus ?? "none");
        try {
          assertCrmLicenseEvidence({
            submittedPrivateLicenseObjectKey: licenseObjectKey,
            portalUserId,
            storedPrivateLicenseObjectKey: ownExistingPrivateLicense,
            storedLegacyLicenseImageUrl: ownExistingLegacyLicense,
          });
        } catch (error) {
          if ((error as { code?: string }).code === CRM_LICENSE_REQUIRED_CODE) {
            return crmLicenseRequiredResult();
          }
          throw error;
        }

        if (existing.length > 0) {
          const merchant = existing[0];
          const owner = normalizePortalUserId(merchant.crmOwnerPortalUserId);

          if (!owner) {
            if (merchant.crmStatus !== "none") {
              return {
                accepted: false,
                created: false,
                code: "CRM_BINDING_REQUIRED" as const,
                crmStatus: merchant.crmStatus,
                message: "该企业需要平台核验绑定关系，请联系客服",
              };
            }

            const claimResult = await tx
              .update(merchants)
              .set({
                ...profileFields,
                crmOwnerPortalUserId: portalUserId,
                crmStatus: "pending",
                crmAppliedAt: now,
                ...(input.note ? { crmNote: input.note } : {}),
              })
              .where(
                and(
                  eq(merchants.id, merchant.id),
                  isNull(merchants.crmOwnerPortalUserId),
                  eq(merchants.crmStatus, "none")
                )
              );
            const affectedRows =
              (claimResult as unknown as [{ affectedRows?: number }])[0]
                ?.affectedRows ?? 0;
            if (affectedRows !== 1) {
              return {
                accepted: false,
                created: false,
                code: "CRM_COMPANY_APPLICATION_PENDING" as const,
                crmStatus: "pending" as const,
                message: "该企业的 ERP 开通申请正在审核中",
              };
            }
            return {
              accepted: true,
              created: false,
              code: "CRM_APPLICATION_ACCEPTED" as const,
              crmStatus: "pending" as const,
              merchantId: merchant.id,
              merchantNo: merchant.merchantNo,
            };
          }

          if (owner !== portalUserId) {
            const code =
              merchant.crmStatus === "pending"
                ? "CRM_COMPANY_APPLICATION_PENDING"
                : merchant.crmStatus === "enabled"
                  ? "CRM_COMPANY_ALREADY_ENABLED"
                  : "CRM_COMPANY_ALREADY_BOUND";
            return {
              accepted: false,
              created: false,
              code,
              crmStatus: merchant.crmStatus,
              message: getCrmCompanyConflictMessage(
                merchant.crmStatus,
                "该企业已绑定其他前台账号，请联系企业管理员或平台客服"
              ),
            };
          }

          if (merchant.crmStatus === "enabled") {
            // The existing portal adapter uses this exact same-owner acknowledgement for
            // profile review updates. Opening routes still reject it as already enabled.
            return {
              ...crmDuplicateOpeningResult(merchant.crmStatus),
              code: "CRM_ALREADY_ENABLED" as const,
            };
          }

          if (
            merchant.crmStatus === "rejected" ||
            merchant.crmStatus === "none"
          ) {
            const wasRejected = merchant.crmStatus === "rejected";
            await tx
              .update(merchants)
              .set({
                ...profileFields,
                crmStatus: "pending",
                crmAppliedAt: now,
                ...(input.note ? { crmNote: input.note } : {}),
              })
              .where(eq(merchants.id, merchant.id));
            return {
              accepted: true,
              created: false,
              code: wasRejected
                ? ("CRM_APPLICATION_REAPPLIED" as const)
                : ("CRM_APPLICATION_ACCEPTED" as const),
              crmStatus: "pending" as const,
              merchantId: merchant.id,
              merchantNo: merchant.merchantNo,
            };
          }

          await tx
            .update(merchants)
            .set(profileFields)
            .where(eq(merchants.id, merchant.id));

          if (merchant.crmStatus === "pending") {
            // This exact same-owner identity refreshes its existing application,
            // allowing the portal to persist the same pending revision without creating a new merchant.
            return {
              accepted: true,
              created: false,
              code: "CRM_APPLICATION_UPDATED" as const,
              crmStatus: "pending" as const,
              merchantId: merchant.id,
              merchantNo: merchant.merchantNo,
            };
          }

          return {
            accepted: false,
            created: false,
            code: "CRM_ACCESS_DISABLED" as const,
            crmStatus: merchant.crmStatus,
            merchantId: merchant.id,
            merchantNo: merchant.merchantNo,
          };
        }

        const merchantNo = genMerchantNo(now);
        const result = await tx.insert(merchants).values({
          merchantNo,
          ...profileFields,
          businessLicense: creditCode,
          crmOwnerPortalUserId: portalUserId,
          status: "pending",
          source: "portal",
          submittedAt: now,
          crmStatus: "pending",
          crmAppliedAt: now,
          crmNote: input.note ?? null,
        });
        const insertId =
          (result as unknown as [{ insertId: number }])[0]?.insertId ?? 0;
        return {
          accepted: true,
          created: true,
          code: "CRM_APPLICATION_ACCEPTED" as const,
          crmStatus: "pending" as const,
          merchantId: insertId,
          merchantNo,
        };
      })
    );
  } catch (error) {
    const mysqlError = error as {
      errno?: number;
      code?: string;
      sqlState?: string;
      cause?: { errno?: number; code?: string; sqlState?: string };
    };
    const retryableConflict =
      mysqlError.errno === 1213 ||
      mysqlError.code === "ER_LOCK_DEADLOCK" ||
      mysqlError.sqlState === "40001" ||
      mysqlError.cause?.errno === 1213 ||
      mysqlError.cause?.code === "ER_LOCK_DEADLOCK" ||
      mysqlError.cause?.sqlState === "40001";
    if (retryableConflict && retryAttempt < 2) {
      await new Promise(resolve =>
        setTimeout(resolve, 15 * (retryAttempt + 1))
      );
      return submitCrmApplication(
        { ...input, creditCode, portalUserId },
        retryAttempt + 1
      );
    }
    const duplicate =
      mysqlError.errno === 1062 ||
      mysqlError.code === "ER_DUP_ENTRY" ||
      mysqlError.cause?.errno === 1062 ||
      mysqlError.cause?.code === "ER_DUP_ENTRY";
    if (!duplicate) throw error;

    const rows = await db
      .select()
      .from(merchants)
      .where(eq(merchants.businessLicense, creditCode))
      .limit(1);
    const merchant = rows[0];
    if (!merchant) throw error;
    return crmDuplicateOpeningResult(merchant.crmStatus);
  }
}

export type HkCrmApplicationInput = {
  registrationIdentifier: string;
  registrationData: HkRegistrationData;
  documents: HkRegistrationDocuments;
  documentVerification?: HkDocumentVerification;
  /** Main-site HK submission ledger identity; a replay must retain this payload hash. */
  submissionId: string;
  payloadHash: string;
  portalUserId: string;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  agreementAccepted: true;
  agreementVersion: string;
  agreementHash: string;
  salesOwner?: string | null;
  salesOwnerCode?: string | null;
};

export type AdminCrmApplicationResult = {
  accepted: boolean;
  created: boolean;
  code: string;
  crmStatus: MerchantCrmStatus | "none";
  merchantId?: number;
  merchantNo?: string;
  message?: string;
};

/**
 * 香港注册公司 ERP 申请。身份永远是 HK:<8 位 BRN>，不借用 businessLicense / creditCode。
 * 主站在调用前验证附件私有证据 owner；本层再次校验身份、字段、协议与不可越权的键前缀。
 */
export async function submitHkCrmApplication(
  input: HkCrmApplicationInput
): Promise<AdminCrmApplicationResult> {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const portalUserId = normalizePortalUserId(input.portalUserId);
  if (!portalUserId) {
    return {
      accepted: false,
      created: false,
      code: "CRM_ACCOUNT_REQUIRED",
      crmStatus: "none",
      message: "请先登录前台账号后再提交企业开通申请",
    };
  }
  if (
    input.agreementAccepted !== true ||
    input.agreementVersion !== ENTERPRISE_SERVICE_AGREEMENT_VERSION ||
    input.agreementHash !== ENTERPRISE_SERVICE_AGREEMENT_HASH
  ) {
    throw new Error("HK_ENTERPRISE_AGREEMENT_INVALID");
  }
  const submissionId = normalizeHkSubmissionId(input.submissionId);
  const payloadHash = normalizeHkPayloadHash(input.payloadHash);
  if (!submissionId || !payloadHash)
    throw new Error("HK_SUBMISSION_LEDGER_INVALID");
  const parsed = hkRegistrationDataSchema.parse(input.registrationData);
  const identity = hkRegistrationIdentifier(parsed.brn);
  if (input.registrationIdentifier.trim().toUpperCase() !== identity) {
    throw new Error("HK_REGISTRATION_IDENTIFIER_MISMATCH");
  }
  if (!input.documents?.BR || !input.documents.BANK) {
    throw new Error("HK_REQUIRED_DOCUMENTS_MISSING");
  }
  const documents: HkRegistrationDocuments = {
    BR: {
      objectKey: assertHkDocumentObjectKey(
        input.documents.BR.objectKey,
        portalUserId,
        "BR"
      ),
      fileName: input.documents.BR.fileName.trim(),
    },
    BANK: {
      objectKey: assertHkDocumentObjectKey(
        input.documents.BANK.objectKey,
        portalUserId,
        "BANK"
      ),
      fileName: input.documents.BANK.fileName.trim(),
    },
    ...(input.documents.CI
      ? {
          CI: {
            objectKey: assertHkDocumentObjectKey(
              input.documents.CI.objectKey,
              portalUserId,
              "CI"
            ),
            fileName: input.documents.CI.fileName.trim(),
          },
        }
      : {}),
  };
  if (
    Object.values(documents).some(
      document => !document.fileName || document.fileName.length > 255
    )
  ) {
    throw new Error("HK_DOCUMENT_FILE_NAME_INVALID");
  }
  const verification = input.documentVerification;
  if (verification) {
    for (const kind of ["BR", "BANK"] as const) {
      const value = verification[kind];
      if (
        !value ||
        !normalizeHkSubmissionId(value.documentId) ||
        !["recognized", "failed"].includes(value.ocrStatus) ||
        !["ocr-assisted", "manual-classification-required"].includes(
          value.classification
        )
      )
        throw new Error("HK_DOCUMENT_CLASSIFICATION_INVALID");
    }
  }
  // CI verification is evidence of a real optional file, never a placeholder
  // OCR row.  The router supplies BR/BANK verification on every new request;
  // this server-side guard also protects direct/internal callers.
  const ciVerification = verification?.CI;
  if (documents.CI && !ciVerification)
    throw new Error("HK_DOCUMENT_CLASSIFICATION_INVALID");
  if (!documents.CI && ciVerification)
    throw new Error("HK_DOCUMENT_CLASSIFICATION_INVALID");
  if (
    ciVerification &&
    (!normalizeHkSubmissionId(ciVerification.documentId) ||
      !["recognized", "failed"].includes(ciVerification.ocrStatus) ||
      !["ocr-assisted", "manual-classification-required"].includes(
        ciVerification.classification
      ))
  ) {
    throw new Error("HK_DOCUMENT_CLASSIFICATION_INVALID");
  }
  const pendingData = {
    ...buildPendingHkRegistration(parsed, documents, {
      submissionId,
      payloadHash,
    }),
    ...(verification ? { documentVerification: verification } : {}),
  };
  const now = new Date();
  const profileFields = {
    companyName: parsed.companyName,
    companyType: "香港注册公司",
    companyRole: parsed.companyRole || null,
    registeredAddress: parsed.regAddress,
    establishedDate: parsed.establishedAt
      ? new Date(`${parsed.establishedAt}T00:00:00+08:00`)
      : null,
    settlementAccountName: parsed.bankAccountName,
    settlementAccount: parsed.bankAccountNumber,
    settlementBank: parsed.bankName,
    contactName: input.contactName?.trim() || null,
    contactPhone: input.contactPhone?.trim() || null,
    contactEmail: input.contactEmail?.trim() || null,
    agreementStatus: "signed" as const,
    registrationRegion: "HK" as const,
    registrationIdentifier: identity,
    ...(input.salesOwner !== undefined ? { salesOwner: input.salesOwner } : {}),
    ...(input.salesOwnerCode !== undefined
      ? { salesOwnerCode: input.salesOwnerCode }
      : {}),
  };

  try {
    return await withCrmDuplicateRegistrationLock(() =>
      db.transaction(async tx => {
        const [existing] = await tx
          .select()
          .from(merchants)
          .where(eq(merchants.registrationIdentifier, identity))
          .limit(1)
          .for("update");
        const existingOwner = existing
          ? normalizePortalUserId(existing.crmOwnerPortalUserId)
          : null;
        const duplicate = await findCrmDuplicateRegistrationConflict(tx, {
          identity,
          companyNames: [parsed.companyName, parsed.chineseName],
          crmOwnerPortalUserId: portalUserId,
          licenseObjectKey: documents.BR.objectKey,
          currentMerchantId:
            existing &&
            (existingOwner === portalUserId ||
              (!existingOwner && existing.crmStatus === "none"))
              ? existing.id
              : undefined,
        });
        if (duplicate)
          return crmDuplicateOpeningResult(existing?.crmStatus ?? "none");
        if (!existing) {
          const merchantNo = genMerchantNo(now);
          const result = await tx.insert(merchants).values({
            merchantNo,
            ...profileFields,
            businessLicense: null,
            registrationData: null,
            registrationPendingData: pendingData,
            hkSubmissionId: submissionId,
            hkPayloadHash: payloadHash,
            licenseObjectKey: documents.BR.objectKey,
            ciObjectKey: documents.CI?.objectKey ?? null,
            bankDocumentObjectKey: documents.BANK.objectKey,
            crmOwnerPortalUserId: portalUserId,
            status: "pending",
            source: "portal",
            submittedAt: now,
            crmStatus: "pending",
            crmAppliedAt: now,
          });
          const merchantId =
            (result as unknown as [{ insertId: number }])[0]?.insertId ?? 0;
          return {
            accepted: true,
            created: true,
            code: "HK_CRM_APPLICATION_ACCEPTED",
            crmStatus: "pending",
            merchantId,
            merchantNo,
          };
        }
        if (existing.registrationRegion !== "HK")
          throw new Error("HK_REGISTRATION_REGION_CONFLICT");
        const owner = normalizePortalUserId(existing.crmOwnerPortalUserId);
        if (owner && owner !== portalUserId) {
          return {
            accepted: false,
            created: false,
            code:
              existing.crmStatus === "pending"
                ? "CRM_COMPANY_APPLICATION_PENDING"
                : "CRM_COMPANY_ALREADY_BOUND",
            crmStatus: existing.crmStatus,
            merchantId: existing.id,
            merchantNo: existing.merchantNo,
            message: getCrmCompanyConflictMessage(
              existing.crmStatus,
              "该香港企业已绑定其他前台账号，请联系企业管理员或平台客服"
            ),
          };
        }
        if (existing.crmStatus === "enabled") {
          return crmDuplicateOpeningResult(existing.crmStatus);
        }
        if (existing.hkSubmissionId === submissionId) {
          if (existing.hkPayloadHash !== payloadHash)
            throw new Error("HK_SUBMISSION_PAYLOAD_CONFLICT");
          return {
            accepted: true,
            created: false,
            code: "HK_CRM_APPLICATION_IDEMPOTENT",
            crmStatus: existing.crmStatus,
            merchantId: existing.id,
            merchantNo: existing.merchantNo,
            message: "该香港企业提交已受理，未重复覆盖现有审核资料",
          };
        }
        const effective =
          existing.crmStatus === "disabled" || existing.status === "approved";
        if (effective) {
          // 已开通/暂停企业的有效资料、有效附件和 CRM 状态绝不被一次重新提交覆盖；留待人工审核。
          await tx
            .update(merchants)
            .set({
              registrationPendingData: pendingData,
              hkSubmissionId: submissionId,
              hkPayloadHash: payloadHash,
            })
            .where(eq(merchants.id, existing.id));
          return {
            accepted: true,
            created: false,
            code: "HK_CRM_PROFILE_REVIEW_PENDING",
            crmStatus: existing.crmStatus,
            merchantId: existing.id,
            merchantNo: existing.merchantNo,
            message:
              "新的香港注册资料已保存为待审核草稿，当前生效资料与 ERP 状态未变更",
          };
        }

        await tx
          .update(merchants)
          .set({
            ...profileFields,
            businessLicense: null,
            registrationData: null,
            registrationPendingData: pendingData,
            hkSubmissionId: submissionId,
            hkPayloadHash: payloadHash,
            licenseObjectKey: documents.BR.objectKey,
            ciObjectKey: documents.CI?.objectKey ?? null,
            bankDocumentObjectKey: documents.BANK.objectKey,
            crmOwnerPortalUserId: owner ?? portalUserId,
            crmStatus: "pending",
            crmAppliedAt: now,
            status: "pending",
            source: "portal",
            submittedAt: now,
          })
          .where(eq(merchants.id, existing.id));
        return {
          accepted: true,
          created: false,
          code:
            existing.crmStatus === "pending"
              ? "HK_CRM_APPLICATION_UPDATED"
              : existing.crmStatus === "rejected"
                ? "HK_CRM_APPLICATION_REAPPLIED"
                : "HK_CRM_APPLICATION_ACCEPTED",
          crmStatus: "pending",
          merchantId: existing.id,
          merchantNo: existing.merchantNo,
        };
      })
    );
  } catch (error) {
    const mysqlError = error as {
      errno?: number;
      code?: string;
      cause?: { errno?: number; code?: string };
    };
    const duplicate =
      mysqlError.errno === 1062 ||
      mysqlError.code === "ER_DUP_ENTRY" ||
      mysqlError.cause?.errno === 1062 ||
      mysqlError.cause?.code === "ER_DUP_ENTRY";
    if (!duplicate) throw error;
    // A concurrent first submit won the unique HK identity. Re-read it once;
    // never retry an insert or overwrite the winner's pending/effective data.
    const [raced] = await db
      .select()
      .from(merchants)
      .where(eq(merchants.registrationIdentifier, identity))
      .limit(1);
    if (!raced || raced.registrationRegion !== "HK") throw error;
    return crmDuplicateOpeningResult(raced.crmStatus);
  }
}

/**
 * HK registration review is deliberately separate from ERP enablement.  The
 * reviewer promotes pending data atomically; an ERP enable later verifies this
 * reviewed state and never treats an upload as approval.
 */
export async function reviewHkRegistrationDraft(input: {
  merchantId: number;
  decision: "approved" | "rejected";
  note?: string | null;
  expectedSubmissionId: string;
  expectedPayloadHash: string;
  /** Internal reviewer acknowledgement; this is not an official attestation. */
  confirmed?: boolean;
  actor?: MaterialAuditActor;
  /** undefined means super-admin; a concrete array is formal-owner scope only. */
  allowedSalesStaffCodes?: string[];
}) {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_NOT_AVAILABLE");
  const note = input.note?.trim() || null;
  if (input.decision === "rejected" && !note)
    throw new Error("HK_REVIEW_NOTE_REQUIRED");
  if (input.decision === "approved" && input.confirmed !== true)
    throw new Error("HK_REVIEW_CONFIRMATION_REQUIRED");
  return db.transaction(async tx => {
    const [merchant] = await tx
      .select()
      .from(merchants)
      .where(eq(merchants.id, input.merchantId))
      .limit(1)
      .for("update");
    if (!merchant) throw new Error("MERCHANT_NOT_FOUND");
    // The router lookup is only non-enumerating UX. Enforce the same
    // formal-owner scope after this transaction has locked the current row.
    if (
      !cnReviewOwnerInScope(
        merchant.salesOwnerCode,
        input.allowedSalesStaffCodes
      )
    ) {
      throw new Error("MERCHANT_NOT_FOUND");
    }
    if (merchant.registrationRegion !== "HK")
      throw new Error("HK_REGISTRATION_REQUIRED");
    const identity = merchantRegistrationIdentity(merchant);
    const pending = parsePendingHkRegistration(
      merchant.registrationPendingData
    );
    if (!identity || !pending)
      throw new Error("HK_PENDING_REGISTRATION_NOT_FOUND");
    // This locked local record is the first CAS boundary. It must reject a
    // reviewer action for an older candidate before reading or updating the
    // cross-database company records.
    if (
      pending.submissionId !== input.expectedSubmissionId ||
      pending.payloadHash !== input.expectedPayloadHash ||
      merchant.hkSubmissionId !== input.expectedSubmissionId ||
      merchant.hkPayloadHash !== input.expectedPayloadHash
    ) {
      throw new Error("HK_REVIEW_VERSION_CHANGED");
    }
    // Date/BRN rules are re-evaluated at the moment of human decision.
    const registration = hkRegistrationDataSchema.parse(pending.registration);
    if (hkRegistrationIdentifier(registration.brn) !== identity)
      throw new Error("HK_REGISTRATION_DATA_INVALID");

    const effective = parseStoredHkRegistration(merchant.registrationData);
    const crmOwner = normalizePortalUserId(merchant.crmOwnerPortalUserId);
    if (!crmOwner) throw new Error("HK_PLATFORM_DRAFT_PROMOTION_FAILED");
    const candidateCi =
      pending.documentObjectKeys.CI && pending.documents.CI
        ? {
            objectKey: assertStoredHkDocumentObjectKey(
              pending.documentObjectKeys.CI,
              "CI"
            ),
            fileName: pending.documents.CI.fileName,
          }
        : undefined;
    // A profile resubmission may omit optional CI. In that case, promote the
    // already-effective CI record as-is rather than deleting it or inventing a
    // first-submission CI record. Stored-key validation admits only the
    // original immutable private namespace; it never reuses a caller key.
    const effectiveCi =
      !candidateCi && effective?.documents.CI && merchant.ciObjectKey
        ? {
            objectKey: assertStoredHkDocumentObjectKey(
              merchant.ciObjectKey,
              "CI"
            ),
            fileName: effective.documents.CI.fileName,
          }
        : undefined;
    const promotedCi = candidateCi ?? effectiveCi;

    /*
     * `companies.userId` is the immutable data owner and can legitimately be
     * the original submitter after an ERP-owner rebind. Review / enable must
     * instead bind to the enterprise's current super administrator.
     */
    const platformResult = (await tx.execute(sql`
      SELECT company.id, enterprise.id AS enterpriseId, company.registrationData, company.pendingDraft,
             company.licenseObjectKey, company.licenseFileName,
             company.bankLicenseObjectKey, company.bankLicenseFileName,
             company.certLevel, company.reviewStatus, company.registrationSubmissionId, company.registrationPayloadHash,
             CAST(enterprise.superAdminUserId AS CHAR) AS enterpriseOwnerUserId
        FROM ${sql.raw(PLATFORM_DB)}.companies AS company
        INNER JOIN ${sql.raw(PLATFORM_DB)}.enterprises AS enterprise
          ON enterprise.id = company.enterpriseId
       WHERE company.registrationRegion = 'HK'
         AND company.registrationIdentifier = ${identity}
         AND CAST(enterprise.superAdminUserId AS CHAR) = ${crmOwner}
       LIMIT 2
       FOR UPDATE
    `)) as unknown as [
      [
        {
          id: number;
          enterpriseId: number;
          registrationData: unknown;
          pendingDraft: unknown;
          licenseObjectKey: string | null;
          licenseFileName: string | null;
          bankLicenseObjectKey: string | null;
          bankLicenseFileName: string | null;
          certLevel: string;
          reviewStatus: string;
          registrationSubmissionId: string | null;
          registrationPayloadHash: string | null;
          enterpriseOwnerUserId: string | null;
        },
      ],
      unknown,
    ];
    const platformCompanies = platformResult[0] ?? [];
    const platformCompany = platformCompanies[0];
    if (
      platformCompanies.length !== 1 ||
      !platformCompany ||
      String(platformCompany.enterpriseOwnerUserId ?? "") !== crmOwner
    ) {
      throw new Error("HK_PLATFORM_DRAFT_PROMOTION_FAILED");
    }

    const pendingDraft = decodeJsonValue<Record<string, unknown>>(
      platformCompany.pendingDraft,
      null
    );
    const isResubmission = pendingDraft !== null;
    const sourceFields = pendingDraft ?? platformCompany;
    const mainCandidate = sourceFields.registrationData;
    const mainRegistration = hkRegistrationDataSchema.safeParse(mainCandidate);
    const mainBrObjectKey =
      typeof sourceFields.licenseObjectKey === "string"
        ? sourceFields.licenseObjectKey.trim()
        : "";
    const mainBrFileName =
      typeof sourceFields.licenseFileName === "string"
        ? sourceFields.licenseFileName.trim()
        : "";
    const mainBankObjectKey =
      typeof sourceFields.bankLicenseObjectKey === "string"
        ? sourceFields.bankLicenseObjectKey.trim()
        : "";
    const mainBankFileName =
      typeof sourceFields.bankLicenseFileName === "string"
        ? sourceFields.bankLicenseFileName.trim()
        : "";
    if (
      platformCompany.registrationSubmissionId !== pending.submissionId ||
      platformCompany.registrationPayloadHash !== pending.payloadHash ||
      !mainRegistration.success ||
      canonicalHkRegistration(mainRegistration.data) !==
        canonicalHkRegistration(registration) ||
      mainBrObjectKey !== pending.documentObjectKeys.BR ||
      mainBrFileName !== pending.documents.BR.fileName ||
      mainBankObjectKey !== pending.documentObjectKeys.BANK ||
      mainBankFileName !== pending.documents.BANK.fileName
    ) {
      throw new Error("HK_PLATFORM_DRAFT_PROMOTION_FAILED");
    }
    // CI is held by the backend private-document store rather than the main
    // site's pendingDraft. A supplied CI was validated above; no CI evidence
    // is expected or manufactured for a CI-omitted candidate.

    const expectedPendingDraft = isResubmission
      ? JSON.stringify(pendingDraft)
      : null;
    const reviewGuard = isResubmission
      ? sql`AND company.reviewStatus = 'pending'
            AND company.pendingDraft IS NOT NULL
            AND JSON_CONTAINS(company.pendingDraft, CAST(${expectedPendingDraft} AS JSON))
            AND JSON_CONTAINS(CAST(${expectedPendingDraft} AS JSON), company.pendingDraft)`
      : sql`AND company.reviewStatus = 'pending' AND company.pendingDraft IS NULL`;
    const platformCompanyWhere = sql`
      company.id = ${platformCompany.id}
      AND company.registrationRegion = 'HK'
      AND company.registrationIdentifier = ${identity}
      AND company.registrationSubmissionId = ${pending.submissionId}
      AND company.registrationPayloadHash = ${pending.payloadHash}
      AND CAST(enterprise.superAdminUserId AS CHAR) = ${crmOwner}
      ${reviewGuard}
    `;

    if (input.decision === "approved") {
      const companyResult = (await tx.execute(sql`
        UPDATE ${sql.raw(PLATFORM_DB)}.companies AS company
        INNER JOIN ${sql.raw(PLATFORM_DB)}.enterprises AS enterprise
          ON enterprise.id = company.enterpriseId
           SET company.registrationData = CAST(${canonicalHkRegistration(registration)} AS JSON),
               company.companyName = ${registration.companyName},
               company.companyType = ${registration.businessNature},
               company.companyRole = ${registration.companyRole || null},
               company.regAddress = ${registration.regAddress},
               company.establishedAt = ${registration.establishedAt || null},
               company.bankName = ${registration.bankName},
               company.bankAccountName = ${registration.bankAccountName},
               company.bankAccountNumber = ${registration.bankAccountNumber},
               company.salesOwner = ${registration.salesOwner || null},
               company.salesOwnerCode = ${registration.salesOwnerCode || null},
               company.licenseObjectKey = ${pending.documentObjectKeys.BR},
               company.licenseFileName = ${pending.documents.BR.fileName},
               company.bankLicenseObjectKey = ${pending.documentObjectKeys.BANK},
               company.bankLicenseFileName = ${pending.documents.BANK.fileName},
               company.pendingDraft = NULL,
               company.reviewStatus = 'approved',
               company.certLevel = CASE WHEN company.certLevel = 'premium' THEN 'premium' ELSE 'certified' END,
               company.rejectReason = NULL,
               company.reviewedAt = NOW(),
               company.merchantSinceAt = COALESCE(company.merchantSinceAt, NOW())
         WHERE ${platformCompanyWhere}
      `)) as unknown as [{ affectedRows?: number }, unknown];
      if (Number(companyResult[0]?.affectedRows ?? 0) !== 1) {
        throw new Error("HK_PLATFORM_DRAFT_PROMOTION_FAILED");
      }
      // Keep the unified enterprise name in sync only after the candidate has
      // passed the guarded company promotion. The SELECT FOR UPDATE above has
      // already locked and verified this enterprise's current owner/version;
      // MySQL may report zero changed rows when the name is identical, so that
      // is intentionally not interpreted as a failed update.
      await tx.execute(sql`
        UPDATE ${sql.raw(PLATFORM_DB)}.enterprises AS enterprise
           SET enterprise.companyName = ${registration.companyName}
         WHERE enterprise.id = ${platformCompany.enterpriseId}
           AND CAST(enterprise.superAdminUserId AS CHAR) = ${crmOwner}
      `);
      // merchantSinceAt and companies.userId are deliberately absent: both are stable
      // lifecycle/data-owner attributes and review only promotes the registration fields.
      await tx
        .update(merchants)
        .set({
          companyName: registration.companyName,
          companyType: "香港注册公司",
          companyRole: registration.companyRole || null,
          registeredAddress: registration.regAddress,
          establishedDate: registration.establishedAt
            ? new Date(`${registration.establishedAt}T00:00:00+08:00`)
            : null,
          settlementAccountName: registration.bankAccountName,
          settlementAccount: registration.bankAccountNumber,
          settlementBank: registration.bankName,
          salesOwner: registration.salesOwner || null,
          salesOwnerCode: registration.salesOwnerCode || null,
          registrationData: buildStoredHkRegistration(
            registration,
            {
              BR: {
                objectKey: pending.documentObjectKeys.BR,
                fileName: pending.documents.BR.fileName,
              },
              BANK: {
                objectKey: pending.documentObjectKeys.BANK,
                fileName: pending.documents.BANK.fileName,
              },
              ...(promotedCi ? { CI: promotedCi } : {}),
            },
            {
              submissionId: pending.submissionId,
              payloadHash: pending.payloadHash,
            }
          ),
          registrationPendingData: null,
          licenseObjectKey: pending.documentObjectKeys.BR,
          ciObjectKey: promotedCi?.objectKey ?? null,
          bankDocumentObjectKey: pending.documentObjectKeys.BANK,
          status: "approved",
          reviewNote: note,
          reviewedBy: input.actor?.operatorId ?? null,
          reviewedAt: new Date(),
        })
        .where(eq(merchants.id, merchant.id));
    } else {
      const companyResult = (await tx.execute(sql`
        UPDATE ${sql.raw(PLATFORM_DB)}.companies AS company
        INNER JOIN ${sql.raw(PLATFORM_DB)}.enterprises AS enterprise
          ON enterprise.id = company.enterpriseId
           SET company.pendingDraft = NULL,
               company.reviewStatus = ${effective ? "approved" : "rejected"},
               company.certLevel = ${effective ? sql`company.certLevel` : "pending"},
               company.rejectReason = ${note},
               company.reviewedAt = NOW()
         WHERE ${platformCompanyWhere}
      `)) as unknown as [{ affectedRows?: number }, unknown];
      if (Number(companyResult[0]?.affectedRows ?? 0) !== 1) {
        throw new Error("HK_PLATFORM_DRAFT_PROMOTION_FAILED");
      }
      await tx
        .update(merchants)
        .set({
          registrationPendingData: null,
          ...(effective
            ? {}
            : {
                licenseObjectKey: null,
                ciObjectKey: null,
                bankDocumentObjectKey: null,
                status: "supplement" as const,
              }),
          reviewNote: note,
          reviewedBy: input.actor?.operatorId ?? null,
          reviewedAt: new Date(),
        })
        .where(eq(merchants.id, merchant.id));
    }
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: `merchant.hk-registration.review.${input.decision}`,
      module: "merchants",
      targetType: "merchant",
      targetId: String(merchant.id),
      beforeValue: {
        crmStatus: merchant.crmStatus,
        registrationRegion: "HK",
        identity,
        submissionId: pending.submissionId,
        payloadHash: pending.payloadHash,
        hadEffectiveRegistration: Boolean(effective),
        hadPendingRegistration: true,
      },
      afterValue: {
        crmStatus: merchant.crmStatus,
        registrationRegion: "HK",
        identity,
        submissionId: pending.submissionId,
        payloadHash: pending.payloadHash,
        manualConfirmation: input.decision === "approved" ? true : null,
        promoted: input.decision === "approved",
        pendingCleared: true,
      },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      result: "success",
      note,
    });
    return {
      success: true as const,
      decision: input.decision,
      crmStatus: merchant.crmStatus,
    };
  });
}

/** 后台：设置商户 ERP 开通状态（enabled=通过 rejected=拒绝 disabled=暂停） */
export type MerchantCrmStatusInput = {
  merchantId: number;
  crmStatus: MerchantCrmStatus;
  portalUserId?: string | null;
  note?: string | null;
  actor?: MaterialAuditActor;
  /** undefined means super-admin; a concrete array is formal-owner scope only. */
  allowedSalesStaffCodes?: string[];
};

export type MerchantReviewTransaction = Parameters<Parameters<NonNullable<Awaited<ReturnType<typeof getDb>>>["transaction"]>[0]>[0];

/** Internal composition only: caller owns the transaction and enable carrier lock. */
export function buildMerchantPlatformCrmSyncPayload(
  merchant: {
    registrationRegion?: string | null;
    registrationIdentifier?: string | null;
    businessLicense?: string | null;
  },
  ownerToKeep: string | null | undefined,
  crmStatus: MerchantCrmStatus,
): PlatformCrmAccessSyncInput | null {
  const crmAccess = crmStatus === "enabled";
  const crmOwnerPortalUserId = normalizeCrmPortalUserId(ownerToKeep);
  const isHk = merchant.registrationRegion === "HK";
  const identity = merchantRegistrationIdentity({
    registrationRegion: isHk ? "HK" : "CN",
    registrationIdentifier: merchant.registrationIdentifier ?? null,
    businessLicense: merchant.businessLicense ?? null,
  });
  const registrationIdentifier =
    isHk && identity && /^HK:\d{8}$/.test(identity) ? identity : undefined;
  const creditCode =
    !isHk
      ? normalizeCreditCode(merchant.businessLicense || "") || undefined
      : undefined;
  if (!registrationIdentifier && !creditCode && !crmOwnerPortalUserId) {
    return null;
  }
  return {
    ...(creditCode ? { creditCode } : {}),
    ...(registrationIdentifier ? { registrationIdentifier } : {}),
    ...(crmOwnerPortalUserId ? { crmOwnerPortalUserId } : {}),
    crmAccess,
  };
}

async function syncPlatformCrmAccessInTx(
  tx: MerchantReviewTransaction,
  payload: PlatformCrmAccessSyncInput | null,
) {
  if (!payload) return;
  const predicates: SQL[] = [];
  if (
    payload.crmOwnerPortalUserId &&
    /^[1-9]\d*$/.test(payload.crmOwnerPortalUserId)
  ) {
    predicates.push(sql`u.id = ${Number(payload.crmOwnerPortalUserId)}`);
  }
  const activeMemberClause = payload.crmAccess
    ? sql` AND em.status = 'active'`
    : sql``;
  if (payload.registrationIdentifier) {
    predicates.push(sql`EXISTS (
      SELECT 1 FROM ${sql.raw(PLATFORM_DB)}.enterprises e
      WHERE e.registrationRegion = 'HK'
        AND e.registrationIdentifier = ${payload.registrationIdentifier}
        AND (
          e.crmDataOwnerUserId = u.id
          OR e.superAdminUserId = u.id
          OR EXISTS (
            SELECT 1 FROM ${sql.raw(PLATFORM_DB)}.enterprise_members em
            WHERE em.enterpriseId = e.id AND em.userId = u.id${activeMemberClause}
          )
        )
    )`);
    predicates.push(sql`EXISTS (
      SELECT 1 FROM ${sql.raw(PLATFORM_DB)}.companies c
      WHERE c.registrationRegion = 'HK'
        AND c.registrationIdentifier = ${payload.registrationIdentifier}
        AND c.userId = u.id
    )`);
  } else if (payload.creditCode) {
    predicates.push(sql`EXISTS (
      SELECT 1 FROM ${sql.raw(PLATFORM_DB)}.enterprises e
      WHERE e.registrationRegion = 'CN'
        AND UPPER(REPLACE(e.creditCode, ' ', '')) = ${payload.creditCode}
        AND (
          e.crmDataOwnerUserId = u.id
          OR e.superAdminUserId = u.id
          OR EXISTS (
            SELECT 1 FROM ${sql.raw(PLATFORM_DB)}.enterprise_members em
            WHERE em.enterpriseId = e.id AND em.userId = u.id${activeMemberClause}
          )
        )
    )`);
    predicates.push(sql`EXISTS (
      SELECT 1 FROM ${sql.raw(PLATFORM_DB)}.companies c
      WHERE c.registrationRegion = 'CN'
        AND UPPER(REPLACE(c.creditCode, ' ', '')) = ${payload.creditCode}
        AND c.userId = u.id
    )`);
  }
  if (predicates.length === 0) return;
  // Only sync users.crmAccess (ERP status); never touch users.loginDisabled.
  await tx.execute(sql`
    UPDATE ${sql.raw(PLATFORM_DB)}.users u
       SET u.crmAccess = ${payload.crmAccess ? 1 : 0}
     WHERE ${sql.join(predicates, sql` OR `)}
  `);
}

/** Internal composition only: caller owns the transaction and enable carrier lock. */
export async function setMerchantCrmStatusTx(
  tx: MerchantReviewTransaction,
  input: MerchantCrmStatusInput,
  onPlatformSyncPayload?: (payload: PlatformCrmAccessSyncInput | null) => void,
) {
  const normalizedNote = input.note?.trim() || null;
  if (
    (input.crmStatus === "disabled" || input.crmStatus === "rejected") &&
    !normalizedNote
  ) {
    throw new Error(
      input.crmStatus === "disabled"
        ? "暂停 ERP 必须填写原因"
        : "拒绝 ERP 申请必须填写原因"
    );
  }

      const rows = await tx
        .select()
        .from(merchants)
        .where(eq(merchants.id, input.merchantId))
        .limit(1)
        .for("update");
      const merchant = rows[0];
      if (!merchant) throw new Error("商户不存在");
      // A preliminary router lookup cannot authorize a later write after sales
      // ownership changes. Recheck the current formal owner while row-locked for
      // every CRM state transition; [] intentionally grants no authority.
      if (
        !cnReviewOwnerInScope(
          merchant.salesOwnerCode,
          input.allowedSalesStaffCodes
        )
      ) {
        throw new Error("MERCHANT_NOT_FOUND");
      }

      const fromStatus = merchant.crmStatus as MerchantCrmStatus;
      assertMerchantCrmStatusTransition(fromStatus, input.crmStatus);
      const decision = decideMerchantCrmGrant(merchant, input);
      const ownerToKeep =
        decision.kind === "enable"
          ? decision.ownerToBind
          : decision.existingOwner;
      if (input.crmStatus === "enabled") {
        if (merchant.registrationRegion !== "HK") {
          assertCrmLicenseEvidence(
            {
              storedPrivateLicenseObjectKey: merchant.licenseObjectKey,
              storedLegacyLicenseImageUrl: merchant.licenseImageUrl,
            },
            "开通 ERP 前必须上传营业执照"
          );
        }
        const duplicate = await findCrmDuplicateRegistrationConflict(tx, {
          identity: merchantRegistrationIdentity(merchant),
          companyNames: crmDuplicateNamesFromMerchant(merchant),
          crmOwnerPortalUserId: ownerToKeep,
          licenseObjectKey: merchant.licenseObjectKey,
          currentMerchantId: merchant.id,
        });
        if (duplicate) {
          return {
            success: false as const,
            code: CRM_DUPLICATE_OPENING_CODE,
            message: CRM_DUPLICATE_OPENING_MESSAGE,
            crmOwnerPortalUserId: ownerToKeep,
          };
        }
        if (merchant.registrationRegion === "CN") {
          const creditCode =
            merchant.businessLicense?.replace(/\s+/g, "").toUpperCase() || "";
          if (merchant.status !== "approved" || !ownerToKeep || !creditCode) {
            throw Object.assign(new Error("CN_PLATFORM_REVIEW_OR_OWNER_INVALID"), {
              reason: merchant.status !== "approved" ? "CN_REGISTRATION_NOT_APPROVED" : "CN_OWNER_OR_SUBJECT_INVALID",
            });
          }
          const platformCompanies = mysqlRawRows(
            await tx.execute(sql`
              SELECT CAST(enterprise.superAdminUserId AS CHAR) AS superAdminUserId,
                 CAST(enterprise.crmDataOwnerUserId AS CHAR) AS dataOwnerUserId,
                 CAST(company.userId AS CHAR) AS companyUserId,
                 company.reviewStatus, company.pendingDraft
            FROM ${sql.raw(PLATFORM_DB)}.companies AS company
            INNER JOIN ${sql.raw(PLATFORM_DB)}.enterprises AS enterprise ON enterprise.id = company.enterpriseId
           WHERE company.registrationRegion = 'CN' AND enterprise.registrationRegion = 'CN'
             AND UPPER(REPLACE(company.creditCode, ' ', '')) = ${creditCode}
             AND UPPER(REPLACE(enterprise.creditCode, ' ', '')) = ${creditCode}
           LIMIT 2
           FOR UPDATE
            `),
            isCnCrmPlatformCompanyRow
          );
          const company = platformCompanies[0];
          if (
            platformCompanies.length !== 1 ||
            company?.reviewStatus !== "approved" ||
            company.pendingDraft !== null ||
            String(company.superAdminUserId ?? "") !== ownerToKeep ||
            String(company.dataOwnerUserId ?? "") !== ownerToKeep ||
            String(company.companyUserId ?? "") !== ownerToKeep
          ) {
            throw Object.assign(new Error("CN_PLATFORM_REVIEW_OR_OWNER_INVALID"), {
              reason: company && (company.reviewStatus !== "approved" || company.pendingDraft !== null)
                ? "CN_REGISTRATION_NOT_APPROVED" : "CN_OWNER_OR_SUBJECT_INVALID",
            });
          }
        }
      }
      if (
        input.crmStatus === "enabled" &&
        merchant.registrationRegion === "HK"
      ) {
        const registration = parseStoredHkRegistration(
          merchant.registrationData
        );
        if (
          !registration ||
          merchant.registrationIdentifier !==
            hkRegistrationIdentifier(registration.registration.brn)
        ) {
          throw new Error("HK_REGISTRATION_DATA_INVALID");
        }
        if (
          merchant.status !== "approved" ||
          !ownerToKeep ||
          !merchant.licenseObjectKey ||
          !merchant.bankDocumentObjectKey
        ) {
          throw new Error("HK_REQUIRED_DOCUMENTS_MISSING");
        }
        // Re-parse at enable time: expiry/date rules remain time-sensitive after the human draft review.
        hkRegistrationDataSchema.parse(registration.registration);
        assertStoredHkDocumentObjectKey(merchant.licenseObjectKey, "BR");
        if (merchant.ciObjectKey)
          assertStoredHkDocumentObjectKey(merchant.ciObjectKey, "CI");
        assertStoredHkDocumentObjectKey(merchant.bankDocumentObjectKey, "BANK");
        const identity = merchantRegistrationIdentity(merchant);
        if (!identity) throw new Error("HK_REGISTRATION_DATA_INVALID");
        const platformRows = (await tx.execute(sql`
        SELECT CAST(enterprise.superAdminUserId AS CHAR) AS ownerUserId, company.reviewStatus, company.pendingDraft,
               company.registrationSubmissionId, company.registrationPayloadHash
          FROM ${sql.raw(PLATFORM_DB)}.companies company
          INNER JOIN ${sql.raw(PLATFORM_DB)}.enterprises enterprise ON enterprise.id = company.enterpriseId
         WHERE company.registrationRegion = 'HK' AND company.registrationIdentifier = ${identity}
         LIMIT 2
         FOR UPDATE
      `)) as unknown as [
          [
            {
              ownerUserId: string | null;
              reviewStatus: string;
              pendingDraft: unknown;
              registrationSubmissionId: string | null;
              registrationPayloadHash: string | null;
            },
          ],
          unknown,
        ];
        const company = platformRows[0]?.[0];
        if (
          platformRows[0]?.length !== 1 ||
          company?.reviewStatus !== "approved" ||
          company.pendingDraft !== null ||
          String(company.ownerUserId ?? "") !== ownerToKeep ||
          company.registrationSubmissionId !== registration.submissionId ||
          company.registrationPayloadHash !== registration.payloadHash
        ) {
          throw new Error("HK_PLATFORM_REVIEW_OR_OWNER_INVALID");
        }
      }
      const ownerCondition =
        decision.kind === "enable"
          ? decision.expectedExistingOwner
            ? eq(merchants.crmOwnerPortalUserId, decision.expectedExistingOwner)
            : isNull(merchants.crmOwnerPortalUserId)
          : ownerToKeep
            ? eq(merchants.crmOwnerPortalUserId, ownerToKeep)
            : isNull(merchants.crmOwnerPortalUserId);

      const updateResult = await tx
        .update(merchants)
        .set({
          ...(decision.kind === "enable"
            ? { crmOwnerPortalUserId: ownerToKeep }
            : {}),
          crmStatus: input.crmStatus,
          ...(input.crmStatus === "enabled"
            ? { crmEnabledAt: merchant.crmEnabledAt ?? new Date() }
            : {}),
          ...(input.note !== undefined ? { crmNote: normalizedNote } : {}),
        })
        .where(
          and(
            eq(merchants.id, input.merchantId),
            eq(merchants.crmStatus, fromStatus),
            ownerCondition
          )
        );
      const affectedRows =
        (updateResult as unknown as [{ affectedRows?: number }])[0]
          ?.affectedRows ?? 0;

      if (affectedRows !== 1) {
        const latestRows = await tx
          .select()
          .from(merchants)
          .where(eq(merchants.id, input.merchantId))
          .limit(1);
        if (
          input.crmStatus !== "enabled" ||
          !isEquivalentEnabledBinding(latestRows[0], ownerToKeep ?? "")
        ) {
          throw new Error("商户 ERP 状态已变化，请刷新页面后重试");
        }
      }

      const latestRows = await tx
        .select()
        .from(merchants)
        .where(eq(merchants.id, input.merchantId))
        .limit(1);
      const latest = latestRows[0];
      await tx.insert(auditLogs).values({
        operatorId: input.actor?.operatorId ?? null,
        operatorName: input.actor?.operatorName ?? "system",
        operatorRole: input.actor?.operatorRole ?? "system",
        action: `merchant.crm.${crmStatusAction(fromStatus, input.crmStatus)}`,
        module: "merchants",
        targetType: "merchant",
        targetId: String(input.merchantId),
        beforeValue: {
          crmStatus: fromStatus,
          crmOwnerPortalUserId: normalizeCrmPortalUserId(
            merchant.crmOwnerPortalUserId
          ),
          crmNote: merchant.crmNote,
        },
        afterValue: {
          crmStatus: latest?.crmStatus ?? input.crmStatus,
          crmOwnerPortalUserId:
            normalizeCrmPortalUserId(latest?.crmOwnerPortalUserId) ??
            ownerToKeep,
          crmNote: latest?.crmNote ?? normalizedNote,
        },
        ipAddress: input.actor?.ipAddress ?? null,
        userAgent: input.actor?.userAgent ?? null,
        result: "success",
        note: normalizedNote,
      });

      const platformSyncPayload = buildMerchantPlatformCrmSyncPayload(
        latest ?? merchant,
        normalizeCrmPortalUserId(latest?.crmOwnerPortalUserId) ?? ownerToKeep,
        input.crmStatus,
      );
      await syncPlatformCrmAccessInTx(tx, platformSyncPayload);
      onPlatformSyncPayload?.(platformSyncPayload);

      return { success: true, crmOwnerPortalUserId: ownerToKeep };
}

export async function setMerchantCrmStatus(input: MerchantCrmStatusInput) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  let postCommitSync: PlatformCrmAccessSyncInput | null = null;
  const transaction = () =>
    db.transaction(tx =>
      setMerchantCrmStatusTx(tx, input, payload => {
        postCommitSync = payload;
      }),
    );
  // Only create/open/resume joins the MySQL carrier lock. Reject/disable retain
  // their original behavior and do not acquire a new serialization dependency.
  const result = await (input.crmStatus === "enabled"
    ? withCrmDuplicateRegistrationLock(transaction)
    : transaction());
  if (result.success && postCommitSync) {
    await notifyPlatformCrmAccessChanged(postCommitSync);
  }
  return result;
}

/** 后台专用：ERP 超级管理员换绑。普通开通/恢复接口永远不能修改既有 owner。 */
export async function rebindMerchantCrmOwner(input: {
  merchantId: number;
  expectedPortalUserId: string;
  newPortalUserId: string;
  reason: string;
  requestId: string;
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const expectedOwner = normalizeCrmPortalUserId(input.expectedPortalUserId);
  const newOwner = normalizeCrmPortalUserId(input.newPortalUserId);
  const reason = input.reason.trim();
  const requestId = input.requestId.trim();
  if (!expectedOwner) throw new Error("当前超级管理员用户 ID 不能为空");
  if (!newOwner) throw new Error("新超级管理员用户 ID 不能为空");
  if (reason.length < 2) throw new Error("换绑原因至少需要 2 个字符");
  if (!requestId) throw new Error("换绑请求号不能为空");

  return db.transaction(async tx => {
    const existingRequest = (
      await tx
        .select()
        .from(crmOwnerRebindLogs)
        .where(eq(crmOwnerRebindLogs.requestId, requestId))
        .limit(1)
    )[0];
    if (existingRequest) {
      if (
        existingRequest.merchantId !== input.merchantId ||
        existingRequest.expectedOwnerPortalUserId !== expectedOwner ||
        existingRequest.nextOwnerPortalUserId !== newOwner
      ) {
        throw new Error("换绑请求号已用于其他操作");
      }
      return {
        success: true,
        idempotent: true,
        requestId,
        merchantId: input.merchantId,
        previousPortalUserId: expectedOwner,
        crmOwnerPortalUserId: newOwner,
        platformSyncStatus: existingRequest.platformSyncStatus,
      };
    }

    const rows = await tx
      .select()
      .from(merchants)
      .where(eq(merchants.id, input.merchantId))
      .limit(1)
      .for("update");
    const merchant = rows[0];
    if (!merchant) throw new Error("商户不存在");
    if (merchant.crmStatus !== "enabled" && merchant.crmStatus !== "disabled") {
      throw new Error("只有已开通或已暂停的 ERP 企业可以换绑超级管理员");
    }
    const oldOwner = normalizeCrmPortalUserId(merchant.crmOwnerPortalUserId);
    if (!oldOwner)
      throw new Error("当前企业尚未绑定超级管理员，请先完成开通绑定");
    if (oldOwner !== expectedOwner) {
      throw new Error("当前超级管理员绑定已变化，请刷新页面后重试");
    }
    if (oldOwner === newOwner)
      throw new Error("新超级管理员不能与当前绑定账号相同");

    // HK must retain its real BRN union identity; it must never be represented as a blank/fake CN credit code.
    const identity = merchantRegistrationIdentity(merchant);
    if (!identity) throw new Error("MERCHANT_CRM_IDENTITY_INVALID");
    const registrationIdentifier =
      merchant.registrationRegion === "HK" ? identity : null;
    const creditCode =
      merchant.registrationRegion === "HK"
        ? null
        : normalizeCreditCode(merchant.businessLicense || "");
    if (
      merchant.registrationRegion === "HK" &&
      !/^HK:\d{8}$/.test(registrationIdentifier || "")
    ) {
      throw new Error("HK_REGISTRATION_DATA_INVALID");
    }
    if (merchant.registrationRegion !== "HK" && !creditCode) {
      throw new Error("MERCHANT_CRM_IDENTITY_INVALID");
    }

    const updateResult = await tx
      .update(merchants)
      .set({
        crmOwnerPortalUserId: newOwner,
        crmNote: reason,
      })
      .where(
        and(
          eq(merchants.id, input.merchantId),
          eq(merchants.crmOwnerPortalUserId, expectedOwner),
          eq(merchants.crmStatus, merchant.crmStatus)
        )
      );
    const affectedRows =
      (updateResult as unknown as [{ affectedRows?: number }])[0]
        ?.affectedRows ?? 0;
    if (affectedRows !== 1) {
      throw new Error("商户 ERP 绑定状态已变化，请刷新页面后重试");
    }

    await tx.insert(crmOwnerRebindLogs).values({
      requestId,
      merchantId: input.merchantId,
      expectedOwnerPortalUserId: expectedOwner,
      nextOwnerPortalUserId: newOwner,
      creditCode,
      registrationIdentifier,
      reason,
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      platformSyncStatus: "pending",
      platformSyncAttemptCount: 0,
    });

    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: "merchant.crm.rebind",
      module: "merchants",
      targetType: "merchant",
      targetId: String(input.merchantId),
      beforeValue: {
        crmStatus: merchant.crmStatus,
        crmOwnerPortalUserId: oldOwner,
        registrationRegion: merchant.registrationRegion,
        identity,
      },
      afterValue: {
        crmStatus: merchant.crmStatus,
        crmOwnerPortalUserId: newOwner,
        registrationRegion: merchant.registrationRegion,
        identity,
      },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      result: "success",
      note: reason,
    });

    return {
      success: true,
      idempotent: false,
      requestId,
      merchantId: merchant.id,
      crmStatus: merchant.crmStatus,
      previousPortalUserId: oldOwner,
      crmOwnerPortalUserId: newOwner,
      platformSyncStatus: "pending" as const,
    };
  });
}

/** 取得换绑账本；供超级管理员显式重试平台确认，绝不重新写入本地绑定。 */
export async function getCrmOwnerRebindLog(requestId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalized = requestId.trim();
  const [record] = await db
    .select()
    .from(crmOwnerRebindLogs)
    .where(eq(crmOwnerRebindLogs.requestId, normalized))
    .limit(1);
  return record ?? null;
}

/** 平台确认成功后闭合本地换绑账本；重复确认保持幂等。 */
export async function completeCrmOwnerRebindPlatformSync(requestId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalized = requestId.trim();
  return db.transaction(async tx => {
    const [record] = await tx
      .select()
      .from(crmOwnerRebindLogs)
      .where(eq(crmOwnerRebindLogs.requestId, normalized))
      .limit(1)
      .for("update");
    if (!record) throw new Error("CRM_REBIND_REQUEST_NOT_FOUND");
    if (record.platformSyncStatus === "completed") return record;
    await tx
      .update(crmOwnerRebindLogs)
      .set({
        platformSyncStatus: "completed",
        platformSyncError: null,
        platformSyncAttemptCount: sql`${crmOwnerRebindLogs.platformSyncAttemptCount} + 1`,
        platformSyncedAt: new Date(),
      })
      .where(eq(crmOwnerRebindLogs.id, record.id));
    return {
      ...record,
      platformSyncStatus: "completed" as const,
      platformSyncError: null,
    };
  });
}

/** 平台确认失败必须留存可重试证据；错误截断防止第三方响应撑大账本。 */
export async function markCrmOwnerRebindPlatformSyncRetryable(
  requestId: string,
  error: unknown
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalized = requestId.trim();
  const message = (
    error instanceof Error ? error.message : "平台企业角色同步失败"
  )
    .replace(/\s+/g, " ")
    .slice(0, 1000);
  return db.transaction(async tx => {
    const [record] = await tx
      .select()
      .from(crmOwnerRebindLogs)
      .where(eq(crmOwnerRebindLogs.requestId, normalized))
      .limit(1)
      .for("update");
    if (!record) throw new Error("CRM_REBIND_REQUEST_NOT_FOUND");
    if (record.platformSyncStatus === "completed") return record;
    await tx
      .update(crmOwnerRebindLogs)
      .set({
        platformSyncStatus: "retryable",
        platformSyncError: message,
        platformSyncAttemptCount: sql`${crmOwnerRebindLogs.platformSyncAttemptCount} + 1`,
      })
      .where(eq(crmOwnerRebindLogs.id, record.id));
    return {
      ...record,
      platformSyncStatus: "retryable" as const,
      platformSyncError: message,
    };
  });
}

/**
 * 后台：给商户"发信"。首次发信为该商户创建 service 客服会话（记录 crmThreadNo），
 * 后续复用同一会话追加消息；消息计入前台未读数（portalUnreadCount+1），
 * 前台"联系客服"按钮通过 portal.getUnread 轮询显示红点。
 */
export async function sendMerchantMessage(input: {
  merchantId: number;
  content: string;
  adminId: number;
  adminName: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db
    .select()
    .from(merchants)
    .where(eq(merchants.id, input.merchantId))
    .limit(1);
  const merchant = rows[0];
  if (!merchant) throw new Error("商户不存在");

  // 复用已关联的会话
  let thread: typeof messageThreads.$inferSelect | undefined;
  if (merchant.crmThreadNo) {
    const tr = await db
      .select()
      .from(messageThreads)
      .where(eq(messageThreads.threadNo, merchant.crmThreadNo))
      .limit(1);
    thread = tr[0];
  }

  const preview = input.content.slice(0, 200);
  if (!thread) {
    const threadNo = genThreadNo();
    await db.insert(messageThreads).values({
      threadNo,
      subject: `平台通知 - ${merchant.companyName}`,
      contactName: merchant.contactName ?? null,
      contactPhone: merchant.contactPhone ?? null,
      contactEmail: merchant.contactEmail ?? null,
      threadType: "service",
      status: "open",
      adminUnreadCount: 0,
      portalUnreadCount: 0,
      lastMessagePreview: preview,
      lastMessageAt: new Date(),
    });
    const tr = await db
      .select()
      .from(messageThreads)
      .where(eq(messageThreads.threadNo, threadNo))
      .limit(1);
    thread = tr[0];
    await db
      .update(merchants)
      .set({ crmThreadNo: threadNo })
      .where(eq(merchants.id, merchant.id));
  }

  await db.insert(messages).values({
    threadId: thread!.id,
    senderType: "admin",
    senderAdminId: input.adminId,
    senderName: input.adminName,
    content: input.content,
  });
  await db
    .update(messageThreads)
    .set({
      status: "open",
      portalUnreadCount: sql`${messageThreads.portalUnreadCount} + 1`,
      lastMessagePreview: preview,
      lastMessageAt: new Date(),
    })
    .where(eq(messageThreads.id, thread!.id));

  return { success: true, threadNo: thread!.threadNo, threadId: thread!.id };
}

/**
 * 前台：按统一社会信用代码校验 ERP 访问权限。
 * enabled → allowed=true；disabled → 提示"您的ERP权限已经被暂停，请联系客服"；
 * 其余状态（none/pending/rejected/未找到商户）→ 未开通提示。
 */
export async function getCrmAccessByCreditCode(
  creditCodeInput: string,
  portalUserIdInput?: string | null
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const portalUserId = normalizePortalUserId(portalUserIdInput);
  if (!portalUserId) {
    return {
      allowed: false,
      code: "CRM_ACCOUNT_REQUIRED" as const,
      crmStatus: "none" as const,
      message: "请先登录前台账号后再访问 ERP",
    };
  }

  const creditCode = normalizeCreditCode(creditCodeInput);
  const rows = await db
    .select()
    .from(merchants)
    .where(eq(merchants.businessLicense, creditCode))
    .limit(1);
  const merchant = rows[0];
  if (!merchant) {
    return {
      allowed: false,
      code: "CRM_NOT_ENABLED" as const,
      crmStatus: "none" as const,
      message: "您尚未开通ERP，请先提交企业开通申请",
    };
  }

  const owner = normalizePortalUserId(merchant.crmOwnerPortalUserId);
  if (!owner) {
    return {
      allowed: false,
      code: "CRM_BINDING_REQUIRED" as const,
      crmStatus: merchant.crmStatus,
      message: "该企业需要平台核验绑定关系，请联系客服",
    };
  }
  if (owner !== portalUserId) {
    return {
      allowed: false,
      code:
        merchant.crmStatus === "pending"
          ? ("CRM_COMPANY_APPLICATION_PENDING" as const)
          : merchant.crmStatus === "enabled"
            ? ("CRM_COMPANY_ALREADY_ENABLED" as const)
            : ("CRM_COMPANY_ALREADY_BOUND" as const),
      crmStatus: merchant.crmStatus,
      message: getCrmCompanyConflictMessage(
        merchant.crmStatus,
        "该企业已绑定其他前台账号"
      ),
    };
  }

  const crmStatus = merchant.crmStatus;
  if (crmStatus === "enabled") {
    return {
      allowed: true,
      code: "CRM_ACCESS_GRANTED" as const,
      crmStatus,
      message: null,
      merchantNo: merchant.merchantNo,
      crmThreadNo: merchant.crmThreadNo ?? null,
    };
  }
  const messageMap: Record<string, string> = {
    disabled: "您的ERP权限已经被暂停，请联系客服",
    pending: "您的ERP开通申请正在审核中，请耐心等待",
    rejected: "您的ERP开通申请未通过，如有疑问请联系客服",
    none: "您尚未开通ERP，请先提交企业开通申请",
  };
  return {
    allowed: false,
    code:
      crmStatus === "pending"
        ? ("CRM_APPLICATION_PENDING" as const)
        : crmStatus === "rejected"
          ? ("CRM_APPLICATION_REJECTED" as const)
          : crmStatus === "disabled"
            ? ("CRM_ACCESS_DISABLED" as const)
            : ("CRM_NOT_ENABLED" as const),
    crmStatus,
    message: messageMap[crmStatus] ?? messageMap.none,
    merchantNo: merchant.merchantNo,
    crmThreadNo: merchant.crmThreadNo ?? null,
  };
}

/** 服务端对账：返回统一社会信用代码对应的权威 ERP owner；仅由 portal-key 路由暴露。 */
export async function getCrmBindingByCreditCode(creditCodeInput: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const creditCode = normalizeCreditCode(creditCodeInput);
  const rows = await db
    .select({
      merchantId: merchants.id,
      merchantNo: merchants.merchantNo,
      companyName: merchants.companyName,
      creditCode: merchants.businessLicense,
      crmStatus: merchants.crmStatus,
      crmOwnerPortalUserId: merchants.crmOwnerPortalUserId,
    })
    .from(merchants)
    .where(eq(merchants.businessLicense, creditCode))
    .limit(1);
  const merchant = rows[0];
  if (!merchant) {
    return {
      found: false as const,
      creditCode,
      crmStatus: "none" as const,
      crmOwnerPortalUserId: null,
    };
  }
  return {
    found: true as const,
    ...merchant,
    creditCode,
    crmOwnerPortalUserId: normalizeCrmPortalUserId(
      merchant.crmOwnerPortalUserId
    ),
  };
}

/** 香港 ERP 门禁：仅接受 HK:<8位BRN>，绝不回退到 creditCode / businessLicense。 */
export async function getHkCrmAccessByRegistrationIdentifier(
  registrationIdentifierInput: string,
  portalUserIdInput?: string | null
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const identity = registrationIdentifierInput.trim().toUpperCase();
  if (!/^HK:\d{8}$/.test(identity))
    throw new Error("HK_REGISTRATION_IDENTIFIER_INVALID");
  const portalUserId = normalizePortalUserId(portalUserIdInput);
  if (!portalUserId)
    return {
      allowed: false,
      code: "CRM_ACCOUNT_REQUIRED" as const,
      crmStatus: "none" as const,
      identity,
      message: "请先登录前台账号后再访问 ERP",
    };
  const [merchant] = await db
    .select()
    .from(merchants)
    .where(
      and(
        eq(merchants.registrationRegion, "HK"),
        eq(merchants.registrationIdentifier, identity)
      )
    )
    .limit(1);
  if (!merchant)
    return {
      allowed: false,
      code: "CRM_NOT_ENABLED" as const,
      crmStatus: "none" as const,
      identity,
      message: "您尚未开通ERP，请先提交香港企业开通申请",
    };
  const owner = normalizePortalUserId(merchant.crmOwnerPortalUserId);
  if (!owner)
    return {
      allowed: false,
      code: "CRM_BINDING_REQUIRED" as const,
      crmStatus: merchant.crmStatus,
      identity,
      message: "该企业需要平台核验绑定关系，请联系客服",
    };
  if (owner !== portalUserId) {
    return {
      allowed: false,
      code:
        merchant.crmStatus === "pending"
          ? ("CRM_COMPANY_APPLICATION_PENDING" as const)
          : merchant.crmStatus === "enabled"
            ? ("CRM_COMPANY_ALREADY_ENABLED" as const)
            : ("CRM_COMPANY_ALREADY_BOUND" as const),
      crmStatus: merchant.crmStatus,
      identity,
      message: getCrmCompanyConflictMessage(
        merchant.crmStatus,
        "该香港企业已绑定其他前台账号"
      ),
    };
  }
  if (merchant.crmStatus === "enabled") {
    return {
      allowed: true,
      code: "CRM_ACCESS_GRANTED" as const,
      crmStatus: "enabled" as const,
      identity,
      message: null,
      merchantNo: merchant.merchantNo,
      crmThreadNo: merchant.crmThreadNo ?? null,
    };
  }
  const messageMap: Record<string, string> = {
    disabled: "您的ERP权限已经被暂停，请联系客服",
    pending: "您的ERP开通申请正在审核中，请耐心等待",
    rejected: "您的ERP开通申请未通过，如有疑问请联系客服",
    none: "您尚未开通ERP，请先提交企业开通申请",
  };
  return {
    allowed: false,
    code:
      merchant.crmStatus === "pending"
        ? ("CRM_APPLICATION_PENDING" as const)
        : merchant.crmStatus === "rejected"
          ? ("CRM_APPLICATION_REJECTED" as const)
          : merchant.crmStatus === "disabled"
            ? ("CRM_ACCESS_DISABLED" as const)
            : ("CRM_NOT_ENABLED" as const),
    crmStatus: merchant.crmStatus,
    identity,
    message: messageMap[merchant.crmStatus] ?? messageMap.none,
    merchantNo: merchant.merchantNo,
    crmThreadNo: merchant.crmThreadNo ?? null,
  };
}

/** 仅 portal-key 路由使用的 HK 绑定对账投影；不返回任何私有注册/附件数据。 */
export async function getHkCrmBindingByRegistrationIdentifier(
  registrationIdentifierInput: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const identity = registrationIdentifierInput.trim().toUpperCase();
  if (!/^HK:\d{8}$/.test(identity))
    throw new Error("HK_REGISTRATION_IDENTIFIER_INVALID");
  const [merchant] = await db
    .select({
      merchantId: merchants.id,
      merchantNo: merchants.merchantNo,
      companyName: merchants.companyName,
      registrationIdentifier: merchants.registrationIdentifier,
      crmStatus: merchants.crmStatus,
      crmOwnerPortalUserId: merchants.crmOwnerPortalUserId,
    })
    .from(merchants)
    .where(
      and(
        eq(merchants.registrationRegion, "HK"),
        eq(merchants.registrationIdentifier, identity)
      )
    )
    .limit(1);
  if (!merchant)
    return {
      found: false as const,
      identity,
      crmStatus: "none" as const,
      crmOwnerPortalUserId: null,
    };
  return {
    found: true as const,
    ...merchant,
    identity,
    crmOwnerPortalUserId: normalizeCrmPortalUserId(
      merchant.crmOwnerPortalUserId
    ),
  };
}

// ─── 管理员 ───────────────────────────────────────────────────────────────────

/** 可传入事务对象或 db 实例，便于在事务内复用同一套销售身份逻辑 */
type DbHandle = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type DbExecutor =
  | DbHandle
  | Parameters<Parameters<DbHandle["transaction"]>[0]>[0];

/**
 * 销售身份列表（前台「销售负责人」下拉与后台只读列表均取此）。
 * 默认仅返回 active；排序 sortOrder ASC, id ASC。
 */
export async function listSalesStaff(options: { activeOnly?: boolean } = {}) {
  const db = await getDb();
  if (!db) return [];
  const activeOnly = options.activeOnly ?? true;
  return db
    .select()
    .from(salesStaff)
    .where(activeOnly ? eq(salesStaff.status, "active") : undefined)
    .orderBy(asc(salesStaff.sortOrder), asc(salesStaff.id));
}

/** 按工号查销售身份（查询前统一 trim + 小写） */
export async function getSalesStaffByCode(staffCode: string) {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db
    .select()
    .from(salesStaff)
    .where(eq(salesStaff.staffCode, staffCode.trim().toLowerCase()))
    .limit(1);
  return row ?? null;
}

/**
 * 校验并规范化一组销售工号。
 *
 * @param options.activeOnly 仅接受启用中的工号，默认 true
 * @param options.strict 默认 true；为 true 时只要存在无效工号就抛错。
 *   调用方应在「用户显式提交了工号列表」时用 strict，
 *   而在「沿用现有范围」时用宽松模式——否则现有范围里一旦含有
 *   后来被停用的工号，用户连改个手机号都会保存失败。
 */
export async function normalizeSalesStaffCodes(
  executor: DbExecutor,
  staffCodes: string[],
  options: { activeOnly?: boolean; strict?: boolean } = {}
) {
  const normalized = Array.from(
    new Set(staffCodes.map(code => code.trim().toLowerCase()).filter(Boolean))
  );
  if (normalized.length === 0) return [];
  const activeOnly = options.activeOnly ?? true;
  const rows = await executor
    .select({ staffCode: salesStaff.staffCode })
    .from(salesStaff)
    .where(
      activeOnly
        ? and(
            inArray(salesStaff.staffCode, normalized),
            eq(salesStaff.status, "active")
          )
        : inArray(salesStaff.staffCode, normalized)
    );
  const valid = new Set(rows.map(row => row.staffCode));
  const invalid = normalized.filter(code => !valid.has(code));
  if ((options.strict ?? true) && invalid.length > 0) {
    throw new Error("INVALID_SALES_STAFF_CODE");
  }
  return normalized.filter(code => valid.has(code));
}

/**
 * 由用户名派生稳定工号：小写化、非 [a-z0-9_-] 换成 "-"、去首尾 "-"、截断 64。
 * 规范化后不足 2 位（如纯中文用户名）则回退为 user-{id}，保证工号始终可用。
 */
export function salesIdentityCode(username: string, adminUserId: number) {
  const normalized = username
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return normalized.length >= 2 ? normalized : `user-${adminUserId}`;
}

/**
 * 同步后台用户对应的销售身份，返回其自身工号（超级管理员返回 null）。
 *
 * 销售身份表不开放独立的增删接口，全部由本函数驱动，以避免出现
 * 「销售身份存在但对应后台用户已停用」的幽灵记录。
 * 历史上已经绑定销售身份的超级管理员仍可能承担客户对接工作；只要账号启用，
 * 其既有销售身份必须保持 active，但不得把该工号并入超级管理员的数据范围。
 *
 * 工号冲突处理（不可简化为直接 insert，否则重名用户会撞唯一索引导致建号失败）：
 *   1. 工号已被他人占用 → 降级为 user-{id}
 *   2. 工号已存在但未绑定任何人 → 认领它
 *   3. 工号不存在 → 新建
 */
export async function syncAdminUserSalesIdentity(
  executor: DbExecutor,
  user: {
    id: number;
    username: string;
    displayName?: string | null;
    adminRole: string;
    status: string;
  }
): Promise<string | null> {
  const [linked] = await executor
    .select()
    .from(salesStaff)
    .where(eq(salesStaff.adminUserId, user.id))
    .limit(1);

  const shouldBeActive = user.status === "active";
  const nextStatus: "active" | "inactive" = shouldBeActive
    ? "active"
    : "inactive";
  const displayName = user.displayName?.trim() || user.username;

  if (linked) {
    await executor
      .update(salesStaff)
      .set({ displayName, status: nextStatus })
      .where(eq(salesStaff.id, linked.id));
    return user.adminRole === "super_admin" ? null : linked.staffCode;
  }

  // 超级管理员不自动创建新的销售身份；已有的历史销售身份已在上方保留。
  if (user.adminRole === "super_admin") return null;

  let staffCode = salesIdentityCode(user.username, user.id);
  const [sameCode] = await executor
    .select()
    .from(salesStaff)
    .where(eq(salesStaff.staffCode, staffCode))
    .limit(1);

  if (sameCode?.adminUserId && sameCode.adminUserId !== user.id) {
    staffCode = `user-${user.id}`;
  } else if (sameCode) {
    await executor
      .update(salesStaff)
      .set({ adminUserId: user.id, displayName, status: nextStatus })
      .where(eq(salesStaff.id, sameCode.id));
    return staffCode;
  }

  await executor.insert(salesStaff).values({
    adminUserId: user.id,
    staffCode,
    displayName,
    status: nextStatus,
    // 自动创建的身份排在手工维护的销售之后
    sortOrder: 1000 + user.id,
  });
  return staffCode;
}

/**
 * 读取后台用户的销售可见范围工号。
 * 默认只返回启用中的工号；`includeInactive` 用于编辑回显（需连已停用的一并展示）。
 */
export async function getAdminUserSalesScopeCodes(
  adminUserId: number,
  options: { includeInactive?: boolean } = {}
) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ staffCode: adminUserSalesScopes.staffCode })
    .from(adminUserSalesScopes)
    .innerJoin(
      salesStaff,
      eq(salesStaff.staffCode, adminUserSalesScopes.staffCode)
    )
    .where(
      options.includeInactive
        ? eq(adminUserSalesScopes.adminUserId, adminUserId)
        : and(
            eq(adminUserSalesScopes.adminUserId, adminUserId),
            eq(salesStaff.status, "active")
          )
    )
    .orderBy(asc(adminUserSalesScopes.id));
  return rows.map(row => row.staffCode);
}

/** 整体替换某后台用户的销售范围（先全删再批插） */
export async function replaceAdminUserSalesScopes(
  executor: DbExecutor,
  adminUserId: number,
  staffCodes: string[]
) {
  await executor
    .delete(adminUserSalesScopes)
    .where(eq(adminUserSalesScopes.adminUserId, adminUserId));
  if (staffCodes.length > 0) {
    await executor
      .insert(adminUserSalesScopes)
      .values(staffCodes.map(staffCode => ({ adminUserId, staffCode })));
  }
}

/**
 * 根据销售范围取可见商户的统一社会信用代码集合。
 * 空范围 → 返回空数组（意为「一个都看不到」，而不是「不限制」）。
 */
export async function getScopedMerchantCreditCodes(salesStaffCodes: string[]) {
  const db = await getDb();
  if (!db || salesStaffCodes.length === 0) return [];
  const rows = await db
    .selectDistinct({ creditCode: merchants.businessLicense })
    .from(merchants)
    .where(
      and(
        inArray(merchants.salesOwnerCode, salesStaffCodes),
        sql`${merchants.businessLicense} IS NOT NULL`,
        sql`TRIM(${merchants.businessLicense}) <> ''`
      )
    );
  return rows
    .map(row => row.creditCode?.trim() ?? "")
    .filter(value => value.length > 0);
}

/**
 * 后台用户分页列表，每行附带销售范围与自身工号。
 * scope / identity 均按页批量查询并在内存归集，避免 N+1。
 */
export async function getAdminUsers(
  params: { page?: number; pageSize?: number; archiveStatus?: "current" | "deleted" } = {}
) {
  const db = await getDb();
  if (!db) return { data: [], total: 0 };
  const { page = 1, pageSize = 20 } = params;
  const archived = sql`EXISTS (SELECT 1 FROM ${adminStaffArchives} WHERE ${adminStaffArchives.adminUserId} = ${adminUsers.id})`;
  const archiveFilter = params.archiveStatus === "deleted" ? archived : sql`NOT (${archived})`;
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(adminUsers).where(archiveFilter);
  const data = await db
    .select()
    .from(adminUsers)
    .where(archiveFilter)
    .orderBy(desc(adminUsers.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const userIds = data.map(user => user.id);
  const archiveRows = userIds.length ? await db.select({ adminUserId: adminStaffArchives.adminUserId, state: adminStaffArchives.state,
    archivedAt: adminStaffArchives.archivedAt, merchantId: adminStaffArchives.merchantId }).from(adminStaffArchives)
    .where(inArray(adminStaffArchives.adminUserId, userIds)) : [];
  const archiveMap = new Map(archiveRows.map(row => [row.adminUserId, row]));
  const archivedFrontRows = await db.select({ frontUserId: adminStaffArchives.frontUserId }).from(adminStaffArchives)
    .where(isNotNull(adminStaffArchives.frontUserId));
  const scopeRows =
    userIds.length > 0
      ? await db
          .select({
            adminUserId: adminUserSalesScopes.adminUserId,
            staffCode: adminUserSalesScopes.staffCode,
          })
          .from(adminUserSalesScopes)
          .where(inArray(adminUserSalesScopes.adminUserId, userIds))
          .orderBy(asc(adminUserSalesScopes.id))
      : [];
  const identityRows =
    userIds.length > 0
      ? await db
          .select({
            adminUserId: salesStaff.adminUserId,
            staffCode: salesStaff.staffCode,
          })
          .from(salesStaff)
          .where(inArray(salesStaff.adminUserId, userIds))
      : [];
  const permissionRows =
    userIds.length > 0
      ? await db
          .select({
            adminUserId: adminUserPermissions.adminUserId,
            permission: adminUserPermissions.permission,
          })
          .from(adminUserPermissions)
          .where(inArray(adminUserPermissions.adminUserId, userIds))
          .orderBy(asc(adminUserPermissions.id))
      : [];

  const scopeMap = new Map<number, string[]>();
  for (const row of scopeRows) {
    const values = scopeMap.get(row.adminUserId) ?? [];
    values.push(row.staffCode);
    scopeMap.set(row.adminUserId, values);
  }
  const identityMap = new Map<number, string>();
  for (const row of identityRows) {
    if (row.adminUserId !== null)
      identityMap.set(row.adminUserId, row.staffCode);
  }
  const permissionMap = new Map<number, string[]>();
  for (const row of permissionRows) {
    const values = permissionMap.get(row.adminUserId) ?? [];
    values.push(row.permission);
    permissionMap.set(row.adminUserId, values);
  }

  return {
    // Never spread a database row into a browser response: admin rows contain
    // passwordHash and may gain additional credentials in the future.
    data: data.map(user => ({
      ...toAdminUserDto(user),
      accountVersion: user.sessionVersion,
      archive: archiveMap.get(user.id) ?? null,
      salesStaffCodes: scopeMap.get(user.id) ?? [],
      ownSalesStaffCode: identityMap.get(user.id) ?? null,
      permissions: permissionMap.get(user.id) ?? [],
    })),
    total: Number(count),
    archivedFrontUserIds: archivedFrontRows.map(row => row.frontUserId!),
  };
}

/** 按用户名查询后台账号（账号密码登录用，包含 passwordHash）。 */
export async function getAdminUserByUsername(username: string) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.usernameCanonical, canonicalAdminUsername(username)))
    .limit(1);
  return rows[0] ?? null;
}

/** 按 ID 查询后台账号 */
export async function getAdminUserById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.id, id))
    .limit(1);
  return rows[0] ?? null;
}

/** 查询后台用户已显式授予的模块权限。 */
export async function getAdminUserPermissions(adminUserId: number) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ permission: adminUserPermissions.permission })
    .from(adminUserPermissions)
    .where(eq(adminUserPermissions.adminUserId, adminUserId))
    .orderBy(asc(adminUserPermissions.id));
  return rows.map(row => row.permission);
}

/** 批量查询后台用户显式授权，供会话上下文和列表避免 N+1。 */
export async function getAdminUserPermissionsByIds(adminUserIds: number[]) {
  const db = await getDb();
  if (!db || adminUserIds.length === 0) return new Map<number, string[]>();
  const rows = await db
    .select({
      adminUserId: adminUserPermissions.adminUserId,
      permission: adminUserPermissions.permission,
    })
    .from(adminUserPermissions)
    .where(
      inArray(
        adminUserPermissions.adminUserId,
        Array.from(new Set(adminUserIds))
      )
    )
    .orderBy(asc(adminUserPermissions.id));
  const map = new Map<number, string[]>();
  for (const row of rows) {
    const values = map.get(row.adminUserId) ?? [];
    values.push(row.permission);
    map.set(row.adminUserId, values);
  }
  return map;
}

/** 普通后台配置只替换旧模块权限；官方四权限只能由官方团队接口独立修改。 */
async function replaceAdminUserPermissions(
  tx: DbExecutor,
  adminUserId: number,
  permissions: string[]
) {
  const officialPermissions = ["officialInventory.read", "officialInventory.write", "officialInventory.publish", "officialInventory.note"];
  const preservedOfficial = await tx
    .select({ permission: adminUserPermissions.permission })
    .from(adminUserPermissions)
    .where(and(eq(adminUserPermissions.adminUserId, adminUserId), inArray(adminUserPermissions.permission, officialPermissions)))
    .for("update");
  const editable = permissions.filter(permission => !officialPermissions.includes(permission));
  await tx
    .delete(adminUserPermissions)
    .where(and(eq(adminUserPermissions.adminUserId, adminUserId), notInArray(adminUserPermissions.permission, officialPermissions)));
  if (editable.length > 0) {
    await tx
      .insert(adminUserPermissions)
      .values(editable.map(permission => ({ adminUserId, permission })));
  }
  return [...preservedOfficial.map(row => row.permission), ...editable];
}

/** 记录权限变更审计；审计失败不应阻断业务事务回滚，因此由调用方在同一事务中写入。 */
async function insertAdminUserPermissionAudit(
  tx: DbExecutor,
  input: {
    adminUserId: number;
    operatorAdminUserId?: number | null;
    operatorName?: string | null;
    beforePermissions: string[];
    afterPermissions: string[];
    ipAddress?: string | null;
    userAgent?: string | null;
  }
) {
  await tx.insert(adminUserPermissionAudits).values({
    adminUserId: input.adminUserId,
    operatorAdminUserId: input.operatorAdminUserId ?? null,
    operatorName: input.operatorName ?? null,
    beforePermissions: input.beforePermissions,
    afterPermissions: input.afterPermissions,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
  });
}

/** 按绑定手机号查询后台账号列表（找回用户名用） */
export async function getAdminUsersByPhone(phone: string) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(adminUsers).where(eq(adminUsers.phone, phone));
}

/** 按绑定邮箱查询后台账号列表（找回用户名用） */
export async function getAdminUsersByEmail(email: string) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(adminUsers).where(eq(adminUsers.email, email));
}

/**
 * Set a new password and revoke every local JWT issued before this change.
 * The SQL increment is deliberate: parallel password changes cannot lose a
 * revocation event by writing the same version back.
 */
export async function setAdminUserPassword(id: number, passwordHash: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(adminUsers)
    .set({
      passwordHash,
      sessionVersion: sql`${adminUsers.sessionVersion} + 1`,
    })
    .where(eq(adminUsers.id, id));
}

/** 记录登录时间 */
export async function touchAdminUserLogin(id: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(adminUsers)
    .set({ lastLoginAt: new Date() })
    .where(eq(adminUsers.id, id));
}

/** 递增会话版本使该员工的全部既有后台JWT立即失效，并保留审计记录。 */
export async function revokeAdminUserSessions(
  id: number,
  reason: string,
  actor?: MaterialAuditActor
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async tx => {
    const [target] = await tx
      .select({
        id: adminUsers.id,
        username: adminUsers.username,
        sessionVersion: adminUsers.sessionVersion,
      })
      .from(adminUsers)
      .where(eq(adminUsers.id, id))
      .limit(1)
      .for("update");
    if (!target) throw new Error("ADMIN_USER_NOT_FOUND");
    await tx
      .update(adminUsers)
      .set({ sessionVersion: sql`${adminUsers.sessionVersion} + 1` })
      .where(eq(adminUsers.id, id));
    await tx.insert(auditLogs).values({
      operatorId: actor?.operatorId ?? null,
      operatorName: actor?.operatorName ?? "system",
      operatorRole: actor?.operatorRole ?? "system",
      action: "admin.sessions.revoke",
      module: "admin_users",
      targetType: "admin_user",
      targetId: String(id),
      beforeValue: {
        username: target.username,
        sessionVersion: target.sessionVersion,
      },
      afterValue: { sessionVersion: target.sessionVersion + 1 },
      ipAddress: actor?.ipAddress ?? null,
      userAgent: actor?.userAgent ?? null,
      result: "success",
      note: reason,
    });
    return { success: true } as const;
  });
}

// ─── 找回密码验证码 ─────────────────────────────────────────────────────────

export const RESET_CODE_MAX_ATTEMPTS = 5;

/** Ordinary password/username recovery must never select or mutate personal-center security proof/budget rows. */
function ordinaryPasswordResetPurposeCondition() {
  return sql`NOT (${passwordResetCodes.target} = 'personal-auth:v1'
    OR ${passwordResetCodes.target} LIKE 'personal-phone:v1:%'
    OR ${passwordResetCodes.target} LIKE 'personal-phone-verified:v1:%')`;
}

/**
 * Create a reset code while serialising the per-account send window.  The row
 * lock removes the check-then-insert race that otherwise lets parallel calls
 * bypass the one-minute resend limit.
 */
export async function createPasswordResetCode(input: {
  adminUserId: number;
  channel: "sms" | "email";
  target: string;
  codeHash: string;
  expiresAt: Date;
  resendIntervalMs?: number;
}): Promise<{ created: true } | { created: false; reason: "TOO_FREQUENT" }> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async tx => {
    // The parent account lock serializes even the first-code case, where no
    // password_reset_codes row exists yet to lock.
    const [account] = await tx
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .where(eq(adminUsers.id, input.adminUserId))
      .limit(1)
      .for("update");
    if (!account) throw new Error("ADMIN_USER_NOT_FOUND");

    const resendIntervalMs = input.resendIntervalMs ?? 60_000;
    const resendIntervalSeconds = Math.max(
      1,
      Math.ceil(resendIntervalMs / 1_000)
    );
    const [active] = await tx
      .select()
      .from(passwordResetCodes)
      .where(
        and(
          eq(passwordResetCodes.adminUserId, input.adminUserId),
          isNull(passwordResetCodes.usedAt),
          ordinaryPasswordResetPurposeCondition(),
          // Compare on the database clock. Reading a MySQL TIMESTAMP into a JS
          // Date can shift by the connection timezone and silently bypass the
          // resend window even though both requests hit the same database.
          sql`${passwordResetCodes.createdAt} >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${resendIntervalSeconds} SECOND)`
        )
      )
      .orderBy(desc(passwordResetCodes.createdAt))
      .limit(1)
      .for("update");
    if (active) {
      return { created: false as const, reason: "TOO_FREQUENT" as const };
    }

    await tx
      .update(passwordResetCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetCodes.adminUserId, input.adminUserId),
          isNull(passwordResetCodes.usedAt),
          ordinaryPasswordResetPurposeCondition()
        )
      );
    await tx.insert(passwordResetCodes).values({
      adminUserId: input.adminUserId,
      channel: input.channel,
      target: input.target,
      codeHash: input.codeHash,
      expiresAt: input.expiresAt,
    });
    return { created: true as const };
  });
}

/** 查询账号最近一条有效（未使用未过期）验证码。仅供展示/测试，不能用于消费。 */
export async function getActivePasswordResetCode(adminUserId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(passwordResetCodes)
    .where(
      and(
        eq(passwordResetCodes.adminUserId, adminUserId),
        isNull(passwordResetCodes.usedAt),
        ordinaryPasswordResetPurposeCondition(),
        gt(passwordResetCodes.expiresAt, new Date())
      )
    )
    .orderBy(desc(passwordResetCodes.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Atomically validate and consume a reset code.  Both the attempt increment
 * and successful consumption use conditions in addition to row locks, so a
 * stale retry cannot increment past the cap or consume a code twice.
 */
export async function consumePasswordResetCode(input: {
  adminUserId: number;
  target?: string;
  verifyCode: (codeHash: string) => Promise<boolean>;
  /** Providing a hash makes a successful consume reset the password and revoke JWTs in this same transaction. */
  newPasswordHash?: string;
}): Promise<"CONSUMED" | "INVALID" | "ATTEMPTS_EXHAUSTED"> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async tx => {
    const [account] = await tx
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.id, input.adminUserId))
      .limit(1)
      .for("update");
    if (!account || account.status !== "active") return "INVALID";

    const codeConditions = [
      eq(passwordResetCodes.adminUserId, input.adminUserId),
      isNull(passwordResetCodes.usedAt),
      ordinaryPasswordResetPurposeCondition(),
    ];
    if (input.target !== undefined)
      codeConditions.push(eq(passwordResetCodes.target, input.target));
    const [record] = await tx
      .select()
      .from(passwordResetCodes)
      .where(and(...codeConditions))
      .orderBy(desc(passwordResetCodes.createdAt))
      .limit(1)
      .for("update");
    if (!record) return "INVALID";

    const now = new Date();
    if (record.expiresAt.getTime() <= now.getTime()) {
      await tx
        .update(passwordResetCodes)
        .set({ usedAt: now })
        .where(
          and(
            eq(passwordResetCodes.id, record.id),
            isNull(passwordResetCodes.usedAt),
            ordinaryPasswordResetPurposeCondition()
          )
        );
      return "INVALID";
    }
    if (record.attempts >= RESET_CODE_MAX_ATTEMPTS) {
      await tx
        .update(passwordResetCodes)
        .set({ usedAt: now })
        .where(
          and(
            eq(passwordResetCodes.id, record.id),
            isNull(passwordResetCodes.usedAt),
            ordinaryPasswordResetPurposeCondition()
          )
        );
      return "ATTEMPTS_EXHAUSTED";
    }

    // bcrypt is intentionally performed while the code row is locked. It is
    // short-lived and prevents two correct submissions from both succeeding.
    const valid = await input.verifyCode(record.codeHash);
    if (!valid) {
      const nextAttempts = record.attempts + 1;
      await tx
        .update(passwordResetCodes)
        .set({
          attempts: nextAttempts,
          ...(nextAttempts >= RESET_CODE_MAX_ATTEMPTS ? { usedAt: now } : {}),
        })
        .where(
          and(
            eq(passwordResetCodes.id, record.id),
            isNull(passwordResetCodes.usedAt),
            ordinaryPasswordResetPurposeCondition(),
            eq(passwordResetCodes.attempts, record.attempts)
          )
        );
      return nextAttempts >= RESET_CODE_MAX_ATTEMPTS
        ? "ATTEMPTS_EXHAUSTED"
        : "INVALID";
    }

    await tx
      .update(passwordResetCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(passwordResetCodes.id, record.id),
          isNull(passwordResetCodes.usedAt),
          ordinaryPasswordResetPurposeCondition(),
          eq(passwordResetCodes.attempts, record.attempts)
        )
      );
    if (input.newPasswordHash) {
      await tx
        .update(adminUsers)
        .set({
          passwordHash: input.newPasswordHash,
          sessionVersion: sql`${adminUsers.sessionVersion} + 1`,
        })
        .where(eq(adminUsers.id, account.id));
    }
    return "CONSUMED";
  });
}

/** Legacy test/support helpers retain safe conditional semantics. */
export async function incrementResetCodeAttempts(id: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(passwordResetCodes)
    .set({ attempts: sql`${passwordResetCodes.attempts} + 1` })
    .where(
      and(
        eq(passwordResetCodes.id, id),
        isNull(passwordResetCodes.usedAt),
        ordinaryPasswordResetPurposeCondition(),
        sql`${passwordResetCodes.attempts} < ${RESET_CODE_MAX_ATTEMPTS}`
      )
    );
}

export async function markResetCodeUsed(id: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(passwordResetCodes)
    .set({ usedAt: new Date() })
    .where(
      and(eq(passwordResetCodes.id, id), isNull(passwordResetCodes.usedAt), ordinaryPasswordResetPurposeCondition())
    );
}
/**
 * Account lifecycle mutations.  Creation, role/status changes, password
 * resets, sales identity and sales scope all funnel through this section;
 * callers must not update admin_users directly.
 */
type AdminLifecycleRole =
  | "super_admin"
  | "operation"
  | "merchant_mgr"
  | "customer_svc"
  | "risk_control"
  | "finance"
  | "auditor";
type AdminLifecycleStatus = "active" | "disabled" | "locked";

type AdminPermissionAuditInput = {
  operatorAdminUserId?: number | null;
  operatorName?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export async function lockActiveSuperAdmins(tx: DbExecutor) {
  return tx
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .where(
      and(
        eq(adminUsers.adminRole, "super_admin"),
        eq(adminUsers.status, "active"),
        sql`NOT EXISTS (SELECT 1 FROM ${adminStaffArchives} WHERE ${adminStaffArchives.adminUserId} = ${adminUsers.id})`
      )
    )
    .orderBy(asc(adminUsers.id))
    .for("update");
}

function assertSuperAdminContinuity(
  activeSuperAdminCount: number,
  target: { id: number; adminRole: string; status: string },
  nextRole: string,
  nextStatus: string,
  removing = false
) {
  const removesActiveSuperAdmin =
    target.adminRole === "super_admin" &&
    target.status === "active" &&
    (removing || nextRole !== "super_admin" || nextStatus !== "active");
  if (removesActiveSuperAdmin && activeSuperAdminCount <= 1) {
    throw new Error("LAST_SUPER_ADMIN_FORBIDDEN");
  }
}

async function getSalesScopesForUpdate(tx: DbExecutor, adminUserId: number) {
  const rows = await tx
    .select({ staffCode: adminUserSalesScopes.staffCode })
    .from(adminUserSalesScopes)
    .innerJoin(
      salesStaff,
      eq(salesStaff.staffCode, adminUserSalesScopes.staffCode)
    )
    .where(eq(adminUserSalesScopes.adminUserId, adminUserId))
    .orderBy(asc(adminUserSalesScopes.id))
    .for("update");
  return rows.map(row => row.staffCode);
}

/**
 * 创建后台用户，并在同一事务内同步销售身份、可见范围与权限。
 * Username normalization is duplicated here (not only in the route) so CLI,
 * tests and future callers cannot create whitespace-only/duplicate accounts.
 */
export async function createAdminUser(input: {
  username: string;
  displayName?: string | null;
  email?: string | null;
  phone?: string | null;
  adminRole: AdminLifecycleRole;
  salesStaffCodes?: string[];
  permissions?: string[];
  permissionAudit?: AdminPermissionAuditInput;
  passwordHash?: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const username = normalizeAdminUsername(input.username);
  const usernameCanonical = canonicalAdminUsername(username);
  if (!username) throw new Error("ADMIN_USERNAME_EMPTY");

  let scopeCodes: string[] = [];
  let ownSalesStaffCode: string | null = null;
  let createdId = 0;
  await db.transaction(async tx => {
    const [existing] = await tx
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .where(eq(adminUsers.usernameCanonical, usernameCanonical))
      .limit(1)
      .for("update");
    if (existing) throw new Error("ADMIN_USERNAME_EXISTS");

    const result = await tx.insert(adminUsers).values({
      userId: 0,
      username,
      usernameCanonical,
      displayName: input.displayName ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      adminRole: input.adminRole,
      passwordHash: input.passwordHash ?? null,
      status: "active",
      sessionVersion: 1,
    });
    createdId = Number(
      (result as unknown as [{ insertId?: number }])[0]?.insertId ?? 0
    );
    const [created] = await tx
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.id, createdId))
      .limit(1)
      .for("update");
    if (!created) throw new Error("ADMIN_USER_CREATE_FAILED");

    ownSalesStaffCode = await syncAdminUserSalesIdentity(tx, created);
    if (input.adminRole === "merchant_mgr") {
      const requestedCodes = await normalizeSalesStaffCodes(
        tx,
        input.salesStaffCodes ?? [],
        {
          activeOnly: true,
          strict: true,
        }
      );
      scopeCodes = Array.from(
        new Set(
          [ownSalesStaffCode, ...requestedCodes].filter(Boolean) as string[]
        )
      );
      if (scopeCodes.length === 0) throw new Error("SALES_SCOPE_REQUIRED");
    }
    await replaceAdminUserSalesScopes(tx, created.id, scopeCodes);

    const nextPermissions =
      input.adminRole === "super_admin"
        ? []
        : normalizeAssignedAdminPermissions(input.permissions ?? []);
    await replaceAdminUserPermissions(tx, created.id, nextPermissions);
    if (input.permissions !== undefined) {
      await insertAdminUserPermissionAudit(tx, {
        adminUserId: created.id,
        ...input.permissionAudit,
        beforePermissions: [],
        afterPermissions: nextPermissions,
      });
    }
  });

  const created = await getAdminUserById(createdId);
  if (!created) throw new Error("ADMIN_USER_CREATE_FAILED");
  return {
    ...toAdminUserDto(created),
    salesStaffCodes: scopeCodes,
    ownSalesStaffCode,
    permissions:
      input.adminRole === "super_admin"
        ? []
        : normalizeAssignedAdminPermissions(input.permissions ?? []),
  };
}

/**
 * Update an account and all lifecycle projections in one transaction.  Any
 * credential/access/authorization change increments sessionVersion, revoking
 * previously issued local JWTs on their next authenticated request.
 */
export async function updateAdminUser(
  id: number,
  input: {
    displayName?: string | null;
    email?: string | null;
    phone?: string | null;
    adminRole?: AdminLifecycleRole;
    salesStaffCodes?: string[];
    permissions?: string[];
    permissionAudit?: AdminPermissionAuditInput;
    status?: AdminLifecycleStatus;
    expectedStatus?: AdminLifecycleStatus;
    reason?: string;
    statusAudit?: MaterialAuditActor;
    passwordHash?: string;
    /** Authenticated actor; supplied by externally reachable lifecycle routes. */
    actorAdminUserId?: number | null;
    actorSessionVersion?: number;
  }
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  await db.transaction(async tx => {
    // Always lock the complete current super-admin set first, in index order.
    // This serializes competing “remove one of two” operations without a
    // target-row lock inversion/deadlock.
    const activeSuperAdmins = await lockActiveSuperAdmins(tx);
    // Reuse the native account-row authorization fence: every management
    // update locks both actor and target, in deterministic order, until commit.
    // A role/grant revoke or status change that won the lock invalidates old requests.
    const accountIds = Array.from(new Set([id, ...(input.actorAdminUserId ? [input.actorAdminUserId] : [])])).sort((a, b) => a - b);
    const accounts = await tx
      .select()
      .from(adminUsers)
      .where(inArray(adminUsers.id, accountIds))
      .orderBy(asc(adminUsers.id))
      .for("update");
    const existing = accounts.find(account => account.id === id);
    if (!existing) throw new Error("ADMIN_USER_NOT_FOUND");

    const archived = await tx.select({ id: adminStaffArchives.id }).from(adminStaffArchives)
      .where(eq(adminStaffArchives.adminUserId, id)).limit(1);
    if (archived.length) throw new Error("ADMIN_USER_ARCHIVED");
    const actor = accounts.find(account => account.id === input.actorAdminUserId);
    if (input.actorAdminUserId != null) {
      if (!actor || actor.status !== "active") throw new Error("ADMIN_ACTOR_FORBIDDEN");
      if (input.actorSessionVersion !== undefined && actor.sessionVersion !== input.actorSessionVersion)
        throw new Error("ADMIN_ACTOR_SESSION_STALE");
      const actorArchive = await tx.select({ id: adminStaffArchives.id }).from(adminStaffArchives)
        .where(eq(adminStaffArchives.adminUserId, actor.id)).limit(1);
      if (actorArchive.length) throw new Error("ADMIN_ACTOR_FORBIDDEN");
      const grants = await tx.select({ permission: adminUserPermissions.permission }).from(adminUserPermissions)
        .where(eq(adminUserPermissions.adminUserId, actor.id)).orderBy(asc(adminUserPermissions.id)).for("update");
      // admins.manage is a native system capability, never inferred from a front identity.
      if (!hasAdminPermission(actor.adminRole, "admins.manage", grants.map(row => row.permission)))
        throw new Error("ADMIN_ACTOR_FORBIDDEN");
    }
    if (input.status !== undefined) {
      if (input.expectedStatus === undefined) throw new Error("ADMIN_STATUS_EXPECTED_REQUIRED");
      if (input.expectedStatus !== existing.status) throw new Error("ADMIN_STATUS_CONFLICT");
      if (!input.reason || input.reason.trim().length < 2 || input.reason.trim().length > 500)
        throw new Error("ADMIN_STATUS_REASON_REQUIRED");
      if (!actor || !Number.isSafeInteger(input.actorSessionVersion) || !input.statusAudit?.operatorId)
        throw new Error("ADMIN_ACTOR_FORBIDDEN");
      if (existing.status === "locked" && input.status !== "locked") throw new Error("ADMIN_USER_LOCKED");
    }
    const nextRole = input.adminRole ?? existing.adminRole;
    const nextStatus = input.status ?? existing.status;
    if (input.actorAdminUserId === id) {
      if (nextStatus !== "active")
        throw new Error("ADMIN_SELF_DISABLE_FORBIDDEN");
      if (existing.adminRole === "super_admin" && nextRole !== "super_admin") {
        throw new Error("ADMIN_SELF_DEMOTE_FORBIDDEN");
      }
    }
    assertSuperAdminContinuity(
      activeSuperAdmins.length,
      existing,
      nextRole,
      nextStatus
    );
    // A status-only command must not rewrite grants, scopes or credentials.
    const statusOnly = input.status !== undefined &&
      [input.displayName, input.email, input.phone, input.adminRole, input.salesStaffCodes, input.permissions, input.passwordHash].every(value => value === undefined);
    if (statusOnly && nextStatus === existing.status) return;
    const currentScopes = statusOnly ? [] : await getSalesScopesForUpdate(tx, id);

    const set: Record<string, unknown> = {};
    if (input.displayName !== undefined) set.displayName = input.displayName;
    if (input.email !== undefined) set.email = input.email;
    if (input.phone !== undefined) set.phone = input.phone;
    if (input.adminRole !== undefined) set.adminRole = input.adminRole;
    if (input.status !== undefined) set.status = input.status;
    if (input.passwordHash !== undefined) set.passwordHash = input.passwordHash;
    const mustRevokeSessions =
      input.passwordHash !== undefined ||
      // Re-enabling is an access transition too: a token issued before a
      // disable/enable cycle must not become valid again.
      (input.status !== undefined && input.status !== existing.status) ||
      (input.adminRole !== undefined &&
        input.adminRole !== existing.adminRole) ||
      input.permissions !== undefined;
    if (mustRevokeSessions)
      set.sessionVersion = sql`${adminUsers.sessionVersion} + 1`;
    if (Object.keys(set).length > 0) {
      const statusChanged = input.status !== undefined && nextStatus !== existing.status;
      const result = await tx.update(adminUsers).set(set).where(statusChanged
        ? and(eq(adminUsers.id, id), eq(adminUsers.status, input.expectedStatus!), eq(adminUsers.sessionVersion, existing.sessionVersion))
        : eq(adminUsers.id, id));
      // A locked read is not a substitute for checking the actual CAS write.
      // Never create a success audit or projections for a zero-row update.
      if (statusChanged && Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0) !== 1)
        throw new Error("ADMIN_STATUS_CONFLICT");
    }
    if (input.status !== undefined && nextStatus !== existing.status) {
      await tx.insert(auditLogs).values({
        // Identity is authenticated server-side; name/role come from the locked native row.
        operatorId: input.statusAudit!.operatorId,
        operatorName: (actor!.displayName || actor!.username).slice(0, 64),
        operatorRole: actor!.adminRole,
        action: "admin.status.update",
        module: "admin_users",
        targetType: "admin_user",
        targetId: String(id),
        beforeValue: { username: existing.username, status: existing.status, sessionVersion: existing.sessionVersion, actorAdminUserId: actor!.id },
        afterValue: { status: nextStatus, sessionVersion: existing.sessionVersion + (mustRevokeSessions ? 1 : 0) },
        ipAddress: input.statusAudit?.ipAddress ?? null,
        userAgent: input.statusAudit?.userAgent ?? null,
        result: "success",
        note: input.reason!.trim(),
        createdAt: new Date(),
      });
    }

    const ownSalesStaffCode = await syncAdminUserSalesIdentity(tx, {
      id,
      username: existing.username,
      displayName:
        input.displayName !== undefined
          ? input.displayName
          : existing.displayName,
      adminRole: nextRole,
      status: nextStatus,
    });
    if (statusOnly) return;
    let nextScopes: string[] = [];
    if (nextRole === "merchant_mgr") {
      const requestedCodes = await normalizeSalesStaffCodes(
        tx,
        input.salesStaffCodes ?? currentScopes,
        {
          activeOnly: nextStatus === "active",
          strict: input.salesStaffCodes !== undefined,
        }
      );
      nextScopes = Array.from(
        new Set(
          [ownSalesStaffCode, ...requestedCodes].filter(Boolean) as string[]
        )
      );
      if (nextScopes.length === 0) throw new Error("SALES_SCOPE_REQUIRED");
    }
    await replaceAdminUserSalesScopes(tx, id, nextScopes);

    if (input.permissions !== undefined || nextRole === "super_admin") {
      const beforeRows = await tx
        .select({ permission: adminUserPermissions.permission })
        .from(adminUserPermissions)
        .where(eq(adminUserPermissions.adminUserId, id))
        .orderBy(asc(adminUserPermissions.id));
      const before = beforeRows.map(row => row.permission);
      const nextPermissions =
        nextRole === "super_admin"
          ? []
          : normalizeAssignedAdminPermissions(input.permissions ?? before);
      const actualPermissions = await replaceAdminUserPermissions(tx, id, nextPermissions);
      if (input.permissions !== undefined || nextRole !== existing.adminRole) {
        await insertAdminUserPermissionAudit(tx, {
          adminUserId: id,
          ...input.permissionAudit,
          beforePermissions: before,
          afterPermissions: actualPermissions,
        });
      }
    }
  });
}

/** Status changes must use updateAdminUser so sales identity and JWT revocation stay in sync. */
export async function toggleAdminUserStatus(
  id: number,
  status: "active" | "disabled",
  actorAdminUserId?: number | null,
  options: {
    expectedStatus?: AdminLifecycleStatus;
    reason?: string;
    statusAudit?: MaterialAuditActor;
    actorSessionVersion?: number;
  } = {}
) {
  return updateAdminUser(id, { ...options, status, actorAdminUserId });
}

/**
 * Delete an account only after preserving its historical sales identity as an
 * inactive unlinked staff record. This prevents an active “ghost” salesperson
 * and keeps merchant ownership data interpretable.
 */
export async function deleteAdminUser(
  id: number,
  actorAdminUserId?: number | null
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async tx => {
    const activeSuperAdmins = await lockActiveSuperAdmins(tx);
    const [existing] = await tx
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.id, id))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("ADMIN_USER_NOT_FOUND");
    if (actorAdminUserId === id) throw new Error("ADMIN_SELF_REMOVE_FORBIDDEN");
    const archived = await tx.select({ id: adminStaffArchives.id }).from(adminStaffArchives)
      .where(eq(adminStaffArchives.adminUserId, id)).limit(1);
    if (archived.length) throw new Error("ADMIN_USER_ARCHIVED");
    assertSuperAdminContinuity(
      activeSuperAdmins.length,
      existing,
      existing.adminRole,
      existing.status,
      true
    );

    await tx
      .update(salesStaff)
      .set({ adminUserId: null, status: "inactive" })
      .where(eq(salesStaff.adminUserId, id));
    await tx
      .delete(adminUserSalesScopes)
      .where(eq(adminUserSalesScopes.adminUserId, id));
    await tx
      .delete(adminUserPermissions)
      .where(eq(adminUserPermissions.adminUserId, id));
    await tx
      .delete(passwordResetCodes)
      .where(eq(passwordResetCodes.adminUserId, id));
    await tx.delete(adminUsers).where(eq(adminUsers.id, id));
    return { success: true as const };
  });
}

// ─── 消息中心（前后台互通）─────────────────────────────────────────────────────

/**
 * 会话编号的日期部分必须取北京时间。
 *
 * 若用 `d.getFullYear()` 等本地时区方法，一旦服务器时区被误改或
 * 应用迁移到非 UTC+8 环境，编号中的日期会与业务当天错位，
 * 导致运营按编号检索当日会话时遗漏记录。
 */
function genThreadNo() {
  const parts = getBeijingDateParts(new Date());
  const ymd = parts
    ? `${parts.year}${String(parts.month).padStart(2, "0")}${String(parts.day).padStart(2, "0")}`
    : "00000000";
  return `MT${ymd}${Math.floor(1000 + Math.random() * 9000)}`;
}

/** 客户公司资料快照（前台提交时附带） */
export interface CompanyProfileSnapshot {
  companyName?: string | null;
  creditCode?: string | null;
  companyType?: string | null;
  legalPerson?: string | null;
  companyRole?: string | null;
  regAddress?: string | null;
  certLevel?: string | null;
  [key: string]: unknown;
}

export interface ComplaintContextSnapshot {
  reportId: number;
  reason: string;
  detail?: string | null;
  conversationId: number;
  createdAt: string;
  reporter: {
    userId: number;
    name: string;
    phone?: string | null;
    wechatId?: string | null;
    companyName?: string | null;
  };
  reported: {
    userId: number;
    name: string;
    phone?: string | null;
    wechatId?: string | null;
    companyName?: string | null;
  };
  [key: string]: unknown;
}

type PortalMessageThreadType =
  | "general"
  | "inquiry"
  | "service"
  | "onboarding"
  | "zhuomuniao_cooperation"
  | "order_consultation"
  | "crm_apply"
  | "complaint"
  /** 已有生产枚举值；本轮不新增其筛选或 UI，只维持历史 service 回退。 */
  | "domestic_substitution";
type EffectiveMessageThreadType = Exclude<PortalMessageThreadType, "general">;

/**
 * 消息中心展示快速询价、在线客服、开通消息、合作/订货咨询和举报投诉。历史 general 是旧调用漏传类型的兼容值：
 * 询价主题归 inquiry、企业开通申请归 crm_apply，其余归在线客服。
 */
export function resolvePortalMessageThreadType(input: {
  threadType?: PortalMessageThreadType | null;
  subject?: string | null;
}): EffectiveMessageThreadType {
  if (
    input.threadType &&
    input.threadType !== "general" &&
    input.threadType !== "domestic_substitution"
  )
    return input.threadType;
  const subject = input.subject?.trim() ?? "";
  if (subject.includes("企业开通申请")) return "crm_apply";
  if (subject.includes("询价")) return "inquiry";
  return "service";
}

function effectiveMessageThreadTypeSql() {
  return sql<EffectiveMessageThreadType>`CASE
    WHEN ${messageThreads.threadType} IN ('inquiry', 'service', 'onboarding', 'zhuomuniao_cooperation', 'order_consultation', 'crm_apply', 'complaint')
      THEN ${messageThreads.threadType}
    WHEN ${messageThreads.subject} LIKE '%企业开通申请%'
      THEN 'crm_apply'
    WHEN ${messageThreads.subject} LIKE '%询价%'
      THEN 'inquiry'
    ELSE 'service'
  END`;
}

/** 前台提交消息：新建会话或在已有会话追加消息。 */
export async function createPortalMessage(input: {
  threadNo?: string | null;
  clientMessageId?: string | null;
  subject?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  portalUserId?: string | null;
  threadType?:
    | "general"
    | "inquiry"
    | "service"
    | "onboarding"
    | "zhuomuniao_cooperation"
    | "order_consultation"
    | "crm_apply"
    | "complaint"
    | null;
  companyProfile?: CompanyProfileSnapshot | null;
  complaintContext?: ComplaintContextSnapshot | null;
  content: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const validateExisting = (existing: {
    messageId: number;
    threadId: number;
    threadNo: string;
    content: string;
    portalUserId: string | null;
  }) => {
    if (existing.content !== input.content) {
      throw new Error("消息幂等键与原留言内容不一致");
    }
    if (
      input.portalUserId &&
      existing.portalUserId &&
      existing.portalUserId !== input.portalUserId
    ) {
      throw new Error("消息幂等键与原留言用户不一致");
    }
    return {
      threadNo: existing.threadNo,
      threadId: existing.threadId,
      messageId: existing.messageId,
      deduplicated: true,
    };
  };

  const findExisting = async () => {
    if (!input.clientMessageId) return undefined;
    const rows = await db
      .select({
        messageId: messages.id,
        threadId: messages.threadId,
        threadNo: messageThreads.threadNo,
        content: messages.content,
        portalUserId: messageThreads.portalUserId,
      })
      .from(messages)
      .innerJoin(messageThreads, eq(messageThreads.id, messages.threadId))
      .where(eq(messages.clientMessageId, input.clientMessageId))
      .limit(1);
    return rows[0];
  };

  const existingBeforeTransaction = await findExisting();
  if (existingBeforeTransaction)
    return validateExisting(existingBeforeTransaction);

  try {
    return await db.transaction(async tx => {
      if (input.clientMessageId) {
        const existingRows = await tx
          .select({
            messageId: messages.id,
            threadId: messages.threadId,
            threadNo: messageThreads.threadNo,
            content: messages.content,
            portalUserId: messageThreads.portalUserId,
          })
          .from(messages)
          .innerJoin(messageThreads, eq(messageThreads.id, messages.threadId))
          .where(eq(messages.clientMessageId, input.clientMessageId))
          .limit(1);
        if (existingRows[0]) return validateExisting(existingRows[0]);
      }

      let thread: { id: number; threadNo: string } | undefined;
      if (input.threadNo) {
        const rows = await tx
          .select({ id: messageThreads.id, threadNo: messageThreads.threadNo })
          .from(messageThreads)
          .where(eq(messageThreads.threadNo, input.threadNo))
          .limit(1);
        thread = rows[0];
      }

      const preview = input.content.slice(0, 200);
      if (!thread) {
        const threadNo = genThreadNo();
        await tx.insert(messageThreads).values({
          threadNo,
          subject: input.subject ?? preview.slice(0, 100),
          contactName: input.contactName ?? null,
          contactPhone: input.contactPhone ?? null,
          contactEmail: input.contactEmail ?? null,
          portalUserId: input.portalUserId ?? null,
          threadType: resolvePortalMessageThreadType(input),
          companyProfile: input.companyProfile ?? null,
          complaintContext: input.complaintContext ?? null,
          adminUnreadCount: 1,
          lastMessagePreview: preview,
          lastMessageAt: new Date(),
        });
        const rows = await tx
          .select({ id: messageThreads.id, threadNo: messageThreads.threadNo })
          .from(messageThreads)
          .where(eq(messageThreads.threadNo, threadNo))
          .limit(1);
        thread = rows[0];
      } else {
        await tx
          .update(messageThreads)
          .set({
            status: "open",
            adminUnreadCount: sql`${messageThreads.adminUnreadCount} + 1`,
            lastMessagePreview: preview,
            lastMessageAt: new Date(),
            ...(input.contactName ? { contactName: input.contactName } : {}),
            ...(input.contactPhone ? { contactPhone: input.contactPhone } : {}),
            ...(input.contactEmail ? { contactEmail: input.contactEmail } : {}),
            ...(input.companyProfile
              ? { companyProfile: input.companyProfile }
              : {}),
            ...(input.complaintContext
              ? { complaintContext: input.complaintContext }
              : {}),
            ...(input.threadType
              ? { threadType: resolvePortalMessageThreadType(input) }
              : {}),
          })
          .where(eq(messageThreads.id, thread.id));
      }
      if (!thread) throw new Error("消息会话创建失败");

      await tx.insert(messages).values({
        threadId: thread.id,
        clientMessageId: input.clientMessageId ?? null,
        senderType: "portal",
        senderName: input.contactName ?? null,
        content: input.content,
      });
      const messageIdResult = await tx.execute(
        sql`SELECT LAST_INSERT_ID() AS id`
      );
      const messageIdRows = (
        messageIdResult as unknown as [Array<{ id: number }>, unknown]
      )[0];
      const messageId = Number(messageIdRows[0]?.id);
      return {
        threadNo: thread.threadNo,
        threadId: thread.id,
        messageId,
        deduplicated: false,
      };
    });
  } catch (error) {
    const mysqlError = error as {
      errno?: number;
      code?: string;
      cause?: { errno?: number; code?: string };
    };
    const duplicate =
      mysqlError.errno === 1062 ||
      mysqlError.code === "ER_DUP_ENTRY" ||
      mysqlError.cause?.errno === 1062 ||
      mysqlError.cause?.code === "ER_DUP_ENTRY";
    if (!duplicate || !input.clientMessageId) throw error;

    const existingAfterConflict = await findExisting();
    if (!existingAfterConflict) throw error;
    return validateExisting(existingAfterConflict);
  }
}

/**
 * 首页“免费入驻”点击：在后台 ERP 权威库中完成“确认未开通 + 创建开通消息”。
 *
 * 与正式 submitCrmApplication 严格分离：这里只产生 message_threads.onboarding，
 * 不创建或修改商户审核状态。按前台用户串行化，并在同一开通会话内 24 小时去重。
 */
export async function createPortalOnboardingLead(input: {
  clientMessageId: string;
  portalUserId: string;
  crmPortalUserId?: string | null;
  contactName: string;
  contactPhone?: string | null;
  contactEmail?: string | null;
  companyProfile?: CompanyProfileSnapshot | null;
  content: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const portalUserId = normalizePortalUserId(input.portalUserId);
  if (!portalUserId) throw new Error("开通消息缺少有效的前台用户 ID");
  if (!input.clientMessageId.startsWith("onboarding-"))
    throw new Error("开通消息幂等键前缀不正确");
  const crmPortalUserId =
    normalizePortalUserId(input.crmPortalUserId) ?? portalUserId;
  const recentThreshold = new Date(Date.now() - 24 * 60 * 60 * 1_000);

  return db.transaction(async tx => {
    // 写入同一 guard 行会取得并持有行锁直至本事务提交/回滚；连接归还连接池后不会残留锁。
    await tx
      .insert(onboardingLeadGuards)
      .values({ portalUserId })
      .onDuplicateKeyUpdate({ set: { updatedAt: new Date() } });
    const guardRows = await tx
      .select({
        lastOnboardingLeadAt: onboardingLeadGuards.lastOnboardingLeadAt,
      })
      .from(onboardingLeadGuards)
      .where(eq(onboardingLeadGuards.portalUserId, portalUserId))
      .limit(1)
      .for("update");
    const lastOnboardingLeadAt = guardRows[0]?.lastOnboardingLeadAt;

    const linkedMerchants = await tx
      .select({ id: merchants.id, crmStatus: merchants.crmStatus })
      .from(merchants)
      .where(eq(merchants.crmOwnerPortalUserId, crmPortalUserId))
      .for("update");
    if (linkedMerchants.some(row => row.crmStatus === "enabled")) {
      return {
        status: "already_enabled" as const,
        threadNo: null,
        threadId: null,
        messageId: null,
      };
    }

    const existingThreads = await tx
      .select({ id: messageThreads.id, threadNo: messageThreads.threadNo })
      .from(messageThreads)
      .where(
        and(
          eq(messageThreads.portalUserId, portalUserId),
          eq(messageThreads.threadType, "onboarding")
        )
      )
      .orderBy(desc(messageThreads.lastMessageAt))
      .limit(1)
      .for("update");
    let thread = existingThreads[0];

    if (
      thread &&
      lastOnboardingLeadAt &&
      lastOnboardingLeadAt >= recentThreshold
    ) {
      const latestLeadMessages = await tx
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.threadId, thread.id),
            eq(messages.senderType, "portal"),
            like(messages.clientMessageId, "onboarding-%")
          )
        )
        .orderBy(desc(messages.createdAt))
        .limit(1);
      if (latestLeadMessages[0]) {
        return {
          status: "deduplicated" as const,
          threadNo: thread.threadNo,
          threadId: thread.id,
          messageId: latestLeadMessages[0].id,
        };
      }
    }

    const preview = input.content.slice(0, 200);
    if (!thread) {
      const threadNo = genThreadNo();
      await tx.insert(messageThreads).values({
        threadNo,
        subject: `ERP开通意向 - ${input.contactName}`,
        contactName: input.contactName,
        contactPhone: input.contactPhone ?? null,
        contactEmail: input.contactEmail ?? null,
        portalUserId,
        threadType: "onboarding",
        companyProfile: input.companyProfile ?? null,
        adminUnreadCount: 1,
        lastMessagePreview: preview,
        lastMessageAt: new Date(),
      });
      const createdThreads = await tx
        .select({ id: messageThreads.id, threadNo: messageThreads.threadNo })
        .from(messageThreads)
        .where(eq(messageThreads.threadNo, threadNo))
        .limit(1);
      thread = createdThreads[0];
    } else {
      await tx
        .update(messageThreads)
        .set({
          status: "open",
          adminUnreadCount: sql`${messageThreads.adminUnreadCount} + 1`,
          lastMessagePreview: preview,
          lastMessageAt: new Date(),
          contactName: input.contactName,
          contactPhone: input.contactPhone ?? null,
          contactEmail: input.contactEmail ?? null,
          companyProfile: input.companyProfile ?? null,
        })
        .where(eq(messageThreads.id, thread.id));
    }
    if (!thread) throw new Error("开通消息会话创建失败");

    await tx.insert(messages).values({
      threadId: thread.id,
      clientMessageId: input.clientMessageId,
      senderType: "portal",
      senderName: input.contactName,
      content: input.content,
    });
    await tx
      .update(onboardingLeadGuards)
      .set({
        lastOnboardingLeadAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(onboardingLeadGuards.portalUserId, portalUserId));
    const messageIdResult = await tx.execute(
      sql`SELECT LAST_INSERT_ID() AS id`
    );
    const messageIdRows = (
      messageIdResult as unknown as [Array<{ id: number }>, unknown]
    )[0];
    return {
      status: "created" as const,
      threadNo: thread.threadNo,
      threadId: thread.id,
      messageId: Number(messageIdRows[0]?.id),
    };
  });
}

/** 小程序举报投诉：在管理后台创建独立消息线程。 */
export async function createPortalComplaint(input: {
  reportId: number;
  reason: "fraud" | "harassment" | "false_inventory" | "illegal" | "other";
  detail?: string | null;
  conversationId: number;
  reporter: {
    userId: number;
    name: string;
    phone?: string | null;
    wechatId?: string | null;
    companyName?: string | null;
  };
  reported: {
    userId: number;
    name: string;
    phone?: string | null;
    wechatId?: string | null;
    companyName?: string | null;
  };
}) {
  const reasonLabel = {
    fraud: "涉嫌欺诈",
    harassment: "骚扰信息",
    false_inventory: "虚假库存",
    illegal: "违法违规",
    other: "其他问题",
  }[input.reason];
  const content = [
    `举报类型：${reasonLabel}`,
    `举报人：${input.reporter.name}`,
    `被举报人：${input.reported.name}`,
    `关联聊一聊会话：${input.conversationId}`,
    input.detail ? `补充说明：${input.detail}` : "补充说明：无",
  ].join("\n");
  const complaintContext: ComplaintContextSnapshot = {
    reportId: input.reportId,
    reason: input.reason,
    detail: input.detail ?? null,
    conversationId: input.conversationId,
    createdAt: new Date().toISOString(),
    reporter: input.reporter,
    reported: input.reported,
  };
  return createPortalMessage({
    clientMessageId: `chat-report:${input.reportId}`,
    subject: `举报投诉 - ${reasonLabel} - ${input.reported.name}`.slice(0, 256),
    contactName: input.reporter.name,
    contactPhone: input.reporter.phone ?? null,
    portalUserId: String(input.reporter.userId),
    threadType: "complaint",
    complaintContext,
    content,
  });
}

/** 前台拉取会话消息（并清零前台未读数） */
export async function getPortalThreadMessages(threadNo: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db
    .select()
    .from(messageThreads)
    .where(eq(messageThreads.threadNo, threadNo))
    .limit(1);
  const thread = rows[0];
  if (!thread) return null;
  const list = await db
    .select()
    .from(messages)
    .where(eq(messages.threadId, thread.id))
    .orderBy(messages.createdAt);
  if (thread.portalUnreadCount > 0) {
    await db
      .update(messageThreads)
      .set({ portalUnreadCount: 0 })
      .where(eq(messageThreads.id, thread.id));
  }
  return {
    threadNo: thread.threadNo,
    subject: thread.subject,
    status: thread.status,
    messages: list.map(m => ({
      id: m.id,
      senderType: m.senderType,
      senderName:
        m.senderType === "admin" ? (m.senderName ?? "平台客服") : m.senderName,
      content: m.content,
      createdAt: m.createdAt,
    })),
  };
}

/** 后台：会话列表（含开通、合作和订货咨询；正式企业资料申请始终排除 crm_apply） */
export async function getMessageThreads(input: {
  page: number;
  pageSize: number;
  status?: "open" | "closed";
  threadType?:
    | "inquiry"
    | "service"
    | "onboarding"
    | "zhuomuniao_cooperation"
    | "order_consultation"
    | "complaint";
  keyword?: string;
}) {
  const db = await getDb();
  if (!db) return { items: [], total: 0 };
  const conds = [];
  const effectiveThreadType = effectiveMessageThreadTypeSql();
  // 企业开通申请直接落商户管理，不在消息中心展示；旧 general 记录按主题归类。
  conds.push(sql`${effectiveThreadType} <> 'crm_apply'`);
  if (input.status) conds.push(eq(messageThreads.status, input.status));
  if (input.threadType)
    conds.push(sql`${effectiveThreadType} = ${input.threadType}`);
  if (input.keyword) {
    const kw = `%${input.keyword}%`;
    conds.push(
      or(
        like(messageThreads.subject, kw),
        like(messageThreads.contactName, kw),
        like(messageThreads.contactPhone, kw),
        like(messageThreads.contactEmail, kw),
        like(messageThreads.threadNo, kw)
      )
    );
  }
  const where = conds.length ? and(...conds) : undefined;
  const items = await db
    .select()
    .from(messageThreads)
    .where(where)
    .orderBy(desc(messageThreads.lastMessageAt))
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize);
  const totalRows = await db
    .select({ count: sql<number>`count(*)` })
    .from(messageThreads)
    .where(where);
  return {
    items: items.map(row => ({
      ...normalizeMessageThreadJson(row),
      threadType: resolvePortalMessageThreadType(row),
    })),
    total: Number(totalRows[0]?.count ?? 0),
  };
}

/** 后台：会话详情与消息列表（并清零后台未读数） */
export async function getMessageThreadDetail(threadId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(messageThreads)
    .where(eq(messageThreads.id, threadId))
    .limit(1);
  const normalizedThread = rows[0] ? normalizeMessageThreadJson(rows[0]) : null;
  const thread = normalizedThread
    ? {
        ...normalizedThread,
        threadType: resolvePortalMessageThreadType(normalizedThread),
      }
    : null;
  if (!thread) return null;
  const list = await db
    .select()
    .from(messages)
    .where(eq(messages.threadId, threadId))
    .orderBy(messages.createdAt);
  if (thread.adminUnreadCount > 0) {
    await db
      .update(messageThreads)
      .set({ adminUnreadCount: 0 })
      .where(eq(messageThreads.id, threadId));
  }

  return { thread, messages: list };
}

/** 后台：回复会话 */
export async function replyMessageThread(input: {
  threadId: number;
  content: string;
  adminId: number;
  adminName: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db
    .select()
    .from(messageThreads)
    .where(eq(messageThreads.id, input.threadId))
    .limit(1);
  if (!rows[0]) throw new Error("会话不存在");
  if (resolvePortalMessageThreadType(rows[0]) === "complaint") {
    throw new Error("举报投诉不支持直接回复，请处理后关闭");
  }
  await db.insert(messages).values({
    threadId: input.threadId,
    senderType: "admin",
    senderAdminId: input.adminId,
    senderName: input.adminName,
    content: input.content,
  });
  await db
    .update(messageThreads)
    .set({
      status: "open",
      portalUnreadCount: sql`${messageThreads.portalUnreadCount} + 1`,
      adminUnreadCount: 0,
      lastMessagePreview: input.content.slice(0, 200),
      lastMessageAt: new Date(),
    })
    .where(eq(messageThreads.id, input.threadId));
  return { success: true };
}

/** 后台：关闭/重开会话 */
export async function setMessageThreadStatus(
  threadId: number,
  status: "open" | "closed"
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(messageThreads)
    .set({ status })
    .where(eq(messageThreads.id, threadId));
  return { success: true };
}

/** 后台：全部未读消息总数（侧边栏角标，排除 crm_apply） */
export async function getAdminUnreadTotal() {
  const db = await getDb();
  if (!db) return 0;
  const effectiveThreadType = effectiveMessageThreadTypeSql();
  const rows = await db
    .select({
      total: sql<number>`COALESCE(SUM(${messageThreads.adminUnreadCount}), 0)`,
    })
    .from(messageThreads)
    .where(
      and(
        eq(messageThreads.status, "open"),
        sql`${effectiveThreadType} <> 'crm_apply'`
      )
    );
  return Number(rows[0]?.total ?? 0);
}

/** 前台：查询会话未读回复数（不清零，供前台"联系客服"按钮角标轮询） */
export async function getPortalThreadUnread(threadNo: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db
    .select({
      portalUnreadCount: messageThreads.portalUnreadCount,
      status: messageThreads.status,
      lastMessageAt: messageThreads.lastMessageAt,
    })
    .from(messageThreads)
    .where(eq(messageThreads.threadNo, threadNo))
    .limit(1);
  if (!rows[0]) return null;
  return {
    threadNo,
    unreadCount: rows[0].portalUnreadCount,
    status: rows[0].status,
    lastMessageAt: rows[0].lastMessageAt,
  };
}

// ─── 客户物料管理（跨库查询前台 dianzi51 库）────────────────────────────────────
// 生产环境后台库(dianzi51_admin)与前台库(dianzi51)在同一 RDS 实例、同一账号，
// 可直接以 `dianzi51.表名` 跨库访问。开发环境（Manus TiDB）无该库，查询失败时
// 返回 available:false 供前端展示"生产环境可用"提示。

const PLATFORM_DB = platformDatabaseIdentifier();

export type AdminModuleNotificationCounts = Record<
  AdminNotificationModule,
  number
>;

type AdminModuleNotificationStat = {
  available: boolean;
  maxId: number;
  unread: number;
};

function emptyAdminModuleNotificationCounts(): AdminModuleNotificationCounts {
  return { merchants: 0, orders: 0, reviews: 0, portalUsers: 0 };
}

function notificationSalesScopeCondition(
  alias: "merchant" | "order",
  salesStaffCodes?: string[]
) {
  if (salesStaffCodes === undefined) return sql`1 = 1`;
  if (salesStaffCodes.length === 0) return sql`1 = 0`;
  return alias === "merchant"
    ? inArray(merchants.salesOwnerCode, salesStaffCodes)
    : sql`c.salesOwnerCode IN (${sql.join(
        salesStaffCodes.map(code => sql`${code}`),
        sql`, `
      )})`;
}

async function getAdminModuleNotificationStat(
  module: AdminNotificationModule,
  lastSeenId: number | null,
  salesStaffCodes?: string[]
): Promise<AdminModuleNotificationStat> {
  const db = await getDb();
  if (!db) return { available: false, maxId: lastSeenId ?? 0, unread: 0 };

  try {
    if (module === "merchants") {
      const scope = notificationSalesScopeCondition(
        "merchant",
        salesStaffCodes
      );
      const [maxRow] = await db
        .select({ maxId: sql<number>`COALESCE(MAX(${merchants.id}), 0)` })
        .from(merchants);
      if (lastSeenId === null)
        return {
          available: true,
          maxId: Number(maxRow?.maxId ?? 0),
          unread: 0,
        };
      const [countRow] = await db
        .select({ unread: sql<number>`COUNT(*)` })
        .from(merchants)
        .where(and(gt(merchants.id, lastSeenId), scope));
      return {
        available: true,
        maxId: Number(maxRow?.maxId ?? 0),
        unread: Number(countRow?.unread ?? 0),
      };
    }

    if (module === "orders") {
      const scope = notificationSalesScopeCondition("order", salesStaffCodes);
      const maxResult = (await db.execute(sql`
        SELECT COALESCE(MAX(id), 0) AS maxId FROM ${sql.raw(PLATFORM_DB)}.orders
      `)) as unknown as [{ maxId: number }[], unknown];
      const maxId = Number(maxResult[0]?.[0]?.maxId ?? 0);
      if (lastSeenId === null) return { available: true, maxId, unread: 0 };
      const countResult = (await db.execute(sql`
        SELECT COUNT(*) AS unread
          FROM ${sql.raw(PLATFORM_DB)}.orders o
          LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies c ON c.userId = o.buyerId
         WHERE o.id > ${lastSeenId} AND ${scope}
      `)) as unknown as [{ unread: number }[], unknown];
      return {
        available: true,
        maxId,
        unread: Number(countResult[0]?.[0]?.unread ?? 0),
      };
    }

    const tableName = module === "reviews" ? "public_company_reviews" : "users";
    const maxWhere =
      module === "portalUsers" ? sql`WHERE role = 'user'` : sql``;
    const maxResult = (await db.execute(sql`
      SELECT COALESCE(MAX(id), 0) AS maxId
        FROM ${sql.raw(PLATFORM_DB)}.${sql.raw(tableName)}
        ${maxWhere}
    `)) as unknown as [{ maxId: number }[], unknown];
    const maxId = Number(maxResult[0]?.[0]?.maxId ?? 0);
    if (lastSeenId === null) return { available: true, maxId, unread: 0 };
    const unreadWhere =
      module === "portalUsers"
        ? sql`role = 'user' AND id > ${lastSeenId}`
        : sql`id > ${lastSeenId}`;
    const countResult = (await db.execute(sql`
      SELECT COUNT(*) AS unread
        FROM ${sql.raw(PLATFORM_DB)}.${sql.raw(tableName)}
       WHERE ${unreadWhere}
    `)) as unknown as [{ unread: number }[], unknown];
    return {
      available: true,
      maxId,
      unread: Number(countResult[0]?.[0]?.unread ?? 0),
    };
  } catch (error) {
    console.warn(
      `[Database] 查询后台模块新增提醒失败 (${module}):`,
      (error as Error).message
    );
    return { available: false, maxId: lastSeenId ?? 0, unread: 0 };
  }
}

/**
 * 首次读取某模块时以当前最大业务 ID 建立基线，不把上线前历史数据全部标红。
 * 已有游标只统计当前管理员销售范围内、ID 大于游标的新增记录。
 */
export async function getAdminModuleNotificationSummary(input: {
  viewerKey: string;
  modules: AdminNotificationModule[];
  salesStaffCodes?: string[];
}) {
  const db = await getDb();
  const counts = emptyAdminModuleNotificationCounts();
  if (!db || input.modules.length === 0) return { counts };

  const rows = await db
    .select({
      module: adminModuleNotificationCursors.module,
      lastSeenId: adminModuleNotificationCursors.lastSeenId,
    })
    .from(adminModuleNotificationCursors)
    .where(
      and(
        eq(adminModuleNotificationCursors.viewerKey, input.viewerKey),
        inArray(adminModuleNotificationCursors.module, input.modules)
      )
    );
  const cursors = new Map(
    rows.map(row => [row.module, Number(row.lastSeenId)])
  );

  const stats = await Promise.all(
    input.modules.map(async module => ({
      module,
      stat: await getAdminModuleNotificationStat(
        module,
        cursors.get(module) ?? null,
        input.salesStaffCodes
      ),
    }))
  );

  for (const { module, stat } of stats) {
    if (!stat.available) continue;
    const lastSeenId = cursors.get(module);
    if (lastSeenId === undefined) {
      await db.execute(sql`
        INSERT INTO ${adminModuleNotificationCursors}
          (\`viewerKey\`, \`module\`, \`lastSeenId\`)
        VALUES (${input.viewerKey}, ${module}, ${stat.maxId})
        ON DUPLICATE KEY UPDATE \`viewerKey\` = VALUES(\`viewerKey\`)
      `);
      continue;
    }
    counts[module] = stat.unread;
  }

  return { counts };
}

/** 进入模块即把该账号的游标推进到当前全局最大 ID；其他管理员游标不受影响。 */
export async function markAdminModuleNotificationsSeen(input: {
  viewerKey: string;
  module: AdminNotificationModule;
  salesStaffCodes?: string[];
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const stat = await getAdminModuleNotificationStat(
    input.module,
    null,
    input.salesStaffCodes
  );
  if (!stat.available)
    return { success: false as const, module: input.module, lastSeenId: 0 };

  await db.execute(sql`
    INSERT INTO ${adminModuleNotificationCursors}
      (\`viewerKey\`, \`module\`, \`lastSeenId\`)
    VALUES (${input.viewerKey}, ${input.module}, ${stat.maxId})
    ON DUPLICATE KEY UPDATE
      \`lastSeenId\` = GREATEST(\`lastSeenId\`, VALUES(\`lastSeenId\`)),
      \`updatedAt\` = CURRENT_TIMESTAMP
  `);
  return {
    success: true as const,
    module: input.module,
    lastSeenId: stat.maxId,
  };
}

/**
 * 平台库存按企业信用代码做后台销售范围隔离时使用的规范化集合。
 * `undefined` 表示超级管理员不受限；空数组表示普通后台账号没有任何可见企业。
 */
function normalizePlatformCreditCodes(creditCodes?: string[]) {
  if (creditCodes === undefined) return undefined;
  return Array.from(
    new Set(
      creditCodes
        .map(code => code.replace(/\s+/g, "").toUpperCase())
        .filter(Boolean)
    )
  );
}

function platformCreditScopeCondition(creditCodes: string[]) {
  return sql`UPPER(REPLACE(c.creditCode, ' ', '')) IN (${sql.join(
    creditCodes.map(code => sql`${code}`),
    sql`, `
  )})`;
}

export type PlatformInventoryRow = {
  id: number;
  userId: number;
  /** 明确的发布者 ID；保留 userId 以兼容现有客户端。 */
  publisherUserId: number;
  partNumber: string;
  brand: string;
  category: string;
  pkg: string | null;
  qtyOnSale: number;
  priceEx: string | null;
  priceIncl: string | null;
  status: "draft" | "published" | "offshelf";
  publishedAt: Date | null;
  createdAt: Date;
  companyName: string | null;
  creditCode: string | null;
  userName: string | null;
  userPhone: string | null;
  photos: { key?: string; url?: string; name?: string }[] | string | null;
  offshelfBy: "user" | "admin" | "system" | null;
  offshelfReason: string | null;
};

export type PlatformInventoryPublisher = {
  userId: number;
  name: string | null;
  phone: string | null;
};

/** 后台：查询商户在前台发布的物料（JOIN companies 获取企业名/信用代码）。 */
export async function listMerchantInventories(
  params: {
    creditCode?: string;
    publisherUserId?: number;
    keyword?: string;
    status?: "published" | "draft" | "offshelf" | "all";
    page?: number;
    pageSize?: number;
  },
  allowedCreditCodes?: string[]
) {
  const db = await getDb();
  if (!db)
    return {
      available: false,
      items: [] as PlatformInventoryRow[],
      total: 0,
      publishers: [] as PlatformInventoryPublisher[],
    };
  const {
    creditCode,
    publisherUserId,
    keyword,
    status = "published",
    page = 1,
    pageSize = 20,
  } = params;
  const normalizedAllowedCreditCodes =
    normalizePlatformCreditCodes(allowedCreditCodes);
  if (
    normalizedAllowedCreditCodes !== undefined &&
    normalizedAllowedCreditCodes.length === 0
  ) {
    return {
      available: true,
      items: [] as PlatformInventoryRow[],
      total: 0,
      publishers: [] as PlatformInventoryPublisher[],
    };
  }
  const offset = (page - 1) * pageSize;
  const conds = [sql`1=1`];
  if (status !== "all") conds.push(sql`i.status = ${status}`);
  if (creditCode) conds.push(sql`c.creditCode = ${creditCode}`);
  if (publisherUserId) conds.push(sql`i.userId = ${publisherUserId}`);
  if (normalizedAllowedCreditCodes)
    conds.push(platformCreditScopeCondition(normalizedAllowedCreditCodes));
  if (keyword) {
    const kw = `%${keyword}%`;
    conds.push(
      sql`(i.partNumber LIKE ${kw} OR i.brand LIKE ${kw} OR c.companyName LIKE ${kw})`
    );
  }
  const whereSql = sql.join(conds, sql` AND `);
  // 发布者选项只受当前企业信用代码和销售范围约束，不受发布者、状态或关键词筛选影响。
  const publisherConds = [sql`1=1`];
  if (creditCode) publisherConds.push(sql`c.creditCode = ${creditCode}`);
  if (normalizedAllowedCreditCodes)
    publisherConds.push(
      platformCreditScopeCondition(normalizedAllowedCreditCodes)
    );
  const publisherWhereSql = sql.join(publisherConds, sql` AND `);
  try {
    const publisherRows = (await db.execute(sql`
      SELECT DISTINCT i.userId AS userId, u.name AS name, u.phone AS phone
      FROM ${sql.raw(PLATFORM_DB)}.inventories i
      LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies c
        ON c.enterpriseId = i.enterpriseId
        OR (i.enterpriseId IS NULL AND c.userId = i.userId)
      LEFT JOIN ${sql.raw(PLATFORM_DB)}.users u ON u.id = i.userId
      WHERE ${publisherWhereSql}
      ORDER BY u.name ASC, i.userId ASC
    `)) as unknown as [PlatformInventoryPublisher[], unknown];
    const countRows = (await db.execute(sql`
      SELECT COUNT(*) AS cnt
      FROM ${sql.raw(PLATFORM_DB)}.inventories i
      LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies c
        ON c.enterpriseId = i.enterpriseId
        OR (i.enterpriseId IS NULL AND c.userId = i.userId)
      WHERE ${whereSql}
    `)) as unknown as [{ cnt: number }[], unknown];
    const total = Number(
      (countRows[0]?.[0] as { cnt?: number } | undefined)?.cnt ?? 0
    );
    const rows = (await db.execute(sql`
      SELECT i.id, i.userId, i.partNumber, i.brand, i.category, i.pkg,
             i.qtyOnSale, i.priceEx, i.priceIncl, i.status, i.publishedAt, i.createdAt,
             i.photos, i.offshelfBy, i.offshelfReason,
             c.companyName, c.creditCode,
             u.name AS userName, u.phone AS userPhone
      FROM ${sql.raw(PLATFORM_DB)}.inventories i
      LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies c
        ON c.enterpriseId = i.enterpriseId
        OR (i.enterpriseId IS NULL AND c.userId = i.userId)
      LEFT JOIN ${sql.raw(PLATFORM_DB)}.users u ON u.id = i.userId
      WHERE ${whereSql}
      ORDER BY i.publishedAt DESC, i.id DESC
      LIMIT ${pageSize} OFFSET ${offset}
    `)) as unknown as [PlatformInventoryRow[], unknown];
    const items = (rows[0] ?? []).map(row => ({
      ...row,
      userId: Number(row.userId),
      publisherUserId: Number(row.userId),
    }));
    const publishers = (publisherRows[0] ?? []).map(row => ({
      userId: Number(row.userId),
      name: row.name ?? null,
      phone: row.phone ?? null,
    }));
    return { available: true, items, total, publishers };
  } catch (error) {
    console.warn(
      "[Database] 跨库查询前台物料失败（开发环境无 dianzi51 库属正常）:",
      (error as Error).message
    );
    return {
      available: false,
      items: [] as PlatformInventoryRow[],
      total: 0,
      publishers: [] as PlatformInventoryPublisher[],
    };
  }
}

/**
 * 后台批量下架前台物料。锁定读取、状态变更及后台审计在同一个事务中完成；
 * 审计写入失败会令整个事务回滚，不能出现“已下架但没有操作人记录”的状态。
 */
export async function bulkOffshelfPlatformInventories(
  ids: number[],
  reason: string,
  allowedCreditCodes?: string[],
  actor?: MaterialAuditActor
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  if (
    ids.length < 1 ||
    ids.length > 50 ||
    new Set(ids).size !== ids.length ||
    ids.some(id => !Number.isSafeInteger(id) || id <= 0)
  ) {
    throw new Error("物料 ID 列表无效");
  }
  const normalizedReason = reason.trim();
  if (!normalizedReason || normalizedReason.length > 255)
    throw new Error("下架原因无效");
  const normalizedAllowedCreditCodes =
    normalizePlatformCreditCodes(allowedCreditCodes);
  if (
    normalizedAllowedCreditCodes !== undefined &&
    normalizedAllowedCreditCodes.length === 0
  ) {
    return {
      success: false as const,
      results: ids.map(id => ({
        id,
        success: false as const,
        error: "物料不存在或不在您负责的范围内",
      })),
    };
  }
  try {
    const creditScopeSql = normalizedAllowedCreditCodes
      ? sql` AND ${platformCreditScopeCondition(normalizedAllowedCreditCodes)}`
      : sql``;
    return await db.transaction(async tx => {
      const lockedRows = (await tx.execute(sql`
        SELECT i.id, i.userId, i.status, c.creditCode, c.companyName
        FROM ${sql.raw(PLATFORM_DB)}.inventories i
        LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies c
          ON c.enterpriseId = i.enterpriseId
          OR (i.enterpriseId IS NULL AND c.userId = i.userId)
        WHERE i.id IN (${sql.join(
          ids.map(id => sql`${id}`),
          sql`, `
        )})${creditScopeSql}
        ORDER BY i.id ASC
        FOR UPDATE
      `)) as unknown as [
        [
          {
            id: number;
            userId: number;
            status: "draft" | "published" | "offshelf";
            creditCode: string | null;
            companyName: string | null;
          },
        ],
        unknown,
      ];
      const scopedRows = new Map<number, (typeof lockedRows)[0][number]>();
      for (const row of lockedRows[0] ?? [])
        scopedRows.set(Number(row.id), row);
      const results: Array<{ id: number; success: boolean; error?: string }> =
        [];
      for (const id of ids) {
        const target = scopedRows.get(id);
        if (!target) {
          results.push({
            id,
            success: false,
            error: "物料不存在或不在您负责的范围内",
          });
          continue;
        }
        if (target.status !== "published") {
          results.push({ id, success: false, error: "物料已不是发布状态" });
          continue;
        }
        const updated = (await tx.execute(sql`
          UPDATE ${sql.raw(PLATFORM_DB)}.inventories
          SET status = 'offshelf', publishedAt = NULL,
              offshelfBy = 'admin', offshelfReason = ${normalizedReason}
          WHERE id = ${id} AND status = 'published'
        `)) as unknown as [{ affectedRows?: number }, unknown];
        if (Number(updated[0]?.affectedRows ?? 0) !== 1) {
          results.push({ id, success: false, error: "物料已不是发布状态" });
          continue;
        }
        await tx.insert(auditLogs).values({
          operatorId: actor?.operatorId ?? null,
          operatorName: actor?.operatorName ?? "system",
          operatorRole: actor?.operatorRole ?? "system",
          action: "platform_material.offshelf",
          module: "merchants",
          targetType: "platform_inventory",
          targetId: String(id),
          beforeValue: {
            status: "published",
            publisherUserId: Number(target.userId),
            creditCode: target.creditCode,
            companyName: target.companyName,
          },
          afterValue: { status: "offshelf", offshelfBy: "admin" },
          ipAddress: actor?.ipAddress ?? null,
          userAgent: actor?.userAgent ?? null,
          result: "success",
          note: normalizedReason,
        });
        results.push({ id, success: true });
      }
      return { success: results.every(item => item.success), results };
    });
  } catch (error) {
    const msg = (error as Error).message || "";
    console.error("[Database] 批量下架前台物料失败:", msg);
    throw new Error("下架失败：无法访问前台数据库或写入审计日志");
  }
}

/** 单条下架复用批量事务核心，并维持原接口失败时抛错的兼容语义。 */
export async function offshelfPlatformInventory(
  id: number,
  reason: string,
  allowedCreditCodes?: string[],
  actor?: MaterialAuditActor
) {
  const result = await bulkOffshelfPlatformInventories(
    [id],
    reason,
    allowedCreditCodes,
    actor
  );
  const item = result.results[0];
  if (!item?.success) throw new Error(item?.error || "物料下架失败");
  return { success: true as const };
}

function assertPublisherBulkScope(
  creditCode: string,
  allowedCreditCodes?: string[]
) {
  const normalizedCreditCode = normalizeCreditCode(creditCode);
  if (!normalizedCreditCode) throw new Error("商户统一社会信用代码无效");
  const normalizedAllowedCreditCodes =
    normalizePlatformCreditCodes(allowedCreditCodes);
  if (
    normalizedAllowedCreditCodes !== undefined &&
    !normalizedAllowedCreditCodes.includes(normalizedCreditCode)
  ) {
    throw new Error("商户不存在或不在您负责的范围内");
  }
  return normalizedCreditCode;
}

/** 预览指定商户、指定发布人的全部已发布物料数量，不受当前分页和关键词影响。 */
export async function getPublisherPublishedInventoryCount(input: {
  creditCode: string;
  publisherUserId: number;
  allowedCreditCodes?: string[];
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalizedCreditCode = assertPublisherBulkScope(
    input.creditCode,
    input.allowedCreditCodes
  );
  try {
    const rows = (await db.execute(sql`
      SELECT COUNT(*) AS publishedCount, MAX(u.name) AS publisherName
      FROM ${sql.raw(PLATFORM_DB)}.inventories i
      LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies c
        ON c.enterpriseId = i.enterpriseId
        OR (i.enterpriseId IS NULL AND c.userId = i.userId)
      LEFT JOIN ${sql.raw(PLATFORM_DB)}.users u ON u.id = i.userId
      WHERE UPPER(REPLACE(c.creditCode, ' ', '')) = ${normalizedCreditCode}
        AND i.userId = ${input.publisherUserId}
        AND i.status = 'published'
    `)) as unknown as [
      [{ publishedCount: number; publisherName: string | null }],
      unknown,
    ];
    const row = rows[0]?.[0];
    return {
      publisherUserId: input.publisherUserId,
      publisherName: row?.publisherName ?? null,
      publishedCount: Number(row?.publishedCount ?? 0),
    };
  } catch (error) {
    console.error(
      "[Database] 查询发布人已发布物料数量失败:",
      (error as Error).message
    );
    throw new Error("无法读取该发布人的库存数量");
  }
}

/**
 * 下架指定商户中某发布人的全部已发布物料。选择、更新和商户级审计处于同一事务；
 * 不接收浏览器传入的物料 ID，因此不会受到分页、关键词或过期勾选状态影响。
 */
export async function bulkOffshelfPublisherInventories(input: {
  merchantId: number;
  creditCode: string;
  publisherUserId: number;
  reason: string;
  allowedCreditCodes?: string[];
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  if (
    !Number.isSafeInteger(input.publisherUserId) ||
    input.publisherUserId <= 0
  ) {
    throw new Error("发布人无效");
  }
  const normalizedReason = input.reason.trim();
  if (!normalizedReason || normalizedReason.length > 255)
    throw new Error("下架原因无效");
  const normalizedCreditCode = assertPublisherBulkScope(
    input.creditCode,
    input.allowedCreditCodes
  );
  try {
    return await db.transaction(async tx => {
      const lockedRows = (await tx.execute(sql`
        SELECT i.id, u.name AS publisherName
        FROM ${sql.raw(PLATFORM_DB)}.inventories i
        LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies c
          ON c.enterpriseId = i.enterpriseId
          OR (i.enterpriseId IS NULL AND c.userId = i.userId)
        LEFT JOIN ${sql.raw(PLATFORM_DB)}.users u ON u.id = i.userId
        WHERE UPPER(REPLACE(c.creditCode, ' ', '')) = ${normalizedCreditCode}
          AND i.userId = ${input.publisherUserId}
          AND i.status = 'published'
        ORDER BY i.id ASC
        FOR UPDATE
      `)) as unknown as [
        [{ id: number; publisherName: string | null }],
        unknown,
      ];
      const ids = (lockedRows[0] ?? []).map(row => Number(row.id));
      const publisherName = lockedRows[0]?.[0]?.publisherName ?? null;
      if (ids.length === 0) {
        return {
          success: true as const,
          publisherUserId: input.publisherUserId,
          publisherName,
          affected: 0,
        };
      }
      const updated = (await tx.execute(sql`
        UPDATE ${sql.raw(PLATFORM_DB)}.inventories i
        LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies c
          ON c.enterpriseId = i.enterpriseId
          OR (i.enterpriseId IS NULL AND c.userId = i.userId)
        SET i.status = 'offshelf', i.publishedAt = NULL,
            i.offshelfBy = 'admin', i.offshelfReason = ${normalizedReason}
        WHERE UPPER(REPLACE(c.creditCode, ' ', '')) = ${normalizedCreditCode}
          AND i.userId = ${input.publisherUserId}
          AND i.status = 'published'
      `)) as unknown as [{ affectedRows?: number }, unknown];
      const affected = Number(updated[0]?.affectedRows ?? 0);
      if (affected !== ids.length)
        throw new Error("发布人库存状态已变化，请刷新后重试");
      await tx.insert(auditLogs).values({
        operatorId: input.actor?.operatorId ?? null,
        operatorName: input.actor?.operatorName ?? "system",
        operatorRole: input.actor?.operatorRole ?? "system",
        action: "platform_material.publisher_bulk_offshelf",
        module: "merchants",
        targetType: "merchant",
        targetId: String(input.merchantId),
        beforeValue: {
          status: "published",
          publisherUserId: input.publisherUserId,
          publisherName,
          creditCode: normalizedCreditCode,
          inventoryCount: ids.length,
        },
        afterValue: { status: "offshelf", offshelfBy: "admin", affected },
        ipAddress: input.actor?.ipAddress ?? null,
        userAgent: input.actor?.userAgent ?? null,
        result: "success",
        note: normalizedReason,
      });
      return {
        success: true as const,
        publisherUserId: input.publisherUserId,
        publisherName,
        affected,
      };
    });
  } catch (error) {
    const message = (error as Error).message || "";
    if (message.includes("范围内") || message.includes("状态已变化"))
      throw error;
    console.error("[Database] 按发布人批量下架前台物料失败:", message);
    throw new Error("批量下架失败：无法访问前台数据库或写入审计日志");
  }
}

type PlatformInventoryExportRow = Pick<
  PlatformInventoryRow,
  | "id"
  | "userId"
  | "partNumber"
  | "brand"
  | "category"
  | "pkg"
  | "qtyOnSale"
  | "priceEx"
  | "priceIncl"
  | "status"
  | "publishedAt"
  | "createdAt"
  | "companyName"
  | "creditCode"
  | "userName"
>;

function csvCell(value: unknown) {
  let text =
    value instanceof Date
      ? value.toISOString()
      : value === null || value === undefined
        ? ""
        : String(value);
  if (/^[\t\r\n ]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** 构造 UTF-8 BOM + RFC4180 CSV；刻意不接收/输出发布者手机号。 */
export function createPlatformInventoryCsv(rows: PlatformInventoryExportRow[]) {
  const headers = [
    "ID",
    "Publisher User ID",
    "Publisher Name",
    "Part Number",
    "Brand",
    "Category",
    "Package",
    "Quantity",
    "Price Ex",
    "Price Incl",
    "Status",
    "Published At",
    "Created At",
    "Company Name",
    "Credit Code",
  ];
  const lines = rows.map(row =>
    [
      row.id,
      row.userId,
      row.userName,
      row.partNumber,
      row.brand,
      row.category,
      row.pkg,
      row.qtyOnSale,
      row.priceEx,
      row.priceIncl,
      row.status,
      row.publishedAt,
      row.createdAt,
      row.companyName,
      row.creditCode,
    ]
      .map(csvCell)
      .join(",")
  );
  return `\uFEFF${headers.map(csvCell).join(",")}\r\n${lines.join("\r\n")}`;
}

/** 按选中 ID 重新做服务端范围校验后导出；任何缺失或越权 ID 都拒绝整批导出。 */
export async function exportSelectedPlatformInventories(
  ids: number[],
  allowedCreditCodes?: string[]
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalizedAllowedCreditCodes =
    normalizePlatformCreditCodes(allowedCreditCodes);
  if (
    normalizedAllowedCreditCodes !== undefined &&
    normalizedAllowedCreditCodes.length === 0
  ) {
    throw new Error("物料不存在或不在您负责的范围内");
  }
  const creditScopeSql = normalizedAllowedCreditCodes
    ? sql` AND ${platformCreditScopeCondition(normalizedAllowedCreditCodes)}`
    : sql``;
  try {
    const rows = (await db.execute(sql`
      SELECT i.id, i.userId, i.partNumber, i.brand, i.category, i.pkg,
             i.qtyOnSale, i.priceEx, i.priceIncl, i.status, i.publishedAt, i.createdAt,
             c.companyName, c.creditCode, u.name AS userName
      FROM ${sql.raw(PLATFORM_DB)}.inventories i
      LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies c
        ON c.enterpriseId = i.enterpriseId
        OR (i.enterpriseId IS NULL AND c.userId = i.userId)
      LEFT JOIN ${sql.raw(PLATFORM_DB)}.users u ON u.id = i.userId
      WHERE i.id IN (${sql.join(
        ids.map(id => sql`${id}`),
        sql`, `
      )})${creditScopeSql}
    `)) as unknown as [PlatformInventoryExportRow[], unknown];
    const byId = new Map((rows[0] ?? []).map(row => [Number(row.id), row]));
    if (byId.size !== ids.length)
      throw new Error("物料不存在或不在您负责的范围内");
    const orderedRows = ids.map(id => byId.get(id)!);
    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .format(new Date())
      .replace(/-/g, "");
    return {
      filename: `platform-materials-${date}.csv`,
      csv: createPlatformInventoryCsv(orderedRows),
    };
  } catch (error) {
    const msg = (error as Error).message || "";
    if (msg.includes("不存在") || msg.includes("范围内")) throw error;
    console.error("[Database] 导出前台物料失败:", msg);
    throw new Error("导出失败：无法访问前台数据库");
  }
}

/** 商户详情操作记录：只选择允许展示的列，避免 before/after、IP 和 UA 泄露。 */
export async function listMerchantOperationRecords(input: {
  merchantId: number;
  page: number;
  pageSize: number;
}) {
  const db = await getDb();
  if (!db) return { items: [], total: 0 };
  const condition = and(
    eq(auditLogs.module, "merchants"),
    eq(auditLogs.targetType, "merchant"),
    eq(auditLogs.targetId, String(input.merchantId))
  );
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(auditLogs)
    .where(condition);
  const items = await db
    .select({
      time: auditLogs.createdAt,
      action: auditLogs.action,
      operatorName: auditLogs.operatorName,
      role: auditLogs.operatorRole,
      result: auditLogs.result,
      note: auditLogs.note,
    })
    .from(auditLogs)
    .where(condition)
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize);
  return { items, total: Number(count) };
}

/** 首页精选由主站写入；后台只在上游成功后追加本地商户级不可变审计。 */
export async function recordMerchantHomepageFeatureAudit(input: {
  merchantId: number;
  featured: boolean;
  result: {
    featured: boolean;
    eligible: boolean;
    approvedPhotoCount: number;
    hasPublishedInventory: boolean;
    missingReasons: string[];
  };
  actor: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(auditLogs).values({
    operatorId: input.actor.operatorId ?? null,
    operatorName: input.actor.operatorName ?? "system",
    operatorRole: input.actor.operatorRole ?? "system",
    action: input.featured
      ? "merchant.homepage_feature.set"
      : "merchant.homepage_feature.unset",
    module: "merchants",
    targetType: "merchant",
    targetId: String(input.merchantId),
    afterValue: input.result,
    ipAddress: input.actor.ipAddress ?? null,
    userAgent: input.actor.userAgent ?? null,
    result: "success",
    note: input.featured ? "后台设置商户首页精选" : "后台取消商户首页精选",
  });
}

/**
 * 代理认证原件由主站私有存储。后台仅保留与本地商户关联的操作审计，严禁把
 * object key、短时 URL 或 base64 原文写进审计日志。
 */
export async function recordMerchantAgencyCertificationAudit(input: {
  merchantId: number;
  certificationId: number;
  action: "create" | "update" | "cancel" | "document_view";
  brands?: string[];
  replacedDocument?: boolean;
  expectedRevision?: number;
  requestId?: string;
  fileName?: string;
  expiresAt?: number;
  actor: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const action = `merchant.agency_certification.${input.action}`;
  await db.insert(auditLogs).values({
    operatorId: input.actor.operatorId ?? null,
    operatorName: input.actor.operatorName ?? "system",
    operatorRole: input.actor.operatorRole ?? "system",
    action,
    module: "merchants",
    targetType: "merchant",
    targetId: String(input.merchantId),
    afterValue: {
      certificationId: input.certificationId,
      ...(input.brands ? { brands: input.brands } : {}),
      ...(input.replacedDocument !== undefined
        ? { replacedDocument: input.replacedDocument }
        : {}),
      ...(input.expectedRevision !== undefined
        ? { expectedRevision: input.expectedRevision }
        : {}),
      ...(input.requestId ? { requestId: input.requestId } : {}),
      ...(input.fileName ? { fileName: input.fileName } : {}),
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
    },
    ipAddress: input.actor.ipAddress ?? null,
    userAgent: input.actor.userAgent ?? null,
    result: "success",
    note:
      input.action === "document_view"
        ? "后台查看商户代理证短时链接"
        : `后台${input.action === "cancel" ? "取消" : "保存"}商户代理认证`,
  });
}

// ─── 企业公司信息墙（跨库读写前台 dianzi51 库）──────────────────────────────

export type PlatformCompanyWallPhoto = {
  id: number;
  url: string;
  objectKey: string;
  thumbnailUrl: string | null;
  thumbnailObjectKey: string | null;
  name: string | null;
  mimeType: string;
  category:
    | "storefront"
    | "office"
    | "warehouse"
    | "production"
    | "team"
    | "other";
  caption: string | null;
  status: "pending" | "approved" | "rejected";
  sortOrder: number;
  createdAt: Date;
};

export async function getMerchantCompanyWall(creditCode: string) {
  const db = await getDb();
  if (!db)
    return {
      available: false as const,
      companyId: null,
      photos: [] as PlatformCompanyWallPhoto[],
    };
  const normalized = normalizeCreditCode(creditCode);
  try {
    const companiesRows = (await db.execute(sql`
      SELECT id, userId, homeCoverPhotoId, avatarPhotoId, avatarDisplayMode,
             avatarCropZoom, avatarCropX, avatarCropY
      FROM ${sql.raw(PLATFORM_DB)}.companies
      WHERE creditCode = ${normalized}
      LIMIT 1
    `)) as unknown as [
      {
        id: number;
        userId: number;
        homeCoverPhotoId: number | null;
        avatarPhotoId: number | null;
        avatarDisplayMode: "logo" | "photo";
        avatarCropZoom: string | number | null;
        avatarCropX: number | null;
        avatarCropY: number | null;
      }[],
      unknown,
    ];
    const company = companiesRows[0]?.[0];
    if (!company)
      return {
        available: true as const,
        companyId: null,
        photos: [] as PlatformCompanyWallPhoto[],
      };
    const photoRows = (await db.execute(sql`
      SELECT id, url, objectKey, thumbnailUrl, thumbnailObjectKey, name, mimeType, category, caption, status, sortOrder, createdAt
      FROM ${sql.raw(PLATFORM_DB)}.company_profile_photos
      WHERE companyId = ${company.id} AND deletedAt IS NULL
      ORDER BY sortOrder ASC, createdAt ASC
      LIMIT 9
    `)) as unknown as [PlatformCompanyWallPhoto[], unknown];
    return {
      available: true as const,
      companyId: Number(company.id),
      portalUserId: Number(company.userId),
      homeCoverPhotoId:
        company.homeCoverPhotoId === null
          ? null
          : Number(company.homeCoverPhotoId),
      avatarPhotoId:
        company.avatarPhotoId === null ? null : Number(company.avatarPhotoId),
      avatarDisplayMode:
        company.avatarDisplayMode === "photo"
          ? ("photo" as const)
          : ("logo" as const),
      avatarCrop: {
        zoom: Number(company.avatarCropZoom ?? 100) / 100,
        offsetX: Number(company.avatarCropX ?? 0),
        offsetY: Number(company.avatarCropY ?? 0),
      },
      photos: photoRows[0] ?? [],
    };
  } catch (error) {
    console.warn(
      "[Database] 跨库查询公司信息墙失败:",
      (error as Error).message
    );
    return {
      available: false as const,
      companyId: null,
      photos: [] as PlatformCompanyWallPhoto[],
    };
  }
}

export async function setMerchantCompanyDisplayPhoto(input: {
  merchantId: number;
  creditCode: string;
  kind: "home" | "search";
  photoId: number | null;
  expectedPhotoId: number | null;
  displayMode?: "logo" | "photo";
  crop?: { zoom: number; offsetX: number; offsetY: number };
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalized = normalizeCreditCode(input.creditCode);
  return db.transaction(async tx => {
    const companyRows = (await tx.execute(sql`
      SELECT id, homeCoverPhotoId, avatarPhotoId, avatarDisplayMode,
             avatarCropZoom, avatarCropX, avatarCropY
      FROM ${sql.raw(PLATFORM_DB)}.companies
      WHERE creditCode = ${normalized}
      LIMIT 1
      FOR UPDATE
    `)) as unknown as [
      {
        id: number;
        homeCoverPhotoId: number | null;
        avatarPhotoId: number | null;
        avatarDisplayMode: "logo" | "photo";
        avatarCropZoom: string | number | null;
        avatarCropX: number | null;
        avatarCropY: number | null;
      }[],
      unknown,
    ];
    const company = companyRows[0]?.[0];
    if (!company) throw new Error("PLATFORM_COMPANY_NOT_FOUND");

    const currentPhotoId =
      input.kind === "home"
        ? company.homeCoverPhotoId === null
          ? null
          : Number(company.homeCoverPhotoId)
        : company.avatarPhotoId === null
          ? null
          : Number(company.avatarPhotoId);
    if (currentPhotoId !== input.expectedPhotoId)
      throw new Error("COMPANY_DISPLAY_PHOTO_CHANGED");

    if (input.photoId !== null) {
      const photoRows = (await tx.execute(sql`
        SELECT id
        FROM ${sql.raw(PLATFORM_DB)}.company_profile_photos
        WHERE id = ${input.photoId} AND companyId = ${company.id}
          AND status = 'approved' AND deletedAt IS NULL
        LIMIT 1
      `)) as unknown as [{ id: number }[], unknown];
      if (!photoRows[0]?.[0]) throw new Error("COMPANY_DISPLAY_PHOTO_INVALID");
    }

    const crop = input.crop ?? { zoom: 1, offsetX: 0, offsetY: 0 };
    if (input.kind === "home") {
      await tx.execute(sql`
        UPDATE ${sql.raw(PLATFORM_DB)}.companies
        SET homeCoverPhotoId = ${input.photoId},
            homeCoverUpdatedBy = ${input.actor?.operatorId ?? null}, homeCoverUpdatedAt = NOW()
        WHERE id = ${company.id}
      `);
    } else {
      await tx.execute(sql`
        UPDATE ${sql.raw(PLATFORM_DB)}.companies
        SET avatarPhotoId = ${input.photoId},
            avatarDisplayMode = ${input.photoId === null ? "logo" : (input.displayMode ?? "photo")},
            avatarCropZoom = ${input.photoId === null ? 100 : Math.round(crop.zoom * 100)},
            avatarCropX = ${input.photoId === null ? 0 : crop.offsetX},
            avatarCropY = ${input.photoId === null ? 0 : crop.offsetY},
            avatarUpdatedBy = ${input.actor?.operatorId ?? null}, avatarUpdatedAt = NOW()
        WHERE id = ${company.id}
      `);
    }

    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action:
        input.kind === "home"
          ? "merchant.company_wall.home_cover"
          : "merchant.company_wall.search_display",
      module: "merchants",
      targetType: "merchant",
      targetId: String(input.merchantId),
      beforeValue:
        input.kind === "home"
          ? { photoId: currentPhotoId }
          : {
              photoId: currentPhotoId,
              displayMode: company.avatarDisplayMode,
              crop: {
                zoom: Number(company.avatarCropZoom ?? 100) / 100,
                offsetX: Number(company.avatarCropX ?? 0),
                offsetY: Number(company.avatarCropY ?? 0),
              },
            },
      afterValue:
        input.kind === "home"
          ? { photoId: input.photoId }
          : {
              photoId: input.photoId,
              displayMode: input.displayMode ?? "photo",
              crop,
            },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      note:
        input.kind === "home"
          ? "后台设置首页公司展示主图"
          : "后台设置搜索展示图",
    });

    return {
      success: true as const,
      homeCoverPhotoId:
        input.kind === "home" ? input.photoId : company.homeCoverPhotoId,
      avatarPhotoId:
        input.kind === "search" ? input.photoId : company.avatarPhotoId,
    };
  });
}

export async function createMerchantCompanyWallPhoto(input: {
  merchantId: number;
  creditCode: string;
  objectKey: string;
  url: string;
  thumbnailObjectKey: string;
  thumbnailUrl: string;
  name: string;
  mimeType: string;
  category: PlatformCompanyWallPhoto["category"];
  caption?: string | null;
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalized = normalizeCreditCode(input.creditCode);
  return db.transaction(async tx => {
    const companyRows = (await tx.execute(sql`
      SELECT id, userId
      FROM ${sql.raw(PLATFORM_DB)}.companies
      WHERE creditCode = ${normalized}
      LIMIT 1
      FOR UPDATE
    `)) as unknown as [{ id: number; userId: number }[], unknown];
    const company = companyRows[0]?.[0];
    if (!company) throw new Error("PLATFORM_COMPANY_NOT_FOUND");
    const prefix = `company-wall/${company.id}/`;
    if (!input.objectKey.startsWith(prefix))
      throw new Error("COMPANY_PHOTO_KEY_INVALID");
    if (!input.thumbnailObjectKey.startsWith(`${prefix}thumbs/`))
      throw new Error("COMPANY_PHOTO_THUMBNAIL_KEY_INVALID");
    const countRows = (await tx.execute(sql`
      SELECT COUNT(*) AS count
      FROM ${sql.raw(PLATFORM_DB)}.company_profile_photos
      WHERE companyId = ${company.id} AND deletedAt IS NULL
      FOR UPDATE
    `)) as unknown as [{ count: number }[], unknown];
    if (Number(countRows[0]?.[0]?.count ?? 0) >= 9)
      throw new Error("COMPANY_PHOTO_LIMIT_REACHED");
    const inserted = (await tx.execute(sql`
      INSERT INTO ${sql.raw(PLATFORM_DB)}.company_profile_photos
        (companyId, uploaderUserId, objectKey, url, thumbnailObjectKey, thumbnailUrl, name, mimeType, category, caption,
         status, sortOrder, reviewedAt, createdAt, updatedAt)
      VALUES
        (${company.id}, ${company.userId}, ${input.objectKey}, ${input.url}, ${input.thumbnailObjectKey}, ${input.thumbnailUrl}, ${input.name},
         ${input.mimeType}, ${input.category}, ${input.caption?.trim() || null}, 'approved',
         ${Number(countRows[0]?.[0]?.count ?? 0)}, NOW(), NOW(), NOW())
    `)) as unknown as [{ insertId?: number }, unknown];
    const photoId = Number(inserted[0]?.insertId ?? 0);
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: "merchant.company_wall.upload",
      module: "merchants",
      targetType: "merchant",
      targetId: String(input.merchantId),
      afterValue: {
        photoId,
        companyId: Number(company.id),
        category: input.category,
        caption: input.caption || null,
      },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      note: "后台代企业上传公司信息墙照片",
    });
    return { id: photoId, companyId: Number(company.id) };
  });
}

export async function updateMerchantCompanyWallPhoto(input: {
  merchantId: number;
  creditCode: string;
  photoId: number;
  category: PlatformCompanyWallPhoto["category"];
  caption?: string | null;
  sortOrder: number;
  status: "approved" | "rejected";
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalized = normalizeCreditCode(input.creditCode);
  return db.transaction(async tx => {
    const rows = (await tx.execute(sql`
      SELECT p.id, p.category, p.caption, p.sortOrder, p.status, p.companyId
      FROM ${sql.raw(PLATFORM_DB)}.company_profile_photos p
      INNER JOIN ${sql.raw(PLATFORM_DB)}.companies c ON c.id = p.companyId
      WHERE p.id = ${input.photoId} AND c.creditCode = ${normalized} AND p.deletedAt IS NULL
      LIMIT 1
      FOR UPDATE
    `)) as unknown as [
      {
        id: number;
        category: string;
        caption: string | null;
        sortOrder: number;
        status: string;
        companyId: number;
      }[],
      unknown,
    ];
    const before = rows[0]?.[0];
    if (!before) throw new Error("COMPANY_PHOTO_NOT_FOUND");
    await tx.execute(sql`
      UPDATE ${sql.raw(PLATFORM_DB)}.company_profile_photos
      SET category = ${input.category}, caption = ${input.caption?.trim() || null},
          sortOrder = ${input.sortOrder}, status = ${input.status},
          reviewedAt = NOW(), updatedAt = NOW()
      WHERE id = ${input.photoId} AND companyId = ${before.companyId}
    `);
    if (input.status !== "approved") {
      await tx.execute(sql`
        UPDATE ${sql.raw(PLATFORM_DB)}.companies
        SET avatarPhotoId = NULL, avatarUpdatedBy = NULL, avatarUpdatedAt = NOW()
        WHERE id = ${before.companyId} AND avatarPhotoId = ${input.photoId}
      `);
      await tx.execute(sql`
        UPDATE ${sql.raw(PLATFORM_DB)}.companies
        SET homeCoverPhotoId = NULL, homeCoverUpdatedBy = NULL, homeCoverUpdatedAt = NOW()
        WHERE id = ${before.companyId} AND homeCoverPhotoId = ${input.photoId}
      `);
    }
    const after = {
      category: input.category,
      caption: input.caption?.trim() || null,
      sortOrder: input.sortOrder,
      status: input.status,
    };
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: "merchant.company_wall.update",
      module: "merchants",
      targetType: "merchant",
      targetId: String(input.merchantId),
      beforeValue: before,
      afterValue: after,
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      note: "后台更新公司信息墙照片展示信息",
    });
    return { success: true };
  });
}

export async function deleteMerchantCompanyWallPhoto(input: {
  merchantId: number;
  creditCode: string;
  photoId: number;
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalized = normalizeCreditCode(input.creditCode);
  return db.transaction(async tx => {
    const rows = (await tx.execute(sql`
      SELECT p.id, p.url, p.category, p.caption, p.companyId
      FROM ${sql.raw(PLATFORM_DB)}.company_profile_photos p
      INNER JOIN ${sql.raw(PLATFORM_DB)}.companies c ON c.id = p.companyId
      WHERE p.id = ${input.photoId} AND c.creditCode = ${normalized} AND p.deletedAt IS NULL
      LIMIT 1
      FOR UPDATE
    `)) as unknown as [
      {
        id: number;
        url: string;
        category: string;
        caption: string | null;
        companyId: number;
      }[],
      unknown,
    ];
    const before = rows[0]?.[0];
    if (!before) throw new Error("COMPANY_PHOTO_NOT_FOUND");
    await tx.execute(sql`
      UPDATE ${sql.raw(PLATFORM_DB)}.companies
      SET avatarPhotoId = NULL, avatarUpdatedBy = NULL, avatarUpdatedAt = NOW()
      WHERE id = ${before.companyId} AND avatarPhotoId = ${input.photoId}
    `);
    await tx.execute(sql`
      UPDATE ${sql.raw(PLATFORM_DB)}.companies
      SET homeCoverPhotoId = NULL, homeCoverUpdatedBy = NULL, homeCoverUpdatedAt = NOW()
      WHERE id = ${before.companyId} AND homeCoverPhotoId = ${input.photoId}
    `);
    await tx.execute(sql`
      UPDATE ${sql.raw(PLATFORM_DB)}.company_profile_photos
      SET deletedAt = NOW(), updatedAt = NOW()
      WHERE id = ${input.photoId} AND companyId = ${before.companyId}
    `);
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: "merchant.company_wall.delete",
      module: "merchants",
      targetType: "merchant",
      targetId: String(input.merchantId),
      beforeValue: before,
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      note: "后台从公司信息墙移除照片（软删除）",
    });
    return { success: true };
  });
}

export async function reorderMerchantCompanyWallPhotos(input: {
  merchantId: number;
  creditCode: string;
  photoIds: number[];
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalized = normalizeCreditCode(input.creditCode);
  return db.transaction(async tx => {
    const rows = (await tx.execute(sql`
      SELECT p.id, p.sortOrder, p.companyId
      FROM ${sql.raw(PLATFORM_DB)}.company_profile_photos p
      INNER JOIN ${sql.raw(PLATFORM_DB)}.companies c ON c.id = p.companyId
      WHERE c.creditCode = ${normalized} AND p.deletedAt IS NULL
      ORDER BY p.sortOrder ASC, p.createdAt ASC
      FOR UPDATE
    `)) as unknown as [
      { id: number; sortOrder: number; companyId: number }[],
      unknown,
    ];
    const current = rows[0] ?? [];
    if (current.length !== input.photoIds.length)
      throw new Error("COMPANY_PHOTO_ORDER_STALE");
    const currentIds = new Set(current.map(row => Number(row.id)));
    if (
      new Set(input.photoIds).size !== input.photoIds.length ||
      input.photoIds.some(id => !currentIds.has(id))
    ) {
      throw new Error("COMPANY_PHOTO_ORDER_INVALID");
    }
    const companyId = current[0]?.companyId;
    if (!companyId) throw new Error("COMPANY_PHOTO_NOT_FOUND");
    for (let sortOrder = 0; sortOrder < input.photoIds.length; sortOrder += 1) {
      const photoId = input.photoIds[sortOrder];
      await tx.execute(sql`
        UPDATE ${sql.raw(PLATFORM_DB)}.company_profile_photos
        SET sortOrder = ${sortOrder}, updatedAt = NOW()
        WHERE id = ${photoId} AND companyId = ${companyId}
      `);
    }
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: "merchant.company_wall.reorder",
      module: "merchants",
      targetType: "merchant",
      targetId: String(input.merchantId),
      beforeValue: current.map(row => ({
        id: Number(row.id),
        sortOrder: Number(row.sortOrder),
      })),
      afterValue: input.photoIds.map((id, sortOrder) => ({ id, sortOrder })),
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      note: "后台调整公司信息墙照片顺序",
    });
    return { success: true };
  });
}

// ─── 公开评价管理（跨库读写前台 dianzi51 库）────────────────────────────────

export type PlatformPublicReviewStatus =
  | "published"
  | "user_deleted"
  | "platform_hidden";

export type PlatformPublicReviewRow = {
  id: number;
  revision: number;
  raterUserId: number;
  ratedUserId: number;
  raterCompanyName: string;
  ratedCompanyName: string | null;
  content: string;
  replyContent: string | null;
  repliedAt: Date | null;
  followUpContent: string | null;
  followedUpAt: Date | null;
  status: PlatformPublicReviewStatus;
  deletedByUserId: number | null;
  deletedAt: Date | null;
  hiddenReason: string | null;
  hiddenByAdminId: number | null;
  hiddenByAdminName: string | null;
  hiddenAt: Date | null;
  restoredByAdminId: number | null;
  restoredByAdminName: string | null;
  restoredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  images: Array<{ id: number; url: string }>;
};

export async function listPlatformPublicReviews(params: {
  status?: PlatformPublicReviewStatus | "all";
  keyword?: string;
  page?: number;
  pageSize?: number;
}) {
  const db = await getDb();
  if (!db)
    return {
      available: false as const,
      items: [] as PlatformPublicReviewRow[],
      total: 0,
    };
  const { status = "all", keyword, page = 1, pageSize = 30 } = params;
  const offset = (page - 1) * pageSize;
  const conditions = [sql`1=1`];
  if (status !== "all") conditions.push(sql`r.status = ${status}`);
  if (keyword?.trim()) {
    const pattern = `%${keyword.trim()}%`;
    conditions.push(sql`(
      r.raterCompanyName LIKE ${pattern}
      OR rated.companyName LIKE ${pattern}
      OR r.content LIKE ${pattern}
      OR r.replyContent LIKE ${pattern}
      OR r.followUpContent LIKE ${pattern}
    )`);
  }
  const whereSql = sql.join(conditions, sql` AND `);
  try {
    const countResult = (await db.execute(sql`
      SELECT COUNT(*) AS total
        FROM ${sql.raw(PLATFORM_DB)}.public_company_reviews r
        LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies rated ON rated.userId = r.ratedUserId
       WHERE ${whereSql}
    `)) as unknown as [{ total: number }[], unknown];
    const total = Number(countResult[0]?.[0]?.total ?? 0);
    const rowResult = (await db.execute(sql`
      SELECT r.id, r.revision, r.raterUserId, r.ratedUserId, r.raterCompanyName,
             rated.companyName AS ratedCompanyName,
             r.content, r.replyContent, r.repliedAt, r.followUpContent, r.followedUpAt,
             r.status, r.deletedByUserId, r.deletedAt,
             r.hiddenReason, r.hiddenByAdminId, r.hiddenByAdminName, r.hiddenAt,
             r.restoredByAdminId, r.restoredByAdminName, r.restoredAt,
             r.createdAt, r.updatedAt
        FROM ${sql.raw(PLATFORM_DB)}.public_company_reviews r
        LEFT JOIN ${sql.raw(PLATFORM_DB)}.companies rated ON rated.userId = r.ratedUserId
       WHERE ${whereSql}
       ORDER BY r.createdAt DESC, r.id DESC
       LIMIT ${pageSize} OFFSET ${offset}
    `)) as unknown as [Omit<PlatformPublicReviewRow, "images">[], unknown];
    const rows = rowResult[0] ?? [];
    const imagesByReview = new Map<
      number,
      Array<{ id: number; url: string }>
    >();
    if (rows.length > 0) {
      const ids = rows.map(row => Number(row.id));
      const imageResult = (await db.execute(sql`
        SELECT id, reviewId, url
          FROM ${sql.raw(PLATFORM_DB)}.public_company_review_images
         WHERE reviewId IN (${sql.join(
           ids.map(id => sql`${id}`),
           sql`, `
         )})
         ORDER BY reviewId ASC, sortOrder ASC, id ASC
      `)) as unknown as [
        { id: number; reviewId: number; url: string }[],
        unknown,
      ];
      for (const image of imageResult[0] ?? []) {
        const reviewId = Number(image.reviewId);
        const list = imagesByReview.get(reviewId) ?? [];
        list.push({ id: Number(image.id), url: image.url });
        imagesByReview.set(reviewId, list);
      }
    }
    return {
      available: true as const,
      items: rows.map(row => ({
        ...row,
        id: Number(row.id),
        revision: Number(row.revision),
        images: imagesByReview.get(Number(row.id)) ?? [],
      })),
      total,
    };
  } catch (error) {
    console.warn("[Database] 跨库查询公开评价失败:", (error as Error).message);
    return {
      available: false as const,
      items: [] as PlatformPublicReviewRow[],
      total: 0,
    };
  }
}

export async function getPlatformPublicReviewStats() {
  const db = await getDb();
  if (!db)
    return {
      available: false as const,
      total: 0,
      published: 0,
      userDeleted: 0,
      platformHidden: 0,
    };
  try {
    const result = (await db.execute(sql`
      SELECT COUNT(*) AS total,
             SUM(status = 'published') AS published,
             SUM(status = 'user_deleted') AS userDeleted,
             SUM(status = 'platform_hidden') AS platformHidden
        FROM ${sql.raw(PLATFORM_DB)}.public_company_reviews
    `)) as unknown as [
      {
        total: number;
        published: number;
        userDeleted: number;
        platformHidden: number;
      }[],
      unknown,
    ];
    const row = result[0]?.[0];
    return {
      available: true as const,
      total: Number(row?.total ?? 0),
      published: Number(row?.published ?? 0),
      userDeleted: Number(row?.userDeleted ?? 0),
      platformHidden: Number(row?.platformHidden ?? 0),
    };
  } catch (error) {
    console.warn("[Database] 跨库统计公开评价失败:", (error as Error).message);
    return {
      available: false as const,
      total: 0,
      published: 0,
      userDeleted: 0,
      platformHidden: 0,
    };
  }
}

export async function hidePlatformPublicReview(input: {
  reviewId: number;
  reason: string;
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async tx => {
    const result = (await tx.execute(sql`
      SELECT id, status, raterUserId, ratedUserId, raterCompanyName, content
        FROM ${sql.raw(PLATFORM_DB)}.public_company_reviews
       WHERE id = ${input.reviewId}
       LIMIT 1
       FOR UPDATE
    `)) as unknown as [
      {
        id: number;
        status: PlatformPublicReviewStatus;
        raterUserId: number;
        ratedUserId: number;
        raterCompanyName: string;
        content: string;
      }[],
      unknown,
    ];
    const before = result[0]?.[0];
    if (!before) throw new Error("REVIEW_NOT_FOUND");
    if (before.status !== "published") throw new Error("REVIEW_NOT_PUBLISHED");
    const reason = input.reason.trim();
    await tx.execute(sql`
      UPDATE ${sql.raw(PLATFORM_DB)}.public_company_reviews
         SET status = 'platform_hidden', hiddenReason = ${reason},
             hiddenByAdminId = ${input.actor?.operatorId ?? null},
             hiddenByAdminName = ${input.actor?.operatorName ?? "system"}, hiddenAt = NOW()
       WHERE id = ${input.reviewId} AND status = 'published'
    `);
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: "review.platform_hide",
      module: "reviews",
      targetType: "public_company_review",
      targetId: String(input.reviewId),
      beforeValue: before,
      afterValue: { status: "platform_hidden", reason },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      note: "平台隐藏公开评价",
    });
    return { success: true as const };
  });
}

export async function restorePlatformPublicReview(input: {
  reviewId: number;
  actor?: MaterialAuditActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async tx => {
    const result = (await tx.execute(sql`
      SELECT id, status, hiddenReason, hiddenByAdminId, hiddenByAdminName, hiddenAt
        FROM ${sql.raw(PLATFORM_DB)}.public_company_reviews
       WHERE id = ${input.reviewId}
       LIMIT 1
       FOR UPDATE
    `)) as unknown as [
      {
        id: number;
        status: PlatformPublicReviewStatus;
        hiddenReason: string | null;
        hiddenByAdminId: number | null;
        hiddenByAdminName: string | null;
        hiddenAt: Date | null;
      }[],
      unknown,
    ];
    const before = result[0]?.[0];
    if (!before) throw new Error("REVIEW_NOT_FOUND");
    if (before.status !== "platform_hidden")
      throw new Error("REVIEW_NOT_PLATFORM_HIDDEN");
    await tx.execute(sql`
      UPDATE ${sql.raw(PLATFORM_DB)}.public_company_reviews
         SET status = 'published',
             restoredByAdminId = ${input.actor?.operatorId ?? null},
             restoredByAdminName = ${input.actor?.operatorName ?? "system"}, restoredAt = NOW()
       WHERE id = ${input.reviewId} AND status = 'platform_hidden'
    `);
    await tx.insert(auditLogs).values({
      operatorId: input.actor?.operatorId ?? null,
      operatorName: input.actor?.operatorName ?? "system",
      operatorRole: input.actor?.operatorRole ?? "system",
      action: "review.platform_restore",
      module: "reviews",
      targetType: "public_company_review",
      targetId: String(input.reviewId),
      beforeValue: before,
      afterValue: { status: "published" },
      ipAddress: input.actor?.ipAddress ?? null,
      userAgent: input.actor?.userAgent ?? null,
      note: "平台恢复公开评价",
    });
    return { success: true as const };
  });
}

// ─── 异常日志 ────────────────────────────────────────────────────────────────

export type ExceptionLogInput = {
  category: ExceptionCategory;
  severity?: ExceptionSeverity;
  source: "portal" | "admin";
  summary: string;
  fingerprint: string;
  method?: string | null;
  path?: string | null;
  statusCode?: number | null;
  ipAddress?: string | null;
  ipOrigin?: string | null;
  userAgent?: string | null;
  userId?: number | null;
  userName?: string | null;
  durationMs?: number | null;
  detail?: unknown;
};

/**
 * 写入一条异常日志。
 *
 * 刻意吞掉所有异常：日志写入失败绝不能影响主业务流程。
 * 若数据库不可用或表尚未建好，静默跳过并在控制台留痕即可。
 */
export async function writeExceptionLog(
  input: ExceptionLogInput
): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.insert(exceptionLogs).values({
      category: input.category,
      severity: input.severity ?? "warning",
      source: input.source,
      summary: input.summary.slice(0, 256),
      fingerprint: input.fingerprint.slice(0, 128),
      method: input.method?.slice(0, 8) ?? null,
      path: input.path?.slice(0, 512) ?? null,
      statusCode: input.statusCode ?? null,
      ipAddress: input.ipAddress?.slice(0, 64) ?? null,
      ipOrigin: input.ipOrigin?.slice(0, 128) ?? null,
      userAgent: input.userAgent ?? null,
      userId: input.userId ?? null,
      userName: input.userName?.slice(0, 128) ?? null,
      durationMs: input.durationMs ?? null,
      detail: (input.detail ?? null) as never,
    });
  } catch (error) {
    console.warn(
      "[ExceptionLog] 写入失败（已忽略，不影响主流程）:",
      (error as Error).message
    );
  }
}

/** 批量写入，供前台按批上报使用。 */
export async function writeExceptionLogs(
  inputs: ExceptionLogInput[]
): Promise<number> {
  if (inputs.length === 0) return 0;
  try {
    const db = await getDb();
    if (!db) return 0;
    await db.insert(exceptionLogs).values(
      inputs.map(input => ({
        category: input.category,
        severity: input.severity ?? "warning",
        source: input.source,
        summary: input.summary.slice(0, 256),
        fingerprint: input.fingerprint.slice(0, 128),
        method: input.method?.slice(0, 8) ?? null,
        path: input.path?.slice(0, 512) ?? null,
        statusCode: input.statusCode ?? null,
        ipAddress: input.ipAddress?.slice(0, 64) ?? null,
        ipOrigin: input.ipOrigin?.slice(0, 128) ?? null,
        userAgent: input.userAgent ?? null,
        userId: input.userId ?? null,
        userName: input.userName?.slice(0, 128) ?? null,
        durationMs: input.durationMs ?? null,
        detail: (input.detail ?? null) as never,
      }))
    );
    return inputs.length;
  } catch (error) {
    console.warn(
      "[ExceptionLog] 批量写入失败（已忽略）:",
      (error as Error).message
    );
    return 0;
  }
}

/** 分页查询异常日志。 */
export async function listExceptionLogs(params: {
  category?: ExceptionCategory;
  severity?: ExceptionSeverity;
  source?: "portal" | "admin";
  /** 按 IP 精确追溯某个来源的全部行为 */
  ipAddress?: string;
  /** 关键词：匹配摘要或路径 */
  search?: string;
  /** 起始时间（含） */
  from?: Date;
  /** 结束时间（不含） */
  to?: Date;
  page?: number;
  pageSize?: number;
}) {
  const db = await getDb();
  if (!db) return { data: [], total: 0 };
  const { category, severity, source, ipAddress, search, from, to } = params;
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 50));

  const conditions = [];
  if (category) conditions.push(eq(exceptionLogs.category, category));
  if (severity) conditions.push(eq(exceptionLogs.severity, severity));
  if (source) conditions.push(eq(exceptionLogs.source, source));
  if (ipAddress) conditions.push(eq(exceptionLogs.ipAddress, ipAddress));
  if (from) conditions.push(gte(exceptionLogs.createdAt, from));
  if (to) conditions.push(lt(exceptionLogs.createdAt, to));
  if (search) {
    conditions.push(
      or(
        like(exceptionLogs.summary, `%${search}%`),
        like(exceptionLogs.path, `%${search}%`),
        like(exceptionLogs.ipAddress, `%${search}%`)
      )!
    );
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(exceptionLogs)
    .where(where);
  const rows = await db
    .select()
    .from(exceptionLogs)
    .where(where)
    .orderBy(desc(exceptionLogs.createdAt), desc(exceptionLogs.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    data: rows.map(row => ({
      ...row,
      detail: decodeJsonValue<Record<string, unknown>>(row.detail),
    })),
    total: Number(count),
  };
}

/**
 * 概览统计：近 24 小时与近 7 天的分类计数，以及最活跃的异常来源 IP。
 * 用于页面顶部的态势卡片，让管理员一眼看出「现在有没有事」。
 */
export async function getExceptionLogStats() {
  const db = await getDb();
  if (!db) {
    return { last24h: [], topIps: [], total: 0 };
  }
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const byCategory = await db
    .select({
      category: exceptionLogs.category,
      severity: exceptionLogs.severity,
      count: sql<number>`count(*)`,
    })
    .from(exceptionLogs)
    .where(gte(exceptionLogs.createdAt, since24h))
    .groupBy(exceptionLogs.category, exceptionLogs.severity);

  const topIps = await db
    .select({
      ipAddress: exceptionLogs.ipAddress,
      ipOrigin: exceptionLogs.ipOrigin,
      count: sql<number>`count(*)`,
    })
    .from(exceptionLogs)
    .where(
      and(
        gte(exceptionLogs.createdAt, since7d),
        eq(exceptionLogs.category, "attack_probe")
      )
    )
    .groupBy(exceptionLogs.ipAddress, exceptionLogs.ipOrigin)
    .orderBy(desc(sql`count(*)`))
    .limit(10);

  const [{ count: total }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(exceptionLogs);

  return {
    last24h: byCategory.map(r => ({
      category: r.category,
      severity: r.severity,
      count: Number(r.count),
    })),
    topIps: topIps
      .filter(r => r.ipAddress)
      .map(r => ({
        ipAddress: r.ipAddress as string,
        ipOrigin: r.ipOrigin,
        count: Number(r.count),
      })),
    total: Number(total),
  };
}

/**
 * 清理超过保留期的日志。
 * 返回删除条数，供定时任务记录。
 */
export async function purgeExpiredExceptionLogs(
  retentionDays: number = LOG_RETENTION_DAYS
): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const result = (await db.execute(
    sql`DELETE FROM exception_logs WHERE createdAt < ${cutoff}`
  )) as unknown as [{ affectedRows?: number }, unknown];
  return Number(result[0]?.affectedRows ?? 0);
}
