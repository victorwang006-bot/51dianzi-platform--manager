#!/usr/bin/env node
'use strict';
// Additive JSON fields are strict in the old runtime. Never downgrade data or lose new details.
const { execFileSync, spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');
const ADMIN = '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
async function child() {
  const req = createRequire(ADMIN + '/dist/index.js'), c = await req('mysql2/promise').createConnection(process.env.DATABASE_URL);
  try {
    await c.query('START TRANSACTION READ ONLY');
    const [rows] = await c.query('SELECT data FROM finance_equity_years');
    const fields = ['payrollOtherItems', 'payrollNote', 'payrollCommissionSources'];
    let incompatible = 0;
    for (const row of rows) {
      const data = typeof row.data === 'string' || Buffer.isBuffer(row.data) ? JSON.parse(String(row.data)) : row.data;
      if ((data?.entries || []).some(e => fields.some(f => Object.hasOwn(e.data || {}, f)))) incompatible++;
    }
    await c.rollback();
    if (incompatible) { console.error('ROLLBACK_REQUIRES_FORWARD_FIX: new payroll details exist; retaining current compatible backend and data'); process.exitCode = 3; }
    else console.log('ROLLBACK_OLD_JSON_COMPATIBLE');
  } finally { await c.end(); }
}
if (process.argv.includes('--child')) child().catch(() => { console.error('ROLLBACK_GUARD_READ_FAILED'); process.exitCode = 2; });
else {
  const app = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' })).find(x => x.name === 'dianzi51-admin');
  if (!app) throw Error('Admin not online');
  const r = spawnSync(process.execPath, [__filename, '--child'], { cwd: app.pm2_env.pm_cwd, env: { ...process.env, ...app.pm2_env, ...app.pm2_env.env }, encoding: 'utf8', timeout: 60000 });
  process.stdout.write(r.stdout || ''); process.stderr.write(r.stderr || ''); process.exitCode = r.status ?? 2;
}
