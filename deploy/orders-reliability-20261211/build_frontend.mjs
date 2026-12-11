#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';
import ts from 'typescript';
import { sha, parse, find, analyzeNative, applyEdits, checkNewBindings } from './native_analysis.mjs';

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
const ALLOWED_SOURCES = new Set([SALES, OUTBOUND, MONEY, RECOVERY, MALL_MONEY, CART, BEIJING]);
const ALLOWED_CSS = new Set([path.join(PAGE_DIR, 'pages/BusinessSalesOrdersPage.css'), path.join(PAGE_DIR, 'components/SalesPackageRecovery.css'), path.join(PAGE_DIR, 'pages/OutboundManagement.css')]);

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
  return { code, css: [...css.values()].join('\n'), cssFiles: [...css.keys()], dependencies: [...dependencies.entries()].map(([importPath, v]) => ({ importPath, ...v })), metafileInputs: inputFiles };
}
function ensureCssCode(css, functionName, id) {
  return `function ${functionName}() {\n if (typeof document === "undefined") return;\n let element = document.getElementById(${JSON.stringify(id)});\n if (!element) { element = document.createElement("style"); element.id = ${JSON.stringify(id)}; element.textContent = ${JSON.stringify(css)}; document.head.appendChild(element); }\n else if (element.textContent !== ${JSON.stringify(css)}) element.textContent = ${JSON.stringify(css)};\n}\n`;
}
function inspect(base, native) {
  const info = {
    status: 'MECHANISM_READY_AWAITING_CANONICAL_SOURCE_COMPLETION',
    repo: REPO, head: execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), baselineDirectory: BASELINE,
    frontend: { oldBwpFilename: OLD_NAME, oldBwpHash: sha(base), oldHtmlHash: HTML_SHA, outputDirectory: OUT },
    sales: native.salesBlocks.map(b => ({ start: b.start, end: b.end, oldRuntimeHash: b.oldRuntimeHash, nativeHooks: { rows: b.nativeInfoCallee, scope: b.nativeScopeCallee }, bridges: b.map })),
    outbound: { name: native.outbound.name, start: native.outbound.start, end: native.outbound.end, bridges: native.outbound.map, xlsx: native.outbound.xlsx, strategy: 'Replace only actual native function; compile full canonical Outbound module and necessary private helpers inside its lazy cached closure; all unrelated native functions preserved byte-for-byte.' },
    canonicalImports: { sales: sourceImports(SALES), outbound: sourceImports(OUTBOUND) },
    compileAllowlist: [...ALLOWED_SOURCES], cssAllowlist: [...ALLOWED_CSS], protectedInboundFunctions: native.protectedFunctions, protectedComboboxFunctions: native.protectedCombobox,
    finalBuildGate: 'ORDERS_RELIABILITY_SOURCES_READY=1 or --sources-ready AFTER parent confirms source completion; --inspect never compiles or writes release files',
    guarantees: ['No Vite rebuild', 'No business source edits', 'No SSH/publish/commit', 'Only BWP/HTML/frontend-manifest outputs', 'Original same-instance native hooks/UI/providers', 'Full ESM syntax and inserted lexical binding checks', 'Exact reversible byte restore for all BWP edits and HTML URL substitutions'],
  };
  console.log(JSON.stringify(info, null, 2));
}

