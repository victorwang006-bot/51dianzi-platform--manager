const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { createHash, createHmac } = require('node:crypto');
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
const req = createRequire('/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/package.json');
const mysql = req('mysql2/promise');
(async () => {
  const apps = JSON.parse(execFileSync('pm2', ['jlist'], {encoding:'utf8'}));
  const app = apps.find(p=>p.name === 'dianzi51-admin');
  const env = {...app.pm2_env,...app.pm2_env.env};
  if (!env.DATABASE_URL || !env.PORTAL_API_KEY) throw new Error('Required environment absent');
  const db = await mysql.createConnection(env.DATABASE_URL);
  try {
    await db.query('START TRANSACTION READ ONLY');
    const [[account]] = await db.query('SELECT id,adminRole,status,sessionVersion,displayName,username FROM admin_users WHERE id=30004');
    const [permissionRows] = await db.query('SELECT permission FROM admin_user_permissions WHERE adminUserId=30004');
    if (!account || account.status !== 'active') throw new Error('Exact account is not active');
    const has = k=>account.adminRole === 'super_admin'||permissionRows.some(p=>p.permission===k);
    const core = {read:has('officialInventory.read'),write:has('officialInventory.write'),note:has('officialInventory.note'),publish:has('officialInventory.publish')};
    const authorizationVersion = `official-inventory-v1:${createHash('sha256').update(JSON.stringify({id:account.id,role:account.adminRole,status:account.status,sessionVersion:account.sessionVersion,...core})).digest('hex')}`;
    const [rows] = await db.query(`SELECT b.frontUserId,b.bindingVersion,s.merchantId,s.modulePermissions,m.crmStatus,m.crmOwnerPortalUserId,m.businessLicense,m.registrationRegion,m.registrationIdentifier
      FROM admin_business_staff_bindings b
      INNER JOIN admin_business_merchant_scopes s ON s.adminUserId=b.adminUserId AND s.status='active'
      INNER JOIN merchants m ON m.id=s.merchantId
      WHERE b.adminUserId=30004 AND b.status='active'`);
    console.log('EXACT_ACTIVE_BINDINGS', rows.length);
    for(const row of rows) {
      if(row.crmStatus !== 'enabled') { console.log('MERCHANT_ERP_NOT_ENABLED',row.merchantId); continue; }
      const owner = Number(String(row.crmOwnerPortalUserId).trim());
      const binding = row.registrationRegion === 'HK'
        ? {registrationIdentifier:row.registrationIdentifier.trim().toUpperCase()}
        : {creditCode:row.businessLicense.trim().replace(/\s+/g,'').toUpperCase()};
      const input = {...binding,expectedOwnerUserId:owner,staffUserId:row.frontUserId,adminAccountId:30004,bindingVersion:row.bindingVersion};
      const scope = typeof row.modulePermissions === 'string'?JSON.parse(row.modulePermissions):row.modulePermissions;
      const permissions = {...core,authorizationVersion,customerScopeRead:scope.includes('business.customers.read')||scope.includes('business.customers.write'),};
      const issuedAt = Date.now();
      const grant = {schemaVersion:1,issuedAt,expiresAt:issuedAt+30000,permissions};
      const target = {...input,method:'internalBusiness.context',requestId:'context-grant'};
      input.officialInventoryGrant = {...grant,signature:createHmac('sha256',env.PORTAL_API_KEY.trim()).update(canonical({grant,target})).digest('hex')};
      const base = (env.PLATFORM_API_BASE||'http://127.0.0.1:3000').replace(/\/+$/,'');
      const response = await fetch(`${base}/api/trpc/internalBusiness.context?batch=1&input=${encodeURIComponent(JSON.stringify({'0':{json:input}}))}`,{headers:{'content-type':'application/json','x-portal-key':env.PORTAL_API_KEY.trim()},signal:AbortSignal.timeout(15000)});
      const payload = await response.json();
      const item = Array.isArray(payload)?payload[0]:payload;
      const error = item.error?.json || item.error;
      console.log(JSON.stringify({merchantId:row.merchantId,http:response.status,errorCode:error?.data?.code,errorMessage:error?.message,errorStack:error?.data?.stack?.split('\n').slice(0,10),businessFailure:error?.data?.businessFailure,success:!!item.result?.data,capabilities:item.result?.data?.json?.workbenchCapabilities}));
      if (process.argv.includes('--business-reads')) {
        for (const method of ['crmSalesOrder.newInformationFacts','personalPerformance.summary','personalCommission.summary']) {
          const command = {...binding,expectedOwnerUserId:owner,staffUserId:row.frontUserId,bindingVersion:row.bindingVersion,adminActor:{id:account.id,name:account.displayName||account.username,role:account.adminRole},requestId:'readonly-diagnostic-'+Date.now(),method,params:method.endsWith('.summary')?{month:'2026-12'}:{}};
          const r = await fetch(base+'/api/trpc/internalBusiness.execute?batch=1',{method:'POST',headers:{'content-type':'application/json','x-portal-key':env.PORTAL_API_KEY.trim()},body:JSON.stringify({'0':{json:command}}),signal:AbortSignal.timeout(20000)});
          const p=await r.json();const envelope=Array.isArray(p)?p[0]:p;const e=envelope.error?.json||envelope.error;
          console.log('READONLY_BUSINESS_RESULT',JSON.stringify({method,http:r.status,success:!!envelope.result?.data,errorCode:e?.data?.code,errorMessage:e?.message}));
          if(!envelope.result?.data)process.exitCode=1;
        }
      }
    }
    await db.rollback();
  } finally { await db.end(); }
})().catch(e=>{console.error('DIAGNOSTIC_FAILURE',e.name,e.code||'',e.message.replace(/(?:mysql|https?):\/\/\S+/g,'[redacted]'));process.exitCode=1;});
