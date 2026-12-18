import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ASSIGNABLE_ADMIN_PERMISSIONS,
  getAdminRolePermissions,
  hasAdminPermission,
  type AdminRole,
} from "../../shared/adminPermissions";
import { createOfficialMallInquiryRouter } from "./officialMallInquiry";
import { resetOfficialMallInquiryCollabSchemaCacheForTests } from "../services/officialMallInquiryStore";

type FakeAdminRow = {
  id: number;
  username: string;
  displayName: string;
  adminRole: AdminRole;
  status: "active" | "disabled";
  sessionVersion: number;
  permissions: string[];
};

function makeFakeDb(accounts: FakeAdminRow[]) {
  const claims = new Map<
    number,
    {
      conversationId: number;
      claimedByAdminUserId: number;
      claimedByName: string;
      claimedByUsername: string;
      claimedAt: string;
    }
  >();
  const replyLogs = new Map<
    number,
    {
      messageId: number;
      conversationId: number;
      adminUserId: number;
      adminName: string;
      adminUsername: string;
      createdAt: string;
    }
  >();

  let selectCall = 0;
  let lastAdminId: number | null = null;

  const db = {
    select: (fields: Record<string, unknown>) => ({
      from: (_table: unknown) => ({
        where: (_cond: unknown) => {
          const isPermQuery = "permission" in fields;
          if (!isPermQuery) {
            return {
              limit: async () => {
                const row = accounts.find(a => a.id === lastAdminId);
                return row
                  ? [
                      {
                        id: row.id,
                        username: row.username,
                        displayName: row.displayName,
                        adminRole: row.adminRole,
                        status: row.status,
                        sessionVersion: row.sessionVersion,
                      },
                    ]
                  : [];
              },
            };
          }
          const row = accounts.find(a => a.id === lastAdminId);
          return Promise.resolve((row?.permissions ?? []).map(permission => ({ permission })));
        },
      }),
    }),
    execute: vi.fn(async (queryObj: { queryChunks?: unknown[] }) => {
      selectCall += 1;
      const chunks = queryObj?.queryChunks ?? [];
      const text = chunks
        .map(c => (typeof c === "object" && c && "value" in c ? String((c as any).value) : ""))
        .join(" ");
      const values = chunks.filter(
        c => !(typeof c === "object" && c && "value" in c),
      );

      if (text.includes("CREATE TABLE IF NOT EXISTS")) {
        return [[]];
      }
      if (text.includes("SELECT conversationId, claimedByAdminUserId")) {
        return [Array.from(claims.values())];
      }
      if (text.includes("SELECT messageId, conversationId")) {
        return [Array.from(replyLogs.values())];
      }
      if (text.includes("INSERT IGNORE INTO official_mall_inquiry_claims")) {
        const [convId, adminId, name, username] = values as [number, number, string, string];
        if (!claims.has(convId)) {
          claims.set(convId, {
            conversationId: convId,
            claimedByAdminUserId: adminId,
            claimedByName: name,
            claimedByUsername: username,
            claimedAt: "2026-12-18T09:00:00Z",
          });
        }
        return [{ affectedRows: 1 }];
      }
      if (text.includes("INSERT INTO official_mall_inquiry_claims")) {
        const [convId, adminId, name, username] = values as [number, number, string, string];
        claims.set(convId, {
          conversationId: convId,
          claimedByAdminUserId: adminId,
          claimedByName: name,
          claimedByUsername: username,
          claimedAt: "2026-12-18T09:00:00Z",
        });
        return [{ affectedRows: 1 }];
      }
      if (text.includes("DELETE FROM official_mall_inquiry_claims")) {
        const [convId] = values as [number];
        claims.delete(convId);
        return [{ affectedRows: 1 }];
      }
      if (text.includes("INSERT IGNORE INTO official_mall_inquiry_reply_logs")) {
        const [msgId, convId, adminId, name, username] = values as [number, number, number, string, string];
        replyLogs.set(msgId, {
          messageId: msgId,
          conversationId: convId,
          adminUserId: adminId,
          adminName: name,
          adminUsername: username,
          createdAt: "2026-12-18T09:00:00Z",
        });
        return [{ affectedRows: 1 }];
      }
      return [[]];
    }),
    setLookupAccountId(id: number) {
      lastAdminId = id;
    },
    claims,
    replyLogs,
    get calls() {
      return selectCall;
    },
  };
  return db;
}

