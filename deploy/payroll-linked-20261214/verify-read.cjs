#!/usr/bin/env node
'use strict';
const fs = require('node:fs'), { execFileSync, spawnSync } = require('node:child_process');
const admin = '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
const app = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' })).find(x => x.name === 'dianzi51-admin');
if (!app) throw Error('Admin not online');
const stage = process.argv[2], input = process.argv[3] || stage + '/admin-index.js';
let code = fs.readFileSync(input, 'utf8'); const startup = 'startServer().catch(console.error);';
if (code.split(startup).length !== 2) throw Error('Startup anchor ambiguous');
code = code.replace(startup, '/* Read-only verification: no HTTP server startup */') + '\nexport {appRouter,businessRouter,getAdminUserById,getAdminUserPermissions,__newInformationAdmin};\n';
const file = admin + '/dist/.payroll-linked-read-' + process.pid + '.mjs'; fs.writeFileSync(file, code, { mode: 0o600 });
const program = `
import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';
const m=await import(${JSON.stringify(file)}),req=createRequire(${JSON.stringify(admin + '/dist/index.js')}),mysql=req('mysql2/promise');
const account=await m.getAdminUserById(30004);assert.equal(account.status,'active');
const permissions=await m.getAdminUserPermissions(account.id),ctx={user:{id:account.id,role:'admin',openId:'local_admin:'+account.id},adminAccount:account,adminPermissions:permissions,req:{headers:{'x-business-merchant-id':'30061'}},res:{}};
async function digest(){const c=await mysql.createConnection(process.env.DATABASE_URL);try{await c.query('START TRANSACTION READ ONLY');const [r]=await c.query('SELECT companyId,year,revision,data FROM finance_equity_years ORDER BY companyId,year');const [a]=await c.query('SELECT COUNT(*) n,COALESCE(MAX(id),0) lastId FROM finance_equity_audits');await c.rollback();return {stateSha256:createHash('sha256').update(JSON.stringify(r)).digest('hex'),years:r.length,audit:a[0]};}finally{await c.end();}}
const before=await digest(),caller=m.appRouter.createCaller(ctx),meta=await caller.financeEquity.meta();assert.equal(meta.actorId,account.id);assert.equal(meta.canRead,true);
const work=await caller.financeEquity.workspace({year:2026});assert.equal(work.year,2026);assert.equal(work.companyId,meta.companyId);assert(Array.isArray(work.store.entries));assert.equal(work.monthly.length,12);
const sources=[];
for(const employee of (meta.employees||[])){
 const r=await caller.financeEquity.payrollSources({period:'2026-11',employeeId:employee.id});assert.equal(r.period,'2026-11');assert.equal(r.employeeId,employee.id);assert(['available','unavailable'].includes(r.status));assert(Array.isArray(r.items));
 if(r.status==='unavailable')assert(!r.reason?.includes('暂不可用'),'SOURCE_QUERY_FAILED: '+employee.id);
 const reasons={};for(const i of r.items){reasons[i.reason]=(reasons[i.reason]||0)+1;if(i.amountCents!==null){assert(i.paid&&i.shipped&&i.ruleReady);assert.equal(i.kind,'sales');assert(Number.isSafeInteger(i.amountCents));}if(i.kind==='procurement')assert.equal(i.amountCents,null);}
 assert.equal(r.totalCents,r.items.reduce((s,i)=>s+(i.claimed?0:i.amountCents||0),0));
 sources.push({employeeId:employee.id,status:r.status,items:r.items.length,ready:r.items.filter(i=>i.amountCents!==null&&!i.claimed).length,reasons});
}
await assert.rejects(()=>m.appRouter.createCaller({...ctx,adminAccount:undefined}).financeEquity.payrollSources({period:'2026-11',employeeId:account.id}));
await assert.rejects(()=>caller.financeEquity.payrollSources({period:'2026-99',employeeId:account.id}));
const business=m.businessRouter.createCaller(ctx),orders=await business.crmSalesOrder.list({keyword:'',page:1,pageSize:20});assert.equal(typeof orders.total,'number');assert(Array.isArray(orders.items));assert(orders.items.length>0);
const order=orders.items.find(x=>(x.orderNo||x.orderNumber)==='XS20261123-5')||orders.items.find(x=>x.id===5);if(order){const d=await business.crmSalesOrder.get({id:order.id});assert.equal(d.id,order.id);assert(d.profitBreakdown);}
const source=m.__newInformationAdmin.createAdminNewInformationSourceForContext(ctx),viewer={adminUserId:account.id,sessionVersion:account.sessionVersion},all=await source.list({viewer,module:'sales',initialized:true});assert.equal(all.available,true);
const visible=await caller.order.list({page:1,pageSize:20});assert(Array.isArray(visible.rows));
const inbounds=await business.inbound.listDocuments({status:'all'});assert(Array.isArray(inbounds));const buyers=await business.inbound.procurementBuyers();assert(Array.isArray(buyers.options));
const after=await digest();assert.deepEqual(after,before,'Read-only validation changed financial state');
console.log('PAYROLL_LINKED_READ_VERIFIED',JSON.stringify({year:work.year,revision:work.revision,payrollRows:work.store.entries.filter(e=>e.data.kind==='payroll').length,employees:meta.employees?.length||0,sources,unauthorizedRejected:true,invalidPeriodRejected:true,businessOrders:orders.total,businessDetailsRead:!!order,notificationRead:true,platformOrders:visible.rows.length,inboundDocuments:inbounds.length,procurementBuyerOptions:buyers.options.length,financialStateSha256:after.stateSha256,financialAudit:after.audit,noBusinessWrites:true}));process.exit(0);
`;
try {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', program], { cwd: app.pm2_env.pm_cwd, env: { ...process.env, ...app.pm2_env, ...app.pm2_env.env }, encoding: 'utf8', timeout: 180000, maxBuffer: 3 * 1024 * 1024 });
  for (const l of (r.stdout || '').split('\n')) if (l.startsWith('PAYROLL_LINKED_READ_VERIFIED')) console.log(l);
  if (r.status !== 0) { console.error('PAYROLL_LINKED_READ_FAILED', r.status); for (const l of (r.stderr || '').split('\n').filter(x => x.startsWith('Error:') || x.startsWith('AssertionError') || x.includes('actual:') || x.includes('expected:') || x.includes('SOURCE_QUERY_FAILED')).slice(-10)) console.error(l); process.exitCode = 1; }
} finally { fs.unlinkSync(file); }
