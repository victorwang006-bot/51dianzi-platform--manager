#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import ts from 'typescript';
import { applyEdits, checkNewBindings, find, one, parse, sha } from '../orders-reliability-20261211/native_analysis.mjs';
import { ensureCssCode } from '../inbound-editor-clarity-20261211/common.mjs';
import { dependencyBridge as baseDependencyBridge } from '../inbound-document-20261211/native_inspect.mjs';
import { resolveImport, sourceImports } from '../inbound-document-20261211/compile_ui.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const UIROOT = path.join(REPO, 'client/src/business/platform/client/src');
const LIST = path.join(UIROOT, 'pages/InboundManagement.tsx');
const EDITOR = path.join(UIROOT, 'components/inbound/InboundOrderEditor.tsx');
const BULK = path.join(UIROOT, 'components/inbound/BulkInboundForm.tsx');

const PRIVATE_FILES = new Set([
  LIST,
  EDITOR,
  BULK,
  ...['InboundDocuments.tsx', 'InboundLogicalDocumentMembers.tsx', 'inboundDocumentDraft.ts'].map(name =>
    path.join(UIROOT, 'components/inbound', name),
  ),
]);

function argValue(flag, fallback) {
  const prefix = flag + '=';
  const hit = process.argv.find(arg => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function canonicalAllowed(file) {
  return (
    PRIVATE_FILES.has(file) ||
    (path.dirname(file) === path.join(UIROOT, 'lib') && /^inbound[A-Z]\w*\.ts$/.test(path.basename(file))) ||
    (path.dirname(file) === path.join(UIROOT, 'components/inbound') && /^inboundDocument\w*\.ts$/.test(path.basename(file))) ||
    (path.dirname(file) === path.resolve(UIROOT, '../../shared') && /^inbound\w*\.ts$/.test(path.basename(file)))
  );
}

function cssAllowed(file) {
  return (
    (path.dirname(file) === path.join(UIROOT, 'pages') && /^InboundManagement(?:\.\w+)?\.css$/.test(path.basename(file))) ||
    (path.dirname(file) === path.join(UIROOT, 'components/inbound') && /^(?:InboundOrderEditor|BulkInboundForm|InboundDocument\w*)\.css$/.test(path.basename(file)))
  );
}

function existing(candidate) {
  if (!path.isAbsolute(candidate)) return null;
  for (const p of [candidate, candidate + '.ts', candidate + '.tsx', candidate + '.js', path.join(candidate, 'index.ts'), path.join(candidate, 'index.tsx')]) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

function privateFor(entry, source) {
  if (!canonicalAllowed(source)) return false;
  if (entry === LIST && (source === EDITOR || source === BULK)) return false;
  if (entry === EDITOR && (source === LIST || source === BULK)) return false;
  if (entry === BULK && (source === LIST || source === EDITOR)) return false;
  return true;
}

const scopeOf = n => n.parent?.parent?.parent;

function inspectLiveWorkbench(base) {
  const ast = parse(base);
  const haFn = one(
    find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === 'ha' && n.body && n.getText(ast).includes('ha.__ipa14_init()')),
    'live ha wrapper calling ha.__ipa14_init()',
  );
  const factory = haFn.parent;
  assert(ts.isBlock(factory) && (ts.isArrowFunction(factory.parent) || ts.isFunctionExpression(factory.parent)), 'ha must sit inside native factory block');

  const haInitStmt = one(
    factory.statements.filter(
      stmt =>
        ts.isExpressionStatement(stmt) &&
        ts.isBinaryExpression(stmt.expression) &&
        stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        stmt.expression.left.getText(ast) === 'ha.__ipa14_init',
    ),
    'ha.__ipa14_init assignment statement',
  );

  const directFunction = name =>
    one(find(factory, n => ts.isFunctionDeclaration(n) && n.name?.text === name && n.parent === factory), 'same native factory function ' + name);
  const directVariable = name =>
    one(find(factory, n => ts.isVariableDeclaration(n) && n.name?.text === name && scopeOf(n) === factory), 'same native factory variable ' + name);

  const dialog = directFunction('__i2_Dialog');
  const bulk = directFunction('go');

  const ancestors = [];
  for (let n = factory; n; n = n.parent) ancestors.push(n);
  const enclosingSnapshot = name =>
    one(
      find(ast, n => ts.isVariableDeclaration(n) && n.name?.text === name && ts.isObjectLiteralExpression(n.initializer) && ancestors.includes(scopeOf(n)) && n.end < factory.getStart(ast)),
      'enclosing native ' + name,
    );
  const snapshot = enclosingSnapshot('__csLive');
  const pi = enclosingSnapshot('__piLive');

  const exports = {};
  for (const p of snapshot.initializer.properties) {
    assert(ts.isPropertyAssignment(p), 'explicit __csLive properties required');
    exports[p.name.text] = `__csLive[${JSON.stringify(p.name.text)}]`;
  }

  const reactVar = directVariable('d');
  assert.equal(reactVar.initializer.getText(ast), 'He(qa())', 'native React binding d = He(qa()) required');
  const trpcKey = one(Object.keys(exports).filter(k => k.endsWith('/api/business-trpc::trpc')), 'native trpc snapshot key');
  const ueVar = directVariable('Ue');
  assert(ueVar.initializer.getText(ast).includes(trpcKey), 'native Ue trpc binding required');

  const xlsx = one(
    [
      ...new Set(
        find(bulk, n => ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword).map(n => {
          assert(ts.isStringLiteral(n.arguments[0]));
          return n.arguments[0].text;
        }),
      ),
    ],
    'unchanged native Bulk XLSX dynamic asset',
  );
  assert(xlsx.startsWith('/assets/') && xlsx.endsWith('.js'), 'native XLSX asset path required');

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
    name: 'sales',
    start: m.index,
    end: m.index + m[0].length,
    sha256: sha(m[0]),
  }));
  assert.equal(sales.length, 2, 'Both sales blocks must exist');
  const mall = one(
    find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === 'uI' && n.getText(ast).includes('__or11_outboundModule')),
    'native mall wrapper uI',
  );
  const supplier = directFunction('__i2_SupplierPicker');

  return {
    ast,
    factory,
    haFn,
    haInitStmt,
    dialog,
    bulk,
    snapshot,
    pi,
    exports,
    bridge,
    xlsx,
    protected: {
      mall: { name: 'mall', start: mall.getStart(ast), end: mall.end, sha256: sha(mall.getText(ast)) },
      sales,
      snapshot: { name: '__csLive', start: snapshot.getStart(ast), end: snapshot.end, sha256: sha(snapshot.getText(ast)) },
      pi: { name: '__piLive', start: pi.getStart(ast), end: pi.end, sha256: sha(pi.getText(ast)) },
      supplier: { name: '__i2_SupplierPicker', start: supplier.getStart(ast), end: supplier.end, sha256: sha(supplier.getText(ast)) },
    },
  };
}

