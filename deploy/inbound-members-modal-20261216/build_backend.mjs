#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';
import ts from 'typescript';
import { applyEdits, checkNewBindings, find, one, parse, sha } from '../orders-reliability-20261211/native_analysis.mjs';

const BRIDGES = new Map([
  ['server/db.ts', 'd51:db'],
  ['server/adminDb.ts', 'd51:adminDb'],
  ['server/storage.ts', 'd51:storage'],
  ['server/_core/trpc.ts', 'd51:trpc'],
  ['server/services/enterpriseRequestContext.ts', 'd51:enterpriseRequestContext'],
]);
const EXPORTS = [
  'inboundRouter',
  'crmSalesOrderRouter',
  'companyStockService',
  'personalPerformanceRouter',
  'personalCommissionRouter',
];
const ENTRY =
  `export {inboundRouter} from './server/routers/inbound';\n` +
  `export {crmSalesOrderRouter} from './server/routers/crmSalesOrder';\n` +
  `export {companyStockService} from './server/services/companyStock';\n` +
  `export {personalPerformanceRouter} from './server/routers/personalPerformance';\n` +
  `export {personalCommissionRouter} from './server/routers/personalCommission';\n`;

function argValue(flag, fallback = null) {
  const prefix = flag + '=';
  const hit = process.argv.find(arg => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function esmCheck(code) {
  execFileSync(process.execPath, ['--input-type=module', '--check'], { input: code });
}

function currentBridge(ast) {
  const call = one(
    find(ast, n => ts.isCallExpression(n) && n.expression.getText(ast) === '__buildInboundPackageRuntime'),
    'current runtime native bridge invocation',
  );
  const object = call.arguments[0];
  assert(ts.isObjectLiteralExpression(object), 'bridge argument must be object literal');
  const map = {};
  for (const p of object.properties) {
    assert(ts.isPropertyAssignment(p) && ts.isObjectLiteralExpression(p.initializer));
    map[p.name.text] = p.initializer.properties.map(v => {
      assert(ts.isPropertyAssignment(v));
      assert.equal(v.name.text, v.initializer.getText(ast));
      return v.name.text;
    });
  }
  return { object, map };
}

function extractSurfaces(code, label) {
  const ast = parse(code);
  const surfaces = {};
  for (const name of EXPORTS) {
    const decl = one(
      find(ast, n => ts.isVariableDeclaration(n) && n.name.text === name && n.initializer),
      `${label} ${name} declaration`,
    );
    const init = decl.initializer;
    const obj = ts.isObjectLiteralExpression(init)
      ? init
      : ts.isCallExpression(init)
        ? init.arguments.find(ts.isObjectLiteralExpression)
        : null;
    assert(obj, `Cannot extract API surface for ${label}.${name}`);
    surfaces[name] = {
      declarationSha256: sha(decl.getText(ast)),
      methods: obj.properties.map(p => p.name?.text).filter(Boolean),
    };
  }
  return surfaces;
}

async function main() {
  const platformDir = path.resolve(argValue('--platform', '/tmp/platform-repo'));
  const outDir = path.resolve(argValue('--out', '/tmp/deploy-members-modal-20261216/output'));
  const frontPath = argValue('--front', null);
  const oldRuntimePath = argValue('--old-runtime', null);
  const runtimeOnly = process.argv.includes('--runtime-only');

  const sourceSnapshots = new Map();
  const result = await esbuild.build({
    stdin: { contents: ENTRY, resolveDir: platformDir, loader: 'ts', sourcefile: 'inbound-members-modal-entry.ts' },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    target: 'node22',
    tsconfig: path.join(platformDir, 'tsconfig.json'),
    metafile: true,
    plugins: [
      {
        name: 'same-native-ALS-db-storage-trpc-identity',
        setup(b) {
          b.onResolve({ filter: /.*/ }, args => {
            if ((!args.path.startsWith('.') && !path.isAbsolute(args.path)) || !args.resolveDir) return null;
            let p = path.resolve(args.resolveDir, args.path);
            if (!path.extname(p)) p += '.ts';
            const key = BRIDGES.get(path.relative(platformDir, p));
            return key ? { path: key, external: true } : null;
          });
          b.onLoad({ filter: /\.(?:[cm]?[jt]sx?|json)$/ }, args => {
            const contents = fs.readFileSync(args.path, 'utf8');
            sourceSnapshots.set(args.path, sha(contents));
            const ext = path.extname(args.path).slice(1);
            const loader = ext === 'json' ? 'json' : ext === 'tsx' ? 'tsx' : ext === 'jsx' ? 'jsx' : ext.endsWith('ts') ? 'ts' : 'js';
            return { contents, loader, resolveDir: path.dirname(args.path) };
          });
        },
      },
    ],
  });

  const inputs = Object.keys(result.metafile.inputs);
  assert(!inputs.some(p => /(?:^|\/)enterpriseRequestContext\.ts$/.test(p)), 'Never duplicate enterprise request ALS');
  assert(!inputs.some(p => [...BRIDGES.keys()].some(k => p === k || p.endsWith('/' + k))), 'Never bundle native DB/TRPC/storage modules');

  const cjs = result.outputFiles[0].text;
  const requirements = {};
  for (const m of cjs.matchAll(/\b(\w+)\s*=\s*(?:__toESM\()?require\("(d51:[^"]+)"\)/g)) {
    const names = [...cjs.matchAll(new RegExp('\\b' + m[1] + '\\.(\\w+)', 'g'))].map(x => x[1]);
    requirements[m[2]] = [...new Set([...(requirements[m[2]] || []), ...names])].sort();
  }
  for (const key of [...cjs.matchAll(/require\("(d51:[^"]+)"\)/g)].map(m => m[1])) {
    assert(requirements[key], 'Unanalysed native require ' + key);
  }

  const runtime =
    `import {createRequire} from 'node:module';\n` +
    `const nativeRequire=createRequire(import.meta.url);\n` +
    `export function buildPackageRuntime(bridge){const module={exports:{}};const exports=module.exports;const require=name=>name.startsWith('d51:')?bridge[name]:nativeRequire(name);for(const[key,names]of Object.entries(${JSON.stringify(requirements)}))for(const name of names)if(!bridge[key]||!(name in bridge[key]))throw Error('Missing native bridge '+key+'.'+name);\n` +
    `${cjs}\n` +
    `return module.exports;\n}\n`;
  esmCheck(runtime);

  const surfaces = extractSurfaces(cjs, 'new-runtime');
  assert(cjs.includes('plannedSalePrice'), 'Missing plannedSalePrice in compiled backend runtime');
  assert(cjs.includes('plannedSalePriceOnly'), 'Missing plannedSalePriceOnly fast path in compiled backend runtime');
  assert(cjs.includes('noteOnly'), 'Missing noteOnly fast path in compiled backend runtime');
  assert(cjs.includes('updated_note'), 'Missing updated_note audit event in compiled backend runtime');
  assert(cjs.includes('locationOnly'), 'Missing locationOnly fast path in compiled backend runtime');
  assert(cjs.includes('updated_location'), 'Missing updated_location audit event in compiled backend runtime');
  assert(cjs.includes('allowSinglePackageMember'), 'Missing allowSinglePackageMember in compiled backend runtime');
  assert(cjs.includes('package_primary_migrated'), 'Missing package_primary_migrated primary transfer in compiled backend runtime');
  assert(cjs.includes('batchDeletePackageMembers'), 'Missing batchDeletePackageMembers in compiled backend runtime');
  assert(cjs.includes('bundlePackageMembers'), 'Missing bundlePackageMembers in compiled backend runtime');
  assert(cjs.includes('package_members_bundled'), 'Missing package_members_bundled audit event in compiled backend runtime');
  assert(cjs.includes('shippedRevenue'), 'Missing shippedRevenue aggregation in compiled backend runtime');
  assert(cjs.includes('syncUnsoldMetadata'), 'Missing syncUnsoldMetadata in compiled backend runtime');

  const runtimeSha = sha(runtime);
  const runtimeName = `inboundPackage.${runtimeSha.slice(0, 24)}.runtime.mjs`;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, runtimeName), runtime);

  if (runtimeOnly) {
    console.log('INBOUND_MEMBERS_MODAL_RUNTIME_ONLY_PASS', JSON.stringify({
      runtimeName,
      runtimeSha256: runtimeSha,
      requiredNativeMap: requirements,
      inboundMethodCount: surfaces.inboundRouter.methods.length,
    }));
    return;
  }

  assert(frontPath && fs.existsSync(frontPath), '--front=<live front/dist/index.js> is required');
  const frontText = fs.readFileSync(frontPath, 'utf8');
  const oldFrontSha = sha(frontText);
  const ast = parse(frontText);
  const old = currentBridge(ast);

  const runtimeImport = one(
    ast.statements.filter(ts.isImportDeclaration).filter(n => /^\.\.\/runtime\/inboundPackage\.[a-f0-9]{24}\.runtime\.mjs$/.test(n.moduleSpecifier.text)),
    'live inboundPackage runtime import in front/dist/index.js',
  );
  const oldRuntimeName = path.basename(runtimeImport.moduleSpecifier.text);

  if (oldRuntimePath && fs.existsSync(oldRuntimePath)) {
    const oldRuntimeText = fs.readFileSync(oldRuntimePath, 'utf8');
    const oldSurfaces = extractSurfaces(oldRuntimeText, 'live-old-runtime');
    for (const name of EXPORTS) {
      for (const method of oldSurfaces[name].methods) {
        assert(surfaces[name].methods.includes(method), `Lost preexisting backend API method: ${name}.${method}`);
      }
    }
  }

  const merged = {};
  for (const key of new Set([...Object.keys(old.map), ...Object.keys(requirements)])) {
    merged[key] = [...new Set([...(old.map[key] || []), ...(requirements[key] || [])])].sort();
  }
  const objectText =
    '{' +
    Object.entries(merged)
      .map(([key, names]) => JSON.stringify(key) + ':{' + names.map(name => JSON.stringify(name) + ':' + name).join(',') + '}')
      .join(',') +
    '}';

  const edits = [
    { start: runtimeImport.moduleSpecifier.getStart(ast), end: runtimeImport.moduleSpecifier.end, text: JSON.stringify('../runtime/' + runtimeName), label: 'inboundPackage-runtime-import' },
    { start: old.object.getStart(ast), end: old.object.end, text: objectText, label: 'inboundPackage-native-bridge' },
  ];
  const patched = applyEdits(frontText, edits);
  assert(patched.restoredByteEqual, 'Exact inverse restoration of front/dist/index.js failed');
  esmCheck(patched.output);
  const bindings = checkNewBindings(patched.output, edits);

  const additionalNativeRequirements = Object.fromEntries(
    Object.entries(requirements)
      .map(([k, ns]) => [k, ns.filter(n => !old.map[k]?.includes(n))])
      .filter(([, ns]) => ns.length),
  );

  for (const [file, hash] of sourceSnapshots) {
    assert.equal(sha(fs.readFileSync(file)), hash, 'Platform source changed during compile: ' + file);
  }

  const manifest = {
    scope: 'inbound-members-modal-20261216-backend',
    builtAtUtc: new Date().toISOString(),
    oldFrontSha256: oldFrontSha,
    newFrontSha256: sha(patched.output),
    oldRuntimeName,
    runtimeName,
    runtimeSha256: runtimeSha,
    runtimeExports: EXPORTS,
    oldNativeMap: old.map,
    requiredNativeMap: requirements,
    newNativeMap: merged,
    additionalNativeRequirements,
    proofs: {
      exactInverse: patched.restoredByteEqual,
      fullESMSyntax: true,
      noEnterpriseALSOrDbCopy: true,
      bindings,
    },
  };

  fs.writeFileSync(path.join(outDir, 'front-index.js'), patched.output);
  fs.writeFileSync(path.join(outDir, 'backend-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  console.log('INBOUND_MEMBERS_MODAL_BACKEND_BUILD_PASS', JSON.stringify({
    oldRuntimeName,
    runtimeName,
    oldFrontSha256: manifest.oldFrontSha256,
    newFrontSha256: manifest.newFrontSha256,
    additionalNativeRequirements,
  }));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
