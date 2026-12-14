import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import esbuild from 'esbuild';
import { z } from 'zod';
import { parse, find, one, sha, applyEdits, checkNewBindings } from '../orders-reliability-20261211/native_analysis.mjs';
export { parse, find, one, sha, applyEdits, checkNewBindings, ts };
export const root = '/home/ubuntu/work/order-entry-shortcuts-20261214';
export const repo = process.env.PLATFORM_REPO || '/home/ubuntu/platform';
export const baseline = process.env.CURRENT_BASELINE_DIR || path.join(root, 'baseline');
export const out = process.env.BACKEND_OUT_DIR || path.join(root, 'output/backend');
export const release = '/opt/releases/20261110-customer-workbench-b7f3a2a7e317';
export const runtimeName = 'companyStock.contracts.fc44d6288019533ae514d4cc15066ad4b8d2cc9a1c82a9ebc544f4190dc41d6a.runtime.mjs';
export const activeName = 'inboundPackage.8a83e667380a6daf0490420f.runtime.mjs';
export const baselineHashes = { front: '7dc57ac5db81906ce07a0abd397a444658d4a8ab5465e573e9b7c5b34734aa96', admin: '254bf314a301dc19c027244e201bceded4873b6b78e6b46ec377d9b7eb19acfa', contracts: 'fc44d6288019533ae514d4cc15066ad4b8d2cc9a1c82a9ebc544f4190dc41d6a', active: '8a83e667380a6daf0490420f86b47173e0930648d2ae58df0ef6ab16045dd5f0' };
export const sourcePaths = ['shared/crmSalesOrders.ts', 'server/services/crmSalesOrders.ts', 'server/services/crmCompanyStockSalesOrders.ts'];
export function sources() { return Object.fromEntries(sourcePaths.map(p => [p, fs.readFileSync(path.join(repo, p), 'utf8')])); }
export function sourceHashes(s) { return Object.fromEntries(Object.entries(s).map(([p, text]) => [p, sha(text)])); }
export function sourceParse(text, name) { const a = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS); assert.equal(a.parseDiagnostics.length, 0); return a; }
export const property = (obj, name) => obj.properties?.find(p => ts.isPropertyAssignment(p) && p.name.text === name)?.initializer;
export function assigned(root, name) {
  return one(find(root, n => (ts.isVariableDeclaration(n) && n.name?.text === name && n.initializer) || (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && n.left.getText(root) === name)), 'assignment ' + name);
}
export function initializer(n) { return ts.isBinaryExpression(n) ? n.right : n.initializer; }
export function sharedSlots(ast) {
  const slots = {};
  for (const name of ['canonicalSalesOrderCreatePayload', 'canonicalCompanyStockCreatePayload']) {
    const f = one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === name), name);
    slots[name + '.customerConfirmed'] = one(find(f, n => ts.isPropertyAssignment(n) && n.name.text === 'customerConfirmed'), name + ' property').initializer;
  }
  for (const name of ['salesOrderCreateSchema', 'companyStockOrderShape']) {
    const init = initializer(assigned(ast, name));
    for (const key of ['confirmationNote', 'customerConfirmed']) slots[name + '.' + key] = one(find(init, n => ts.isPropertyAssignment(n) && n.name.text === key), name + '.' + key).initializer;
  }
  return slots;
}
export function auditSlot(ast, company) {
  const objects = find(ast, n => ts.isObjectLiteralExpression(n) && property(n, 'action')?.text === 'created' && property(n, 'note'));
  return one(objects.filter(o => {
    const note = property(o, 'note');
    return find(note, n => (ts.isTemplateHead(n) || ts.isNoSubstitutionTemplateLiteral(n)) && n.text.includes(company ? '公司库存；' : '已与客户确认后录入；')).length;
  }), (company ? 'company' : 'demand') + ' created audit').properties.find(p => p.name?.text === 'note').initializer;
}
export function compileExpression(node, ast, zAlias = 'z') {
  const transformed = ts.transform(node, [context => root => ts.visitNode(root, function visit(n) {
    if (ts.isIdentifier(n) && n.text === 'z') return zAlias.split('.').slice(1).reduce((expr, part) => ts.factory.createPropertyAccessExpression(expr, part), ts.factory.createIdentifier(zAlias.split('.')[0]));
    return ts.visitEachChild(n, visit, context);
  })]);
  const printed = ts.createPrinter().printNode(ts.EmitHint.Expression, transformed.transformed[0], ast);
  transformed.dispose();
  const js = esbuild.transformSync('const __expression = (' + printed + ');', { loader: 'ts', target: 'node22', format: 'esm', charset: 'ascii' }).code;
  const result = parse(js, 'source-expression.js');
  return one(find(result, n => ts.isVariableDeclaration(n) && n.name.text === '__expression'), 'compiled expression').initializer.getText(result);
}
export function readBaselines() {
  const result = { front: fs.readFileSync(path.join(baseline, 'front-index.js'), 'utf8'), admin: fs.readFileSync(path.join(baseline, 'admin-index.js'), 'utf8'), contracts: fs.readFileSync(path.join(baseline, 'admin-runtime', runtimeName), 'utf8'), active: fs.readFileSync(path.join(baseline, 'front-runtime', activeName), 'utf8') };
  for (const [key, code] of Object.entries(result)) assert.equal(sha(code), baselineHashes[key], key + ' baseline mismatch');
  const adminAST = parse(result.admin, 'admin-index.js');
  const imp = one(adminAST.statements.filter(n => ts.isImportDeclaration(n) && n.importClause?.namedBindings?.name?.text === '__companyStockContracts'), 'admin contracts import');
  assert.equal(imp.moduleSpecifier.text, '../runtime/' + runtimeName);
  return result;
}
export const exportedNames = ['salesOrderCreateSchema', 'salesOrderCompanyStockCreateSchema', 'salesOrderCompanyStockPreviewSchema', 'canonicalSalesOrderCreatePayload', 'canonicalCompanyStockCreatePayload'];
export function extractFront(code) {
  const ast = parse(code, 'front-vm.js');
  const begin = one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === 'isCalendarDate2'), 'front shared start');
  const init = one(find(ast, n => ts.isVariableDeclaration(n) && n.name?.text === 'init_crmSalesOrders'), 'shared initializer');
  let statement = init; while (statement.parent !== ast) statement = statement.parent;
  const section = code.slice(begin.getStart(ast), statement.end);
  assert(!find(parse(section), n => ts.isImportDeclaration(n) || (ts.isCallExpression(n) && ['fetch', 'require'].includes(n.expression.getText()))).length, 'pure shared VM section only');
  const context = vm.createContext({ z25: z, __esm: object => () => { const fn = Object.values(object)[0]; fn(); } });
  vm.runInContext(section + '\ninit_crmSalesOrders(); globalThis.__contracts = {' + exportedNames.join(',') + '};', context, { timeout: 5000 });
  return { api: context.__contracts, sectionHash: sha(section), start: begin.getStart(ast), end: statement.end };
}
export function extractContracts(code) {
  const ast = parse(code, 'contracts-vm.js'), edits = [];
  for (const s of ast.statements) {
    if (ts.isImportDeclaration(s)) {
      assert.equal(s.moduleSpecifier.text, 'zod', 'no non-pure contracts import allowed');
      edits.push({ start: s.getStart(ast), end: s.end, text: '', label: 'remove pure zod import for VM' });
    }
    if (ts.isExportDeclaration(s)) edits.push({ start: s.getStart(ast), end: s.end, text: 'globalThis.__contracts = {' + exportedNames.join(',') + '};', label: 'VM exports' });
  }
  assert.equal(edits.length, 4, 'three zod imports and one export');
  const pure = applyEdits(code, edits).output;
  const context = vm.createContext({ z, z2: z, z3: z });
  vm.runInContext(pure, context, { timeout: 5000 });
  return { api: context.__contracts, sectionHash: sha(code) };
}
export function evaluateNote(code, company, input) {
  const ast = parse(code, 'audit-expression.js'), expr = auditSlot(ast, company).getText(ast);
  return vm.runInNewContext('(' + expr + ')', { input }, { timeout: 1000 });
}

