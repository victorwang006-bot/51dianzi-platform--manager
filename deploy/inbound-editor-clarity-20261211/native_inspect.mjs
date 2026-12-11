import assert from 'node:assert/strict';
import ts from 'typescript';
import { parse, find, one, sha } from './common.mjs';
import { dependencyBridge as oldDependencyBridge } from '../inbound-document-20261211/native_inspect.mjs';
export const location = (native, node) => ({ name: node.name?.text || '<native>', start: node.getStart(native.ast), end: node.end, sha256: sha(node.getText(native.ast)) });
const scopeOf = n => n.parent?.parent?.parent;
export function inspectNative(base) {
  const ast = parse(base);
  // Never choose the nested, previously compiled InboundManagement leaf.
  const list = one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === 'ha' && n.body && n.getText(ast).includes('__id12_listModule')), 'current ha contains__id12_listModule wrapper');
  const factory = list.parent;
  assert(ts.isBlock(factory) && (ts.isArrowFunction(factory.parent) || ts.isFunctionExpression(factory.parent)), 'ha must be in a native factory');
  const directFunction = name => one(find(factory, n => ts.isFunctionDeclaration(n) && n.name?.text === name && n.parent === factory), 'same native factory function ' + name);
  const directVariable = name => one(find(factory, n => ts.isVariableDeclaration(n) && n.name?.text === name && scopeOf(n) === factory), 'same native factory variable ' + name);
  const dialog = directFunction('__i2_Dialog'), bulk = directFunction('go');
  assert(dialog.getText(ast).includes('__id12_editorModule'), 'current editor wrapper required');
  assert(bulk.getText(ast).includes('defaultBuyerUserId'), 'actual current Bulk required');
  const ancestors = []; for (let n = factory; n; n = n.parent) ancestors.push(n);
  const enclosingSnapshot = name => one(find(ast, n => ts.isVariableDeclaration(n) && n.name?.text === name && ts.isObjectLiteralExpression(n.initializer) && ancestors.includes(scopeOf(n)) && n.end < factory.getStart(ast)), 'lexically enclosing native ' + name);
  const snapshot = enclosingSnapshot('__csLive'), pi = enclosingSnapshot('__piLive');
  const exports = {}, snapshotValues = {};
  for (const p of snapshot.initializer.properties) {
    assert(ts.isPropertyAssignment(p), 'explicit CS snapshot properties required');
    exports[p.name.text] = `__csLive[${JSON.stringify(p.name.text)}]`;
    snapshotValues[p.name.text] = p.initializer.getText(ast);
  }
  const piValues = {};
  for (const p of pi.initializer.properties) { assert(ts.isPropertyAssignment(p)); piValues[p.name.text] = p.initializer.getText(ast); }
  for (const name of ['React','bridge_0_trpc','uiDialog','uiDialogContent','uiDialogHeader','uiDialogTitle','CustomerCreateForm']) assert(piValues[name], 'native pi key missing ' + name);
  const react = directVariable('d');
  assert.equal(react.initializer.getText(ast), 'He(qa())', 'original native React initializer must remain d = He(qa())');
  const trpcKey = one(Object.keys(exports).filter(k => k.endsWith('/api/business-trpc::trpc')), 'actual native trpc snapshot key');
  assert.equal(snapshotValues[trpcKey], '__piLive.bridge_0_trpc', 'CS tRPC must point at existing pi provider, not a replacement registry');
  for (const name of ['Ue','Kn']) {
    const binding = directVariable(name);
    assert(ts.isElementAccessExpression(binding.initializer) && binding.initializer.expression.getText(ast) === '__csLive' && binding.initializer.argumentExpression.text === trpcKey, 'original ' + name + ' must resolve the SAME CS trpc snapshot');
  }
  const stockScope = directFunction('ht'), stockAction = directFunction('jn'), stockForm = directFunction('qn');
  assert(stockScope.getText(ast).includes('contextVerification') && stockScope.getText(ast).includes('isAuthenticated'), 'original stock identity hook required');
  for (const n of [stockAction,stockForm]) assert(find(n, x => ts.isCallExpression(x) && x.expression.getText(ast) === 'ht').length === 1, 'native stock action must use ht');
  const bridge = { React:'d', trpc:'Ue', useCompanyStockScope:'ht', CompanyStockReconciliationAction:'jn', CompanyStockReconciliationForm:'qn', InboundOrderEditor:'__i2_Dialog', BulkInboundForm:'go', CustomerCreateForm:'__piLive.CustomerCreateForm', Dialog:'__piLive.uiDialog', DialogContent:'__piLive.uiDialogContent', DialogHeader:'__piLive.uiDialogHeader', DialogTitle:'__piLive.uiDialogTitle' };
  const canonicalList = one(find(list, n => ts.isFunctionDeclaration(n) && n.name?.text === 'InboundManagement'), 'existing nested canonical InboundManagement (protected)');
  for (const name of ['React','trpc','useCompanyStockScope','CompanyStockReconciliationAction','CompanyStockReconciliationForm','InboundOrderEditor','BulkInboundForm']) {
    const alias = one(find(list, n => ts.isVariableDeclaration(n) && n.name?.text === name && n.initializer && n.end < canonicalList.getStart(ast)), 'existing ha native bridge alias ' + name);
    assert.equal(alias.initializer.getText(ast), bridge[name], 'current ha native alias must agree with actual factory binding ' + name);
  }
  const editorReact = one(find(dialog, n => ts.isVariableDeclaration(n) && n.name?.text === '__id12_React'), 'original editor React alias');
  assert.equal(editorReact.initializer.getText(ast), 'd');
  const bulkReact = one(find(bulk, n => ts.isVariableDeclaration(n) && n.name?.text === 'React'), 'original bulk React alias');
  const bulkTrpc = one(find(bulk, n => ts.isVariableDeclaration(n) && n.name?.text === 'trpc'), 'original bulk trpc alias');
  assert.equal(bulkReact.initializer.getText(ast), 'd'); assert.equal(bulkTrpc.initializer.getText(ast), 'Kn');
  const xlsx = one([...new Set(find(bulk, n => ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword).map(n => { assert(ts.isStringLiteral(n.arguments[0])); return n.arguments[0].text; }))], 'unchanged native Bulk XLSX dynamic asset');
  assert(xlsx.startsWith('/assets/') && xlsx.endsWith('.js'), 'native XLSX immutable public asset required');
  const sales = [...base.matchAll(/\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g)].map(m => ({start:m.index,end:m.index+m[0].length,sha256:sha(m[0])}));
  assert.equal(sales.length, 2);
  const mall = one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === 'uI' && n.getText(ast).includes('__or11_outboundModule')), 'current 486 mall wrapper');
  const supplier = directFunction('__i2_SupplierPicker');
  return { ast, factory, list, canonicalList, dialog, bulk, snapshot, pi, exports, bridge, xlsx,
    dependencyProof: { anchor:'ha contains__id12_listModule; editor/go direct siblings in same native factory', factoryStart:factory.getStart(ast), factoryEnd:factory.end, reactInitializer:react.getText(ast), trpcInitializer:directVariable('Ue').getText(ast), originalBulkTrpcInitializer:directVariable('Kn').getText(ast), trpcSnapshotKey:trpcKey, trpcSnapshotValue:snapshotValues[trpcKey], piProviderValue:piValues.bridge_0_trpc, originalEditorReact:'d', originalBulkReact:'d', originalBulkTrpc:'Kn -> same CS key as Ue', existingHaAliasesVerified:true, nativeSnapshotSha256:sha(snapshot.getText(ast)), nativePiSha256:sha(pi.getText(ast)), snapshotValues, piValues },
    protected:{list:location({ast},list),mall:location({ast},mall),sales,snapshot:location({ast},snapshot),pi:location({ast},pi),supplier:location({ast},supplier),stock:[stockScope,stockAction,stockForm].map(n=>location({ast},n))} };
}
export function dependencyBridge(native, importPath, name) { return oldDependencyBridge(native, importPath, name); }
