// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, type ToasterProps } from "sonner";
import { Toaster } from "./sonner";

vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light" }) }));
let root: Root;
let host: HTMLDivElement;
async function render(props: ToasterProps = {}) {
  await act(async () => root.render(React.createElement(Toaster, props)));
}
async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}
async function notify(callback: () => void) {
  await act(async () => {
    callback();
    vi.advanceTimersByTime(0);
  });
  await advance(20);
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => {
    toast.dismiss();
    vi.advanceTimersByTime(0);
  });
  await act(async () => root.unmount());
  host.remove();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("shared Toaster actual DOM defaults", () => {
  it("uses bottom-right with desktop/mobile bottom clearance and a closable short success", async () => {
    await render();
    await notify(() => {
      toast.success("合成保存成功", { id: "success-default" });
    });
    const toaster = host.querySelector<HTMLOListElement>(
      "[data-sonner-toaster]"
    )!;
    expect(toaster.dataset.xPosition).toBe("right");
    expect(toaster.dataset.yPosition).toBe("bottom");
    expect(toaster.style.getPropertyValue("--offset-bottom")).toBe("80px");
    expect(toaster.style.getPropertyValue("--mobile-offset-bottom")).toBe(
      "80px"
    );
    expect(
      host.querySelector("[data-sonner-toast] [data-close-button]")
    ).not.toBeNull();
    expect(host.textContent).toContain("合成保存成功");
    await advance(1800);
    expect(
      host.querySelector('[data-sonner-toast][data-removed="true"]')
    ).toBeNull();
    await advance(300);
    expect(
      host.querySelector('[data-sonner-toast][data-removed="true"]')
    ).not.toBeNull();
    await advance(300);
    expect(host.textContent).not.toContain("合成保存成功");
  });

  it("keeps only the front toast visible and leaves errors visible and manually closable", async () => {
    await render();
    await notify(() => {
      toast.success("前一条", { id: "older" });
    });
    await notify(() => {
      toast.error("合成错误不能隐藏", { id: "error-close", duration: 4000 });
    });
    expect(
      host.querySelectorAll('[data-sonner-toast][data-visible="true"]')
    ).toHaveLength(1);
    const error = host.querySelector<HTMLElement>(
      '[data-sonner-toast][data-type="error"]'
    )!;
    expect(error.textContent).toContain("合成错误不能隐藏");
    await advance(2100);
    expect(error.dataset.removed).not.toBe("true");
    await act(async () =>
      error.querySelector<HTMLButtonElement>("[data-close-button]")!.click()
    );
    await advance(300);
    expect(host.textContent).not.toContain("合成错误不能隐藏");
  });

  it("honors caller props and per-toast duration instead of forcing global behavior", async () => {
    await render({
      position: "bottom-left",
      duration: 5000,
      visibleToasts: 2,
      closeButton: false,
      offset: { bottom: 112 },
      mobileOffset: { bottom: 96 },
      toastOptions: { className: "caller-toast" },
    });
    await notify(() => {
      toast.success("调用者指定", { id: "override" });
    });
    const toaster = host.querySelector<HTMLElement>("[data-sonner-toaster]")!;
    expect(toaster.dataset.xPosition).toBe("left");
    expect(toaster.style.getPropertyValue("--offset-bottom")).toBe("112px");
    expect(toaster.style.getPropertyValue("--mobile-offset-bottom")).toBe(
      "96px"
    );
    expect(host.querySelector(".caller-toast")).not.toBeNull();
    expect(host.querySelector("[data-close-button]")).toBeNull();
    await advance(2100);
    expect(
      host.querySelector('[data-sonner-toast][data-removed="true"]')
    ).toBeNull();
    await notify(() => {
      toast.success("第二条", { id: "override-two" });
    });
    expect(
      host.querySelectorAll('[data-sonner-toast][data-visible="true"]')
    ).toHaveLength(2);
  });
});
