#!/usr/bin/env node
const fs=require('node:fs');
const {execFileSync,spawnSync}=require('node:child_process');
const admin='/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
const app=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).find(x=>x.name==='dianzi51-admin');
if(!app)throw Error('Admin missing');
const stage=process.argv[2];
let code=fs.readFileSync(stage+'/admin-index.js','utf8');
const anchor='startServer().catch(console.error);';
if(code.split(anchor).length!==2)throw Error('Startup anchor ambiguous');
code=code.replace(anchor,'/* isolated notification read verification: no server startup */')+'\nexport {__newInformationAdmin,getAdminUserById,getAdminUserPermissions,appRouter};\n';
const file=admin+'/dist/.notification-read-'+process.pid+'.mjs';fs.writeFileSync(file,code,{mode:0o600});
const program=`
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const m=await import(${JSON.stringify(file)});
const account=await m.getAdminUserById(30004);assert.equal(account.status,'active');
const permissions=await m.getAdminUserPermissions(account.id);
const ctx={user:{id:account.id,role:'admin',openId:'local_admin:'+account.id},adminAccount:account,adminPermissions:permissions,req:{headers:{'x-business-merchant-id':'30061'}},res:{}};
const source=m.__newInformationAdmin.createAdminNewInformationSourceForContext(ctx);
const viewer={adminUserId:account.id,sessionVersion:account.sessionVersion};
const all=await source.list({viewer,module:'sales',initialized:true});assert.equal(all.available,true,'Source must be genuinely available');
const req=createRequire(${JSON.stringify(admin+'/dist/index.js')});const mysql=req('mysql2/promise');
const c=await mysql.createConnection(process.env.DATABASE_URL);
let seen;
try{await c.query('START TRANSACTION READ ONLY');const [rows]=await c.query('SELECT eventKey FROM admin_new_information_seen WHERE adminUserId=? AND module=?',[account.id,'sales']);seen=new Set(rows.map(x=>x.eventKey));await c.rollback();}finally{await c.end();}
const unread=all.items.filter(row=>!seen.has(createHash('sha256').update(JSON.stringify([row.id,row.version])).digest('hex'))&&row.actorKey!==all.scope.actorKey);
const children={platform:0,mall:0,business:0};for(const row of unread)for(const child of new Set(row.children||[]))if(child in children)children[child]++;
const refs=unread.map(x=>x.id);
const platform=await source.lookup({viewer,module:'sales',refs,scope:'native:orders'});assert.equal(platform.available,true);
const seller=await source.lookup({viewer,module:'sales',refs,scope:'30061'});assert.equal(seller.available,true);
assert(platform.items.every(x=>(x.children||[]).includes('platform')));
assert(seller.items.every(x=>!(x.children||[]).includes('platform')));
const list=await m.appRouter.createCaller(ctx).order.list({page:1,pageSize:20});
const visible=new Set(list.rows.map(x=>'order:'+x.id));
const report={sourceAvailable:true,physicalUnread:refs.length,children,platformUnread:platform.items.length,currentMerchantUnread:seller.items.length,platformUnreadVisibleOnFirstPage:platform.items.every(x=>visible.has(x.id)),platformPageRows:list.rows.length,noSummaryOrAcknowledgementCalled:true};
assert(report.platformUnreadVisibleOnFirstPage,'Current real unread must be locatable');
console.log('NOTIFICATION_READ_VERIFIED',JSON.stringify(report));process.exit(0);
`;
try{
 const env={...process.env,...app.pm2_env,...app.pm2_env.env};
 const r=spawnSync(process.execPath,['--input-type=module','-e',program],{cwd:app.pm2_env.pm_cwd,env,encoding:'utf8',timeout:120000,maxBuffer:2*1024*1024});
 for(const l of(r.stdout||'').split('\n'))if(l.startsWith('NOTIFICATION_READ_VERIFIED'))console.log(l);
 if(r.status!==0){console.error('NOTIFICATION_READ_FAILED',r.status);for(const l of (r.stderr||'').split('\n').filter(x=>x.startsWith('AssertionError')||x.startsWith('Error:')||x.includes('actual:')||x.includes('expected:')).slice(-8))console.error(l);process.exitCode=1;}
}finally{fs.unlinkSync(file);}
