import { describe, expect, it } from "vitest";
import { businessRouter, BUSINESS_METHOD_CAPABILITIES } from "./businessRouter";
import type { TrpcContext } from "./_core/context";

const methods = [
  ["listDocuments", "query", "read"],
  ["getDocument", "query", "read"],
  ["updateDocument", "mutation", "write"],
  ["receiveDocument", "mutation", "write"],
  ["recordDocumentPayment", "mutation", "write"],
] as const;

const anonymous = {
  user: null,
  adminAccount: null,
  adminPermissions: [],
  req: { headers: { "x-business-merchant-id": "30061" }, protocol: "https" },
  res: {},
} as unknown as TrpcContext;

describe("整包采购BFF固定入口", () => {
  it.each(methods)("%s 保持固定 %s 与库存 %s 能力", (method, type, mode) => {
    const procedure = businessRouter._def.procedures[`inbound.${method}`];
    expect(procedure._def.type).toBe(type);
    expect(BUSINESS_METHOD_CAPABILITIES).toContainEqual({ method: `inbound.${method}`, module: "inventory", mode });
  });

  it.each(methods)("%s 在任何上游读取或写入前拒绝匿名调用", async (method) => {
    const caller = businessRouter.createCaller(anonymous).inbound;
    await expect(caller[method]({ id: 1 })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
