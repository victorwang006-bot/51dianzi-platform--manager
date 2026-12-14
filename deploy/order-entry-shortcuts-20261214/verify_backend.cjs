#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const esbuild = require('esbuild');
const { z } = require('zod');
(async () => {
  const h = await import('./backend_analysis.mjs');
  const { sha, out, sources, sourceHashes, readBaselines, extractFront, extractContracts, evaluateNote, applyEdits, checkNewBindings } = h;
  const manifestPath = path.join(out, 'backend-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.sourcesReadyAcknowledged, true);
  const base = readBaselines(), source = sources();
  assert.deepEqual(sourceHashes(source), manifest.sourceHashes, 'Current sources differ from candidate manifest');
  const byteEvidence = [];
  for (const f of manifest.files) {
    const original = fs.readFileSync(f.baseline, 'utf8'), candidate = fs.readFileSync(f.candidate, 'utf8');
    assert.equal(sha(original), f.oldSha256); assert.equal(sha(candidate), f.newSha256);
    const edits = f.edits.map(e => ({ ...e }));
    for (const e of edits) assert.equal(original.slice(e.start, e.end), e.oldText);
    const reapplied = applyEdits(original, edits);
    assert.equal(candidate, reapplied.output, 'Candidate must equal ONLY manifest edits');
    let restored = candidate;
    for (const e of [...edits].reverse()) restored = restored.slice(0, e.newStart) + e.oldText + restored.slice(e.newEnd);
    assert(Buffer.from(restored).equals(Buffer.from(original)), 'exact byte inverse');
    assert.equal(reapplied.restoredSha256, f.oldSha256);
    for (const segment of f.unchangedSegments) assert.equal(sha(candidate.slice(segment.newStart, segment.newEnd)), segment.sha256);
    const binding = checkNewBindings(candidate, edits);
    execFileSync(process.execPath, ['--check', f.candidate], { stdio: 'pipe' });
    byteEvidence.push({ path: f.remotePath, replacements: edits.length, candidateSha256: sha(candidate), exactInverse: true, unchangedSegmentCount: f.unchangedSegments.length, binding, wholeFileNodeCheck: true });
  }
  assert.equal(sha(base.admin), manifest.unchangedAdmin.sha256);
  execFileSync(process.execPath, ['--check', path.join(h.baseline, 'admin-index.js')], { stdio: 'pipe' });
  const candidateFront = fs.readFileSync(manifest.files.find(f => f.kind === 'front').candidate, 'utf8');
  const candidateContracts = fs.readFileSync(manifest.files.find(f => f.kind === 'admin-contracts').candidate, 'utf8');
  const candidateActive = fs.readFileSync(manifest.files.find(f => f.kind === 'active-front-runtime').candidate, 'utf8');
  const native = extractFront(candidateFront), external = extractContracts(candidateContracts);
  const oldNative = extractFront(base.front), oldExternal = extractContracts(base.contracts);
  const active = h.extractActive(candidateActive), oldActive = h.extractActive(base.active);
  const graph = h.traceGraph(candidateFront, candidateActive, base.admin);
  assert.deepEqual(graph, manifest.importGraph, 'import graph and service dispatch are unaffected by narrow patches');
  // Execute actual TypeScript contracts compiled in isolation. All type-only imports disappear.
  // A closed require gate permits zod and no other package; no server/service module runs.
  const compiled = esbuild.transformSync(source['shared/crmSalesOrders.ts'], { loader: 'ts', format: 'cjs', target: 'node22', charset: 'ascii' }).code;
  const module = { exports: {} };
  const context = vm.createContext({ module, exports: module.exports, require: name => { assert.equal(name, 'zod', 'Pure source contracts may import zod only'); return { z }; } });
  vm.runInContext(compiled, context, { timeout: 5000 });
  const expected = module.exports;
  const apis = { nativeFallbackVM: native.api, activeInboundPackageVM: active.api, adminExternalVM: external.api };
  const json = value => JSON.parse(JSON.stringify(value));
  const requestId = 'optional_confirmation_0001';
  const demand = () => ({ demandId: 100, requestId, items: [{ demandItemId: 101, qty: 10, agreedUnitPrice: '2.1234' }] });
  const company = () => ({ customerId: 10, requestId, salesTaxMode: 'tax_included', items: [{ partNumber: 'LM358DR', brand: 'TI', pkg: 'SOIC8', dc: '2601', qty: 10, agreedUnitPrice: '12.3456', allocations: [{ lotId: 1, qty: 10 }] }] });
  const definitions = [
    { name: 'demandCreate', schema: 'salesOrderCreateSchema', canonical: 'canonicalSalesOrderCreatePayload', raw: demand },
    { name: 'companyCreate', schema: 'salesOrderCompanyStockCreateSchema', canonical: 'canonicalCompanyStockCreatePayload', raw: company },
    { name: 'companyPreview', schema: 'salesOrderCompanyStockPreviewSchema', canonical: 'canonicalCompanyStockCreatePayload', raw: () => { const v = company(); delete v.requestId; return v; } }
  ];
  const cases = [], canonical = [], audit = [], baselineEvidence = [];
  const legacyHashes = { demandCreate: 'd888d7d2a8255c74d64bfbb2faa42eaf84878d40c67522a2542997a43d3a382c', companyCreate: '875f263c07c2c26241da58168371edabec474ff2a64b1ceb29feddbd0524d7c5', companyPreview: '875f263c07c2c26241da58168371edabec474ff2a64b1ceb29feddbd0524d7c5' };
  const issue = r => r.success ? [] : json(r.error.issues).map(i => ({ code: i.code, path: i.path, message: i.message }));
  for (const def of definitions) {
    const variants = [
      ['omitted', v => v, true, 0],
      ['false', v => ({ ...v, customerConfirmed: false }), true, 0],
      ['true', v => ({ ...v, customerConfirmed: true }), true, 0],
      ['empty-note', v => ({ ...v, confirmationNote: '', customerConfirmed: false }), true, 0],
      ['whitespace-note', v => ({ ...v, confirmationNote: '  ', customerConfirmed: false }), true, 0],
      ['string-false', v => ({ ...v, customerConfirmed: 'false' }), false, 1],
      ['null-confirmation', v => ({ ...v, customerConfirmed: null }), false, 1],
      ['numeric-confirmation', v => ({ ...v, customerConfirmed: 0 }), false, 1],
      ['overlong-note', v => ({ ...v, confirmationNote: 'x'.repeat(501) }), false, 1],
      ['invalid-qty', v => { v.items[0].qty = 0; return v; }, false, null],
      ['invalid-price', v => { v.items[0].agreedUnitPrice = '-1'; return v; }, false, null]
    ];
    if (def.name === 'demandCreate') variants.push(['duplicate-demand-item', v => { v.items.push({ ...v.items[0] }); return v; }, false, 1]);
    else {
      variants.push(['allocation-mismatch', v => { v.items[0].allocations[0].qty = 9; return v; }, false, 1]);
      variants.push(['unexpected-key', v => ({ ...v, forbiddenField: true }), false, 1]);
      variants.push(['duplicate-lot', v => { v.items[0].allocations = [{ lotId: 1, qty: 5 }, { lotId: 1, qty: 5 }]; return v; }, false, 1]);
    }
    for (const [name, alter, success, count] of variants) {
      const input = alter(def.raw()), e = expected[def.schema].safeParse(input);
      assert.equal(e.success, success, def.name + '/' + name + ': expected source behavior');
      if (count !== null) assert.equal(issue(e).length, count, def.name + '/' + name + ': expected error count');
      for (const [surface, api] of Object.entries(apis)) {
        const r = api[def.schema].safeParse(input);
        assert.equal(r.success, e.success, surface + '/' + def.name + '/' + name);
        assert.deepEqual(issue(r), issue(e), surface + ': exact issue codes/paths/messages');
        if (r.success) {
          assert.deepEqual(json(r.data), json(e.data), surface + ': full parsed contract equality');
          assert.equal(r.data.customerConfirmed, input.customerConfirmed === true);
          if (!('confirmationNote' in input) || !input.confirmationNote.trim()) assert.equal(r.data.confirmationNote, '');
        }
        cases.push({ surface, schema: def.name, input: name, success: r.success, errorCount: issue(r).length, issues: issue(r) });
      }
    }
    for (const [surface, api] of Object.entries(apis)) {
      const falseCanonical = api[def.canonical](api[def.schema].parse({ ...def.raw(), customerConfirmed: false }));
      const omittedCanonical = api[def.canonical](api[def.schema].parse(def.raw()));
      const trueParsed = api[def.schema].parse({ ...def.raw(), customerConfirmed: true });
      const trueCanonical = api[def.canonical](trueParsed);
      const trueHash = sha(JSON.stringify(trueCanonical));
      assert.deepEqual(json(falseCanonical), json(omittedCanonical));
      assert.equal(falseCanonical.customerConfirmed, false); assert.equal(trueCanonical.customerConfirmed, true);
      assert.notEqual(sha(JSON.stringify(falseCanonical)), trueHash);
      // Directly evaluate old actual canonical implementations on the same already-normalized input.
      // This avoids old mandatory-note validation while proving legacy true payload bytes unchanged.
      const oldFrontHash = sha(JSON.stringify(oldNative.api[def.canonical](trueParsed)));
      const oldExternalHash = sha(JSON.stringify(oldExternal.api[def.canonical](trueParsed)));
      const oldActiveHash = sha(JSON.stringify(oldActive.api[def.canonical](trueParsed)));
      assert.equal(trueHash, oldFrontHash); assert.equal(trueHash, oldExternalHash);
      assert.equal(trueHash, oldActiveHash);
      assert.equal(trueHash, legacyHashes[def.name], 'known legacy true request hash');
      assert.deepEqual(json(trueCanonical), json(expected[def.canonical](trueParsed)));
      // Replay hash sorting/normalization compatibility, not only the one-line fixture.
      const complex = def.raw(); complex.customerConfirmed = true; complex.confirmationNote = ' historical note ';
      if (def.name === 'demandCreate') { complex.demandRevision = 2; complex.items.push({ demandItemId: 99, qty: 3, agreedUnitPrice: '1.2' }); }
      else { complex.items[0].allocations = [{ lotId: 2, qty: 4 }, { lotId: 1, qty: 6 }]; complex.items[0].agreedUnitPrice = '12.3'; }
      const parsed = api[def.schema].parse(complex), actualHash = sha(JSON.stringify(api[def.canonical](parsed)));
      assert.equal(actualHash, sha(JSON.stringify(oldNative.api[def.canonical](parsed))));
      assert.equal(actualHash, sha(JSON.stringify(oldExternal.api[def.canonical](parsed))));
      assert.equal(actualHash, sha(JSON.stringify(oldActive.api[def.canonical](parsed))));
      canonical.push({ surface, schema: def.name, omittedEqualsFalse: true, falseDiffersFromTrue: true, knownLegacyTrueHash: trueHash, oldFrontTrueHash: oldFrontHash, oldActivePackageTrueHash: oldActiveHash, oldAdminExternalTrueHash: oldExternalHash, sortedFixtureLegacyHash: actualHash });
    }
    for (const [surface, api] of [['frontBaseline', oldNative.api], ['activePackageBaseline', oldActive.api], ['adminContractsBaseline', oldExternal.api]]) {
      const r = api[def.schema].safeParse(def.raw());
      assert.equal(r.success, false);
      baselineEvidence.push({ surface, schema: def.name, omittedErrorCount: issue(r).length, issues: issue(r) });
    }
  }
  for (const [surface, candidateCode, oldCode] of [['nativeFallback', candidateFront, base.front], ['activeInboundPackage', candidateActive, base.active]]) for (const companyAudit of [false, true]) for (const customerConfirmed of [undefined, false, true]) {
    const input = { confirmationNote: '  note  ', ...(customerConfirmed === undefined ? {} : { customerConfirmed }) };
    const actual = evaluateNote(candidateCode, companyAudit, input);
    const sourceFile = companyAudit ? 'server/services/crmCompanyStockSalesOrders.ts' : 'server/services/crmSalesOrders.ts';
    const ast = h.sourceParse(source[sourceFile], sourceFile), node = h.auditSlot(ast, companyAudit);
    const expectedExpression = h.compileExpression(node, ast);
    const sourceNote = vm.runInNewContext('(' + expectedExpression + ')', { input }, { timeout: 1000 });
    assert.equal(actual, sourceNote, 'native audit matches source compiled expression');
    if (customerConfirmed !== true) {
      assert(actual.includes('未标记客户确认'));
      assert(!actual.includes('已与客户确认') && !actual.includes('客户确认：'), 'false path must not claim confirmed');
    } else assert.equal(actual, evaluateNote(oldCode, companyAudit, input), 'true audit old wording retained');
    audit.push({ surface, kind: companyAudit ? 'company' : 'demand', customerConfirmed: customerConfirmed === undefined ? 'omitted' : customerConfirmed, actual, matchesCompiledSource: true });
  }
  // Execute the ACTUAL active service function declarations, including their own second parse.
  // DB acquisition is replaced by an unconditional throwing sentinel; no transaction callback runs.
  const serviceGate = h.extractServiceGate(candidateActive, active.api), serviceCases = [];
  for (const def of definitions) for (const value of [undefined, false, true, 'false', null, 0]) {
    const raw = def.raw(); if (value !== undefined) raw.customerConfirmed = value;
    const method = { demandCreate: 'createSalesOrder', companyCreate: 'createCompanyStock', companyPreview: 'previewCompanyStock' }[def.name];
    serviceGate.hit.length = 0; serviceGate.hashed.length = 0;
    let error; try { await serviceGate.services[method]({ enterpriseId: 31, actorUserId: 7 }, raw); } catch (e) { error = e; }
    const valid = value === undefined || typeof value === 'boolean';
    if (valid) {
      assert.equal(error, serviceGate.sentinel, 'valid actual service parse must reach the offline DB gate');
      assert.deepEqual(serviceGate.hit, ['db-gate']);
      if (def.name !== 'companyPreview') {
        const expectedHash = sha(JSON.stringify(active.api[def.canonical](active.api[def.schema].parse(raw))));
        assert.deepEqual(serviceGate.hashed, [expectedHash], 'actual service must hash the real canonical input before DB');
      } else assert.equal(serviceGate.hashed.length, 0);
    } else {
      assert.equal(error?.code, 'BAD_REQUEST', 'actual second parse must reject nonboolean confirmation');
      assert.equal(serviceGate.hit.length, 0, 'invalid service input must not reach DB');
      assert.equal(serviceGate.hashed.length, 0);
    }
    serviceCases.push({ service: method, customerConfirmed: value === undefined ? 'omitted' : value, acceptedBySecondParse: valid, stoppedAtOfflineDbGate: valid, dbGateHitCount: serviceGate.hit.length, canonicalHashes: [...serviceGate.hashed], errorCode: error?.code });
  }
  assert.deepEqual(sourceHashes(sources()), manifest.sourceHashes, 'Sources changed during verification');
  const result = { status: 'PASS', verifiedAt: new Date().toISOString(), method: 'Real native and active package candidate contracts executed in sandbox VM; real active service declarations execute only through second parse/hash then throw at offline DB-acquisition sentinel; source compiled independently; no server startup, no network, no DB connection, no live create/preview', sourceHashes: manifest.sourceHashes, importGraph: graph, byteEvidence, unchangedAdminSha256: sha(base.admin), sourceCompiledSha256: sha(compiled), frontVmSection: { sha256: native.sectionHash, start: native.start, end: native.end }, activeVmSection: { sha256: active.sectionHash, start: active.start, end: active.end }, actualServiceDeclarationsSha256: serviceGate.declarationsHash, adminContractsVmSha256: external.sectionHash, totals: { parseCases: cases.length, canonicalCases: canonical.length, createdAuditCases: audit.length, actualServiceSecondParseCases: serviceCases.length, baselineCases: baselineEvidence.length }, cases, canonical, audit, serviceCases, baselineEvidence };
  fs.writeFileSync(path.join(out, 'backend-verification.json'), JSON.stringify(result, null, 2) + '\n');
  console.log('BACKEND_CANDIDATE_VERIFY_PASS', JSON.stringify({ totals: result.totals, files: byteEvidence.map(f => ({ path: f.path, replacements: f.replacements, exactInverse: f.exactInverse })), noBusinessWrites: true }));
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
