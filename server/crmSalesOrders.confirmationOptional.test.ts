import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  canonicalCompanyStockCreatePayload,
  canonicalSalesOrderCreatePayload,
  salesOrderCompanyStockCreateSchema,
  salesOrderCompanyStockPreviewSchema,
  salesOrderCreateSchema,
} from "../client/src/business/platform/shared/crmSalesOrders";

const demand = {
  demandId: 100, requestId: "optional_confirmation_0001",
  items: [{ demandItemId: 101, qty: 10, agreedUnitPrice: "2.1234" }],
};
const company = {
  customerId: 10, requestId: "optional_confirmation_0001", salesTaxMode: "tax_included",
  items: [{ partNumber: "LM358DR", brand: "TI", pkg: "SOIC8", dc: "2601", qty: 10,
    agreedUnitPrice: "12.3456", allocations: [{ lotId: 1, qty: 10 }] }],
};
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Frozen from the pre-change real schemas/canonical functions, not re-derived
// from the functions under test. Field insertion order is part of the hash ABI.
const legacyDemandJson = '{"demandId":100,"items":[{"demandItemId":101,"qty":10,"agreedUnitPrice":"2.1234"}],"dueDate":null,"confirmationNote":"","customerConfirmed":true}';
const legacyCompanyJson = '{"customerId":10,"salesTaxMode":"tax_included","dueDate":null,"confirmationNote":"","customerConfirmed":true,"items":[{"partNumber":"LM358DR","brand":"TI","pkg":"SOIC8","dc":"2601","qtyUnit":"个","qty":10,"agreedUnitPrice":"12.3456","allocations":[{"lotId":1,"qty":10}],"deliveryRequirement":"","note":""}]}';

const contracts = [
  { name: "demand create", schema: salesOrderCreateSchema, input: demand },
  { name: "company stock create", schema: salesOrderCompanyStockCreateSchema, input: company },
  { name: "company stock preview", schema: salesOrderCompanyStockPreviewSchema, input: company },
];

describe.each(contracts)("$name optional customer confirmation", ({ schema, input }) => {
  it.each([undefined, false, true])("accepts omitted/false/true (%s) without requiring a note", customerConfirmed => {
    const raw = customerConfirmed === undefined ? input : { ...input, customerConfirmed };
    const parsed = schema.parse(raw);
    expect(parsed.customerConfirmed).toBe(customerConfirmed ?? false);
    expect(parsed.confirmationNote).toBe("");
    expect(schema.parse({ ...raw, confirmationNote: "  " }).confirmationNote).toBe("");
    expect(schema.parse(parsed)).toEqual(parsed);
  });
  it.each([null, "false", "true", 0, 1])("rejects non-boolean confirmation %s", customerConfirmed => {
    expect(schema.safeParse({ ...input, customerConfirmed }).success).toBe(false);
  });
  it("retains note length and calendar-date constraints", () => {
    expect(schema.safeParse({ ...input, confirmationNote: "x".repeat(501) }).success).toBe(false);
    expect(schema.safeParse({ ...input, dueDate: "2026-02-30" }).success).toBe(false);
  });
});

