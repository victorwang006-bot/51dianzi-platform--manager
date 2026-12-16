// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({
  documents: [] as any[],
  queryInputs: [] as any[],
  reads: {} as Record<string, ReturnType<typeof vi.fn>>,
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  refetches: {} as Record<string, ReturnType<typeof vi.fn>>,
  refs: new Set<string>(),
  newIds: new Set<string>(),
  verified: true,
  scope: "synthetic-account",
  activeScope: "synthetic-account",
  authVersion: "synthetic-auth",
  notices: [] as string[],
  failUpdate: false,
}));
vi.mock("../../../../BusinessContentFrame", () => ({
  default: ({ children }: any) => children,
}));
vi.mock("../../../../BusinessScope", () => ({
  businessStorageScope: () => runtime.activeScope,
  useBusinessScope: () => ({
    frontUser: { id: 7 },
    merchantId: 9,
    staffPrincipal: { status: "ready", frontendUserId: 7 },
    storageScope: runtime.scope,
    contextVerification: {
      state: runtime.verified ? "verified" : "revalidating",
      identity: runtime.scope,
      authorizationVersion: runtime.authVersion,
    },
    onAuthorizationError: vi.fn(),
  }),
}));
vi.mock("../components/companyStock/useCompanyStockSession", () => ({
  useCompanyStockSession: () => ({ isWritable: () => true }),
  useCompanyStockScope: () => ({
    ready: true,
    identityKey: "synthetic-account",
  }),
}));
vi.mock("../../../../../lib/adminNewInformation", async importOriginal => ({
  ...(await importOriginal<any>()),
  useAdminNewInformationContextRows: (options: any) => ({
    getRow: (ref: string) => ({
      isNew: options.listReady && runtime.newIds.has(ref),
      ref: (node: any) => {
        if (node && options.listReady && options.refs.includes(ref))
          runtime.refs.add(ref);
      },
    }),
  }),
}));
vi.mock("wouter", () => ({ useLocation: () => ["/inbound", vi.fn()] }));
vi.mock("sonner", () => ({
  toast: {
    success: (message: string) => runtime.notices.push(message),
    error: (message: string) => runtime.notices.push(message),
    info: vi.fn(),
  },
}));
vi.mock("../../../../api/business-trpc", () => {
  const fetch = (name: string) =>
    (runtime.reads[name] ??= vi.fn(async (input: any) => {
      if (name === "getDocument")
        return runtime.documents.find(document =>
          document.items.some((item: any) => item.id === input.id)
        );
      if (name === "photos") return [];
      if (name === "documents")
        return [
          {
            kind: "contract",
            key: `synthetic/${input.id}`,
            name: `RK${input.id}合同.pdf`,
            mimeType: "application/pdf",
            size: 10,
            url: "https://synthetic.invalid/file",
            expiresIn: 300,
          },
        ];
      if (name === "documentAccess")
        return {
          kind: "contract",
          key: input.key,
          name: "合成合同.pdf",
          mimeType: "application/pdf",
          size: 10,
          url: "https://synthetic.invalid/current",
          expiresIn: 300,
        };
      if (name === "paymentHistory")
        return {
          order: runtime.documents.flatMap(document => document.items).find((member: any) => member.id === input.id),
          entries: [
            {
              id: input.id * 10,
              amount: "10.00",
              paymentDate: "2026-12-01",
              actorName: "合成采购员",
              note: "合成流水",
              voidedAt: null,
            },
          ],
        };
      if (name === "cancelPreview")
        return {
          count: input.ids.length,
          ignoredCount: 0,
          paidCount: 1,
          paidAmount: "1000.00",
          paymentFingerprint: "synthetic-fingerprint",
          rows: input.ids.map((id: number) => ({
            id,
            slipNo: `RK-${id}`,
            status: "in_transit",
            paidAmount: id === 1 ? "1000.00" : "0.00",
          })),
        };
      return {};
    }));
  const query = (name: string) => ({
    useQuery: (input: any) => {
      if (name === "listDocuments") runtime.queryInputs.push(input);
      return {
        data:
          name === "listDocuments"
            ? runtime.documents
            : name === "costs"
              ? { order: { revision: 2 }, costs: [] }
              : name === "history"
                ? { events: [] }
                : name === "photos"
                  ? []
                  : name === "paymentHistory"
                    ? { entries: [] }
                    : name === "procurementBuyers"
                      ? {
                          actorUserId: 7,
                          canChooseBuyer: true,
                          options: [{ userId: 7, name: "合成采购员" }],
                        }
                      : undefined,
        isSuccess: true,
        isLoading: false,
        isFetching: false,
        isError: false,
        isPlaceholderData: false,
        refetch: (runtime.refetches[`${name}:${JSON.stringify(input)}`] ??=
          vi.fn(async () => ({}))),
      };
    },
    useMutation: () => {
      const mutateAsync = (runtime.mutations[name] ??= vi.fn(
        async (input: any) => {
          if (name === "updateDocument" && runtime.failUpdate)
            throw new Error("synthetic transaction rollback");
          return {
            success: true,
            replayed: false,
            document: runtime.documents[0],
            count: 2,
          };
        }
      ));
      return {
        isPending: false,
        mutateAsync,
        mutate: (input: any) => {
          void mutateAsync(input);
        },
      };
    },
    fetch: fetch(name),
    invalidate: vi.fn(async () => ({})),
    cancel: vi.fn(),
  });
  const domain = new Proxy({}, { get: (_target, name: string) => query(name) });
  const utils = new Proxy({}, { get: () => domain });
  return {
    trpc: new Proxy(
      { useUtils: () => utils },
      {
        get: (target, name: string) =>
          name === "useUtils" ? target.useUtils : domain,
      }
    ),
  };
});
import InboundManagement from "./InboundManagement";
import { documentMembers } from "../lib/inboundLogicalDocument";
function member(id: number, pool: number | null = 100, status = "in_transit") {
  return {
    id,
    slipNo: `RK-${id}`,
    partNumber: `PN-${id}`,
    brand: "TI",
    qty: id * 10,
    actualQty: status === "received" ? id * 10 : null,
    revision: 2,
    status,
    prodYear: "2026",
    location: `A-${id}`,
    inboundDate: "2026-12-01",
    supplierName: "合成供应商",
    supplierContact: "合成联系人",
    supplierPhone: "",
    supplierOrderNo: "",
    operator: "合成采购员",
    buyerUserId: 7,
    packageType: "QFN",
    lotNumber: "LOT",
    note: "",
    photos: [],
    unitCost: pool ? "0" : "2.00",
    unitCostBasis: "CNY_TAX_INCLUDED",
    taxRate: "13",
    unitCostTaxIncluded: pool ? "0" : "2.00",
    packagePoolId: pool,
    packagePoolVersion: 2,
    packagePrimaryInboundOrderId: pool ? 1 : null,
    isPackagePrimaryRow: id === 1,
    packageTotalCostTaxIncluded: pool ? "4000.00" : null,
    packageTotalCostTaxExcluded: pool ? "3539.82" : null,
    packagePricingBasis: "CNY_TAX_INCLUDED",
    packageTaxRate: "13",
    paidAmount: id === 1 ? "1000.00" : "0.00",
    payableAmount: id === 1 ? "4100.00" : "0.00",
    paymentCategory: "partial",
    paymentTracked: true,
    paymentTrackedAt: "2026-12-01",
    costTotal: id === 1 ? "4100.00" : "0.00",
  };
}
function logicalDoc(items = [member(1), member(2)]) {
  return {
    ...items[0],
    items,
    documentKey: `pool:${items[0].packagePoolId ?? items[0].id}`,
    documentItemCount: items.length,
    documentTotalQty: items.reduce((sum, row) => sum + row.qty, 0),
    documentStatus:
      items.some(row => row.status === "received") &&
      items.some(row => row.status === "in_transit")
        ? "partial"
        : items[0].status,
    documentCostTotal: "4100.00",
    documentPayableAmount: "4100.00",
    documentPaidAmount: "1000.00",
    documentOutstandingAmount: "3100.00",
    documentPaymentCategory: "partial",
    documentRevision: "a".repeat(64),
    costs: [
      {
        inboundOrderId: 1,
        title: "运费",
        amount: "100.00",
        payee: "supplier",
        note: "",
      },
    ],
  };
}
let host: HTMLDivElement, root: Root;
const wait = () => new Promise(resolve => setTimeout(resolve, 10));
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  runtime.documents = [logicalDoc()];
  runtime.queryInputs = [];
  runtime.reads = {};
  runtime.mutations = {};
  runtime.refetches = {};
  runtime.refs = new Set();
  runtime.newIds = new Set();
  runtime.notices = [];
  runtime.verified = true;
  runtime.scope = "synthetic-account";
  runtime.activeScope = runtime.scope;
  runtime.authVersion = "synthetic-auth";
  runtime.failUpdate = false;
  window.history.replaceState({}, "", "/inbound");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
