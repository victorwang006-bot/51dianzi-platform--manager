#!/usr/bin/env node
const fs=require('node:fs');const path=require('node:path');const {execFileSync,spawnSync}=require('node:child_process');
const admin='/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
const app=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).find(p=>p.name==='dianzi51-admin');
if(!app)throw Error('Admin process missing');
const source=process.argv[2]||path.join(admin,'dist/index.js');let code=fs.readFileSync(source,'utf8');
const anchor='startServer().catch(console.error);';if(code.split(anchor).length!==2)throw Error('Startup anchor ambiguous');
code=code.replace(anchor,'/* diagnostic: no server startup */')+'\nexport {getAdminUserById,getAdminUserPermissions,businessRouter};\n';
const file=path.join(admin,'dist/.customer-stock-diagnostic.mjs');fs.writeFileSync(file,code,{mode:0o600});
const child=`
const mod=await import(${JSON.stringify(file)});
const account=await mod.getAdminUserById(30004);if(!account||account.status!=='active')throw Error('Exact current account inactive');
const permissions=await mod.getAdminUserPermissions(account.id);
const ctx={user:{id:account.id,role:'admin'},adminAccount:account,adminPermissions:permissions,req:{headers:{'x-business-merchant-id':'30061'}},res:{}};
const caller=mod.businessRouter.createCaller(ctx);
const context=await caller.context();
const expected={expectedEnterpriseId:context.enterprise.id,expectedActorUserId:context.staffPrincipal.frontendUserId};
const customerContext=await caller.customer.context({});
const team=customerContext.teams?.find(t=>t.name==='智捷团队1')||customerContext.teams?.find(t=>t.teamId===customerContext.defaultTeamId);
const selection=team&&customerContext.canReadTeam?{scope:'team',teamId:team.teamId}:{scope:'mine'};
console.log('CUSTOMER_STOCK_RESULT',JSON.stringify({route:'customer.context',success:true,teamCount:customerContext.teams?.length,selection}));
const list=await caller.customer.list({...selection,page:1,pageSize:10});
const rows=list.data||list.items||list.rows||[];const ids=rows.map(row=>row.id).filter(Number.isSafeInteger);
console.log('CUSTOMER_STOCK_RESULT',JSON.stringify({route:'customer.list',success:true,count:rows.length,ids}));
if(!ids.length)throw Error('No exact authorized customer rows');
const channels=await caller.channelInventory.listChannels({...expected,page:1,pageSize:10});
const channelRows=channels.items||channels.data||[];const targetChannel=channelRows.find(row=>Number.isSafeInteger(row.id)&&row.id>0);
console.log('CUSTOMER_STOCK_RESULT',JSON.stringify({route:'listChannels',success:true,count:channelRows.length,exactChannelSelected:!!targetChannel}));
const requests=[['customerSupplySummary',{...expected,customerIds:ids}],['customerSupplyContext',{...expected,customerId:ids[0]}],['listTeamMaterials',{...expected,...(targetChannel?{channelId:targetChannel.id}:{}),page:1,pageSize:10}],['customerUploadHistoryList',{...expected,customerId:ids[0],view:'mine',pageSize:10}]];
if(targetChannel)requests.push(['getChannel',{...expected,id:targetChannel.id}]);
for(const [route,input]of requests){
 try{const result=await caller.channelInventory[route](input);console.log('CUSTOMER_STOCK_RESULT',JSON.stringify({route,success:true,keys:Object.keys(result||{}),itemCount:result.items?.length,canUpload:result.canUpload,canCreate:result.canCreate,canWrite:result.canWrite,uploadableCount:result.items?.filter(x=>x.canUpload===true).length,viewableCount:result.items?.filter(x=>x.canViewStock===true).length,disabledReason:result.disabledReason}));
   if(route==='getChannel'&&Number.isSafeInteger(result.customerId)&&result.customerId>0){
     const linked=await caller.customer.list({...selection,customerIds:[result.customerId],page:1,pageSize:1});
     const linkedRows=linked.data||linked.items||linked.rows||[];
     if(linkedRows.some(row=>row.id===result.customerId)){
       const summary=await caller.channelInventory.customerSupplySummary({...expected,customerIds:[result.customerId]});
       console.log('CUSTOMER_STOCK_RESULT',JSON.stringify({route:'existingStockLinkedCustomerSummary',success:true,itemCount:summary.items.length,viewableCount:summary.items.filter(x=>x.canViewStock===true).length,materialCount:summary.items.reduce((n,x)=>n+x.materialCount,0)}));
     }
   }
 }
 catch(error){console.log('CUSTOMER_STOCK_RESULT',JSON.stringify({route,success:false,code:error.code,message:error.message}));process.exitCode=1;}
}
process.exit(process.exitCode||0);
`;
try{const env={...process.env,...app.pm2_env,...app.pm2_env.env};if(process.env.STOCK_DIAGNOSTIC_API_BASE)env.PLATFORM_API_BASE=process.env.STOCK_DIAGNOSTIC_API_BASE;const r=spawnSync(process.execPath,['--input-type=module','-e',child],{cwd:app.pm2_env.pm_cwd,env,encoding:'utf8',timeout:60000,maxBuffer:2*1024*1024});
for(const line of(r.stdout||'').split('\n'))if(line.startsWith('CUSTOMER_STOCK_RESULT'))console.log(line);
if(r.status!==0){console.error('CUSTOMER_STOCK_DIAGNOSTIC_FAILED',r.status,r.error?.code||'',(r.stderr||'').split('\n').filter(x=>!x.includes('OAUTH')).slice(-6).join('\n'));process.exitCode=1;}}
finally{fs.unlinkSync(file);}
