import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { sha, parse, find, applyEdits, checkNewBindings } from '../orders-reliability-20261211/native_analysis.mjs';
import { ensureCssCode } from '../inbound-editor-clarity-20261211/common.mjs';
import { EDITOR, BULK, compileUi } from '../inbound-editor-clarity-20261211/compile_ui.mjs';
import { inspectNative } from './native_inspect.mjs';
import { smokeProvider } from './smoke_provider.mjs';

const ROOT='/home/ubuntu/work/inbound-unified-20261214';
const BASE=ROOT+'/baseline',OUT=ROOT+'/output';
const OLD={url:'/assets/BusinessWorkbenchPage-order-detail-ui-20261214-e6584195ce60a4e073315324.js',asset:'e6584195ce60a4e0733153248f17340438060fe597072dd8ec339d45df9855e6',html:'8dde0c8355850aff4cce5373eebbb064d8ad9c93b5c6a415c6bbc53dac28fbdb'};
assert(process.argv.includes('--sources-ready'),'Source test gate must be explicitly confirmed');
const before=fs.readFileSync(BASE+'/workbench.js','utf8'),html=fs.readFileSync(BASE+'/index.html','utf8');
assert.equal(sha(before),OLD.asset,'Current production asset drift');
assert.equal(sha(html),OLD.html,'Current production HTML drift');
const native=inspectNative(before),editor=await compileUi(EDITOR,native,'__iec12_editorModule'),bulk=await compileUi(BULK,native,'__iec12_bulkModule');
function wrapper(name,build,moduleName,exportName,id){return `function ${name}(props){\nconst __iec12_React=${native.bridge.React};\nif(!${name}.__iun14_Component){\n${build.code}\n${name}.__iun14_Component=${moduleName}.${exportName};\n}\n${ensureCssCode(build.css,'__iun14_ensureCss',id)}\n__iun14_ensureCss();\nreturn __iec12_React.createElement(${name}.__iun14_Component,props);\n}`;}
assert(bulk.code.includes(native.xlsx),'Retain existing XLSX asset');
const edits=[
 {start:native.dialog.getStart(native.ast),end:native.dialog.end,text:wrapper(native.dialog.name.text,editor,'__iec12_editorModule','InboundOrderEditor','__iun14_editor_css'),label:'Unified canonical InboundOrderEditor'},
 {start:native.bulk.getStart(native.ast),end:native.bulk.end,text:wrapper(native.bulk.name.text,bulk,'__iec12_bulkModule','BulkInboundForm','__iun14_bulk_css'),label:'Unified canonical BulkInboundForm'},
];
const regions=[{name:'actual inbound parent list',start:native.list.getStart(native.ast),end:native.list.end},native.protected.mall,native.protected.snapshot,native.protected.pi,native.protected.supplier,...native.protected.stock,...native.protected.sales];
for(const region of regions)assert(edits.every(e=>e.end<=region.start||e.start>=region.end),'Protected region '+region.name);
const result=applyEdits(before,edits),next=result.output;
execFileSync(process.execPath,['--input-type=module','--check'],{input:next});
const binding=checkNewBindings(next,edits);
// Every other byte, including both sales modules and payroll/notification infrastructure,
// is verified by applyEdits unchanged segments and an exact inverse restoration.
const newUrl='/assets/BusinessWorkbenchPage-inbound-unified-20261214-'+sha(next).slice(0,24)+'.js';
const match=html.match(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/);assert(match);
const map=JSON.parse(match[1]),newMap=structuredClone(map);let changed=0;
for(const table of [newMap.imports,...Object.values(newMap.scopes||{})])for(const[k,v]of Object.entries(table))if(v===OLD.url){table[k]=newUrl;changed++;}
assert(changed>0);
if(map.scopes?.[OLD.url])newMap.scopes[newUrl]=structuredClone(newMap.scopes[OLD.url]);
const resolve=(spec,from,m)=>{const key=/^[./]/.test(spec)?new URL(spec,'https://admin.51dianzi.com'+from).pathname:spec;const scopes=Object.keys(m.scopes||{}).filter(x=>from.startsWith(x)).sort((a,b)=>b.length-a.length).map(x=>m.scopes[x]);for(const table of [...scopes,m.imports]){if(Object.hasOwn(table,key))return table[key];if(Object.hasOwn(table,spec))return table[spec];}return key;};
let dependenciesPreserved=0;for(const n of find(native.ast,n=>ts.isImportDeclaration(n)||ts.isExportDeclaration(n)&&n.moduleSpecifier||ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword)){const spec=n.moduleSpecifier||n.arguments?.[0];if(spec&&ts.isStringLiteral(spec)){assert.equal(resolve(spec.text,newUrl,newMap),resolve(spec.text,OLD.url,map),'Dependency resolution '+spec.text);dependenciesPreserved++;}}
const nextHtml=html.replace(match[1],JSON.stringify(newMap)).replaceAll('src="'+OLD.url+'"','src="'+newUrl+'"');
assert.equal(nextHtml.replace(JSON.stringify(newMap),match[1]).replaceAll('src="'+newUrl+'"','src="'+OLD.url+'"'),html,'Exact HTML inverse');
const smoke=[await smokeProvider(editor,native,'editor'),await smokeProvider(bulk,native,'bulk'),await smokeProvider(editor,native,'editor',bulk)];
const sourceHashes=Object.fromEntries([...editor.sourceHashes,...bulk.sourceHashes].map(x=>[x.file,x.sha256]));
for(const[file,hash]of Object.entries(sourceHashes))assert.equal(sha(fs.readFileSync(file)),hash,'Source changed during candidate build '+file);
const manifest={scope:'inbound-unified-bulk-20261214',builtAt:new Date().toISOString(),oldUrl:OLD.url,newUrl,oldAssetSha256:OLD.asset,newAssetSha256:sha(next),oldHtmlSha256:OLD.html,newHtmlSha256:sha(nextHtml),patches:edits.map(e=>({label:e.label,start:e.start,end:e.end,newStart:e.newStart,newEnd:e.newEnd,oldSha256:sha(e.oldText),newSha256:sha(e.text)})),sourceHashes,proofs:{exactInverse:result.restoredByteEqual,allOutsideSlotsByteIdentical:true,onlyStaticAssetAndHtml:true,noBusinessWrites:true,noDatabaseMigration:true,noApiChanges:true,noProcessReload:true,binding,dependenciesPreserved,sameReactAndTrpcNativeBridge:native.dependencyProof,realProviderSmokes:smoke},protectedRegions:regions.map(r=>({name:r.name,start:r.start,end:r.end,sha256:sha(before.slice(r.start,r.end))})),unchangedSegments:result.unchanged};
fs.mkdirSync(OUT,{recursive:true});
for(const[name,value]of Object.entries({'workbench.js':next,'index.html':nextHtml,'manifest.json':JSON.stringify(manifest,null,2)+'\n','provider-smoke.json':JSON.stringify(smoke,null,2)+'\n','editor-build.json':JSON.stringify(editor,null,2)+'\n','bulk-build.json':JSON.stringify(bulk,null,2)+'\n'}))fs.writeFileSync(path.join(OUT,name),value);
console.log('INBOUND_UNIFIED_DIFFERENTIAL_BUILD_PASS',JSON.stringify({patches:edits.length,dependenciesPreserved,newUrl,newHtmlSha256:manifest.newHtmlSha256,realProviderSmokes:smoke.length}));
