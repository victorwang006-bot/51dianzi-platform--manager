import { randomBytes } from "node:crypto";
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
  sourcePublicId: string;
  buyerId: number;
  buyerEnterpriseId: number | null;
  buyerName: string;
  buyerCompanyName: string | null;
  buyerPhone?: string | null;
  partNumber: string;
  brand: string;
  pkg: string;
  quantity: number;
  requestedQty: number | null;
  assigneeName: string;
  status: "open" | "replied" | "closed";
  lastActivityAt: Date | string;
  createdAt: Date | string;
  sourceLabel: string;
  sourceFactoryName: string;
};

export type OfficialMallInquiryConversation = {
  id: number;
  otherUserId: number;
  otherUserName: string;
  otherUserAvatar: string | null;
  buyerCompanyName?: string | null;
  buyerEnterpriseId?: number | null;
  lastMessagePreview: string;
  lastMessageAt: Date | string;
  unreadCount: number;
  pinned?: boolean;
};

export type OfficialMallInquiryMessage = {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  content: string;
  msgType: string;
  createdAt: Date | string;
  isFromDesk: boolean;
  replyActor: OfficialMallInquiryReplyActor | null;
};

type UpstreamListResult = {
  rows: OfficialMallInquiryInboxRow[];
  conversations: OfficialMallInquiryConversation[];
  total: number;
  unreadTotal: number;
  deskUserId: number;
};

type UpstreamUnreadResult = {
  total: number;
  conversations: number;
};

type UpstreamDeskMessage = {
  id: number;
  conversationId: number;
  senderId: number;
  clientMessageId: string | null;
  msgType: string;
  content: string;
  createdAt: Date | string;
  recalledAt: Date | string | null;
};

type UpstreamMessagesResult = {
  conversation: OfficialMallInquiryConversation;
  deskUserId: number;
  messages: UpstreamDeskMessage[];
};

type UpstreamSendResult = {
  ok: true;
  deduplicated: boolean;
  conversationId: number;
  deskUserId: number;
  message: UpstreamDeskMessage;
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
        page: z.number().int().min(1).max(1000).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }).optional())
      .query(async ({ ctx, input }) => {
        const database = await deps.getDb();
        if (!database) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "后台数据库暂不可用" });
        const actor = await requireOfficialMallInquiryActor(database, ctx);
        try {
          const upstream = await deps.callUpstream<UpstreamListResult>(
            "internalBusiness.officialMallInquiryList",
            "query",
            {
              status: input?.status ?? "all",
              page: input?.page ?? 1,
              pageSize: Math.min(100, input?.limit ?? 100),
            },
          );
          const convIds = upstream.conversations.map(item => item.id);
          const claimsMap = await getOfficialMallClaimsByConversationIds(database, convIds);
          const claims: Record<number, OfficialMallInquiryClaim> = {};
          claimsMap.forEach((claim, conversationId) => {
            claims[conversationId] = claim;
          });
          return {
            actor,
            deskUserId: upstream.deskUserId,
            total: upstream.total,
            unreadTotal: upstream.unreadTotal,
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
        beforeId: z.number().int().positive().optional(),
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
            {
              conversationId: input.conversationId,
              ...(input.beforeId ? { beforeId: input.beforeId } : {}),
              limit: input.limit ?? 80,
            },
          );
          const messageIds = upstream.messages.map(item => item.id);
          const [replyActors, claims] = await Promise.all([
            getOfficialMallReplyActorsByMessageIds(database, messageIds),
            getOfficialMallClaimsByConversationIds(database, [input.conversationId]),
          ]);
          const buyerName = upstream.conversation.otherUserName || "采购客户";
          return {
            conversationId: upstream.conversation.id,
            deskUserId: upstream.deskUserId,
            buyerUserId: upstream.conversation.otherUserId,
            buyerName,
            conversation: upstream.conversation,
            claim: claims.get(input.conversationId) ?? null,
            messages: upstream.messages.map<OfficialMallInquiryMessage>(msg => {
              const isFromDesk = Number(msg.senderId) === Number(upstream.deskUserId);
              return {
                id: msg.id,
                conversationId: msg.conversationId,
                senderId: msg.senderId,
                senderName: isFromDesk ? "51电子网自营" : buyerName,
                content: msg.content,
                msgType: msg.msgType,
                createdAt: msg.createdAt,
                isFromDesk,
                replyActor: replyActors.get(msg.id) ?? null,
              };
            }),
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
        const clientMessageId = `om_${actor.adminUserId}_${Date.now()}_${randomBytes(4).toString("hex")}`;
        try {
          const sent = await deps.callUpstream<UpstreamSendResult>(
            "internalBusiness.officialMallInquirySend",
            "mutation",
            {
              conversationId: input.conversationId,
              content: input.content,
              clientMessageId,
            },
          );
          const messageId = Number(sent.message.id);
          await recordOfficialMallReplyActor(database, {
            messageId,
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
            messageId,
            conversationId: sent.conversationId,
            senderId: sent.message.senderId,
            content: sent.message.content,
            msgType: sent.message.msgType,
            createdAt: sent.message.createdAt,
            replyActor: {
              messageId,
              conversationId: input.conversationId,
              adminUserId: actor.adminUserId,
              adminName: actor.displayName,
              adminUsername: actor.username,
              createdAt: sent.message.createdAt,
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
          return await deps.callUpstream<{ ok: true; conversationId: number }>(
            "internalBusiness.officialMallInquiryMarkRead",
            "mutation",
            { conversationId: input.conversationId },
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
          return await deps.callUpstream<{ ok: true; inquiryId: number; status: "open" | "replied" | "closed" }>(
            "internalBusiness.officialMallInquiryUpdateStatus",
            "mutation",
            { inquiryId: input.inquiryId, status: input.status },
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
