import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import * as db from "../db";
import {
  callPlatformOfficialMallInquiry,
  PlatformBusinessPublicError,
  PlatformBusinessServiceError,
} from "../platformBusinessApi";
import {
  loadOfficialMallInquiryActor,
  requireOfficialMallInquiryActor,
  type OfficialMallInquiryAccessDb,
} from "../services/officialMallInquiryAccess";
import {
  claimOfficialMallConversation,
  getOfficialMallClaimsByConversationIds,
  getOfficialMallReplyActorsByMessageIds,
  recordOfficialMallReplyActor,
  releaseOfficialMallConversationClaim,
  type OfficialMallInquiryClaim,
  type OfficialMallInquiryReplyActor,
} from "../services/officialMallInquiryStore";

export type OfficialMallInquiryInboxRow = {
  id: number;
  conversationId: number;
  inventoryId: number | null;
  sourceKind: string;
  sourcePublicId: string | null;
  receptionKind: string | null;
  receptionBrand: string | null;
  buyerId: number;
  buyerName: string | null;
  buyerCompanyName: string | null;
  buyerPhone: string | null;
  partNumber: string;
  brand: string | null;
  quantity: number | null;
  requestedQty: number | null;
  status: "open" | "replied" | "closed";
  lastActivityAt: Date | string | null;
  createdAt: Date | string;
  sourceLabel: string;
  sourceFactoryName: string;
};

export type OfficialMallInquiryConversation = {
  id: number;
  otherUserId: number;
  otherUserName: string;
  otherUserAvatar: string | null;
  lastMessagePreview: string;
  lastMessageAt: Date | string | null;
  unreadCount: number;
  pinned?: boolean;
};

export type OfficialMallInquiryMessage = {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  content: string;
  msgType: "text" | "image" | "inquiry" | "inventory_card" | "system";
  createdAt: Date | string;
  isFromDesk: boolean;
  replyActor: OfficialMallInquiryReplyActor | null;
};

type UpstreamListResult = {
  desk: {
    enterpriseId: number;
    merchantId: number;
    receptionUserId: number;
    brand: string;
  };
  rows: OfficialMallInquiryInboxRow[];
  conversations: OfficialMallInquiryConversation[];
};

type UpstreamUnreadResult = {
  total: number;
  conversations: number;
};

type UpstreamMessagesResult = {
  conversationId: number;
  deskUserId: number;
  buyerUserId: number;
  buyerName: string;
  messages: Array<Omit<OfficialMallInquiryMessage, "replyActor">>;
  inquiries: OfficialMallInquiryInboxRow[];
};

type UpstreamSendResult = {
  messageId: number;
  conversationId: number;
  senderId: number;
  content: string;
  msgType: "text";
  createdAt: Date | string;
};

function mapUpstreamError(error: unknown): never {
  if (error instanceof TRPCError) throw error;
  if (error instanceof PlatformBusinessPublicError) {
    throw new TRPCError({ code: error.code, message: error.message });
  }
  if (error instanceof PlatformBusinessServiceError) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "51自营询价服务暂时不可用，请稍后重试",
    });
  }
  throw new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: error instanceof Error && error.message ? error.message : "处理自营询价失败",
  });
}

async function requireAdminDb() {
  const database = await db.getDb();
  if (!database) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "后台数据库暂不可用" });
  }
  return database;
}

export type OfficialMallInquiryRouterDeps = {
  getDb: () => Promise<(OfficialMallInquiryAccessDb & { execute: (query: any) => Promise<unknown> }) | null>;
  callUpstream: typeof callPlatformOfficialMallInquiry;
};

