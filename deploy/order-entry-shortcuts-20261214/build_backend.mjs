#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse, find, sha, applyEdits, checkNewBindings, ts, baseline, out, repo, release, runtimeName, activeName, traceGraph, sourcePaths, sources, sourceHashes, sourceParse, sharedSlots, auditSlot, compileExpression, readBaselines, extractFront } from './backend_analysis.mjs';

const args = new Set(process.argv.slice(2));
assert([...args].every(a => ['--inspect', '--sources-ready'].includes(a)), 'Only --inspect or --sources-ready supported');
assert(args.has('--inspect') !== args.has('--sources-ready'), 'Explicit --inspect OR --sources-ready is required; no default production candidate generation');
fs.mkdirSync(out, { recursive: true });
const base = readBaselines(), src = sources(), hashes = sourceHashes(src);
const frontAST = parse(base.front, 'front-index.js'), adminAST = parse(base.contracts, runtimeName);
const activeAST = parse(base.active, activeName), activeSlots = sharedSlots(activeAST);
const importGraph = traceGraph(base.front, base.active, base.admin);
const sourceAST = Object.fromEntries(Object.entries(src).map(([p, code]) => [p, sourceParse(code, p)]));
const shared = 'shared/crmSalesOrders.ts', from = sharedSlots(sourceAST[shared]);
const nativeSlots = sharedSlots(frontAST), contractSlots = sharedSlots(adminAST);
const frontLabels = ['canonicalSalesOrderCreatePayload.customerConfirmed', 'canonicalCompanyStockCreatePayload.customerConfirmed', 'salesOrderCreateSchema.customerConfirmed', 'companyStockOrderShape.customerConfirmed'];
const contractLabels = [...frontLabels, 'salesOrderCreateSchema.confirmationNote', 'companyStockOrderShape.confirmationNote'];
const specs = [];
function spec(label, node, sourceFile, sourceNode, nativeAlias) {
  const ast = node.getSourceFile();
  return { label, start: node.getStart(ast), end: node.end, oldText: node.getText(ast), source: { path: path.join(repo, sourceFile), relativePath: sourceFile, sha256: hashes[sourceFile], start: sourceNode.getStart(sourceAST[sourceFile]), end: sourceNode.end, expression: sourceNode.getText(sourceAST[sourceFile]) }, alias: { z: nativeAlias } };
}
const frontSpecs = frontLabels.map(label => spec(label, nativeSlots[label], shared, from[label], 'z25'));
for (const [sourceFile, company] of [['server/services/crmSalesOrders.ts', false], ['server/services/crmCompanyStockSalesOrders.ts', true]]) frontSpecs.push(spec(company ? 'company.createdAudit.note' : 'demand.createdAudit.note', auditSlot(frontAST, company), sourceFile, auditSlot(sourceAST[sourceFile], company), 'z25'));
const contractSpecs = contractLabels.map(label => spec(label, contractSlots[label], shared, from[label], 'z2'));
const activeSpecs = frontLabels.map(label => spec(label, activeSlots[label], shared, from[label], 'import_zod.z'));
for (const [sourceFile, company] of [['server/services/crmSalesOrders.ts', false], ['server/services/crmCompanyStockSalesOrders.ts', true]]) activeSpecs.push(spec(company ? 'company.createdAudit.note' : 'demand.createdAudit.note', auditSlot(activeAST, company), sourceFile, auditSlot(sourceAST[sourceFile], company), 'import_zod.z'));
assert.equal(frontSpecs.length, 6); assert.equal(contractSpecs.length, 6);
assert.equal(activeSpecs.length, 6);
for (const item of [...frontSpecs, ...contractSpecs, ...activeSpecs]) {
  if (item.label.startsWith('canonical')) assert.equal(item.oldText, 'true');
  else if (item.label.endsWith('.customerConfirmed')) assert(item.oldText.includes('.literal(true)') || item.oldText.includes('.refine('), 'expected old mandatory true');
}
const inspection = { mode: 'INSPECTION_ONLY_NO_CANDIDATES', baseline, sourceHashes: hashes, importGraph, paths: { front: release + '/front/dist/index.js', activeRuntime: release + '/front/runtime/' + activeName, adminUnchanged: release + '/admin/dist/index.js', adminContracts: release + '/admin/runtime/' + runtimeName }, frontSlots: frontSpecs, activeRuntimeSlots: activeSpecs, adminContractsSlots: contractSpecs, reloadRequired: ['front (dianzi51)', 'admin (dianzi51-admin; imported ESM module cache)'], note: 'Actual CRM router is overridden by inboundPackage. Both active package and native fallback receive six-expression patches. External admin contracts still require nonempty confirmationNote in BOTH create schemas: two additional required expression slots versus front.' };
fs.writeFileSync(path.join(out, 'backend-inspection.json'), JSON.stringify(inspection, null, 2) + '\n');
if (args.has('--inspect')) { console.log('BACKEND_INSPECT_PASS', JSON.stringify({ frontSlots: 6, activeRuntimeSlots: 6, externalContractsSlots: 6, adminBundleUnchanged: true, sourceHashes: hashes })); process.exit(0); }

