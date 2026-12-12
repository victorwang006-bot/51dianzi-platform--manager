import type { SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocked = vi.hoisted(() => ({
  drizzle: vi.fn(),
  createConnection: vi.fn(),
  notifyPlatformCrmAccessChanged: vi.fn(),
}));

vi.mock("drizzle-orm/mysql2", () => ({ drizzle: mocked.drizzle }));
vi.mock("mysql2/promise", () => ({
  default: { createConnection: mocked.createConnection },
}));
vi.mock("./platformCrmApi", async () => {
  const actual = await vi.importActual<typeof import("./platformCrmApi")>(
    "./platformCrmApi",
  );
  return {
    ...actual,
    notifyPlatformCrmAccessChanged: mocked.notifyPlatformCrmAccessChanged,
  };
});

const dialect = new MySqlDialect();
const CN_CREDIT = "91440300MA5H12345X";
const HK_ID = "HK:12345678";

type Plan = {
  selectResults: any[][];
  executeResults: any[];
  rendered: Array<{ sql: string; params: unknown[] }>;
};

let plan: Plan;
let dbModule: typeof import("./db");

function render(statement: unknown) {
  const query = dialect.sqlToQuery(statement as SQL);
  return {
    sql: query.sql.replace(/\s+/g, " ").trim(),
    params: [...query.params],
  };
}

function queryRows() {
  const query: any = {};
  query.from = () => query;
  query.where = () => query;
  query.limit = () => query;
  query.for = () => query;
  query.then = (
    resolve: (value: unknown) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => Promise.resolve(plan.selectResults.shift() ?? []).then(resolve, reject);
  return query;
}

function createTx() {
  return {
    select: vi.fn(queryRows),
    execute: vi.fn(async (statement: unknown) => {
      plan.rendered.push(render(statement));
      return plan.executeResults.shift() ?? [[], undefined];
    }),
    update: vi.fn(() => ({
      set: () => ({
        where: async () => [{ affectedRows: 1 }],
      }),
    })),
    insert: vi.fn(() => ({
      values: async () => [{ insertId: 1 }],
    })),
  };
}

const database = {
  transaction: async <T>(cb: (tx: ReturnType<typeof createTx>) => Promise<T>) =>
    cb(createTx()),
};

const originalDatabaseUrl = process.env.DATABASE_URL;
const originalPlatformDb = process.env.PLATFORM_DB_NAME;

beforeAll(async () => {
  process.env.DATABASE_URL = "mysql://unit:unit@127.0.0.1:3306/unit_admin";
  process.env.PLATFORM_DB_NAME = "unit_platform";
  mocked.drizzle.mockReturnValue(database);
  mocked.createConnection.mockImplementation(async () => ({
    query: vi.fn(async () => [[{ acquired: 1 }]]),
    end: vi.fn(async () => {}),
    destroy: vi.fn(),
  }));
  dbModule = await import("./db");
});

afterAll(() => {
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  if (originalPlatformDb === undefined) delete process.env.PLATFORM_DB_NAME;
  else process.env.PLATFORM_DB_NAME = originalPlatformDb;
});

beforeEach(() => {
  plan = { selectResults: [], executeResults: [], rendered: [] };
  mocked.notifyPlatformCrmAccessChanged.mockReset();
  mocked.notifyPlatformCrmAccessChanged.mockResolvedValue(undefined);
});

describe("ERP 状态变更实时同步主站 users.crmAccess", () => {
  it("暂停大陆企业 ERP 时在同事务将主站关联用户 crmAccess 置 0、不触碰 loginDisabled，并通知主站清缓存", async () => {
    const merchant = {
      id: 901,
      merchantNo: "M202609085149",
      companyName: "深圳市寰芯汇科技有限公司",
      registrationRegion: "CN",
      registrationIdentifier: null,
      businessLicense: CN_CREDIT,
      status: "approved",
      crmStatus: "enabled",
      crmOwnerPortalUserId: "751163",
      crmEnabledAt: new Date("2026-09-08T00:00:00Z"),
      crmNote: null,
      salesOwnerCode: null,
      licenseObjectKey: "licenses/user-751163-license.pdf",
      licenseImageUrl: null,
    };
    plan.selectResults = [[merchant], [{ ...merchant, crmStatus: "disabled" }]];

    const result = await dbModule.setMerchantCrmStatus({
      merchantId: 901,
      crmStatus: "disabled",
      note: "违规暂停 ERP",
    });

    expect(result).toEqual({ success: true, crmOwnerPortalUserId: "751163" });
    const syncUpdate = plan.rendered.find(call =>
      call.sql.startsWith("UPDATE unit_platform.users u SET u.crmAccess = ?"),
    );
    expect(syncUpdate).toBeDefined();
    expect(syncUpdate!.params[0]).toBe(0);
    expect(syncUpdate!.params).toContain(751163);
    expect(syncUpdate!.params).toContain(CN_CREDIT);
    expect(syncUpdate!.sql).toContain("e.crmDataOwnerUserId = u.id");
    expect(syncUpdate!.sql).toContain("e.superAdminUserId = u.id");
    expect(syncUpdate!.sql).toContain("enterprise_members");
    expect(syncUpdate!.sql).not.toContain("em.status = 'active'");
    expect(syncUpdate!.sql).not.toContain("loginDisabled");

    expect(mocked.notifyPlatformCrmAccessChanged).toHaveBeenCalledTimes(1);
    expect(mocked.notifyPlatformCrmAccessChanged).toHaveBeenCalledWith({
      creditCode: CN_CREDIT,
      crmOwnerPortalUserId: "751163",
      crmAccess: false,
    });
  });

  it("恢复大陆企业 ERP 时仅对 owner 及 active 成员恢复 crmAccess = 1 并通知主站清缓存", async () => {
    const merchant = {
      id: 902,
      merchantNo: "M202609085149",
      companyName: "深圳市寰芯汇科技有限公司",
      registrationRegion: "CN",
      registrationIdentifier: null,
      businessLicense: CN_CREDIT,
      status: "approved",
      crmStatus: "disabled",
      crmOwnerPortalUserId: "751163",
      crmEnabledAt: new Date("2026-09-08T00:00:00Z"),
      crmNote: "旧暂停原因",
      salesOwnerCode: null,
      licenseObjectKey: "licenses/user-751163-license.pdf",
      licenseImageUrl: null,
    };
    // selectResults: 1) merchant FOR UPDATE, 2) duplicate check, 3) latest merchant after update
    plan.selectResults = [
      [merchant],
      [],
      [{ ...merchant, crmStatus: "enabled" }],
    ];
    // executeResults: 1) CN platform company verification FOR UPDATE, 2) UPDATE users.crmAccess
    plan.executeResults = [
      [
        [
          {
            superAdminUserId: "751163",
            dataOwnerUserId: "751163",
            companyUserId: "751163",
            reviewStatus: "approved",
            pendingDraft: null,
          },
        ],
        undefined,
      ],
      [{ affectedRows: 2 }, undefined],
    ];

    const result = await dbModule.setMerchantCrmStatus({
      merchantId: 902,
      crmStatus: "enabled",
      portalUserId: "751163",
      note: "恢复 ERP",
    });

    expect(result).toEqual({ success: true, crmOwnerPortalUserId: "751163" });
    const syncUpdate = plan.rendered.find(call =>
      call.sql.startsWith("UPDATE unit_platform.users u SET u.crmAccess = ?"),
    );
    expect(syncUpdate).toBeDefined();
    expect(syncUpdate!.params[0]).toBe(1);
    expect(syncUpdate!.sql).toContain("em.status = 'active'");
    expect(syncUpdate!.sql).not.toContain("loginDisabled");
    expect(mocked.notifyPlatformCrmAccessChanged).toHaveBeenCalledWith({
      creditCode: CN_CREDIT,
      crmOwnerPortalUserId: "751163",
      crmAccess: true,
    });
  });

  it("香港企业构造同步载荷时使用 registrationIdentifier 且不带空 creditCode", () => {
    const payload = dbModule.buildMerchantPlatformCrmSyncPayload(
      {
        registrationRegion: "HK",
        registrationIdentifier: HK_ID,
        businessLicense: null,
      },
      "880012",
      "disabled",
    );
    expect(payload).toEqual({
      registrationIdentifier: HK_ID,
      crmOwnerPortalUserId: "880012",
      crmAccess: false,
    });
  });
});
