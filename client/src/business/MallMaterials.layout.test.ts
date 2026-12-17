import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  resolve(__dirname, "MallMaterials.css"),
  "utf8"
);

const COL_CLASSES = [
  "mall-col-check",
  "mall-col-model",
  "mall-col-brand",
  "mall-col-pkg",
  "mall-col-dc",
  "mall-col-qty",
  "mall-col-price",
  "mall-col-lead",
  "mall-col-state",
  "mall-col-action",
] as const;

function parsePercentWidths(block: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const name of COL_CLASSES) {
    const match = block.match(new RegExp(`\\.${name}\\s*\\{\\s*width:\\s*([0-9.]+)%`));
    if (match) result[name] = Number(match[1]);
  }
  return result;
}

describe("MallMaterials table responsive fit layout", () => {
  it("keeps desktop min-width <= 980px so 1280px+ screens render without horizontal clipping", () => {
    const match = css.match(/\.mall-main-table\s*\{[^}]*min-width:\s*(\d+)px/);
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBeLessThanOrEqual(980);
  });

  it("assigns proportional percentage widths summing to 100% for both base and wide viewports", () => {
    const wideIndex = css.indexOf("@media (min-width: 1520px)");
    expect(wideIndex).toBeGreaterThan(-1);
    const baseBlock = css.slice(0, wideIndex);
    const wideBlock = css.slice(wideIndex);

    const baseWidths = parsePercentWidths(baseBlock);
    const wideWidths = parsePercentWidths(wideBlock);

    expect(Object.keys(baseWidths)).toHaveLength(COL_CLASSES.length);
    expect(Object.keys(wideWidths)).toHaveLength(COL_CLASSES.length);

    const baseSum = Object.values(baseWidths).reduce((a, b) => a + b, 0);
    const wideSum = Object.values(wideWidths).reduce((a, b) => a + b, 0);
    expect(baseSum).toBeCloseTo(100, 6);
    expect(wideSum).toBeCloseTo(100, 6);
    expect(baseWidths["mall-col-action"]).toBeGreaterThanOrEqual(15);
  });

  it("prevents checkbox cell ellipsis clipping and preserves empty-row styling", () => {
    expect(css).toContain("td:first-child:not(.mall-empty)");
    expect(css).toContain("text-overflow: clip");
    expect(css).toContain('input[type="checkbox"] { margin: 0; }');
  });

  it("tightens action button group spacing without altering font-family or font-size", () => {
    const actionRules = css.slice(css.indexOf(".mall-main-table .mall-action-cell"));
    const endIdx = actionRules.indexOf(".mall-main-table tbody");
    const snippet = endIdx > 0 ? actionRules.slice(0, endIdx) : actionRules;
    expect(snippet).toContain("gap: 8px");
    expect(snippet).not.toMatch(/font-size|font-family/);
  });
});