export function extractActive(code) {
  const ast = parse(code, 'active-package.js');
  const begin = one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === 'isCalendarDate'), 'active shared start');
  const init = one(find(ast, n => ts.isVariableDeclaration(n) && n.name?.text === 'init_crmSalesOrders'), 'active shared init');
  let statement = init; while (!ts.isVariableStatement(statement)) statement = statement.parent;
  const section = code.slice(begin.getStart(ast), statement.end);
  const a = parse(section, 'isolated-active-shared.js');
  for (const c of find(a, n => ts.isCallExpression(n) && n.expression.getText(a) === 'require')) assert.equal(c.arguments[0]?.text, 'zod', 'active shared section may require zod only');
  assert(!find(a, n => ts.isImportDeclaration(n) || (ts.isCallExpression(n) && n.expression.getText(a) === 'fetch')).length);
  const context = vm.createContext({ require: name => { assert.equal(name, 'zod'); return { z }; }, __esm: object => () => Object.values(object)[0]() });
  vm.runInContext(section + '\ninit_crmSalesOrders(); globalThis.__contracts = {' + exportedNames.join(',') + ', calculateSalesOrderAmounts};', context, { timeout: 5000 });
  return { api: context.__contracts, sectionHash: sha(section), start: begin.getStart(ast), end: statement.end };
}
export function traceGraph(front, active, admin) {
  const f = parse(front, 'front-graph.js'), a = parse(active, 'active-graph.js'), m = parse(admin, 'admin-graph.js');
  const imported = one(f.statements.filter(n => ts.isImportDeclaration(n) && n.moduleSpecifier.text === '../runtime/' + activeName), 'active package import');
  const overwrite = one(find(f, n => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && n.left.getText(f) === 'crmSalesOrderRouter' && n.right.getText(f) === '__inboundPackageRuntime.crmSalesOrderRouter'), 'active CRM override');
  const app = initializer(assigned(f, 'appRouter'));
  assert(overwrite.end < app.getStart(f));
  assert.equal(property(app.arguments[0], 'crmSalesOrder').getText(f), 'crmSalesOrderRouter');
  const callers = one(find(f, n => ts.isFunctionDeclaration(n) && n.name?.text === 'buildCallers'), 'internal command callers');
  assert(callers.getText(f).includes('crmSalesOrderRouter.createCaller(context)'));
  const router = initializer(assigned(a, 'crmSalesOrderRouter'));
  const shape = router.arguments[0];
  const routes = {};
  for (const [route, schema, service] of [['create', 'salesOrderCreateSchema', 'createSalesOrder'], ['previewCompanyStock', 'salesOrderCompanyStockPreviewSchema', 'previewSalesOrderCompanyStock'], ['createCompanyStock', 'salesOrderCompanyStockCreateSchema', 'createSalesOrderCompanyStock']]) {
    const expr = property(shape, route), text = expr.getText(a);
    assert(text.includes('.input(' + schema + ')') && text.includes(service + '(scopeFor(ctx), input)'));
    routes[route] = { schema, service, expression: text, start: expr.getStart(a), end: expr.end };
  }
  const wrappers = Object.fromEntries(['checkedCreate', 'parse', 'createSalesOrder', 'previewCompanyStock', 'createCompanyStock'].map(name => {
    const n = one(find(a, n => ts.isFunctionDeclaration(n) && n.name?.text === name), 'active ' + name);
    return [name, { start: n.getStart(a), end: n.end, sha256: sha(n.getText(a)), prefix: n.body.statements.slice(0, name === 'createSalesOrder' ? 5 : 3).map(s => s.getText(a)).join('\n') }];
  }));
  assert(wrappers.checkedCreate.prefix.includes('salesOrderCreateSchema.safeParse(rawInput)'));
  assert(wrappers.createSalesOrder.prefix.includes('checkedCreate(rawInput)'));
  assert(wrappers.createCompanyStock.prefix.includes('parse(salesOrderCompanyStockCreateSchema, rawInput)'));
  assert(wrappers.previewCompanyStock.prefix.includes('parse(salesOrderCompanyStockPreviewSchema, rawInput)'));
  assert(wrappers.createSalesOrder.prefix.includes('canonicalSalesOrderCreatePayload(input)'));
  assert(wrappers.createCompanyStock.prefix.includes('canonicalCompanyStockCreatePayload(input)'));
  const maps = initializer(assigned(m, '__companyStockAdded_COMPANY_STOCK_BUSINESS_INPUT_SCHEMAS'));
  for (const [key, schema] of [['crmSalesOrder.previewCompanyStock', 'salesOrderCompanyStockPreviewSchema'], ['crmSalesOrder.createCompanyStock', 'salesOrderCompanyStockCreateSchema']]) assert.equal(property(maps, key).getText(m), '__companyStockContracts.' + schema);
  // The runtime is self-contained for CRM; local runtime imports/relative requires cannot hide another schema.
  const relative = find(a, n => (ts.isImportDeclaration(n) && n.moduleSpecifier.text.startsWith('.')) || (ts.isCallExpression(n) && n.expression.getText(a) === 'require' && n.arguments[0]?.text?.startsWith('.')));
  assert.equal(relative.length, 0, 'active package must not hide a relative CRM runtime dependency');
  return { import: { path: imported.moduleSpecifier.text, offset: imported.getStart(f) }, override: { expression: overwrite.getText(f), start: overwrite.getStart(f), end: overwrite.end }, appRouterOffset: app.getStart(f), internalBusinessCallerUsesSameOverriddenRouter: true, routes, serviceReparse: wrappers, activePackageHasNoRelativeRuntimeDependency: true, adminContractsPath: '../runtime/' + runtimeName, adminDemandCreatePassThroughUnknown: true };
}
export function extractServiceGate(code, api) {
  const ast = parse(code, 'service-gate.js');
  const names = ['checkedCreate', 'parse', 'createSalesOrder', 'previewCompanyStock', 'createCompanyStock'];
  const declarations = names.map(name => one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === name), 'service gate ' + name).getText(ast)).join('\n');
  const hit = [], sentinel = Object.assign(new Error('OFFLINE_DB_GATE_NO_CONNECTION'), { code: 'OFFLINE_DB_GATE' });
  class PureTRPCError extends Error { constructor(options) { super(options.message); this.code = options.code; } }
  const gate = async () => { hit.push('db-gate'); throw sentinel; };
  const hashed = [];
  const hash = value => { const result = sha(JSON.stringify(value)); hashed.push(result); return result; };
  const context = vm.createContext({ ...api, requireDb2: gate, db: gate, hashPayload: hash, hash5: hash, import_server18: { TRPCError: PureTRPCError }, import_server16: { TRPCError: PureTRPCError } });
  vm.runInContext(declarations + '\nglobalThis.__services = { createSalesOrder, previewCompanyStock, createCompanyStock };', context, { timeout: 5000 });
  return { services: context.__services, hit, hashed, sentinel, declarationsHash: sha(declarations) };
}
