#!/usr/bin/env node
'use strict';
// Offline acceptance of the two actual final-bundle IIFEs, not source transpilation.
// Only native authentication/transport/UI primitives are isolated. Editor, picker,
// validation, creation, registration intent and registration handlers stay compiled.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const { JSDOM } = require('jsdom');
const React = require('react');
const candidatePath = '/home/ubuntu/work/order-entry-shortcuts-20261214/output/workbench.js';
const buildsPath = '/home/ubuntu/work/order-entry-shortcuts-20261214/output/sales-builds.json';
const violations = [];
function forbidden(label) {
  return (...args) => {
    violations.push(label);
    throw new Error('Isolation violation: ' + label);
  };
}
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://isolated.invalid/' });
Object.assign(global, {
  window: dom.window, document: dom.window.document, sessionStorage: dom.window.sessionStorage,
  HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
global.fetch = dom.window.fetch = forbidden('network fetch');
dom.window.XMLHttpRequest = forbidden('network XMLHttpRequest');
dom.window.WebSocket = forbidden('network WebSocket');
dom.window.open = forbidden('window.open');
const { createRoot } = require('react-dom/client');
const source = fs.readFileSync(candidatePath, 'utf8');
const ast = ts.createSourceFile('final-workbench.js', source, ts.ScriptTarget.Latest, true);
const modules = [];
function walk(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === '__or11_salesModule') modules.push(node);
  node.forEachChild(walk);
}
walk(ast);
const builds = JSON.parse(fs.readFileSync(buildsPath, 'utf8'));
assert.equal(modules.length, 2, 'final bundle must contain two sales IIFEs');
assert.equal(builds.length, 2, 'manifest must describe both copies');
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
function order(id = 11, version = 7) {
  return {
    id, version, customerId: 1, customerName: '离线合成客户', sourceType: 'company_stock', status: 'confirmed',
    orderNumber: 'OFFLINE-' + id, createdByName: '隔离销售', responsibleName: '隔离销售',
    createdAt: '2026-12-14', dueDate: null, salesTaxMode: 'tax_included', confirmationNote: '历史确认保留',
    orderedQty: 3, shippedQty: 0, totalAmount: '30', paidAmount: '0', monthlyAmount: '0', salesExpenses: '0',
    items: [{ id: 21, partNumber: 'OFFLINE-PN', orderedQty: 3, shippedQty: 0, unitPrice: '10' }],
    companyStockAllocations: [{ id: 31, orderItemId: 21, lotId: 1, qty: 3, reservedQty: 3, releasedQty: 0, consumedQty: 0 }],
    expenseItems: [], payments: [], shipments: [], audits: [],
  };
}
let runtime;
function reset() {
  sessionStorage.clear();
  runtime = {
    details: new Map([[11, order()]]), calls: [], queries: [], fetches: [], previews: [], changed: [],
    allowed: new Set(), closeCount: 0,
  };
}
const lots = { items: [{ lotId: 1, partNumber: 'OFFLINE-PN', brand: 'TI', availableQty: 20 }], total: 1 };
const customers = { items: [{ id: 1, name: '离线合成客户', assignedName: '隔离销售', pickerProvenance: { teamName: '隔离团队' } }], total: 1 };
const customerContext = { actorUserId: 7, canReadEnterprise: false, salesOrderPicker: { scope: 'team', teamName: '隔离团队' } };
const success = data => ({ data, isSuccess: true, isError: false, isFetching: false, isPlaceholderData: false, isFetchedAfterMount: true });
function mutation(name, payload) {
  runtime.calls.push({ name, payload: plain(payload) });
  if (!runtime.allowed.has(name)) return forbidden('unexpected fake mutation ' + name)();
  if (name === 'createCompanyStock') {
    assert.equal(runtime.calls.filter(x => x.name === name).length, 1, 'new order must only be created once');
    const data = { ...order(41, 9), confirmationNote: payload.confirmationNote, customerConfirmed: payload.customerConfirmed };
    runtime.details.set(41, data);
    return { id: data.id, version: data.version, orderNumber: data.orderNumber };
  }
  if (name === 'recordPayment' || name === 'shipCompanyStock') return {};
  return forbidden('unimplemented fake mutation ' + name)();
}
function salesEndpoint(name) {
  const known = ['get', 'list', 'companyStockCandidates', 'candidates', 'previewCompanyStock', 'createCompanyStock', 'create', 'revise', 'recordPayment', 'shipCompanyStock', 'cancel', 'allocateCompanyStock'];
  assert(known.includes(name), 'unexpected sales endpoint: ' + name);
  return {
    useQuery(input, options = {}) {
      runtime.queries.push({ namespace: 'crmSalesOrder', name, input: plain(input), enabled: options.enabled });
      if (name === 'previewCompanyStock' && options.enabled) runtime.previews.push(plain(input));
      const data = name === 'get' ? runtime.details.get(input.id)
        : name === 'list' ? { items: [...runtime.details.values()], total: runtime.details.size }
        : name === 'companyStockCandidates' ? lots : name === 'candidates' ? { items: [] } : {};
      return { ...success(data), refetch: async () => ({ data }) };
    },
    useMutation: () => ({ mutateAsync: async payload => mutation(name, payload), isPending: false }),
    fetch: async input => {
      assert.equal(name, 'get');
      runtime.fetches.push(plain(input));
      assert(runtime.details.has(input.id), 'detail fetch must target an isolated fixture');
      return runtime.details.get(input.id);
    },
    invalidate: async () => {},
  };
}
const salesApi = new Proxy({}, { get: (_, name) => salesEndpoint(name) });
const customerApi = new Proxy({}, { get: (_, name) => {
  assert(['context', 'list'].includes(name), 'unexpected customer endpoint: ' + String(name));
  return {
    useQuery(input, options = {}) {
      runtime.queries.push({ namespace: 'customer', name, input: input == null ? input : plain(input), enabled: options.enabled });
      // Deliberately expose a customer fixture even when disabled: the real picker
      // itself must hide stale rows until an explicit nonblank search.
      const data = name === 'context' ? customerContext : customers;
      return { ...success(data), refetch: async () => ({ data }) };
    },
    useMutation: forbidden('customer mutation'), invalidate: async () => {},
  };
} });
const trpc = { crmSalesOrder: salesApi, customer: customerApi, useUtils: () => ({ crmSalesOrder: salesApi, customer: customerApi }) };
const business = {
  storageScope: 'compiled-shortcuts-isolation', merchantId: 30061, frontUser: { id: 7 },
  staffPrincipal: { status: 'ready', frontendUserId: 7, adminAccountId: 101 },
  contextVerification: { state: 'verified', identity: 'compiled-shortcuts-isolation', authorizationVersion: 1 },
};
const tag = name => ({ children, ...props }) => React.createElement(name,
  Object.fromEntries(Object.entries(props).filter(([key]) => ['className', 'role', 'aria-label', 'aria-describedby', 'disabled', 'type', 'onClick'].includes(key))), children);
const live = new Proxy({}, { get: (_, key) => {
  if (String(key).includes('businessStorageScope')) return () => business.storageScope;
  if (String(key).includes('AdminNewInformationRowBadge')) return () => null;
  return forbidden('unexpected native live bridge ' + String(key));
} });
function environment(map) {
  const bindings = {
    React, trpc, useAuth: () => ({ user: { id: 7, name: '隔离销售' }, isAuthenticated: true, loading: false }),
    useBusinessScope: () => business,
    useCompanyStockScope: () => ({ ready: true, identityKey: 'isolation', storageScope: business.storageScope }),
    useAdminNewInformationContextRows: () => ({ query: { isError: false, isFetching: false }, getRow: () => ({ ref: () => {}, isNew: false }), retryDisplayed: () => {} }),
    SalesCustomerPicker: forbidden('replacement customer picker: must use actual compiled picker'),
    CustomerCreateForm: forbidden('unrelated customer create form'),
    CompanyStockShipmentForm: forbidden('unrelated demand shipment form'),
    Button: tag('button'), Dialog: ({ open, children }) => open ? children : null,
    DialogContent: tag('section'), DialogHeader: tag('div'), DialogTitle: tag('h2'),
  };
  const env = {
    console, Intl, BigInt, Math, Date, URL, URLSearchParams, setTimeout, clearTimeout,
    window: dom.window, document: dom.window.document, sessionStorage: dom.window.sessionStorage,
    fetch: forbidden('VM fetch'), XMLHttpRequest: forbidden('VM XMLHttpRequest'), WebSocket: forbidden('VM WebSocket'),
    crypto: crypto.webcrypto, __or11_React: React, __csLive: live,
  };
  for (const [name, alias] of Object.entries(map)) if (Object.hasOwn(bindings, name)) {
    assert(/^[A-Za-z_$][\w$]*$/.test(alias), 'unexpected native alias for ' + name);
    env[alias] = bindings[name];
  }
  return env;
}
let host, root;
const field = label => host.querySelector('[aria-label="' + label + '"]');
function button(text, within = host) {
  const matches = [...within.querySelectorAll('button')].filter(el => el.textContent.trim() === text);
  assert.equal(matches.length, 1, 'expected exactly one button: ' + text);
  return matches[0];
}
async function click(text, within = host) {
  const el = button(text, within);
  assert.equal(el.disabled, false, 'button disabled: ' + text);
  await React.act(async () => el.click());
}
async function fill(label, value) {
  const input = field(label);
  assert(input, 'missing input: ' + label);
  assert.equal(input.disabled, false, 'input disabled: ' + label);
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  assert.equal(field(label).value, value);
}
function noRegistrations() {
  assert.equal(field('收款金额'), null);
  assert.equal(field('出货方式'), null);
}
function noAutomaticWrites() {
  assert.equal(runtime.calls.filter(x => ['recordPayment', 'shipCompanyStock'].includes(x.name)).length, 0, 'registration must require explicit confirmation');
  assert.deepEqual(violations, [], 'all unexpected production/network/write paths must remain unused');
}
async function scenario(module, session, run) {
  reset();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  try {
    await React.act(async () => root.render(React.createElement(module.__sv2_Editor, {
      session, enabled: true, writeReady: true,
      onChanged: text => runtime.changed.push(text), onClose: () => runtime.closeCount++,
    })));
    await run();
    assert.deepEqual(violations, []);
  } finally {
    await React.act(async () => root.unmount()); host.remove();
  }
}
async function newOrder(module, copy, kind) {
  await scenario(module, {}, async () => {
    const side = host.querySelector('aside.__sv2_side'); assert(side, 'right sidebar must exist before save');
    for (const text of ['保存并登记收款', '保存并登记出货']) assert.equal(button(text, side).disabled, false);
    assert.equal(field('客户确认说明').value, '');
    assert.equal(field('客户已确认'), null);
    assert.equal(host.querySelector('input[type="checkbox"]'), null);
    noRegistrations();
    await click('选择客户');
    assert(field('搜索有权限客户'), 'must mount actual compiled customer picker');
    assert.equal(host.querySelector('[aria-label="有权限客户"]'), null, 'no empty results table before search');
    assert(!host.textContent.includes('当前范围无匹配客户'), 'no misleading empty state before search');
    assert.equal(button('搜索').disabled, true);
    assert.equal(runtime.queries.filter(x => x.namespace === 'customer' && x.name === 'list' && x.enabled).length, 0);
    await fill('搜索有权限客户', '离线');
    assert.equal(host.querySelector('[aria-label="有权限客户"]'), null, 'typing alone must not search');
    assert.equal(runtime.queries.filter(x => x.namespace === 'customer' && x.name === 'list' && x.enabled).length, 0);
    await click('搜索');
    assert(host.querySelector('[aria-label="有权限客户"] tbody').textContent.includes('离线合成客户'));
    assert(runtime.queries.some(x => x.namespace === 'customer' && x.name === 'list' && x.enabled && x.input.keyword === '离线'));
    await click('选择客户', host.querySelector('.sales-customer-picker'));
    await click('＋ 添加物料');
    const lot = host.querySelector('button.__sv2_lot'); assert(lot);
    await React.act(async () => lot.click());
    await fill('第1行销售数量', '3');
    await fill('第1行销售单价', '10');
    await React.act(async () => new Promise(resolve => setTimeout(resolve, 500)));
    assert(runtime.previews.length > 0, 'actual compiled debounce should enable preview');
    assert(runtime.previews.every(x => x.customerConfirmed === false && x.confirmationNote === ''));
    assert.equal(runtime.calls.length, 0, 'draft entry and preview must not write');
    noRegistrations();
    runtime.allowed.add('createCompanyStock');
    await click(kind === 'payment' ? '保存并登记收款' : '保存并登记出货', side);
    assert.equal(runtime.calls.length, 1, 'shortcut creates exactly once without revise or registration');
    const create = runtime.calls[0]; assert.equal(create.name, 'createCompanyStock');
    assert.equal(create.payload.customerConfirmed, false); assert.equal(create.payload.confirmationNote, '');
    assert.equal(create.payload.customerId, 1); assert.equal(create.payload.items[0].qty, 3);
    assert.equal(create.payload.items[0].agreedUnitPrice, '10');
    assert.deepEqual(create.payload.items[0].allocations, [{ lotId: 1, qty: 3 }]);
    assert.deepEqual(runtime.fetches, [{ id: 41 }], 'resume must fetch the returned order id');
    assert(host.textContent.includes('OFFLINE-41'), 'created order must remain in actual editor');
    assert.equal(runtime.changed.length, 1); assert.equal(runtime.closeCount, 0);
    assert.equal(field('修改原因'), null);
    assert.equal(field('客户确认说明').value, '');
    if (kind === 'payment') {
      assert.equal(field('收款金额').value, '30'); assert.equal(field('出货方式'), null);
    } else {
      assert.equal(field('批次1出货数量').value, '3'); assert.equal(field('收款金额'), null);
    }
    noAutomaticWrites();
    // Only now explicitly confirm into an in-memory fake transport. This proves
    // the real resumed form closes over the returned id AND version, not a new draft.
    const endpoint = kind === 'payment' ? 'recordPayment' : 'shipCompanyStock';
    runtime.allowed.add(endpoint);
    await click(kind === 'payment' ? '确认收款' : '确认出货');
    assert.equal(runtime.calls.length, 2);
    const registration = runtime.calls[1]; assert.equal(registration.name, endpoint);
    assert.equal(registration.payload.id, 41); assert.equal(registration.payload.version, 9);
    if (kind === 'payment') assert.equal(registration.payload.amount, '30');
    else assert.deepEqual(registration.payload.items, [{ orderItemId: 21, lotId: 1, qty: 3 }]);
    assert.equal(runtime.calls.filter(x => x.name === 'createCompanyStock').length, 1);
    console.log('COMPILED_SHORTCUT_SCENARIO_PASS', JSON.stringify({ copy, scenario: 'new-create-' + kind,
      actualCompiledEditor: true, actualCompiledCustomerPicker: true, persistentRightShortcuts: true,
      blankConfirmationNoCheckbox: true, noCustomerTableOrQueryBeforeSearch: true,
      createCustomerConfirmed: create.payload.customerConfirmed, createConfirmationNote: create.payload.confirmationNote,
      createdId: 41, returnedVersion: 9, registrationId: registration.payload.id,
      registrationVersion: registration.payload.version, noAutomaticPaymentOrShipment: true,
      explicitConfirmationOnlyInMemoryFake: true, productionWrites: 0, networkRequests: 0 }));
  });
}
(async () => {
  console.log('COMPILED_SHORTCUT_INPUT', JSON.stringify({ candidatePath, candidateSha256: sha256(source), copies: modules.length,
    realReactVersion: React.version, sourceModulesExecuted: false, productionTransportAvailable: false }));
  for (let index = 0; index < modules.length; index++) {
    const copy = index + 1, expression = modules[index].initializer.getText(ast), build = builds[index];
    const manifestAst = ts.createSourceFile('manifest.js', build.code, ts.ScriptTarget.Latest, true);
    const manifestExpression = manifestAst.statements[0].declarationList.declarations[0].initializer.getText(manifestAst);
    assert.equal(expression, manifestExpression, 'actual bundle copy must exactly match corresponding manifest IIFE');
    reset();
    const module = vm.runInNewContext(expression, environment(build.map), { timeout: 15000, contextCodeGeneration: { strings: false, wasm: false } });
    assert.equal(typeof module.__sv2_Editor, 'function');
    await scenario(module, { id: 11 }, async () => {
      assert.equal(field('客户确认说明').value, '历史确认保留');
      await click('登记收款 ›'); assert.equal(field('收款金额').value, '30');
      await click('登记出货 ›'); assert.equal(field('批次1出货数量').value, '3');
      assert.equal(field('修改原因'), null);
      assert.equal(runtime.calls.length, 0, 'unchanged existing order must open registration without any mutation');
      assert.equal(runtime.changed.length, 0); noAutomaticWrites();
      console.log('COMPILED_SHORTCUT_SCENARIO_PASS', JSON.stringify({ copy, scenario: 'existing-unchanged-direct-payment-and-shipment',
        id: 11, version: 7, paymentAmount: '30', shipmentQty: '3', noSaveOrRegistrationWrites: true, noModificationReason: true }));
    });
    await newOrder(module, copy, 'payment');
    await newOrder(module, copy, 'shipment');
    console.log('COMPILED_SHORTCUT_COPY_PASS', JSON.stringify({ copy, iifeSha256: sha256(expression), manifestExactMatch: true, scenarios: 3 }));
  }
  assert.deepEqual(violations, []);
  console.log('COMPILED_SHORTCUTS_ALL_PASS', JSON.stringify({ copies: 2, scenarios: 6, actualCompiledModules: true, productionWrites: 0, networkRequests: 0, isolationViolations: 0 }));
  dom.window.close();
})().catch(error => {
  console.error('COMPILED_SHORTCUTS_FAIL', error.stack || error);
  if (violations.length) console.error('ISOLATION_VIOLATIONS', JSON.stringify(violations));
  dom.window.close(); process.exitCode = 1;
});
