import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import esbuild from 'esbuild';
import ts from 'typescript';
import postcss from 'postcss';
import { REPO, gate, parse, sha } from './common.mjs';
import { dependencyBridge } from './native_inspect.mjs';
import { sourceImports, resolveImport } from '../inbound-document-20261211/compile_ui.mjs';
export { sourceImports, resolveImport };
export const UIROOT = path.join(REPO, 'client/src/business/platform/client/src');
export const EDITOR = path.join(UIROOT, 'components/inbound/InboundOrderEditor.tsx');
export const BULK = path.join(UIROOT, 'components/inbound/BulkInboundForm.tsx');
const PRIVATE = new Set([EDITOR,BULK,...['InboundDocuments.tsx','InboundLogicalDocumentMembers.tsx','inboundDocumentDraft.ts'].map(n=>path.join(UIROOT,'components/inbound',n))]);
export function canonicalAllowed(file) {
  return PRIVATE.has(file) || path.dirname(file)===path.join(UIROOT,'lib') && /^inbound[A-Z]\w*\.ts$/.test(path.basename(file)) || path.dirname(file)===path.join(UIROOT,'components/inbound') && /^inboundDocument\w*\.ts$/.test(path.basename(file)) || path.dirname(file)===path.resolve(UIROOT,'../../shared') && /^inbound\w*\.ts$/.test(path.basename(file));
}
const cssAllowed = file => path.dirname(file)===path.join(UIROOT,'components/inbound') && /^(?:InboundOrderEditor|BulkInboundForm|InboundDocument\w*)\.css$/.test(path.basename(file));
function existing(candidate) {
  if (!path.isAbsolute(candidate)) return null;
  return [candidate,candidate+'.ts',candidate+'.tsx',candidate+'.js',path.join(candidate,'index.ts'),path.join(candidate,'index.tsx')].find(p=>fs.existsSync(p)&&fs.statSync(p).isFile()) || null;
}
function privateFor(entry,source) { return canonicalAllowed(source) && !(entry===EDITOR&&source===BULK) && !(entry===BULK&&source===EDITOR); }
export function inspectCss(file, content=fs.readFileSync(file,'utf8')) {
  assert(cssAllowed(file),'Unapproved CSS file '+file);
  const root=postcss.parse(content,{from:file}),selectors=[];
  root.walkAtRules(rule=>assert(['media','supports','layer'].includes(rule.name),'Unapproved CSS at-rule '+rule.name));
  root.walkRules(rule=>{
    for(const selector of rule.selectors) {
      assert(/^(?:\.inb2(?=[\s.:#\[>+~*]|$)|\.i2-supplier-create-(?:head|body)(?=[\s.:#\[>+~*]|$)|\.inbound-bulk-[\w-]+(?=[\s.:#\[>+~*]|$)|\.inbound-document[\w-]*(?=[\s.:#\[>+~*]|$))/.test(selector.trim()),'CSS would affect unrelated pages: '+selector);
      selectors.push(selector);
    }
  });
  root.walkDecls(d=>assert(!/@import|url\s*\(/i.test(d.value),'CSS must not introduce new remote/public assets'));
  return {file,sha256:sha(content),selectors:selectors.length,onlyInboundScopedSelectors:true};
}
export function inspectDependencies(entry,native) {
  assert([EDITOR,BULK].includes(entry),'Only editor and Bulk entrypoints allowed');
  const seen=new Set(),records=[],cssFiles=new Set();
  function walk(file) {
    if(seen.has(file))return;seen.add(file);
    for(const imp of sourceImports(file)) {
      if(imp.typeOnly||imp.names.length===0&&!imp.sideEffect)continue;
      const candidate=resolveImport(imp.specifier,file),source=existing(candidate);
      if(source&&cssAllowed(source)){records.push({importer:file,importPath:source,cssOnly:true});cssFiles.add(source);continue;}
      if(source&&privateFor(entry,source)){records.push({importer:file,importPath:source,canonicalPrivate:true});walk(source);continue;}
      assert(!imp.sideEffect,'Unapproved side-effect import '+candidate);
      records.push({importer:file,importPath:candidate,nativeBridgeOnly:true,exports:imp.names.map(n=>({name:n.name,local:n.local,native:dependencyBridge(native,candidate,n.name)}))});
    }
    // Dynamic XLSX is the existing native asset, never a bundled npm package.
    const ast=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),99,true,file.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
    function visit(n){if(ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword){assert(n.arguments.length===1&&ts.isStringLiteral(n.arguments[0])&&n.arguments[0].text==='xlsx','Unapproved private dynamic import '+n.getText(ast));records.push({importer:file,importPath:'xlsx',dynamicExternal:true,native:native.xlsx});}ts.forEachChild(n,visit);}visit(ast);
  }
  walk(entry);
  return {entry,records,canonicalFiles:[...seen],cssFiles:[...cssFiles],cssProofs:[...cssFiles].map(file=>inspectCss(file))};
}
export async function compileUi(entry,native,name) {
  gate();
  const inspection=inspectDependencies(entry,native),snapshots=new Map(),css=new Map(),dependencies=new Map(),requested=new Map();
  for(const r of inspection.records)if(r.nativeBridgeOnly){if(!requested.has(r.importPath))requested.set(r.importPath,new Map());for(const e of r.exports)requested.get(r.importPath).set(e.name,e.native);}
  const snapshot=file=>{if(!snapshots.has(file)){const content=fs.readFileSync(file,'utf8');snapshots.set(file,{sha256:sha(content),content});}return snapshots.get(file).content;};
  // Freeze all inspected private sources before esbuild starts, not on first load.
  for(const file of [...inspection.canonicalFiles,...inspection.cssFiles])snapshot(file);
  function bridgeText(identifier) {
    const values=requested.get(identifier);assert(values,'No approved imports for bridge '+identifier);
    if(identifier==='react'){
      const keys=['Children','Component','PureComponent','Fragment','StrictMode','Suspense','cloneElement','createContext','createElement','createRef','forwardRef','isValidElement','lazy','memo','startTransition','use','useCallback','useContext','useDebugValue','useDeferredValue','useEffect','useId','useImperativeHandle','useInsertionEffect','useLayoutEffect','useMemo','useOptimistic','useReducer','useRef','useState','useSyncExternalStore','useTransition','version'];
      return `const React = ${native.bridge.React}; export default React;\n`+keys.map(k=>`export const ${k}=React.${k};`).join('\n');
    }
    return [...values].map(([key,value])=>key==='default'?`export default ${value};`:`export const ${key}=${value};`).join('\n');
  }
  const exportName=entry===EDITOR?'InboundOrderEditor':'BulkInboundForm';
  const build=await esbuild.build({stdin:{contents:`export { ${exportName} } from ${JSON.stringify(entry)};`,resolveDir:REPO,sourcefile:name+'-entry.ts',loader:'ts'},bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',minify:false,treeShaking:true,legalComments:'none',charset:'utf8',sourcemap:false,jsx:'transform',jsxFactory:'__iec12_React.createElement',jsxFragment:'__iec12_React.Fragment',tsconfigRaw:{compilerOptions:{jsx:'react',target:'ES2022',useDefineForClassFields:true}},metafile:true,logLevel:'silent',plugins:[{name:'editor-bulk-private-sources-native-provider-only',setup(b){
    b.onResolve({filter:/.*/},args=>{
      assert(!['react/jsx-runtime','@tanstack/react-query','@trpc/react-query'].includes(args.path),'Never copy provider/client registries');
      if(args.path==='xlsx'){assert(args.kind==='dynamic-import');dependencies.set('xlsx',{dynamicExternal:true,native:native.xlsx,exports:[]});return {path:native.xlsx,external:true};}
      const candidate=resolveImport(args.path,args.importer||entry),source=existing(candidate);
      if(source&&cssAllowed(source))return {path:source,namespace:'canonical-css'};
      if(source&&privateFor(entry,source))return {path:source,namespace:'canonical-private-source'};
      const contents=bridgeText(candidate);dependencies.set(candidate,{nativeBridgeOnly:true,exports:[...requested.get(candidate)].map(([name,native])=>({name,native}))});return {path:candidate,namespace:'native-instance-bridge',pluginData:{contents}};
    });
    b.onLoad({filter:/.*/,namespace:'canonical-private-source'},args=>({contents:snapshot(args.path),loader:args.path.endsWith('tsx')?'tsx':'ts',resolveDir:path.dirname(args.path)}));
    b.onLoad({filter:/.*/,namespace:'canonical-css'},args=>{const content=snapshot(args.path);inspectCss(args.path,content);css.set(args.path,content);return {contents:'',loader:'js'};});
    b.onLoad({filter:/.*/,namespace:'native-instance-bridge'},args=>({contents:args.pluginData.contents,loader:'js'}));
  }}]});
  const emitted=build.outputFiles[0].text,ast=parse(emitted),decls=ast.statements.filter(ts.isExportDeclaration);assert.equal(decls.length,1);assert.equal(ast.statements.filter(ts.isImportDeclaration).length,0);
  const decl=decls[0];assert(decl.exportClause&&ts.isNamedExports(decl.exportClause)&&!decl.moduleSpecifier);
  assert.deepEqual(decl.exportClause.elements.map(e=>e.name.text),[exportName],'Independent named export required');
  const exported=decl.exportClause.elements.map(e=>JSON.stringify(e.name.text)+':'+(e.propertyName?.text||e.name.text)).join(',');
  const body=emitted.slice(0,decl.getStart(ast))+emitted.slice(decl.end),code=`var ${name}=(()=>{\n${body}\nreturn {${exported}};\n})();\n`;
  assert(!/\b(?:createTRPCReact|QueryClientProvider|new QueryClient|newInformationBridge|__require)\b/.test(code),'No new provider/client/notification registry');
  const inputs=Object.keys(build.metafile.inputs);
  assert(!inputs.some(p=>p.includes('pages/InboundManagement') || p.endsWith(entry===EDITOR?'BulkInboundForm.tsx':'InboundOrderEditor.tsx')),'Do not copy list or the other component into a separate closure');
  for(const [file,s]of snapshots)assert.equal(sha(fs.readFileSync(file)),s.sha256,'Source changed during compile '+file);
  return {code,moduleName:name,exportName,css:[...css.values()].join('\n'),cssFiles:[...css.keys()],cssProofs:[...css].map(([file,content])=>inspectCss(file,content)),dependencies:[...dependencies].map(([importPath,v])=>({importPath,...v})),sourceHashes:[...snapshots].map(([file,s])=>({file,sha256:s.sha256})),metafile:build.metafile,metafileInputs:inputs};
}