function makeCtx(account: FakeAdminRow | null, overrides?: { sessionVersion?: number; omitAdminAccount?: boolean }) {
  return {
    user: account
      ? {
          id: account.id,
          role: "admin",
          name: account.displayName,
          openId: `admin-${account.username}`,
        }
      : { id: 999, role: "admin", name: "OAuthOnly", openId: "oauth-only" },
    adminAccount:
      account && !overrides?.omitAdminAccount
        ? {
            id: account.id,
            username: account.username,
            displayName: account.displayName,
            adminRole: account.adminRole,
            status: account.status,
            sessionVersion: overrides?.sessionVersion ?? account.sessionVersion,
          }
        : null,
    adminPermissions: account?.permissions ?? [],
  } as any;
}

describe("officialMall.inquiry.manage RBAC isolation", () => {
  it("grants officialMall.inquiry.manage ONLY to super_admin by default, never to any other role", () => {
    expect(ASSIGNABLE_ADMIN_PERMISSIONS).toContain("officialMall.inquiry.manage");
    expect(getAdminRolePermissions("super_admin")).toContain("officialMall.inquiry.manage");

    const nonSuperRoles: AdminRole[] = [
      "operation",
      "merchant_mgr",
      "customer_svc",
      "risk_control",
      "finance",
      "auditor",
    ];
    for (const role of nonSuperRoles) {
      expect(getAdminRolePermissions(role)).not.toContain("officialMall.inquiry.manage");
      expect(hasAdminPermission(role, "officialMall.inquiry.manage")).toBe(false);
    }
    expect(
      hasAdminPermission("merchant_mgr", "officialMall.inquiry.manage", ["officialMall.inquiry.manage"]),
    ).toBe(true);
  });
});

