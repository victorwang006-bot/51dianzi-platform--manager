#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import esbuild from 'esbuild';
import vm from 'node:vm';
import { patchStockProtocol } from './patch_stock_protocol.mjs';
import { buildCustomerStockReadRuntime, patchCustomerStockPageFront, patchCustomerStockPageAdmin } from './patch_customer_stock_page.mjs';
const repo=process.env.PLATFORM_REPO||'/home/ubuntu/work/platform',live=process.env.LIVE_BASELINE_DIR||'/home/ubuntu/work/live',out=process.env.RELEASE_OUT_DIR||'/home/ubuntu/work/package-release';
fs.mkdirSync(out,{recursive:true});
const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
function once(s,a,b,label){assert.equal(s.split(a).length,2,'Expected exactly one '+label+' anchor');return s.replace(a,b);}
// Share the live ALS closure with native protectedProcedure / staff delegation.
// A second bundled store loses the trusted tenant; request hints are not grants.
const bridgeFiles=new Map([['server/db.ts','d51:db'],['server/adminDb.ts','d51:adminDb'],['server/storage.ts','d51:storage'],['server/_core/trpc.ts','d51:trpc'],['server/services/enterpriseRequestContext.ts','d51:enterpriseRequestContext']]);
const result=await esbuild.build({
 stdin:{contents:`export { inboundRouter } from './server/routers/inbound';\nexport { crmSalesOrderRouter } from './server/routers/crmSalesOrder';\nexport { companyStockService } from './server/services/companyStock';\nexport { personalPerformanceRouter } from './server/routers/personalPerformance';\nexport { personalCommissionRouter } from './server/routers/personalCommission';\n`,resolveDir:repo,sourcefile:'package-release-entry.ts',loader:'ts'},
 bundle:true,write:false,platform:'node',format:'cjs',packages:'external',target:'node22',tsconfig:path.join(repo,'tsconfig.json'),metafile:true,
 plugins:[{name:'native-bridge',setup(build){build.onResolve({filter:/.*/},args=>{
  if(args.path.startsWith('.')&&args.resolveDir){let p=path.resolve(args.resolveDir,args.path);if(!path.extname(p))p+='.ts';const rel=path.relative(repo,p);if(bridgeFiles.has(rel))return{path:bridgeFiles.get(rel),external:true};}return null;
 });}}],
});
assert(!Object.keys(result.metafile.inputs).some(input=>path.resolve(input)===path.join(repo,'server/services/enterpriseRequestContext.ts')),'Enterprise request ALS must be bridged, not bundled');
const cjs=result.outputFiles[0].text,imports={};
// esbuild lazy initializers assign previously declared variables; collect those too.
for(const m of cjs.matchAll(/\b(\w+)\s*=\s*(?:__toESM\()?require\("(d51:[^"]+)"\)/g)){
 const names=new Set();for(const x of cjs.matchAll(new RegExp('\\b'+m[1]+'\\.(\\w+)','g')))names.add(x[1]);imports[m[2]]=[...(imports[m[2]]||[]),...names];
}
for(const k in imports)imports[k]=[...new Set(imports[k])].sort();
fs.writeFileSync(path.join(out,'bridge-requirements.json'),JSON.stringify(imports,null,2)+'\n');
const runtime=`import { createRequire } from 'node:module';\nconst nativeRequire=createRequire(import.meta.url);\nexport function buildPackageRuntime(bridge){\n const module={exports:{}};const exports=module.exports;\n const require=name=>name.startsWith('d51:')?bridge[name]:nativeRequire(name);\n for(const[key,names]of Object.entries(${JSON.stringify(imports)}))for(const name of names)if(!bridge[key]||!(name in bridge[key]))throw new Error('Missing native bridge '+key+'.'+name);\n${cjs}\nreturn module.exports;\n}\n`;
const runtimeName='inboundPackage.'+sha(runtime).slice(0,24)+'.runtime.mjs';new vm.SourceTextModule(runtime);fs.writeFileSync(path.join(out,runtimeName),runtime);
const base=fs.readFileSync(path.join(live,'front-index.js'),'utf8');
for(const names of Object.values(imports))for(const n of names)assert(new RegExp('\\b(?:var|let|const|function) '+n+'\\b').test(base),'Native bridge declaration missing: '+n);
const bridgeCode=Object.entries(imports).map(([key,names])=>JSON.stringify(key)+': {'+names.map(n=>JSON.stringify(n)+': '+n).join(', ')+'}').join(',\n');
const injection=`\n/* inbound package release: native bridge; unrelated code retained */\nconst __inboundPackageRuntime=__buildInboundPackageRuntime({${bridgeCode}});\ninboundRouter=__inboundPackageRuntime.inboundRouter;\ncrmSalesOrderRouter=__inboundPackageRuntime.crmSalesOrderRouter;\ncompanyStockService=__inboundPackageRuntime.companyStockService;\npersonalPerformanceRouter=__inboundPackageRuntime.personalPerformanceRouter;\npersonalCommissionRouter=__inboundPackageRuntime.personalCommissionRouter;\n`;
let next=once(base,'  "inbound.revise",','  "inbound.updatePackageTotal",\n  "inbound.revise",','native method allowlist');
next=once(next,'BUSINESS_METHOD_CAPABILITIES["inbound.revise"] = INVENTORY_INBOUND;','BUSINESS_METHOD_CAPABILITIES["inbound.updatePackageTotal"] = INVENTORY_INBOUND;\nBUSINESS_METHOD_CAPABILITIES["inbound.revise"] = INVENTORY_INBOUND;','native write permission');
next=`import { buildPackageRuntime as __buildInboundPackageRuntime } from '../runtime/${runtimeName}';\n`+once(next,'var appRouter = router({',injection+'\nvar appRouter = router({','front appRouter');
const stockProtocol=patchStockProtocol(next,repo);next=stockProtocol.code;
const customerStockRuntime=await buildCustomerStockReadRuntime(repo,out);
const customerStockFront=patchCustomerStockPageFront(next,customerStockRuntime);next=customerStockFront.code;
new vm.SourceTextModule(next);esbuild.transformSync(next,{loader:'js',format:'esm',target:'esnext'});fs.writeFileSync(path.join(out,'front-index.js'),next);
const adminBase=fs.readFileSync(path.join(live,'admin-backend-index.js'),'utf8');
let adminNext=once(adminBase,'var inboundBusinessRouter = router({','var inboundBusinessRouter = router({\nupdatePackageTotal: businessMutation("inbound.updatePackageTotal", "inventory"),','admin inbound BFF');
// The live strict context-grant schema has no inventoryScopeWrite field.
// Only omit it on the read-only context projection; keep write coverage elsewhere.
adminNext=once(adminNext,'                inventoryScopeWrite: officialInventoryPermissions.write === true && businessScopeAllows(scope, "inventory", "write"),','                ...(!contextProjection ? { inventoryScopeWrite: officialInventoryPermissions.write === true && businessScopeAllows(scope, "inventory", "write") } : {}),','admin context inventory grant');
const customerStockAdmin=patchCustomerStockPageAdmin(adminNext);adminNext=customerStockAdmin.code;
new vm.SourceTextModule(adminNext);esbuild.transformSync(adminNext,{loader:'js',format:'esm',target:'esnext'});fs.writeFileSync(path.join(out,'admin-backend-index.js'),adminNext);
fs.writeFileSync(path.join(out,'backend-manifest.json'),JSON.stringify({runtimeName,runtimeSha256:sha(runtime),oldIndexSha256:sha(base),newIndexSha256:sha(next),oldAdminIndexSha256:sha(adminBase),newAdminIndexSha256:sha(adminNext),bridgeRequirements:imports,sourceInputs:Object.keys(result.metafile.inputs),stockProtocol:{records:stockProtocol.records,sourceHashes:stockProtocol.sourceHashes},customerStockPage:{...customerStockRuntime,frontPatchRecords:customerStockFront.records,adminPatchRecords:customerStockAdmin.records}},null,2)+'\n');
console.log('BACKEND_BUILD_OK',runtimeName,JSON.stringify(imports));
