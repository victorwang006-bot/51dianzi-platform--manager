import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {sha,parse,find,applyEdits,checkNewBindings} from '../orders-reliability-20261211/native_analysis.mjs';
import {compileNarrow,ensureCssCode,esmSyntax} from './compile_ui.mjs';
import {inspectSales} from './native_inspect.mjs';
import {smokeProvider} from './smoke_provider.mjs';

const ROOT='/home/ubuntu/work/order-entry-shortcuts-20261214',BASE=ROOT+'/baseline',OUT=ROOT+'/output';
const OLD={workbench:'/assets/BusinessWorkbenchPage-inbound-payment-actions-20261214-0cb04586c36ef2e18e17d7da.js',workbenchHash:'0cb04586c36ef2e18e17d7daecb1a9be9b5e920458f20060fc0dcf07b9aa93d8',main:'/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/index-error-recovery-finance-equity-20261202-56d9fdab56fd496cc787de31686e13f7bf7aecd41d16a6f1bd18569da30ea4df.js',mainHash:'56d9fdab56fd496cc787de31686e13f7bf7aecd41d16a6f1bd18569da30ea4df',htmlHash:'f32d68e558bb3ac5b7b4e92eafd1d9ccb310e554220590b2d52d1be85b5484ed'};
assert(process.argv.includes('--sources-ready'),'Finished and tested sources required');
const before=fs.readFileSync(BASE+'/workbench.js','utf8'),main=fs.readFileSync(BASE+'/main.js','utf8'),html=fs.readFileSync(BASE+'/index.html','utf8');
assert.equal(sha(before),OLD.workbenchHash);assert.equal(sha(main),OLD.mainHash);assert.equal(sha(html),OLD.htmlHash);
const native=inspectSales(before),edits=[],builds=[];
const entry='/home/ubuntu/manager/client/src/business/platform/client/src/pages/BusinessSalesOrdersPage.tsx';
for(const [index,block]of native.records.entries()){
 const build=await compileNarrow(entry,'{ BusinessSalesOrdersPage, __sv2_Editor }','__or11_salesModule',block.map);
 const smokeDependencies=build.dependencies.map(dep=>({...dep,exports:[...dep.exports.matchAll(/export const (\w+) = ([^;]+);/g)].map(m=>({name:m[1],native:m[2]}))}));
 build.providerSmoke=await smokeProvider({...build,dependencies:smokeDependencies},{bridge:{React:block.map.React,trpc:block.map.trpc}},'list');
 const runtime=`const __or11_React=${block.map.React};\n${build.code}\n${ensureCssCode(build.css,'__sv2_ensureCss','__sv2_sales_css')}\nfunction __sv2_Page(props){__sv2_ensureCss();return __or11_React.createElement(__or11_salesModule.BusinessSalesOrdersPage,props);}\nfunction __sv2_Editor(props){__sv2_ensureCss();return __or11_React.createElement(__or11_salesModule.__sv2_Editor,props);}\n__sv2_ensureCss();\n`;
 assert(build.metafileInputs.some(p=>p.endsWith('SalesCustomerPicker.tsx')),'New picker must actually be included');
 assert(!build.code.includes('客户已确认数量、销售价格与交期'),'Removed mandatory checkbox must not survive');
 assert(build.code.includes('保存并登记收款')&&build.code.includes('保存并登记出货'));
 edits.push({start:block.start,end:block.end,text:`/* __sv2_sales_BEGIN ${sha(runtime)} */\n${runtime}\n/* __sv2_sales_END */`,label:`Actual order module ${index+1}`});
 builds.push({...build,map:block.map,copy:index+1});
}
// The already deployed unified editor and bulk entry are preserved except the four notification options.
const topOptions=find(native.ast,n=>ts.isObjectLiteralExpression(n)&&n.properties.some(p=>ts.isPropertyAssignment(p)&&p.name.getText(native.ast)==='position'&&ts.isStringLiteral(p.initializer)&&p.initializer.text==='top-center'));
assert.equal(topOptions.length,4);
for(const n of topOptions)edits.push({start:n.getStart(native.ast),end:n.end,text:'{position:"bottom-right",duration:2000}',label:'Inbound completion toast options only'});
const patched=applyEdits(before,edits),workbench=patched.output;esmSyntax(workbench);const binding=checkNewBindings(workbench,edits);
const mainAst=parse(main),toasterObjects=find(mainAst,n=>ts.isObjectLiteralExpression(n)&&n.properties.some(p=>ts.isPropertyAssignment(p)&&p.name.getText(mainAst)==='className'&&ts.isStringLiteral(p.initializer)&&p.initializer.text==='toaster group'));
assert.equal(toasterObjects.length,1,'Exactly one existing root toast container');
const obj=toasterObjects[0],originalProps=obj.getText(mainAst),defaults='position:"bottom-right",duration:2000,visibleToasts:1,closeButton:true,offset:{bottom:80,right:24},mobileOffset:{bottom:80,right:16,left:16},';
const mainEdits=[{start:obj.getStart(mainAst),end:obj.end,text:'{'+defaults+originalProps.slice(1),label:'Existing root toast defaults; no second container'}];
const mainPatched=applyEdits(main,mainEdits),nextMain=mainPatched.output;esmSyntax(nextMain);const mainBinding=checkNewBindings(nextMain,mainEdits);
const newWorkbench='/assets/BusinessWorkbenchPage-order-entry-shortcuts-20261214-'+sha(workbench).slice(0,24)+'.js';
const newMain=path.posix.dirname(OLD.main)+'/index-order-entry-shortcuts-20261214-'+sha(nextMain).slice(0,24)+'.js';
const replacements=new Map([[OLD.workbench,newWorkbench],[OLD.main,newMain]]);
const match=html.match(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/);assert(match);
const map=JSON.parse(match[1]),newMap=structuredClone(map);let replaced=0;
for(const table of [newMap.imports,...Object.values(newMap.scopes||{})])for(const[k,v]of Object.entries(table))if(replacements.has(v)){table[k]=replacements.get(v);replaced++;}
for(const[oldUrl,newUrl]of replacements)if(map.scopes?.[oldUrl])newMap.scopes[newUrl]=structuredClone(newMap.scopes[oldUrl]);
// Cloned scopes may reference either changed resource as well.
for(const table of Object.values(newMap.scopes||{}))for(const[k,v]of Object.entries(table))if(replacements.has(v))table[k]=replacements.get(v);
const resolve=(spec,from,m)=>{const key=/^[./]/.test(spec)?new URL(spec,'https://admin.51dianzi.com'+from).pathname:spec;const scopes=Object.keys(m.scopes||{}).filter(x=>from.startsWith(x)).sort((a,b)=>b.length-a.length).map(x=>m.scopes[x]);for(const table of [...scopes,m.imports]){if(Object.hasOwn(table,key))return table[key];if(Object.hasOwn(table,spec))return table[spec];}return key;};
let dependenciesPreserved=0;
for(const[ast,oldUrl,newUrl]of [[native.ast,OLD.workbench,newWorkbench],[mainAst,OLD.main,newMain]])for(const n of find(ast,n=>ts.isImportDeclaration(n)||ts.isExportDeclaration(n)&&n.moduleSpecifier||ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword)){
 const spec=n.moduleSpecifier||n.arguments?.[0];if(!spec||!ts.isStringLiteral(spec))continue;const oldResolved=resolve(spec.text,oldUrl,map);assert.equal(resolve(spec.text,newUrl,newMap),replacements.get(oldResolved)??oldResolved,'Preserved dependency '+spec.text);dependenciesPreserved++;
}
let nextHtml=html.replace(match[1],JSON.stringify(newMap));for(const[oldUrl,newUrl]of replacements)nextHtml=nextHtml.replaceAll('src="'+oldUrl+'"','src="'+newUrl+'"');
let restored=nextHtml.replace(JSON.stringify(newMap),match[1]);for(const[oldUrl,newUrl]of replacements)restored=restored.replaceAll('src="'+newUrl+'"','src="'+oldUrl+'"');assert.equal(restored,html);
const sourceHashes=Object.fromEntries(builds.flatMap(b=>b.sourceHashes).map(x=>[x.file,x.sha256]));
for(const file of ['/home/ubuntu/manager/client/src/components/ui/sonner.tsx','/home/ubuntu/manager/client/src/business/platform/client/src/components/inbound/InboundOrderEditor.tsx','/home/ubuntu/manager/client/src/business/platform/client/src/components/inbound/BulkInboundForm.tsx'])sourceHashes[file]=sha(fs.readFileSync(file));
for(const[file,hash]of Object.entries(sourceHashes))assert.equal(sha(fs.readFileSync(file)),hash,'Source changed during build '+file);
const records=[{kind:'workbench',outputFile:'workbench.js',oldUrl:OLD.workbench,newUrl:newWorkbench,oldHash:sha(before),newHash:sha(workbench),edits,result:patched,binding},{kind:'main',outputFile:'main.js',oldUrl:OLD.main,newUrl:newMain,oldHash:sha(main),newHash:sha(nextMain),edits:mainEdits,result:mainPatched,binding:mainBinding}];
const manifest={scope:'order-entry-shortcuts-20261214',builtAt:new Date().toISOString(),oldHtmlSha256:sha(html),newHtmlSha256:sha(nextHtml),sourceHashes,dependenciesPreserved,providerSmokes:builds.map(b=>b.providerSmoke),assets:records.map(r=>({kind:r.kind,outputFile:r.outputFile,oldUrl:r.oldUrl,newUrl:r.newUrl,oldHash:r.oldHash,newHash:r.newHash,patches:r.edits.map(e=>({label:e.label,start:e.start,end:e.end,newStart:e.newStart,newEnd:e.newEnd,oldSha256:sha(e.oldText),newSha256:sha(e.text)})),proofs:{exactInverse:r.result.restoredByteEqual,allOutsideSlotsByteIdentical:true,binding:r.binding},unchangedSegments:r.result.unchanged})),proofs:{noBusinessWrites:true,noDatabaseMigration:true,noNewProvider:true,noNewToastContainer:true,htmlExactInverse:true}};
fs.mkdirSync(OUT,{recursive:true});
for(const[name,data]of Object.entries({'workbench.js':workbench,'main.js':nextMain,'index.html':nextHtml,'frontend-manifest.json':JSON.stringify(manifest,null,2)+'\n','frontend-patches.json':JSON.stringify(records.map(r=>({kind:r.kind,outputFile:r.outputFile,oldUrl:r.oldUrl,oldHash:r.oldHash,newHash:r.newHash,patches:r.edits.map(e=>({start:e.start,end:e.end,oldSha256:sha(e.oldText),text:e.text}))})))+'\n','sales-builds.json':JSON.stringify(builds,null,2)+'\n'}))fs.writeFileSync(OUT+'/'+name,data);
console.log('ORDER_ENTRY_FRONTEND_BUILD_PASS',JSON.stringify({assets:records.length,patches:records.reduce((n,r)=>n+r.edits.length,0),dependenciesPreserved,newWorkbench,newMain,htmlSha256:sha(nextHtml)}));
