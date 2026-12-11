// @vitest-environment jsdom
import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({
  context: {} as any,
  lists: {} as Record<string, any>,
  contextCalls: [] as any[],
  listCalls: [] as any[],
  contextRetry: vi.fn(),
  listRetry: vi.fn(),
  get: vi.fn(),
  invalidate: vi.fn(),
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  created: { id: 301, name: "新客户公司", mode: "save" },
  scopeCurrent: true,
  close: vi.fn(),
}));
vi.mock("../../../../../api/business-trpc", () => {
  const api = new Proxy({}, { get: (_, name: string) => ({
    useQuery: () => ({ data: name === "costs" ? { order: { revision: 2 }, costs: [] } : name === "history" ? { events: [] } : [], isError: false, refetch: vi.fn().mockResolvedValue({}) }),
    useMutation: () => ({ mutateAsync: runtime.mutations[name] ??= vi.fn().mockResolvedValue({ status: "in_transit", slipNo: "MOCK-ONLY" }) }),
    invalidate: vi.fn().mockResolvedValue({}),
  }) });
  return { trpc: {
    inbound: api,
    customer: {
      context: { useQuery: (input: any, options: any) => {
        runtime.contextCalls.push({ input, options });
        return { ...runtime.context, refetch: runtime.contextRetry };
      } },
      list: { useQuery: (input: any, options: any) => {
        runtime.listCalls.push({ input, options });
        return { ...(runtime.lists[input.keyword] || runtime.lists.default), refetch: runtime.listRetry };
      } },
    },
    useUtils: () => ({ inbound: api, customer: { list: { invalidate: runtime.invalidate }, get: { fetch: runtime.get } } }),
  } };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../customers/CustomerCreateForm", async () => {
  const { createElement } = await import("react");
  return { CustomerCreateForm: (props: any) => createElement("div", { "data-testid": "customer-create", "data-seed": props.initialName },
    createElement("button", { type: "button", onClick: () => props.onSaved(runtime.created) }, "模拟创建客户"),
    createElement("button", { type: "button", onClick: props.onDiscarded }, "模拟取消录入"),
    createElement("button", { type: "button", onClick: props.onIdentityInvalidated }, "模拟身份变化"),
  ) };
});
vi.mock("../ui/dialog", async () => {
  const { createElement } = await import("react");
  const wrapper = ({ children }: any) => createElement("div", {}, children);
  return { Dialog: ({ children, open }: any) => open ? createElement("div", {}, children) : null,
    DialogContent: ({ children }: any) => createElement("div", { role: "dialog", "aria-label": "录入供应商" }, children),
    DialogHeader: wrapper, DialogTitle: wrapper };
});
import { InboundOrderEditor } from "./InboundOrderEditor";
import { emptyForm } from "../../lib/inboundOrderEditorModel";
import { customerListSchema } from "../../../../shared/crmCustomers";

