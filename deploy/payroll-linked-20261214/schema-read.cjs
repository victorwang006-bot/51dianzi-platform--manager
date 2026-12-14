#!/usr/bin/env node
'use strict';
// Production introspection only: no business rows, credentials, mutations, or DDL in output.
const fs = require('node:fs');
const { execFileSync, spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');
const ADMIN = '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
async function child() {
  const req = createRequire(ADMIN + '/dist/index.js');
  const db = await req('mysql2/promise').createConnection(process.env.DATABASE_URL);
  const platform = process.env.PLATFORM_DB_NAME || 'dianzi51';
  if (!/^[A-Za-z0-9_]+$/.test(platform)) throw Error('Invalid platform database');
  const tables = ['crm_sales_orders', 'crm_sales_order_items', 'crm_sales_order_payments', 'crm_sales_order_audits', 'crm_sales_order_shipments', 'crm_sales_order_shipment_items', 'inbound_orders', 'inbound_procurement_owners', 'company_stock_lots', 'company_stock_reservations', 'company_stock_consumptions', 'enterprise_members', 'users'];
  try {
    await db.query('START TRANSACTION READ ONLY');
    const output = { platform, enterprise: Number(process.env.FINANCE_AUTO_SYNC_ENTERPRISE_ID || '1'), tables: {} };
    for (const table of tables) {
      const [cols] = await db.query('SHOW COLUMNS FROM `' + platform + '`.`' + table + '`');
      output.tables[table] = cols.map(x => ({ name: x.Field, type: x.Type }));
    }
    for (const table of ['admin_users', 'admin_business_staff_bindings', 'admin_business_merchant_scopes']) {
      const [cols] = await db.query('SHOW COLUMNS FROM `' + table + '`');
      output.tables[table] = cols.map(x => ({ name: x.Field, type: x.Type }));
    }
    await db.rollback();
    console.log(JSON.stringify(output, null, 2));
  } finally { await db.end(); }
}
if (process.argv.includes('--child')) child().catch(e => { console.error(e.code || e.name); process.exitCode = 1; });
else {
  const app = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' })).find(x => x.name === 'dianzi51-admin');
  if (!app) throw Error('Admin process unavailable');
  const r = spawnSync(process.execPath, [__filename, '--child'], { cwd: app.pm2_env.pm_cwd, env: { ...process.env, ...app.pm2_env, ...app.pm2_env.env }, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw Error('Schema read failed: ' + (r.stderr || '').slice(0, 100));
  process.stdout.write(r.stdout);
}
