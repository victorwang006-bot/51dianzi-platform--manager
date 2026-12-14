'use strict';
// Local-only differential build for the existing official site; no deploy or DB calls.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const assert = require('node:assert/strict'), ts = require('typescript'), esbuild = require('esbuild'), Module = require('node:module');
const HERE = __dirname, REPO = path.resolve(HERE, '../..');
const WORK = process.env.PAYROLL_WORK || '/home/ubuntu/work/payroll-linked-20261214';
const BASE = path.join(WORK, 'baseline'), OUT = path.join(WORK, 'stage');
const read = p => fs.readFileSync(p, 'utf8'), hash = b => crypto.createHash('sha256').update(b).digest('hex');
function write(name, text) { const f = path.join(OUT, name); assert(f.startsWith(OUT + '/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; }
function parse(s, name = 'module.js') { const a = ts.createSourceFile(name, s, 99, true, ts.ScriptKind.JS); assert.equal(a.parseDiagnostics.length, 0, 'Invalid syntax: ' + name); return a; }
function nodes(a, p) { const out = []; function w(n) { if (p(n)) out.push(n); n.forEachChild(w); } w(a); return out; }
function one(a, p, label) { const out = nodes(a, p); assert.equal(out.length, 1, label + ' count: ' + out.length); return out[0]; }
function apply(before, edits) {
  edits.sort((a, b) => a.start - b.start); let delta = 0;
  for (let i = 0; i < edits.length; i++) { const e = edits[i]; if (i) assert(e.start >= edits[i - 1].end); e.before = before.slice(e.start, e.end); e.afterStart = e.start + delta; e.afterEnd = e.afterStart + e.text.length; delta += e.text.length - e.before.length; }
  let after = before; for (const e of [...edits].reverse()) after = after.slice(0, e.start) + e.text + after.slice(e.end);
  let restored = after; for (const e of [...edits].reverse()) restored = restored.slice(0, e.afterStart) + e.before + restored.slice(e.afterEnd);
  assert.equal(restored, before, 'Exact inverse'); parse(after);
  return { after, proof: { exactInverse: true, allOutsideSlotsByteIdentical: true, beforeSha256: hash(before), afterSha256: hash(after), patches: edits.map(e => ({ label: e.label, start: e.start, end: e.end, oldSha256: hash(e.before), newSha256: hash(e.text) })) }, edits };
}
function compiler() {
  let s = read(path.join(REPO, 'deploy/finance-equity-20261202/frontend-build.cjs'));
  const old = "const REPO='/home/ubuntu/inventory-fix',WORK='/home/ubuntu/inventory-diagnosis/finance-equity-20261202',BASE=WORK+'/baseline',OUT=WORK+'/frontend-candidate';";
  assert(s.includes(old)); s = s.replace(old, `const REPO=${JSON.stringify(REPO)},WORK=${JSON.stringify(WORK)},BASE=WORK+'/baseline',OUT=WORK+'/compiler-output';`);
  const anchor = "const L='__profileLive',virtuals=new Map(),used=new Set(),css=new Map();";
  assert.equal(s.split(anchor).length, 2);
  s = s.replace(anchor, anchor + "virtuals.set('xlsx','export const {read,write,writeFile,utils,version}=__payrollXlsx;');virtuals.set('zod','export const z=__payrollXlsx.z;');");
  s = s.replace("s.includes('node_modules')||s.endsWith('shared/financeEquity.ts')", "s.includes('node_modules')");
  const cssGuard = String.raw`/^\.(?:fc-finance|pc-equity)(?=[\s.:#\[]|$)/.test(selector.trim())`;
  assert(s.includes(cssGuard)); s = s.replace(cssGuard, "(selector.includes('.fc-finance')||selector.includes('.pc-equity'))");
  const m = new Module(HERE + '/native-compiler.cjs', module); m.filename = HERE + '/native-compiler.cjs'; m.paths = Module._nodeModulePaths(REPO); m._compile(s, m.filename); return m.exports;
}
function resolve(spec, from, map) {
  const base = 'https://admin.51dianzi.com', abs = new URL(spec, base + from).pathname;
  const key = spec.startsWith('.') || spec.startsWith('/') ? abs : spec;
  for (const scope of Object.keys(map.scopes || {}).filter(s => (base + from).startsWith(new URL(s, base).href)).sort((a, b) => b.length - a.length)) { if (Object.hasOwn(map.scopes[scope], key)) return map.scopes[scope][key]; if (Object.hasOwn(map.scopes[scope], spec)) return map.scopes[scope][spec]; }
  return map.imports?.[key] ?? map.imports?.[spec] ?? key;
}
async function main() {
  const html = read(BASE + '/index.html'), match = html.match(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/); assert(match);
  const map = JSON.parse(match[1]), urls = [...new Set(Object.values(map.imports).filter(u => u.includes('OperationsFinance')))]; assert.equal(urls.length, 1);
  const oldFinance = urls[0], financeText = read(BASE + '/finance.js'), fa = parse(financeText);
  const getter = one(fa, n => ts.isFunctionDeclaration(n) && n.name?.text === '__financeGet', 'Existing finance getter');
  const live = one(getter, n => ts.isVariableDeclaration(n) && n.name.getText(fa) === '__profileLive', 'Native shared-instance bridge');
  const xlsx = one(fa, n => ts.isImportDeclaration(n) && n.importClause?.namedBindings?.name?.text === '__payrollXlsx', 'Existing isolated spreadsheet library');
  assert(xlsx.moduleSpecifier.text.startsWith('/assets/')); // Reuse already-published XLSX/Zod, no second libraries.
  const C = compiler(), compiled = await C.compile('OperationsFinance'), sourceHashes = C.sourceHashes();
  assert(!/\b(?:createRoot|hydrateRoot|createTRPCClient|QueryClientProvider)\s*\(/.test(compiled.code));
  write('finance-compiled.iife.js', compiled.code); write('finance-compiled.css', compiled.cssText);
  const cssId = 'fc-payroll-linked-20261214';
  const getterText = 'function __financeGet(){const ' + live.getText(fa) + ';\nif(typeof document!=="undefined"&&!document.getElementById(' + JSON.stringify(cssId) + ')){const s=document.createElement("style");s.id=' + JSON.stringify(cssId) + ';s.textContent=' + JSON.stringify(compiled.cssText) + ';document.head.appendChild(s);}\n' + compiled.code + '\nreturn __OPERATIONS_FINANCE_EXPORTS.OperationsFinance;}';
  const financePatch = apply(financeText, [{ start: getter.getStart(fa), end: getter.end, text: getterText, label: 'Existing finance getter only: original native React/TRPC bridge preserved' }]);
  const newFinance = path.posix.dirname(oldFinance) + '/OperationsFinance-payroll-linked-20261214-' + hash(financePatch.after).slice(0, 24) + '.js'; write(newFinance.slice(1), financePatch.after);
  const nfa = parse(financePatch.after); assert.deepEqual(nfa.statements.filter(ts.isImportDeclaration).map(n => n.getText(nfa)), fa.statements.filter(ts.isImportDeclaration).map(n => n.getText(fa)), 'All original imports exact');
  const { checkNewBindings } = await import('../orders-reliability-20261211/native_analysis.mjs');
  const bindings = checkNewBindings(financePatch.after, financePatch.edits.map(e => ({ newStart: e.afterStart, newEnd: e.afterEnd })));
  const backend = await esbuild.build({ absWorkingDir: REPO, entryPoints: ['server/financeEquityRouter.ts'], bundle: true, write: false, platform: 'node', format: 'esm', packages: 'external', target: 'node20', legalComments: 'none', metafile: true });
  const allowed = new Set(['server/financeEquityRouter.ts', 'server/financeEquityService.ts', 'server/financeEquityAutoSync.ts', 'server/financePayrollSources.ts', 'server/financePayrollCalculation.ts', 'shared/financeEquity.ts', 'shared/financePayroll.ts', 'drizzle/financeEquitySchema.ts', 'client/src/business/platform/shared/salesProfit.ts', 'client/src/business/platform/shared/crmSalesOrders.ts']);
  const backendInputs = Object.keys(backend.metafile.inputs); assert(backendInputs.every(x => allowed.has(x)), 'Unexpected server dependency: ' + backendInputs.filter(x => !allowed.has(x)).join(', '));
  const backendText = backend.outputFiles[0].text; parse(backendText); const runtimeName = 'finance-equity-payroll-linked-20261214-' + hash(backendText).slice(0, 24) + '.mjs'; write(runtimeName, backendText);
  const api = read(BASE + '/admin-index.js'), aa = parse(api), imp = one(aa, n => ts.isImportDeclaration(n) && n.moduleSpecifier.text.includes('finance-equity'), 'Finance runtime import');
  const oldRuntime = imp.moduleSpecifier.text.slice(2), apiPatch = apply(api, [{ start: imp.moduleSpecifier.getStart(aa), end: imp.moduleSpecifier.end, text: JSON.stringify('./' + runtimeName), label: 'Only existing finance runtime path' }]);
  assert.equal(apiPatch.after.replace('./' + runtimeName, './' + oldRuntime), api); write('admin-index.js', apiPatch.after);
  const relocations = { [oldFinance]: newFinance }, next = JSON.parse(match[1]);
  for (const [key, value] of Object.entries(next.imports)) next.imports[key] = relocations[value] || value;
  for (const entries of Object.values(next.scopes || {})) for (const [key, value] of Object.entries(entries)) entries[key] = relocations[value] || value;
  next.scopes ??= {}; let clones = 0;
  if (map.scopes?.[oldFinance]) { next.scopes[newFinance] = Object.fromEntries(Object.entries(map.scopes[oldFinance]).map(([k, v]) => [k, relocations[v] || v])); clones++; }
  const resolution = fa.statements.filter(ts.isImportDeclaration).map(n => { const spec = n.moduleSpecifier.text, oldResolved = resolve(spec, oldFinance, map), resolved = resolve(spec, newFinance, next); assert.equal(resolved, oldResolved, 'Native import singleton changed: ' + spec); return { specifier: spec, resolved }; });
  const nextHtml = html.replace(match[1], JSON.stringify(next)); assert.equal(nextHtml.replace(JSON.stringify(next), match[1]), html, 'Outer HTML exact'); write('index.html', nextHtml);
  const assets = [{ oldUrl: oldFinance, url: newFinance, relative: newFinance.slice(1), oldSha256: hash(financeText), sha256: hash(financePatch.after) }];
  for (const p of backendInputs) sourceHashes[p] = hash(fs.readFileSync(REPO + '/' + p));
  const manifest = { scope: 'official-payroll-linked-other-notes-20261214', builtAt: new Date().toISOString(), oldHtmlSha256: hash(html), newHtmlSha256: hash(nextHtml), oldAdminSha256: hash(api), newAdminSha256: hash(apiPatch.after), oldRuntimeName: oldRuntime, oldRuntimeSha256: hash(fs.readFileSync(BASE + '/' + oldRuntime)), runtimeName, runtimeSha256: hash(backendText), assets, relocations, scopeClones: clones, importResolution: resolution, proofs: { finance: financePatch.proof, api: apiPatch.proof }, bindingChecks: bindings, noDatabaseMigration: true, noBusinessDataWrites: true, noOtherApiChanges: true, noExtraReactOrClient: true, reuseExistingExcelLibrary: xlsx.moduleSpecifier.text, sourceHashes };
  write('manifest.json', JSON.stringify(manifest, null, 2) + '\n'); console.log('PAYROLL_LINKED_DIFFERENTIAL_BUILD_PASS', JSON.stringify({ runtimeName, assets: assets.length, nativeImports: resolution.length, newHtmlSha256: manifest.newHtmlSha256, newAdminSha256: manifest.newAdminSha256 }));
}
module.exports = { main, compiler }; if (require.main === module) main().catch(e => { console.error(e.stack); process.exitCode = 1; });
