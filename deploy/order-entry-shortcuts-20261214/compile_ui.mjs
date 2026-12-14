#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';
import ts from 'typescript';
import { sha, parse, find, analyzeNative, applyEdits, checkNewBindings } from '../orders-reliability-20261211/native_analysis.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const BASELINE = path.resolve(process.env.FRONT_BASELINE_DIR || '/home/ubuntu/work/orders-reliability-release/baseline');
const OUT = path.resolve(process.env.RELEASE_OUT_DIR || '/home/ubuntu/work/orders-reliability-release');
const OLD_NAME = 'BusinessWorkbenchPage-inbound-package-20261210-466efb68f23a9caa44cafa7e.js';
const OLD_SHA = '466efb68f23a9caa44cafa7e5745f6c7bd998fba5cae2dfb31273e052b30e709';
const HTML_SHA = '021ea71a960e15d456b1088440b8e19d9a8b6836676d0623251f56f83d977ef5';
const PAGE_DIR = path.join(REPO, 'client/src/business/platform/client/src');
const SALES = path.join(PAGE_DIR, 'pages/BusinessSalesOrdersPage.tsx');
const OUTBOUND = path.join(PAGE_DIR, 'pages/OutboundManagement.tsx');
const MONEY = path.join(PAGE_DIR, 'lib/businessSalesOrderMoney.ts');
const RECOVERY = path.join(PAGE_DIR, 'components/SalesPackageRecovery.tsx');
const MALL_MONEY = path.join(PAGE_DIR, 'lib/mallOrderListAmounts.ts');
const CART = path.join(REPO, 'client/src/business/platform/shared/cartUtils.ts');
const BEIJING = path.join(REPO, 'client/src/business/platform/shared/beijingTime.ts');
const PICKER=path.join(PAGE_DIR,'components/companyStock/SalesCustomerPicker.tsx');
const ALLOWED_SOURCES = new Set([SALES,OUTBOUND,MONEY,RECOVERY,MALL_MONEY,CART,BEIJING,PICKER,path.join(PAGE_DIR,'components/companyStock/useCompanyStockSession.ts'),path.join(PAGE_DIR,'hooks/useSalesOrderSession.ts'),...fs.readdirSync(path.join(PAGE_DIR,'lib')).filter(n=>/^businessSalesOrder\w*\.ts$/.test(n)&&!n.endsWith('.test.ts')).map(n=>path.join(PAGE_DIR,'lib',n))]);
const ALLOWED_CSS = new Set([path.join(PAGE_DIR, 'pages/BusinessSalesOrdersPage.css'), path.join(PAGE_DIR, 'components/SalesPackageRecovery.css'), path.join(PAGE_DIR, 'pages/OutboundManagement.css'), path.join(PAGE_DIR,'components/companyStock/SalesCustomerPicker.css')]);

