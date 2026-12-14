#!/usr/bin/env node
'use strict';
/**
 * Offline DOM regression test for the real deployed finance compiled IIFE.
 * Run baseline negative control: node deploy/finance-expense-cleanup-20261214/verify-candidate.cjs --baseline
 * Run candidate acceptance:     node deploy/finance-expense-cleanup-20261214/verify-candidate.cjs
 * No source-module imports, database access, production mutations or network.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript'); // AST only; no TS business source is read or executed.
const React = require('react');
const jsxRuntime = require('react/jsx-runtime');
const { createRoot } = require('react-dom/client');
const { JSDOM, ResourceLoader, VirtualConsole } = require('jsdom');
const localXlsx = require('xlsx');
const { z } = require('zod');

const BASE = '/home/ubuntu/work/finance-expense-cleanup-20261214';
const BASELINE = path.join(BASE, 'baseline/finance-0.js');
const CANDIDATE = path.join(BASE, 'output/finance.js');
const LOG = path.join(BASE, 'analysis/candidate-dom.log');
const args = process.argv.slice(2);
assert(args.every(a => a === '--baseline'), 'Only --baseline is supported; arbitrary paths are not accepted.');
const baselineMode = args.includes('--baseline');
const input = baselineMode ? BASELINE : CANDIDATE;
const lines = [];
const blocked = [];
const unauthorized = [];
const sent = [];
let checks = 0;
function log(message) { const line = `[${baselineMode ? 'baseline' : 'candidate'}] ${message}`; lines.push(line); console.log(line); }
function check(condition, message) { assert(condition, message); checks++; log(`PASS ${message}`); }
function deny(operation) {
  return function forbidden() { blocked.push(operation); throw new Error(`OFFLINE_DENIED: ${operation}`); };
}
// Defense in depth: even accidental use by test or library cannot open sockets.
for (const [moduleName, names] of [
  ['node:http', ['request', 'get']], ['node:https', ['request', 'get']],
  ['node:net', ['connect', 'createConnection', 'createServer']],
  ['node:tls', ['connect', 'createServer']], ['node:dgram', ['createSocket']],
  ['node:dns', ['lookup', 'resolve', 'resolve4', 'resolve6']],
  ['node:child_process', ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork']],
]) {
  const mod = require(moduleName);
  for (const name of names) mod[name] = deny(`${moduleName}.${name}`);
}
require('node:net').Socket.prototype.connect = deny('net.Socket.connect');
globalThis.fetch = deny('global.fetch');
class NoResources extends ResourceLoader { fetch(url) { return deny(`jsdom.resource:${url}`)(); } }
const domErrors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => { domErrors.push(error.message); });
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'https://offline.invalid/', resources: new NoResources(), virtualConsole,
  // runScripts is deliberately omitted: no HTML script execution or resource loading.
});
const { window } = dom;
for (const name of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Event', 'MouseEvent', 'Node', 'MutationObserver']) {
  Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
window.fetch = deny('window.fetch');
for (const key of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'SharedWorker']) {
  window[key] = deny(`window.${key}`);
  globalThis[key] = window[key];
}
for (const key of ['localStorage', 'sessionStorage', 'indexedDB']) {
  Object.defineProperty(window, key, { configurable: true, get: deny(`window.${key}`) });
}
window.open = deny('window.open');
window.confirm = deny('window.confirm');
if (window.navigator.sendBeacon) window.navigator.sendBeacon = deny('navigator.sendBeacon');

// Explicit, native-only UI bridge: JSX and hooks are the installed real React.
function native(tag, extras = {}) {
  return React.forwardRef(function NativeTestUI(props, ref) {
    const { children, size, variant, asChild, ...rest } = props;
    return React.createElement(tag, { ...extras, ...rest, ref }, children);
  });
}
function Dialog({ open, children }) { return open ? React.createElement('div', { role: 'dialog', 'aria-modal': 'true' }, children) : null; }
function forbiddenProxy(label) {
  return new Proxy(deny(label), { get(_target, prop) { if (prop === 'then') return undefined; throw new Error(`OFFLINE_DENIED: ${label}.${String(prop)}`); } });
}
const bridge = {
  React, jsx: jsxRuntime,
  Button: native('button', { type: 'button' }), Input: native('input'), Label: native('label'),
  Card: native('section'), CardHeader: native('header'), CardContent: native('div'), CardTitle: native('h3'),
  Skeleton: native('div'), DashboardLayout: native('main'), Dialog,
  DialogContent: native('div'), DialogHeader: native('header'), DialogTitle: native('h3'),
  DialogDescription: native('p'), DialogClose: native('button', { type: 'button' }),
  User: native('span'), Phone: native('span'), Loader2: native('span'), KeyRound: native('span'), Save: native('span'),
  createLucideIcon: () => native('span'),
  useAuth: deny('useAuth (panels must use fixture props)'), trpc: forbiddenProxy('trpc'),
  toast: forbiddenProxy('toast'), useQuery: deny('useQuery'), useMutation: deny('useMutation'),
  useQueryClient: deny('useQueryClient'), useLocation: deny('useLocation'),
  installAuthSessionClearListener: deny('installAuthSessionClearListener'),
};
const xlsxBridge = Object.freeze({ ...localXlsx, z, writeFile: deny('xlsx.writeFile'), writeFileAsync: deny('xlsx.writeFileAsync'), writeFileXLSX: deny('xlsx.writeFileXLSX') });

function parse(source) {
  const sf = ts.createSourceFile('production-finance.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.equal(sf.parseDiagnostics.length, 0, 'compiled production chunk must parse');
  return sf;
}
function visit(node, fn) { fn(node); ts.forEachChild(node, child => visit(child, fn)); }
function ancestorFunction(node) {
  for (let n = node.parent; n; n = n.parent) if (ts.isFunctionDeclaration(n)) return n;
  return null;
}
function panelNamesFromBaseline(source) {
  const names = {};
  visit(parse(source), node => {
    if (!ts.isStringLiteralLike(node)) return;
    for (const [key, text] of [['EntriesPanel', '暂无真实单据。录入并复核后才参与年度核定。'], ['TemplatesPanel', '暂无固定费用模板。']]) {
      if (!node.text.startsWith(text)) continue;
      const ancestor = ancestorFunction(node);
      assert(ancestor?.name, `baseline ${key} text must have a named function ancestor`);
      assert(!names[key], `baseline ${key} anchor must be unique`);
      names[key] = ancestor.name.text;
    }
  });
  assert(names.EntriesPanel && names.TemplatesPanel, 'both baseline panel ancestors must be found');
  return names;
}
function extractActualPanels(source, names) {
  const sf = parse(source);
  let financeGet, live, exportsDecl;
  visit(sf, node => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === '__financeGet') financeGet = node;
    if (ts.isVariableDeclaration(node) && node.name.getText(sf) === '__profileLive') live = node;
    if (ts.isVariableDeclaration(node) && node.name.getText(sf) === '__OPERATIONS_FINANCE_EXPORTS') exportsDecl = node;
  });
  assert(financeGet && live?.initializer && exportsDecl?.initializer, 'actual __financeGet/native mapping/private IIFE structure is present');
  let call = exportsDecl.initializer;
  while (ts.isParenthesizedExpression(call)) call = call.expression;
  assert(ts.isCallExpression(call), 'finance exports is an invoked function');
  let closure = call.expression;
  while (ts.isParenthesizedExpression(closure)) closure = closure.expression;
  assert(ts.isArrowFunction(closure) && ts.isBlock(closure.body), 'private compiled IIFE has a block body');
  const finalReturn = closure.body.statements.at(-1);
  assert(ts.isReturnStatement(finalReturn), 'private IIFE ends with its actual return');
  const panelSet = new Set(closure.body.statements.filter(ts.isFunctionDeclaration).map(n => n.name?.text));
  for (const name of Object.values(names)) assert(panelSet.has(name), `candidate retains baseline minified function ${name}`);
  const patches = [
    { start: live.initializer.getStart(sf), end: live.initializer.end, text: '__TEST_NATIVE_BRIDGE' },
    { start: finalReturn.getStart(sf), end: finalReturn.getStart(sf), text: `globalThis.__TEST_PANELS=Object.freeze({EntriesPanel:${names.EntriesPanel},TemplatesPanel:${names.TemplatesPanel}});` },
  ];
  let executable = source.slice(financeGet.getStart(sf), financeGet.end);
  for (const patch of patches.sort((a, b) => b.start - a.start)) {
    const start = patch.start - financeGet.getStart(sf), end = patch.end - financeGet.getStart(sf);
    executable = executable.slice(0, start) + patch.text + executable.slice(end);
  }
  const context = vm.createContext({
    __TEST_NATIVE_BRIDGE: bridge, __payrollXlsx: xlsxBridge,
    document: window.document, window, console,
    TextEncoder, TextDecoder, AbortController, URL, Date, Intl,
    crypto: { randomUUID: crypto.randomUUID },
    fetch: deny('vm.fetch'), XMLHttpRequest: deny('vm.XMLHttpRequest'),
    WebSocket: deny('vm.WebSocket'), EventSource: deny('vm.EventSource'),
    setTimeout, clearTimeout, setInterval: deny('vm.setInterval'), clearInterval,
  }, { codeGeneration: { strings: false, wasm: false } });
  new vm.Script(`${executable}\n__financeGet();`, { filename: `${path.basename(input)}:actual-compiled-finance-iife` }).runInContext(context, { timeout: 10000 });
  assert(context.__TEST_PANELS?.EntriesPanel && context.__TEST_PANELS?.TemplatesPanel, 'actual compiled panel functions exported test-only');
  return context.__TEST_PANELS;
}

const expenseKinds = ['expense', 'otherExpense', 'asset', 'deposit', 'prepayment'];
const entryHeaders = ['月份 / 来源编号', '类型 / 业务说明', '金额（元）', '凭证 / 支付日期', '版本 / 状态', '操作'];
const templateHeaders = ['模板名称', '月度金额（元）', '来源 / 凭证', '状态', '操作'];
function makeEntry(kind, index = 0) {
  return { id: `offline-entry-${index}`, version: 1, workflow: { status: 'draft' }, data: {
    kind, period: '2026-09', amountCents: 120034 + index, paidCents: 0,
    description: `离线真实结构-${kind}`, proof: `OFFLINE-PROOF-${index}`, sourceKey: `offline:${kind}:${index}`,
  } };
}
function workspace(entries = [], templates = [], autoEntries = []) {
  return { year: 2026, companyId: 1, store: { entries, templates, employees: [], version: 1 }, autoEntries };
}
function readonlyMeta(canWrite = true) { return { canRead: true, canWrite, canReview: false, actorId: 7, companyId: 1, employees: [] }; }
function memorySender() {
  let permit = null;
  return {
    send: async command => {
      const copy = JSON.parse(JSON.stringify(command));
      if (!permit || JSON.stringify(copy) !== JSON.stringify(permit)) {
        unauthorized.push(copy); throw new Error(`UNAUTHORIZED_TEST_WRITE: ${JSON.stringify(copy)}`);
      }
      permit = null; sent.push(copy); return true;
    },
    allowExactly(command) { assert.equal(permit, null); permit = command; },
    isConsumed() { return permit === null; },
  };
}
let active = null;
async function renderPanel(Component, props) {
  if (active) await active.close();
  const host = document.createElement('main'); host.className = 'fc-finance'; document.body.append(host);
  const root = createRoot(host);
  await React.act(async () => { root.render(React.createElement(Component, props)); });
  active = { host, async close() { await React.act(async () => { root.unmount(); }); host.remove(); active = null; } };
  return host;
}
function text(host) { return host.textContent.replace(/\s+/g, ' ').trim(); }
function button(host, label) { return [...host.querySelectorAll('button')].find(node => node.textContent.trim() === label); }
async function click(node) { assert(node, 'button must exist'); assert(!node.disabled, 'button must be enabled'); await React.act(async () => { node.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }); }
function assertHeaders(host, expected, label) { assert.deepEqual([...host.querySelectorAll('thead th')].map(n => n.textContent), expected); check(true, `${label}: preserved complete table headers`); }
function assertNoWriteButtons(host, label) {
  check(![...host.querySelectorAll('button')].some(n => /新增|导入|保存|编辑|提交|确认|退回|更正|生成|启用|停用/.test(n.textContent)), `${label}: canWrite=false has no write buttons`);
}
function expenseChrome(host, label) {
  const contents = text(host);
  for (const forbidden of ['草稿不计入核定利润', '资产、押金和预付款保留独立记录', '暂无真实单据。录入并复核后才参与年度核定。']) {
    check(!contents.includes(forbidden), `${label}: absent ${forbidden}`);
  }
  check(!/共\s*\d+\s*条|自动同步\s*\d+\s*条|手工调整\s*\d+\s*条/.test(contents), `${label}: absent record-count summary`);
  check(![...host.querySelectorAll('button')].some(n => /CSV/i.test(n.textContent)), `${label}: absent CSV button`);
  check(!host.querySelector('input[type=file]'), `${label}: absent file selector`);
  check(!host.querySelector('[role=dialog]'), `${label}: no dialog mounted by default`);
  check([...host.querySelectorAll('h2')].some(n => n.textContent === '费用记录'), `${label}: preserved panel title`);
  assertHeaders(host, entryHeaders, label);
}
async function main() {
  log(`input=${input}`);
  const baselineSource = fs.readFileSync(BASELINE, 'utf8');
  const source = fs.readFileSync(input, 'utf8'); // Explicit invocation only: never poll for candidate.
  log(`sha256=${crypto.createHash('sha256').update(source).digest('hex')}`);
  const names = panelNamesFromBaseline(baselineSource);
  log(`baseline text-ancestor functions=${JSON.stringify(names)}`);
  const { EntriesPanel, TemplatesPanel } = extractActualPanels(source, names);
  const sender = memorySender();
  const props = (ws, canWrite = true) => ({ workspace: ws, meta: readonlyMeta(canWrite), send: sender.send, busy: false, onReturn: deny('onReturn') });

  // Baseline is a negative control: prove the fixture exposes the exact old UI.
  if (baselineMode) {
    const host = await renderPanel(EntriesPanel, { ...props(workspace()), kinds: expenseKinds });
    check(text(host).includes('草稿不计入核定利润'), 'negative control exposes draft/profit summary');
    check(text(host).includes('资产、押金和预付款保留独立记录'), 'negative control exposes asset explanation');
    check(text(host).includes('暂无真实单据。录入并复核后才参与年度核定。'), 'negative control exposes expense empty explanation');
    check(!!button(host, 'CSV全量导入草稿'), 'negative control exposes expense CSV button');
    assertHeaders(host, entryHeaders, 'baseline expense');
    await click(button(host, '新增单据'));
    check(text(host).includes('新增财务单据') && !!host.querySelector('#fc-entry-amount'), 'baseline real editor opens via native bridge');
    await click(button(host, '取消'));
    const tpl = await renderPanel(TemplatesPanel, props(workspace()));
    check(text(tpl).includes('暂无固定费用模板。'), 'negative control exposes template empty explanation');
    assertHeaders(tpl, templateHeaders, 'baseline template');
  } else {
    // The exact expense kinds used by the deployed expense tab.
    let host = await renderPanel(EntriesPanel, { ...props(workspace()), kinds: expenseKinds });
    expenseChrome(host, 'empty expense');
    check(!!button(host, '新增单据'), 'empty expense: preserved add button');
    await click(button(host, '新增单据'));
    check(!!host.querySelector('[role=dialog]') && text(host).includes('新增财务单据'), 'expense add opens actual compiled editor');
    for (const id of ['fc-entry-kind', 'fc-entry-period', 'fc-entry-amount', 'fc-entry-source', 'fc-entry-description', 'fc-entry-proof']) {
      check(!!host.querySelector(`#${id}`), `expense editor keeps ${id}`);
    }
    assert.deepEqual([...host.querySelectorAll('#fc-entry-kind option')].map(n => n.value), expenseKinds);
    check(true, 'expense editor retains all five allowed kinds');
    await click(button(host, '取消'));
    check(!host.querySelector('[role=dialog]'), 'expense editor cancels without sending');
    check(sent.length === 0 && unauthorized.length === 0, 'opening/canceling expense editor sends nothing');

    const entries = expenseKinds.map(makeEntry);
    host = await renderPanel(EntriesPanel, { ...props(workspace(entries)), kinds: expenseKinds });
    expenseChrome(host, 'populated expense');
    check(host.querySelectorAll('tbody tr').length === 5, 'all five populated expense kinds still render');
    for (const entry of entries) check(text(host).includes(entry.data.description) && text(host).includes(entry.data.proof), `${entry.data.kind}: data and proof retained`);
    check(text(host).includes('1,200.34'), 'populated expense retains formatted amount');
    await click(button(host, '编辑草稿'));
    check(text(host).includes('编辑草稿') && host.querySelector('#fc-entry-description').value === entries[0].data.description, 'existing expense row still opens populated editor');
    await click(button(host, '取消'));

    host = await renderPanel(EntriesPanel, { ...props(workspace(entries), false), kinds: expenseKinds });
    expenseChrome(host, 'readonly populated expense');
    assertNoWriteButtons(host, 'readonly populated expense');
    check(host.querySelectorAll('tbody tr').length === 5, 'readonly expense keeps all data');
  }

  const emptyReadonlyExpense = await renderPanel(EntriesPanel, { ...props(workspace(), false), kinds: expenseKinds });
  assertHeaders(emptyReadonlyExpense, entryHeaders, 'readonly empty expense');
  assertNoWriteButtons(emptyReadonlyExpense, 'readonly empty expense');
  check(!emptyReadonlyExpense.querySelector('input[type=file]'), 'readonly empty expense does not mount a file selector');

  let host = await renderPanel(TemplatesPanel, props(workspace()));
  if (!baselineMode) check(!text(host).includes('暂无固定费用模板。'), 'empty template explanation removed');
  check([...host.querySelectorAll('h2')].some(n => n.textContent === '固定费用模板'), 'template panel title retained');
  assertHeaders(host, templateHeaders, 'empty template');
  check(!!button(host, '新增模板'), 'new template button retained');
  check(host.querySelectorAll('select[aria-label="生成模板月份"] option').length === 12, 'template month selector retains all 12 months');
  check(button(host, '生成当月草稿')?.disabled, 'no active templates: generation stays disabled');
  await click(button(host, '新增模板'));
  check(text(host).includes('新增固定费用模板') && !!host.querySelector('#fc-template-name'), 'new template opens actual compiled editor');
  await click(button(host, '取消'));

  const template = { id: 'offline-template-1', name: '离线房租模板', active: true, entry: makeEntry('expense').data };
  const inactive = { id: 'offline-template-inactive', name: '离线停用模板', active: false, entry: makeEntry('expense', 1).data };
  host = await renderPanel(TemplatesPanel, props(workspace([], [template, inactive])));
  assertHeaders(host, templateHeaders, 'populated template');
  check(host.querySelectorAll('tbody tr').length === 2 && text(host).includes(template.name) && text(host).includes(inactive.name), 'active and inactive template rows render');
  const monthSelect = host.querySelector('select[aria-label="生成模板月份"]');
  await React.act(async () => { monthSelect.value = '9'; monthSelect.dispatchEvent(new window.Event('change', { bubbles: true })); });
  check(monthSelect.value === '9', 'template selected month changes to September');
  check(sent.length === 0 && unauthorized.length === 0, 'rendering, editing and month selection do not send writes');
  sender.allowExactly({ type: 'template.generate', month: 9 });
  await click(button(host, '生成当月草稿'));
  check(sender.isConsumed(), 'one exact authorized in-memory generate permit consumed');
  assert.deepEqual(sent, [{ type: 'template.generate', month: 9 }]);
  check(true, 'actual compiled click sends original template.generate and selected month=9 only to memory fake');

  host = await renderPanel(TemplatesPanel, props(workspace([], [inactive])));
  check(button(host, '生成当月草稿')?.disabled, 'inactive-only template: generation stays disabled');
  host = await renderPanel(TemplatesPanel, props(workspace([], [template]), false));
  assertHeaders(host, templateHeaders, 'readonly template');
  assertNoWriteButtons(host, 'readonly template');
  check(text(host).includes(template.name), 'readonly template data remains visible');

  host = await renderPanel(TemplatesPanel, props(workspace(), false));
  assertHeaders(host, templateHeaders, 'readonly empty template');
  assertNoWriteButtons(host, 'readonly empty template');

  // Shared panel regression guard: CSV must remain functional outside expense.
  const sales = [makeEntry('income', 10), makeEntry('salesCost', 11)];
  host = await renderPanel(EntriesPanel, { ...props(workspace(sales)), kinds: ['income', 'salesCost'] });
  check(text(host).includes('收入与采购成本') && host.querySelectorAll('tbody tr').length === 2, 'shared income/salesCost rows and title retained');
  check(!!button(host, 'CSV全量导入草稿'), 'shared income/salesCost preserves CSV button');
  await click(button(host, 'CSV全量导入草稿'));
  check(!!host.querySelector('[role=dialog] input[type=file][accept=".csv,text/csv"]'), 'shared CSV click opens real compiled file selector dialog');
  check(button(host, '全量保存为草稿')?.disabled, 'shared CSV cannot save before file validation');
  await click(button(host, '取消'));
  check(!host.querySelector('input[type=file]'), 'shared CSV cancel closes selector without sending');
  host = await renderPanel(EntriesPanel, { ...props(workspace(sales), false), kinds: ['income', 'salesCost'] });
  assertNoWriteButtons(host, 'readonly shared income/salesCost');
  check(host.querySelectorAll('tbody tr').length === 2, 'readonly shared panel keeps data');

  check(unauthorized.length === 0, 'no unauthorized send attempts; default sender rejects all unpermitted commands');
  check(sent.length === 1, 'exactly one explicitly authorized memory-only command; no data persisted');
  check(blocked.length === 0, 'no fetch, sockets, database bridge, storage, subprocess or external I/O attempted');
  check(domErrors.length === 0, 'jsdom reports no runtime/resource errors');
  await active?.close();
  window.close();
  log(`RESULT PASS checks=${checks} authorizedMemoryCommands=${JSON.stringify(sent)} unauthorized=${unauthorized.length} externalIO=${blocked.length}`);
}
main().catch(async error => {
  log(`RESULT FAIL ${error.stack || error}`);
  try { await active?.close(); window.close(); } catch {}
  process.exitCode = 1;
}).finally(() => {
  // The requested analysis log is the sole runtime file write.
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, `\n=== ${new Date().toISOString()} ===\n${lines.join('\n')}\n`);
});
