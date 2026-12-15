// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const panelState = vi.hoisted(() => ({
  companies: [{ merchantId: 30061, label: "智捷测试公司" }],
  performance: {
    status: "available" as const,
    month: "2026-12",
    page: 1,
    pageSize: 10,
    total: 1,
    orderCount: 1,
    orderAmount: "2600.0000",
    collectedAmount: "2600.0000",
    monthlyBookedAmount: "0.0000",
    items: [
      {
        id: 901,
        orderNumber: "XS20261214-9",
        createdAt: "2026-12-14T10:00:00+08:00",
        customerName: "深圳测试客户",
        primaryPartNumber: "AD9122BCPZ",
        primaryBrand: "ADI",
        itemCount: 1,
        totalQty: 100,
        totalAmount: "2600.0000",
        bankCashPaidAmount: "2600.0000",
        collectionStatus: "collected" as const,
        salesTaxMode: "tax_included" as const,
      },
    ],
    procurementOrderCount: 1,
    procurementOrderAmount: "1500.0000",
    procurementItems: [
      {
        id: 502,
        slipNo: "RK202612140015",
        createdAt: "2026-12-14T09:00:00+08:00",
        supplierName: "深圳原厂供应商",
        partNumber: "AD9122BCPZ",
        brand: "ADI",
        qty: 100,
        totalAmount: "1500.0000",
        extraFeeAmount: "0.0000",
        unitCostBasis: "cny_tax_included" as const,
        paymentStatus: "paid" as const,
        status: "received" as const,
        linkedSalesCount: 1,
        soldQty: 100,
      },
    ],
  },
  commissionPending: true,
  commission: {
    status: "available" as const,
    month: "2026-12",
    page: 1,
    pageSize: 10,
    total: 1,
    orderCount: 1,
    pendingCount: 0,
    estimatedAmount: "120.0000",
    earnedAmount: "120.0000",
    verifiedEstimatedAmount: "120.0000",
    verifiedEarnedAmount: "120.0000",
    procurementOrderCount: 1,
    procurementPendingCount: 0,
    items: [
      {
        id: 901,
        orderNumber: "XS20261214-9",
        createdAt: "2026-12-14T10:00:00+08:00",
        customerName: "深圳测试客户",
        totalAmount: "2600.0000",
        bankCashPaidAmount: "2600.0000",
        monthlyBookedAmount: "0.0000",
        collectionStatus: "collected" as const,
        salesTaxMode: "tax_included" as const,
        commissionStatus: "verified" as const,
        estimatedAmount: "120.0000",
        earnedAmount: "120.0000",
      },
    ],
    procurementItems: [],
  },
  modalCalls: [] as Array<{ merchantId: number; target: any }>,
  inboundDoc: {
    id: 502,
    slipNo: "RK202612140015",
    partNumber: "AD9122BCPZ",
    brand: "ADI",
    qty: 100,
    actualQty: 100,
    status: "received",
    inboundDate: "2026-12-14",
    actualInboundDate: "2026-12-14",
    prodYear: "2026",
    unitCost: "15.0000",
    unitCostBasis: "cny_tax_included",
    unitCostTaxIncluded: "15.0000",
    extraFeeAmount: "0.0000",
    totalAmount: "1500.0000",
    paidAmount: "1500.0000",
    outstandingAmount: "0.0000",
    paymentStatus: "paid",
    paymentCategory: "paid",
    paymentPercentage: 100,
    location: "A-01",
    supplierName: "深圳原厂供应商",
    warehouseAddress: "深圳仓",
    procurementRegion: "华南",
    operator: "采购员甲",
    supplierContact: "张经理",
    packageType: "QFN",
    lotNumber: "LOT2026",
    note: "测试入库单",
    documentKey: null,
  },
  inboundPhotos: [],
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      client: {
        personalCenter: {
          businessCompanies: {
            query: vi.fn(async () => panelState.companies),
          },
          performance: {
            query: vi.fn(async () => panelState.performance),
          },
          commission: {
            query: vi.fn(
              () =>
                new Promise(resolve => {
                  if (!panelState.commissionPending) {
                    resolve(panelState.commission);
                  }
                })
            ),
          },
        },
      },
    }),
  },
}));

vi.mock("@/business/BusinessWorkbenchPage", () => ({
  BusinessProfileOrderDetailModal: ({ merchantId, target, onClose }: any) => {
    panelState.modalCalls.push({ merchantId, target });
    return createElement(
      "div",
      {
        role: "dialog",
        "data-testid": "mock-profile-order-detail-modal",
      },
      createElement(
        "span",
        {},
        `${target.kind}:${target.id}:${target.orderNumber ?? target.slipNo ?? ""}`
      ),
      createElement(
        "button",
        { type: "button", onClick: onClose },
        "关闭单据详情弹窗"
      )
    );
  },
}));

