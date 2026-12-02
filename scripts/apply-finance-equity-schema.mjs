#!/usr/bin/env node
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import mysql from "mysql2/promise";
import { databaseUrlFromEcosystem } from "./apply-admin-organization-schema.mjs";

// Reuses the reviewed ownership/mode/symlink checks and the exact dianzi51-admin app selector.
// Importing this module never reads configuration, starts a connection, or applies DDL.
export { databaseUrlFromEcosystem };
const suffix = " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin";
export const tableDefinitions = [
  [
    "finance_equity_years",
    `CREATE TABLE IF NOT EXISTS finance_equity_years (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT, companyId VARCHAR(64) NOT NULL,
    year INT UNSIGNED NOT NULL, revision INT UNSIGNED NOT NULL DEFAULT 0,
    data JSON NOT NULL, updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(id), UNIQUE KEY finance_equity_years_company_year_unique(companyId,year)
  )${suffix}`,
  ],
  [
    "finance_equity_grants",
    `CREATE TABLE IF NOT EXISTS finance_equity_grants (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT, companyId VARCHAR(64) NOT NULL,
    adminUserId INT NOT NULL, canWrite BOOLEAN NOT NULL DEFAULT FALSE,
    canReview BOOLEAN NOT NULL DEFAULT FALSE, updatedBy INT NOT NULL,
    updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(id), UNIQUE KEY finance_equity_grants_company_admin_unique(companyId,adminUserId)
  )${suffix}`,
  ],
  [
    "finance_equity_audits",
    `CREATE TABLE IF NOT EXISTS finance_equity_audits (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, companyId VARCHAR(64) NOT NULL,
    year INT UNSIGNED NOT NULL, actorId INT NOT NULL, requestId VARCHAR(64) NOT NULL,
    requestHash VARCHAR(64) NOT NULL, action VARCHAR(64) NOT NULL,
    beforeData JSON NOT NULL, afterData JSON NOT NULL, responseData JSON NOT NULL,
    createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(id), UNIQUE KEY finance_equity_audits_request_unique(requestId),
    KEY finance_equity_audits_company_year_idx(companyId,year,id)
  )${suffix}`,
  ],
];
// [type, unsigned?, length?, default?, autoIncrement?]; MariaDB exposes JSON as checked LONGTEXT.
export const expectedColumns = {
  finance_equity_years: {
    id: ["int", true, null, null, true],
    companyId: ["varchar", false, 64],
    year: ["int", true],
    revision: ["int", true, null, "0"],
    data: ["json"],
    updatedAt: ["timestamp", false, null, "current_timestamp"],
  },
  finance_equity_grants: {
    id: ["int", true, null, null, true],
    companyId: ["varchar", false, 64],
    adminUserId: ["int"],
    canWrite: ["tinyint", false, null, "0"],
    canReview: ["tinyint", false, null, "0"],
    updatedBy: ["int"],
    updatedAt: ["timestamp", false, null, "current_timestamp"],
  },
  finance_equity_audits: {
    id: ["bigint", true, null, null, true],
    companyId: ["varchar", false, 64],
    year: ["int", true],
    actorId: ["int"],
    requestId: ["varchar", false, 64],
    requestHash: ["varchar", false, 64],
    action: ["varchar", false, 64],
    beforeData: ["json"],
    afterData: ["json"],
    responseData: ["json"],
    createdAt: ["timestamp", false, null, "current_timestamp"],
  },
};
export const expectedIndexes = {
  finance_equity_years: {
    PRIMARY: ["id", 0],
    finance_equity_years_company_year_unique: ["companyId,year", 0],
  },
  finance_equity_grants: {
    PRIMARY: ["id", 0],
    finance_equity_grants_company_admin_unique: ["companyId,adminUserId", 0],
  },
  finance_equity_audits: {
    PRIMARY: ["id", 0],
    finance_equity_audits_request_unique: ["requestId", 0],
    finance_equity_audits_company_year_idx: ["companyId,year,id", 1],
  },
};
function normalizeDefault(v) {
  return v == null
    ? null
    : String(v).replace(/^'|'$/g, "").toLowerCase().replace(/\(\)$/, "");
}
export async function verifyFinanceEquitySchema(connection) {
  const [versionRows] = await connection.query("SELECT VERSION() AS version");
  const maria = String(versionRows[0].version)
    .toLowerCase()
    .includes("mariadb");
  for (const [name] of tableDefinitions) {
    const [tables] = await connection.query(
      "SELECT ENGINE AS engine,TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",
      [name]
    );
    if (
      tables.length !== 1 ||
      String(tables[0].engine).toLowerCase() !== "innodb" ||
      tables[0].collation !== "utf8mb4_bin"
    )
      throw new Error(`${name}: engine/charset/collation mismatch`);
    const [columns] = await connection.query(
      "SELECT COLUMN_NAME AS name,DATA_TYPE AS type,COLUMN_TYPE AS columnType,CHARACTER_MAXIMUM_LENGTH AS maxLength,IS_NULLABLE AS nullable,COLUMN_DEFAULT AS defaultValue,EXTRA AS extra,COLLATION_NAME AS collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? ORDER BY ORDINAL_POSITION",
      [name]
    );
    if (columns.length !== Object.keys(expectedColumns[name]).length)
      throw new Error(`${name}: column count mismatch`);
    for (const [column, spec] of Object.entries(expectedColumns[name])) {
      const actual = columns.find(c => c.name === column);
      const jsonAlias =
        spec[0] === "json" && maria && actual?.type === "longtext";
      if (
        !actual ||
        (actual.type !== spec[0] && !jsonAlias) ||
        actual.nullable !== "NO" ||
        (spec[1] === true) !==
          String(actual.columnType).toLowerCase().includes("unsigned") ||
        (spec[2] != null && Number(actual.maxLength) !== spec[2]) ||
        normalizeDefault(actual.defaultValue) !== (spec[3] ?? null) ||
        Boolean(spec[4]) !== String(actual.extra).includes("auto_increment") ||
        String(actual.extra).toLowerCase().includes("on update")
      )
        throw new Error(`${name}.${column}: column mismatch`);
      if (
        String(actual.extra)
          .toLowerCase()
          .replace(/auto_increment|default_generated/g, "")
          .trim()
      )
        throw new Error(`${name}.${column}: unexpected column extra`);
      if (
        spec[0] === "tinyint" &&
        String(actual.columnType).toLowerCase() !== "tinyint(1)"
      )
        throw new Error(`${name}.${column}: boolean width mismatch`);
      if (spec[0] === "varchar" && actual.collation !== "utf8mb4_bin")
        throw new Error(`${name}.${column}: charset/collation mismatch`);
      if (jsonAlias) {
        if (actual.collation !== "utf8mb4_bin")
          throw new Error(`${name}.${column}: JSON charset/collation mismatch`);
        const [checks] = await connection.query(
          "SELECT CHECK_CLAUSE AS clause FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME=?",
          [name]
        );
        if (
          !checks.some(c =>
            new RegExp(
              `json_valid\\s*\\(\\s*` + "`?" + column + "`?" + `\\s*\\)`,
              "i"
            ).test(c.clause)
          )
        )
          throw new Error(
            `${name}.${column}: MariaDB JSON_VALID constraint missing`
          );
      }
    }
    const [indexes] = await connection.query(
      "SELECT INDEX_NAME AS name,GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols,MIN(NON_UNIQUE) AS nonUnique,MIN(INDEX_TYPE) AS type,SUM(SUB_PART IS NOT NULL) AS prefixes FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? GROUP BY INDEX_NAME",
      [name]
    );
    if (indexes.length !== Object.keys(expectedIndexes[name]).length)
      throw new Error(`${name}: unexpected indexes`);
    for (const [index, [cols, nonUnique]] of Object.entries(
      expectedIndexes[name]
    )) {
      const actual = indexes.find(i => i.name === index);
      if (
        !actual ||
        actual.cols !== cols ||
        Number(actual.nonUnique) !== nonUnique ||
        actual.type !== "BTREE" ||
        Number(actual.prefixes) !== 0
      )
        throw new Error(`${name}.${index}: index mismatch`);
    }
  }
  return {
    tables: tableDefinitions.map(([name]) => name),
    charset: "utf8mb4_bin",
    engine: "InnoDB",
    seeds: 0,
  };
}
export async function applyFinanceEquitySchema(connection) {
  const lockName = "51dianzi_finance_equity_schema_v1";
  let locked = false;
  try {
    const [lock] = await connection.query("SELECT GET_LOCK(?,30) AS acquired", [
      lockName,
    ]);
    locked = Number(lock[0]?.acquired) === 1;
    if (!locked) throw new Error("财务权益迁移锁获取失败");
    for (const [, statement] of tableDefinitions)
      await connection.query(statement);
    return await verifyFinanceEquitySchema(connection);
  } finally {
    if (locked)
      await connection
        .query("SELECT RELEASE_LOCK(?)", [lockName])
        .catch(() => undefined);
  }
}
export async function main(argv = process.argv.slice(2)) {
  if (!argv.includes("--apply"))
    throw new Error("必须显式 --apply；没有读取凭据或连接数据库");
  const allowed = new Set(["--apply", "--from-ecosystem-config"]);
  let source;
  for (let i = 0; i < argv.length; i++) {
    if (!allowed.has(argv[i])) throw new Error("未知迁移参数");
    if (argv[i] === "--from-ecosystem-config") {
      if (source || !argv[i + 1] || argv[i + 1].startsWith("--"))
        throw new Error("配置来源参数无效");
      source = argv[++i];
    }
  }
  const databaseUrl = source
    ? await databaseUrlFromEcosystem(source)
    : process.env.DATABASE_URL?.trim();
  if (!databaseUrl)
    throw new Error("必须显式DATABASE_URL或安全的--from-ecosystem-config来源");
  const url = new URL(databaseUrl);
  if (url.protocol !== "mysql:" || !url.pathname || url.pathname === "/")
    throw new Error("数据库来源格式无效");
  const connection = await mysql.createConnection(databaseUrl);
  try {
    console.log(
      "[verify]",
      JSON.stringify(await applyFinanceEquitySchema(connection))
    );
  } finally {
    await connection.end();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch(() => {
    console.error(
      "财务权益schema迁移失败：请核验显式授权、安全配置来源、列/索引/引擎/字符集。未输出凭据。"
    );
    process.exitCode = 1;
  });
