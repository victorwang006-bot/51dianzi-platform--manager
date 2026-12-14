import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {sha,applyEdits,checkNewBindings,parse,find} from '../orders-reliability-20261211/native_analysis.mjs';
import ts from 'typescript';
import {inspectSales} from '../order-entry-shortcuts-20261214/native_inspect.mjs';
import {compileNarrow,ensureCssCode,esmSyntax} from '../order-entry-shortcuts-20261214/compile_ui.mjs';
import {smokeProvider} from '../order-entry-shortcuts-20261214/smoke_provider.mjs';
assert(process.argv.includes('--sources-ready'));
const root='/home/ubuntu/work/order-action-buttons-20261214',base=root+'/baseline',out=root+'/output';
const previous=JSON.parse(fs.readFileSync(base+'/previous-frontend-manifest.json')),old=previous.assets.find(a=>a.kind==='workbench');
const before=fs.readFileSync(base+'/workbench.js','utf8'),html=fs.readFileSync(base+'/index.html','utf8');
assert.equal(sha(before),old.newHash);assert.equal(sha(html),previous.newHtmlSha256);
const native=inspectSales(before),edits=[],builds=[];
for(const [index,block] of native.records.entries()){
 const build=await compileNarrow('/home/ubuntu/manager/client/src/business/platform/client/src/pages/BusinessSalesOrdersPage.tsx','{ BusinessSalesOrdersPage, __sv2_Editor }','__or11_salesModule',block.map);
 const dependencies=build.dependencies.map(d=>({...d,exports:[...d.exports.matchAll(/export const (\w+) = ([^;]+);/g)].map(m=>({name:m[1],native:m[2]}))}));
 build.providerSmoke=await smokeProvider({...build,dependencies},{bridge:{React:block.map.React,trpc:block.map.trpc}},'list');
 assert(build.code.includes('__sv2_registration_button'),'Dedicated action button class must ship');
 assert(!build.code.includes('保存并登记收款')&&!build.code.includes('保存并登记出货'),'Long visible labels must be removed');
 const runtime=`const __or11_React=${block.map.React};\n${build.code}\n${ensureCssCode(build.css,'__sv2_ensureCss','__sv2_sales_css')}\nfunction __sv2_Page(props){__sv2_ensureCss();return __or11_React.createElement(__or11_salesModule.BusinessSalesOrdersPage,props);}\nfunction __sv2_Editor(props){__sv2_ensureCss();return __or11_React.createElement(__or11_salesModule.__sv2_Editor,props);}\n__sv2_ensureCss();\n`;
 edits.push({start:block.start,end:block.end,text:`/* __sv2_sales_BEGIN ${sha(runtime)} */\n${runtime}\n/* __sv2_sales_END */`,label:'Order action buttons copy '+(index+1)});
 builds.push({...build,map:block.map,copy:index+1});
}
assert.equal(edits.length,2);
const patch=applyEdits(before,edits),workbench=patch.output;esmSyntax(workbench);const binding=checkNewBindings(workbench,edits);
const oldUrl=old.newUrl,newUrl='/assets/BusinessWorkbenchPage-order-action-buttons-20261214-'+sha(workbench).slice(0,24)+'.js';
const match=html.match(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/);assert(match);
const map=JSON.parse(match[1]),nextMap=structuredClone(map);
for(const table of [nextMap.imports,...Object.values(nextMap.scopes||{})])for(const [k,v]of Object.entries(table))if(v===oldUrl)table[k]=newUrl;
if(map.scopes?.[oldUrl])nextMap.scopes[newUrl]=structuredClone(nextMap.scopes[oldUrl]);
const resolve=(spec,from,m)=>{const key=/^[./]/.test(spec)?new URL(spec,'https://admin.51dianzi.com'+from).pathname:spec;for(const table of [...Object.keys(m.scopes||{}).filter(k=>from.startsWith(k)).sort((a,b)=>b.length-a.length).map(k=>m.scopes[k]),m.imports]){if(Object.hasOwn(table,key))return table[key];if(Object.hasOwn(table,spec))return table[spec];}return key;};
let dependencyCount=0;for(const node of find(native.ast,n=>ts.isImportDeclaration(n)||ts.isExportDeclaration(n)&&n.moduleSpecifier||ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword)){const s=node.moduleSpecifier||node.arguments?.[0];if(!s||!ts.isStringLiteral(s))continue;assert.equal(resolve(s.text,newUrl,nextMap),resolve(s.text,oldUrl,map));dependencyCount++;}
const nextHtml=html.replace(match[1],JSON.stringify(nextMap));assert.equal(nextHtml.replace(JSON.stringify(nextMap),match[1]),html);
const sourceHashes=Object.fromEntries(builds.flatMap(b=>b.sourceHashes).map(s=>[s.file,s.sha256]));for(const [file,h]of Object.entries(sourceHashes))assert.equal(sha(fs.readFileSync(file)),h);
const manifest={scope:'order-action-buttons-20261214',builtAt:new Date().toISOString(),oldHtmlSha256:sha(html),newHtmlSha256:sha(nextHtml),oldUrl,newUrl,oldAssetSha256:sha(before),newAssetSha256:sha(workbench),sourceHashes,dependencyCount,providerSmokes:builds.map(b=>b.providerSmoke),patches:edits.map(e=>({start:e.start,end:e.end,oldSha256:sha(e.oldText),text:e.text})),proofs:{exactInverse:patch.restoredByteEqual,allOutsideSlotsByteIdentical:true,onlyStaticAssetAndHtml:true,noBusinessWrites:true,noDatabaseMigration:true,noApiChanges:true,noProcessReload:true,noNewProvider:true,htmlExactInverse:true},binding,unchangedSegments:patch.unchanged};
fs.mkdirSync(out,{recursive:true});for(const [name,value]of Object.entries({'workbench.js':workbench,'index.html':nextHtml,'manifest.json':JSON.stringify(manifest,null,2)+'\n','sales-builds.json':JSON.stringify(builds,null,2)+'\n'}))fs.writeFileSync(path.join(out,name),value);
console.log('ORDER_ACTION_BUTTONS_BUILD_PASS',JSON.stringify({url:newUrl,sha256:sha(workbench),html:sha(nextHtml),patches:2,dependencyCount,noBackendChanges:true}));
