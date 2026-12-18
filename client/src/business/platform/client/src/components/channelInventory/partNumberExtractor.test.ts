import { describe, expect, it } from "vitest";
import {
  detectPartNumberColumnFromGrid,
  extractInventoryPartCandidate,
  isLikelyNumericMpnToken,
  isLikelyPartNumberToken,
} from "./partNumberExtractor";

describe("channelInventory partNumberExtractor", () => {
  it("leaves clean single part numbers and slash package suffixes untouched", () => {
    for (const raw of [
      "STM32F103C8T6",
      "AMS1117-3.3",
      "LM358/SO",
      "74438356015",
      "P1",
      "ABC",
    ]) {
      expect(extractInventoryPartCandidate(raw)).toEqual({
        partNumber: raw,
        alternatePartNumbers: [],
        extracted: false,
      });
    }
  });

  it("extracts real MPNs from mixed Chinese descriptions while filtering packages, specs, generic words, and LCSC C-codes", () => {
    expect(
      extractInventoryPartCandidate(
        "双向瞬态抑制二极管(TVS) SMCJ75CA 晶导微电子"
      )
    ).toMatchObject({
      partNumber: "SMCJ75CA",
      brandHint: "晶导微电子",
      extracted: true,
    });

    expect(
      extractInventoryPartCandidate(
        "贴片电容 0402 100nF 16V X7R C438224 GRM155R71C104KA88D 村田"
      )
    ).toMatchObject({
      partNumber: "GRM155R71C104KA88D",
      brandHint: "村田",
      extracted: true,
    });

    expect(
      extractInventoryPartCandidate("原装现货 STM32F103C8T6 LQFP-48 MCU ST")
    ).toMatchObject({
      partNumber: "STM32F103C8T6",
      brandHint: "ST",
      extracted: true,
    });
  });

  it("splits comma-brand cells and slash multi-MPN cells accurately", () => {
    expect(extractInventoryPartCandidate("20TQC47MYF,SANYO")).toEqual({
      partNumber: "20TQC47MYF",
      alternatePartNumbers: [],
      brandHint: "SANYO",
      extracted: true,
    });

    expect(
      extractInventoryPartCandidate("W25Q256FVEIG/W25Q256JVEIQ")
    ).toEqual({
      partNumber: "W25Q256FVEIG",
      alternatePartNumbers: ["W25Q256JVEIQ"],
      extracted: true,
    });
  });

  it("filters out non-MPN tokens and numeric false positives", () => {
    for (const token of [
      "0402",
      "QFN-32",
      "SOP-8",
      "100nF",
      "16V",
      "4.7k",
      "25MHz",
      "X7R",
      "TVS",
      "ESD",
      "ROHS",
      "U1",
      "R1-R10",
      "C438224",
      "ONE",
    ]) {
      expect(isLikelyPartNumberToken(token)).toBe(false);
    }
    expect(isLikelyNumericMpnToken("74438356015")).toBe(true);
    expect(isLikelyNumericMpnToken("13800138000")).toBe(false);
    expect(isLikelyNumericMpnToken("20261218")).toBe(false);
    expect(isLikelyNumericMpnToken("1000000")).toBe(false);
  });

  it("detects unmapped description columns containing real MPNs while skipping ERP codes and non-MPN columns", () => {
    const descGrid = [
      ["ERP内码", "物料描述", "品牌", "数量"],
      ["1036HL52G301", "贴片TVS二极管 SMCJ75CA 晶导微电子", "晶导", "5000"],
      ["1036HL52G302", "贴片电容 0402 100nF GRM155R71C104KA88D", "村田", "10000"],
      ["1036HL52G303", "原装现货 STM32F103C8T6 LQFP-48", "ST", "200"],
      ["1036HL52G304", "稳压芯片 AMS1117-3.3 SOT-223", "AMS", "1200"],
    ];
    expect(
      detectPartNumberColumnFromGrid(descGrid, new Set([2, 3]))
    ).toBe(1);

    const unrecognizedGrid = [
      ["自定义物料", "自定义厂牌", "币种"],
      ["ONE", "TI", "CNY"],
    ];
    expect(
      detectPartNumberColumnFromGrid(unrecognizedGrid, new Set([2]))
    ).toBe(-1);
  });
});
