import { TRPCError } from "@trpc/server";
import { sql } from "drizzle-orm";
import type { OfficialMallInquiryActor } from "./officialMallInquiryAccess";

export type OfficialMallInquiryClaim = {
  conversationId: number;
  claimedByAdminUserId: number;
  claimedByName: string;
  claimedByUsername: string;
  claimedAt: Date | string;
};

export type OfficialMallInquiryReplyActor = {
  messageId: number;
  conversationId: number;
  adminUserId: number;
  adminName: string;
  adminUsername: string;
  createdAt: Date | string;
};

type SqlDb = { execute: (query: ReturnType<typeof sql>) => Promise<unknown> };

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result) && Array.isArray(result[0])) return result[0] as T[];
  return [];
}

let ensuredSchema = false;

export async function ensureOfficialMallInquiryCollabSchema(db: SqlDb): Promise<void> {
  if (ensuredSchema) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS official_mall_inquiry_claims (
      conversationId INT NOT NULL PRIMARY KEY,
      claimedByAdminUserId INT NOT NULL,
      claimedByName VARCHAR(128) NOT NULL,
      claimedByUsername VARCHAR(64) NOT NULL,
      claimedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS official_mall_inquiry_reply_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      messageId INT NOT NULL,
      conversationId INT NOT NULL,
      adminUserId INT NOT NULL,
      adminName VARCHAR(128) NOT NULL,
      adminUsername VARCHAR(64) NOT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_om_reply_message (messageId),
      KEY idx_om_reply_conv (conversationId)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  ensuredSchema = true;
}

export function resetOfficialMallInquiryCollabSchemaCacheForTests() {
  ensuredSchema = false;
}

export async function getOfficialMallClaimsByConversationIds(
  db: SqlDb,
  conversationIds: readonly number[],
): Promise<Map<number, OfficialMallInquiryClaim>> {
  const map = new Map<number, OfficialMallInquiryClaim>();
  const uniqueIds = Array.from(new Set(conversationIds.filter(id => Number.isSafeInteger(id) && id > 0)));
  if (!uniqueIds.length) return map;
  try {
    await ensureOfficialMallInquiryCollabSchema(db);
    const rows = rowsOf<OfficialMallInquiryClaim>(await db.execute(sql`
      SELECT conversationId, claimedByAdminUserId, claimedByName, claimedByUsername, claimedAt
        FROM official_mall_inquiry_claims
       WHERE conversationId IN (${sql.join(uniqueIds.map(id => sql`${id}`), sql`, `)})
    `));
    for (const row of rows) {
      map.set(Number(row.conversationId), {
        conversationId: Number(row.conversationId),
        claimedByAdminUserId: Number(row.claimedByAdminUserId),
        claimedByName: row.claimedByName,
        claimedByUsername: row.claimedByUsername,
        claimedAt: row.claimedAt,
      });
    }
  } catch {
    // Non-blocking internal collaboration metadata
  }
  return map;
}

export async function claimOfficialMallConversation(
  db: SqlDb,
  conversationId: number,
  actor: OfficialMallInquiryActor,
  options: { onlyIfUnclaimed?: boolean } = {},
): Promise<OfficialMallInquiryClaim | null> {
  await ensureOfficialMallInquiryCollabSchema(db);
  if (options.onlyIfUnclaimed) {
    await db.execute(sql`
      INSERT IGNORE INTO official_mall_inquiry_claims
        (conversationId, claimedByAdminUserId, claimedByName, claimedByUsername)
      VALUES
        (${conversationId}, ${actor.adminUserId}, ${actor.displayName}, ${actor.username})
    `);
  } else {
    await db.execute(sql`
      INSERT INTO official_mall_inquiry_claims
        (conversationId, claimedByAdminUserId, claimedByName, claimedByUsername)
      VALUES
        (${conversationId}, ${actor.adminUserId}, ${actor.displayName}, ${actor.username})
      ON DUPLICATE KEY UPDATE
        claimedByAdminUserId = VALUES(claimedByAdminUserId),
        claimedByName = VALUES(claimedByName),
        claimedByUsername = VALUES(claimedByUsername),
        claimedAt = CURRENT_TIMESTAMP
    `);
  }
  const map = await getOfficialMallClaimsByConversationIds(db, [conversationId]);
  return map.get(conversationId) ?? null;
}

export async function releaseOfficialMallConversationClaim(
  db: SqlDb,
  conversationId: number,
  actor: OfficialMallInquiryActor,
): Promise<{ ok: true }> {
  await ensureOfficialMallInquiryCollabSchema(db);
  const current = (await getOfficialMallClaimsByConversationIds(db, [conversationId])).get(conversationId);
  if (!current) return { ok: true };
  if (!actor.isSuperAdmin && current.claimedByAdminUserId !== actor.adminUserId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `当前会话由 ${current.claimedByName} 跟进中，仅本人或超级管理员可释放跟进`,
    });
  }
  await db.execute(sql`
    DELETE FROM official_mall_inquiry_claims WHERE conversationId = ${conversationId}
  `);
  return { ok: true };
}

export async function recordOfficialMallReplyActor(
  db: SqlDb,
  input: { messageId: number; conversationId: number; actor: OfficialMallInquiryActor },
): Promise<void> {
  try {
    await ensureOfficialMallInquiryCollabSchema(db);
    await db.execute(sql`
      INSERT IGNORE INTO official_mall_inquiry_reply_logs
        (messageId, conversationId, adminUserId, adminName, adminUsername)
      VALUES
        (${input.messageId}, ${input.conversationId}, ${input.actor.adminUserId}, ${input.actor.displayName}, ${input.actor.username})
    `);
  } catch {
    // Reply already persisted on front platform; do not fail delivery if audit insert is unavailable.
  }
}

export async function getOfficialMallReplyActorsByMessageIds(
  db: SqlDb,
  messageIds: readonly number[],
): Promise<Map<number, OfficialMallInquiryReplyActor>> {
  const map = new Map<number, OfficialMallInquiryReplyActor>();
  const uniqueIds = Array.from(new Set(messageIds.filter(id => Number.isSafeInteger(id) && id > 0)));
  if (!uniqueIds.length) return map;
  try {
    await ensureOfficialMallInquiryCollabSchema(db);
    const rows = rowsOf<OfficialMallInquiryReplyActor>(await db.execute(sql`
      SELECT messageId, conversationId, adminUserId, adminName, adminUsername, createdAt
        FROM official_mall_inquiry_reply_logs
       WHERE messageId IN (${sql.join(uniqueIds.map(id => sql`${id}`), sql`, `)})
    `));
    for (const row of rows) {
      map.set(Number(row.messageId), {
        messageId: Number(row.messageId),
        conversationId: Number(row.conversationId),
        adminUserId: Number(row.adminUserId),
        adminName: row.adminName,
        adminUsername: row.adminUsername,
        createdAt: row.createdAt,
      });
    }
  } catch {
    // Non-blocking internal metadata
  }
  return map;
}
