// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { InboundLogicalDocumentMembers, formatCompactRk } from "./InboundLogicalDocumentMembers";
import { formatInboundPriceDisplay, formatInboundPricePlain, parsePlannedSalePriceInput } from "../../lib/inboundOrderEditorModel";
import { suggestInboundBulkMapping, validateInboundBulkDraft } from "../../../../shared/inboundBulkImport";

vi.mock("../../../../../../lib/adminNewInformation", async importOriginal => ({
  ...(await importOriginal<any>()),
  useAdminNewInformationContextRows: () => ({
    getRow: () => ({ isNew: false, ref: undefined }),
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("采购入库：拟定价 + 操作列 + 方案3A明细号 + 方案4A长料号省略", () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).React = React;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it("formatCompactRk 按方案 3A 显示 #后4位", () => {
    expect(formatCompactRk("RK202612140029")).toBe("#0029");
    expect(formatCompactRk("RK202612140035")).toBe("#0035");
    expect(formatCompactRk("RK12")).toBe("RK12");
    expect(formatCompactRk("")).toBe("—");
  });

  it("拟定价解析与格式化不区分含税/未税，支持清空与最多6位小数", () => {
    expect(parsePlannedSalePriceInput("")).toEqual({ ok: true, value: null });
    expect(parsePlannedSalePriceInput("12.3456")).toEqual({ ok: true, value: 12.3456 });
    expect(parsePlannedSalePriceInput("-1").ok).toBe(false);
    expect(parsePlannedSalePriceInput("1.1234567").ok).toBe(false);
    expect(formatInboundPriceDisplay("12.5")).toBe("¥12.50");
    expect(formatInboundPriceDisplay("0.1234")).toBe("¥0.1234");
    expect(formatInboundPriceDisplay(null)).toBe("—");
    expect(formatInboundPricePlain("12.500000")).toBe("12.5");
  });

  it("Excel 批量导入支持自动映射与校验拟定价列", () => {
    const mapping = suggestInboundBulkMapping(["料号", "数量", "DC", "采购单价", "预计出货价", "采购员", "供应商", "库房位置"]);
    expect(mapping.plannedSalePrice).toBe(4);
    const { rows, errors } = validateInboundBulkDraft([
      {
        rowKey: "r1",
        sourceRow: 2,
        partNumber: "STM32F103C8T6",
        qty: "100",
        prodYear: "24+",
        unitCost: "8.5",
        plannedSalePrice: "12.8",
        operator: "张三",
        supplierName: "深圳华强电子",
        location: "A1-02",
        brand: "ST",
        supplierContact: "",
        procurementRegion: "",
        note: "",
      },
    ], "received");
    expect(errors).toEqual([]);
    expect(rows[0].plannedSalePrice).toBe(12.8);
  });

  it("展开明细表渲染明细号、长料号省略+复制、行内拟定价快改，以及主行/非主行编辑与删除权限", async () => {
    const onSavePlannedSalePrice = vi.fn().mockResolvedValue(undefined);
    const onEditMember = vi.fn();
    const onDeleteMember = vi.fn();
    const longPart = "STM32H743VIT6-VERY-LONG-SPEC-DESCRIPTION-FOR-ABBREVIATION-TEST-2026";
    const doc = {
      id: 101,
      slipNo: "RK202612140029",
      documentStatus: "received",
      status: "received",
      items: [
        {
          id: 101,
          slipNo: "RK202612140029",
          partNumber: longPart,
          brand: "ST",
          prodYear: "24+",
          plannedSalePrice: "15.500000",
          qty: 100,
          actualQty: 100,
          location: "A1",
          status: "received",
          supplierName: "华强芯",
          packagePoolId: 9,
          packagePrimaryInboundOrderId: 101,
          isPackagePrimaryRow: true,
        },
        {
          id: 102,
          slipNo: "RK202612140030",
          partNumber: "AD8605ARTZ",
          brand: "ADI",
          prodYear: "25+",
          plannedSalePrice: null,
          qty: 200,
          actualQty: 200,
          location: "A2",
          status: "received",
          supplierName: "华强芯",
          packagePoolId: 9,
          packagePrimaryInboundOrderId: 101,
          isPackagePrimaryRow: false,
        },
        {
          id: 103,
          slipNo: "RK202612140031",
          partNumber: "CANCELLED-PART",
          brand: "TI",
          prodYear: "23+",
          plannedSalePrice: null,
          qty: 50,
          actualQty: 50,
          location: "A3",
          status: "cancelled",
          supplierName: "华强芯",
          packagePoolId: 9,
          packagePrimaryInboundOrderId: 101,
          isPackagePrimaryRow: false,
        },
      ],
    };

    await act(async () => {
      root.render(
        createElement(InboundLogicalDocumentMembers, {
          document: doc,
          enabled: true,
          scope: 1,
          onSavePlannedSalePrice,
          onEditMember,
          onDeleteMember,
        }),
      );
    });

    // 表头包含 明细号、拟定价（元）、操作
    const headers = Array.from(host.querySelectorAll("thead th")).map(th => th.textContent?.trim());
    expect(headers).toContain("明细号");
    expect(headers).toContain("拟定价（元）");
    expect(headers).toContain("操作");

    // 默认隐藏已删除行（仅显示 2 条活跃物料），但有「已删 1 条」切换入口
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(host.textContent).toContain("已删 1 条");

    // 方案 3A：明细号显示 #0029 且 title 包含完整 RK
    const rkBtn = host.querySelector<HTMLButtonElement>('button[aria-label="复制单号 RK202612140029"]');
    expect(rkBtn?.textContent).toBe("#0029");
    expect(rkBtn?.title).toContain("RK202612140029");

    // 方案 4A：长料号包含 title 完整原文与复制按钮
    const partSpan = host.querySelector<HTMLSpanElement>(".i2-members-part");
    expect(partSpan?.title).toBe(longPart);
    expect(host.querySelector(`button[aria-label="复制料号 ${longPart}"]`)).not.toBeNull();

    // 打包主行删除禁用，非主行删除可用
    const primaryDel = host.querySelector<HTMLButtonElement>('button[aria-label="删除物料 RK202612140029"]');
    const secondaryDel = host.querySelector<HTMLButtonElement>('button[aria-label="删除物料 RK202612140030"]');
    expect(primaryDel?.disabled).toBe(true);
    expect(secondaryDel?.disabled).toBe(false);
    await act(async () => secondaryDel!.click());
    expect(onDeleteMember).toHaveBeenCalledWith(doc.items[1], doc);

    // 点击编辑回调
    const editBtn = host.querySelector<HTMLButtonElement>('button[aria-label="编辑物料 RK202612140030"]');
    await act(async () => editBtn!.click());
    expect(onEditMember).toHaveBeenCalledWith(doc.items[1], doc);

    // 行内快改拟定价
    const priceBtn = host.querySelector<HTMLButtonElement>('button[aria-label="修改拟定价 RK202612140030"]');
    expect(priceBtn?.textContent).toBe("点击录入");
    await act(async () => priceBtn!.click());
    const input = host.querySelector<HTMLInputElement>('input[aria-label="拟定价 RK202612140030"]');
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "28.8");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSavePlannedSalePrice).toHaveBeenCalledWith(doc.items[1], 28.8);
  });
});
