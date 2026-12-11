#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const admin = '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin';
const app = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' })).find(p => p.name === 'dianzi51-admin');
if (!app) throw Error('Admin process missing');
const anchor = 'startServer().catch(console.error);';
let code = fs.readFileSync(path.join(admin, 'dist/index.js'), 'utf8');
if (code.split(anchor).length !== 2) throw Error('Startup anchor ambiguous');
code = code.replace(anchor, '/* read-only diagnostic: no server startup */') + '\nexport { getAdminUserById, getAdminUserPermissions, businessRouter };\n';
const file = path.join(admin, 'dist/.supplier-search-diagnostic.mjs');
fs.writeFileSync(file, code, { mode: 0o600 });
const child = `
const mod = await import(${JSON.stringify(file)});
const account = await mod.getAdminUserById(30004);
if (!account || account.status !== 'active') throw Error('Exact current account inactive');
const permissions = await mod.getAdminUserPermissions(account.id);
const ctx = { user: { id: account.id, role: 'admin' }, adminAccount: account, adminPermissions: permissions, req: { headers: { 'x-business-merchant-id': '30061' } }, res: {} };
const caller = mod.businessRouter.createCaller(ctx);
const business = await caller.context();
const context = await caller.customer.context({});
const expected = { expectedEnterpriseId: business.enterprise.id, expectedActorUserId: business.staffPrincipal.frontendUserId };
console.log('SUPPLIER_SEARCH_RESULT', JSON.stringify({ route: 'context', ...expected, canReadAll: context.canReadAll, canReadTeam: context.canReadTeam, defaultTeamId: context.defaultTeamId, picker: context.salesOrderPicker, teams: context.teams?.map(t => ({ teamId: t.teamId, name: t.name })) }));
const current = context.salesOrderPicker;
const nativeCurrent = current?.scope === 'team' && current.teamId ? { scope: 'team', teamId: current.teamId } : { scope: 'mine' };
const queries = [
  ['oldSupplierCurrentTeam', { scope: 'mine', salesOrderPicker: 'current_team', keyword: '智博' }],
  ['nativeCurrentTeam', { ...nativeCurrent, keyword: '智博' }],
  ['nativeMine', { scope: 'mine', keyword: '智博' }],
  ['nativeCurrentTeamDefaultDropdown', { ...nativeCurrent, keyword: '' }],
];
if (context.canReadAll) queries.push(['nativeEnterpriseAuthorized', { scope: 'all', keyword: '智博' }], ['oldSupplierEnterpriseAuthorized', { scope: 'mine', salesOrderPicker: 'enterprise', keyword: '智博' }]);
for (const [name, input] of queries) {
  try {
    const data = await caller.customer.list({ ...expected, ...input, page: 1, pageSize: 100 });
    const rows = data.items || data.data || data.rows || [];
    console.log('SUPPLIER_SEARCH_RESULT', JSON.stringify({ route: name, success: true, total: data.total, count: rows.length, rows: rows.slice(0, 12).map(x => ({ id: x.id, name: x.name, assignedUserId: x.assignedUserId, ...(x.pickerProvenance ? { pickerProvenance: x.pickerProvenance } : {}) })) }));
  } catch (e) {
    console.log('SUPPLIER_SEARCH_RESULT', JSON.stringify({ route: name, success: false, code: e.code, message: e.message }));
    process.exitCode = 1;
  }
}
process.exit(process.exitCode || 0);
`;
try {
  const env = { ...process.env, ...app.pm2_env, ...app.pm2_env.env };
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', child], { cwd: app.pm2_env.pm_cwd, env, encoding: 'utf8', timeout: 90000, maxBuffer: 2 * 1024 * 1024 });
  for (const line of (result.stdout || '').split('\n')) if (line.startsWith('SUPPLIER_SEARCH_RESULT')) console.log(line);
  if (result.status !== 0) {
    console.error('SUPPLIER_SEARCH_DIAGNOSTIC_FAILED', result.status, result.error?.code || '', (result.stderr || '').split('\n').filter(x => !x.includes('OAUTH')).slice(-6).join('\n'));
    process.exitCode = 1;
  }
} finally { fs.unlinkSync(file); }
