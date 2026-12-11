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
  notices: [] as string[],
  failUpdate: false,
}));
vi.mock("../../../../BusinessContentFrame", () => ({
  default: ({ children }: any) => children,
}));
vi.mock("../../../../BusinessScope", () => ({
  businessStorageScope: () => "synthetic-account",
  useBusinessScope: () => ({
    frontUser: { id: 7 },
    merchantId: 9,
    staffPrincipal: { status: "ready", frontendUserId: 7 },
    storageScope: "synthetic-account",
    contextVerification: {
      state: runtime.verified ? "verified" : "revalidating",
      identity: "synthetic-account",
      authorizationVersion: "synthetic-auth",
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
    const link = rows[0].querySelector<HTMLButtonElement>('[aria-label="展开物料 RK-1"]')!;
    await act(async () => link.click());
    expect(link.textContent).toBe("收起物料 (6)");
    expect(host.textContent).toContain("供应商：合成供应商");
    const memberHeaders = Array.from(host.querySelectorAll(".i2-members-table th")).map(th => th.textContent);
    expect(memberHeaders).not.toContain("供应商");
    await fill("筛选本单物料", "PN-6");
    expect(host.querySelectorAll(".i2-members-table tbody tr")).toHaveLength(1);
    expect(host.querySelector(".i2-members-table tbody")?.textContent).toContain("PN-6");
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
      host.querySelector<HTMLButtonElement>('[aria-label="展开物料 RK-1"]')!.click();
    });
    expect(host.textContent).toContain("PN-2");
    expect(runtime.refs.has("inbound:2")).toBe(true);
  });
  it("旧RK号链接通过getDocument任一member打开完整包并读取精确附件", async () => {
    window.history.replaceState({}, "", "/inbound?slipNo=RK-2");
    await render();
    expect(runtime.reads.getDocument).toHaveBeenCalledWith(
      { id: 2 },
      { staleTime: 0 }
    );
    expect(
      host.querySelector('[aria-label="入库单详情"]')?.textContent
    ).toContain("PN-2");
    expect(runtime.reads.documents).toHaveBeenCalledWith(
      { id: 2 },
      { staleTime: 0 }
    );
    expect(runtime.reads.documents).toHaveBeenCalledWith(
      { id: 1 },
      { staleTime: 0 }
    );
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
    await fill("到货仓位 RK-2", "B-9");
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
    await fill("批量入库仓位", "中电迪富大厦 A3");
    await click("应用到已选", receiveModal);
    expect(
      receiveModal.querySelector<HTMLInputElement>('[aria-label="到货仓位 RK-1"]')!.value
    ).toBe("OLD-A1");
    expect(
      receiveModal.querySelector<HTMLInputElement>('[aria-label="到货仓位 RK-2"]')!.value
    ).toBe("中电迪富大厦 A3");
    expect(
      receiveModal.querySelector<HTMLInputElement>('[aria-label="到货仓位 RK-3"]')!.value
    ).toBe("中电迪富大厦 A3");
    expect(
      receiveModal.querySelector<HTMLInputElement>('[aria-label="到货仓位 RK-4"]')!.value
    ).toBe("A-4");
    await fill("到货仓位 RK-3", "中电迪富大厦 B2");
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
    await menu("付款记录");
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
    await menu("付款记录");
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
    expect(runtime.mutations.updateDocument).toBeUndefined();
    expect(runtime.notices).toContain("业务身份尚未核验，请稍后重试");
  });
});