describe("officialMallInquiry router access gate & shared desk collaboration", () => {
  const accounts: FakeAdminRow[] = [
    {
      id: 1,
      username: "root_admin",
      displayName: "超级管理员",
      adminRole: "super_admin",
      status: "active",
      sessionVersion: 3,
      permissions: [],
    },
    {
      id: 2,
      username: "ocean",
      displayName: "Ocean",
      adminRole: "merchant_mgr",
      status: "active",
      sessionVersion: 2,
      permissions: ["materials.read", "officialMall.inquiry.manage"],
    },
    {
      id: 3,
      username: "victor",
      displayName: "Victor",
      adminRole: "operation",
      status: "active",
      sessionVersion: 5,
      permissions: ["officialMall.inquiry.manage"],
    },
    {
      id: 4,
      username: "ordinary_staff",
      displayName: "普通业务员",
      adminRole: "merchant_mgr",
      status: "active",
      sessionVersion: 1,
      permissions: ["materials.read", "messages.read", "messages.write"],
    },
    {
      id: 5,
      username: "disabled_ocean",
      displayName: "禁用账号",
      adminRole: "merchant_mgr",
      status: "disabled",
      sessionVersion: 1,
      permissions: ["officialMall.inquiry.manage"],
    },
  ];

  let fakeDb: ReturnType<typeof makeFakeDb>;
  let callUpstream: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetOfficialMallInquiryCollabSchemaCacheForTests();
    fakeDb = makeFakeDb(accounts);
    callUpstream = vi.fn(async (procedure: string) => {
      if (procedure === "internalBusiness.officialMallInquiryUnread") {
        return { total: 4, conversations: 2 };
      }
      if (procedure === "internalBusiness.officialMallInquiryList") {
        return {
          deskUserId: 9001,
          total: 1,
          unreadTotal: 2,
          rows: [
            {
              id: 701,
              conversationId: 8801,
              inventoryId: null,
              sourceKind: "official_mall",
              sourcePublicId: "OM_STM32F103C8T6",
              receptionKind: "official_mall",
              receptionBrand: "51电子网",
              buyerId: 5001,
              buyerName: "李工",
              buyerCompanyName: "深圳测试电子",
              buyerPhone: "13800138000",
              partNumber: "STM32F103C8T6",
              brand: "ST",
              quantity: 500,
              requestedQty: 500,
              status: "open",
              lastActivityAt: "2026-12-18T08:00:00Z",
              createdAt: "2026-12-18T08:00:00Z",
              sourceLabel: "51电子网自营",
              sourceFactoryName: "51电子网自营",
            },
          ],
          conversations: [
            {
              id: 8801,
              otherUserId: 5001,
              otherUserName: "李工",
              otherUserAvatar: null,
              lastMessagePreview: "[询价卡片]",
              lastMessageAt: "2026-12-18T08:00:00Z",
              unreadCount: 2,
            },
          ],
        };
      }
      if (procedure === "internalBusiness.officialMallInquirySend") {
        return {
          ok: true,
          deduplicated: false,
          conversationId: 8801,
          deskUserId: 9001,
          message: {
            id: 9901,
            conversationId: 8801,
            senderId: 9001,
            clientMessageId: "om_2_test_1234",
            msgType: "text",
            content: "有现货，含税单价 8.5 元",
            createdAt: "2026-12-18T09:00:00Z",
            recalledAt: null,
          },
        };
      }
      if (procedure === "internalBusiness.officialMallInquiryMessages") {
        return {
          conversation: {
            id: 8801,
            otherUserId: 5001,
            otherUserName: "李工",
            otherUserAvatar: null,
            lastMessageAt: "2026-12-18T09:00:00Z",
            lastMessagePreview: "有现货，含税单价 8.5 元",
            unreadCount: 0,
            pinned: false,
          },
          deskUserId: 9001,
          messages: [
            {
              id: 9901,
              conversationId: 8801,
              senderId: 9001,
              clientMessageId: "om_2_test_1234",
              content: "有现货，含税单价 8.5 元",
              msgType: "text",
              createdAt: "2026-12-18T09:00:00Z",
              recalledAt: null,
            },
          ],
        };
      }
      return { ok: true };
    });
  });

  function callerFor(account: FakeAdminRow | null, overrides?: { sessionVersion?: number; omitAdminAccount?: boolean }) {
    if (account) fakeDb.setLookupAccountId(account.id);
    const r = createOfficialMallInquiryRouter({
      getDb: async () => fakeDb as any,
      callUpstream: callUpstream as any,
    });
    return r.createCaller(makeCtx(account, overrides));
  }

  it("allows super_admin, ocean, and victor to view list and unreadCount", async () => {
    for (const acc of [accounts[0], accounts[1], accounts[2]]) {
      const caller = callerFor(acc);
      const access = await caller.access();
      expect(access.allowed).toBe(true);
      const unread = await caller.unreadCount();
      expect(unread.total).toBe(4);
      const listed = await caller.list();
      expect(listed.rows).toHaveLength(1);
      expect(listed.rows[0].sourceKind).toBe("official_mall");
    }
  });

  it("blocks ordinary_staff, disabled accounts, stale sessions, and OAuth-only sessions", async () => {
    // Ordinary staff with messages.write still cannot access official mall inquiries
    const ordinary = callerFor(accounts[3]);
    expect((await ordinary.access()).allowed).toBe(false);
    expect((await ordinary.unreadCount()).total).toBe(0);
    await expect(ordinary.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      ordinary.sendMessage({ conversationId: 8801, content: "非法回复" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Disabled account
    const disabled = callerFor(accounts[4]);
    await expect(disabled.list()).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Stale JWT sessionVersion for super_admin
    const staleSuper = callerFor(accounts[0], { sessionVersion: 1 });
    await expect(staleSuper.list()).rejects.toMatchObject({ code: "FORBIDDEN" });

    // OAuth-only non-native admin session
    const oauthOnly = callerFor(accounts[0], { omitAdminAccount: true });
    expect((await oauthOnly.access()).allowed).toBe(false);
    await expect(oauthOnly.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    expect(callUpstream).not.toHaveBeenCalled();
  });

  it("logs real admin reply actor internally, auto-claims on first reply, and protects claim release", async () => {
    // Ocean replies first -> records reply actor + auto-claims conversation 8801
    const oceanCaller = callerFor(accounts[1]);
    const sent = await oceanCaller.sendMessage({
      conversationId: 8801,
      content: "有现货，含税单价 8.5 元",
    });
    expect(sent.replyActor.adminUsername).toBe("ocean");
    expect(sent.claim?.claimedByUsername).toBe("ocean");

    // Victor views messages -> sees internal attribution that Ocean replied & is claiming
    const victorCaller = callerFor(accounts[2]);
    const thread = await victorCaller.messages({ conversationId: 8801 });
    expect(thread.claim?.claimedByUsername).toBe("ocean");
    expect(thread.messages[0].replyActor?.adminUsername).toBe("ocean");

    // Victor cannot release Ocean's claim directly (must either claim or let Ocean/super_admin release)
    await expect(victorCaller.releaseClaim({ conversationId: 8801 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // super_admin can release Ocean's claim
    const superCaller = callerFor(accounts[0]);
    const released = await superCaller.releaseClaim({ conversationId: 8801 });
    expect(released.ok).toBe(true);
    expect(fakeDb.claims.has(8801)).toBe(false);
  });
});