function inspectEntryDeps(entry, native) {
  const seen = new Set();
  const records = [];
  const cssFiles = new Set();
  function walk(file) {
    if (seen.has(file)) return;
    seen.add(file);
    for (const imp of sourceImports(file)) {
      if (imp.typeOnly || (imp.names.length === 0 && !imp.sideEffect)) continue;
      const candidate = resolveImport(imp.specifier, file);
      const source = existing(candidate);
      if (source && cssAllowed(source)) {
        records.push({ importer: file, importPath: source, cssOnly: true });
        cssFiles.add(source);
        continue;
      }
      if (source && privateFor(entry, source)) {
        records.push({ importer: file, importPath: source, canonicalPrivate: true });
        walk(source);
        continue;
      }
      assert(!imp.sideEffect, 'Unapproved side-effect import: ' + candidate);
      records.push({
        importer: file,
        importPath: candidate,
        nativeBridgeOnly: true,
        exports: imp.names.map(n => ({ name: n.name, local: n.local, native: baseDependencyBridge(native, candidate, n.name) })),
      });
    }
  }
  walk(entry);
  return { entry, records, canonicalFiles: [...seen], cssFiles: [...cssFiles] };
}

async function compileComponent({ entry, exportClause, moduleName, jsxReactVar, native }) {
  const inspection = inspectEntryDeps(entry, native);
  const snapshots = new Map();
  const css = new Map();
  const requested = new Map();
  for (const r of inspection.records) {
    if (r.nativeBridgeOnly) {
      if (!requested.has(r.importPath)) requested.set(r.importPath, new Map());
      for (const e of r.exports) requested.get(r.importPath).set(e.name, e.native);
    }
  }
  const snapshot = file => {
    if (!snapshots.has(file)) {
      const content = fs.readFileSync(file, 'utf8');
      snapshots.set(file, { sha256: sha(content), content });
    }
    return snapshots.get(file).content;
  };
  for (const file of [...inspection.canonicalFiles, ...inspection.cssFiles]) snapshot(file);

  function bridgeText(identifier) {
    const values = requested.get(identifier);
    assert(values, 'No approved bridge imports for ' + identifier);
    if (identifier === 'react') {
      const keys = ['Children', 'Component', 'PureComponent', 'Fragment', 'StrictMode', 'Suspense', 'cloneElement', 'createContext', 'createElement', 'createRef', 'forwardRef', 'isValidElement', 'lazy', 'memo', 'startTransition', 'use', 'useCallback', 'useContext', 'useDebugValue', 'useDeferredValue', 'useEffect', 'useId', 'useImperativeHandle', 'useInsertionEffect', 'useLayoutEffect', 'useMemo', 'useOptimistic', 'useReducer', 'useRef', 'useState', 'useSyncExternalStore', 'useTransition', 'version'];
      return `const React = ${native.bridge.React}; export default React;\n` + keys.map(k => `export const ${k} = React.${k};`).join('\n');
    }
    return [...values].map(([key, value]) => (key === 'default' ? `export default ${value};` : `export const ${key} = ${value};`)).join('\n');
  }

  const build = await esbuild.build({
    stdin: {
      contents: `export ${exportClause} from ${JSON.stringify(entry)};`,
      resolveDir: REPO,
      sourcefile: moduleName + '-entry.ts',
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: false,
    treeShaking: true,
    legalComments: 'none',
    charset: 'utf8',
    sourcemap: false,
    jsx: 'transform',
    jsxFactory: `${jsxReactVar}.createElement`,
    jsxFragment: `${jsxReactVar}.Fragment`,
    tsconfigRaw: { compilerOptions: { jsx: 'react', target: 'ES2022', useDefineForClassFields: true } },
    metafile: true,
    logLevel: 'silent',
    plugins: [
      {
        name: 'inbound-members-modal-20261216-native-bridge',
        setup(b) {
          b.onResolve({ filter: /.*/ }, args => {
            assert(!['react/jsx-runtime', '@tanstack/react-query', '@trpc/react-query'].includes(args.path), 'Never copy provider/client registries');
            if (args.path === 'xlsx') {
              assert(args.kind === 'dynamic-import');
              return { path: native.xlsx, external: true };
            }
            const candidate = resolveImport(args.path, args.importer || entry);
            const source = existing(candidate);
            if (source && cssAllowed(source)) return { path: source, namespace: 'canonical-css' };
            if (source && privateFor(entry, source)) return { path: source, namespace: 'canonical-private-source' };
            const contents = bridgeText(candidate);
            return { path: candidate, namespace: 'native-instance-bridge', pluginData: { contents } };
          });
          b.onLoad({ filter: /.*/, namespace: 'canonical-private-source' }, args => ({
            contents: snapshot(args.path),
            loader: args.path.endsWith('tsx') ? 'tsx' : 'ts',
            resolveDir: path.dirname(args.path),
          }));
          b.onLoad({ filter: /.*/, namespace: 'canonical-css' }, args => {
            css.set(args.path, snapshot(args.path));
            return { contents: '', loader: 'js' };
          });
          b.onLoad({ filter: /.*/, namespace: 'native-instance-bridge' }, args => ({
            contents: args.pluginData.contents,
            loader: 'js',
          }));
        },
      },
    ],
  });

  const emitted = build.outputFiles[0].text;
  const ast = parse(emitted);
  const decls = ast.statements.filter(ts.isExportDeclaration);
  assert.equal(decls.length, 1);
  assert.equal(ast.statements.filter(ts.isImportDeclaration).length, 0);
  const decl = decls[0];
  assert(decl.exportClause && ts.isNamedExports(decl.exportClause) && !decl.moduleSpecifier);
  const exported = decl.exportClause.elements.map(e => JSON.stringify(e.name.text) + ':' + (e.propertyName?.text || e.name.text)).join(',');
  const body = emitted.slice(0, decl.getStart(ast)) + emitted.slice(decl.end);
  const code = `var ${moduleName}=(()=>{\n${body}\nreturn {${exported}};\n})();\n`;
  assert(!/\b(?:createTRPCReact|QueryClientProvider|new QueryClient|newInformationBridge|__require)\b/.test(code), 'No new provider/client/notification registry');
  for (const [file, s] of snapshots) assert.equal(sha(fs.readFileSync(file)), s.sha256, 'Source changed during compile: ' + file);
  return { code, css: [...css.values()].join('\n'), cssFiles: [...css.keys()], sourceHashes: [...snapshots].map(([file, s]) => ({ file, sha256: s.sha256 })) };
}

async function main() {
  const baselineDir = argValue('--baseline', '/tmp/live-baseline/admin');
  const outDir = argValue('--out', '/tmp/deploy-members-modal-20261216/output');
  const htmlPath = path.join(baselineDir, 'index.html');
  const bwpPath = path.join(baselineDir, 'workbench.js');

  const html = fs.readFileSync(htmlPath, 'utf8');
  const before = fs.readFileSync(bwpPath, 'utf8');
  const oldHtmlSha = sha(html);
  const oldBwpSha = sha(before);

  const imMatch = html.match(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/);
  assert(imMatch, 'importmap script required in baseline index.html');
  const oldMap = JSON.parse(imMatch[1]);
  const liveUrls = new Set();
  for (const table of [oldMap.imports, ...Object.values(oldMap.scopes || {})]) {
    for (const v of Object.values(table || {})) {
      if (typeof v === 'string' && v.startsWith('/assets/BusinessWorkbenchPage-') && v.includes(oldBwpSha.slice(0, 12))) {
        liveUrls.add(v);
      }
    }
  }
  assert.equal(liveUrls.size, 1, 'Expected exactly one live BusinessWorkbenchPage URL matching baseline hash, found: ' + [...liveUrls].join(', '));
  const oldUrl = [...liveUrls][0];
  const oldBwpName = path.basename(oldUrl);

  const native = inspectLiveWorkbench(before);

  const listBuild = await compileComponent({
    entry: LIST,
    exportClause: '{ default, InboundOrderDetailModalById }',
    moduleName: '__imm16_listModule',
    jsxReactVar: '__imm16_React',
    native,
  });
  const editorBuild = await compileComponent({
    entry: EDITOR,
    exportClause: '{ InboundOrderEditor }',
    moduleName: '__imm16_editorModule',
    jsxReactVar: '__imm16_React',
    native,
  });
  const bulkBuild = await compileComponent({
    entry: BULK,
    exportClause: '{ BulkInboundForm }',
    moduleName: '__imm16_bulkModule',
    jsxReactVar: '__imm16_React',
    native,
  });

  // Verify all 4 approved upgrade markers + retained existing features
  assert(listBuild.code.includes('i2-members-modal'), 'Missing large members modal in compiled list');
  assert(listBuild.code.includes('拟定价'), 'Missing plannedSalePrice header in compiled list');
  assert(listBuild.code.includes('输入价格'), 'Missing direct inline price input placeholder in compiled list');
  assert(listBuild.code.includes('填写备注'), 'Missing 3A direct inline note input placeholder in compiled list');
  assert(listBuild.code.includes('noteOnly'), 'Missing lightweight noteOnly save call in compiled list');
  assert(listBuild.code.includes('填写库房'), 'Missing direct inline location input placeholder in compiled list');
  assert(listBuild.code.includes('locationOnly'), 'Missing lightweight locationOnly save call in compiled list');
  assert(listBuild.code.includes('plannedSalePriceOnly'), 'Missing quick plannedSalePrice save in compiled list');
  assert(listBuild.code.includes('allowSinglePackageMember'), 'Missing single package member delete in compiled list');
  assert(listBuild.code.includes('序号'), 'Missing sequence column header in compiled list');
  assert(listBuild.code.includes('筛选料号 / 品牌'), 'Missing concise filter placeholder without RK');
  assert(listBuild.code.includes('实利 / 预期'), 'Missing standalone profit column header in compiled list');
  assert(listBuild.code.includes('i2-members-qty-cell'), 'Missing overflow-safe qty cell class in compiled list');
  assert(listBuild.code.includes('i2-detail-members-summary'), 'Missing streamlined detail summary strip in compiled list');
  assert(listBuild.code.includes('retainUnreadWhileVisible'), 'Missing whole-document acknowledge in compiled list');
  assert(listBuild.code.includes('min(1240px, 94vw)'), 'Missing large modal width prop in compiled list');
  assert(listBuild.css.includes('max-height: 85vh'), 'Missing large modal max-height CSS in compiled list');
  assert(listBuild.css.includes('width: 54px'), 'Missing 54px sequence column CSS in compiled list');
  assert(listBuild.css.includes('width: 34px'), 'Missing 34px checkbox column CSS in compiled list');
  assert(listBuild.css.includes('width: 230px'), 'Missing balanced 230px part column CSS in compiled list');
  assert(listBuild.css.includes('width: 94px'), 'Missing 94px status/action column CSS in compiled list');
  assert(listBuild.css.includes('min-width: 960px'), 'Missing balanced table min-width CSS in compiled list');
  assert(listBuild.css.includes('flex: 0 1 auto'), 'Missing flush copy button alignment CSS in compiled list');
  assert(listBuild.css.includes('table-layout: fixed'), 'Missing fixed table layout CSS in compiled list');
  assert(listBuild.code.includes('i2-members-profit-bar'), 'Missing dual-profit KPI bar in compiled list');
  assert(listBuild.code.includes('batchDeletePackageMembers'), 'Missing batchDeletePackageMembers call in compiled list');
  assert(listBuild.code.includes('bundlePackageMembers'), 'Missing bundlePackageMembers call in compiled list');
  assert(listBuild.code.includes('i2-list-profit-pos'), 'Missing outer list profit styles in compiled list');
  assert(listBuild.css.includes('.i2-members-profit-bar'), 'Missing dual-profit KPI bar CSS in compiled list');
  assert(editorBuild.code.includes('plannedSalePrice'), 'Missing plannedSalePrice in compiled editor');
  assert(bulkBuild.code.includes('plannedSalePrice'), 'Missing plannedSalePrice in compiled bulk');
  assert(bulkBuild.code.includes(native.xlsx), 'Retain existing native XLSX dynamic asset');

  const haInitText = `ha.__ipa14_init=function(){\nconst __imm16_React=${native.bridge.React};\nif(!ha.__ipa14_Component){\n${listBuild.code}\nha.__ipa14_Component=__imm16_listModule.default;\nha.__ipa14_DetailModalById=__imm16_listModule.InboundOrderDetailModalById;\n}\n${ensureCssCode(listBuild.css, '__imm16_ensureListCss', '__ipa14_list_css')}\n__imm16_ensureListCss();\n};`;
  const editorText = `function ${native.dialog.name.text}(props){\nconst __imm16_React=${native.bridge.React};\nif(!${native.dialog.name.text}.__imm16_Component){\n${editorBuild.code}\n${native.dialog.name.text}.__imm16_Component=__imm16_editorModule.InboundOrderEditor;\n}\n${ensureCssCode(editorBuild.css, '__imm16_ensureEditorCss', '__iun14_editor_css')}\n__imm16_ensureEditorCss();\nreturn __imm16_React.createElement(${native.dialog.name.text}.__imm16_Component,props);\n}`;
  const bulkText = `function ${native.bulk.name.text}(props){\nconst __imm16_React=${native.bridge.React};\nif(!${native.bulk.name.text}.__imm16_Component){\n${bulkBuild.code}\n${native.bulk.name.text}.__imm16_Component=__imm16_bulkModule.BulkInboundForm;\n}\n${ensureCssCode(bulkBuild.css, '__imm16_ensureBulkCss', '__iun14_bulk_css')}\n__imm16_ensureBulkCss();\nreturn __imm16_React.createElement(${native.bulk.name.text}.__imm16_Component,props);\n}`;

  const edits = [
    { start: native.bulk.getStart(native.ast), end: native.bulk.end, text: bulkText, label: 'canonical-BulkInboundForm' },
    { start: native.dialog.getStart(native.ast), end: native.dialog.end, text: editorText, label: 'canonical-InboundOrderEditor' },
    { start: native.haInitStmt.getStart(native.ast), end: native.haInitStmt.end, text: haInitText, label: 'canonical-InboundManagement-and-DetailModalById' },
  ];

  const protectedRegions = [native.protected.mall, native.protected.snapshot, native.protected.pi, native.protected.supplier, ...native.protected.sales];
  for (const region of protectedRegions) {
    assert(edits.every(e => e.end <= region.start || e.start >= region.end), 'Forbidden overlap with protected region: ' + region.name);
  }

  const patched = applyEdits(before, edits);
  assert(patched.restoredByteEqual, 'Exact inverse restoration of workbench.js failed');
  const next = patched.output;
  execFileSync(process.execPath, ['--input-type=module', '--check'], { input: next });
  const bindings = checkNewBindings(next, edits);

  const newBwpSha = sha(next);
  const newBwpName = `BusinessWorkbenchPage-inbound-members-modal-20261216-${newBwpSha.slice(0, 24)}.js`;
  const newUrl = `/assets/${newBwpName}`;

  const newMap = structuredClone(oldMap);
  let replaced = 0;
  for (const table of [newMap.imports, ...Object.values(newMap.scopes || {})]) {
    for (const [k, v] of Object.entries(table || {})) {
      if (v === oldUrl) {
        table[k] = newUrl;
        replaced++;
      }
    }
  }
  assert(replaced > 0, 'importmap must reference live BWP URL');
  if (oldMap.scopes?.[oldUrl]) newMap.scopes[newUrl] = structuredClone(oldMap.scopes[oldUrl]);

  const nextHtml = html.replace(imMatch[1], JSON.stringify(newMap)).replaceAll(`src="${oldUrl}"`, `src="${newUrl}"`);
  assert.equal(
    nextHtml.replace(JSON.stringify(newMap), imMatch[1]).replaceAll(`src="${newUrl}"`, `src="${oldUrl}"`),
    html,
    'Exact inverse restoration of index.html failed',
  );

  const manifest = {
    scope: 'inbound-members-modal-20261216-frontend',
    builtAtUtc: new Date().toISOString(),
    oldBwpName,
    oldUrl,
    oldBwpSha256: oldBwpSha,
    newBwpName,
    newUrl,
    newBwpSha256: newBwpSha,
    oldHtmlSha256: oldHtmlSha,
    newHtmlSha256: sha(nextHtml),
    replacedImportMapEntries: replaced,
    patches: edits.map(e => ({ label: e.label, oldStart: e.start, oldEnd: e.end, newStart: e.newStart, newEnd: e.newEnd, oldSha256: sha(e.oldText), newSha256: sha(e.text) })),
    proofs: {
      exactInverse: patched.restoredByteEqual,
      htmlExactInverse: true,
      fullESMSyntax: true,
      bindings,
      preservedProtectedRegions: protectedRegions.map(r => r.name),
    },
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, newBwpName), next);
  fs.writeFileSync(path.join(outDir, 'admin-index.html'), nextHtml);
  fs.writeFileSync(path.join(outDir, 'baseline-admin-index.html'), html);
  fs.writeFileSync(path.join(outDir, 'frontend-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  console.log('INBOUND_MEMBERS_MODAL_FRONTEND_BUILD_PASS', JSON.stringify({
    oldBwpName,
    newBwpName,
    newBwpSha256: manifest.newBwpSha256,
    oldHtmlSha256: manifest.oldHtmlSha256,
    newHtmlSha256: manifest.newHtmlSha256,
    replacedImportMapEntries: replaced,
  }));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
