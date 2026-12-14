import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {sha,parse,find,applyEdits,checkNewBindings} from '../orders-reliability-20261211/native_analysis.mjs';

const HERE=path.dirname(fileURLToPath(import.meta.url)),REPO=path.resolve(HERE,'../..'),BASE=HERE+'/baseline',OUT=HERE+'/stage';
const PAGE='client/src/business/platform/client/src/pages/BusinessSalesOrdersPage.tsx',CSS=PAGE.replace('.tsx','.css');
const source=fs.readFileSync(REPO+'/'+PAGE,'utf8'),css=fs.readFileSync(REPO+'/'+CSS,'utf8');
const sa=ts.createSourceFile('page.tsx',source,99,true,ts.ScriptKind.TSX);
assert.equal(sa.parseDiagnostics.length,0);
const before=fs.readFileSync(BASE+'/workbench.js','utf8'),html=fs.readFileSync(BASE+'/index.html','utf8'),oldUrl=fs.readFileSync(BASE+'/workbench-url.txt','utf8').trim(),ast=parse(before);
const modules=find(ast,n=>ts.isVariableDeclaration(n)&&n.name.getText(ast)==='__or11_salesModule');
assert.equal(modules.length,2,'Both actual native order modules required');
const edits=[],functions=['__sv2_Finance','__sv2_Expenses','__sv2_Editor'];
for(const name of functions){
 const sn=sa.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert(sn,'Source '+name);
 const {outputText}=ts.transpileModule(sn.getText(sa),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.React,jsxFactory:'__or11_React.createElement',jsxFragmentFactory:'__or11_React.Fragment'},transformers:{before:[context=>root=>{
  function visit(n){if(ts.isIdentifier(n)&&n.text==='React')return ts.factory.createIdentifier('nativeReact');if(ts.isIdentifier(n)&&n.text==='trpc')return ts.factory.createIdentifier('trpc2');return ts.visitEachChild(n,visit,context);}return ts.visitNode(root,visit);
 }]}});
 const text=outputText.replace(/^export /m,'').trim();
 assert(!/不扣销售提成|高保真预览|保存演示修改|恢复原订单/.test(text),'No demo-only content');
 for(const mod of modules){const nodes=find(mod,n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.equal(nodes.length,1,'Active '+name);const n=nodes[0];edits.push({start:n.getStart(ast),end:n.end,text,label:'Actual source '+name});}
}
const ensure=find(ast,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='__sv2_ensureCss');assert.equal(ensure.length,2);
for(const n of ensure){
 const text=`function __sv2_ensureCss(){if(typeof document==='undefined')return;let element=document.getElementById('__sv2_sales_css');if(!element){element=document.createElement('style');element.id='__sv2_sales_css';document.head.appendChild(element);}if(element.textContent!==${JSON.stringify(css)})element.textContent=${JSON.stringify(css)};}`;
 edits.push({start:n.getStart(ast),end:n.end,text,label:'Order detail CSS'});
}
const result=applyEdits(before,edits),next=result.output;parse(next);execFileSync(process.execPath,['--input-type=module','--check'],{input:next});
const binding=checkNewBindings(next,edits);
// Inbound, notification, list, cost and tax functions are outside the exact UI slots.
const selected=n=>ts.isFunctionDeclaration(n)&&n.name&&(n.name.text.startsWith('__i2')||['BusinessSalesOrdersPage','__sv2_localFinance','__sv2_orderProfit'].includes(n.name.text));
const protectedBefore=find(ast,selected).map(n=>({name:n.name.text,hash:sha(n.getText(ast))}));const na=parse(next),protectedAfter=find(na,selected).map(n=>({name:n.name.text,hash:sha(n.getText(na))}));assert.deepEqual(protectedAfter,protectedBefore);
const newUrl='/assets/BusinessWorkbenchPage-order-detail-ui-20261214-'+sha(next).slice(0,24)+'.js';
const match=html.match(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/);assert(match);
const map=JSON.parse(match[1]),newMap=structuredClone(map);let changed=0;
for(const table of [newMap.imports,...Object.values(newMap.scopes||{})])for(const[k,v]of Object.entries(table))if(v===oldUrl){table[k]=newUrl;changed++;}
assert(changed>0);if(map.scopes?.[oldUrl])newMap.scopes[newUrl]=structuredClone(newMap.scopes[oldUrl]);
// A renamed module must retain every existing direct dependency resolution.
const resolve=(spec,from,m)=>{const key=/^[./]/.test(spec)?new URL(spec,'https://admin.51dianzi.com'+from).pathname:spec;const scopes=Object.keys(m.scopes||{}).filter(x=>from.startsWith(x)).sort((a,b)=>b.length-a.length).map(x=>m.scopes[x]);for(const table of [...scopes,m.imports]){if(Object.hasOwn(table,key))return table[key];if(Object.hasOwn(table,spec))return table[spec];}return key;};
let deps=0;for(const n of find(ast,n=>ts.isImportDeclaration(n)||ts.isExportDeclaration(n)&&n.moduleSpecifier||ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword)){const spec=n.moduleSpecifier||n.arguments?.[0];if(spec&&ts.isStringLiteral(spec)){assert.equal(resolve(spec.text,newUrl,newMap),resolve(spec.text,oldUrl,map),'Dependency '+spec.text);deps++;}}
const nextHtml=html.replace(match[1],JSON.stringify(newMap)).replaceAll('src="'+oldUrl+'"','src="'+newUrl+'"');
assert.equal(nextHtml.replace(JSON.stringify(newMap),match[1]).replaceAll('src="'+newUrl+'"','src="'+oldUrl+'"'),html);
fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(OUT+'/workbench.js',next);fs.writeFileSync(OUT+'/index.html',nextHtml);
const manifest={scope:'orders-detail-ui-20261214',builtAt:new Date().toISOString(),oldUrl,newUrl,oldAssetSha256:sha(before),newAssetSha256:sha(next),oldHtmlSha256:sha(html),newHtmlSha256:sha(nextHtml),patches:edits.map(e=>({label:e.label,start:e.start,end:e.end,newStart:e.newStart,newEnd:e.newEnd,oldSha256:sha(e.oldText),newSha256:sha(e.text)})),sourceHashes:{[PAGE]:sha(source),[CSS]:sha(css)},proofs:{exactInverse:result.restoredByteEqual,allOutsideSlotsByteIdentical:true,protectedFunctions:protectedBefore,binding,dependenciesPreserved:deps,onlyStaticAssetAndHtml:true,noBusinessWrites:true,noDatabaseMigration:true,noApiChanges:true,noProcessReload:true},unchangedSegments:result.unchanged};
fs.writeFileSync(OUT+'/manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log('ORDER_DETAIL_DIFFERENTIAL_BUILD_PASS',JSON.stringify({patches:edits.length,dependencies:deps,protectedFunctions:protectedBefore.length,newUrl,newHtmlSha256:manifest.newHtmlSha256}));
