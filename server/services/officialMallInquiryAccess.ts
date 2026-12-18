import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { adminUserPermissions, adminUsers } from "../../drizzle/schema";
import { hasAdminPermission, type AdminPermission, type AdminRole } from "../../shared/adminPermissions";
import type { TrpcContext } from "../_core/context";
import { requireOfficialAdminAccount } from "./officialChannelAccess";

export const OFFICIAL_MALL_INQUIRY_PERMISSION = "officialMall.inquiry.manage" as const satisfies AdminPermission;

export type OfficialMallInquiryActor = Readonly<{
  adminUserId: number;
  username: string;
  displayName: string;
  adminRole: AdminRole;
  isSuperAdmin: boolean;
}>;

export type OfficialMallInquiryAccessDb = {
  select: (...args: any[]) => any;
};

export function hasOfficialMallInquiryPermission(
  adminRole: AdminRole | string | undefined,
  permissions?: readonly string[],
): boolean {
  return hasAdminPermission(
    adminRole as AdminRole | undefined,
    OFFICIAL_MALL_INQUIRY_PERMISSION,
    permissions,
  );
}

/**
 * Loads the live admin_users row + explicit admin_user_permissions from the admin DB.
 * Only an active native `super_admin` or an active native admin explicitly granted
 * `officialMall.inquiry.manage` (e.g. ocean, victor) may see or handle official mall inquiries.
 */
export async function loadOfficialMallInquiryActor(
  db: OfficialMallInquiryAccessDb,
  ctx: TrpcContext,
): Promise<OfficialMallInquiryActor | null> {
  let account: ReturnType<typeof requireOfficialAdminAccount>;
  try {
    account = requireOfficialAdminAccount(ctx);
  } catch {
    return null;
  }

  const rows: Array<{
    id: number;
    username: string;
    displayName: string | null;
    adminRole: string;
    status: string;
    sessionVersion: number;
  }> = await db
    .select({
      id: adminUsers.id,
      username: adminUsers.username,
      displayName: adminUsers.displayName,
      adminRole: adminUsers.adminRole,
      status: adminUsers.status,
      sessionVersion: adminUsers.sessionVersion,
    })
    .from(adminUsers)
    .where(eq(adminUsers.id, account.id))
    .limit(1);

  const live = rows[0];
  if (!live || live.status !== "active" || Number(live.sessionVersion) !== Number(account.sessionVersion)) {
    return null;
  }

  const isSuperAdmin = live.adminRole === "super_admin";
  if (!isSuperAdmin) {
    const permRows: Array<{ permission: string }> = await db
      .select({ permission: adminUserPermissions.permission })
      .from(adminUserPermissions)
      .where(eq(adminUserPermissions.adminUserId, live.id));
    const granted = permRows.map(item => item.permission);
    if (!granted.includes(OFFICIAL_MALL_INQUIRY_PERMISSION)) {
      return null;
    }
  }

  return {
    adminUserId: Number(live.id),
    username: live.username,
    displayName: live.displayName?.trim() || live.username,
    adminRole: live.adminRole as AdminRole,
    isSuperAdmin,
  };
}

export async function requireOfficialMallInquiryActor(
  db: OfficialMallInquiryAccessDb,
  ctx: TrpcContext,
): Promise<OfficialMallInquiryActor> {
  requireOfficialAdminAccount(ctx);
  const actor = await loadOfficialMallInquiryActor(db, ctx);
  if (!actor) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "仅超级管理员及已授权的51自营询价接待人员可查看和处理自营询价",
    });
  }
  return actor;
}