// The flag is a human/source-worker readiness acknowledgement, never inferred from mtime.
// Compile only the selected AST expressions; never bundle/rebuild business services.
for (const item of [...frontSpecs, ...contractSpecs, ...activeSpecs]) {
  const sourceNode = item.label.endsWith('createdAudit.note') ? auditSlot(sourceAST[item.source.relativePath], item.label.startsWith('company.')) : from[item.label];
  item.text = compileExpression(sourceNode, sourceAST[item.source.relativePath], item.alias.z);
  if (item.label.endsWith('.customerConfirmed') && !item.label.startsWith('canonical')) assert.equal(item.text, item.alias.z + '.boolean().default(false)', 'source schema not ready');
  if (item.label.startsWith('canonical')) assert(/^input\.customerConfirmed(?:\s*\?\?\s*false)?$/.test(item.text), 'canonical must preserve input, never fabricate true');
  if (item.label.endsWith('confirmationNote')) assert.equal(item.text, item.alias.z + '.string().trim().max(500).default("")', 'source note must allow omitted/empty');
  if (item.label.endsWith('createdAudit.note')) assert(ts.isConditionalExpression(parse('const __v = ' + item.text + ';').statements[0].declarationList.declarations[0].initializer), 'source created audit must have conditional branch');
  assert.notEqual(item.text, item.oldText, 'required slot is unexpectedly unchanged');
}
const front = applyEdits(base.front, frontSpecs), contracts = applyEdits(base.contracts, contractSpecs);
parse(front.output, 'candidate-front.js'); parse(contracts.output, 'candidate-contracts.mjs'); parse(base.admin, 'unchanged-admin.js');
const active = applyEdits(base.active, activeSpecs);
parse(active.output, 'candidate-active.mjs');
const bindings = { front: checkNewBindings(front.output, frontSpecs), contracts: checkNewBindings(contracts.output, contractSpecs), activeRuntime: checkNewBindings(active.output, activeSpecs) };
// Source and baseline hashes are checked again after all expensive AST/binding work.
assert.deepEqual(sourceHashes(sources()), hashes, 'Source changed during candidate construction; rerun after worker finishes');
assert.deepEqual(readBaselines(), base, 'Baseline changed during build');
const outputs = [
  { kind: 'front', name: 'front-index.js', remote: release + '/front/dist/index.js', base: base.front, result: front, edits: frontSpecs, reload: 'dianzi51' },
  { kind: 'active-front-runtime', name: 'front-runtime/' + activeName, remote: release + '/front/runtime/' + activeName, base: base.active, result: active, edits: activeSpecs, reload: 'dianzi51' },
  { kind: 'admin-contracts', name: 'admin-runtime/' + runtimeName, remote: release + '/admin/runtime/' + runtimeName, base: base.contracts, result: contracts, edits: contractSpecs, reload: 'dianzi51-admin' }
];
function describe(item, baseText) { return { ...item, oldSha256: sha(item.oldText), newSha256: sha(item.text), oldByteStart: Buffer.byteLength(baseText.slice(0, item.start)), oldByteEnd: Buffer.byteLength(baseText.slice(0, item.end)) }; }
const manifest = {
  format: 'order-entry-shortcuts-backend-narrow-v1', builtAt: new Date().toISOString(), sourcesReadyAcknowledged: true,
  fullBuildUsed: false, businessSourceModifiedByThisScript: false, noDeploymentNoReloadNoDatabase: true,
  sourceHashes: hashes, sourceRoot: repo, baselineRoot: baseline,
  importGraph: traceGraph(front.output, active.output, base.admin), baselineImportGraph: importGraph,
  files: outputs.map(f => ({ kind: f.kind, candidate: path.join(out, f.name), baseline: f.kind === 'front' ? path.join(baseline, 'front-index.js') : f.kind === 'active-front-runtime' ? path.join(baseline, 'front-runtime', activeName) : path.join(baseline, 'admin-runtime', runtimeName), remotePath: f.remote, oldSha256: sha(f.base), newSha256: sha(f.result.output), oldBytes: Buffer.byteLength(f.base), newBytes: Buffer.byteLength(f.result.output), reload: f.reload, replacementCount: f.edits.length, edits: f.edits.map(e => describe(e, f.base)), unchangedSegments: f.result.unchanged, exactInverse: f.result.restoredByteEqual, inverseSha256: f.result.restoredSha256 })),
  unchangedAdmin: { path: release + '/admin/dist/index.js', sha256: sha(base.admin), noCandidateRequired: true, reason: 'Generic demand create uses unknown() pass-through; company-stock schema lives in imported external module.' },
  bindings, reloadRequired: ['dianzi51', 'dianzi51-admin'],
  deploymentCaveat: 'Both runtimes are deliberately patched at existing imported absolute paths to preserve main-bundle import graph bytes. Their historical content-hash filenames no longer match new bytes. Guard old SHA, atomic swap, backup/rollback and reload BOTH services. Do not deploy admin-index.js. Active inboundPackage patch is mandatory; native front six slots alone are insufficient.'
};
for (const f of outputs) { const target = path.join(out, f.name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, f.result.output); execFileSync(process.execPath, ['--check', target], { stdio: 'pipe' }); }
// Whole unchanged admin bundle still receives a syntax check, without running it.
execFileSync(process.execPath, ['--check', path.join(baseline, 'admin-index.js')], { stdio: 'pipe' });
manifest.wholeBundleNodeCheck = { front: true, activeRuntime: true, admin: true, contracts: true };
assert.deepEqual(sourceHashes(sources()), hashes, 'Source changed before manifest publication');
fs.writeFileSync(path.join(out, 'backend-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
execFileSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'verify_backend.cjs')], { stdio: 'inherit', env: process.env });
console.log('BACKEND_NARROW_BUILD_PASS', JSON.stringify({ files: manifest.files.map(f => ({ remotePath: f.remotePath, sha256: f.newSha256, slots: f.replacementCount })), sourceHashes: hashes, reloadRequired: manifest.reloadRequired }));
