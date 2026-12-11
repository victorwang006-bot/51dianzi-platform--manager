#!/usr/bin/env node
import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { OLD, loadBaseline, gate, save, sha, parse, find, applyEdits, checkNewBindings, esmSyntax, ensureCssCode, mainGuard } from './common.mjs';
import { inspectNative } from './native_inspect.mjs';
import { compileList } from './compile_ui.mjs';
import { smokeProvider } from './smoke_provider.mjs';

function wrapper(name, build, native, cssId) {
  return `function ${name}(props) {\nconst __irl12_React = ${native.bridge.React};\nif (!${name}.__irl12_Component) {\n${build.code}\n${name}.__irl12_Component = ${build.moduleName}.default;\n}\n${ensureCssCode(build.css, '__irl12_ensureCss', cssId)}\n__irl12_ensureCss();\nreturn __irl12_React.createElement(${name}.__irl12_Component, props);\n}`;
}

export async function main() {
  gate();
  const baseline = loadBaseline(OLD.bwpName, OLD.bwp);
  const html = loadBaseline('admin-index.html', OLD.html);
  const native = inspectNative(baseline.text);
  const listBuild = await compileList(native, '__irl12_listModule');

  for (const required of ['i2-multi-link', '查看物料 (', '收起物料 (', 'i2-receive-toolbar', '批量入库仓位', '应用到已选', '全选本次到货']) {
    assert(listBuild.code.includes(required), 'List build missing expected symbol/copy: ' + required);
  }
  assert(!listBuild.code.includes('勾选本次到货成员'), 'Confirm Inbound still contains redundant instruction copy');
  assert(!listBuild.code.includes('i2-multi-pill'), 'List build still contains old pill class');
  assert(!listBuild.code.includes('展开完整明细'), 'List build still contains old 展开完整明细 text');

  const edits = [
    {
      start: native.list.getStart(native.ast),
      end: native.list.end,
      text: wrapper(native.list.name.text, listBuild, native, '__irl12_inbound_receive_list_css'),
      label: 'canonical-inbound-receive-list-only',
    },
  ];
  esmSyntax(edits[0].text);

  for (const region of [
    native.protected.dialog,
    native.protected.bulk,
    native.protected.mall,
    native.protected.snapshot,
    native.protected.pi,
    native.protected.supplier,
    ...native.protected.stock,
    ...native.protected.sales,
  ]) {
    assert(edits.every(e => e.end <= region.start || e.start >= region.end), 'Forbidden overlap with protected native region: ' + (region.name || region.start));
  }

  const patched = applyEdits(baseline.text, edits);
  const next = patched.output;
  esmSyntax(next);
  const bindings = checkNewBindings(next, edits);

  const salesPattern = /\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g;
  assert.deepEqual([...next.matchAll(salesPattern)].map(m => m[0]), [...baseline.text.matchAll(salesPattern)].map(m => m[0]), 'Both sales blocks must remain byte identical');

  const nextAst = parse(next);
  const nextMall = find(nextAst, n => ts.isFunctionDeclaration(n) && n.name?.text === 'uI' && n.getText(nextAst).includes('__or11_outboundModule'));
  assert.equal(nextMall.length, 1);
  assert.equal(sha(nextMall[0].getText(nextAst)), native.protected.mall.sha256, 'Mall 486 uI must be byte identical');

  for (const node of [native.dialog, native.bulk, native.snapshot, native.pi]) {
    const start = node.getStart(native.ast);
    const end = node.end;
    const shift = edits.filter(e => e.end <= start).reduce((sum, e) => sum + e.text.length - (e.end - e.start), 0);
    assert.equal(next.slice(start + shift, end + shift), baseline.text.slice(start, end), 'Protected native region bytes changed');
  }

  const smoke = [await smokeProvider(listBuild, native)];

  const newName = 'BusinessWorkbenchPage-inbound-receive-list-20261211-' + sha(next).slice(0, 24) + '.js';
  const oldUrl = '/assets/' + OLD.bwpName;
  const newUrl = '/assets/' + newName;
  const count = html.text.split(oldUrl).length - 1;
  assert(count > 0, 'Formal HTML must reference current 6af1c898 asset');
  assert(!html.text.includes(newUrl));
  const nextHtml = html.text.split(oldUrl).join(newUrl);
  assert.equal(nextHtml.split(newUrl).join(oldUrl), html.text, 'HTML must only replace exact BWP asset URL');

  for (const r of listBuild.sourceHashes) assert.equal(sha(fs.readFileSync(r.file)), r.sha256, 'Source changed during build: ' + r.file);
  assert.equal(sha(fs.readFileSync(baseline.file)), OLD.bwp);
  assert.equal(sha(fs.readFileSync(html.file)), OLD.html);

  const manifest = {
    scope: 'inbound-receive-list-20261211-frontend',
    builtAtUtc: new Date().toISOString(),
    oldBwpName: OLD.bwpName,
    oldBwpSha256: OLD.bwp,
    newBwpName: newName,
    newBwpSha256: sha(next),
    oldHtmlSha256: OLD.html,
    newHtmlSha256: sha(nextHtml),
    replacedHtmlReferences: count,
    oldFrontSha256: OLD.front,
    oldAdminSha256: OLD.admin,
    backendRuntimeUnchanged: OLD.runtimeName,
    nativeBridges: native.bridge,
    nativeInstanceProof: native.dependencyProof,
    runtimes: [
      {
        kind: 'list',
        nativeName: native.list.name.text,
        codeSha256: sha(listBuild.code),
        cssSha256: sha(listBuild.css),
        cssFiles: listBuild.cssFiles,
        dependencies: listBuild.dependencies,
        sourceHashes: listBuild.sourceHashes,
        metafileInputs: listBuild.metafileInputs,
      },
    ],
    patchRecords: edits.map(e => ({
      label: e.label,
      oldStart: e.start,
      oldEnd: e.end,
      newStart: e.newStart,
      newEnd: e.newEnd,
      oldSha256: sha(e.oldText),
      newSha256: sha(e.text),
    })),
    proofs: {
      onlyListChanged: true,
      editorAndBulkByteIdentical: true,
      fullESMSyntax: true,
      allInsertedReferencesLexicallyResolved: bindings,
      inverseRestore: { pass: patched.restoredByteEqual, restoredSha256: patched.restoredSha256, expectedSha256: OLD.bwp },
      unchangedSegments: patched.unchanged,
      htmlInverseRestore: true,
      mall486ByteIdentical: true,
      bothSalesBlocksByteIdentical: true,
      nativeSnapshotAndPiByteIdentical: true,
      realReactQueryClientSmoke: smoke,
    },
  };

  save(newName, next);
  save('admin-index.html', nextHtml);
  save('frontend-manifest.json', manifest);
  save('frontend-list-metafile.json', listBuild.metafile);
  save('provider-smoke.json', smoke);
  console.log('INBOUND_RECEIVE_LIST_FRONTEND_BUILD_PASS', JSON.stringify({ newName, newBwpSha256: manifest.newBwpSha256, newHtmlSha256: manifest.newHtmlSha256, onlyListChanged: true }));
}

mainGuard(import.meta.url, main);
