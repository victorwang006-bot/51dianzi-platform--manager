#!/usr/bin/env node
const fs=require('node:fs');const {execFileSync,spawnSync}=require('node:child_process');
const admin='/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
const app=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).find(p=>p.name==='dianzi51-admin');if(!app)throw Error('Admin process required');
const accountId=Number(process.env.CUSTOMER_STOCK_TEST_ACCOUNT_ID),merchantId=Number(process.env.CUSTOMER_STOCK_TEST_MERCHANT_ID);
if(!Number.isSafeInteger(accountId)||accountId<1||!Number.isSafeInteger(merchantId)||merchantId<1)throw Error('Private diagnostic identities required');
let code=fs.readFileSync(process.argv[2]||admin+'/dist/index.js','utf8');const anchor='startServer().catch(console.error);';if(code.split(anchor).length!==2)throw Error('Native admin startup anchor ambiguous');
code=code.replace(anchor,'/* isolated document read; no normal startup */')+'\nexport {getAdminUserById,getAdminUserPermissions,businessRouter};\n';
const file=admin+'/dist/.inbound-document-read-'+process.pid+'.mjs';fs.writeFileSync(file,code,{mode:0o600});
const program=`
import assert from 'node:assert/strict';
const m=await import(${JSON.stringify(file)});const account=await m.getAdminUserById(${accountId});assert.equal(account?.status,'active');
const ctx={user:{id:account.id,role:'admin',openId:'local_admin:'+account.id},adminAccount:account,adminPermissions:await m.getAdminUserPermissions(account.id),req:{headers:{'x-business-merchant-id':${JSON.stringify(String(merchantId))}}},res:{}};
const caller=m.businessRouter.createCaller(ctx);await caller.context();
const report=(route,data={})=>console.log('INBOUND_DOCUMENT_RESULT',JSON.stringify({route,success:true,...data}));
const documents=await caller.inbound.listDocuments({status:'all'}),raw=await caller.inbound.list({status:'all'});
assert(Array.isArray(documents)&&Array.isArray(raw));assert(documents.length>0,'Existing authorized inbounds required');
assert.equal(new Set(documents.map(d=>d.documentKey)).size,documents.length);
const memberIds=[];for(const d of documents){assert(Array.isArray(d.items)&&d.items.length>0);assert.equal(d.documentItemCount,d.items.length);assert.equal(Number(d.items[0].id),Number(d.id));assert(/^[a-f0-9]{64}$/.test(d.documentRevision));for(const r of d.items){assert.equal(r.packagePoolId==null?null:Number(r.packagePoolId),d.packagePoolId==null?null:Number(d.packagePoolId));memberIds.push(Number(r.id));}}
assert.equal(new Set(memberIds).size,memberIds.length);assert.deepEqual([...memberIds].sort((a,b)=>a-b),raw.map(r=>Number(r.id)).sort((a,b)=>a-b));
report('oneDocumentPerPoolAndCompleteMembers',{rawRows:raw.length,documents:documents.length,packages:documents.filter(d=>d.packagePoolId!=null).length});
const pack=documents.find(d=>d.packagePoolId!=null&&d.items.length>1);assert(pack,'Existing multi-material package required');
const detail=await caller.inbound.getDocument({id:Number(pack.id)});assert.equal(detail.documentKey,pack.documentKey);assert.deepEqual(detail.items.map(r=>Number(r.id)).sort((a,b)=>a-b),pack.items.map(r=>Number(r.id)).sort((a,b)=>a-b));
const alternate=pack.items.find(r=>Number(r.id)!==Number(pack.id));const byOldId=await caller.inbound.getDocument({id:Number(alternate.id)});assert.equal(byOldId.documentKey,pack.documentKey);assert.equal(byOldId.items.length,pack.items.length);report('legacyMemberIdOpensWholeDocument',{itemCount:pack.items.length});
const filtered=await caller.inbound.listDocuments({status:'all',partNumber:alternate.partNumber});const hit=filtered.find(d=>d.documentKey===pack.documentKey);assert(hit);assert.equal(hit.items.length,pack.items.length);report('materialFilterRetainsWholePackage');
for(const d of documents){assert(['in_transit','partial','received','cancelled'].includes(d.documentStatus));const active=d.items.filter(r=>r.status!=='cancelled');const received=active.filter(r=>r.status==='received').length;if(received>0&&received<active.length)assert.equal(d.documentStatus,'partial');}
report('aggregateStatus');
const cents=value=>{assert(/^-?\\d+(?:\\.\\d{1,2})?$/.test(String(value)));const sign=String(value).startsWith('-')?-1n:1n;const[a,b='']=String(value).replace(/^-/,'').split('.');return sign*(BigInt(a)*100n+BigInt(b.padEnd(2,'0')));};
for(const d of documents){const active=d.items.filter(r=>r.status!=='cancelled');if(d.documentPaidAmount!=null&&active.every(r=>r.paidAmount!=null))assert.equal(cents(d.documentPaidAmount),active.reduce((sum,r)=>sum+cents(r.paidAmount),0n));if(d.documentPayableAmount!=null&&d.documentOutstandingAmount!=null){const unpaid=cents(d.documentPayableAmount)-cents(d.documentPaidAmount);assert.equal(cents(d.documentOutstandingAmount),unpaid>0n?unpaid:0n);}}
report('paymentAggregationAndOutstanding');
await assert.rejects(m.businessRouter.createCaller({...ctx,user:null,adminAccount:null}).inbound.getDocument({id:Number(pack.id)}),e=>['UNAUTHORIZED','FORBIDDEN'].includes(e.code));report('anonymousDocumentRejected');
report('ALL_INBOUND_DOCUMENT_READS_PASS');process.exit(0);
`;
try{const env={...process.env,...app.pm2_env,...app.pm2_env.env};if(process.env.STOCK_DIAGNOSTIC_API_BASE)env.PLATFORM_API_BASE=process.env.STOCK_DIAGNOSTIC_API_BASE;
const r=spawnSync(process.execPath,['--input-type=module','-e',program],{cwd:app.pm2_env.pm_cwd,env,encoding:'utf8',timeout:120000,maxBuffer:2*1024*1024});for(const line of(r.stdout||'').split('\n'))if(line.startsWith('INBOUND_DOCUMENT_RESULT'))console.log(line);if(r.status!==0){console.error('INBOUND_DOCUMENT_READ_FAILED',r.status,(r.stderr||'').split('\n').filter(x=>!x.includes('OAUTH')).slice(-12).join('\n'));process.exitCode=1;}}finally{fs.unlinkSync(file);}
