import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import ts from 'typescript';

export const sha = value => crypto.createHash('sha256').update(value).digest('hex');
export function parse(source, filename = 'native.js') {
  const ast = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.equal(ast.parseDiagnostics.length, 0, 'ESM AST parse: ' + ast.parseDiagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; '));
  return ast;
}
export function find(root, test) {
  const result = [];
  function visit(node) { if (test(node)) result.push(node); ts.forEachChild(node, visit); }
  visit(root); return result;
}
export function one(items, label) { assert.equal(items.length, 1, `${label}: expected exactly one AST match, found ${items.length}`); return items[0]; }
const text = (node, ast) => node.getText(ast);
function prop(object, key) {
  if (!object || !ts.isObjectLiteralExpression(object)) return undefined;
  return object.properties.find(p => ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === key)?.initializer;
}
function ancestor(node, test) { for (let p = node.parent; p; p = p.parent) if (test(p)) return p; }
function nearestFunction(node) { return ancestor(node, n => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n)); }
function infoCall(root, ast, prefix) {
  return one(find(root, n => ts.isCallExpression(n) && prop(n.arguments[0], 'module')?.text === 'sales' && prop(n.arguments[0], 'refs')?.getText(ast).includes(prefix)), `native sales notification hook (${prefix})`);
}
function scopeFromInfo(root, call, ast) {
  const scope = prop(call.arguments[0], 'scope');
  const merchant = one(find(scope, n => ts.isPropertyAccessExpression(n) && n.name.text === 'merchantId'), 'native merchantId in hook scope');
  assert(ts.isIdentifier(merchant.expression), 'native scope object must be an identifier');
  const binding = one(find(root, n => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === merchant.expression.text), 'native scope initializer');
  assert(ts.isCallExpression(binding.initializer) && binding.initializer.arguments.length === 0, 'native scope must originate from a zero-argument hook');
  return text(binding.initializer.expression, ast);
}
function jsxCalls(root) {
  return find(root, n => ts.isCallExpression(n) && n.arguments.length >= 2 && (ts.isIdentifier(n.arguments[0]) || ts.isPropertyAccessExpression(n.arguments[0])) && ts.isObjectLiteralExpression(n.arguments[1]));
}
function jsxBy(root, ast, test, label) {
  return text(one(jsxCalls(root).filter(c => test(c.arguments[1], c)), label).arguments[0], ast);
}
function getIcon(root, ast, label) {
  const buttons = find(root, n => ts.isCallExpression(n) && n.arguments[0]?.text === 'button' && ts.isObjectLiteralExpression(n.arguments[1]) && find(n.arguments[1], x => ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x)).some(x => label === '导出' ? x.text.includes(label) : x.text === label));
  const button = one(buttons.filter(n => prop(n.arguments[1], 'type')?.text === 'button'), `native ${label} button`);
  return jsxBy(button, ast, p => Boolean(prop(p, 'className')), `native ${label} icon`);
}
function nativeMapForSales(block, ast) {
  const aliases = new Map(find(ast, n => ts.isVariableDeclaration(n) && n.getStart(ast) >= block.start && n.end <= block.end && ts.isIdentifier(n.name) && n.initializer).map(n => [n.name.text, text(n.initializer, ast)]));
  const names = {
    React: '__sv2_React', trpc: '__sv2_trpc', useAuth: '__sv2_useAuth', useCompanyStockScope: '__sv2_useScope',
    Button: '__sv2_ButtonComp', Dialog: '__sv2_Dialog', DialogContent: '__sv2_Content', DialogHeader: '__sv2_Header', DialogTitle: '__sv2_Title',
    SalesCustomerPicker: '__sv2_Customer', CustomerCreateForm: '__sv2_CustomerCreateForm', CompanyStockShipmentForm: '__sv2_StockDelivery',
  };
  const map = {};
  for (const [key, alias] of Object.entries(names)) { assert(aliases.has(alias), `missing current block native alias ${alias}`); map[key] = aliases.get(alias); }
  // Locate the actual legacy page in this lexical factory, not a guessed minified hook name.
  const fn = nearestFunction(one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === '__sv2_Page' && n.getStart(ast) >= block.start && n.end <= block.end), 'current sales page'));
  assert(fn, 'sales block must live in a private native factory');
  const legacy = one(find(fn, n => ts.isFunctionDeclaration(n) && n.name?.text === '__sv2_LegacyDn'), 'legacy CRM sales page in same factory');
  const call = infoCall(legacy, ast, 'crm-sales:');
  map.useAdminNewInformationContextRows = text(call.expression, ast);
  map.useBusinessScope = scopeFromInfo(legacy, call, ast);
  const scopeObjects = find(fn, n => ts.isVariableDeclaration(n) && n.initializer && ts.isObjectLiteralExpression(n.initializer) && n.initializer.properties.some(p => ts.isPropertyAssignment(p) && p.name.getText(ast).includes('BusinessScope::useBusinessScope')));
  // The snapshot table can belong to an enclosing factory, rather than the nested compiled IIFE.
  for (let parent = fn; parent && !map.AdminNewInformationRowBadge; parent = parent.parent) {
    if (!(ts.isSourceFile(parent) || ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent) || ts.isArrowFunction(parent))) continue;
    const tables = find(parent, n => ts.isVariableDeclaration(n) && n.initializer && ts.isObjectLiteralExpression(n.initializer) && ts.isIdentifier(n.name) && n.name.text === '__csLive' && n.getStart(ast) < block.start);
    const table = tables.filter(t => t.end < block.start).sort((a, b) => b.end - a.end)[0];
    if (!table) continue;
    for (const p of table.initializer.properties) {
      if (!ts.isPropertyAssignment(p) || !ts.isStringLiteral(p.name)) continue;
      if (p.name.text.endsWith('BusinessScope::businessStorageScope')) map.businessStorageScope = `${table.name.text}[${JSON.stringify(p.name.text)}]`;
      if (p.name.text.endsWith('AdminNewInformationBadge::AdminNewInformationRowBadge')) map.AdminNewInformationRowBadge = `${table.name.text}[${JSON.stringify(p.name.text)}]`;
    }
  }
  return { map, legacyName: legacy.name.text, legacyStart: legacy.getStart(ast), nativeInfoCallee: map.useAdminNewInformationContextRows, nativeScopeCallee: map.useBusinessScope };
}
export function analyzeNative(base) {
  const ast = parse(base);
  const salesBlocks = [...base.matchAll(/\/\* __sv2_sales_BEGIN ([a-f0-9]+) \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g)].map(m => ({ start: m.index, end: m.index + m[0].length, oldRuntimeHash: m[1], oldText: m[0] }));
  assert.equal(salesBlocks.length, 2, 'exactly two current canonical sales blocks required');
  for (const block of salesBlocks) Object.assign(block, nativeMapForSales(block, ast));
  const outbound = one(find(ast, n => ts.isFunctionDeclaration(n) && n.body && n.getText(ast).includes('OutboundManagement.tsx:') && n.getText(ast).includes('.order.sellerOrders.useQuery(')), 'actual native OutboundManagement function');
  const query = one(find(outbound, n => ts.isCallExpression(n) && n.expression.getText(ast).endsWith('.order.sellerOrders.useQuery')), 'native sellerOrders query');
  const trpc = text(query.expression.expression.expression.expression, ast);
  const reactRoots = [...new Set(find(outbound, n => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'useState').map(n => text(n.expression.expression, ast)))];
  const React = one(reactRoots, 'native Outbound React hooks instance');
  const call = infoCall(outbound, ast, 'order:');
  const map = { React, trpc, useAdminNewInformationContextRows: text(call.expression, ast), useBusinessScope: scopeFromInfo(outbound, call, ast) };
  const returns = outbound.body.statements.filter(ts.isReturnStatement);
  const returnCall = one(returns, 'native Outbound final return').expression;
  assert(ts.isCallExpression(returnCall) && ts.isIdentifier(returnCall.arguments[0]), 'native layout return must be a JSX call');
  map.PlatformLayout = text(returnCall.arguments[0], ast);
  map.AdminPage = jsxBy(outbound, ast, p => prop(p, 'data-testid')?.text === 'sales-order-inventory-style', 'native AdminPage');
  map.AdminFilterBar = jsxBy(outbound, ast, p => prop(p, 'className')?.text?.includes('sales-order-filter-card'), 'native AdminFilterBar');
  map.AdminDataPanel = jsxBy(outbound, ast, p => prop(p, 'id')?.text === 'sales-order-panel', 'native AdminDataPanel');
  map.WaybillOcrUploader = jsxBy(outbound, ast, p => Boolean(prop(p, 'onApply') && prop(p, 'orderId')), 'native WaybillOcrUploader');
  map.LogisticsDialog = jsxBy(outbound, ast, p => Boolean(prop(p, 'orderNo') && prop(p, 'onClose') && prop(p, 'orderId')), 'native LogisticsDialog');
  map.AdminNewInformationRowBadge = jsxBy(outbound, ast, (p, c) => Boolean(prop(p, 'isNew') && c.getText(ast).includes('getRow')), 'native NewInformation badge');
  map.ChevronDown = getIcon(outbound, ast, '更多筛选');
  map.Search = getIcon(outbound, ast, '筛选');
  map.Download = getIcon(outbound, ast, '导出');
  const toastRoots = [...new Set(find(outbound, n => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'success' && ts.isIdentifier(n.expression.expression)).map(n => text(n.expression.expression, ast)))];
  map.toast = one(toastRoots, 'native toast instance');
  const imports = find(outbound, n => ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword);
  // The current exporter is a sibling helper: locate it by its native export button callee.
  const exportCalls = find(outbound, n => ts.isAwaitExpression(n) && ts.isCallExpression(n.expression) && ts.isIdentifier(n.expression.expression));
  const exportCall = one(exportCalls, 'native exportToExcel call');
  const exporter = one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === exportCall.expression.expression.text), 'native Excel exporter helper');
  const xlsx = one(find(exporter, n => ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(n.arguments[0])).map(n => n.arguments[0].text), 'native immutable XLSX asset');
  assert(xlsx.startsWith('./') && xlsx.endsWith('.js'), 'native XLSX must be a sibling immutable JS asset');
  const protectedFunctions = find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text?.startsWith('__i2')).map(n => ({ name: n.name.text, sha256: sha(n.getText(ast)), bytes: Buffer.byteLength(n.getText(ast)) }));
  const protectedMarkers = [...base.matchAll(/\/\*[^\n]*(?:__i2|combobox|compactUI)[^\n]*\*\/[\s\S]*?\/\*[^\n]*END[^\n]*\*\//g)].map(m => ({ start: m.index, bytes: Buffer.byteLength(m[0]), sha256: sha(m[0]) }));
  const comboFunctions = new Map();
  for (const literal of find(ast, n => ts.isStringLiteral(n) && (n.text === 'combobox' || n.text.includes('i2-supplier-combobox')))) {
    const owner = nearestFunction(literal);
    if (owner) comboFunctions.set(owner.getStart(ast), owner);
  }
  const protectedCombobox = [...comboFunctions.values()].map(n => ({ name: n.name?.text || '<private-combobox-function>', start: n.getStart(ast), end: n.end, bytes: Buffer.byteLength(n.getText(ast)), sha256: sha(n.getText(ast)) }));
  return { ast, salesBlocks, outbound: { start: outbound.getStart(ast), end: outbound.end, name: outbound.name.text, map, xlsx, oldText: outbound.getText(ast) }, protectedFunctions, protectedMarkers, protectedCombobox };
}

export function applyEdits(base, edits) {
  edits.sort((a, b) => a.start - b.start);
  let cursor = 0, output = '', unchanged = [];
  for (const edit of edits) {
    assert(edit.start >= cursor && edit.end >= edit.start, `overlapping edit ${edit.label}`);
    const gap = base.slice(cursor, edit.start);
    unchanged.push({ oldStart: cursor, oldEnd: edit.start, newStart: output.length, newEnd: output.length + gap.length, bytes: Buffer.byteLength(gap), sha256: sha(gap) });
    output += gap; edit.newStart = output.length; output += edit.text; edit.newEnd = output.length;
    edit.oldText = base.slice(edit.start, edit.end); cursor = edit.end;
  }
  const gap = base.slice(cursor); unchanged.push({ oldStart: cursor, oldEnd: base.length, newStart: output.length, newEnd: output.length + gap.length, bytes: Buffer.byteLength(gap), sha256: sha(gap) }); output += gap;
  let restored = output;
  for (const e of [...edits].reverse()) restored = restored.slice(0, e.newStart) + e.oldText + restored.slice(e.newEnd);
  assert(Buffer.from(restored).equals(Buffer.from(base)), 'FULL BWP byte restoration failed');
  for (const segment of unchanged) assert.equal(sha(output.slice(segment.newStart, segment.newEnd)), segment.sha256, 'unchanged segment hash mismatch');
  return { output, unchanged, restoredSha256: sha(restored), restoredByteEqual: true };
}

export function checkNewBindings(source, ranges) {
  const filename = '/__orders_reliability_binding_check__.js';
  const options = { allowJs: true, checkJs: true, noEmit: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, noResolve: true, skipLibCheck: true };
  const host = ts.createCompilerHost(options), originalGet = host.getSourceFile.bind(host);
  const ast = parse(source, filename);
  host.getSourceFile = (name, language, onError, createNew) => name === filename ? ast : originalGet(name, language, onError, createNew);
  host.fileExists = ((original) => name => name === filename || original(name))(host.fileExists.bind(host));
  const program = ts.createProgram([filename], options, host), checker = program.getTypeChecker();
  const unbound = [], checked = new Set();
  function reference(node) {
    const p = node.parent;
    if (ts.isPropertyAccessExpression(p) && p.name === node) return false;
    if ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p)) && p.name === node) return false;
    if (ts.isBindingElement(p) && p.propertyName === node) return false;
    if ((ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isClassDeclaration(p) || ts.isBindingElement(p)) && p.name === node) return false;
    if (ts.isBreakStatement(p) || ts.isContinueStatement(p) || ts.isLabeledStatement(p)) return false;
    return true;
  }
  const globals = new Set(['undefined', 'globalThis', 'NaN', 'Infinity']);
  for (const node of find(ast, n => ts.isIdentifier(n) && ranges.some(r => n.getStart(ast) >= r.newStart && n.end <= r.newEnd))) {
    if (!reference(node) || globals.has(node.text)) continue;
    checked.add(node.text);
    if (!checker.getSymbolAtLocation(node)) unbound.push({ name: node.text, offset: node.getStart(ast), context: source.slice(Math.max(0, node.getStart(ast) - 50), node.end + 50) });
  }
  assert.equal(unbound.length, 0, 'unbound identifiers in new compiled ranges: ' + JSON.stringify(unbound.slice(0, 30)));
  return { checkedReferenceNames: [...checked].sort(), unboundIdentifiers: [], method: 'TypeScript full-native lexical symbol resolver; all inserted reference identifiers checked' };
}
