#!/usr/bin/env node
// Run: node --experimental-vm-modules deploy/inbound-package-20261210/check_authorization_bridge.mjs
// No SSH, deployment, real database, or network. Candidate builds live only in mkdtemp.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { patchStockProtocol } from './patch_stock_protocol.mjs';

assert(vm.SourceTextModule, 'Run Node with --experimental-vm-modules');
const here = path.dirname(fileURLToPath(import.meta.url));
const manager = path.resolve(here, '../..');
const platform = process.env.PLATFORM_REPO || '/home/ubuntu/work/platform';
const live = process.env.LIVE_BASELINE_DIR || '/home/ubuntu/work/live';
const productionOut = '/home/ubuntu/work/package-release';
const require = createRequire(path.join(platform, 'package.json'));
const { initTRPC, TRPCError } = require('@trpc/server');
const { getTableName } = require('drizzle-orm');
const { MySqlDialect } = require('drizzle-orm/mysql-core');
const { z } = require('zod');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
function snapshot(dir) {
  const result = {};
  function walk(current) {
    if (!fs.existsSync(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) result[path.relative(dir, full)] = sha(fs.readFileSync(full));
    }
  }
  walk(dir);
  return result;
}
const productionBefore = snapshot(productionOut);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'inbound-authorization-check-'));
const checks = [];
async function check(name, action) {
  await action();
  checks.push(name);
  console.log('PASS', name);
}
function ast(source, name = 'native.js') {
  return ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
}
function declaration(tree, name) {
  const found = [];
  function visit(node) {
    if ((ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) && node.name?.getText(tree) === name) found.push(node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.equal(found.length, 1, 'Expected one native declaration: ' + name);
  return found[0];
}
function functionText(tree, name) {
  const found = tree.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.equal(found.length, 1, 'Expected one top-level native function: ' + name);
  return found[0].getText(tree);
}
function variableText(tree, name) { return 'var ' + declaration(tree, name).getText(tree) + ';'; }
function replaceOnce(source, from, to) {
  assert.equal(source.split(from).length, 2, 'Unique output anchor: ' + from);
  return source.replace(from, to);
}

try {
  const buildOut = path.join(temp, 'candidate');
  const buildAgain = path.join(temp, 'repeat');
  function build(out) {
    return execFileSync(process.execPath, ['--experimental-vm-modules', path.join(here, 'build_backend.mjs')], {
      cwd: manager,
      env: { ...process.env, PLATFORM_REPO: platform, LIVE_BASELINE_DIR: live, RELEASE_OUT_DIR: out },
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
  }
  console.log(build(buildOut).trim());
  const manifest = JSON.parse(fs.readFileSync(path.join(buildOut, 'backend-manifest.json')));
  const runtimeSource = fs.readFileSync(path.join(buildOut, manifest.runtimeName), 'utf8');
  const base = fs.readFileSync(path.join(live, 'front-index.js'), 'utf8');
  const front = fs.readFileSync(path.join(buildOut, 'front-index.js'), 'utf8');
  const adminBase = fs.readFileSync(path.join(live, 'admin-backend-index.js'), 'utf8');
  const admin = fs.readFileSync(path.join(buildOut, 'admin-backend-index.js'), 'utf8');
  const nativeAst = ast(base);
  const adminAst = ast(admin);
  const adminBaseAst = ast(adminBase);
  await check('context exported functions bridged; no second request ALS', () => {
    assert.deepEqual(manifest.bridgeRequirements['d51:enterpriseRequestContext'], ['enterpriseSelectionRequiredError', 'getEnterpriseBusinessRequestContext']);
    assert(!manifest.sourceInputs.some(input => input.endsWith('/server/services/enterpriseRequestContext.ts')));
    assert(!runtimeSource.includes('new AsyncLocalStorage'));
    assert(!runtimeSource.includes('require("node:async_hooks")'));
    for (const name of manifest.bridgeRequirements['d51:enterpriseRequestContext']) {
      assert(front.includes(JSON.stringify(name) + ': ' + name));
      assert(ts.isFunctionDeclaration(declaration(nativeAst, name)));
    }
  });
  await check('front change limited to five replacements, inbound capability entries and four strict stock-protocol patches (schema + three guards)', () => {
    const injection = front.match(/\n\/\* inbound package release: native bridge; unrelated code retained \*\/[\s\S]*?\npersonalCommissionRouter=__inboundPackageRuntime.personalCommissionRouter;\n/)[0];
    const replaced = [...injection.matchAll(/^(\w+)=__inboundPackageRuntime\.(\w+);$/gm)].map(m => { assert.equal(m[1], m[2]); return m[1]; });
    assert.deepEqual(replaced, ['inboundRouter', 'crmSalesOrderRouter', 'companyStockService', 'personalPerformanceRouter', 'personalCommissionRouter']);
    let expected = replaceOnce(base, '  "inbound.revise",', '  "inbound.updatePackageTotal",\n  "inbound.revise",');
    expected = replaceOnce(expected, 'BUSINESS_METHOD_CAPABILITIES["inbound.revise"] = INVENTORY_INBOUND;', 'BUSINESS_METHOD_CAPABILITIES["inbound.updatePackageTotal"] = INVENTORY_INBOUND;\nBUSINESS_METHOD_CAPABILITIES["inbound.revise"] = INVENTORY_INBOUND;');
    expected = `import { buildPackageRuntime as __buildInboundPackageRuntime } from '../runtime/${manifest.runtimeName}';\n` + replaceOnce(expected, 'var appRouter = router({', injection + '\nvar appRouter = router({');
    const stockProtocol = patchStockProtocol(expected, platform);
    expected = stockProtocol.code;
    assert.equal(manifest.stockProtocol.records.length, 4, 'Exactly one strict schema and three guard patches');
    assert.deepEqual(manifest.stockProtocol.records.map(record => record.name), ['officialInventoryPermissionsSchema', 'verifyOfficialInventoryGrant', 'officialInventoryErpEntitled', 'officialInventoryGrantForRequest']);
    assert.deepEqual(manifest.stockProtocol, { records: stockProtocol.records, sourceHashes: stockProtocol.sourceHashes });
    assert.equal(front, expected);
  });
  await check('BFF change limited to inbound entry and exact context-only proof omission', () => {
    let expected = replaceOnce(adminBase, 'var inboundBusinessRouter = router({', 'var inboundBusinessRouter = router({\nupdatePackageTotal: businessMutation("inbound.updatePackageTotal", "inventory"),');
    expected = replaceOnce(expected,
      '                inventoryScopeWrite: officialInventoryPermissions.write === true && businessScopeAllows(scope, "inventory", "write"),',
      '                ...(!contextProjection ? { inventoryScopeWrite: officialInventoryPermissions.write === true && businessScopeAllows(scope, "inventory", "write") } : {}),');
    assert.equal(admin, expected);
  });
  const permissionsInitializer = declaration(adminAst, 'requestOfficialInventoryPermissions').initializer.getText(adminAst);
  const oldPermissionsInitializer = declaration(adminBaseAst, 'requestOfficialInventoryPermissions').initializer.getText(adminBaseAst);
  const businessScopeFunctions = ['businessScopePermission', 'businessScopeAllows'].map(name => functionText(adminAst, name)).join('\n');
  function project(expression, overrides) {
    return JSON.parse(JSON.stringify(vm.runInNewContext(businessScopeFunctions + '\n(' + expression + ')', {
      officialInventoryPermissions: { read: true, write: true, note: false, publish: false, authorizationVersion: 'mock-version-1' },
      scope: { modulePermissions: ['business.context.read', 'business.customers.read', 'business.inventory.write'] },
      account: { id: 30004 }, staffBinding: { frontUserId: 9 }, channel: false,
      channelMaterialManagement: undefined, channelProfileTeamRead: undefined, contextProjection: true,
      ...overrides,
    })));
  }
  // Read the actual strict native schema assignment; do not broaden/reimplement it.
  const schemaAssign = [];
  function findSchema(node) {
    if (ts.isBinaryExpression(node) && node.left.getText(nativeAst) === 'officialInventoryPermissionsSchema' && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) schemaAssign.push(node.right.getText(nativeAst));
    ts.forEachChild(node, findSchema);
  }
  findSchema(nativeAst);
  assert.equal(schemaAssign.length, 1);
  const nativeGrantSchema = vm.runInNewContext(schemaAssign[0], { z3: z });
  await check('old context grant reproduces strict-schema inventoryScopeWrite rejection', () => {
    const old = project(oldPermissionsInitializer, {});
    const parsed = nativeGrantSchema.safeParse(old);
    assert.equal(parsed.success, false);
    assert(parsed.error.issues.some(issue => issue.code === 'unrecognized_keys' && issue.keys.includes('inventoryScopeWrite')));
  });
  await check('read-only context grant has no inventory write proof and fits unchanged native schema', () => {
    const next = project(permissionsInitializer, {});
    assert(!Object.hasOwn(next, 'inventoryScopeWrite'));
    assert.equal(next.write, true); // Preserve the real official permission; this is NOT a new grant.
    assert.equal(nativeGrantSchema.safeParse(next).success, true);
  });
  await check('non-context grant retains original write coverage and other fields', () => {
    for (const write of [false, true]) for (const scopeWrite of [false, true]) for (const channel of [false, true]) {
      const overrides = { contextProjection: false, channel,
        officialInventoryPermissions: { read: true, write, note: true, authorizationVersion: 'mock-version-1' },
        scope: { modulePermissions: ['business.customers.read', ...(scopeWrite ? ['business.inventory.write'] : [])] },
      };
      const next = project(permissionsInitializer, overrides);
      assert.deepEqual(next, project(oldPermissionsInitializer, overrides));
      assert.equal(next.inventoryScopeWrite, write && scopeWrite);
    }
  });

  // Evaluate ONLY the native ALS section, its bound-actor helper and protected middleware.
  // Do not import/start the live monolithic application.
  const contextStart = base.indexOf('// server/services/enterpriseRequestContext.ts\n');
  const contextEnd = base.indexOf('// server/db/companies.ts\n', contextStart);
  assert(contextStart >= 0 && contextEnd > contextStart);
  const t = initTRPC.context().create();
  const nativeContext = vm.createContext({ AsyncLocalStorage, TRPCError, TRPCError6: TRPCError, t,
    UNAUTHED_ERR_MSG: 'UNAUTHORIZED', BusinessFailureCause: class extends Error {
      constructor(cause) { super(cause); this.businessFailure = cause; }
    },
    __esm: definitions => { let initialized = false; return () => { if (!initialized) { initialized = true; Object.values(definitions)[0](); } }; },
  });
  new vm.Script(base.slice(contextStart, contextEnd).replace(/^import .*;\n/gm, '') + '\ninit_enterpriseRequestContext();\n' +
    functionText(nativeAst, 'runWithBoundBusinessStaffActor') + '\n' + variableText(nativeAst, 'requireUser') + '\n' + variableText(nativeAst, 'protectedProcedure')).runInContext(nativeContext);
  const state = { status: 'active', permissions: ['sales.business_orders'], enabled: true, erpAllowed: true, queries: [], erpReads: 0, serviceReads: 0, realDatabaseConnections: 0 };
  const dialect = new MySqlDialect();
  const memberships = [1, 2].map(id => ({ enterprise: { id, superAdminUserId: 100 + id, crmDataOwnerUserId: 200 + id, creditCode: '91350100M000100Y43', registrationRegion: 'CN' }, member: { id: 10 + id, userId: 9, enterpriseId: id, role: 'member', status: 'active' } }));
  const fakeDb = {
    select() {
      let table, predicate, limit;
      const query = {
        from(value) { table = getTableName(value); return this; },
        innerJoin() { return this; }, where(value) { predicate = dialect.sqlToQuery(value); return this; }, orderBy() { return this; }, limit(value) { limit = value; return this; },
        then(resolve, reject) {
          try {
            state.queries.push({ table, ...predicate, limit });
            if (table === 'enterprise_members') {
              const actor = predicate.params[0];
              const enterpriseId = predicate.params.length > 1 ? predicate.params[1] : null;
              const rows = memberships.filter(row => row.member.userId === actor && (enterpriseId === null || row.enterprise.id === enterpriseId)).map(row => ({ ...row, member: { ...row.member, status: state.status } })).slice(0, limit);
              return Promise.resolve(rows).then(resolve, reject);
            }
            if (table === 'enterprise_member_permissions') return Promise.resolve(state.permissions.map(permissionKey => ({ permissionKey }))).then(resolve, reject);
            throw new Error('Unexpected mock select table: ' + table);
          } catch (error) { return Promise.reject(error).then(resolve, reject); }
        },
      };
      return query;
    },
    async execute(sql) { state.serviceReads++; const query = dialect.sqlToQuery(sql); state.queries.push({ service: true, ...query }); throw new Error('SUMMARY_SERVICE_REACHED'); },
  };
  const bridge = {};
  for (const [key, names] of Object.entries(manifest.bridgeRequirements)) bridge[key] = Object.fromEntries(names.map(name => [name, () => { throw new Error('Unused bridge called: ' + key + '.' + name); }]));
  Object.assign(bridge['d51:db'], { getDb: async () => fakeDb, getUserById: async id => ({ id, loginDisabled: !state.enabled, lastSignedIn: new Date() }) });
  Object.assign(bridge['d51:trpc'], { router: t.router, protectedProcedure: nativeContext.protectedProcedure,
    createCrmPermissionProcedure: () => t.procedure.use(() => { throw new Error('Unrelated CRM procedure must not execute'); }),
  });
  for (const name of manifest.bridgeRequirements['d51:enterpriseRequestContext']) bridge['d51:enterpriseRequestContext'][name] = nativeContext[name];
  const allowedExternals = new Set(['@trpc/server', 'drizzle-orm', 'drizzle-orm/mysql-core', 'zod', 'node:crypto']);
  function safeRequire(name) {
    if (name === 'mysql2/promise') return { createPool() { state.realDatabaseConnections++; throw new Error('Real database forbidden'); }, createConnection() { state.realDatabaseConnections++; throw new Error('Real database forbidden'); } };
    assert(allowedExternals.has(name), 'Unexpected runtime dependency: ' + name);
    return require(name);
  }
  const runtimeContext = vm.createContext({ console, URL, AbortSignal,
    process: { env: { PORTAL_API_KEY: 'mock-key-never-sent', ADMIN_API_BASE: 'http://mock.invalid/admin' } },
    fetch: async url => {
      assert(String(url).startsWith('http://mock.invalid/admin/api/trpc/portal.getCrmAccess?'));
      state.erpReads++;
      return { ok: true, json: async () => [{ result: { data: { json: { allowed: state.erpAllowed } } } }] };
    },
  });
  const nodeModule = new vm.SyntheticModule(['createRequire'], function () { this.setExport('createRequire', () => safeRequire); }, { context: runtimeContext });
  // Test-only in-memory exports expose compiled permission consumers without modifying artifacts.
  const instrumented = runtimeSource.replace('return module.exports;\n}', 'return {...module.exports,__check:{resolveEnterprisePermissionScope,requireEnterprisePermission}};\n}');
  assert.notEqual(instrumented, runtimeSource);
  const module = new vm.SourceTextModule(instrumented, { context: runtimeContext,
    initializeImportMeta(meta) { meta.url = 'file://' + path.join(buildOut, manifest.runtimeName); },
  });
  await module.link(specifier => { assert.equal(specifier, 'node:module'); return nodeModule; });
  await module.evaluate();
  const buildRuntime = module.namespace.buildPackageRuntime;
  const runtime = buildRuntime(bridge);
  function reset(overrides = {}) {
    Object.assign(state, { status: 'active', permissions: ['sales.business_orders'], enabled: true, erpAllowed: true, queries: [], erpReads: 0, serviceReads: 0 }, overrides);
  }
  const selected = (enterpriseId, action, actorUserId = 9) => nativeContext.runWithBoundBusinessStaffActor({ enterpriseId, actorUserId, action });
  const callerCtx = enterpriseId => ({ user: { id: 9 }, staffDelegation: { kind: 'business_bff', enterpriseId, staffUserId: 9 }, req: { headers: { 'x-51dianzi-enterprise-id': '2' } } });
  await check('all five runtime exports present; four routers preserve native createCaller', () => {
    for (const name of ['inboundRouter', 'crmSalesOrderRouter', 'personalPerformanceRouter', 'personalCommissionRouter']) assert.equal(typeof runtime[name].createCaller, 'function');
    assert(runtime.companyStockService);
    assert.throws(() => buildRuntime({ ...bridge, 'd51:enterpriseRequestContext': {} }), /Missing native bridge d51:enterpriseRequestContext/);
  });
  await check('trusted multi-enterprise actor selects tenant 1 with real membership + ERP key checks', async () => {
    reset();
    const scope = await selected(1, () => runtime.__check.requireEnterprisePermission(9, 'sales.business_orders'));
    assert.equal(scope.enterprise.id, 1); assert.equal(scope.member.userId, 9); assert.equal(scope.isOwner, false);
    assert.deepEqual(state.queries[0].params, [9, 1]); assert.equal(state.queries[0].limit, 1);
    assert(state.queries.some(query => query.table === 'enterprise_member_permissions'));
  });
  await check('counterfactual duplicate native ALS reproduces multi-enterprise selection failure', async () => {
    reset();
    const duplicateContext = vm.createContext({ AsyncLocalStorage, TRPCError,
      __esm: definitions => () => Object.values(definitions)[0](),
    });
    new vm.Script(base.slice(contextStart, contextEnd).replace(/^import .*;\n/gm, '') + '\ninit_enterpriseRequestContext();').runInContext(duplicateContext);
    const duplicateBridge = Object.fromEntries(manifest.bridgeRequirements['d51:enterpriseRequestContext'].map(name => [name, duplicateContext[name]]));
    const brokenRuntime = buildRuntime({ ...bridge, 'd51:enterpriseRequestContext': duplicateBridge });
    await assert.rejects(selected(1, () => brokenRuntime.personalPerformanceRouter.createCaller(callerCtx(1)).summary({ month: '2026-12' })), error => error.code === 'PRECONDITION_FAILED' && error.message.includes('多家企业'));
    assert.equal(state.queries[0].limit, 2);
    assert.deepEqual(state.queries[0].params, [9]);
    assert.equal(state.serviceReads, 0);
  });
  await check('both personal summary routers use native delegation, not conflicting browser header', async () => {
    for (const name of ['personalPerformanceRouter', 'personalCommissionRouter']) {
      reset();
      await assert.rejects(selected(1, () => runtime[name].createCaller(callerCtx(1)).summary({ month: '2026-12' })), /SUMMARY_SERVICE_REACHED/);
      assert.deepEqual(state.queries[0].params, [9, 1]); assert.equal(state.queries[0].limit, 1);
      assert.equal(state.erpReads, 1); assert.equal(state.serviceReads, 1);
      const service = state.queries.find(query => query.service);
      assert(service.params.includes(1)); assert(service.params.includes(9));
    }
  });
  await check('no selected tenant still rejects ambiguous memberships; actor mismatch cannot inherit ALS', async () => {
    reset();
    await assert.rejects(runtime.__check.requireEnterprisePermission(9, 'sales.business_orders'), error => error.code === 'PRECONDITION_FAILED');
    assert.equal(state.queries[0].limit, 2);
    reset();
    await assert.rejects(selected(1, () => runtime.__check.requireEnterprisePermission(9, 'sales.business_orders'), 10), error => error.code === 'PRECONDITION_FAILED');
    assert.equal(state.queries[0].limit, 2);
  });
  await check('unknown tenant / suspended member / missing ERP key remain forbidden', async () => {
    for (const scenario of [{ enterpriseId: 99 }, { status: 'suspended' }, { permissions: [] }]) {
      reset(scenario);
      await assert.rejects(selected(scenario.enterpriseId ?? 1, () => runtime.__check.requireEnterprisePermission(9, 'sales.business_orders')), error => error.code === 'FORBIDDEN');
    }
  });
  await check('disabled user / ERP revoked / delegation actor mismatch remain forbidden before summaries', async () => {
    for (const scenario of [{ enabled: false }, { erpAllowed: false }, { mismatch: true }]) {
      reset(scenario);
      const ctx = callerCtx(1);
      if (scenario.mismatch) ctx.staffDelegation.staffUserId = 10;
      await assert.rejects(selected(1, () => runtime.personalPerformanceRouter.createCaller(ctx).summary({ month: '2026-12' })), error => error.code === 'FORBIDDEN');
      assert.equal(state.serviceReads, 0);
    }
  });
  await check('new enterprise application cannot be used to access existing business data', async () => {
    reset();
    await assert.rejects(nativeContext.runWithEnterpriseRequestContext({ enterpriseId: null, applicationId: 'valid-application-id', newApplication: false, actorUserId: 9 }, () => runtime.__check.requireEnterprisePermission(9, 'sales.business_orders')), error => error.code === 'PRECONDITION_FAILED');
    assert.equal(state.queries.length, 0);
  });
  await check('parallel native ALS scopes remain isolated', async () => {
    reset();
    const ids = await Promise.all([1, 2].map(id => selected(id, async () => {
      await new Promise(resolve => setTimeout(resolve, id === 1 ? 5 : 1));
      return (await runtime.__check.requireEnterprisePermission(9, 'sales.business_orders')).enterprise.id;
    })));
    assert.deepEqual(ids, [1, 2]);
    assert.equal(nativeContext.getEnterpriseRequestContextForActor(9), undefined);
  });
  await check('repeated builds from immutable live baseline are identical (no duplicate injection)', () => {
    build(buildAgain); assert.deepEqual(snapshot(buildOut), snapshot(buildAgain));
  });
  await check('no real database connections; formal package-release untouched', () => {
    assert.equal(state.realDatabaseConnections, 0);
    assert.deepEqual(snapshot(productionOut), productionBefore);
  });
  const report = { status: 'PASS', checks: checks.length, passed: checks,
    runtimeName: manifest.runtimeName, runtimeSha256: manifest.runtimeSha256,
    bridgeRequirements: manifest.bridgeRequirements,
    stockProtocol: manifest.stockProtocol,
    scope: 'Local temporary builds + native functions extracted from live; mocked DB/ERP; summaries stop at first service SQL sentinel.',
    realDatabaseConnections: state.realDatabaseConnections, packageReleaseUnchanged: true,
  };
  if (process.env.CHECK_RESULT_FILE) fs.writeFileSync(process.env.CHECK_RESULT_FILE, JSON.stringify(report, null, 2) + '\n');
  console.log('AUTHORIZATION_BRIDGE_CHECK_OK', JSON.stringify(report));
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