function read(file) { return fs.readFileSync(file, 'utf8'); }
function esmSyntax(source) { execFileSync(process.execPath, ['--input-type=module', '--check'], { input: source, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 }); parse(source); }
function sourceImports(file) {
  const ast = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, file.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  return ast.statements.filter(ts.isImportDeclaration).map(n => ({ from: n.moduleSpecifier.text, typeOnly: Boolean(n.importClause?.isTypeOnly), names: n.importClause?.namedBindings && ts.isNamedImports(n.importClause.namedBindings) ? n.importClause.namedBindings.elements.map(e => ({ imported: e.propertyName?.text || e.name.text, local: e.name.text, typeOnly: e.isTypeOnly })) : [], default: n.importClause?.name?.text, namespace: n.importClause?.namedBindings && ts.isNamespaceImport(n.importClause.namedBindings) ? n.importClause.namedBindings.name.text : undefined }));
}
function bridgeModule(specifier, map) {
  const normalized = specifier.replaceAll('\\', '/').replace(/\.(tsx?|jsx?)$/, '');
  let keys;
  if (normalized === 'react') {
    assert(map.React, 'missing native React bridge');
    const exports = ['Children', 'Component', 'PureComponent', 'Fragment', 'StrictMode', 'Suspense', 'cloneElement', 'createContext', 'createElement', 'createRef', 'forwardRef', 'isValidElement', 'lazy', 'memo', 'startTransition', 'use', 'useCallback', 'useContext', 'useDebugValue', 'useDeferredValue', 'useEffect', 'useId', 'useImperativeHandle', 'useInsertionEffect', 'useLayoutEffect', 'useMemo', 'useOptimistic', 'useReducer', 'useRef', 'useState', 'useSyncExternalStore', 'useTransition', 'version'];
    return `const nativeReact = ${map.React}; export default nativeReact;\n${exports.map(k => `export const ${k} = nativeReact.${k};`).join('\n')}`;
  }
  if (normalized === 'sonner') keys = ['toast'];
  else if (normalized === 'lucide-react') keys = ['ChevronDown', 'Download', 'Search'];
  else if (normalized.endsWith('/api/business-trpc')) keys = ['trpc'];
  else if (normalized.endsWith('/api/business-auth')) keys = ['useAuth'];
  else if (normalized.endsWith('/BusinessScope')) keys = ['useBusinessScope', 'businessStorageScope'];
  else if (normalized.endsWith('/BusinessContentFrame')) keys = ['PlatformLayout'];
  else if (normalized.endsWith('/lib/adminNewInformation')) keys = ['useAdminNewInformationContextRows'];
  else if (normalized.endsWith('/components/admin/AdminNewInformationBadge')) keys = ['AdminNewInformationRowBadge'];
  else if (normalized.endsWith('/components/admin/UnifiedAdminPage')) keys = ['AdminPage', 'AdminFilterBar', 'AdminDataPanel'];
  else if (normalized.endsWith('/components/companyStock/useCompanyStockSession')) keys = ['useCompanyStockScope'];
  else if (normalized.endsWith('/components/companyStock/SalesCustomerPicker')) keys = ['SalesCustomerPicker'];
  else if (normalized.endsWith('/components/customers/CustomerCreateForm')) keys = ['CustomerCreateForm'];
  else if (normalized.endsWith('/components/companyStock/CompanyStockShipmentForm')) keys = ['CompanyStockShipmentForm'];
  else if (normalized.endsWith('/components/ui/button')) keys = ['Button'];
  else if (normalized.endsWith('/components/ui/dialog')) keys = ['Dialog', 'DialogContent', 'DialogHeader', 'DialogTitle'];
  else if (normalized.endsWith('/components/LogisticsDialog')) keys = ['LogisticsDialog'];
  else if (normalized.endsWith('/components/WaybillOcrUploader')) keys = ['WaybillOcrUploader'];
  else throw new Error('Unapproved canonical dependency (do not bundle another client/provider): ' + specifier);
  const available = keys.filter(k => map[k]);
  assert(available.length > 0, 'native bridge not found for ' + specifier);
  let result = available.map(k => `export const ${k} = ${map[k]};`).join('\n');
  if (keys.includes('PlatformLayout')) result += '\nexport default PlatformLayout;';
  if (keys.includes('LogisticsDialog')) result += '\nexport default LogisticsDialog;';
  if (keys.includes('WaybillOcrUploader')) result += '\nexport default WaybillOcrUploader;';
  return result;
}
function resolveSource(specifier, importer) {
  if (specifier.startsWith('@/')) return path.join(REPO, 'client/src', specifier.slice(2));
  if (specifier.startsWith('.')) return path.resolve(path.dirname(importer), specifier);
  if (path.isAbsolute(specifier)) return path.normalize(specifier);
  return null;
}
function existing(file) { if (!file) return null; for (const p of [file, file + '.ts', file + '.tsx', file + '.js', path.join(file, 'index.ts'), path.join(file, 'index.tsx')]) if (fs.existsSync(p) && fs.statSync(p).isFile()) return p; return null; }
const snapshots = new Map();
function snapshot(file) {
  if (!snapshots.has(file)) snapshots.set(file, { content: read(file), sha256: sha(fs.readFileSync(file)) });
  return snapshots.get(file).content;
}
async function compileNarrow(entry, exports, name, map, xlsx) {
  const css = new Map(), dependencies = new Map();
  const result = await esbuild.build({
    stdin: { contents: `export ${exports} from ${JSON.stringify(entry)};`, resolveDir: REPO, sourcefile: `${name}-entry.ts`, loader: 'ts' },
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', minify: false,
    treeShaking: true, legalComments: 'none', charset: 'utf8', sourcemap: false,
    jsx: 'transform', jsxFactory: '__or11_React.createElement', jsxFragment: '__or11_React.Fragment',
    tsconfigRaw: { compilerOptions: { jsx: 'react', target: 'ES2022', useDefineForClassFields: true } },
    plugins: [{ name: 'canonical-only-and-same-native-identity', setup(build) {
      build.onResolve({ filter: /.*/ }, args => {
        if (args.path === 'xlsx') { assert(xlsx, 'native XLSX bridge missing'); dependencies.set('xlsx', { native: xlsx, dynamicExternal: true }); return { path: xlsx, external: true }; }
        const candidate = resolveSource(args.path, args.importer || entry), source = existing(candidate);
        if (source && ALLOWED_SOURCES.has(source)) return { path: source, namespace: 'canonical-source' };
        if (source && ALLOWED_CSS.has(source)) return { path: source, namespace: 'canonical-css' };
        const identifier = candidate || args.path;
        const contents = bridgeModule(identifier, map);
        dependencies.set(identifier, { nativeBridgeOnly: true, exports: contents });
        return { path: identifier, namespace: 'native-instance-bridge', pluginData: { contents } };
      });
      build.onLoad({ filter: /.*/, namespace: 'canonical-source' }, args => ({ contents: snapshot(args.path), loader: args.path.endsWith('.tsx') ? 'tsx' : 'ts', resolveDir: path.dirname(args.path) }));
      build.onLoad({ filter: /.*/, namespace: 'canonical-css' }, args => { css.set(args.path, snapshot(args.path)); return { contents: '', loader: 'js' }; });
      build.onLoad({ filter: /.*/, namespace: 'native-instance-bridge' }, args => ({ contents: args.pluginData.contents, loader: 'js' }));
    } }],
    metafile: true, logLevel: 'silent',
  });
  // ESM preserves native import('./xlsx-asset.js'); esbuild IIFE rewrites an
  // external dynamic import to require(), which does not exist in the browser.
  // Isolate the ESM body in a private closure, replacing only its final exports.
  const emitted = result.outputFiles[0].text, emittedAst = parse(emitted);
  const declarations = emittedAst.statements.filter(ts.isExportDeclaration);
  assert.equal(declarations.length, 1, 'exactly one generated named export block');
  assert.equal(emittedAst.statements.filter(ts.isImportDeclaration).length, 0, 'no static client imports in private native closure');
  const declaration = declarations[0];
  assert(!declaration.moduleSpecifier && declaration.exportClause && ts.isNamedExports(declaration.exportClause));
  const exported = declaration.exportClause.elements.map(e => `${JSON.stringify(e.name.text)}: ${e.propertyName?.text || e.name.text}`).join(', ');
  const body = emitted.slice(0, declaration.getStart(emittedAst)) + emitted.slice(declaration.end);
  const code = `var ${name} = (() => {\n${body}\nreturn {${exported}};\n})();\n`;
  assert(!/\b__require\b/.test(code), 'browser dynamic imports must not depend on require');
  assert(!code.includes('adminNotification') && !code.includes('newInformationBridge()') && !code.includes('new QueryClient'), 'provider/notification/QC registry must never be copied into this patch');
  const inputFiles = Object.keys(result.metafile.inputs);
  assert(inputFiles.every(p => !p.includes('canonical-source:') || ALLOWED_SOURCES.has(p.slice('canonical-source:'.length))), 'unexpected bundled source');
  return { moduleName:name,exportName:'BusinessSalesOrdersPage', sourceHashes:[...snapshots].map(([file,s])=>({file,sha256:s.sha256})), code, css: [...css.values()].join('\n'), cssFiles: [...css.keys()], dependencies: [...dependencies.entries()].map(([importPath, v]) => ({ importPath, ...v })), metafileInputs: inputFiles };
}
function ensureCssCode(css, functionName, id) {
  return `function ${functionName}() {\n if (typeof document === "undefined") return;\n let element = document.getElementById(${JSON.stringify(id)});\n if (!element) { element = document.createElement("style"); element.id = ${JSON.stringify(id)}; element.textContent = ${JSON.stringify(css)}; document.head.appendChild(element); }\n else if (element.textContent !== ${JSON.stringify(css)}) element.textContent = ${JSON.stringify(css)};\n}\n`;
}

export {compileNarrow,ensureCssCode,esmSyntax};
