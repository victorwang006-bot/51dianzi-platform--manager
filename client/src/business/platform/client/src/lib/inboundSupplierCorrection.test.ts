import { describe, expect, it } from "vitest";
import { buildSupplierCorrection, hasSinglePaymentSupplier, paymentSupplierNames } from "./inboundSupplierCorrection";
function fixture() {
  const items = ["芯片", "线材", "天线", "模组", "另一真实企业"].map((supplierName, index) => ({
    id: index + 1, revision: index + 2, slipNo: `SYNTHETIC-${index + 1}`, status: index === 4 ? "cancelled" : "received",
    supplierName, note: index ? "" : "原备注", qty: 10, unitCost: "0", payableAmount: index ? "0.00" : "2700.00",
    photos: [{ key: "synthetic/photo" }], documents: [{ key: "synthetic/contract" }],
  }));
  return { id: 1, documentKey: "pool:synthetic", documentItemCount: 5, documentRevision: "a".repeat(64), items,
    packageTotalCostTaxIncluded: "2700.00", documentPayableAmount: "2800.00", documentPaidAmount: "0.00",
    costs: [{ inboundOrderId: 1, amount: "100.00", payee: "supplier" }] };
}
const build = (overrides: Partial<Parameters<typeof buildSupplierCorrection>[0]> = {}) => buildSupplierCorrection({
  document: fixture(), entries: [], loaded: true, supplierName: "真实合成供应商", sameSupplierConfirmed: true,
  paymentHistoryConfirmed: false, categoryNames: ["芯片", "线材", "天线", "模组"], requestId: "synthetic-request-12345678", ...overrides,
});
describe("metadata-only supplier correction", () => {
  it("retains four confirmed category names per row and exact full membership/revisions without business fields", () => {
    const document = fixture(); const snapshot = JSON.stringify(document);
    const { payload, affectedCount } = build({ document });
    expect(affectedCount).toBe(4);
    expect(Object.keys(payload).sort()).toEqual(["expectedRevision", "id", "reason", "requestId", "rows"]);
    expect(payload.rows.map(row => [row.id, row.revision])).toEqual([[1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]);
    expect(payload.rows[0].note).toBe("原备注\n物料类别：芯片");
    expect(payload.rows.slice(1, 4).map(row => row.note)).toEqual(["物料类别：线材", "物料类别：天线", "物料类别：模组"]);
    expect(payload.rows[4]).toEqual({ id: 5, revision: 6 });
    for (const row of payload.rows.slice(0, 4)) expect(Object.keys(row).sort()).toEqual(["id", "note", "revision", "supplierName"]);
    expect(JSON.stringify(document)).toBe(snapshot);
  });
  it("matching a category word alone never automatically classifies a supplier globally", () => {
    expect(build({ categoryNames: [] }).payload.rows[0].note).toBe("原备注\n原供应商字段：芯片");
    expect(build({ categoryNames: ["芯片"] }).payload.rows[1].note).toBe("原供应商字段：线材");
    const document = fixture(); document.items[0].supplierName = "另一真实企业";
    expect(build({ document, categoryNames: ["另一真实企业"] }).payload.rows[0].note).toBe("原备注\n原供应商字段：另一真实企业");
  });
  it("ordinary names are not misclassified globally and paid histories require explicit acknowledgement", () => {
    const document = fixture(); document.items[0].supplierName = "合成旧企业";
    expect(() => build({ document, entries: [{ id: 11, voidedAt: "2026-01-01" }] })).toThrow("已有付款记录");
    expect(build({ document, entries: [{ id: 11 }], paymentHistoryConfirmed: true }).payload.rows[0].note).toBe("原备注\n原供应商字段：合成旧企业");
  });
  it("does not auto-unify real multiple suppliers, accept empty names, or truncate oversized notes", () => {
    expect(() => build({ sameSupplierConfirmed: false })).toThrow("真实多供应商不能统一");
    expect(() => build({ supplierName: "  " })).toThrow("请输入真实供应商名称");
    expect(() => build({ supplierName: "a".repeat(129) })).toThrow("128");
    const document = fixture(); document.items[0].note = "字".repeat(495);
    expect(() => build({ document })).toThrow("备注超过500字");
    expect(document.items[0].note).toHaveLength(495);
    document.items[0].note = "字".repeat(492);
    expect(build({ document }).payload.rows[0].note).toHaveLength(500);
  });
  it("requires complete loaded members, usable member/document versions and an idempotency key", () => {
    expect(() => build({ loaded: false })).toThrow("尚未核验");
    expect(() => build({ entries: undefined })).toThrow("尚未核验");
    const document = fixture(); document.documentRevision = "";
    expect(() => build({ document })).toThrow("版本不可用");
    document.documentRevision = "a".repeat(64); document.items.pop();
    expect(() => build({ document })).toThrow("完整物料成员");
    document.documentItemCount = 4; document.items[1].revision = -1;
    expect(() => build({ document })).toThrow("物料版本不可用");
    expect(() => build({ requestId: "short" })).toThrow("请求标识无效");
  });
  it("never changes cancelled rows or permits an unchanged/cancelled-only save", () => {
    const document = fixture(); document.items.forEach(row => { row.status = "cancelled"; });
    expect(() => build({ document })).toThrow("没有可修改");
    document.items[0].status = "received";
    expect(() => build({ document, supplierName: "芯片" })).toThrow("未变化");
  });
  it("keeps the service's same-name normalization and unknown/cancelled supplier guards", () => {
    const document = fixture(); document.items.forEach(row => { if (row.status !== "cancelled") row.supplierName = " Ａ企业 "; });
    expect(paymentSupplierNames(document)).toEqual(["A企业"]);
    expect(hasSinglePaymentSupplier(document)).toBe(true);
    document.items[0].supplierName = "";
    expect(hasSinglePaymentSupplier(document)).toBe(false);
    document.items.forEach(row => { row.status = "cancelled"; });
    expect(hasSinglePaymentSupplier(document)).toBe(false);
  });
});
