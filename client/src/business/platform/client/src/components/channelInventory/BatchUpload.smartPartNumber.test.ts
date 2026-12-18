/** @vitest-environment jsdom */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { BatchUpload, type CustomerConfirmRows } from "./BatchUpload";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function workbookFile(rows: (string | number)[][], name = "smart-pn.xlsx") {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "首表");
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const file = new File([bytes], name);
  Object.defineProperty(file, "arrayBuffer", {
    configurable: true,
    value: async () => bytes,
  });
  return file;
}

const settle = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 40));
  });
};

const required = <T,>(value: T | null | undefined): T => {
  expect(value).toBeTruthy();
  return value as T;
};

const click = (el: Element) => {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
};

const button = (label: string) =>
  required(
    Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      item => item.textContent?.trim() === label
    )
  );

const select = (ariaLabel: string, value: string) => {
  const el = required(
    document.querySelector<HTMLSelectElement>(`[aria-label="${ariaLabel}"]`)
  );
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value"
    )?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

const metadata = (row: number) => ({
  row,
  logicalRowId: `logical-${row}`,
  sourceRefs: [
    {
      sheetIndex: 0,
      sheetName: "首表",
      rowNumber: row,
      originalRowHash: String(row).padStart(64, "a"),
    },
  ],
  issues: [],
});

