import assert from 'node:assert/strict';
import ts from 'typescript';
import { parse, find, one, sha } from './common.mjs';
const prop = (n, k) => ts.isObjectLiteralExpression(n) ? n.properties.find(p => ts.isPropertyAssignment(p) && p.name.text === k)?.initializer : undefined;
function owner(node) { for (let n = node.parent; n; n = n.parent) if (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n)) return n; }
function ancestors(node) { const result = []; for (let n = node; n; n = n.parent) result.push(n); return result; }
const within = (n, root) => n.getStart() >= root.getStart() && n.end <= root.end;
export function inspectNative(base) {
  const ast = parse(base);
  const roots = find(ast, n => ts.isFunctionDeclaration(n) && n.body && n.getText(ast).includes('activeInboundIdentity') && n.getText(ast).includes('__i2_readUrlSlipNo'));
  const list = one(roots.filter(n => !roots.some(child => child !== n && within(child, n))), 'actual active InboundManagement function (not unreachable sI legacy)');
  const queries = find(list, n => ts.isCallExpression(n) && /\.inbound\.list\.useQuery$/.test(n.expression.getText(ast)));
  assert(queries.length > 0, 'actual inbound list queries required');
  const trpc = one([...new Set(queries.map(q => q.expression.expression.expression.expression.getText(ast)))], 'same native trpc for both actual list queries');
  const parents = ancestors(list);
  const snapshot = one(find(ast, n => ts.isVariableDeclaration(n) && n.name.text === '__csLive' && ts.isObjectLiteralExpression(n.initializer) && parents.some(p => p === n.parent.parent.parent) && n.end < list.getStart(ast)), 'same lexical factory native snapshot');
  const exports = {};
  for (const p of snapshot.initializer.properties) {
    assert(ts.isPropertyAssignment(p), 'native snapshot must be explicit properties');
    const key = p.name.text;
    exports[key] = `${snapshot.name.text}[${JSON.stringify(key)}]`;
  }
  const react = one([...new Set(find(list, n => ts.isPropertyAccessExpression(n) && n.name.text === 'useState').map(n => n.expression.getText(ast)))], 'same native React hooks root');
  const companyScope = one(find(list, n => ts.isVariableDeclaration(n) && n.name.text === 'companyScope' && ts.isCallExpression(n.initializer)), 'native permission companyScope hook').initializer.expression.getText(ast);
  const jsx = find(list, n => ts.isCallExpression(n) && n.arguments.length > 1 && ts.isObjectLiteralExpression(n.arguments[1]));
  const stockAction = one(jsx.filter(n => prop(n.arguments[1], 'row')?.getText(ast) === 'actionMenu.row' && prop(n.arguments[1], 'onSelect')), 'native reconciliation action').arguments[0].getText(ast);
  const stockForm = one(jsx.filter(n => prop(n.arguments[1], 'candidate')?.getText(ast) === 'reconciliation.candidate' && prop(n.arguments[1], 'onSaved')), 'native reconciliation form').arguments[0].getText(ast);
  const dialog = one(find(list.parent, n => ts.isFunctionDeclaration(n) && n.name?.text === '__i2_Dialog'), 'native editor dialog in SAME lexical factory');
  const bulk = one(find(list.parent, n => ts.isFunctionDeclaration(n) && n.name?.text === 'go' && n.getText(ast).includes('defaultBuyerUserId')), 'current bulk component');
  const pi = one(find(ast, n => ts.isVariableDeclaration(n) && n.name.text === '__piLive' && ts.isObjectLiteralExpression(n.initializer) && parents.some(p => p === n.parent.parent.parent) && n.end < list.getStart(ast)), 'enclosing same native pi bridge');
  const piKeys = new Set(pi.initializer.properties.map(p => p.name.text));
  for (const k of ['React','bridge_0_trpc','uiDialog','uiDialogContent','uiDialogHeader','uiDialogTitle','CustomerCreateForm']) assert(piKeys.has(k), 'missing existing pi bridge ' + k);
  const bridge = {
    React: react,
    trpc,
    useCompanyStockScope: companyScope,
    CompanyStockReconciliationAction: stockAction,
    CompanyStockReconciliationForm: stockForm,
    InboundOrderEditor: dialog.name.text,
    BulkInboundForm: bulk.name.text,
    CustomerCreateForm: '__piLive.CustomerCreateForm',
    Dialog: '__piLive.uiDialog', DialogContent: '__piLive.uiDialogContent', DialogHeader: '__piLive.uiDialogHeader', DialogTitle: '__piLive.uiDialogTitle',
  };
  const trpcBinding = one(find(list.parent, n => ts.isVariableDeclaration(n) && n.name.text === trpc && n.end < list.getStart(ast)), 'current trpc lexical binding');
  assert(trpcBinding.initializer.getText(ast).includes('api/business-trpc::trpc'), 'must preserve same native tRPC provider instance');
  const sales = [...base.matchAll(/\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g)].map(m => ({start:m.index,end:m.index+m[0].length,sha256:sha(m[0])}));
  assert.equal(sales.length, 2);
  const mall = one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === 'uI' && n.getText(ast).includes('__or11_outboundModule')), 'current 486 mall function');
  const supplier = one(find(list.parent, n => ts.isFunctionDeclaration(n) && n.parent === list.parent && n.name?.text === '__i2_SupplierPicker'), 'existing native supplier selector');
  return { ast, list, dialog, bulk, exports, bridge, snapshot, pi,
    dependencyProof: { reactInitializer: one(find(list.parent, n => ts.isVariableDeclaration(n) && n.name.text === react && n.end < list.getStart(ast)), 'same React lexical binding').getText(ast), trpcInitializer: trpcBinding.getText(ast), nativeSnapshotSha256:sha(snapshot.getText(ast)), nativePiSha256:sha(pi.getText(ast)) },
    protected: { sales, mall: {name:mall.name.text,start:mall.getStart(ast),end:mall.end,sha256:sha(mall.getText(ast))}, bulk: {name:bulk.name.text,sha256:sha(bulk.getText(ast))}, supplier: {name:supplier.name.text,sha256:sha(supplier.getText(ast))} },
  };
}
export function dependencyBridge(native, importPath, name) {
  if (importPath === 'react') return name === 'default' || name === '*' ? native.bridge.React : `${native.bridge.React}.${name}`;
  const normalized = importPath.replace(/\.(tsx?|jsx?)$/, '').replaceAll('\\', '/');
  if (normalized.endsWith('/api/business-trpc') && name === 'trpc') return native.bridge.trpc;
  for (const [suffix, names] of [
    ['/components/companyStock/useCompanyStockSession', ['useCompanyStockScope']],
    ['/components/companyStock/CompanyStockReconciliationAction', ['CompanyStockReconciliationAction']],
    ['/components/companyStock/CompanyStockReconciliationForm', ['CompanyStockReconciliationForm']],
    ['/components/inbound/InboundOrderEditor', ['InboundOrderEditor']],
    ['/components/inbound/BulkInboundForm', ['BulkInboundForm']],
    ['/components/customers/CustomerCreateForm', ['CustomerCreateForm']],
    ['/components/ui/dialog', ['Dialog','DialogContent','DialogHeader','DialogTitle']],
  ]) if (normalized.endsWith(suffix) && names.includes(name)) return native.bridge[name];
  const candidates = Object.entries(native.exports).filter(([key]) => key === normalized+'::'+name || key.endsWith(normalized.slice(normalized.indexOf('/client/src'))+'::'+name));
  assert.equal(candidates.length, 1, `Unapproved/unavailable native bridge: ${normalized}::${name} (${candidates.length})`);
  return candidates[0][1];
}
