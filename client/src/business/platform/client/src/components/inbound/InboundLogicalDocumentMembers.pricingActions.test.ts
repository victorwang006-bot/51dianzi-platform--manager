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
    const onSaveNote = vi.fn().mockResolvedValue(undefined);
    const onSaveLocation = vi.fn().mockResolvedValue(undefined);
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
          note: "原厂整盘",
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
          note: "",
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
          note: "已作废行",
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
          modalMode: true,
          inboundDateText: "2026-12-14",
          costTotalText: "¥13,559.69",
          onSavePlannedSalePrice,
          onSaveNote,
          onSaveLocation,
          onEditMember,
          onDeleteMember,
        }),
      );
    });

    // 表头包含 明细号、拟定价（元）、备注（位于库房位置与状态之间）、操作
    const headers = Array.from(host.querySelectorAll("thead th")).map(th => th.textContent?.trim());
    expect(headers).toContain("序号");
    expect(headers).toContain("拟定价");
    expect(headers).toContain("备注");
    expect(headers).toContain("操作");
    expect(headers.indexOf("备注")).toBe(headers.indexOf("库房位置") + 1);
    expect(headers.indexOf("状态")).toBe(headers.indexOf("备注") + 1);
    expect(host.textContent).toContain("¥13,559.69");
    expect(host.textContent).toContain("2026-12-14");
    expect(host.textContent).not.toContain("点击录入");

    // 默认隐藏已删除行（仅显示 2 条活跃物料），但有「已删 1 条」切换入口
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(host.textContent).toContain("已删 1 条");

    // 筛选框不再提示 RK
    const filterInput = host.querySelector<HTMLInputElement>('input[aria-label="筛选本单物料"]');
    expect(filterInput?.placeholder).toBe("筛选料号 / 品牌");
    expect(filterInput?.placeholder).not.toContain("RK");

    // 计划/实到单元格带防溢出裁剪与悬停完整文本
    const qtyCell = host.querySelector<HTMLTableCellElement>("td.i2-members-qty-cell");
    expect(qtyCell?.title).toBe("100 / 100");

    // 方案 A：首列显示本单连续序号（1, 2...），悬停与点击复制底层完整子单号
    const rkBtn = host.querySelector<HTMLButtonElement>('button[aria-label="复制单号 RK202612140029"]');
    expect(rkBtn?.textContent).toBe("1");
    expect(rkBtn?.title).toContain("RK202612140029");
    const rkBtn2 = host.querySelector<HTMLButtonElement>('button[aria-label="复制单号 RK202612140030"]');
    expect(rkBtn2?.textContent).toBe("2");
    expect(rkBtn2?.title).toContain("RK202612140030");

    // 方案 4A：长料号包含 title 完整原文与复制按钮
    const partSpan = host.querySelector<HTMLSpanElement>(".i2-members-part");
    expect(partSpan?.title).toBe(longPart);
    expect(host.querySelector(`button[aria-label="复制料号 ${longPart}"]`)).not.toBeNull();

    // 打包主行删除禁用，非主行删除可用
    // 多物料打包单主行（第 1 行）同样允许删除（后端自动无损迁移主单与打包总价），非主行亦可用
    const primaryDel = host.querySelector<HTMLButtonElement>('button[aria-label="删除物料 RK202612140029"]');
    const secondaryDel = host.querySelector<HTMLButtonElement>('button[aria-label="删除物料 RK202612140030"]');
    expect(primaryDel?.disabled).toBe(false);
    expect(primaryDel?.title).toContain("迁移至下一条有效物料");
    expect(secondaryDel?.disabled).toBe(false);
    await act(async () => primaryDel!.click());
    expect(onDeleteMember).toHaveBeenCalledWith(doc.items[0], doc);
    await act(async () => secondaryDel!.click());
    expect(onDeleteMember).toHaveBeenCalledWith(doc.items[1], doc);

    // 点击编辑回调
    const editBtn = host.querySelector<HTMLButtonElement>('button[aria-label="编辑物料 RK202612140030"]');
    await act(async () => editBtn!.click());
    expect(onEditMember).toHaveBeenCalledWith(doc.items[1], doc);

    // 拟定价常驻直接输入：第 1 行输入后回车自动保存，并自动将光标跳到第 2 行拟定价输入框（且不触发重复保存）
    const priceInput1 = host.querySelector<HTMLInputElement>('input[aria-label="拟定价 RK202612140029"]');
    const priceInput2 = host.querySelector<HTMLInputElement>('input[aria-label="拟定价 RK202612140030"]');
    expect(priceInput1?.value).toBe("15.5");
    expect(priceInput2?.value).toBe("");
    expect(priceInput2?.placeholder).toBe("输入价格");
    priceInput1!.focus();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(priceInput1, "18.25");
      priceInput1!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      priceInput1!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSavePlannedSalePrice).toHaveBeenCalledTimes(1);
    expect(onSavePlannedSalePrice).toHaveBeenCalledWith(doc.items[0], 18.25);
    expect(document.activeElement).toBe(priceInput2);

    // 第 2 行输入非法拟定价时红框标记且不触发保存
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(priceInput2, "-5");
      priceInput2!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      priceInput2!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSavePlannedSalePrice).toHaveBeenCalledTimes(1);
    expect(priceInput2?.getAttribute("aria-invalid")).toBe("true");

    // 第 2 行改为合法值后回车保存
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(priceInput2, "28.8");
      priceInput2!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      priceInput2!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSavePlannedSalePrice).toHaveBeenCalledWith(doc.items[1], 28.8);

    // 备注列（方案 3A）常驻行内直接输入：第 1 行回车保存并跳到第 2 行备注输入框
    const noteInput1 = host.querySelector<HTMLInputElement>('input[aria-label="备注 RK202612140029"]');
    const noteInput2 = host.querySelector<HTMLInputElement>('input[aria-label="备注 RK202612140030"]');
    expect(noteInput1?.value).toBe("原厂整盘");
    expect(noteInput2?.placeholder).toBe("填写备注");
    noteInput1!.focus();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(noteInput1, "原厂整盘-优先出货");
      noteInput1!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      noteInput1!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSaveNote).toHaveBeenCalledTimes(1);
    expect(onSaveNote).toHaveBeenCalledWith(doc.items[0], "原厂整盘-优先出货");
    expect(document.activeElement).toBe(noteInput2);

    // 备注列支持 Escape 撤销修改且不向外冒泡
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(noteInput2, "临时内容");
      noteInput2!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const escEvent = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    await act(async () => {
      noteInput2!.dispatchEvent(escEvent);
    });
    expect(escEvent.defaultPrevented).toBe(true);
    expect(noteInput2?.value).toBe("");
    expect(onSaveNote).toHaveBeenCalledTimes(1);

    // 库房位置常驻行内直接输入：第 1 行回车保存并跳到第 2 行库房位置输入框
    const locInput1 = host.querySelector<HTMLInputElement>('input[aria-label="库房位置 RK202612140029"]');
    const locInput2 = host.querySelector<HTMLInputElement>('input[aria-label="库房位置 RK202612140030"]');
    expect(locInput1?.value).toBe("A1");
    expect(locInput2?.value).toBe("A2");
    locInput1!.focus();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(locInput1, "华强北B区");
      locInput1!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      locInput1!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSaveLocation).toHaveBeenCalledTimes(1);
    expect(onSaveLocation).toHaveBeenCalledWith(doc.items[0], "华强北B区");
    expect(document.activeElement).toBe(locInput2);

    // 已入库行清空库房位置时阻止提交并标红，按 Escape 恢复原值
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(locInput2, "   ");
      locInput2!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      locInput2!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSaveLocation).toHaveBeenCalledTimes(1);
    expect(locInput2?.getAttribute("aria-invalid")).toBe("true");
    const locEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    await act(async () => {
      locInput2!.dispatchEvent(locEsc);
    });
    expect(locEsc.defaultPrevented).toBe(true);
    expect(locInput2?.value).toBe("A2");
  });

  it("只读模式（详情弹窗/个人中心）正确展示格式化拟定价与备注原文", async () => {
    const doc = {
      id: 201,
      slipNo: "RK202612140099",
      documentStatus: "received",
      status: "received",
      items: [
        {
          id: 201,
          slipNo: "RK202612140099",
          partNumber: "TPS5430DDAR",
          brand: "TI",
          prodYear: "25+",
          plannedSalePrice: "3.250000",
          qty: 500,
          actualQty: 500,
          location: "B2",
          note: "样品优先留存",
          status: "received",
          supplierName: "科通",
        },
      ],
    };
    await act(async () => {
      root.render(
        createElement(InboundLogicalDocumentMembers, {
          document: doc,
          enabled: true,
          scope: 1,
        }),
      );
    });
    expect(host.querySelectorAll("input")).toHaveLength(0);
    expect(host.textContent).toContain("¥3.25");
    expect(host.textContent).toContain("样品优先留存");
  });

  it("P0+P1：双利润KPI栏实时重算、待定价/多关键词筛选、Tab跳行、以及批量删除与一键打包归并回调", async () => {
    const onSavePlannedSalePrice = vi.fn().mockResolvedValue(undefined);
    const onBatchDeleteMembers = vi.fn();
    const onBundleMembers = vi.fn();
    const doc = {
      id: 301,
      slipNo: "RK202612160101",
      documentStatus: "received",
      status: "received",
      packagePoolId: 88,
      documentCostTotal: "10000.00",
      items: [
        {
          id: 301,
          slipNo: "RK202612160101",
          partNumber: "STM32H743",
          brand: "ST",
          prodYear: "25+",
          plannedSalePrice: "100.000000",
          qty: 100,
          actualQty: 100,
          shippedQty: 60,
          shippedRevenue: "7200.00",
          reservedQty: 10,
          location: "A1",
          note: "高价值MCU",
          status: "received",
          supplierName: "华强芯",
          packagePoolId: 88,
          packagePrimaryInboundOrderId: 301,
          isPackagePrimaryRow: true,
        },
        {
          id: 302,
          slipNo: "RK202612160102",
          partNumber: "RC0402FR-0710KL",
          brand: "YAGEO",
          prodYear: "25+",
          plannedSalePrice: null,
          qty: 50000,
          actualQty: 50000,
          shippedQty: 0,
          shippedRevenue: "0.00",
          reservedQty: 0,
          location: "B1",
          note: "阻容感",
          status: "received",
          supplierName: "华强芯",
          packagePoolId: 88,
          packagePrimaryInboundOrderId: 301,
          isPackagePrimaryRow: false,
        },
        {
          id: 303,
          slipNo: "RK202612160103",
          partNumber: "CL10B104KB8NNNC-0603",
          brand: "SAMSUNG",
          prodYear: "25+",
          plannedSalePrice: null,
          qty: 20000,
          actualQty: 20000,
          shippedQty: 0,
          shippedRevenue: "0.00",
          reservedQty: 0,
          location: "B2",
          note: "阻容感",
          status: "received",
          supplierName: "华强芯",
          packagePoolId: 88,
          packagePrimaryInboundOrderId: 301,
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
          modalMode: true,
          inboundDateText: "2026-12-16",
          costTotalText: "¥10,000.00",
          onSavePlannedSalePrice,
          onBatchDeleteMembers,
          onBundleMembers,
        }),
      );
    });

    // 1. 顶部双利润 KPI 栏展示真实已出货与回本率（7200 / 10000 = 72%）、综合预期利润（7200 + 40*100 - 10000 = +1200）
    const profitBar = host.querySelector('[aria-label="本单真实与预期利润看板"]');
    expect(profitBar).not.toBeNull();
    expect(profitBar?.textContent).toContain("7,200.00");
    expect(profitBar?.textContent).toContain("72%");
    expect(profitBar?.textContent).toContain("+¥1,200.00");
    expect(profitBar?.textContent).toContain("1 / 3");
    expect(profitBar?.textContent).not.toContain("回车/Tab");
    expect(profitBar?.textContent).not.toContain("删/并物料不变");

    // 2. 在第 2 行实时输入拟定价 0.01（50000 * 0.01 = 500），无需保存即刻重算预期利润 -> +1700.00
    const priceInput2 = host.querySelector<HTMLInputElement>('input[aria-label="拟定价 RK202612160102"]');
    const priceInput3 = host.querySelector<HTMLInputElement>('input[aria-label="拟定价 RK202612160103"]');
    priceInput2!.focus();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(priceInput2, "0.01");
      priceInput2!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(profitBar?.textContent).toContain("+¥1,700.00");

    // 3. Tab 连续跳行并保存第 2 行，光标落到第 3 行
    await act(async () => {
      priceInput2!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    });
    expect(onSavePlannedSalePrice).toHaveBeenCalledWith(doc.items[1], 0.01);
    expect(document.activeElement).toBe(priceInput3);

    // 4. 多关键词筛选（0402,0603）仅命中 2 条阻容感
    const filterInput = host.querySelector<HTMLInputElement>('input[aria-label="筛选本单物料"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(filterInput, "0402,0603");
      filterInput!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2);

    // 5. 全选当前筛选（2 条低值物料）-> 触发「一键打包归并」与「批量删除」
    const selectAllBtn = Array.from(host.querySelectorAll("button")).find(b => b.textContent?.includes("全选当前筛选"));
    expect(selectAllBtn).toBeTruthy();
    await act(async () => selectAllBtn!.click());

    const batchBar = host.querySelector('[aria-label="低值物料批量操作"]');
    expect(batchBar?.textContent).toContain("已勾选 2 种物料");

    const bundleBtn = Array.from(batchBar!.querySelectorAll("button")).find(b => b.textContent?.includes("一键打包归并"));
    const batchDelBtn = Array.from(batchBar!.querySelectorAll("button")).find(b => b.textContent?.includes("批量删除"));
    expect(bundleBtn?.disabled).toBe(false);
    expect(batchDelBtn?.disabled).toBe(false);

    await act(async () => bundleBtn!.click());
    expect(onBundleMembers).toHaveBeenCalledWith([doc.items[1], doc.items[2]], doc);

    await act(async () => batchDelBtn!.click());
    expect(onBatchDeleteMembers).toHaveBeenCalledWith([doc.items[1], doc.items[2]], doc);

    // 6. 快速筛选「已出货」仅显示 STM32H743
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(filterInput, "");
      filterInput!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const shippedPill = Array.from(host.querySelectorAll(".i2-members-pill")).find(b => b.textContent?.includes("已出货"));
    await act(async () => (shippedPill as HTMLButtonElement).click());
    expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(host.textContent).toContain("STM32H743");
  });
});
