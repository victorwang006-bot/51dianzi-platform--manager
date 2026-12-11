#!/usr/bin/env node
const fs=require('node:fs');const path=require('node:path');const{execFileSync,spawnSync}=require('node:child_process');
const admin='/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
const app=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).find(x=>x.name==='dianzi51-admin');
if(!app)throw Error('Admin process missing');
const probe=Object.fromEntries(['ACCOUNT_ID','MERCHANT_ID','CUSTOMER_ID'].map(key=>{const value=Number(process.env['CUSTOMER_STOCK_TEST_'+key]);if(!Number.isSafeInteger(value)||value<1)throw Error('Missing safe positive diagnostic input '+key);return[key,value];}));
let code=fs.readFileSync(process.argv[2]||path.join(admin,'dist/index.js'),'utf8');const anchor='startServer().catch(console.error);';
if(code.split(anchor).length!==2)throw Error('Startup anchor ambiguous');
code=code.replace(anchor,'/* read-only customer page diagnostic, no server startup */')+'\nexport {getAdminUserById,getAdminUserPermissions,businessRouter};\n';
const file=path.join(admin,'dist/.customer-stock-page-'+process.pid+'.mjs');fs.writeFileSync(file,code,{mode:0o600});
const child=`
import assert from 'node:assert/strict';
const mod=await import(${JSON.stringify(file)});
const probe=${JSON.stringify(probe)};
const account=await mod.getAdminUserById(probe.ACCOUNT_ID);if(!account||account.status!=='active')throw Error('Exact current account inactive');
const permissions=await mod.getAdminUserPermissions(account.id);
const caller=mod.businessRouter.createCaller({user:{id:account.id,role:'admin'},adminAccount:account,adminPermissions:permissions,req:{headers:{'x-business-merchant-id':String(probe.MERCHANT_ID)}},res:{}});
const biz=await caller.context(),context=await caller.customer.context({});
const expected={expectedEnterpriseId:biz.enterprise.id,expectedActorUserId:biz.staffPrincipal.frontendUserId};
const picker=context.salesOrderPicker;const team=context.teams?.find(t=>t.teamId===context.defaultTeamId);
const selection=picker?.scope==='team'&&picker.teamId?{scope:'team',teamId:picker.teamId}:team&&context.canReadTeam?{scope:'team',teamId:team.teamId}:{scope:'mine'};
const rows=x=>x.items||x.data||x.rows||[];
const report=(route,x={})=>console.log('CUSTOMER_PAGE_RESULT',JSON.stringify({route,success:true,...x}));
let found=await caller.customer.list({...expected,...selection,customerIds:[probe.CUSTOMER_ID],page:1,pageSize:1});
let customer=rows(found).find(x=>x.id===probe.CUSTOMER_ID);
if(!customer&&context.canReadAll){found=await caller.customer.list({...expected,scope:'all',customerIds:[probe.CUSTOMER_ID],page:1,pageSize:1});customer=rows(found).find(x=>x.id===probe.CUSTOMER_ID);}
assert(customer,'Exact screenshot customer must remain readable');
const customerId=customer.id;report('exactScreenshotCustomer',{customerId});
const supply=await caller.channelInventory.customerSupplyContext({...expected,customerId});
assert.equal(supply.canUpload,true);report('originalUploadAuthorization',{canUpload:supply.canUpload});
const validate=(r,id,page,size)=>{assert.equal(r.customerId,id);assert(Number.isSafeInteger(r.bindingCount)&&r.bindingCount>=0);assert(Number.isSafeInteger(r.total)&&r.total>=0);assert.equal(r.page,page);assert.equal(r.pageSize,size);assert.equal(r.pageCount,Math.ceil(r.total/size));assert(Array.isArray(r.items)&&r.items.length<=size);if(r.bindingCount===0){assert.equal(r.total,0);assert.equal(r.items.length,0);}for(const row of r.items){assert.equal(row.canViewSource,true);assert.equal(row.company?.id,id);}return r;};
const inventory=async(id,extra={})=>validate(await caller.channelInventory.listTeamMaterials({...expected,customerId:id,page:1,pageSize:20,...extra}),id,extra.page||1,extra.pageSize||20);
const batches=async(id,extra={})=>{const r=await caller.channelInventory.listUploadBatches({...expected,customerId:id,page:1,pageSize:100,...extra});assert(Array.isArray(r.items));assert(Number.isSafeInteger(r.total)&&r.total>=0);return r;};
const screenshot=await inventory(customerId),screenshotBatch=await batches(customerId);
report('screenshotInventory',{customerId,total:screenshot.total,bindingCount:screenshot.bindingCount});report('screenshotBatches',{total:screenshotBatch.total});
const refresh=await inventory(customerId);assert.equal(refresh.total,screenshot.total);report('screenshotRefresh');
const emptyPage=await inventory(customerId,{page:2});assert.equal(emptyPage.total,screenshot.total);report('screenshotPageTwo');
const summary=await caller.channelInventory.customerSupplySummary({...expected,customerIds:[customerId]});report('originalCustomerSummary',{count:summary.items.length});
const legacy=await caller.channelInventory.listTeamMaterials({...expected,page:1,pageSize:20});assert(Number.isSafeInteger(legacy.total));report('legacyInventory',{total:legacy.total});
const channels=await caller.channelInventory.listChannels({...expected,page:1,pageSize:100});
let stocked;
for(const channel of rows(channels).slice(0,15)){
 const exact=Number.isSafeInteger(channel.customerId)?channel:await caller.channelInventory.getChannel({...expected,id:channel.id});
 if(!Number.isSafeInteger(exact.customerId)||exact.customerId===customerId)continue;
 const authorized=await caller.customer.list({...expected,...selection,customerIds:[exact.customerId],page:1,pageSize:1});
 if(!rows(authorized).some(row=>row.id===exact.customerId))continue;
 const stock=await inventory(exact.customerId);if(stock.total>0){stocked={channel:exact,stock};break;}
}
assert(stocked,'At least one genuinely stocked customer must be tested');
const id=stocked.channel.customerId;report('stockedCustomer',{customerId:id,total:stocked.stock.total,bindingCount:stocked.stock.bindingCount,itemCount:stocked.stock.items.length});
const reloaded=await inventory(id);assert.equal(reloaded.total,stocked.stock.total);report('stockedRefresh');
if(stocked.stock.pageCount>1){const second=await inventory(id,{page:2});assert.equal(second.total,stocked.stock.total);assert(!second.items.some(r=>stocked.stock.items.some(x=>x.id===r.id)));report('stockedPageTwo',{itemCount:second.items.length});}
const first=stocked.stock.items[0];
if(first.partNumber){const filtered=await inventory(id,{partNumber:first.partNumber});assert(filtered.items.length>0);assert(filtered.items.every(r=>String(r.partNumber).toLowerCase().includes(String(first.partNumber).toLowerCase())));report('partNumberFilter',{total:filtered.total});}
if(first.brand){const filtered=await inventory(id,{brand:first.brand});assert(filtered.items.length>0);assert(filtered.items.every(r=>String(r.brand).toLowerCase().includes(String(first.brand).toLowerCase())));report('brandFilter',{total:filtered.total});}
const history=await batches(id);report('stockedBatches',{total:history.total});
const batch=history.items.find(r=>Number.isSafeInteger(r.id)&&r.id>0);
if(batch){const selected=await inventory(id,{uploadBatchId:batch.id});assert(selected.items.every(r=>r.uploadBatchId===batch.id));report('batchSelection',{itemCount:selected.items.length});}
const foreign=await inventory(customerId,{channelId:stocked.channel.id});assert.equal(foreign.total,0);report('foreignCustomerChannelIntersection');
const foreignBatches=await batches(customerId,{channelId:stocked.channel.id});assert.equal(foreignBatches.total,0);report('foreignCustomerBatchIntersection');
if(batch){try{const other=await inventory(customerId,{uploadBatchId:batch.id});assert.equal(other.total,0);}catch(e){assert(['FORBIDDEN','NOT_FOUND'].includes(e.code));}report('foreignCustomerUploadBatchIntersection');}
for(const method of ['listTeamMaterials','listUploadBatches']){
 for(const bad of [{customerId:0},{customerId:String(customerId)},{customerScopeRead:true},{actorUserId:99}]){await assert.rejects(caller.channelInventory[method]({...expected,customerId,page:1,pageSize:20,...bad}),e=>e.code==='BAD_REQUEST');}
 await assert.rejects(caller.channelInventory[method]({...expected,expectedActorUserId:expected.expectedActorUserId+1,customerId,page:1,pageSize:20}),e=>['FORBIDDEN','CONFLICT'].includes(e.code));
 await assert.rejects(caller.channelInventory[method]({...expected,customerId:999999999,page:1,pageSize:20}),e=>['FORBIDDEN','NOT_FOUND'].includes(e.code));
 report(method+'InputAndIdentityRejected');
}
report('ALL_CUSTOMER_PAGE_READS_PASS');process.exit(0);
`;
try{const env={...process.env,...app.pm2_env,...app.pm2_env.env};if(process.env.STOCK_DIAGNOSTIC_API_BASE)env.PLATFORM_API_BASE=process.env.STOCK_DIAGNOSTIC_API_BASE;
 const r=spawnSync(process.execPath,['--input-type=module','-e',child],{cwd:app.pm2_env.pm_cwd,env,encoding:'utf8',timeout:120000,maxBuffer:2*1024*1024});
 for(const l of(r.stdout||'').split('\n'))if(l.startsWith('CUSTOMER_PAGE_RESULT'))console.log(l);
 if(r.status!==0){console.error('CUSTOMER_PAGE_DIAGNOSTIC_FAILED',r.status,r.error?.code||'',(r.stderr||'').split('\n').filter(x=>!x.includes('OAUTH')).slice(-12).join('\n'));process.exitCode=1;}
}finally{fs.unlinkSync(file);}
