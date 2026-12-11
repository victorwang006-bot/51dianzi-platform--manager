#!/usr/bin/env node
const fs=require('node:fs');const{execFileSync,spawnSync}=require('node:child_process');
const admin='/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
const app=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).find(x=>x.name==='dianzi51-admin');if(!app)throw Error('Admin missing');
const accountId=Number(process.env.CUSTOMER_STOCK_TEST_ACCOUNT_ID),merchantId=Number(process.env.CUSTOMER_STOCK_TEST_MERCHANT_ID);
if(!Number.isSafeInteger(accountId)||accountId<1||!Number.isSafeInteger(merchantId)||merchantId<1)throw Error('Private read-only diagnostic identities required');
let code=fs.readFileSync(process.argv[2]||admin+'/dist/index.js','utf8');const anchor='startServer().catch(console.error);';if(code.split(anchor).length!==2)throw Error('Startup anchor ambiguous');
code=code.replace(anchor,'/* read-only order diagnostic; no startup */')+'\nexport {getAdminUserById,getAdminUserPermissions,businessRouter,readBusinessPersonalCommission};\n';
const file=admin+'/dist/.orders-read-'+process.pid+'.mjs';fs.writeFileSync(file,code,{mode:0o600});
const program=`
import assert from 'node:assert/strict';
const m=await import(${JSON.stringify(file)});const account=await m.getAdminUserById(${accountId});if(account?.status!=='active')throw Error('Account inactive');
const permissions=await m.getAdminUserPermissions(account.id);const ctx={user:{id:account.id,role:'admin'},adminAccount:account,adminPermissions:permissions,req:{headers:{'x-business-merchant-id':${JSON.stringify(String(merchantId))}}},res:{}};
const caller=m.businessRouter.createCaller(ctx),context=await caller.context();const actorId=context.staffPrincipal.frontendUserId;
const report=(route,data={})=>console.log('ORDER_RELIABILITY_RESULT',JSON.stringify({route,success:true,...data}));
const data=await caller.crmSalesOrder.list({keyword:'',page:1,pageSize:20});const orders=data.items||[];assert(orders.length>0,'At least one existing order required');
for(const row of orders){assert(Array.isArray(row.items));assert.equal(row.items.length,row.itemCount);assert(Number.isSafeInteger(row.responsibleUserId)&&row.responsibleUserId>0);assert.equal(row.responsibleName,row.createdByName);for(const item of row.items){assert(Number.isSafeInteger(item.id)&&item.id>0);assert.equal(typeof item.partNumber,'string');}}
report('inlineItemsAndResponsible',{total:data.total,rowCount:orders.length,inlineItemRows:orders.filter(r=>Array.isArray(r.items)).length,readyFinanceRows:orders.filter(r=>r.profitBreakdown?.status==='ready').length});
const repeated=await caller.crmSalesOrder.list({keyword:'',page:1,pageSize:20});assert.deepEqual(repeated.items.map(r=>r.id+':'+r.version),orders.map(r=>r.id+':'+r.version));report('stableRepeatedList');
const first=orders.find(row=>row.items.length>0);assert(first);
const detail=await caller.crmSalesOrder.get({id:first.id});assert.equal(detail.id,first.id);assert(detail.items.length>0);assert.equal(detail.responsibleUserId,first.responsibleUserId);assert.equal(detail.responsibleName,first.responsibleName);
report('detailOwnerAndItems',{hasPackageRecovery:Boolean(detail.profitBreakdown?.packageRecovery)});
const pageSize=Math.max(1,Math.min(2,orders.length-1));const pageOne=await caller.crmSalesOrder.list({keyword:'',page:1,pageSize}),pageTwo=await caller.crmSalesOrder.list({keyword:'',page:2,pageSize});assert(pageOne.items.length>0);if(data.total>pageSize)assert(pageTwo.items.length>0);assert(!pageTwo.items.some(r=>pageOne.items.some(o=>o.id===r.id)));assert.deepEqual([...pageOne.items,...pageTwo.items].map(r=>r.id),orders.slice(0,pageSize*2).map(r=>r.id));report('pageTwoNoDuplicates',{firstPageRows:pageOne.items.length,secondPageRows:pageTwo.items.length});
const filtered=await caller.crmSalesOrder.list({keyword:first.items[0].partNumber,page:1,pageSize:20});assert(filtered.items.some(r=>r.id===first.id));report('modelFilter');
const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit'}).formatToParts(new Date());const month=parts.find(x=>x.type==='year').value+'-'+parts.find(x=>x.type==='month').value;
const personal=await m.readBusinessPersonalCommission(ctx,${merchantId},{month,page:1,pageSize:10});assert.equal(personal.status,'available');assert.equal(personal.month,month);assert(personal.basis.includes('负责人'));
for(const item of personal.items){if(item.responsibleUserId!==undefined)assert.equal(item.responsibleUserId,actorId);const listed=orders.find(r=>r.id===item.id);if(listed)assert.equal(listed.responsibleUserId,actorId);}
report('selfResponsibleCommission',{month,total:personal.total,readyCount:personal.readyCount,pendingCount:personal.pendingCount});
await assert.rejects(m.readBusinessPersonalCommission({...ctx,user:null},${merchantId},{month}),e=>['UNAUTHORIZED','FORBIDDEN'].includes(e.code));report('anonymousPersonalReadRejected');
report('ALL_ORDER_RELIABILITY_READS_PASS');process.exit(0);
`;
try{const env={...process.env,...app.pm2_env,...app.pm2_env.env};if(process.env.STOCK_DIAGNOSTIC_API_BASE)env.PLATFORM_API_BASE=process.env.STOCK_DIAGNOSTIC_API_BASE;
const r=spawnSync(process.execPath,['--input-type=module','-e',program],{cwd:app.pm2_env.pm_cwd,env,encoding:'utf8',timeout:120000,maxBuffer:2*1024*1024});for(const l of(r.stdout||'').split('\n'))if(l.startsWith('ORDER_RELIABILITY_RESULT'))console.log(l);if(r.status!==0){console.error('ORDER_READ_FAILED',r.status,(r.stderr||'').split('\n').filter(x=>!x.includes('OAUTH')).slice(-12).join('\n'));process.exitCode=1;}}finally{fs.unlinkSync(file);}
