#!/usr/bin/env node
// Server-side diagnostic only: uses current DB account/binding/scope and existing
// service credentials. Does not mint login tokens, create a session, or write orders.
// The original context route may append its ordinary authorization access audit.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync,spawnSync} = require('node:child_process');
const admin = '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
const apps = JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'}));
const app = apps.find(p=>p.name==='dianzi51-admin');
if(!app) throw Error('Admin process missing');
const source = process.argv[2] || path.join(admin,'dist/index.js');
let code = fs.readFileSync(source,'utf8');
const anchor = 'startServer().catch(console.error);';
if(code.split(anchor).length!==2) throw Error('Startup anchor ambiguous');
code = code.replace(anchor,'/* isolated business-read diagnostic: do not start server */');
code += '\nexport { getAdminUserById, getAdminUserPermissions, businessRouter };\n';
const file = path.join(admin,'dist/.authorization-navigation-diagnostic.mjs');
fs.writeFileSync(file,code,{mode:0o600});
const child = `
const mod=await import(${JSON.stringify(file)});
const account=await mod.getAdminUserById(30004);
if(!account||account.status!=='active')throw Error('Exact current account inactive');
const permissions=await mod.getAdminUserPermissions(account.id);
const ctx={user:{id:account.id,role:'admin'},adminAccount:account,adminPermissions:permissions,req:{headers:{'x-business-merchant-id':'30061'}},res:{}};
const caller=mod.businessRouter.createCaller(ctx);
for(const route of ['navigation','context']){
  try{
    const result=await caller[route]();
    if(route==='navigation'&&!(result.merchants?.length>0))throw Error('Navigation has no authorized merchant');
    if(route==='context'&&!(result.staffPrincipal?.status==='ready'&&Number.isSafeInteger(result.enterprise?.id)&&result.enterprise.id>0))throw Error('Staff/enterprise context not ready');
    console.log('READONLY_BFF_RESULT',JSON.stringify({route,success:true,merchantCount:result.merchants?.length,capabilityCount:result.workbenchCapabilities?.length,staffReady:result.staffPrincipal?.status==='ready',enterpriseReady:route==='context'?Number.isSafeInteger(result.enterprise?.id):undefined}));
  }catch(error){console.log('READONLY_BFF_RESULT',JSON.stringify({route,success:false,code:error.code,message:error.message}));process.exitCode=1;}
}
process.exit(process.exitCode||0);
`;
try {
 const env={...process.env,...app.pm2_env,...app.pm2_env.env};
 const result=spawnSync(process.execPath,['--input-type=module','-e',child],{cwd:app.pm2_env.pm_cwd,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
 for(const line of (result.stdout||'').split('\n')) if(line.startsWith('READONLY_BFF_RESULT')) console.log(line);
 if(result.status!==0) { console.error('READONLY_BFF_DIAGNOSTIC_FAILED',result.status,result.error?.code||''); process.exitCode=1; }
}finally{fs.unlinkSync(file);}
