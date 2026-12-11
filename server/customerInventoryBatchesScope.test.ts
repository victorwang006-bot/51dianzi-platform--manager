import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyOfficialInventoryGrant } from "../client/src/business/platform/front-router-types/server/services/internalBusinessOfficialGrant";
const state = vi.hoisted(() => ({ scope: [] as string[], native: ["officialInventory.read"] as string[], reads: 0, revoke: false, transport: vi.fn(), audit: vi.fn(), fence: vi.fn() }));
vi.mock("./services/officialChannelProfileRead", () => ({ withOfficialChannelProfileRead: async (_ctx: unknown, _staff: unknown, run: (p: undefined) => Promise<unknown>) => run(undefined) }));
vi.mock("./db", () => ({
  getAdminUserById: async () => ({ id: 303, status: "active", adminRole: "merchant_mgr", sessionVersion: 1 }),
  getAdminUserPermissions: async () => state.native,
  getActiveBusinessStaffBinding: async () => ({ frontUserId: 10, bindingVersion: 7 }),
  getActiveBusinessMerchantScope: async () => { state.reads++; return { scopeVersion: 9, modulePermissions: state.revoke && state.reads % 2 === 0 ? state.scope.filter(k => k !== "business.customers.read") : state.scope }; },
  getBusinessWorkbenchMerchantById: async () => ({ id: 51, merchantNo: "fixture", companyName: "fixture", crmStatus: "enabled", registrationRegion: "CN", businessLicense: "SYNTHETIC-CREDIT", crmOwnerPortalUserId: "99" }),
  withBusinessAuthorizationFence: async (key: unknown, run: () => Promise<unknown>) => { state.fence(key); return run(); },
  recordBusinessCommandAccess: async (value: unknown) => state.audit(value),
  getDb: async () => { throw new Error("REAL DATABASE FORBIDDEN"); },
}));
import { businessRouter } from "./businessRouter";
const ctx = () => ({ user: { id: 303, role: "admin" }, adminAccount: { id: 303, status: "active", username: "fixture", adminRole: "merchant_mgr" }, req: { headers: { "x-business-merchant-id": "51" } }, res: {} } as never);
const query = { customerId: 1, expectedEnterpriseId: 1, expectedActorUserId: 10, page: 1, pageSize: 20 };
const result = { customerId: 1, bindingCount: 0, items: [], total: 0, page: 1, pageSize: 20, pageCount: 0 };
const call = (method: "listTeamMaterials" | "listUploadBatches", input: object = query) => businessRouter.createCaller(ctx()).channelInventory[method](input as never);
const payload = () => JSON.parse(String(state.transport.mock.calls.at(-1)![1].body))["0"].json;
beforeEach(() => {
  state.scope = ["business.inventory.read", "business.customers.read"]; state.native = ["officialInventory.read"]; state.reads = 0; state.revoke = false;
  state.transport.mockClear(); state.audit.mockClear(); state.fence.mockClear();
  vi.stubEnv("NODE_ENV", "test"); vi.stubEnv("BUSINESS_WORKBENCH_MERCHANT_IDS", "51"); vi.stubEnv("PLATFORM_API_BASE", "https://synthetic.invalid"); vi.stubEnv("PORTAL_API_KEY", "synthetic-offline-key");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => { state.transport(url, init); return new Response(JSON.stringify([{ result: { data: { json: result } } }]), { status: 200 }); });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe.each(["listTeamMaterials", "listUploadBatches"] as const)("customer inventory BFF %s", method => {
  it.each([[], ["business.customers.read"], ["business.inventory.read"], ["business.inventory.read", "business.customers.write"]].map(scope => ({ scope })))("requires exact inventory.read AND customers.read: %j", async ({ scope }) => {
    state.scope = scope;
    await expect(call(method)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(state.transport).not.toHaveBeenCalled(); expect(state.audit).not.toHaveBeenCalled();
  });
  it("keeps global official-read shortcut without granting CRM", async () => {
    state.scope = [];
    await expect(call(method, { page: 1, pageSize: 20 })).resolves.toMatchObject({ items: [] });
    expect(payload().params).not.toHaveProperty("customerId");
    expect(payload().officialInventoryGrant.permissions.customerScopeRead).toBe(false);
  });
  it("uses read-only official permission and signs exact customer scope/action/owner/staff", async () => {
    await expect(call(method)).resolves.toMatchObject(result);
    const p = payload();
    expect(p.params).toEqual(query);
    const target = { creditCode: "SYNTHETIC-CREDIT", expectedOwnerUserId: 99, staffUserId: 10, adminAccountId: 303, bindingVersion: 7, method: `channelInventory.${method}`, requestId: p.requestId };
    expect(verifyOfficialInventoryGrant(p.officialInventoryGrant, target)).toMatchObject({ read: true, write: false, customerScopeRead: true });
    expect(() => verifyOfficialInventoryGrant({ ...p.officialInventoryGrant, permissions: { ...p.officialInventoryGrant.permissions, customerScopeRead: false } }, target)).toThrow();
    expect(() => verifyOfficialInventoryGrant(p.officialInventoryGrant, { ...target, expectedOwnerUserId: 999 })).toThrow();
    expect(() => verifyOfficialInventoryGrant(p.officialInventoryGrant, { ...target, method: "channelInventory.getTeamMaterialSource" })).toThrow();
    expect(state.fence).toHaveBeenCalledWith({ adminUserId: 303, merchantId: 51 });
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({ method: `channelInventory.${method}`, staffUserId: 10, scopeVersion: 9 }));
  });
  it("denies final in-fence CRM revocation before upstream call", async () => {
    state.revoke = true;
    await expect(call(method)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(state.reads).toBe(2); expect(state.transport).not.toHaveBeenCalled();
  });
  it("requires real officialInventory.read even when local scopes exist", async () => {
    state.native = ["officialInventory.write"];
    await expect(call(method)).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(state.transport).not.toHaveBeenCalled();
  });
  it.each([{ customerId: 0 }, { customerId: null }, { customerId: "1" }, { customerScopeRead: true }, { actorUserId: 99 }])("rejects invalid or authority-bearing input: %j", async change => {
    await expect(call(method, { ...query, ...change })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(state.transport).not.toHaveBeenCalled();
  });
});
