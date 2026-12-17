// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const cssText = readFileSync(
  resolve(import.meta.dirname, "../DashboardLayout.css"),
  "utf8"
);
const block =
  cssText.match(
    /\/\* admin-compact-top-20261217-v1 BEGIN[^\n]*\n[\s\S]*?\/\* admin-compact-top-20261217-v1 END \*\//
  )?.[0] ?? "";

const rules: postcss.Rule[] = [];
postcss.parse(block).walkRules(rule => {
  rules.push(rule);
});

const declarations = (rule: postcss.Rule) =>
  Object.fromEntries(
    rule.nodes
      .filter((node): node is postcss.Declaration => node.type === "decl")
      .map(node => [node.prop, node.value])
  );

describe("全站顶部紧凑布局契约 (admin-compact-top-20261217-v1)", () => {
  it("存在独立追加区块，且不修改字体与字号，不用 display:none 破坏 :has() 契约", () => {
    expect(block).toContain("admin-compact-top-20261217-v1 BEGIN");
    expect(block).toContain("admin-compact-top-20261217-v1 END");
    expect(block).not.toMatch(/font-family|font-size|display:\s*none|visibility:\s*hidden/i);
    expect(rules.length).toBe(4);
  });

  it("全站视觉隐藏所有只读 current-location 位置栏并保留无障碍与 :has() DOM 契约", () => {
    const hideNavRule = rules[0];
    expect(hideNavRule.selector).toContain('> nav[data-admin-navigation="current-location"]');
    expect(declarations(hideNavRule)).toMatchObject({
      position: "absolute",
      width: "1px",
      height: "1px",
      overflow: "hidden",
      "clip-path": "inset(50%)",
      "pointer-events": "none",
    });
  });

  it("统一收紧主内容区顶部留白为 10px，并保留询价接待/全屏页的 0px 顶部间距", () => {
    expect(declarations(rules[1])).toEqual({ "padding-top": "10px" });
    expect(rules[2].selector).toContain("[data-inquiry-reception]");
    expect(rules[2].selector).toContain(".h-screen");
    expect(declarations(rules[2])).toEqual({ "padding-top": "0" });
    expect(rules[3].selector).toContain(':not(:has([data-inquiry-reception]))');
    expect(declarations(rules[3])).toMatchObject({
      display: "block",
      "grid-template-rows": "none",
    });
  });

  it("在普通页面 DOM 中命中隐藏位置栏与紧凑间距规则，且不误伤询价接待全屏流", () => {
    const host = document.createElement("div");
    host.innerHTML = `<div class="admin-workspace-shell" data-admin-layout="top-two-level-v1">
      <main class="admin-workspace-shell__main admin-unified-content">
        <nav data-admin-navigation="current-location"><ol><li><span>平台运营</span></li><li><span aria-current="page">运营数据</span></li></ol></nav>
        <section class="analytics-page"><div>内容</div></section>
      </main>
    </div>`;
    expect(host.querySelectorAll(rules[0].selector)).toHaveLength(1);
    expect(host.querySelectorAll(rules[1].selector)).toHaveLength(1);
    expect(host.querySelectorAll(rules[2].selector)).toHaveLength(0);
    expect(host.querySelectorAll(rules[3].selector)).toHaveLength(1);

    const chatHost = document.createElement("div");
    chatHost.innerHTML = `<div class="admin-workspace-shell" data-admin-layout="top-two-level-v1">
      <main class="admin-workspace-shell__main admin-unified-content">
        <nav data-admin-navigation="current-location"><ol><li><span aria-current="page">询价接待</span></li></ol></nav>
        <div data-inquiry-reception="true"></div>
      </main>
    </div>`;
    expect(chatHost.querySelectorAll(rules[0].selector)).toHaveLength(1);
    expect(chatHost.querySelectorAll(rules[2].selector)).toHaveLength(1);
    expect(chatHost.querySelectorAll(rules[3].selector)).toHaveLength(0);
  });
});