export async function main() {
  const base = read(path.join(BASELINE, OLD_NAME)), html = read(path.join(BASELINE, 'admin-index.html'));
  assert.equal(sha(base), OLD_SHA, 'ONLY current formal 466 BWP baseline is authorized');
  assert.equal(sha(html), HTML_SHA, 'ONLY current formal 021 HTML baseline is authorized');
  const native = analyzeNative(base);
  if (process.argv.includes('--inspect')) { inspect(base, native); return; }
  assert(process.env.ORDERS_RELIABILITY_SOURCES_READY === '1' || process.argv.includes('--sources-ready'), 'Canonical sources still gated: run --inspect now; final build requires parent-confirmed --sources-ready or ORDERS_RELIABILITY_SOURCES_READY=1');
  const salesImports = sourceImports(SALES).flatMap(i => i.names.map(n => n.imported));
  assert(salesImports.includes('useAdminNewInformationContextRows') && salesImports.includes('useBusinessScope'), 'Finished canonical sales source must include both new native hooks');
  const builds = [], edits = [];
  for (const [index, block] of native.salesBlocks.entries()) {
    const build = await compileNarrow(SALES, '{ BusinessSalesOrdersPage, __sv2_Editor }', '__or11_salesModule', block.map);
    assert(build.metafileInputs.some(p => p.endsWith('businessSalesOrderMoney.ts')), 'canonical money helpers must be compiled with the full page');
    const runtime = `const __or11_React = ${block.map.React};\n${build.code}\n${ensureCssCode(build.css, '__sv2_ensureCss', '__sv2_sales_css')}\nfunction __sv2_Page(props) { __sv2_ensureCss(); return __or11_React.createElement(__or11_salesModule.BusinessSalesOrdersPage, props); }\nfunction __sv2_Editor(props) { __sv2_ensureCss(); return __or11_React.createElement(__or11_salesModule.__sv2_Editor, props); }\n__sv2_ensureCss();\n`;
    esmSyntax(runtime);
    const runtimeHash = sha(runtime);
    edits.push({ start: block.start, end: block.end, text: `/* __sv2_sales_BEGIN ${runtimeHash} */\n${runtime}\n/* __sv2_sales_END */`, label: `canonical-sales-block-${index + 1}` });
    builds.push({ kind: 'sales', copy: index + 1, runtimeHash, cssHash: sha(build.css), nativeBridges: block.map, dependencies: build.dependencies, metafileInputs: build.metafileInputs });
  }
  const outbound = native.outbound;
  const outboundBuild = await compileNarrow(OUTBOUND, '{ default }', '__or11_outboundModule', outbound.map, outbound.xlsx);
  const outboundRuntime = `function ${outbound.name}(props) {\nconst __or11_React = ${outbound.map.React};\nif (!${outbound.name}.__or11_Component) {\n${outboundBuild.code}\n${outbound.name}.__or11_Component = __or11_outboundModule.default;\n}\n${ensureCssCode(outboundBuild.css, '__or11_ensureOutboundCss', '__or11_mall_orders_css')}\n__or11_ensureOutboundCss();\nreturn __or11_React.createElement(${outbound.name}.__or11_Component, props);\n}`;
  esmSyntax(outboundRuntime);
  edits.push({ start: outbound.start, end: outbound.end, text: outboundRuntime, label: 'canonical-outbound-actual-native-function' });
  builds.push({ kind: 'outbound', nativeName: outbound.name, runtimeHash: sha(outboundRuntime), cssHash: sha(outboundBuild.css), nativeBridges: outbound.map, xlsxAsset: outbound.xlsx, dependencies: outboundBuild.dependencies, metafileInputs: outboundBuild.metafileInputs });
  for (const region of native.protectedCombobox) assert(edits.every(e => e.end <= region.start || e.start >= region.end), 'patch must not overlap protected supplier/combobox: ' + region.name);
  const patched = applyEdits(base, edits), next = patched.output;
  esmSyntax(next);
  assert.equal((next.match(/\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\//g) || []).length, 2, 'both canonical sales blocks required');
  assert(next.includes('__i2_readUrlSlipNo'), 'existing procurement slipNo jump must be retained');
  const bindingProof = checkNewBindings(next, edits);
  const newHash = sha(next), newName = `BusinessWorkbenchPage-orders-reliability-20261211-${newHash.slice(0, 24)}.js`;
  const oldUrl = '/assets/' + OLD_NAME, newUrl = '/assets/' + newName;
  const htmlReferenceCount = html.split(oldUrl).length - 1;
  assert(htmlReferenceCount > 0, 'current HTML must reference current BWP URL');
  assert(!html.includes(newUrl), 'new immutable URL unexpectedly present in baseline HTML');
  const nextHtml = html.split(oldUrl).join(newUrl), restoredHtml = nextHtml.split(newUrl).join(oldUrl);
  assert(Buffer.from(restoredHtml).equals(Buffer.from(html)), 'HTML must change only old asset URL references');
  assert.equal(sha(read(path.join(BASELINE, OLD_NAME))), OLD_SHA, 'baseline changed during build');
  assert.equal(sha(read(path.join(BASELINE, 'admin-index.html'))), HTML_SHA, 'HTML baseline changed during build');
  for (const [file, record] of snapshots) assert.equal(sha(fs.readFileSync(file)), record.sha256, `canonical source changed DURING build: ${file}`);
  const nextAst = parse(next);
  const nextProtected = find(nextAst, n => ts.isFunctionDeclaration(n) && n.name?.text?.startsWith('__i2')).map(n => ({ name: n.name.text, sha256: sha(n.getText(nextAst)), bytes: Buffer.byteLength(n.getText(nextAst)) }));
  assert.deepEqual(nextProtected, native.protectedFunctions, 'all inbound __i2 functions must remain byte-identical');
  const manifest = {
    scope: 'orders-reliability-20261211-frontend', builtAtUtc: new Date().toISOString(), repoHead: execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    oldBwpName: OLD_NAME, oldBwpSha256: OLD_SHA, newBwpName: newName, newBwpSha256: newHash,
    oldHtmlSha256: HTML_SHA, newHtmlSha256: sha(nextHtml), replacedHtmlReferences: htmlReferenceCount,
    frontend: { oldBwpName: OLD_NAME, oldBwpSha256: OLD_SHA, oldBwpBytes: Buffer.byteLength(base), newBwpName: newName, newBwpSha256: newHash, newBwpBytes: Buffer.byteLength(next), oldHtmlSha256: HTML_SHA, newHtmlSha256: sha(nextHtml), replacedHtmlReferences: htmlReferenceCount },
    canonicalSources: [...snapshots].map(([file, s]) => ({ path: path.relative(REPO, file), sha256: s.sha256, bytes: Buffer.byteLength(s.content) })),
    buildScriptSources: ['build_frontend.mjs', 'native_analysis.mjs'].map(file => ({ path: path.relative(REPO, path.join(HERE, file)), sha256: sha(fs.readFileSync(path.join(HERE, file))) })),
    runtimes: builds,
    patchRecords: edits.map(e => ({ label: e.label, oldStart: e.start, oldEnd: e.end, newStart: e.newStart, newEnd: e.newEnd, oldBytes: Buffer.byteLength(e.oldText), newBytes: Buffer.byteLength(e.text), oldSha256: sha(e.oldText), newSha256: sha(e.text) })),
    proofs: { fullEsmSyntax: 'PASS: Node --input-type=module --check and TypeScript full JS AST', insertedBindings: bindingProof, bwpByteRestore: { pass: patched.restoredByteEqual, restoredSha256: patched.restoredSha256, expectedSha256: OLD_SHA }, htmlByteRestore: { pass: true, restoredSha256: sha(restoredHtml), expectedSha256: HTML_SHA, allowedReplacement: { oldUrl, newUrl, count: htmlReferenceCount } }, unchangedSegments: patched.unchanged, inboundFunctionsByteIdentical: nextProtected, protectedComboboxFunctions: native.protectedCombobox, procurementAndCompactCombobox: 'PASS: all bytes outside the two sales blocks and unique Outbound function are immutable; full reverse restoration equals formal 466 baseline', noOtherSourceCompilation: true, noCopiedNotificationOrQueryClientRegistry: true },
    outputs: [newName, 'admin-index.html', 'frontend-manifest.json'],
  };
  // Release writes occur only after every syntax, binding, input stability and byte proof passes.
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, contents] of [[newName, next], ['admin-index.html', nextHtml], ['frontend-manifest.json', JSON.stringify(manifest, null, 2) + '\n']]) {
    const final = path.join(OUT, name), temporary = `${final}.tmp-${process.pid}`;
    if (name === newName && fs.existsSync(final)) assert.equal(sha(fs.readFileSync(final)), newHash, 'immutable filename collision');
    fs.writeFileSync(temporary, contents); fs.renameSync(temporary, final);
  }
  console.log(JSON.stringify({ status: 'FRONTEND_BUILD_PASS', ...manifest.frontend, sourceFiles: snapshots.size, editCount: edits.length, esmSyntax: true, newBindings: true, byteRestore: true, outputDirectory: OUT }, null, 2));
}
export { compileNarrow, ensureCssCode, esmSyntax };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