const companyA = { id: 101, name: "甲公司", contactName: "张三", phone: "13800000001" };
const companyB = { id: 102, name: "乙公司", contactName: "李四", phone: "13800000002" };
const ready = (data: any) => ({ data, isSuccess: true, isFetching: false, isError: false, isPlaceholderData: false, isFetchedAfterMount: true });
let root: Root, host: HTMLDivElement;
let hostProps: any;
function Host({ enabled = true, locked = false, initialName = "" }: any) {
  const [form, setForm] = React.useState({ ...emptyForm(), supplierName: initialName, supplierContact: initialName ? "旧联系人" : "", supplierPhone: initialName ? "旧电话" : "", buyerUserId: "7", partNumber: "PN", qty: "100", prodYear: "2026" });
  return createElement(React.Fragment, null,
    createElement(InboundOrderEditor, { form, setForm, row: null,
      draft: { documents: [], busy: false, documentsOnly: locked, isBlocked: () => false, isDocumentsOnly: () => locked },
      buyerScope: { actorUserId: 7, canChooseBuyer: true, options: [{ userId: 7, name: "采购员" }] },
      enabled, isCurrentScope: () => runtime.scopeCurrent, requestId: "mock-only-request", onClose: runtime.close, onDone: vi.fn(),
    }),
    createElement("output", { "data-testid": "form" }, JSON.stringify({ name: form.supplierName, contact: form.supplierContact, phone: form.supplierPhone })),
  );
}
beforeEach(() => {
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  runtime.context = ready({ actorUserId: 7, salesOrderPicker: { scope: "team", teamId: 1, teamName: "团队甲" }, canReadEnterprise: true });
  runtime.lists = { default: ready({ items: [companyA, companyB], total: 2 }) };
  runtime.contextCalls = []; runtime.listCalls = []; runtime.mutations = {};
  runtime.created = { id: 301, name: "新客户公司", mode: "save" };
  runtime.scopeCurrent = true;
  runtime.contextRetry.mockReset(); runtime.listRetry.mockReset(); runtime.close.mockReset();
  runtime.get.mockReset().mockResolvedValue({ customer: { id: 301, name: "新客户公司", contactName: "新联系人", phone: "13900000000" } });
  runtime.invalidate.mockReset().mockResolvedValue({});
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  hostProps = {};
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); });
async function render(props: any = hostProps) { hostProps = props; await act(async () => root.render(createElement(Host, props))); }
const input = () => host.querySelector<HTMLInputElement>('[aria-label="供应商名称"]')!;
const options = () => [...host.querySelectorAll<HTMLButtonElement>('.i2-supplier-dropdown [role="option"]')];
const form = () => JSON.parse(host.querySelector('[data-testid="form"]')!.textContent!);
const enabledRequests = () => runtime.listCalls.filter(call => call.options.enabled);
async function focus() { await act(async () => { input().focus(); input().click(); }); }
async function tick(ms = 220) { await act(async () => vi.advanceTimersByTime(ms)); }
async function fill(value: string, label = "供应商名称") {
  const field = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function key(key: string) { await act(async () => input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))); }
async function clickButton(text: string) {
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.trim() === text);
  expect(button, `Missing button ${text}`).toBeTruthy();
  await act(async () => button!.click());
}
async function unmatched() {
  runtime.lists["新客户"] = ready({ items: [], total: 0 });
  await render(); await focus(); await fill("新客户"); await tick();
}