export function createOfficialMallInquiryRouter(deps: OfficialMallInquiryRouterDeps) {
  return router({
    /** Lightweight access probe for navigation & workspace tabs. Never throws 403. */
    access: protectedProcedure.query(async ({ ctx }) => {
      const database = await deps.getDb();
      if (!database) return { allowed: false as const, actor: null };
      const actor = await loadOfficialMallInquiryActor(database, ctx);
      return actor
        ? { allowed: true as const, actor }
        : { allowed: false as const, actor: null };
    }),

    unreadCount: protectedProcedure.query(async ({ ctx }) => {
      const database = await deps.getDb();
      if (!database) return { total: 0, conversations: 0 };
      const actor = await loadOfficialMallInquiryActor(database, ctx);
      if (!actor) return { total: 0, conversations: 0 };
      try {
        return await deps.callUpstream<UpstreamUnreadResult>(
          "internalBusiness.officialMallInquiryUnread",
          "query",
          undefined,
        );
      } catch {
        return { total: 0, conversations: 0 };
      }
    }),

    list: protectedProcedure
      .input(z.object({
        status: z.enum(["all", "open", "replied", "closed"]).optional(),
        search: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      }).optional())
      .query(async ({ ctx, input }) => {
        const database = await deps.getDb();
        if (!database) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "后台数据库暂不可用" });
        const actor = await requireOfficialMallInquiryActor(database, ctx);
        try {
          const upstream = await deps.callUpstream<UpstreamListResult>(
            "internalBusiness.officialMallInquiryList",
            "query",
            input ?? {},
          );
          const convIds = upstream.conversations.map(item => item.id);
          const claimsMap = await getOfficialMallClaimsByConversationIds(database, convIds);
          const claims: Record<number, OfficialMallInquiryClaim> = {};
          claimsMap.forEach((claim, conversationId) => {
            claims[conversationId] = claim;
          });
          return {
            actor,
            desk: upstream.desk,
            rows: upstream.rows,
            conversations: upstream.conversations,
            claims,
          };
        } catch (error) {
          mapUpstreamError(error);
        }
      }),

    messages: protectedProcedure
      .input(z.object({
        conversationId: z.number().int().positive(),
        limit: z.number().int().min(1).max(100).optional(),
      }))
      .query(async ({ ctx, input }) => {
        const database = await deps.getDb();
        if (!database) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "后台数据库暂不可用" });
        await requireOfficialMallInquiryActor(database, ctx);
        try {
          const upstream = await deps.callUpstream<UpstreamMessagesResult>(
            "internalBusiness.officialMallInquiryMessages",
            "query",
            input,
          );
          const messageIds = upstream.messages.map(item => item.id);
          const [replyActors, claims] = await Promise.all([
            getOfficialMallReplyActorsByMessageIds(database, messageIds),
            getOfficialMallClaimsByConversationIds(database, [input.conversationId]),
          ]);
          return {
            ...upstream,
            claim: claims.get(input.conversationId) ?? null,
            messages: upstream.messages.map(msg => ({
              ...msg,
              replyActor: replyActors.get(msg.id) ?? null,
            })),
          };
        } catch (error) {
          mapUpstreamError(error);
        }
      }),

    sendMessage: protectedProcedure
      .input(z.object({
        conversationId: z.number().int().positive(),
        content: z.string().trim().min(1, "消息内容不能为空").max(4000),
      }))
      .mutation(async ({ ctx, input }) => {
        const database = await deps.getDb();
        if (!database) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "后台数据库暂不可用" });
        const actor = await requireOfficialMallInquiryActor(database, ctx);
        try {
          const sent = await deps.callUpstream<UpstreamSendResult>(
            "internalBusiness.officialMallInquirySend",
            "mutation",
            {
              conversationId: input.conversationId,
              content: input.content,
              adminActor: {
                id: actor.adminUserId,
                username: actor.username,
                displayName: actor.displayName,
              },
            },
          );
          await recordOfficialMallReplyActor(database, {
            messageId: sent.messageId,
            conversationId: input.conversationId,
            actor,
          });
          // First replier automatically claims if unclaimed so colleagues immediately see who is following up.
          const claim = await claimOfficialMallConversation(
            database,
            input.conversationId,
            actor,
            { onlyIfUnclaimed: true },
          ).catch(() => null);
          return {
            ...sent,
            replyActor: {
              messageId: sent.messageId,
              conversationId: input.conversationId,
              adminUserId: actor.adminUserId,
              adminName: actor.displayName,
              adminUsername: actor.username,
              createdAt: sent.createdAt,
            },
            claim,
          };
        } catch (error) {
          mapUpstreamError(error);
        }
      }),

    markRead: protectedProcedure
      .input(z.object({ conversationId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const database = await deps.getDb();
        if (!database) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "后台数据库暂不可用" });
        await requireOfficialMallInquiryActor(database, ctx);
        try {
          return await deps.callUpstream<{ ok: true }>(
            "internalBusiness.officialMallInquiryMarkRead",
            "mutation",
            input,
          );
        } catch (error) {
          mapUpstreamError(error);
        }
      }),

    claim: protectedProcedure
      .input(z.object({ conversationId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const database = await deps.getDb();
        if (!database) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "后台数据库暂不可用" });
        const actor = await requireOfficialMallInquiryActor(database, ctx);
        const claim = await claimOfficialMallConversation(database, input.conversationId, actor);
        return { claim };
      }),

    releaseClaim: protectedProcedure
      .input(z.object({ conversationId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const database = await deps.getDb();
        if (!database) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "后台数据库暂不可用" });
        const actor = await requireOfficialMallInquiryActor(database, ctx);
        return releaseOfficialMallConversationClaim(database, input.conversationId, actor);
      }),

    updateStatus: protectedProcedure
      .input(z.object({
        inquiryId: z.number().int().positive(),
        status: z.enum(["open", "replied", "closed"]),
      }))
      .mutation(async ({ ctx, input }) => {
        const database = await deps.getDb();
        if (!database) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "后台数据库暂不可用" });
        await requireOfficialMallInquiryActor(database, ctx);
        try {
          return await deps.callUpstream<{ ok: true; status: "open" | "replied" | "closed" }>(
            "internalBusiness.officialMallInquiryUpdateStatus",
            "mutation",
            input,
          );
        } catch (error) {
          mapUpstreamError(error);
        }
      }),
  });
}

export const officialMallInquiryRouter = createOfficialMallInquiryRouter({
  getDb: async () => (await requireAdminDb()) as any,
  callUpstream: callPlatformOfficialMallInquiry,
});