async function render() {
  await act(async () => {
    root.render(createElement(InboundManagement));
    await wait();
  });
}
const button = (text: string, within: ParentNode = host) =>
  Array.from(within.querySelectorAll<HTMLButtonElement>("button")).find(
    node => node.textContent?.trim() === text
  )!;
async function click(text: string, within: ParentNode = host) {
  const node = button(text, within);
  expect(node, text).toBeTruthy();
  await act(async () => {
    node.click();
    await wait();
  });
}
async function fill(label: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(
    `[aria-label="${label}"]`
  )!;
  expect(input, label).toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function menu(text: string) {
  await act(async () => {
    host.querySelector<HTMLButtonElement>('[aria-label="操作 RK-1"]')!.click();
  });
  await click(text);
}
async function edit() {
  await render();
  await menu("编辑");
}
const editor = () =>
  host.querySelector<HTMLElement>('[aria-label="编辑入库单"]')!;
describe("逻辑入库单实际render（纯合成API，无生产写入）", () => {
  it("主RK优先且其余成员稳定，不修改服务端成员数组或补造成员", () => {
    const items = [member(3), member(1), member(2), member(4)];
    expect(documentMembers({ ...items[2], items }).map(row => row.id)).toEqual([
      2, 3, 1, 4,
    ]);
    expect(items.map(row => row.id)).toEqual([3, 1, 2, 4]);
    expect(documentMembers({ ...member(9), items }).map(row => row.id)).toEqual([
      3, 1, 2, 4,
    ]);
    expect(documentMembers(member(9)).map(row => row.id)).toEqual([9]);
  });
  it("主RK为2而服务端items为[1,2]时，真实编辑保存全成员一次且主物料正确", async () => {
    const items = [member(1), member(2)].map(row => ({
      ...row,
      packagePrimaryInboundOrderId: 2,
      isPackagePrimaryRow: row.id === 2,
    }));
    runtime.documents = [{ ...logicalDoc(items), ...items[1] }];
    await render();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[aria-label="操作 RK-2"]')!.click();
    });
    await click("编辑");
    expect(editor().querySelector<HTMLInputElement>('[aria-label="物料1 料号/型号"]')!.value).toBe("PN-2");
    expect(editor().querySelector<HTMLInputElement>('[aria-label="物料2 料号/型号"]')!.value).toBe("PN-1");
    await fill("物料1 料号/型号", "main-edited");
    await fill("物料2 品牌", "ST");
    await click("保存修改", editor());
    expect(runtime.mutations.updateDocument).toHaveBeenCalledTimes(1);
    const payload = runtime.mutations.updateDocument.mock.calls[0][0];
    expect(payload.id).toBe(2);
    expect(payload.rows.map((row: any) => row.id)).toEqual([2, 1]);
    expect(new Set(payload.rows.map((row: any) => row.id)).size).toBe(2);
    expect(payload.rows[0]).toMatchObject({ id: 2, partNumber: "MAIN-EDITED" });
    expect(payload.rows[1]).toMatchObject({ id: 1, partNumber: "PN-1", brand: "ST" });
    expect(payload.rows[0].documents[0].key).toBe("synthetic/2");
    expect(payload.rows[1]).not.toHaveProperty("documents");
    expect(runtime.documents[0].items.map((row: any) => row.id)).toEqual([1, 2]);
    expect(runtime.refetches['listDocuments:{"status":"all"}']).toHaveBeenCalledTimes(1);
  });
  it.each([
    { label: "仅副RK已售", mainStatus: "in_transit", subStatus: "in_transit", mainCount: 0, subCount: 1, sold: true },
    { label: "仅作废副RK有销售不算已售", mainStatus: "in_transit", subStatus: "cancelled", mainCount: 0, subCount: 1, sold: false },
    { label: "主RK作废但有效副RK已售", mainStatus: "cancelled", subStatus: "in_transit", mainCount: 0, subCount: 1, sold: true },
    { label: "多成员命中仍仅计一张逻辑单", mainStatus: "in_transit", subStatus: "in_transit", mainCount: 2, subCount: 2, sold: true },
  ])("$label：页签按逻辑单计数且不伪造销售张数", async ({ mainStatus, subStatus, mainCount, subCount, sold }) => {
    const items = [member(1, 100, mainStatus), member(2, 100, subStatus)];
    Object.assign(items[0], { linkedSalesOrderCount: mainCount });
    Object.assign(items[1], { linkedSalesOrderCount: subCount });
    runtime.documents = [logicalDoc(items)];
    await render();
    const tab = Array.from(host.querySelectorAll('[role="tab"]')).find(node => node.textContent?.startsWith("已售"))!;
    expect(tab.textContent).toBe(`已售 ${sold ? 1 : 0}`);
    expect(runtime.documents[0].linkedSalesOrderCount).toBe(mainCount);
    await act(async () => { (tab as HTMLButtonElement).click(); });
    expect(runtime.queryInputs).toContainEqual({ status: "sold" });
  });
  it("同pool一行，不同pool不混；数量成本应付已付和计数按逻辑单", async () => {
    runtime.documents.push(logicalDoc([member(3, 200)]));
    await render();
    expect(
      host.querySelectorAll(".inbound-list-table tbody > tr")
    ).toHaveLength(2);
    const first = host.querySelector(".inbound-list-table tbody > tr")!;
    expect(first.textContent).toContain("查看物料 (2)");
    expect(first.textContent).not.toContain("PN-1");
    expect(first.textContent).not.toContain("共 2 种");
    expect(first.textContent).not.toContain("展开完整明细");
    expect(first.textContent).toContain("30");
    expect(first.textContent).toContain("¥4,100.00");
    expect(first.textContent).toContain("部分付款");
    expect(first.textContent).toContain("待付 ¥3,100.00");
    expect(first.textContent).not.toContain("已付 24%");
    expect(first.querySelector('td[title*="已付 ¥1,000.00"]')).toBeTruthy();
    expect(host.textContent).toContain("共 2 条");
    expect(runtime.queryInputs[0]).toEqual({ status: "all" });
  });
  it("未付款与已付全款仅展示单行状态；多物料参照查看物料(N)样式且超5种快速筛选正常", async () => {
    const many = [
      { ...member(1, 100), brand: "INFINEON" },
      { ...member(2, 100), brand: "TI" },
      { ...member(3, 100), brand: "ST" },
      { ...member(4, 100), brand: "INFINEON" },
      { ...member(5, 100), brand: "NXP" },
      { ...member(6, 100), brand: "ADI" },
    ];
    const unpaidDoc = {
      ...logicalDoc(many),
      documentPaymentCategory: "unpaid",
      documentPaidAmount: "0.00",
      documentOutstandingAmount: "4100.00",
    };
    const paidDoc = {
      ...logicalDoc([member(7, 200)]),
      documentPaymentCategory: "paid",
      documentPaidAmount: "4100.00",
      documentOutstandingAmount: "0.00",
    };
    runtime.documents = [unpaidDoc, paidDoc];
    await render();
    const rows = host.querySelectorAll(".inbound-list-table tbody > tr");
    expect(rows[0].textContent).toContain("查看物料 (6)");
    expect(rows[0].textContent).not.toContain("PN-1");
    expect(rows[0].textContent).not.toContain("INFINEON 等 5 品牌");
    expect(rows[0].textContent).toContain("未付款");
    expect(rows[0].textContent).not.toContain("已付 0%");
    expect(rows[0].textContent).not.toContain("应付 ¥");
    expect(rows[1].textContent).toContain("PN-7");
    expect(rows[1].textContent).toContain("已付全款");
    expect(rows[1].textContent).not.toContain("应付 ¥");
    const link = rows[0].querySelector<HTMLButtonElement>('[aria-label="查看物料 RK-1"]')!;
    await act(async () => link.click());
    expect(link.textContent).toBe("查看物料 (6)");
    expect(host.querySelector(".i2-expand-row")).toBeNull();
    const membersDialog = host.querySelector('[role="dialog"][aria-label="物料明细"]')!;
    expect(membersDialog).toBeTruthy();
    expect(membersDialog.textContent).toContain("供应商：合成供应商");
    const memberHeaders = Array.from(membersDialog.querySelectorAll(".i2-members-table th")).map(th => th.textContent);
    expect(memberHeaders).not.toContain("供应商");
    expect(memberHeaders).toContain("备注");
    await fill("筛选本单物料", "PN-6");
    expect(membersDialog.querySelectorAll(".i2-members-table tbody tr")).toHaveLength(1);
    expect(membersDialog.querySelector(".i2-members-table tbody")?.textContent).toContain("PN-6");
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(host.querySelector('[role="dialog"][aria-label="物料明细"]')).toBeNull();
  });
  it("整单金额未返回时列表与详情保持未知，不把已付金额补为零", async () => {
    const document = runtime.documents[0];
    for (const key of ["documentCostTotal", "documentPayableAmount", "documentPaidAmount", "documentOutstandingAmount"])
      delete document[key];
    await render();
    expect(host.querySelector(".inbound-list-table tbody > tr")?.textContent)
      .toContain("待付 —");
    expect(host.querySelector(".inbound-list-table tbody > tr")?.textContent)
      .not.toContain("¥0.00");
    await menu("查看详情");
    const detail = host.querySelector('[aria-label="入库单详情"]')!;
    const label = Array.from(detail.querySelectorAll("td")).find(node => node.textContent === "已付金额")!;
    expect(label.nextElementSibling?.textContent).toBe("—");
  });
  it("任一成员new显示组badge，折叠只确认实际展示主成员，展开确认其余明细", async () => {
    runtime.newIds.add("inbound:2");
    await render();
    expect(
      host.querySelector(".inbound-list-table tbody tr [role=status]")
        ?.textContent
    ).toBe("新");
    expect(runtime.refs.has("inbound:1")).toBe(true);
    expect(runtime.refs.has("inbound:2")).toBe(false);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[aria-label="查看物料 RK-1"]')!.click();
    });
    const membersDialog = host.querySelector('[role="dialog"][aria-label="物料明细"]')!;
    expect(membersDialog.textContent).toContain("PN-2");
    expect(runtime.refs.has("inbound:2")).toBe(true);
  });
  it("旧RK号链接通过getDocument任一member打开完整包并读取精确附件", async () => {
    window.history.replaceState({}, "", "/inbound?slipNo=RK-2");
    await render();
    expect(runtime.reads.getDocument).toHaveBeenCalledWith(
      { id: 2 },
      { staleTime: 0 }
    );
    const detailDialog = host.querySelector('[aria-label="入库单详情"]')!;
    expect(detailDialog.textContent).toContain("共 2 种物料");
    expect(detailDialog.querySelector(".i2-members-table")).toBeNull();
    expect(detailDialog.textContent).toContain("查看物料明细");
    expect(runtime.reads.documents).toHaveBeenCalledWith(
      { id: 1 },
      { staleTime: 0 }
    );
    // 从详情弹窗点击「查看物料明细 →」可直接切换至大弹窗
    const jumpBtn = Array.from(detailDialog.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("查看物料明细")
    )!;
    await act(async () => jumpBtn.click());
    expect(host.querySelector('[aria-label="入库单详情"]')).toBeNull();
    expect(host.querySelector('[role="dialog"][aria-label="物料明细"]')?.textContent).toContain("PN-2");
  });

  it("点击入库单号或查看物料后立即整单消红并批量确认全部子物料已读", async () => {
    runtime.newIds.add("inbound:1");
    runtime.newIds.add("inbound:2");
    await render();
    const mainRow = host.querySelector(".inbound-list-table tbody > tr")!;
    expect(mainRow.textContent).toContain("新");
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[aria-label="查看物料 RK-1"]')!.click();
    });
    expect(host.querySelector(".inbound-list-table tbody > tr")?.textContent).not.toContain("新");
    expect(runtime.refs.has("inbound:1")).toBe(true);
    expect(runtime.refs.has("inbound:2")).toBe(true);
  });

  it("点击入库单号同样立即整单消红并批量确认全部子物料已读", async () => {
    runtime.newIds.add("inbound:2");
    await render();
    const mainRow = host.querySelector(".inbound-list-table tbody > tr")!;
    expect(mainRow.textContent).toContain("新");
    await act(async () => {
      const slipBtn = Array.from(mainRow.querySelectorAll("button")).find((btn) =>
        btn.textContent?.includes("RK-1")
      )!;
      slipBtn.click();
    });
    expect(host.querySelector(".inbound-list-table tbody > tr")?.textContent).not.toContain("新");
    expect(runtime.refs.has("inbound:1")).toBe(true);
    expect(runtime.refs.has("inbound:2")).toBe(true);
  });
  it("编辑完整全部物料，不能增删；公共资料与两行保存只有一次updateDocument", async () => {
    await edit();
    expect(
      editor().querySelector('[aria-label="物料2 料号/型号"]')
    ).toBeTruthy();
    expect(editor().querySelector('[aria-label="删除物料2"]')).toBeNull();
    expect(editor().textContent).not.toContain("＋ 添加物料");
    await fill("物料2 品牌", "ST");
    await fill("供应商联系人", "新联系人");
    await click("保存修改", editor());
    expect(runtime.mutations.updateDocument).toHaveBeenCalledTimes(1);
    const payload = runtime.mutations.updateDocument.mock.calls[0][0];
    expect(payload.expectedRevision).toBe("a".repeat(64));
    expect(payload.rows).toHaveLength(2);
    expect(payload.rows[1]).toMatchObject({
      id: 2,
      revision: 2,
      brand: "ST",
      supplierContact: "新联系人",
    });
    expect(
      payload.rows.every((row: any) => !Object.hasOwn(row, "unitCost"))
    ).toBe(true);
    for (const name of [
      "update",
      "updateDetails",
      "revise",
      "updatePackageTotal",
    ])
      expect(runtime.mutations[name]).not.toHaveBeenCalled();
  });
  it("整包保存失败没有半成功，不循环成员save", async () => {
    runtime.failUpdate = true;
    await edit();
    await fill("物料2 品牌", "ST");
    await click("保存修改", editor());
    expect(runtime.mutations.updateDocument).toHaveBeenCalledTimes(1);
    expect(editor().textContent).toContain("synthetic transaction rollback");
    expect(runtime.notices).not.toContain("整单修改已保存（全部物料同一事务）");
  });
  it("打包成本4000只计一次；费用保留原RK归属，改价独立且明确其他资料未保存", async () => {
    await edit();
    expect(editor().querySelector(".i2-summary")?.textContent).toContain(
      "¥4,100.00"
    );
    expect(editor().textContent).toContain("归属 RK-1");
    expect(editor().textContent).toContain("总价需单独保存");
    expect(editor().textContent).not.toContain("已有包成员固定");
    expect(editor().textContent).not.toContain("共用成本池");
    expect(editor().textContent).not.toContain("共用一批总价，不按行重复应付");
    expect(editor().querySelector(".i2-actions span")).toBeNull();
    await fill("整单打包总价", "4500");
    await click("未税", editor());
    const taxInput = editor().querySelector<HTMLInputElement>('[aria-label="税率"]')!;
    expect(taxInput.value).toBe("0");
    expect(taxInput.disabled).toBe(true);
    expect(editor().querySelector(".i2-summary")?.textContent).toContain("整批货款（未税）");
    await fill("物料2 品牌", "ST");
    await click("保存修改", editor());
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
    expect(editor().querySelector(".i2-top-banners .i2-banner-error")?.textContent).toContain("总价需单独保存");
    await click("修改总价", editor());
    await fill("修改原因", "合成独立改价");
    await click("确认保存");
    expect(runtime.mutations.updatePackageTotal).toHaveBeenCalledTimes(1);
    expect(runtime.mutations.updatePackageTotal.mock.calls[0][0]).toMatchObject(
      { inboundOrderId: 1, packageTotalCost: 4500, unitCostBasis: "CNY_TAX_EXCLUDED", taxRate: 0 }
    );
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
    expect(editor().querySelector(".i2-top-banners .i2-banner-success")?.textContent).toContain("其他资料未提交");
    expect(button("保存修改", editor()).disabled).toBe(true);
  });
  it("partial显示部分入库，在途成员逐行选本次到货，整次只调用receiveDocument", async () => {
    runtime.documents = [
      logicalDoc([member(1, 100, "received"), member(2), member(3)]),
    ];
    await render();
    expect(host.textContent).toContain("部分入库");
    await menu("确认入库");
    const receiveModal = host.querySelector('[aria-label="确认入库"]')!;
    expect(receiveModal.textContent).not.toContain("勾选本次到货成员");
    expect(receiveModal.textContent).not.toContain("计划 20 件");
    expect(
      host.querySelector<HTMLInputElement>('[aria-label="本次到货 RK-1"]')!
        .disabled
    ).toBe(true);
    await act(async () =>
      host
        .querySelector<HTMLInputElement>('[aria-label="本次到货 RK-3"]')!
        .click()
    );
    await fill("实到数量 RK-2", "18");
    await fill("库房位置 RK-2", "B-9");
    await click("确认入库", receiveModal);
    expect(runtime.mutations.receiveDocument).toHaveBeenCalledTimes(1);
    expect(runtime.mutations.receiveDocument.mock.calls[0][0]).toMatchObject({
      id: 1,
      expectedRevision: "a".repeat(64),
      rows: [{ id: 2, actualQty: 18, location: "B-9" }],
    });
  });
  it("确认入库支持批量填写入库仓位地址，仅填充已选在途行且支持单行微调", async () => {
    runtime.documents = [
      logicalDoc([
        { ...member(1, 100, "received"), location: "OLD-A1" },
        member(2),
        member(3),
        member(4),
      ]),
    ];
    await render();
    await menu("确认入库");
    const receiveModal = host.querySelector('[aria-label="确认入库"]')!;
    expect(receiveModal.textContent).not.toContain("勾选本次到货成员");
    await act(async () =>
      receiveModal
        .querySelector<HTMLInputElement>('[aria-label="本次到货 RK-4"]')!
        .click()
    );
    await fill("批量库房位置", "中电迪富大厦 A3");
    await click("应用到已选", receiveModal);
    expect(
      receiveModal.querySelector<HTMLInputElement>('[aria-label="库房位置 RK-1"]')!.value
    ).toBe("OLD-A1");
    expect(
      receiveModal.querySelector<HTMLInputElement>('[aria-label="库房位置 RK-2"]')!.value
    ).toBe("中电迪富大厦 A3");
    expect(
      receiveModal.querySelector<HTMLInputElement>('[aria-label="库房位置 RK-3"]')!.value
    ).toBe("中电迪富大厦 A3");
    expect(
      receiveModal.querySelector<HTMLInputElement>('[aria-label="库房位置 RK-4"]')!.value
    ).toBe("A-4");
    await fill("库房位置 RK-3", "中电迪富大厦 B2");
    await click("确认入库", receiveModal);
    expect(runtime.mutations.receiveDocument).toHaveBeenCalledTimes(1);
    expect(runtime.mutations.receiveDocument.mock.calls[0][0]).toMatchObject({
      id: 1,
      rows: [
        { id: 2, actualQty: 20, location: "中电迪富大厦 A3" },
        { id: 3, actualQty: 30, location: "中电迪富大厦 B2" },
      ],
    });
  });
  it("整单部分付款统一金额并保留各RK流水和void真实paymentId", async () => {
    await render();
    await menu("登记付款");
    expect(
      host.querySelector('[aria-label="采购付款"]')?.textContent
    ).toContain("RK-2");
    const payment = host.querySelector('[aria-label="采购付款"]')!;
    const input = payment.querySelector<HTMLInputElement>(
      'input[type="number"]'
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(input, "500");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("确认登记", payment);
    expect(runtime.mutations.recordDocumentPayment).toHaveBeenCalledTimes(1);
    expect(
      runtime.mutations.recordDocumentPayment.mock.calls[0][0]
    ).toMatchObject({ id: 1, amount: "500.00" });
    await click("作废", payment);
    const reason = host.querySelector('[aria-label="作废付款记录"] textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value"
      )!.set!.call(reason, "合成错误");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("确认作废", host.querySelector('[aria-label="作废付款记录"]')!);
    expect(runtime.mutations.voidPayment.mock.calls[0][0]).toMatchObject({
      paymentId: 10,
    });
  });
  it("不同供应商提示不可混付，不悄悄合并债务", async () => {
    runtime.documents[0].items[1].supplierName = "另一合成供应商";
    await render();
    await menu("登记付款");
    expect(
      host.querySelector('[aria-label="采购付款"]')?.textContent
    ).toContain("禁止混付");
    expect(button("确认登记")).toBeUndefined();
    expect(runtime.mutations.recordDocumentPayment).not.toHaveBeenCalled();
  });
  it("整单作废预检全memberids，保留退款确认fingerprint", async () => {
    await render();
    await menu("作废");
    expect(runtime.reads.cancelPreview).toHaveBeenCalledWith({ ids: [1, 2] });
    const modal = host.querySelector('[aria-label="批量作废"]')!;
    const reason = modal.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value"
      )!.set!.call(reason, "合成整单作废");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
      modal.querySelector<HTMLInputElement>("input[type=checkbox]")!.click();
    });
    await click("确认作废", modal);
    expect(runtime.mutations.cancelMany).toHaveBeenCalledTimes(1);
    expect(runtime.mutations.cancelMany.mock.calls[0][0]).toMatchObject({
      ids: [1, 2],
      refundConfirmed: true,
      paymentFingerprint: "synthetic-fingerprint",
    });
  });
  it("已入库成员数量/DC锁定，未入库物料仍可编辑，供应商采购员及附件原流程保留", async () => {
    runtime.documents = [logicalDoc([member(1, 100, "received"), member(2)])];
    await edit();
    expect(
      editor().querySelector<HTMLInputElement>('[aria-label="物料1 数量"]')!
        .disabled
    ).toBe(true);
    expect(
      editor().querySelector<HTMLInputElement>('[aria-label="物料1 年份/DC"]')!
        .disabled
    ).toBe(true);
    expect(
      editor().querySelector<HTMLInputElement>('[aria-label="物料2 年份/DC"]')!
        .disabled
    ).toBe(false);
    expect(editor().textContent).toContain("创建后锁定");
    await click("照片与备注 · 单据附件展开 ↓", editor());
    expect(editor().textContent).toContain("RK1合同.pdf");
  });
  it("普通单价单不与打包单混组，单价/数量保存新事务并保留附件稳定refs", async () => {
    runtime.documents = [logicalDoc([member(1, null)])];
    await edit();
    expect(editor().querySelector('[aria-label="物料1 单价"]')).toBeTruthy();
    await fill("物料1 单价", "3.20");
    await fill("物料1 数量", "12");
    await click("保存修改", editor());
    await fill("修改原因", "合成单价调整");
    await click("确认保存");
    expect(runtime.mutations.updateDocument).toHaveBeenCalledTimes(1);
    const payload = runtime.mutations.updateDocument.mock.calls[0][0];
    expect(payload.rows[0]).toMatchObject({
      id: 1,
      qty: 12,
      unitCost: 3.2,
      unitCostBasis: "CNY_TAX_INCLUDED",
      taxRate: 13,
    });
    expect(payload.rows[0].documents[0]).toMatchObject({
      key: "synthetic/1",
      kind: "contract",
    });
    expect(payload.rows[0].documents[0]).not.toHaveProperty("url");
    expect(runtime.mutations.updatePackageTotal).not.toHaveBeenCalled();
  });
  it("修改成员费用保留各RK归属，不把费用全部迁往主单", async () => {
    runtime.documents[0].costs.push({
      inboundOrderId: 2,
      title: "检测费",
      amount: "20.00",
      payee: "third_party",
      note: "原副单费用",
    });
    await edit();
    await fill("费用2 金额", "25.00");
    await click("保存修改", editor());
    await fill("修改原因", "合成费用调整");
    await click("确认保存");
    const payload = runtime.mutations.updateDocument.mock.calls[0][0];
    expect(payload.rows[0].costs).toMatchObject([
      { amount: "100.00", payee: "supplier" },
    ]);
    expect(payload.rows[1].costs).toMatchObject([
      { amount: "25.00", payee: "third_party" },
    ]);
    expect(payload.rows[1].costs[0]).not.toHaveProperty("inboundOrderId");
    expect(runtime.mutations.updateDocument).toHaveBeenCalledTimes(1);
  });
  it("复核中既不确认通知也不允许打开写入编辑", async () => {
    runtime.verified = false;
    runtime.newIds.add("inbound:2");
    await render();
    expect(runtime.refs.size).toBe(0);
    await menu("编辑");
    expect(editor()).toBeNull();
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
    expect(runtime.notices).toContain("业务身份尚未核验，请稍后重试");
  });
});

