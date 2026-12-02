import {
  bigint,
  boolean,
  index,
  int,
  json,
  mysqlTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import type { FinanceYearState } from "../shared/financeEquity";

/** year=0 仅保存授权修订号，并作为全模块 requestId 串行锁；无任何业务/授权种子。 */
export const financeEquityYears = mysqlTable(
  "finance_equity_years",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    companyId: varchar("companyId", { length: 64 }).notNull(),
    year: int("year", { unsigned: true }).notNull(),
    revision: int("revision", { unsigned: true }).default(0).notNull(),
    data: json("data")
      .$type<FinanceYearState | { schemaVersion: 1 }>()
      .notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => ({
    companyYearUnique: uniqueIndex(
      "finance_equity_years_company_year_unique"
    ).on(table.companyId, table.year),
  })
);

export const financeEquityGrants = mysqlTable(
  "finance_equity_grants",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    companyId: varchar("companyId", { length: 64 }).notNull(),
    adminUserId: int("adminUserId").notNull(),
    canWrite: boolean("canWrite").default(false).notNull(),
    canReview: boolean("canReview").default(false).notNull(),
    updatedBy: int("updatedBy").notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => ({
    companyAdminUnique: uniqueIndex(
      "finance_equity_grants_company_admin_unique"
    ).on(table.companyId, table.adminUserId),
  })
);

/** 应用只有 INSERT，不提供更新/删除审计接口；before/after和原响应与业务同事务提交。 */
export const financeEquityAudits = mysqlTable(
  "finance_equity_audits",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    companyId: varchar("companyId", { length: 64 }).notNull(),
    year: int("year", { unsigned: true }).notNull(),
    actorId: int("actorId").notNull(),
    requestId: varchar("requestId", { length: 64 }).notNull(),
    requestHash: varchar("requestHash", { length: 64 }).notNull(),
    action: varchar("action", { length: 64 }).notNull(),
    beforeData: json("beforeData").$type<unknown>().notNull(),
    afterData: json("afterData").$type<unknown>().notNull(),
    responseData: json("responseData").$type<unknown>().notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    requestUnique: uniqueIndex("finance_equity_audits_request_unique").on(
      table.requestId
    ),
    companyYearIndex: index("finance_equity_audits_company_year_idx").on(
      table.companyId,
      table.year,
      table.id
    ),
  })
);