describe("canonical confirmation and old request replay ABI", () => {
  it.each([undefined, false, true])("preserves demand confirmation %s", customerConfirmed => {
    const canonical = canonicalSalesOrderCreatePayload(salesOrderCreateSchema.parse({ ...demand, customerConfirmed }));
    expect(canonical.customerConfirmed).toBe(customerConfirmed ?? false);
    expect(hash(canonical) === hash(JSON.parse(legacyDemandJson))).toBe(customerConfirmed === true);
  });
  it.each([undefined, false, true])("preserves create/preview company confirmation %s", customerConfirmed => {
    const create = canonicalCompanyStockCreatePayload(salesOrderCompanyStockCreateSchema.parse({ ...company, customerConfirmed }));
    const preview = canonicalCompanyStockCreatePayload(salesOrderCompanyStockPreviewSchema.parse({ ...company, requestId: undefined, customerConfirmed }));
    expect(create.customerConfirmed).toBe(customerConfirmed ?? false);
    expect(preview).toEqual(create);
    expect(hash(create) === hash(JSON.parse(legacyCompanyJson))).toBe(customerConfirmed === true);
  });
  it("keeps old true payload bytes and sha256 unchanged", () => {
    const demandCanonical = canonicalSalesOrderCreatePayload(salesOrderCreateSchema.parse({ ...demand, customerConfirmed: true }));
    const companyCanonical = canonicalCompanyStockCreatePayload(salesOrderCompanyStockCreateSchema.parse({ ...company, customerConfirmed: true }));
    expect(JSON.stringify(demandCanonical)).toBe(legacyDemandJson);
    expect(hash(demandCanonical)).toBe("d888d7d2a8255c74d64bfbb2faa42eaf84878d40c67522a2542997a43d3a382c");
    expect(JSON.stringify(companyCanonical)).toBe(legacyCompanyJson);
    expect(hash(companyCanonical)).toBe("875f263c07c2c26241da58168371edabec474ff2a64b1ceb29feddbd0524d7c5");
  });
  it("keeps demandRevision and normalized money/row ordering in the replay identity", () => {
    const parsed = salesOrderCreateSchema.parse({ ...demand, demandRevision: 2, customerConfirmed: true,
      items: [{ demandItemId: 102, qty: 1, agreedUnitPrice: "3" }, ...demand.items] });
    const canonical = canonicalSalesOrderCreatePayload(parsed);
    expect(canonical.demandRevision).toBe(2);
    expect(canonical.items.map(row => row.demandItemId)).toEqual([101, 102]);
    expect(canonical.items[1].agreedUnitPrice).toBe("3.0000");
    expect(canonicalSalesOrderCreatePayload({ ...parsed, items: [...parsed.items].reverse() })).toEqual(canonical);
    expect(hash(canonicalSalesOrderCreatePayload({ ...parsed, demandRevision: 1 }))).not.toBe(hash(canonical));
  });
});

describe("other order validation is not relaxed by unconfirmed orders", () => {
  it.each([undefined, false, true])("keeps demand identities, quantity, precision and request rules (%s)", customerConfirmed => {
    const raw = { ...demand, customerConfirmed };
    for (const qty of [0, -1, 1.5, 2147483648]) {
      expect(salesOrderCreateSchema.safeParse({ ...raw, items: [{ ...demand.items[0], qty }] }).success).toBe(false);
    }
    for (const agreedUnitPrice of ["-1", "1.12345", "1000000000000000"]) {
      expect(salesOrderCreateSchema.safeParse({ ...raw, items: [{ ...demand.items[0], agreedUnitPrice }] }).success).toBe(false);
    }
    expect(salesOrderCreateSchema.safeParse({ ...raw, items: [...demand.items, ...demand.items] }).success).toBe(false);
    expect(salesOrderCreateSchema.safeParse({ ...raw, requestId: "short" }).success).toBe(false);
    expect(salesOrderCreateSchema.safeParse({ ...raw, demandRevision: 0 }).success).toBe(false);
  });
  it.each([salesOrderCompanyStockCreateSchema, salesOrderCompanyStockPreviewSchema])("retains tax evidence, exact batch totals, uniqueness and limits", schema => {
    const raw = { ...company, customerConfirmed: false };
    for (const salesTaxMode of [undefined, null, "unknown"]) {
      expect(schema.safeParse({ ...raw, salesTaxMode }).success).toBe(false);
    }
    for (const agreedUnitPrice of ["-1", "1.12345"]) {
      expect(schema.safeParse({ ...raw, items: [{ ...company.items[0], agreedUnitPrice }] }).success).toBe(false);
    }
    expect(schema.safeParse({ ...raw, items: [{ ...company.items[0], qty: 9 }] }).success).toBe(false);
    expect(schema.safeParse({ ...raw, items: [{ ...company.items[0], qty: 1000000000, allocations: [{ lotId: 1, qty: 1000000000 }] }] }).success).toBe(false);
    expect(schema.safeParse({ ...raw, items: [{ ...company.items[0], allocations: [{ lotId: 1, qty: 5 }, { lotId: 1, qty: 5 }] }] }).success).toBe(false);
    const many = Array.from({ length: 201 }, (_, index) => ({ lotId: index + 1, qty: 1 }));
    expect(schema.safeParse({ ...raw, items: [{ ...company.items[0], qty: 201, allocations: many }] }).success).toBe(false);
    const line = { ...company.items[0], qty: 600000000, allocations: [{ lotId: 1, qty: 600000000 }] };
    expect(schema.safeParse({ ...raw, items: [line, line] }).success).toBe(false);
    expect(schema.safeParse({ ...raw, unknownField: true }).success).toBe(false);
  });
});