const historyRead = () => runtime.reads.paymentHistory ??= vi.fn(async () => ({ entries: [] }));
function categoryDocument() {
  const items = ["芯片", "线材", "天线", "模组"].map((supplierName, index) => ({
    ...member(index + 1, 100, "received"), supplierName, paidAmount: "0.00", paymentCategory: "unpaid",
    payableAmount: index ? "0.00" : "2800.00", packageTotalCostTaxIncluded: "2700.00", note: index ? "" : "原备注",
  }));
  return { ...logicalDoc(items), documentPaidAmount: "0.00", documentOutstandingAmount: "2800.00", documentPaymentCategory: "unpaid",
    documentCostTotal: "2800.00", documentPayableAmount: "2800.00", attachments: [{ key: "synthetic/keep-contract" }] };
}
function applyCorrection(payload: any, document = runtime.documents[0]) {
  const items = document.items.map((row: any) => ({ ...row, ...payload.rows.find((change: any) => change.id === row.id) }));
  const corrected = { ...document, ...items.find((row: any) => row.id === document.id), items, documentRevision: "b".repeat(64) };
  return { success: true, replayed: false, document: corrected };
}
const paymentModal = () => host.querySelector<HTMLElement>('[aria-label="采购付款"]')!;
const correction = () => host.querySelector<HTMLElement>('section[aria-label="修改供应商"]')!;
async function check(label: string) {
  const input = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  expect(input, label).toBeTruthy();
  await act(async () => input.click());
}
async function prepareCorrection({ paid = false, multiple = true } = {}) {
  runtime.documents = [multiple ? categoryDocument() : logicalDoc()];
  await render();
  if (!paid) historyRead().mockResolvedValue({ entries: [] });
  await menu("登记付款");
  await click("修改供应商", paymentModal());
  await fill("真实供应商名称", "合成真实企业");
  await check("确认本单实际同一供应商");
  if (multiple) for (const name of ["芯片", "线材", "天线", "模组"]) await check(`确认物料类别 ${name}`);
  if (paid) await check("确认已有付款记录不变");
  await click("预览供应商修改", correction());
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: any) => void;
  const promise = new Promise<T>((r, e) => { resolve = r; reject = e; });
  return { promise, resolve, reject };
}
describe("供应商修改及付款防护真实页面（合成API，无生产写入）", () => {
  it("列表菜单和详情删除全部打印/作废本批，保留整单作废、批量作废，改名登记付款", async () => {
    runtime.documents = [logicalDoc([{ ...member(1, 100, "received"), bulkBatchId: 88 }, { ...member(2, 100, "received"), bulkBatchId: 88 }])];
    await render();
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="操作 RK-1"]')!.click());
    const menuNode = host.querySelector('[role="menu"]')!;
    expect(menuNode.textContent).toContain("登记付款");
    expect(menuNode.textContent).not.toMatch(/打印|作废本批|付款记录/);
    expect(button("作废", menuNode)).toBeTruthy();
    await click("查看详情", menuNode);
    const detail = host.querySelector('[aria-label="入库单详情"]')!;
    expect(detail.textContent).not.toMatch(/打印验收单|作废本批/);
    expect(button("登记付款", detail)).toBeTruthy();
    expect(button("作废", detail)).toBeTruthy();
    await click("关闭", detail);
    await click("批量操作");
    expect(host.textContent).toContain("批量作废");
    expect(host.textContent).not.toContain("合并打印");
    expect(runtime.mutations.cancelMany).not.toHaveBeenCalled();
  });
  it("多类别误填不自动合并，入口不猜供应商名，空输入及未确认均阻止预览/付款", async () => {
    runtime.documents = [categoryDocument()]; await render();
    historyRead().mockResolvedValue({ entries: [] });
    await menu("登记付款");
    expect(paymentModal().textContent).toContain("物料类别");
    expect(button("确认登记", paymentModal())).toBeUndefined();
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
    await click("修改供应商", paymentModal());
    expect(correction().querySelector<HTMLInputElement>('[aria-label="真实供应商名称"]')!.value).toBe("");
    expect(correction().querySelector<HTMLInputElement>('[aria-label="确认物料类别 芯片"]')!.checked).toBe(false);
    await click("预览供应商修改", correction());
    expect(correction().textContent).toContain("请输入真实供应商名称");
    await fill("真实供应商名称", "合成真实企业");
    await click("预览供应商修改", correction());
    expect(correction().textContent).toContain("请确认本单有效物料实际为同一供应商");
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
    expect(runtime.mutations.recordDocumentPayment).not.toHaveBeenCalled();
  });
  it("类别候选不默认勾选，未确认时保留为原供应商字段，逐项勾选仅改变对应旧值标签", async () => {
    runtime.documents = [categoryDocument()]; await render(); historyRead().mockResolvedValue({ entries: [] });
    await menu("登记付款"); await click("修改供应商", paymentModal()); await fill("真实供应商名称", "合成真实企业"); await check("确认本单实际同一供应商");
    await click("预览供应商修改", correction());
    expect(correction().querySelector('[aria-label="供应商修改预览"]')?.textContent).toContain("原供应商字段：芯片");
    await click("返回修改", correction()); await check("确认物料类别 芯片"); await click("预览供应商修改", correction());
    const preview = correction().querySelector('[aria-label="供应商修改预览"]')!;
    expect(preview.textContent).toContain("物料类别：芯片");
    expect(preview.textContent).toContain("原供应商字段：线材");
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
  });
  it("预览逐行保留类别，提交全成员/id/revision的一次事务，不触碰2700货款/费用/附件；返回新版本后恢复付款", async () => {
    await prepareCorrection();
    const original = structuredClone(runtime.documents[0]);
    expect(correction().textContent).toContain("将修改 4 行有效物料");
    expect(correction().textContent).toContain("¥2,700.00");
    expect(correction().textContent).toContain("原备注\n物料类别：芯片");
    expect(correction().textContent).toContain("物料类别：模组");
    runtime.mutations.updateDocument.mockImplementation(async payload => applyCorrection(payload));
    await click("确认修改供应商", correction());
    expect(runtime.mutations.updateDocument).toHaveBeenCalledTimes(1);
    const payload = runtime.mutations.updateDocument.mock.calls[0][0];
    expect(Object.keys(payload).sort()).toEqual(["expectedRevision", "id", "reason", "requestId", "rows"]);
    expect(payload.expectedRevision).toBe("a".repeat(64));
    expect(payload.rows.map((row: any) => [row.id, row.revision])).toEqual([[1, 2], [2, 2], [3, 2], [4, 2]]);
    expect(payload.rows.map((row: any) => row.note)).toEqual(["原备注\n物料类别：芯片", "物料类别：线材", "物料类别：天线", "物料类别：模组"]);
    payload.rows.forEach((row: any) => expect(Object.keys(row).sort()).toEqual(["id", "note", "revision", "supplierName"]));
    const result = applyCorrection(payload).document;
    expect(result.packageTotalCostTaxIncluded).toBe("2700.00");
    expect(result.costs).toEqual(original.costs);
    expect(result.attachments).toEqual(original.attachments);
    expect(runtime.documents[0]).toEqual(original);
    expect(correction()).toBeNull();
    expect(paymentModal().textContent).toContain("合成真实企业");
    expect(paymentModal().textContent).toContain("付款记录");
    expect(button("确认登记", paymentModal())).toBeTruthy();
    expect(runtime.mutations.recordDocumentPayment).not.toHaveBeenCalled();
    expect(runtime.mutations.create).not.toHaveBeenCalled();
    expect(runtime.mutations.receiveDocument).not.toHaveBeenCalled();
    await click("确认登记", paymentModal());
    expect(runtime.mutations.recordDocumentPayment.mock.calls[0][0]).toMatchObject({ id: 1, expectedRevision: "b".repeat(64), amount: "2800.00" });
    expect(runtime.refetches['listDocuments:{"status":"all"}']).toHaveBeenCalled();
  });
  it("单一供应商且已有付款也可改名，必须确认历史金额/ID/RK归属，旧企业名只标原供应商字段", async () => {
    await prepareCorrection({ paid: true, multiple: false });
    runtime.mutations.updateDocument.mockImplementation(async payload => applyCorrection(payload));
    const originalRows = Array.from(paymentModal().querySelectorAll(".crm-table tbody tr")).map(row => row.textContent);
    expect(correction().textContent).toContain("每笔付款金额、ID及原RK归属不变");
    await click("返回修改", correction());
    await check("确认已有付款记录不变");
    await click("预览供应商修改", correction());
    expect(correction().textContent).toContain("请确认已有付款记录");
    await check("确认已有付款记录不变");
    await click("预览供应商修改", correction());
    await click("确认修改供应商", correction());
    const payload = runtime.mutations.updateDocument.mock.calls[0][0];
    expect(payload.rows[0].note).toBe("原供应商字段：合成供应商");
    expect(Array.from(paymentModal().querySelectorAll(".crm-table tbody tr")).map(row => row.textContent)).toEqual(originalRows);
    expect(paymentModal().textContent).toContain("¥1,000.00");
    expect(runtime.mutations.recordDocumentPayment).not.toHaveBeenCalled();
    expect(runtime.mutations.voidPayment).not.toHaveBeenCalled();
    await click("作废", paymentModal());
    const textarea = host.querySelector('[aria-label="作废付款记录"] textarea')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "合成测试原因"); textarea.dispatchEvent(new Event("input", { bubbles: true })); });
    await click("确认作废", host.querySelector('[aria-label="作废付款记录"]')!);
    expect(runtime.mutations.voidPayment.mock.calls[0][0].paymentId).toBe(10);
  });
  it("备注超限阻止预览且不截断，不发起事务", async () => {
    runtime.documents = [categoryDocument()]; runtime.documents[0].items[1].note = "字".repeat(500);
    await render(); historyRead().mockResolvedValue({ entries: [] }); await menu("登记付款");
    await click("修改供应商", paymentModal()); await fill("真实供应商名称", "合成真实企业"); await check("确认本单实际同一供应商");
    await click("预览供应商修改", correction());
    expect(correction().textContent).toContain("RK-2 保留旧供应商字段后备注超过500字");
    expect(runtime.documents[0].items[1].note).toHaveLength(500);
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
  });
  it("混合单的作废成员也以精确id/revision提交，但不改该成员供应商和备注", async () => {
    runtime.documents = [categoryDocument()]; runtime.documents[0].items[3].status = "cancelled";
    await render(); historyRead().mockResolvedValue({ entries: [] }); await menu("登记付款");
    await click("修改供应商", paymentModal()); await fill("真实供应商名称", "合成真实企业"); await check("确认本单实际同一供应商"); await click("预览供应商修改", correction());
    runtime.mutations.updateDocument.mockImplementation(async payload => applyCorrection(payload));
    await click("确认修改供应商", correction());
    expect(runtime.mutations.updateDocument.mock.calls[0][0].rows[3]).toEqual({ id: 4, revision: 2 });
    expect(button("确认登记", paymentModal())).toBeTruthy();
  });
  it("付款加载失败不能登记或改供应商，重试完整资料后才恢复", async () => {
    await render(); historyRead().mockRejectedValue(new Error("synthetic history failed"));
    await menu("登记付款");
    expect(paymentModal().textContent).toContain("付款资料加载失败");
    expect(button("修改供应商", paymentModal())).toBeUndefined();
    expect(button("确认登记", paymentModal())).toBeUndefined();
    historyRead().mockResolvedValue({ entries: [] });
    await click("重新加载付款资料", paymentModal());
    expect(button("修改供应商", paymentModal())).toBeTruthy();
    expect(button("确认登记", paymentModal())).toBeTruthy();
  });
  it("付款资料缺少entries不视为空历史，不允许供应商修改", async () => {
    await render(); historyRead().mockResolvedValue({}); await menu("登记付款");
    expect(paymentModal().textContent).toContain("付款记录返回不完整");
    expect(button("修改供应商", paymentModal())).toBeUndefined();
  });
  it("忙碌和未知结果冻结输入/弹窗及payload UUID，只重试原对象；成功使用服务端新版本", async () => {
    await prepareCorrection();
    const pending = deferred<any>(); runtime.mutations.updateDocument.mockImplementationOnce(() => pending.promise);
    await click("确认修改供应商", correction());
    const payload = runtime.mutations.updateDocument.mock.calls[0][0];
    expect(correction().querySelector<HTMLInputElement>('[aria-label="真实供应商名称"]')!.disabled).toBe(true);
    expect(button("关闭", paymentModal()).disabled).toBe(true);
    await act(async () => paymentModal().parentElement!.click());
    expect(correction()).toBeTruthy();
    await act(async () => pending.reject(new Error("NetworkError")));
    expect(correction().textContent).toContain("原请求已冻结");
    expect(button("关闭", paymentModal()).disabled).toBe(true);
    runtime.documents[0].documentRevision = "c".repeat(64);
    runtime.mutations.updateDocument.mockImplementationOnce(async () => ({ ...applyCorrection(payload), replayed: true }));
    await click("重试原校正", correction());
    const retry = runtime.mutations.updateDocument.mock.calls[1][0];
    expect(retry).toBe(payload);
    expect(retry.requestId).toBe(payload.requestId);
    expect(retry.expectedRevision).toBe("a".repeat(64));
    expect(runtime.notices).toContain("原供应商修改已确认，未重复修改");
    expect(button("确认登记", paymentModal())).toBeTruthy();
  });
  it("版本冲突不自动重算请求，明确关闭重开，重新加载后才能生成新请求", async () => {
    await prepareCorrection();
    runtime.mutations.updateDocument.mockRejectedValueOnce(Object.assign(new Error("物料版本已变化"), { data: { code: "CONFLICT" } }));
    await click("确认修改供应商", correction());
    const first = runtime.mutations.updateDocument.mock.calls[0][0];
    expect(correction().textContent).toContain("请关闭后重新打开核对");
    expect(button("重试原校正", correction())).toBeUndefined();
    expect(button("确认登记", paymentModal())).toBeUndefined();
    await click("关闭", paymentModal());
    runtime.documents[0].documentRevision = "c".repeat(64);
    runtime.documents[0].items.forEach((row: any) => { row.revision = 3; });
    await menu("登记付款"); await click("修改供应商", paymentModal()); await fill("真实供应商名称", "合成重核企业"); await check("确认本单实际同一供应商"); await click("预览供应商修改", correction());
    runtime.mutations.updateDocument.mockImplementationOnce(async payload => applyCorrection(payload));
    await click("确认修改供应商", correction());
    const second = runtime.mutations.updateDocument.mock.calls[1][0];
    expect(second.expectedRevision).toBe("c".repeat(64));
    expect(second.rows.every((row: any) => row.revision === 3)).toBe(true);
    expect(second.requestId).not.toBe(first.requestId);
  });
  it("身份切换后旧校正迟到结果不覆盖新scope付款单，不刷新旧scope或显示旧成功消息", async () => {
    await prepareCorrection();
    const pending = deferred<any>(); runtime.mutations.updateDocument.mockImplementationOnce(() => pending.promise);
    await click("确认修改供应商", correction());
    const oldPayload = runtime.mutations.updateDocument.mock.calls[0][0];
    const oldResult = applyCorrection(oldPayload);
    runtime.scope = "synthetic-other-account"; runtime.activeScope = runtime.scope; runtime.authVersion = "auth-2";
    runtime.documents = [logicalDoc()]; await render();
    expect(paymentModal()).toBeNull();
    await menu("登记付款");
    expect(paymentModal().textContent).toContain("合成供应商");
    await act(async () => pending.resolve(oldResult));
    expect(paymentModal().textContent).not.toContain("合成真实企业");
    expect(runtime.notices).not.toContain("供应商已修改，金额及付款记录保持不变");
    expect(runtime.refetches['listDocuments:{"status":"all"}']).not.toHaveBeenCalled();
  });
  it("付款记录加载中身份复核变化时，旧加载不能恢复付款或修改入口", async () => {
    await render(); const pending = deferred<any>(); historyRead().mockImplementation(() => pending.promise);
    await menu("登记付款");
    expect(paymentModal().textContent).toContain("付款记录加载中");
    runtime.verified = false; await render();
    await act(async () => pending.resolve({ entries: [] }));
    expect(paymentModal()).toBeNull();
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
    expect(runtime.mutations.recordDocumentPayment).not.toHaveBeenCalled();
  });
  it("未知原请求在身份变化后不能于新scope重放；新scope无迟到错误提示", async () => {
    await prepareCorrection(); runtime.mutations.updateDocument.mockRejectedValueOnce(new Error("NetworkError"));
    await click("确认修改供应商", correction());
    expect(button("重试原校正", correction())).toBeTruthy();
    runtime.authVersion = "auth-new"; await render();
    expect(paymentModal()).toBeNull();
    await menu("登记付款");
    expect(button("重试原校正", paymentModal())).toBeUndefined();
    expect(runtime.mutations.updateDocument).toHaveBeenCalledTimes(1);
  });
});