describe("BatchUpload BOM-style smart part-number extraction", () => {
  let host: HTMLDivElement;
  let root: Root;
  let generation = 0;
  const create = vi.fn();
  const createCustomer = vi.fn();
  const persistOriginal = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    create.mockResolvedValue({ idempotent: false });
    createCustomer.mockResolvedValue({
      id: 501,
      channelId: 11,
      batchCode: "SMART-501",
      revision: 1,
    });
    persistOriginal.mockImplementation(async (file: File) => {
      const book = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const rows = XLSX.utils.sheet_to_json<unknown[]>(
        book.Sheets[book.SheetNames[0]],
        { header: 1, defval: "" }
      );
      return {
        sessionData: { history: { historyId: 901 }, sourceConfirmed: true },
        rows: rows
          .slice(1)
          .map((_, index) => ({ row: index + 2, metadata: metadata(index + 2) })),
      };
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.replaceChildren();
  });

  const render = () => {
    act(() => {
      root.render(
        React.createElement(BatchUpload, {
          key: ++generation,
          channels: [{ id: 11, name: "客户固定来源", active: true }],
          channelTotal: 1,
          initialChannelId: 11,
          enterpriseId: 31,
          actorUserId: 7,
          fixedSource: true,
          sourceLabel: "客户固定来源",
          customerSourceReady: true,
          storageKeySuffix: "smart-pn",
          skipIssueRows: true,
          onOriginalFilePersist: persistOriginal,
          onCreateCustomerBatch: createCustomer,
          onCreate: create,
          onComplete: vi.fn(),
          onClose: vi.fn(),
          isCurrent: () => true,
          onDirtyChange: vi.fn(),
          onBusyChange: vi.fn(),
          onLoadMoreChannels: vi.fn(),
          loadingMoreChannels: false,
        })
      );
    });
  };

  const upload = async (rows: (string | number)[][]) => {
    const file = workbookFile(rows);
    const inputEl = required(
      document.querySelector<HTMLInputElement>('[aria-label="上传库存表格"]')
    );
    Object.defineProperty(inputEl, "files", {
      value: [file],
      configurable: true,
    });
    await act(async () => {
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 50));
    });
  };

  it("auto-extracts clean MPNs from mixed Chinese descriptions, preserves original text in empty note, and supports restore & brand-hint sync", async () => {
    render();
    await upload([
      ["规格型号", "品牌", "可供数量", "币种"],
      ["双向瞬态抑制二极管(TVS) SMCJ75CA 晶导微电子", "", "5000", "CNY"],
      ["20TQC47MYF,SANYO", "松下原装", "2000", "CNY"],
      ["STM32F103C8T6", "ST", "100", "CNY"],
    ]);

    // Row 2 & Row 3 extracted; Row 4 clean MPN untouched
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第2行型号"]')
      ).value
    ).toBe("SMCJ75CA");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第2行备注"]')
      ).value
    ).toBe("双向瞬态抑制二极管(TVS) SMCJ75CA 晶导微电子");
    // Brand is NEVER guessed silently
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第2行品牌"]')
      ).value
    ).toBe("");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第3行型号"]')
      ).value
    ).toBe("20TQC47MYF");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第3行品牌"]')
      ).value
    ).toBe("松下原装");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第4行型号"]')
      ).value
    ).toBe("STM32F103C8T6");

    // Banner shows 2 extracted rows and 1 empty-brand hint (Row 3 already has brand)
    const banner = required(
      document.querySelector('[data-testid="ci-batch-smart-pn"]')
    );
    expect(banner.textContent).toContain("已从 2 条混写描述中提取料号");

    // Click explicit brand sync -> fills ONLY Row 2, keeps Row 3 existing brand
    click(button("同步填入识别到的品牌（1 条）"));
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第2行品牌"]')
      ).value
    ).toBe("晶导微电子");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第3行品牌"]')
      ).value
    ).toBe("松下原装");

    // Restore single row 3 -> restores raw text & clears auto-filled note
    click(
      required(
        document.querySelector('[aria-label="还原第3行原型号文本"]')
      )
    );
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第3行型号"]')
      ).value
    ).toBe("20TQC47MYF,SANYO");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第3行备注"]')
      ).value
    ).toBe("");

    // Restore all, then reapply all
    click(button("还原原始文本"));
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第2行型号"]')
      ).value
    ).toBe("双向瞬态抑制二极管(TVS) SMCJ75CA 晶导微电子");
    click(button("重新智能识别料号"));
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第2行型号"]')
      ).value
    ).toBe("SMCJ75CA");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第3行型号"]')
      ).value
    ).toBe("20TQC47MYF");

    // Submit imports clean extracted MPNs with original row metadata preserved
    click(button("导入3条"));
    await settle();
    expect(createCustomer).toHaveBeenCalledTimes(1);
    const confirmed = (createCustomer.mock.calls[0][1] as CustomerConfirmRows).confirmedDrafts;
    expect(confirmed.map(item => item.draft.partNumber)).toEqual([
      "SMCJ75CA",
      "20TQC47MYF",
      "STM32F103C8T6",
    ]);
    expect(confirmed[0].draft.brand).toBe("晶导微电子");
    expect(confirmed[0].metadata).toEqual(metadata(2));
  });

  it("auto-detects an unmapped description column containing real MPNs and extracts cleanly", async () => {
    render();
    await upload([
      ["物料描述", "厂牌", "币种"],
      ["贴片电容 0402 100nF 16V GRM155R71C104KA88D", "村田", "CNY"],
      ["原装现货 STM32F103C8T6 LQFP-48", "ST", "CNY"],
    ]);

    expect(
      required(
        document.querySelector<HTMLSelectElement>('[aria-label="表头匹配型号"]')
      ).value
    ).toBe("0");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第2行型号"]')
      ).value
    ).toBe("GRM155R71C104KA88D");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第3行型号"]')
      ).value
    ).toBe("STM32F103C8T6");
  });

  it("does not display the smart extraction banner for pure clean part-number tables and re-extracts when switching mapped column", async () => {
    render();
    await upload([
      ["型号", "品牌", "币种", "详细描述"],
      ["STM32F103C8T6", "ST", "CNY", "双向瞬态抑制二极管 SMCJ75CA"],
    ]);

    expect(document.querySelector('[data-testid="ci-batch-smart-pn"]')).toBeNull();
    select("表头匹配型号", "3");
    expect(
      required(
        document.querySelector<HTMLInputElement>('[aria-label="核对第2行型号"]')
      ).value
    ).toBe("SMCJ75CA");
    expect(
      document.querySelector('[data-testid="ci-batch-smart-pn"]')
    ).not.toBeNull();
  });
});
