import assert from 'node:assert/strict';
import ts from 'typescript';
import { parse, find, one, sha } from '../inbound-editor-clarity-20261211/common.mjs';
import { dependencyBridge as oldDependencyBridge } from '../inbound-document-20261211/native_inspect.mjs';

export const location = (native, node) => ({
  name: node.name?.text || '<native>',
  start: node.getStart(native.ast),
  end: node.end,
  sha256: sha(node.getText(native.ast)),
});

const scopeOf = n => n.parent?.parent?.parent;

export function inspectNative(base) {
  const ast = parse(base);
  const list = one(
    find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === 'ha' && n.body && n.getText(ast).includes('__ill12_listModule')),
    'current ha contains __ill12_listModule wrapper',
  );
  const factory = list.parent;
  assert(ts.isBlock(factory) && (ts.isArrowFunction(factory.parent) || ts.isFunctionExpression(factory.parent)), 'ha must be in a native factory');
  const directFunction = name => one(find(factory, n => ts.isFunctionDeclaration(n) && n.name?.text === name && n.parent === factory), 'same native factory function ' + name);
  const directVariable = name => one(find(factory, n => ts.isVariableDeclaration(n) && n.name?.text === name && scopeOf(n) === factory), 'same native factory variable ' + name);

  const dialog = directFunction('__i2_Dialog');
  const bulk = directFunction('go');
  assert(dialog.getText(ast).includes('__ill12_editorModule'), 'current editor wrapper required');
  assert(bulk.getText(ast).includes('__ill12_bulkModule'), 'current bulk wrapper required');

  const ancestors = [];
  for (let n = factory; n; n = n.parent) ancestors.push(n);
  const enclosingSnapshot = name =>
    one(
      find(ast, n => ts.isVariableDeclaration(n) && n.name?.text === name && ts.isObjectLiteralExpression(n.initializer) && ancestors.includes(scopeOf(n)) && n.end < factory.getStart(ast)),
      'lexically enclosing native ' + name,
    );
  const snapshot = enclosingSnapshot('__csLive');
  const pi = enclosingSnapshot('__piLive');

  const exports = {};
  const snapshotValues = {};
  for (const p of snapshot.initializer.properties) {
    assert(ts.isPropertyAssignment(p), 'explicit CS snapshot properties required');
    exports[p.name.text] = `__csLive[${JSON.stringify(p.name.text)}]`;
    snapshotValues[p.name.text] = p.initializer.getText(ast);
  }
  const react = directVariable('d');
  assert.equal(react.initializer.getText(ast), 'He(qa())', 'original native React initializer must remain d = He(qa())');
  const trpcKey = one(Object.keys(exports).filter(k => k.endsWith('/api/business-trpc::trpc')), 'actual native trpc snapshot key');
  assert.equal(snapshotValues[trpcKey], '__piLive.bridge_0_trpc', 'CS tRPC must point at existing pi provider');
  for (const name of ['Ue', 'Kn']) {
    const binding = directVariable(name);
    assert(ts.isElementAccessExpression(binding.initializer) && binding.initializer.expression.getText(ast) === '__csLive' && binding.initializer.argumentExpression.text === trpcKey, 'original ' + name + ' must resolve the SAME CS trpc snapshot');
  }
  const stockScope = directFunction('ht');
  const stockAction = directFunction('jn');
  const stockForm = directFunction('qn');
  assert(stockScope.getText(ast).includes('contextVerification') && stockScope.getText(ast).includes('isAuthenticated'), 'original stock identity hook required');

  const xlsx = one(
    [...new Set(find(bulk, n => ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword).map(n => {
      assert(ts.isStringLiteral(n.arguments[0]));
      return n.arguments[0].text;
    }))],
    'unchanged native Bulk XLSX dynamic asset',
  );
  assert(xlsx.startsWith('/assets/') && xlsx.endsWith('.js'), 'native XLSX immutable public asset required');

  const bridge = {
    React: 'd',
    trpc: 'Ue',
    useCompanyStockScope: 'ht',
    CompanyStockReconciliationAction: 'jn',
    CompanyStockReconciliationForm: 'qn',
    InboundOrderEditor: '__i2_Dialog',
    BulkInboundForm: 'go',
    CustomerCreateForm: '__piLive.CustomerCreateForm',
    Dialog: '__piLive.uiDialog',
    DialogContent: '__piLive.uiDialogContent',
    DialogHeader: '__piLive.uiDialogHeader',
    DialogTitle: '__piLive.uiDialogTitle',
  };

  const sales = [...base.matchAll(/\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g)].map(m => ({
    start: m.index,
    end: m.index + m[0].length,
    sha256: sha(m[0]),
  }));
  assert.equal(sales.length, 2);
  const mall = one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === 'uI' && n.getText(ast).includes('__or11_outboundModule')), 'current 486 mall wrapper');
  const supplier = directFunction('__i2_SupplierPicker');

  return {
    ast,
    factory,
    list,
    dialog,
    bulk,
    snapshot,
    pi,
    exports,
    bridge,
    xlsx,
    dependencyProof: {
      anchor: 'ha(__ill12_listModule), __i2_Dialog(__ill12_editorModule), go(__ill12_bulkModule) in same native factory',
      reactInitializer: react.getText(ast),
      trpcInitializer: directVariable('Ue').getText(ast),
      trpcSnapshotKey: trpcKey,
      trpcSnapshotValue: snapshotValues[trpcKey],
      nativeSnapshotSha256: sha(snapshot.getText(ast)),
      nativePiSha256: sha(pi.getText(ast)),
      xlsx,
    },
    protected: {
      mall: location({ ast }, mall),
      sales,
      snapshot: location({ ast }, snapshot),
      pi: location({ ast }, pi),
      supplier: location({ ast }, supplier),
      stock: [stockScope, stockAction, stockForm].map(n => location({ ast }, n)),
    },
  };
}

export function dependencyBridge(native, importPath, name) {
  return oldDependencyBridge(native, importPath, name);
}
