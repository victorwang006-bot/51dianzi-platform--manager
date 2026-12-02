import { describe, expect, it } from "vitest";
import {
  readFile,
  mkdtemp,
  writeFile,
  chmod,
  symlink,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
// @ts-expect-error Plain ESM migration script deliberately has no TS build dependency.
import {
  tableDefinitions,
  databaseUrlFromEcosystem,
  main,
} from "../scripts/apply-finance-equity-schema.mjs";

const root = new URL("../", import.meta.url);
describe("financeEquity schema and dependency security contract", () => {
  it("defines only three new tables, uses fixed CREATE, binary UTF8 and no seed/old-table modifications", () => {
    expect(tableDefinitions.map(([name]: [string, string]) => name)).toEqual([
      "finance_equity_years",
      "finance_equity_grants",
      "finance_equity_audits",
    ]);
    for (const [name, statement] of tableDefinitions) {
      expect(statement).toContain(`CREATE TABLE IF NOT EXISTS ${name}`);
      expect(statement).toContain(
        "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin"
      );
      expect(statement).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i);
      expect(statement).not.toMatch(
        /admin_users|merchant|user_permissions|admin_staff_archives/
      );
    }
  });
  it("without --apply stops before looking at credentials or connecting, and never logs a configured secret", () => {
    const result = spawnSync(
      process.execPath,
      ["scripts/apply-finance-equity-schema.mjs"],
      {
        cwd: root,
        env: {
          ...process.env,
          DATABASE_URL:
            "mysql://secret-do-not-print@invalid-host/no-connection",
        },
        encoding: "utf8",
        timeout: 5000,
      }
    );
    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain("secret-do-not-print");
    expect(result.stderr).toContain("未输出凭据");
  });
  it("rejects unsupported migration flags before source lookup", async () => {
    await expect(main(["--apply", "--unsafe-fallback"])).rejects.toThrow(
      /未知/
    );
    await expect(main(["--apply", "--from-ecosystem-config"])).rejects.toThrow(
      /参数/
    );
    await expect(main([])).rejects.toThrow(/没有读取凭据/);
  });
  it("reuses safe explicit ecosystem source: rejects unsafe mode, symlink, wrong app and duplicate app", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "finance-equity-config-test-")
    );
    const file = join(directory, "ecosystem.cjs");
    try {
      await writeFile(
        file,
        "module.exports={apps:[{name:'dianzi51-admin',env:{DATABASE_URL:'mysql://isolated-source-only'}}]};\n",
        { mode: 0o600 }
      );
      expect(await databaseUrlFromEcosystem(file)).toBe(
        "mysql://isolated-source-only"
      );
      await chmod(file, 0o644);
      await expect(databaseUrlFromEcosystem(file)).rejects.toThrow(/权限/);
      await chmod(file, 0o600);
      const link = join(directory, "link.cjs");
      await symlink(file, link);
      await expect(databaseUrlFromEcosystem(link)).rejects.toThrow(/普通文件/);
      await writeFile(
        file,
        "module.exports={apps:[{name:'other-app',env:{DATABASE_URL:'mysql://isolated-source-only'}}]};\n"
      );
      await expect(databaseUrlFromEcosystem(file)).rejects.toThrow(/不存在/);
      await writeFile(
        file,
        "module.exports={apps:[{name:'dianzi51-admin'},{name:'dianzi51-admin'}]};\n"
      );
      await expect(databaseUrlFromEcosystem(file)).rejects.toThrow(/不唯一/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it("router's core imports are type-only and server has no runtime root DB/access dependency or merchant mapping", async () => {
    const router = await readFile(
        new URL("./financeEquityRouter.ts", import.meta.url),
        "utf8"
      ),
      service = await readFile(
        new URL("./financeEquityService.ts", import.meta.url),
        "utf8"
      );
    expect(router).toMatch(/import type[^;]+from "\.\/_core\/trpc"/);
    for (const source of [router, service]) {
      expect(source).not.toMatch(
        /import\s+(?!type)[^;]+from\s+["'][^"']*(?:\/_core\/trpc|\/db|\/businessAccess)["']/
      );
      expect(source).not.toContain("30061");
      expect(source).not.toMatch(/bankClient|transferFunds|paymentGateway/);
    }
    expect(service).toContain("MySql2Database<Record<string, unknown>>");
    expect(service).toContain('isolationLevel: "serializable"');
  });
});
