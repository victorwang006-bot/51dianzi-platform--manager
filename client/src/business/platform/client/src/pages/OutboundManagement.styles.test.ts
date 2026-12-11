import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./OutboundManagement.css", import.meta.url), "utf8");
const normalized = css.replace(/\s+/g, " ");
const scope = ".aui-page.erp-ui.sales-order-page";
const mountedMain = `.admin-workspace-shell[data-admin-layout="top-two-level-v1"] > main.admin-workspace-shell__main.admin-unified-content:has(.business-native-content > ${scope}[data-mall-orders-compact="true"])`;
const breadcrumb = `${mountedMain} > nav.admin-workspace-nav__location[data-admin-navigation="current-location"]`;

function fullRule(selector: string) {
  const start = normalized.indexOf(`${selector} {`);
  expect(start, `Missing mall-only selector: ${selector}`).toBeGreaterThanOrEqual(0);
  return normalized.slice(start, normalized.indexOf("}", start) + 1);
}
function rule(selector: string) { return fullRule(`${scope} ${selector}`); }

function shell(marker: string, pageClass = "sales-order-page") {
  return `<div class="admin-workspace-shell" data-admin-layout="top-two-level-v1">
    <header class="admin-workspace-shell__header">工作区导航</header>
    <main class="admin-workspace-shell__main admin-unified-content">
      <nav class="admin-workspace-nav__location" data-admin-navigation="current-location">销售订单 &gt; 商城订单</nav>
      <section data-business-context-verification="verified"><div data-business-context-content><section data-sales-order-workspace data-order-source="mall"><div class="business-native-content">
        <section class="aui-page erp-ui ${pageClass}" ${marker}></section>
      </div></section></div></section>
    </main>
  </div>`;
}

describe("mall list style contract", () => {
  it("constrains all rules to the mall root or its precisely marked ancestor without global selectors", () => {
    const selectors = Array.from(css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:^|})\s*([^{}]+?)\s*\{/gm))
      .flatMap(match => match[1].split(",").map(selector => selector.replace(/\s+/g, " ").trim()));
    expect(selectors.length).toBeGreaterThan(15);
    expect(selectors.every(selector => selector.startsWith(scope) || selector === mountedMain || selector === breadcrumb)).toBe(true);
    expect(css).not.toMatch(/@import|@theme|@layer|!important|crm-sales-orders-page/);
  });

  it("keeps a white rounded filter card only 6px from the list, with no permanent list toolbar", () => {
    expect(rule(".sales-order-filter-card")).toContain("margin: 0 0 6px;");
    expect(rule(".sales-order-filter-card")).toContain("padding: 8px;");
    expect(rule(".sales-order-filter-card")).toContain("border-radius: 8px;");
    expect(rule(".sales-order-filter-card")).toContain("background: #fff;");
    expect(css).not.toContain(".sales-order-list-toolbar");
    expect(rule(".sales-order-information-error")).toContain("margin: 0;");
    expect(rule(".sales-order-information-error")).toContain("padding: 6px 10px;");
  });

  it("hides only the real Dashboard breadcrumb while the mall marker is mounted", () => {
    expect(fullRule(mountedMain)).toContain("padding-top: 8px;");
    expect(fullRule(breadcrumb)).toContain("display: none;");
    const dashboardNavigation = readFileSync(new URL("../../../../../components/admin/AdminWorkspaceNavigation.tsx", import.meta.url), "utf8");
    expect(dashboardNavigation).toContain('className="admin-workspace-nav__location" data-admin-navigation="current-location"');
    const fixture = new JSDOM(shell('data-mall-orders-compact="true"') + shell("") + shell("", "inbound-management-page")).window.document;
    const mallLocation = fixture.querySelector("nav")!;
    expect([...fixture.querySelectorAll(breadcrumb)]).toEqual([mallLocation]);
    expect(fixture.querySelectorAll(`${breadcrumb} ~ header`)).toHaveLength(0);
    expect(fixture.querySelectorAll(".admin-workspace-shell__header")).toHaveLength(3);
    fixture.querySelector("[data-mall-orders-compact]")!.remove();
    expect(fixture.querySelectorAll(breadcrumb)).toHaveLength(0);
    expect(fixture.querySelectorAll(mountedMain)).toHaveLength(0);
  });

  it("uses the original business table padding, font roles, status dots, text actions and paging controls", () => {
    expect(rule(".sales-order-table th")).toContain("padding: 6px 10px;");
    expect(rule(".sales-order-table th")).toContain("background: #f8fafc;");
    expect(rule(".sales-order-table th")).toContain("var(--admin-content-font-caption, 11px)");
    expect(rule(".sales-order-table td")).toContain("padding: 8px 10px;");
    expect(rule(".sales-order-table td")).toContain("var(--admin-content-font-body, 12px)");
    expect(rule(".sales-order-table tbody tr")).toContain("height: 56px;");
    expect(rule(".sales-order-status-dot")).toContain("background: transparent;");
    expect(rule(".inbound-row-menu")).toContain("border: 0;");
    expect(rule(".inbound-row-menu")).toContain("background: transparent;");
    expect(rule(".sales-order-pagination")).toContain("var(--admin-content-font-caption, 11px)");
    expect(css).toContain("height: var(--admin-content-control-height, 32px);");
  });
});