describe("供应商修改严格版本与身份门禁", () => {
  it("缺失单据版本不加载为可写付款弹窗", async () => {
    delete runtime.documents[0].documentRevision;
    await render(); await menu("登记付款");
    expect(paymentModal().textContent).toContain("完整单据成员或版本不可用");
    expect(button("修改供应商", paymentModal())).toBeUndefined();
    expect(button("确认登记", paymentModal())).toBeUndefined();
  });
  it("付款历史读取期间某成员版本变化，不能在旧版本上继续校正或付款", async () => {
    await render(); historyRead().mockImplementation(async ({ id }) => ({ order: { id, revision: 99 }, entries: [] }));
    await menu("登记付款");
    expect(paymentModal().textContent).toContain("单据版本已变化");
    expect(button("修改供应商", paymentModal())).toBeUndefined();
    expect(button("确认登记", paymentModal())).toBeUndefined();
  });
  it("预览后业务scope即时改变，即使尚未重render也不发送校正", async () => {
    await prepareCorrection(); runtime.activeScope = "synthetic-external-scope";
    await click("确认修改供应商", correction());
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
    expect(runtime.mutations.recordDocumentPayment).not.toHaveBeenCalled();
  });
  it("校正响应缺失完整成员时视为结果不明，只能用冻结原对象重试", async () => {
    await prepareCorrection();
    runtime.mutations.updateDocument.mockImplementationOnce(async payload => {
      const result = applyCorrection(payload); result.document.items = result.document.items.slice(0, 1); return result;
    });
    await click("确认修改供应商", correction());
    const payload = runtime.mutations.updateDocument.mock.calls[0][0];
    expect(Object.isFrozen(payload)).toBe(true);
    expect(Object.isFrozen(payload.rows)).toBe(true);
    expect(payload.rows.every((row: any) => Object.isFrozen(row))).toBe(true);
    expect(button("重试原校正", correction())).toBeTruthy();
    expect(button("确认登记", paymentModal())).toBeUndefined();
    runtime.mutations.updateDocument.mockImplementationOnce(async () => ({ ...applyCorrection(payload), replayed: true }));
    await click("重试原校正", correction());
    expect(runtime.mutations.updateDocument.mock.calls[1][0]).toBe(payload);
    expect(button("确认登记", paymentModal())).toBeTruthy();
  });
});

