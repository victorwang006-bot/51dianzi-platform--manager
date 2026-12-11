#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import esbuild from 'esbuild';
import ts from 'typescript';
import { HERE, PLATFORM, OLD, METHODS, loadBaseline, gate, save, sha, parse, find, one, applyEdits, checkNewBindings, esmSyntax, mainGuard } from './common.mjs';
import { analyzeNativeImports } from './backend_native_analysis.mjs';
const BRIDGES = new Map([['server/db.ts','d51:db'],['server/adminDb.ts','d51:adminDb'],['server/storage.ts','d51:storage'],['server/_core/trpc.ts','d51:trpc'],['server/services/enterpriseRequestContext.ts','d51:enterpriseRequestContext']]);
const EXPORTS = ['inboundRouter','crmSalesOrderRouter','companyStockService','personalPerformanceRouter','personalCommissionRouter'];
const ENTRY = `export {inboundRouter} from './server/routers/inbound';\nexport {crmSalesOrderRouter} from './server/routers/crmSalesOrder';\nexport {companyStockService} from './server/services/companyStock';\nexport {personalPerformanceRouter} from './server/routers/personalPerformance';\nexport {personalCommissionRouter} from './server/routers/personalCommission';\n`;
function currentBridge(ast) {
  const call=one(find(ast,n=>ts.isCallExpression(n)&&n.expression.getText(ast)==='__buildInboundPackageRuntime'),'current runtime native bridge invocation');
  const object=call.arguments[0];assert(ts.isObjectLiteralExpression(object));
  const map={};
  for(const p of object.properties){assert(ts.isPropertyAssignment(p)&&ts.isObjectLiteralExpression(p.initializer));map[p.name.text]=p.initializer.properties.map(v=>{assert(ts.isPropertyAssignment(v));assert.equal(v.name.text,v.initializer.getText(ast));return v.name.text;});}
  return {object,map};
}
function directNativeReferences() {
  // Analysis only: do not bundle unfinished sources. Final required bridge is derived from esbuild output.
  return [...BRIDGES].map(([source,key])=>({source:path.join(PLATFORM,source),key,external:true,identityPreserved:true}));
}
export async function main() {
  const front=loadBaseline('front-index.js',OLD.front),admin=loadBaseline('admin-index.js',OLD.admin),ast=parse(front.text),old=currentBridge(ast);
  const nativeImport=one(ast.statements.filter(ts.isImportDeclaration).filter(n=>n.moduleSpecifier.text==='../runtime/'+OLD.runtimeName),'current c884 runtime import');
  if(process.argv.includes('--inspect')) {
    const imports = analyzeNativeImports(PLATFORM,BRIDGES,old.map);
    fs.writeFileSync(path.join(HERE,'backend-native-imports.json'),JSON.stringify(imports,null,2)+'\n');
    const result={status:'STRUCTURE_READY_AWAITING_SOURCES_READY',oldFrontSha256:OLD.front,oldAdminSha256:OLD.admin,oldRuntimeName:OLD.runtimeName,nativeBridge:old.map,nativeBridgeObject:{start:old.object.getStart(ast),end:old.object.end,sha256:sha(old.object.getText(ast))},externalIdentityModules:directNativeReferences(),exports:EXPORTS,requiredNewInboundMethods:METHODS,gatewayPatchContract:{file:path.join(HERE,'patch_gateway.mjs'),exports:['patchFrontGateway','patchAdminGateway'],returnShape:'{code,records,unrelatedNativeBytesUnchanged,restoredSha256,oldSha256,newSha256}'},finalCommand:'node deploy/inbound-document-20261211/build_backend.mjs --sources-ready',noFinalCompilation:true};
    fs.writeFileSync(path.join(HERE,'backend-build-plan.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));return;
  }
  gate();
  const gatewayFile=path.join(HERE,'patch_gateway.mjs');assert(fs.existsSync(gatewayFile),'Parent-owned gateway pure patch not ready');
  const {patchFrontGateway,patchAdminGateway}=await import(gatewayFile);
  const sourceSnapshots = new Map();
  const result=await esbuild.build({stdin:{contents:ENTRY,resolveDir:PLATFORM,loader:'ts',sourcefile:'inbound-document-entry.ts'},bundle:true,write:false,platform:'node',format:'cjs',packages:'external',target:'node22',tsconfig:path.join(PLATFORM,'tsconfig.json'),metafile:true,plugins:[{name:'same-native-ALS-db-storage-trpc-identity',setup(b){b.onResolve({filter:/.*/},args=>{
    if(!args.path.startsWith('.')&&!path.isAbsolute(args.path)||!args.resolveDir)return null;
    let p=path.resolve(args.resolveDir,args.path);if(!path.extname(p))p+='.ts';
    const key=BRIDGES.get(path.relative(PLATFORM,p));return key?{path:key,external:true}:null;
  });b.onLoad({filter:/\.(?:[cm]?[jt]sx?|json)$/},args=>{
    const contents=fs.readFileSync(args.path,'utf8');sourceSnapshots.set(args.path,sha(contents));
    const ext=path.extname(args.path).slice(1),loader=ext==='json'?'json':ext==='tsx'?'tsx':ext==='jsx'?'jsx':ext.endsWith('ts')?'ts':'js';
    return {contents,loader,resolveDir:path.dirname(args.path)};
  });}}]});
  const inputs=Object.keys(result.metafile.inputs);
  assert(!inputs.some(p=>/(?:^|\/)enterpriseRequestContext\.ts$/.test(p)),'Never duplicate enterprise request ALS');
  assert(!inputs.some(p=>[...BRIDGES.keys()].some(k=>p===k||p.endsWith('/'+k))),'No native DB/state/TRPC/storage module may be bundled');
  const cjs=result.outputFiles[0].text,requirements={};
  for(const m of cjs.matchAll(/\b(\w+)\s*=\s*(?:__toESM\()?require\("(d51:[^"]+)"\)/g)) {
    const names=[...cjs.matchAll(new RegExp('\\b'+m[1]+'\\.(\\w+)','g'))].map(x=>x[1]);
    requirements[m[2]]=[...new Set([...(requirements[m[2]]||[]),...names])].sort();
  }
  for(const key of [...cjs.matchAll(/require\("(d51:[^"]+)"\)/g)].map(m=>m[1]))assert(requirements[key],'Unanalysed native require '+key);
  const merged={};for(const key of new Set([...Object.keys(old.map),...Object.keys(requirements)]))merged[key]=[...new Set([...(old.map[key]||[]),...(requirements[key]||[])])].sort();
  const nativeRequire=createRequire(import.meta.url);
  const runtime=`import {createRequire} from 'node:module';\nconst nativeRequire=createRequire(import.meta.url);\nexport function buildPackageRuntime(bridge){const module={exports:{}};const exports=module.exports;const require=name=>name.startsWith('d51:')?bridge[name]:nativeRequire(name);for(const[key,names]of Object.entries(${JSON.stringify(requirements)}))for(const name of names)if(!bridge[key]||!(name in bridge[key]))throw Error('Missing native bridge '+key+'.'+name);\n${cjs}\nreturn module.exports;\n}\n`;
  esmSyntax(runtime);
  // Extract compiled router declaration surfaces, proving the five complete exports are retained.
  const cjsAst=parse(cjs),surfaces={};
  for(const name of EXPORTS) {
    assert(cjs.includes(name+': () => '+name)||cjs.includes(name+':()=>'+name),'Missing full runtime export '+name);
    const decl=one(find(cjsAst,n=>ts.isVariableDeclaration(n)&&n.name.text===name&&n.initializer),'complete '+name+' declaration');
    const init=decl.initializer,obj=ts.isObjectLiteralExpression(init)?init:ts.isCallExpression(init)?init.arguments.find(ts.isObjectLiteralExpression):null;
    surfaces[name]={declarationSha256:sha(decl.getText(cjsAst)),methods:obj?.properties.map(p=>p.name?.text).filter(Boolean)||[]};
  }
  for(const method of METHODS)assert(surfaces.inboundRouter.methods.includes(method),'New inbound method not in full router: '+method);
  for(const name of EXPORTS.slice(1))assert(inputs.some(p=>p.includes(name==='companyStockService'?'services/companyStock':name==='crmSalesOrderRouter'?'routers/crmSalesOrder':name==='personalPerformanceRouter'?'routers/personalPerformance':'routers/personalCommission')),'Lost full services source: '+name);
  const oldRuntimeCandidates = [path.join(path.dirname(front.file),OLD.runtimeName),path.join(path.dirname(path.dirname(front.file)),OLD.runtimeName),path.join('/home/ubuntu/work/orders-reliability-release',OLD.runtimeName)];
  const oldRuntimeFile = oldRuntimeCandidates.find(p=>fs.existsSync(p));
  assert(oldRuntimeFile,'Current c884 runtime is required for complete old API surface retention proof');
  const oldRuntimeText=fs.readFileSync(oldRuntimeFile,'utf8');assert(sha(oldRuntimeText).startsWith('c884c26b04222816ef149f81'),'Current runtime file hash must match c884 immutable filename');
  const oldRuntimeAst=parse(oldRuntimeText),oldSurfaces={};
  for(const name of EXPORTS) {
    const decl=one(find(oldRuntimeAst,n=>ts.isVariableDeclaration(n)&&n.name.text===name&&n.initializer),'current c884 full '+name+' declaration');
    const init=decl.initializer,obj=ts.isObjectLiteralExpression(init)?init:ts.isCallExpression(init)?init.arguments.find(ts.isObjectLiteralExpression):null;
    assert(obj,'Cannot prove current c884 API surface for '+name);
    oldSurfaces[name]=obj.properties.map(p=>p.name?.text).filter(Boolean);
    for(const method of oldSurfaces[name])assert(surfaces[name].methods.includes(method),'Lost preexisting complete API method: '+name+'.'+method);
  }
  surfaces.currentRuntimeRetention={oldRuntimeFile,oldRuntimeSha256:sha(oldRuntimeText),oldSurfaces,allOldMethodsRetained:true};
  const runtimeName='inboundPackage.'+sha(runtime).slice(0,24)+'.runtime.mjs';
  const objectText='{'+Object.entries(merged).map(([key,names])=>JSON.stringify(key)+':{'+names.map(name=>JSON.stringify(name)+':'+name).join(',')+'}').join(',')+'}';
  const edits=[{start:nativeImport.moduleSpecifier.getStart(ast),end:nativeImport.moduleSpecifier.end,text:JSON.stringify('../runtime/'+runtimeName),label:'only-current-c884-runtime-import'}, {start:old.object.getStart(ast),end:old.object.end,text:objectText,label:'only-current-native-bridge-object'}];
  const patched=applyEdits(front.text,edits);esmSyntax(patched.output);const bindings=checkNewBindings(patched.output,edits);
  const frontGateway=patchFrontGateway(patched.output),adminGateway=patchAdminGateway(admin.text);
  assert(frontGateway.unrelatedNativeBytesUnchanged&&adminGateway.unrelatedNativeBytesUnchanged,'Gateway byte restoration must pass');
  assert.equal(frontGateway.oldSha256,sha(patched.output));assert.equal(frontGateway.restoredSha256,sha(patched.output));assert.equal(adminGateway.oldSha256,OLD.admin);assert.equal(adminGateway.restoredSha256,OLD.admin);
  esmSyntax(frontGateway.code);esmSyntax(adminGateway.code);
  for(const marker of ['customerStockPage.008b935e8908ac6c011a49f5.runtime.mjs','__customerStockPageReadServices','inventoryScopeWrite','materialBusinessTeamLeaderWrite'])assert(frontGateway.code.includes(marker),'Lost prior stock/permission marker: '+marker);
  assert.equal(sha(fs.readFileSync(front.file)),OLD.front);assert.equal(sha(fs.readFileSync(admin.file)),OLD.admin);
  for (const [file,hash] of sourceSnapshots) assert.equal(sha(fs.readFileSync(file)),hash,'Platform source changed while compiling: '+file);
  const sourceHashes=[...sourceSnapshots].map(([file,hash])=>({file,sha256:hash}));
  const manifest={scope:'inbound-document-20261211-backend',builtAtUtc:new Date().toISOString(),oldFrontSha256:OLD.front,newFrontSha256:sha(frontGateway.code),oldAdminSha256:OLD.admin,newAdminSha256:sha(adminGateway.code),oldRuntimeName:OLD.runtimeName,runtimeName,runtimeSha256:sha(runtime),runtimeExports:EXPORTS,completeRouterSurfaces:surfaces,oldNativeMap:old.map,requiredNativeMap:requirements,newNativeMap:merged,additionalNativeRequirements:Object.fromEntries(Object.entries(requirements).map(([k,ns])=>[k,ns.filter(n=>!old.map[k]?.includes(n))]).filter(([,ns])=>ns.length)),sourceHashes,proofs:{onlyRuntimeImportAndBridgeBeforeGateway:true,runtimeBridgeInverseRestore:{pass:patched.restoredByteEqual,restoredSha256:patched.restoredSha256,expected:OLD.front},nativeBindings:bindings,nativeIdentityModulesExternal:directNativeReferences(),noEnterpriseALSOrDbCopy:true,fullESMSyntax:true,frontGateway:{...frontGateway,code:undefined},adminGateway:{...adminGateway,code:undefined},frontChainedInverseRestore:true,adminInverseRestore:true},patchRecords:edits.map(e=>({label:e.label,oldStart:e.start,oldEnd:e.end,newStart:e.newStart,newEnd:e.newEnd,oldSha256:sha(e.oldText),newSha256:sha(e.text)}))};
  save(runtimeName,runtime);save('front-index.js',frontGateway.code);save('admin-index.js',adminGateway.code);save('backend-metafile.json',result.metafile);save('backend-manifest.json',manifest);console.log('INBOUND_DOCUMENT_BACKEND_BUILD_PASS',JSON.stringify({runtimeName,newFrontSha256:manifest.newFrontSha256,newAdminSha256:manifest.newAdminSha256,additionalNativeRequirements:manifest.additionalNativeRequirements}));
}
mainGuard(import.meta.url,main);
