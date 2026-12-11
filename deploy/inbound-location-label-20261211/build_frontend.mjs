#!/usr/bin/env node
import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { OLD, loadBaseline, gate, save, sha, parse, find, applyEdits, checkNewBindings, esmSyntax, ensureCssCode, mainGuard } from './common.mjs';
import { inspectNative } from './native_inspect.mjs';
import { LIST, EDITOR, BULK, compileUi } from './compile_ui.mjs';
import { smokeProvider } from './smoke_provider.mjs';

function wrapper(name, build, native, cssId) {
  return `function ${name}(props) {\nconst __ill12_React = ${native.bridge.React};\nif (!${name}.__ill12_Component) {\n${build.code}\n${name}.__ill12_Component = ${build.moduleName}[${JSON.stringify(build.exportName)}];\n}\n${ensureCssCode(build.css, '__ill12_ensureCss', cssId)}\n__ill12_ensureCss();\nreturn __ill12_React.createElement(${name}.__ill12_Component, props);\n}`;
}

export async function main() {
  gate();
  const baseline = loadBaseline(OLD.bwpName, OLD.bwp);
  const html = loadBaseline('admin-index.html', OLD.html);
  const native = inspectNative(baseline.text);

  const listBuild = await compileUi(LIST, native, '__ill12_listModule');
  const editorBuild = await compileUi(EDITOR, native, '__ill12_editorModule');
  const bulkBuild = await compileUi(BULK, native, '__ill12_bulkModule');

  for (const required of ['采购员 / 库房位置', '未填库房位置', '批量库房位置', '查看物料 (', '收起物料 (']) {
    assert(listBuild.code.includes(required), 'List build missing expected copy: ' + required);
  }
  assert(!listBuild.code.includes('未填仓位'), 'List build still contains old 未填仓位');
  assert(!listBuild.code.includes('采购员 / 仓位'), 'List build still contains old 采购员 / 仓位');
  assert(editorBuild.code.includes('库房位置'), 'Editor build missing 库房位置');
  assert(!editorBuild.code.includes('["location", "仓位"]'), 'Editor build still contains old 仓位 field');
  assert(bulkBuild.code.includes('label: "库房位置"') || bulkBuild.code.includes('label:"库房位置"'), 'Bulk build missing 库房位置 label');
  assert(bulkBuild.code.includes('"仓位"'), 'Bulk build must preserve legacy 仓位 alias');

  const edits = [
    {
      start: native.list.getStart(native.ast),
      end: native.list.end,
      text: wrapper(native.list.name.text, listBuild, native, '__ill12_inbound_list_css'),
      label: 'canonical-inbound-list',
    },
    {
      start: native.dialog.getStart(native.ast),
      end: native.dialog.end,
      text: wrapper(native.dialog.name.text, editorBuild, native, '__ill12_inbound_editor_css'),
      label: 'canonical-inbound-editor',
    },
    {
      start: native.bulk.getStart(native.ast),
      end: native.bulk.end,
      text: wrapper(native.bulk.name.text, bulkBuild, native, '__ill12_inbound_bulk_css'),
      label: 'canonical-inbound-bulk',
    },
  ];
  for (const e of edits) esmSyntax(e.text);

  for (const region of [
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

  for (const node of [native.snapshot, native.pi]) {
    const start = node.getStart(native.ast);
    const end = node.end;
    const shift = edits.filter(e => e.end <= start).reduce((sum, e) => sum + e.text.length - (e.end - e.start), 0);
    assert.equal(next.slice(start + shift, end + shift), baseline.text.slice(start, end), 'Protected native snapshot/pi bytes changed');
  }

  const smoke = [
    await smokeProvider(listBuild, native, 'list'),
    await smokeProvider(editorBuild, native, 'editor'),
    await smokeProvider(bulkBuild, native, 'bulk'),
  ];

  const newName = 'BusinessWorkbenchPage-inbound-location-label-20261211-' + sha(next).slice(0, 24) + '.js';
  const oldUrl = '/assets/' + OLD.bwpName;
  const newUrl = '/assets/' + newName;
  const count = html.text.split(oldUrl).length - 1;
  assert(count > 0, 'Formal HTML must reference current 6791cf30 asset');
  assert(!html.text.includes(newUrl));
  const nextHtml = html.text.split(oldUrl).join(newUrl);
  assert.equal(nextHtml.split(newUrl).join(oldUrl), html.text, 'HTML must only replace exact BWP asset URL');

  for (const build of [listBuild, editorBuild, bulkBuild]) {
    for (const r of build.sourceHashes) assert.equal(sha(fs.readFileSync(r.file)), r.sha256, 'Source changed during build: ' + r.file);
  }
  assert.equal(sha(fs.readFileSync(baseline.file)), OLD.bwp);
  assert.equal(sha(fs.readFileSync(html.file)), OLD.html);

  const manifest = {
    scope: 'inbound-location-label-20261211-frontend',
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
      { kind: 'list', nativeName: native.list.name.text, codeSha256: sha(listBuild.code), cssSha256: sha(listBuild.css), cssFiles: listBuild.cssFiles, dependencies: listBuild.dependencies, sourceHashes: listBuild.sourceHashes },
      { kind: 'editor', nativeName: native.dialog.name.text, codeSha256: sha(editorBuild.code), cssSha256: sha(editorBuild.css), cssFiles: editorBuild.cssFiles, dependencies: editorBuild.dependencies, sourceHashes: editorBuild.sourceHashes },
      { kind: 'bulk', nativeName: native.bulk.name.text, codeSha256: sha(bulkBuild.code), cssSha256: sha(bulkBuild.css), cssFiles: bulkBuild.cssFiles, dependencies: bulkBuild.dependencies, sourceHashes: bulkBuild.sourceHashes },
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
      onlyInboundThreeChanged: true,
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
  save('provider-smoke.json', smoke);
  console.log('INBOUND_LOCATION_LABEL_FRONTEND_BUILD_PASS', JSON.stringify({ newName, newBwpSha256: manifest.newBwpSha256, newHtmlSha256: manifest.newHtmlSha256, onlyInboundThreeChanged: true }));
}

mainGuard(import.meta.url, main);