describe("采购入库供应商输入框下拉（纯mock，不写真实单据）", () => {
  it("点击立即展开，不显示独立按钮、筛选表头或分页，原生CRM仅查询context当前团队", async () => {
    await render(); expect(input().getAttribute("role")).toBe("combobox");
    expect(enabledRequests()).toHaveLength(0);
    await focus(); expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector('[role="listbox"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="系统供应商列表"]')).toBeNull();
    expect(host.querySelector('[aria-label="供应商搜索范围"]')).toBeNull();
    expect(host.querySelector('[aria-label="选择供应商"]')).toBeNull();
    expect(host.textContent).not.toContain("上一页");
    await tick(); expect(options().map(button => button.textContent)).toEqual(["甲公司 · 张三 / 13800000001", "乙公司 · 李四 / 13800000002"]);
    expect(enabledRequests().at(-1).input).toMatchObject({ keyword: "", scope: "team", teamId: 1, archived: false, due: "all", page: 1, pageSize: 10, expectedActorUserId: 7 });
    expect(runtime.contextCalls.at(-1).options).toMatchObject({ staleTime: 0, retry: false, refetchOnMount: "always" });
    expect(enabledRequests().every(call => call.input.scope === "team" && call.input.teamId === 1 && !("salesOrderPicker" in call.input))).toBe(true);
  });

  it.each(["甲公司", "张三", "13800000001"])("名称/联系人/电话关键词%s自动防抖检索", async term => {
    runtime.lists[term] = ready({ items: [companyA], total: 1 });
    await render(); await focus(); await fill(term); await tick(219);
    expect(enabledRequests()).toHaveLength(0); expect(options()).toHaveLength(0);
    await tick(1); expect(enabledRequests().at(-1).input.keyword).toBe(term); expect(options()).toHaveLength(1);
  });

  it("智博自动搜索发送真实schema的keyword字段并显示可选择结果", async () => {
    runtime.lists["智博"] = ready({ items: [{ ...companyA, id: 300, name: "智博汽车科技(上海)有限公司" }], total: 1 });
    await render(); await focus(); await fill(" 智博 "); await tick();
    const request = enabledRequests().at(-1).input;
    expect(customerListSchema.parse(request)).toMatchObject({ keyword: "智博", scope: "team", teamId: 1, expectedActorUserId: 7 });
    expect(request).not.toHaveProperty("salesOrderPicker");
    expect(request).not.toHaveProperty("search");
    expect(options()[0].textContent).toContain("智博汽车科技(上海)有限公司");
    await act(async () => options()[0].click()); expect(form().name).toBe("智博汽车科技(上海)有限公司");
  });

  it("选择即回填名称联系人电话并收起，关闭后迟到数据不能覆盖", async () => {
    await render(); await focus(); await tick(); await act(async () => options()[0].click());
    expect(form()).toEqual({ name: "甲公司", contact: "张三", phone: "13800000001" });
    expect(input().value).toBe("甲公司"); expect(host.querySelector('[role="listbox"]')).toBeNull();
    runtime.lists.default = ready({ items: [companyB], total: 1 }); await render();
    expect(form().name).toBe("甲公司"); expect(enabledRequests().at(-1).input.keyword).toBe("");
    expect(runtime.listCalls.at(-1).options.enabled).toBe(false);
  });

  it("编辑新关键词立即清空旧选择，未匹配字符串不能作为供应商保存", async () => {
    await render({ initialName: "旧公司" }); await focus(); await fill("未选择的草稿");
    expect(input().value).toBe("未选择的草稿"); expect(form()).toEqual({ name: "", contact: "", phone: "" });
    await clickButton("保存为在途"); expect(runtime.mutations.create).not.toHaveBeenCalled();
    expect(host.textContent).toContain("请从系统中选择或录入供应商。");
    await key("Escape"); expect(input().value).toBe("未选择的草稿"); expect(form().name).toBe("");
  });

  it("上下键循环、Enter选中，Escape只收起下拉不关闭外层dialog", async () => {
    await render(); await focus(); await tick(); await key("ArrowUp");
    expect(options()[1].getAttribute("aria-selected")).toBe("true");
    expect(input().getAttribute("aria-activedescendant")).toBe(options()[1].id);
    await key("ArrowDown"); expect(options()[0].getAttribute("aria-selected")).toBe("true");
    await key("Enter"); expect(form().name).toBe("甲公司");
    await focus(); await tick(); await key("Escape");
    expect(host.querySelector('[role="listbox"]')).toBeNull(); expect(runtime.close).not.toHaveBeenCalled();
    expect(host.querySelector('[role="dialog"][aria-label="新建采购入库单"]')).not.toBeNull();
  });

  it("点击字段外或Tab离开关闭下拉但不改变已选供应商", async () => {
    await render({ initialName: "旧公司" }); await focus(); await tick();
    await act(async () => host.querySelector('[aria-label="供应商联系人"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(host.querySelector('[role="listbox"]')).toBeNull(); expect(form().name).toBe("旧公司");
    await focus(); await tick(); await act(async () => host.querySelector<HTMLInputElement>('[aria-label="供应商联系人"]')!.focus());
    expect(host.querySelector('[role="listbox"]')).toBeNull(); expect(form().name).toBe("旧公司");
  });

  it("仅成功无匹配后提供＋录入客户，创建完成自动选中并获取联系人电话", async () => {
    await unmatched(); expect(options().map(option => option.textContent)).toEqual(["＋录入客户"]);
    expect(host.querySelector('[data-testid="customer-create"]')).toBeNull();
    await key("ArrowDown"); await key("Enter");
    expect(host.querySelector('[data-testid="customer-create"]')!.getAttribute("data-seed")).toBe("新客户");
    expect(host.querySelector('[role="listbox"]')).toBeNull();
    await clickButton("模拟创建客户");
    expect(runtime.get).toHaveBeenCalledWith({ id: 301 }); expect(runtime.invalidate).toHaveBeenCalledOnce();
    expect(form()).toEqual({ name: "新客户公司", contact: "新联系人", phone: "13900000000" });
    expect(input().value).toBe("新客户公司"); expect(host.querySelector('[data-testid="customer-create"]')).toBeNull();
  });

  it("有匹配或空关键词无匹配都不展示录入入口，取消录入不保存草稿", async () => {
    runtime.lists.default = ready({ items: [], total: 0 }); await render(); await focus(); await tick();
    expect(options()).toHaveLength(0); expect(host.textContent).not.toContain("＋录入客户");
    await fill("甲"); runtime.lists["甲"] = ready({ items: [companyA], total: 1 }); await tick();
    expect(options()).toHaveLength(1); expect(host.textContent).not.toContain("＋录入客户");
    runtime.lists["新客户"] = ready({ items: [], total: 0 }); await fill("新客户"); await tick(); await clickButton("＋录入客户"); await clickButton("模拟取消录入");
    expect(form().name).toBe(""); expect(runtime.get).not.toHaveBeenCalled();
  });

  it.each(["isFetching", "isPlaceholderData", "isFetchedAfterMount", "isSuccess"])("context保护%s未就绪时不发列表请求也不提供录入", async flag => {
    runtime.context[flag] = flag === "isFetching" || flag === "isPlaceholderData";
    await render(); await focus(); await fill("甲"); await tick();
    expect(enabledRequests()).toHaveLength(0); expect(options()).toHaveLength(0); expect(host.textContent).not.toContain("＋录入客户");
  });

  it.each(["isFetching", "isPlaceholderData", "isFetchedAfterMount", "isSuccess"])("list保护%s阻止旧数据选择和误判无匹配", async flag => {
    runtime.lists["甲"] = { ...ready({ items: [companyA], total: 1 }), [flag]: flag === "isFetching" || flag === "isPlaceholderData" };
    await render(); await focus(); await fill("甲"); await tick();
    expect(options()).toHaveLength(0); expect(host.textContent).not.toContain("＋录入客户"); expect(form().name).toBe("");
  });

  it("关键词切换期间隐藏旧结果，迟到占位响应不允许选择", async () => {
    runtime.lists["甲"] = ready({ items: [companyA], total: 1 });
    runtime.lists["乙"] = { ...ready({ items: [companyA], total: 1 }), isPlaceholderData: true };
    await render(); await focus(); await fill("甲"); await tick(); expect(options()[0].textContent).toContain("甲公司");
    await fill("乙"); expect(options()).toHaveLength(0); await tick(); expect(options()).toHaveLength(0);
    runtime.lists["乙"] = ready({ items: [companyB], total: 1 }); await render();
    await key("ArrowDown"); await key("Enter"); expect(form().name).toBe("乙公司");
  });

  it("context和list错误分别重试，不显示创建入口", async () => {
    runtime.context = { ...runtime.context, isError: true, error: { message: "身份读取失败" } };
    await render(); await focus(); await fill("甲"); await tick();
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("身份读取失败");
    await clickButton("重试"); expect(runtime.contextRetry).toHaveBeenCalledOnce(); expect(enabledRequests()).toHaveLength(0);
    runtime.context.isError = false; runtime.lists["甲"] = { ...ready({ items: [] }), isError: true, error: { message: "检索失败" } }; await render();
    expect(host.textContent).not.toContain("＋录入客户"); await clickButton("重试"); expect(runtime.listRetry).toHaveBeenCalledOnce();
  });

  it("范围缺失不查询，身份切换重新获取后只使用服务端actor", async () => {
    runtime.context.data.salesOrderPicker = undefined; await render(); await focus(); await tick();
    expect(host.textContent).toContain("供应商范围暂不可用"); expect(enabledRequests()).toHaveLength(0);
    runtime.context = ready({ actorUserId: 8, salesOrderPicker: { scope: "mine" } }); await render();
    expect(enabledRequests().at(-1).input.expectedActorUserId).toBe(8);
    expect(enabledRequests().at(-1).input.scope).toBe("mine");
    expect(enabledRequests().at(-1).input).not.toHaveProperty("teamId");
    expect(enabledRequests().at(-1).input).not.toHaveProperty("salesOrderPicker");
  });

  it.each([undefined, null, 0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1])("团队ID%s未安全核验时只回退本人，不扩大到all", async teamId => {
    runtime.context.data.salesOrderPicker = { scope: "team", teamId };
    await render(); await focus(); await tick();
    const request = enabledRequests().at(-1).input;
    expect(request.scope).toBe("mine"); expect(request).not.toHaveProperty("teamId"); expect(request).not.toHaveProperty("salesOrderPicker");
  });

  it.each([{ enabled: false }, { locked: true }])("禁用状态%j不能触发或检索，已展开时禁用立即收起", async props => {
    await render(props); expect(input().disabled).toBe(true); await focus(); await tick();
    expect(host.querySelector('[role="listbox"]')).toBeNull(); expect(enabledRequests()).toHaveLength(0);
    await render({}); await focus(); await tick(); expect(options()).toHaveLength(2);
    await render(props); expect(host.querySelector('[role="listbox"]')).toBeNull(); expect(runtime.listCalls.at(-1).options.enabled).toBe(false);
  });

  it("归档项不可选择，服务端业务身份失效不允许回填", async () => {
    runtime.lists.default = ready({ items: [{ ...companyA, archivedAt: "2026-01-01" }, companyB], total: 2 });
    await render(); await focus(); await tick(); expect(options()[0].disabled).toBe(true);
    await key("ArrowDown"); await key("Enter"); expect(form().name).toBe("");
    runtime.scopeCurrent = false; await key("ArrowDown"); await key("Enter"); expect(form().name).toBe("");
  });

  it("创建详情迟到不能覆盖后来选中的供应商（包括同名供应商）", async () => {
    let resolve!: (value: any) => void; runtime.get.mockImplementation(() => new Promise(done => { resolve = done; }));
    await unmatched(); await clickButton("＋录入客户"); await clickButton("模拟创建客户");
    expect(form()).toEqual({ name: "新客户公司", contact: "", phone: "" });
    runtime.lists["新客户公司"] = ready({ items: [{ ...companyB, name: "新客户公司" }], total: 1 });
    await focus(); await tick(); await act(async () => options()[0].click());
    await act(async () => resolve({ customer: { contactName: "过期联系人", phone: "过期电话" } }));
    expect(form()).toEqual({ name: "新客户公司", contact: "李四", phone: "13800000002" });
  });

  it("创建详情迟到不覆盖手工联系人修改，身份失效也不回填", async () => {
    let resolve!: (value: any) => void; runtime.get.mockImplementation(() => new Promise(done => { resolve = done; }));
    await unmatched(); await clickButton("＋录入客户"); await clickButton("模拟创建客户");
    await fill("手工联系人", "供应商联系人");
    await act(async () => resolve({ customer: { contactName: "自动联系人", phone: "自动电话" } }));
    expect(form()).toEqual({ name: "新客户公司", contact: "手工联系人", phone: "自动电话" });
    await focus(); await fill("新客户"); await tick(); await clickButton("＋录入客户"); await clickButton("模拟创建客户");
    runtime.scopeCurrent = false; await act(async () => resolve({ customer: { contactName: "越界联系人", phone: "越界电话" } }));
    expect(form()).toEqual({ name: "新客户公司", contact: "", phone: "" });
  });
});