vi.mock("./ProfileCommissionDrawer", () => ({
  ProfileCommissionDrawer: ({ order, procurementOrder }: any) =>
    order || procurementOrder
      ? createElement(
          "div",
          { "data-testid": "mock-commission-drawer" },
          `commission:${order?.orderNumber ?? procurementOrder?.slipNo}`
        )
      : null,
}));

vi.mock("@/business/BusinessScope", () => ({
  businessStorageScope: () => "synthetic-scope",
  useBusinessScope: () => ({
    merchantId: 30061,
    storageScope: "synthetic-scope",
    frontUser: { id: 7 },
    staffPrincipal: { status: "ready", frontendUserId: 7, adminAccountId: 101 },
    contextVerification: {
      state: "verified",
      identity: "synthetic-scope",
      authorizationVersion: "v1",
    },
    onAuthorizationError: vi.fn(),
  }),
}));

vi.mock("@/business/api/business-trpc", () => ({
  trpc: {
    useUtils: () => ({
      inbound: {
        documents: { fetch: vi.fn(async () => []) },
        documentAccess: { fetch: vi.fn(async () => ({ url: "" })) },
      },
    }),
    inbound: {
      getDocument: {
        useQuery: () => ({
          data: panelState.inboundDoc,
          isLoading: false,
          isFetching: false,
          isError: false,
          error: null,
          refetch: vi.fn(),
        }),
      },
      photos: {
        useQuery: () => ({
          data: panelState.inboundPhotos,
          isFetching: false,
        }),
      },
    },
  },
}));

import ProfileBusinessPanel from "./ProfileBusinessPanel";
import { InboundOrderDetailModalById } from "@/business/platform/client/src/pages/InboundManagement";

let root: Root;
let host: HTMLDivElement;

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  panelState.commissionPending = true;
  panelState.modalCalls = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("个人中心业绩明细只读订单/采购详情弹窗", () => {
  it("提成接口尚未返回时，点击销售单号和采购单号仍立即弹出原版只读详情弹窗而非提成抽屉", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(ProfileBusinessPanel, {
            prefix: ["profile-test"],
            isCurrent: () => true,
          })
        )
      );
    });
    await flush();

    const salesBtn = host.querySelector<HTMLButtonElement>(
      'button[aria-label="查看销售订单 XS20261214-9 详情"]'
    );
    expect(salesBtn).not.toBeNull();
    await act(async () => salesBtn!.click());
    await flush();

    expect(
      host.querySelector('[data-testid="mock-profile-order-detail-modal"]')
        ?.textContent
    ).toContain("sales:901:XS20261214-9");
    expect(
      host.querySelector('[data-testid="mock-commission-drawer"]')
    ).toBeNull();

    const closeBtn = [
      ...host.querySelectorAll<HTMLButtonElement>("button"),
    ].find(b => b.textContent === "关闭单据详情弹窗");
    await act(async () => closeBtn!.click());
    await flush();
    expect(
      host.querySelector('[data-testid="mock-profile-order-detail-modal"]')
    ).toBeNull();

    const procBtn = host.querySelector<HTMLButtonElement>(
      'button[aria-label="查看采购入库单 RK202612140015 详情"]'
    );
    expect(procBtn).not.toBeNull();
    await act(async () => procBtn!.click());
    await flush();

    expect(
      host.querySelector('[data-testid="mock-profile-order-detail-modal"]')
        ?.textContent
    ).toContain("procurement:502:RK202612140015");
    expect(
      host.querySelector('[data-testid="mock-commission-drawer"]')
    ).toBeNull();
  });

  it("InboundOrderDetailModalById 以只读查看模式展示入库单详情并隐藏登记付款/确认入库/作废按钮", async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        createElement(InboundOrderDetailModalById, {
          id: 502,
          slipNo: "RK202612140015",
          onClose,
        })
      );
    });
    await flush();

    expect(host.textContent).toContain("入库单详情");
    expect(host.textContent).toContain("RK202612140015");
    expect(host.textContent).toContain("AD9122BCPZ");
    expect(host.textContent).toContain("深圳原厂供应商");
    expect(host.textContent).toContain("只读查看");

    const buttons = [...host.querySelectorAll<HTMLButtonElement>("button")].map(
      b => b.textContent?.trim()
    );
    expect(buttons).not.toContain("登记付款");
    expect(buttons).not.toContain("确认入库");
    expect(buttons).not.toContain("作废");
    expect(buttons).toContain("关闭");

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
