import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import esbuild from 'esbuild';
import ts from 'typescript';
import { REPO, gate, parse, sha } from './common.mjs';
import { dependencyBridge } from './native_inspect.mjs';
import { sourceImports, resolveImport } from '../inbound-document-20261211/compile_ui.mjs';

export const UIROOT = path.join(REPO, 'client/src/business/platform/client/src');
export const LIST = path.join(UIROOT, 'pages/InboundManagement.tsx');
const EDITOR = path.join(UIROOT, 'components/inbound/InboundOrderEditor.tsx');
const BULK = path.join(UIROOT, 'components/inbound/BulkInboundForm.tsx');

const PRIVATE = new Set([
  LIST,
  ...['InboundDocuments.tsx', 'InboundLogicalDocumentMembers.tsx', 'inboundDocumentDraft.ts'].map(n => path.join(UIROOT, 'components/inbound', n)),
]);

function canonicalAllowed(file) {
  return (
    PRIVATE.has(file) ||
    (path.dirname(file) === path.join(UIROOT, 'lib') && /^inbound[A-Z]\w*\.ts$/.test(path.basename(file))) ||
    (path.dirname(file) === path.join(UIROOT, 'components/inbound') && /^inboundDocument\w*\.ts$/.test(path.basename(file))) ||
    (path.dirname(file) === path.resolve(UIROOT, '../../shared') && /^inbound\w*\.ts$/.test(path.basename(file)))
  );
}

const cssAllowed = file =>
  (path.dirname(file) === path.join(UIROOT, 'pages') && /^InboundManagement(?:\.v2)?\.css$/.test(path.basename(file))) ||
  (path.dirname(file) === path.join(UIROOT, 'components/inbound') && /^InboundDocument\w*\.css$/.test(path.basename(file)));

function existing(candidate) {
  if (!path.isAbsolute(candidate)) return null;
  return [candidate, candidate + '.ts', candidate + '.tsx', candidate + '.js', path.join(candidate, 'index.ts'), path.join(candidate, 'index.tsx')].find(p => fs.existsSync(p) && fs.statSync(p).isFile()) || null;
}

export function inspectDependencies(entry, native) {
  assert.equal(entry, LIST, 'Only InboundManagement list entrypoint allowed');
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
      if (source && canonicalAllowed(source) && source !== EDITOR && source !== BULK) {
        records.push({ importer: file, importPath: source, canonicalPrivate: true });
        walk(source);
        continue;
      }
      assert(!imp.sideEffect, 'Unapproved side-effect import: ' + candidate);
      records.push({
        importer: file,
        importPath: candidate,
        nativeBridgeOnly: true,
        exports: imp.names.map(n => ({ name: n.name, local: n.local, native: dependencyBridge(native, candidate, n.name) })),
      });
    }
  }
  walk(entry);
  return { entry, records, canonicalFiles: [...seen], cssFiles: [...cssFiles] };
}

export async function compileList(native, name) {
  gate();
  const inspection = inspectDependencies(LIST, native);
  const snapshots = new Map();
  const css = new Map();
  const dependencies = new Map();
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
    assert(values, 'No inspected imports for native bridge: ' + identifier);
    if (identifier === 'react') {
      const keys = ['Children', 'Component', 'PureComponent', 'Fragment', 'StrictMode', 'Suspense', 'cloneElement', 'createContext', 'createElement', 'createRef', 'forwardRef', 'isValidElement', 'lazy', 'memo', 'startTransition', 'use', 'useCallback', 'useContext', 'useDebugValue', 'useDeferredValue', 'useEffect', 'useId', 'useImperativeHandle', 'useInsertionEffect', 'useLayoutEffect', 'useMemo', 'useOptimistic', 'useReducer', 'useRef', 'useState', 'useSyncExternalStore', 'useTransition', 'version'];
      return `const React = ${native.bridge.React}; export default React;\n` + keys.map(k => `export const ${k} = React.${k};`).join('\n');
    }
    return [...values].map(([key, value]) => (key === 'default' ? `export default ${value};` : `export const ${key} = ${value};`)).join('\n');
  }

  const build = await esbuild.build({
    stdin: { contents: `export { default } from ${JSON.stringify(LIST)};`, resolveDir: REPO, sourcefile: name + '-entry.ts', loader: 'ts' },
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
    jsxFactory: '__irl12_React.createElement',
    jsxFragment: '__irl12_React.Fragment',
    tsconfigRaw: { compilerOptions: { jsx: 'react', target: 'ES2022', useDefineForClassFields: true } },
    metafile: true,
    logLevel: 'silent',
    plugins: [
      {
        name: 'receive-list-private-sources-native-provider-only',
        setup(b) {
          b.onResolve({ filter: /.*/ }, args => {
            assert(!['react/jsx-runtime', '@tanstack/react-query', '@trpc/react-query'].includes(args.path), 'Never copy provider/client registries');
            const candidate = resolveImport(args.path, args.importer || LIST);
            const source = existing(candidate);
            if (source && cssAllowed(source)) return { path: source, namespace: 'canonical-css' };
            if (source && canonicalAllowed(source) && source !== EDITOR && source !== BULK) return { path: source, namespace: 'canonical-private-source' };
            const contents = bridgeText(candidate);
            dependencies.set(candidate, { nativeBridgeOnly: true, exports: [...requested.get(candidate)].map(([k, v]) => ({ name: k, native: v })) });
            return { path: candidate, namespace: 'native-instance-bridge', pluginData: { contents } };
          });
          b.onLoad({ filter: /.*/, namespace: 'canonical-private-source' }, args => ({ contents: snapshot(args.path), loader: args.path.endsWith('tsx') ? 'tsx' : 'ts', resolveDir: path.dirname(args.path) }));
          b.onLoad({ filter: /.*/, namespace: 'canonical-css' }, args => {
            css.set(args.path, snapshot(args.path));
            return { contents: '', loader: 'js' };
          });
          b.onLoad({ filter: /.*/, namespace: 'native-instance-bridge' }, args => ({ contents: args.pluginData.contents, loader: 'js' }));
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
  const code = `var ${name}=(()=>{\n${body}\nreturn {${exported}};\n})();\n`;
  assert(!/\b(?:createTRPCReact|QueryClientProvider|new QueryClient|newInformationBridge|__require)\b/.test(code), 'No new provider/client/notification registry');
  const inputs = Object.keys(build.metafile.inputs);
  assert(!inputs.some(p => p.endsWith('InboundOrderEditor.tsx') || p.endsWith('BulkInboundForm.tsx')), 'List bundle must bridge to native editor and bulk');
  for (const [file, s] of snapshots) assert.equal(sha(fs.readFileSync(file)), s.sha256, 'Source changed during compile ' + file);

  return {
    code,
    moduleName: name,
    exportName: 'default',
    css: [...css.values()].join('\n'),
    cssFiles: [...css.keys()],
    dependencies: [...dependencies].map(([importPath, v]) => ({ importPath, ...v })),
    sourceHashes: [...snapshots].map(([file, s]) => ({ file, sha256: s.sha256 })),
    metafile: build.metafile,
    metafileInputs: inputs,
  };
}