function singleHistoricalDocument() {
  const doc = logicalDoc([{ ...member(1, null), paymentTracked: false }]);
  return { ...doc, paymentTracked: false };
}
// Invoke a captured real React handler to exercise the function's ref fence, not only disabled DOM buttons.
function capturedClick(node: HTMLButtonElement) {
  const key = Object.keys(node).find(value => value.startsWith("__reactProps$"))!;
  return (node as any)[key].onClick as () => unknown;
}
async function fillVoidReason() {
  const textarea = host.querySelector<HTMLTextAreaElement>('[aria-label="作废付款记录"] textarea')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "合成作废原因"); textarea.dispatchEvent(new Event("input", { bubbles: true })); });
}
describe("付款写入统一互斥及作废目标身份fencing", () => {
  it("确认未付款在途时，函数层拦截更名、付款和作废；结束后恢复修改入口", async () => {
    runtime.documents = [singleHistoricalDocument()]; await render(); await menu("登记付款");
    const rename = capturedClick(button("修改供应商", paymentModal()));
    const pay = capturedClick(button("确认登记", paymentModal()));
    const voidEntry = capturedClick(button("作废", paymentModal()));
    const pending = deferred<any>(); runtime.mutations.markPaymentUnpaid.mockImplementationOnce(() => pending.promise);
    await click("确认当前未付款", paymentModal());
    await act(async () => { rename(); pay(); voidEntry(); await wait(); });
    expect(correction()).toBeNull();
    expect(host.querySelector('[aria-label="作废付款记录"]')).toBeNull();
    expect(button("修改供应商", paymentModal()).disabled).toBe(true);
    expect(runtime.mutations.markPaymentUnpaid).toHaveBeenCalledTimes(1);
    expect(runtime.mutations.recordDocumentPayment).not.toHaveBeenCalled();
    expect(runtime.mutations.voidPayment).not.toHaveBeenCalled();
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
    await act(async () => pending.resolve({ success: true }));
    expect(button("修改供应商", paymentModal()).disabled).toBe(false);
    await click("修改供应商", paymentModal()); expect(correction()).toBeTruthy();
  });
  it("付款作废在途时，原确认不可关闭/改原因，函数层拦截更名、付款和确认未付", async () => {
    runtime.documents = [singleHistoricalDocument()]; await render(); await menu("登记付款");
    const rename = capturedClick(button("修改供应商", paymentModal()));
    const pay = capturedClick(button("确认登记", paymentModal()));
    const mark = capturedClick(button("确认当前未付款", paymentModal()));
    await click("作废", paymentModal()); await fillVoidReason();
    const pending = deferred<any>(); runtime.mutations.voidPayment.mockImplementationOnce(() => pending.promise);
    await click("确认作废", host.querySelector('[aria-label="作废付款记录"]')!);
    await act(async () => { rename(); pay(); mark(); await wait(); });
    const modal = host.querySelector<HTMLElement>('[aria-label="作废付款记录"]')!;
    expect(correction()).toBeNull();
    expect(modal.querySelector<HTMLTextAreaElement>("textarea")!.disabled).toBe(true);
    expect(button("取消", modal).disabled).toBe(true);
    await act(async () => modal.parentElement!.click()); expect(host.querySelector('[aria-label="作废付款记录"]')).toBeTruthy();
    expect(runtime.mutations.voidPayment).toHaveBeenCalledTimes(1);
    expect(runtime.mutations.markPaymentUnpaid).not.toHaveBeenCalled();
    expect(runtime.mutations.recordDocumentPayment).not.toHaveBeenCalled();
    expect(runtime.mutations.updateDocument).not.toHaveBeenCalled();
    await act(async () => pending.resolve({ success: true }));
    expect(host.querySelector('[aria-label="作废付款记录"]')).toBeNull();
    expect(runtime.notices).toContain("付款记录已作废");
  });
  it("供应商修改打开即同步锁定mark/void旧handler，提交在途仍互斥", async () => {
    runtime.documents = [singleHistoricalDocument()]; await render(); await menu("登记付款");
    const mark = capturedClick(button("确认当前未付款", paymentModal()));
    const voidEntry = capturedClick(button("作废", paymentModal()));
    await click("修改供应商", paymentModal());
    await act(async () => { mark(); voidEntry(); await wait(); });
    expect(host.querySelector('[aria-label="作废付款记录"]')).toBeNull();
    expect(runtime.mutations.markPaymentUnpaid).not.toHaveBeenCalled();
    await fill("真实供应商名称", "合成更名企业"); await check("确认本单实际同一供应商"); await check("确认已有付款记录不变"); await click("预览供应商修改", correction());
    const pending = deferred<any>(); runtime.mutations.updateDocument.mockImplementationOnce(() => pending.promise);
    await click("确认修改供应商", correction());
    await act(async () => { mark(); voidEntry(); await wait(); });
    expect(runtime.mutations.markPaymentUnpaid).not.toHaveBeenCalled();
    expect(runtime.mutations.voidPayment).not.toHaveBeenCalled();
    const payload = runtime.mutations.updateDocument.mock.calls[0][0];
    await act(async () => pending.resolve(applyCorrection(payload)));
    expect(paymentModal().textContent).toContain("合成更名企业");
  });
  it("身份切换立即清空作废目标/原因；已捕获旧提交handler不能作废新scope同ID付款", async () => {
    await render(); await menu("登记付款"); await click("作废", paymentModal()); await fillVoidReason();
    const staleSubmit = capturedClick(button("确认作废", host.querySelector('[aria-label="作废付款记录"]')!));
    runtime.scope = "synthetic-new-scope"; runtime.activeScope = runtime.scope; await render();
    expect(host.querySelector('[aria-label="作废付款记录"]')).toBeNull();
    await menu("登记付款"); await act(async () => { staleSubmit(); await wait(); });
    expect(runtime.mutations.voidPayment).not.toHaveBeenCalled();
    await click("作废", paymentModal());
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="作废付款记录"] textarea')!.value).toBe("");
  });
  it.each([
    { kind: "mark", reject: false }, { kind: "mark", reject: true },
    { kind: "void", reject: false }, { kind: "void", reject: true },
  ])("$kind迟到响应reject=$reject不刷新/覆盖新scope或显示旧消息", async ({ kind, reject }) => {
    runtime.documents = [singleHistoricalDocument()]; await render(); await menu("登记付款");
    const pending = deferred<any>();
    if (kind === "mark") {
      runtime.mutations.markPaymentUnpaid.mockImplementationOnce(() => pending.promise);
      await click("确认当前未付款", paymentModal());
    } else {
      await click("作废", paymentModal()); await fillVoidReason();
      runtime.mutations.voidPayment.mockImplementationOnce(() => pending.promise);
      await click("确认作废", host.querySelector('[aria-label="作废付款记录"]')!);
    }
    runtime.scope = "synthetic-second-scope"; runtime.activeScope = runtime.scope; runtime.authVersion = "new-auth"; await render();
    expect(host.querySelector('[aria-label="作废付款记录"]')).toBeNull();
    await menu("登记付款");
    await act(async () => { if (reject) pending.reject(new Error("synthetic-old-write-error")); else pending.resolve({ success: true }); await wait(); });
    expect(paymentModal()).toBeTruthy();
    expect(runtime.refetches['listDocuments:{"status":"all"}']).not.toHaveBeenCalled();
    expect(runtime.notices).not.toContain("付款记录已作废");
    expect(runtime.notices).not.toContain("已确认当前未付款");
    expect(runtime.notices).not.toContain("synthetic-old-write-error");
    expect(button("修改供应商", paymentModal()).disabled).toBe(false);
  });
});
