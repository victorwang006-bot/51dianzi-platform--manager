type BatchResponse<T> = Array<{
  result?: { data?: { json?: T } | T };
  error?: { json?: { message?: string }; message?: string };
}>;

type CrmRebindValidationResult = {
  valid: true;
  enterpriseId: number;
  creditCode?: string | null;
  registrationIdentifier?: string | null;
  expectedSuperAdminUserId: number;
  targetUserId: number;
};

type CrmRebindCompletionResult = {
  success: true;
  idempotent: boolean;
  enterpriseId: number;
  superAdminUserId: number;
};

export type PlatformCrmAccessSyncInput = {
  /** CN only. HK calls omit this and send registrationIdentifier. */
  creditCode?: string;
  /** HK union identity, e.g. HK:12345678. */
  registrationIdentifier?: string;
  crmOwnerPortalUserId?: string | null;
  crmAccess: boolean;
};

type PlatformCrmAccessSyncResult = {
  success: true;
  crmAccess: boolean;
  updatedUserIds: number[];
};

function getConfig() {
  const baseUrl = process.env.PLATFORM_API_BASE?.trim()
    || (process.env.NODE_ENV === "production" ? "http://127.0.0.1:3000" : "");
  const key = process.env.PORTAL_API_KEY?.trim();
  if (!baseUrl) throw new Error("PLATFORM_API_BASE 未配置，无法校验前台企业成员");
  if (!key) throw new Error("PORTAL_API_KEY 未配置，无法校验前台企业成员");
  return { baseUrl: baseUrl.replace(/\/+$/, ""), key };
}

/**
 * 确认前台企业角色切换。只能由后台在本地 CRM owner 已落账后调用；
 * 平台端不会为该请求反查后台，避免形成循环调用。
 */
export async function completePlatformCrmRebind(input: {
  /** CN only. HK calls omit this and send registrationIdentifier. */
  creditCode?: string;
  /** HK union identity, e.g. HK:12345678. */
  registrationIdentifier?: string;
  expectedPortalUserId: string;
  newPortalUserId: string;
  reason: string;
  requestId: string;
}) {
  const { baseUrl, key } = getConfig();
  const body = JSON.stringify({ "0": { json: input } });
  const response = await fetch(`${baseUrl}/api/trpc/internalCrm.completeRebind?batch=1`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-portal-key": key },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json().catch(() => null) as BatchResponse<CrmRebindCompletionResult> | null;
  const first = payload?.[0];
  if (!response.ok || first?.error) {
    const message = first?.error?.json?.message
      || first?.error?.message
      || `前台企业角色同步返回 ${response.status}`;
    throw new Error(message);
  }
  const data = first?.result?.data;
  const result = (typeof data === "object" && data !== null && "json" in data
    ? data.json
    : data) as CrmRebindCompletionResult | undefined;
  if (!result?.success || !Number.isSafeInteger(result.enterpriseId) || !Number.isSafeInteger(result.superAdminUserId)) {
    throw new Error("前台企业角色同步返回空响应");
  }
  return result;
}

/** @deprecated 新换绑流程改为先落本地权威绑定、后调用 completePlatformCrmRebind。 */
export async function validatePlatformCrmRebindTarget(input: {
  /** CN only. HK calls omit this and send registrationIdentifier. */
  creditCode?: string;
  /** HK union identity, e.g. HK:12345678. */
  registrationIdentifier?: string;
  expectedPortalUserId: string;
  newPortalUserId: string;
}) {
  const { baseUrl, key } = getConfig();
  const body = JSON.stringify({ "0": { json: input } });
  const response = await fetch(
    `${baseUrl}/api/trpc/internalCrm.validateRebindTarget?batch=1&input=${encodeURIComponent(body)}`,
    {
      headers: { "content-type": "application/json", "x-portal-key": key },
      signal: AbortSignal.timeout(10_000),
    },
  );
  const payload = await response.json().catch(() => null) as BatchResponse<CrmRebindValidationResult> | null;
  const first = payload?.[0];
  if (!response.ok || first?.error) {
    const message = first?.error?.json?.message
      || first?.error?.message
      || `前台企业成员校验返回 ${response.status}`;
    throw new Error(message);
  }
  const data = first?.result?.data;
  if (!data) throw new Error("前台企业成员校验返回空响应");
  const result = (typeof data === "object" && data !== null && "json" in data
    ? data.json
    : data) as CrmRebindValidationResult | undefined;
  if (!result?.valid) throw new Error("前台企业成员校验未通过");
  return result;
}

/**
 * 后台修改商户 ERP 状态（暂停/恢复/拒绝）后通知主站同步 crmAccess 并失效首页/搜索缓存。
 */
export async function syncPlatformCrmAccess(input: PlatformCrmAccessSyncInput) {
  const { baseUrl, key } = getConfig();
  const body = JSON.stringify({ "0": { json: input } });
  const response = await fetch(`${baseUrl}/api/trpc/internalCrm.syncCrmAccess?batch=1`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-portal-key": key },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json().catch(() => null) as BatchResponse<PlatformCrmAccessSyncResult> | null;
  const first = payload?.[0];
  if (!response.ok || first?.error) {
    const message = first?.error?.json?.message
      || first?.error?.message
      || `主站 ERP 状态缓存同步返回 ${response.status}`;
    throw new Error(message);
  }
  const data = first?.result?.data;
  const result = (typeof data === "object" && data !== null && "json" in data
    ? data.json
    : data) as PlatformCrmAccessSyncResult | undefined;
  if (!result?.success) {
    throw new Error("主站 ERP 状态缓存同步返回空响应");
  }
  return result;
}

/**
 * 事务提交后的尽最大努力通知：本地与平台库已在事务内原子落账，
 * 此处负责触发主站进程立即失效首页商家及搜索缓存；未配置 PLATFORM_API_BASE 时静默跳过。
 */
export async function notifyPlatformCrmAccessChanged(
  input: PlatformCrmAccessSyncInput | null | undefined,
) {
  if (!input) return;
  if (!input.creditCode && !input.registrationIdentifier && !input.crmOwnerPortalUserId) {
    return;
  }
  const baseUrl = process.env.PLATFORM_API_BASE?.trim()
    || (process.env.NODE_ENV === "production" ? "http://127.0.0.1:3000" : "");
  const key = process.env.PORTAL_API_KEY?.trim();
  if (!baseUrl || !key) return;
  try {
    await syncPlatformCrmAccess(input);
  } catch (error) {
    console.warn("[platformCrmApi] 通知主站刷新 ERP 状态缓存失败:", (error as Error).message);
  }
}
