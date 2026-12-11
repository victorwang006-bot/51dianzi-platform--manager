import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import esbuild from 'esbuild';
import ts from 'typescript';
import { REPO, gate, parse, sha } from './common.mjs';
import { dependencyBridge } from './native_inspect.mjs';
export const UIROOT = path.join(REPO, 'client/src/business/platform/client/src');
export const LIST = path.join(UIROOT, 'pages/InboundManagement.tsx');
export const EDITOR = path.join(UIROOT, 'components/inbound/InboundOrderEditor.tsx');
const SOURCE_FILES = new Set([LIST, EDITOR, path.join(UIROOT,'components/inbound/InboundDocuments.tsx'), path.join(UIROOT,'components/inbound/InboundLogicalDocumentMembers.tsx'), path.join(UIROOT,'components/inbound/inboundDocumentDraft.ts')]);
export function canonicalAllowed(file) {
  return SOURCE_FILES.has(file) || (path.dirname(file) === path.join(UIROOT,'lib') && /^inbound[A-Z]\w*\.ts$/.test(path.basename(file))) || (path.dirname(file) === path.join(UIROOT,'components/inbound') && /^inboundDocument\w*\.ts$/.test(path.basename(file))) || (path.dirname(file) === path.resolve(UIROOT,'../../shared') && /^inbound\w*\.ts$/.test(path.basename(file)));
}
function cssAllowed(file) { return path.dirname(file) === path.join(UIROOT,'pages') && /^InboundManagement(?:\.\w+)?\.css$/.test(path.basename(file)) || path.dirname(file) === path.join(UIROOT,'components/inbound') && /^(?:InboundOrderEditor|InboundDocument\w*)\.css$/.test(path.basename(file)); }
export function resolveImport(specifier, importer) {
  if (specifier.startsWith('@/')) return path.join(REPO,'client/src',specifier.slice(2));
  if (specifier.startsWith('.')) return path.resolve(path.dirname(importer),specifier);
  if (path.isAbsolute(specifier)) return path.normalize(specifier);
  return specifier;
}
function existing(candidate) {
  if (!path.isAbsolute(candidate)) return null;
  for (const p of [candidate,candidate+'.ts',candidate+'.tsx',candidate+'.js',path.join(candidate,'index.ts'),path.join(candidate,'index.tsx')]) if (fs.existsSync(p)&&fs.statSync(p).isFile()) return p;
  return null;
}
export function sourceImports(file) {
  const text=fs.readFileSync(file,'utf8'), ast=ts.createSourceFile(file,text,99,true,file.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  assert.equal(ast.parseDiagnostics.length,0,'Canonical source parse failed: '+file);
  return ast.statements.filter(ts.isImportDeclaration).map(n=>{
    const clause=n.importClause, names=[];
    if (clause&&!clause.isTypeOnly) {
      if(clause.name) names.push({name:'default',local:clause.name.text});
      if(clause.namedBindings&&ts.isNamespaceImport(clause.namedBindings))names.push({name:'*',local:clause.namedBindings.name.text});
      if(clause.namedBindings&&ts.isNamedImports(clause.namedBindings))for(const e of clause.namedBindings.elements)if(!e.isTypeOnly)names.push({name:e.propertyName?.text||e.name.text,local:e.name.text});
    }
    return {specifier:n.moduleSpecifier.text,names,typeOnly:!!clause?.isTypeOnly,sideEffect:!clause};
  });
}
export function inspectDependencies(entry,native) {
  const seen=new Set(), records=[];
  function walk(file) {
    if(seen.has(file))return;seen.add(file);
    for(const imp of sourceImports(file)) {
      if(imp.typeOnly||imp.names.length===0&&!imp.sideEffect)continue;
      const candidate=resolveImport(imp.specifier,file),source=existing(candidate);
      if(source&&cssAllowed(source)){records.push({importer:file,importPath:source,cssOnly:true});continue;}
      // Editor is patched independently; the list references its actual native wrapper.
      if(source&&canonicalAllowed(source)&&!(entry===LIST&&source===EDITOR)) {records.push({importer:file,importPath:source,canonicalPrivate:true});walk(source);continue;}
      assert(!imp.sideEffect,'Unapproved side-effect import: '+candidate);
      records.push({importer:file,importPath:candidate,nativeBridgeOnly:true,exports:imp.names.map(n=>({name:n.name,local:n.local,native:dependencyBridge(native,candidate,n.name)}))});
    }
  }
  walk(entry);return {entry,records,canonicalFiles:[...seen]};
}
export async function compileUi(entry,native,name) {
  gate();
  const inspection=inspectDependencies(entry,native), snapshots=new Map(), css=new Map(), dependencies=new Map();
  const requested=new Map();
  for(const r of inspection.records)if(r.nativeBridgeOnly){if(!requested.has(r.importPath))requested.set(r.importPath,new Map());for(const e of r.exports)requested.get(r.importPath).set(e.name,e.native);}
  const snapshot=file=>{if(!snapshots.has(file)){const content=fs.readFileSync(file,'utf8');snapshots.set(file,{sha256:sha(content),content});}return snapshots.get(file).content;};
  function bridgeText(identifier) {
    const exports=requested.get(identifier);assert(exports,'No inspected imports for native bridge: '+identifier);
    if(identifier==='react'){
      const r=native.bridge.React;
      const keys=['Children','Component','PureComponent','Fragment','StrictMode','Suspense','cloneElement','createContext','createElement','createRef','forwardRef','isValidElement','lazy','memo','startTransition','use','useCallback','useContext','useDebugValue','useDeferredValue','useEffect','useId','useImperativeHandle','useInsertionEffect','useLayoutEffect','useMemo','useOptimistic','useReducer','useRef','useState','useSyncExternalStore','useTransition','version'];
      return `const React = ${r};export default React;\n`+keys.map(k=>`export const ${k} = React.${k};`).join('\n');
    }
    return [...exports].map(([key,value])=>key==='default'?`export default ${value};`:`export const ${key} = ${value};`).join('\n');
  }
  const build=await esbuild.build({stdin:{contents:`export ${entry===LIST?'{ default }':'{ InboundOrderEditor }'} from ${JSON.stringify(entry)};`,resolveDir:REPO,sourcefile:name+'-entry.ts',loader:'ts'},bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',minify:false,treeShaking:true,legalComments:'none',charset:'utf8',sourcemap:false,jsx:'transform',jsxFactory:'__id12_React.createElement',jsxFragment:'__id12_React.Fragment',tsconfigRaw:{compilerOptions:{jsx:'react',target:'ES2022',useDefineForClassFields:true}},metafile:true,logLevel:'silent',plugins:[{name:'canonical-private-sources-same-native-provider',setup(b){
    b.onResolve({filter:/.*/},args=>{
      assert(args.path!=='react/jsx-runtime'&&args.path!=='@tanstack/react-query'&&args.path!=='@trpc/react-query','Never bundle provider or client registry');
      const candidate=resolveImport(args.path,args.importer||entry),source=existing(candidate);
      if(source&&cssAllowed(source))return {path:source,namespace:'canonical-css'};
      if(source&&canonicalAllowed(source)&&!(entry===LIST&&source===EDITOR))return {path:source,namespace:'canonical-private-source'};
      const contents=bridgeText(candidate);dependencies.set(candidate,{nativeBridgeOnly:true,exports:[...requested.get(candidate)].map(([name,native])=>({name,native}))});return {path:candidate,namespace:'native-instance-bridge',pluginData:{contents}};
    });
    b.onLoad({filter:/.*/,namespace:'canonical-private-source'},args=>({contents:snapshot(args.path),loader:args.path.endsWith('tsx')?'tsx':'ts',resolveDir:path.dirname(args.path)}));
    b.onLoad({filter:/.*/,namespace:'canonical-css'},args=>{css.set(args.path,snapshot(args.path));return {contents:'',loader:'js'};});
    b.onLoad({filter:/.*/,namespace:'native-instance-bridge'},args=>({contents:args.pluginData.contents,loader:'js'}));
  }}]});
  const emitted=build.outputFiles[0].text,ast=parse(emitted),decls=ast.statements.filter(ts.isExportDeclaration);assert.equal(decls.length,1);assert.equal(ast.statements.filter(ts.isImportDeclaration).length,0);
  const decl=decls[0];assert(decl.exportClause&&ts.isNamedExports(decl.exportClause)&&!decl.moduleSpecifier);
  const exported=decl.exportClause.elements.map(e=>JSON.stringify(e.name.text)+':'+(e.propertyName?.text||e.name.text)).join(',');
  const body=emitted.slice(0,decl.getStart(ast))+emitted.slice(decl.end),code=`var ${name}=(()=>{\n${body}\nreturn {${exported}};\n})();\n`;
  assert(!/\b(?:createTRPCReact|QueryClientProvider|new QueryClient|newInformationBridge|__require)\b/.test(code),'Private runtime must not contain another provider/client/notification registry');
  for(const [file,s]of snapshots)assert.equal(sha(fs.readFileSync(file)),s.sha256,'Source changed during compilation: '+file);
  return {code,css:[...css.values()].join('\n'),cssFiles:[...css.keys()],dependencies:[...dependencies].map(([importPath,v])=>({importPath,...v})),sourceHashes:[...snapshots].map(([file,s])=>({file,sha256:s.sha256})),metafile:build.metafile,metafileInputs:Object.keys(build.metafile.inputs)};
}
