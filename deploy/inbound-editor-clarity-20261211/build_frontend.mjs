#!/usr/bin/env node
import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {
  OLD,
  loadBaseline,
  gate,
  save,
  saveAnalysis,
  sha,
  parse,
  find,
  applyEdits,
  checkNewBindings,
  esmSyntax,
  ensureCssCode,
  mainGuard,
} from './common.mjs';
import { inspectNative, location } from './native_inspect.mjs';
import { EDITOR, BULK, inspectDependencies, compileUi } from './compile_ui.mjs';
import { smokeProvider } from './smoke_provider.mjs';

function wrapper(name, build, moduleName, exportName, native, cssId) {
  return `function ${name}(props) {\nconst __iec12_React = ${native.bridge.React};\nif (!${name}.__iec12_Component) {\n${build.code}\n${name}.__iec12_Component = ${moduleName}.${exportName};\n}\n${ensureCssCode(build.css, '__iec12_ensureCss', cssId)}\n__iec12_ensureCss();\nreturn __iec12_React.createElement(${name}.__iec12_Component, props);\n}`;
}

export async function main() {
  const baseline = loadBaseline(OLD.bwpName, OLD.bwp);
  const html = loadBaseline('admin-index.html', OLD.html);
  const native = inspectNative(baseline.text);
  const dependencies = [inspectDependencies(EDITOR, native), inspectDependencies(BULK, native)];
  const sourceHashes = [...new Set(dependencies.flatMap(d => d.canonicalFiles))].map(file => ({
    file,
    sha256: sha(fs.readFileSync(file)),
  }));
  const plan = {
    status: 'STRUCTURE_AND_BRIDGES_READY',
    oldBwpName: OLD.bwpName,
    oldBwpSha256: OLD.bwp,
    oldHtmlSha256: OLD.html,
    actualDialog: location(native, native.dialog),
    actualBulk: location(native, native.bulk),
    nativeBridges: native.bridge,
    nativeXlsx: native.xlsx,
    nativeInstanceProof: native.dependencyProof,
    dependencies,
    sourceHashes,
    protectedNativeRegions: native.protected,
    strategy:
      'Replace ONLY __i2_Dialog (InboundOrderEditor) and go (BulkInboundForm) in the current 12a387ba BWP bundle. Keep ha (InboundManagement list), uI (mall 486), both sales blocks, __csLive, __piLive, stock hooks, and every unrelated byte identical.',
    finalCommand: 'node deploy/inbound-editor-clarity-20261211/build_frontend.mjs --sources-ready',
  };
  if (process.argv.includes('--inspect')) {
    saveAnalysis('frontend-build-plan.json', plan);
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  gate();

  const editorBuild = await compileUi(EDITOR, native, '__iec12_editorModule');
  const bulkBuild = await compileUi(BULK, native, '__iec12_bulkModule');

  // Verify approved clarity & tax-basis changes are present in compiled bundles
  for (const required of ['修改总价', '总价需单独保存', 'i2-top-banners', '整批货款', 'CNY_TAX_EXCLUDED']) {
    assert(editorBuild.code.includes(required), 'Editor build missing expected symbol/copy: ' + required);
  }
  for (const removed of ['已有包成员固定', '共用成本池', '共用一批总价，不按行重复应付', '独立修改打包总价']) {
    assert(!editorBuild.code.includes(removed), 'Editor build still contains removed copy: ' + removed);
  }
  assert(bulkBuild.code.includes(native.xlsx), 'Bulk build must keep native dynamic XLSX asset ' + native.xlsx);
  assert(bulkBuild.code.includes('整批货款') && bulkBuild.code.includes('CNY_TAX_EXCLUDED'), 'Bulk build missing tax/goods label logic');
  assert(editorBuild.code.includes('salesOrderPicker') && editorBuild.code.includes('supplier'), 'Canonical supplier selector must be retained');

  const edits = [
    {
      start: native.dialog.getStart(native.ast),
      end: native.dialog.end,
      text: wrapper(native.dialog.name.text, editorBuild, '__iec12_editorModule', 'InboundOrderEditor', native, '__iec12_inbound_editor_clarity_css'),
      label: 'canonical-inbound-editor-only',
    },
    {
      start: native.bulk.getStart(native.ast),
      end: native.bulk.end,
      text: wrapper(native.bulk.name.text, bulkBuild, '__iec12_bulkModule', 'BulkInboundForm', native, '__iec12_inbound_bulk_clarity_css'),
      label: 'canonical-inbound-bulk-only',
    },
  ];

  for (const edit of edits) esmSyntax(edit.text);
  for (const region of [
    native.protected.list,
    native.protected.mall,
    native.protected.snapshot,
    native.protected.pi,
    native.protected.supplier,
    ...native.protected.stock,
    ...native.protected.sales,
  ]) {
    assert(
      edits.every(e => e.end <= region.start || e.start >= region.end),
      'Forbidden overlap with protected native region: ' + (region.name || region.start),
    );
  }

  const patched = applyEdits(baseline.text, edits);
  const next = patched.output;
  esmSyntax(next);
  const bindings = checkNewBindings(next, edits);

  // Byte-identity proofs across all protected regions
  const salesPattern = /\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g;
  assert.deepEqual(
    [...next.matchAll(salesPattern)].map(m => m[0]),
    [...baseline.text.matchAll(salesPattern)].map(m => m[0]),
    'Both business sales blocks must remain byte identical',
  );
  const nextAst = parse(next);
  const nextList = find(nextAst, n => ts.isFunctionDeclaration(n) && n.name?.text === 'ha' && n.getText(nextAst).includes('__id12_listModule'));
  assert.equal(nextList.length, 1);
  assert.equal(sha(nextList[0].getText(nextAst)), native.protected.list.sha256, 'InboundManagement list ha must be byte identical');

  const nextMall = find(nextAst, n => ts.isFunctionDeclaration(n) && n.name?.text === 'uI' && n.getText(nextAst).includes('__or11_outboundModule'));
  assert.equal(nextMall.length, 1);
  assert.equal(sha(nextMall[0].getText(nextAst)), native.protected.mall.sha256, 'Mall 486 uI must be byte identical');

  for (const node of [native.list, native.snapshot, native.pi]) {
    const start = node.getStart(native.ast);
    const end = node.end;
    const shift = edits.filter(e => e.end <= start).reduce((sum, e) => sum + e.text.length - (e.end - e.start), 0);
    assert.equal(next.slice(start + shift, end + shift), baseline.text.slice(start, end), 'Protected native region bytes changed');
  }

  const smoke = [await smokeProvider(editorBuild, native, 'editor'), await smokeProvider(bulkBuild, native, 'bulk')];

  const newName = 'BusinessWorkbenchPage-inbound-editor-clarity-20261211-' + sha(next).slice(0, 24) + '.js';
  const oldUrl = '/assets/' + OLD.bwpName;
  const newUrl = '/assets/' + newName;
  const count = html.text.split(oldUrl).length - 1;
  assert(count > 0, 'Formal HTML must reference current 12a387ba asset');
  assert(!html.text.includes(newUrl));
  const nextHtml = html.text.split(oldUrl).join(newUrl);
  assert.equal(nextHtml.split(newUrl).join(oldUrl), html.text, 'HTML must only replace exact BWP asset URL');

  for (const r of [...editorBuild.sourceHashes, ...bulkBuild.sourceHashes]) {
    assert.equal(sha(fs.readFileSync(r.file)), r.sha256, 'Source changed during build: ' + r.file);
  }
  assert.equal(sha(fs.readFileSync(baseline.file)), OLD.bwp);
  assert.equal(sha(fs.readFileSync(html.file)), OLD.html);

  const manifest = {
    scope: 'inbound-editor-clarity-20261211-frontend',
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
    nativeXlsx: native.xlsx,
    nativeInstanceProof: native.dependencyProof,
    runtimes: [
      {
        kind: 'editor',
        nativeName: native.dialog.name.text,
        codeSha256: sha(editorBuild.code),
        cssSha256: sha(editorBuild.css),
        cssFiles: editorBuild.cssFiles,
        dependencies: editorBuild.dependencies,
        sourceHashes: editorBuild.sourceHashes,
        metafileInputs: editorBuild.metafileInputs,
      },
      {
        kind: 'bulk',
        nativeName: native.bulk.name.text,
        codeSha256: sha(bulkBuild.code),
        cssSha256: sha(bulkBuild.css),
        cssFiles: bulkBuild.cssFiles,
        dependencies: bulkBuild.dependencies,
        sourceHashes: bulkBuild.sourceHashes,
        metafileInputs: bulkBuild.metafileInputs,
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
      onlyEditorAndBulkChanged: true,
      fullESMSyntax: true,
      allInsertedReferencesLexicallyResolved: bindings,
      inverseRestore: {
        pass: patched.restoredByteEqual,
        restoredSha256: patched.restoredSha256,
        expectedSha256: OLD.bwp,
      },
      unchangedSegments: patched.unchanged,
      htmlInverseRestore: true,
      listByteIdentical: true,
      mall486ByteIdentical: true,
      bothSalesBlocksByteIdentical: true,
      nativeSnapshotAndPiByteIdentical: true,
      customerStock008OutsideEdits: true,
      supplierSelectorPreserved: true,
      noCopiedIdentityNotificationQueryClientProvider: true,
      realReactQueryClientSmoke: smoke,
    },
  };

  save(newName, next);
  save('admin-index.html', nextHtml);
  save('frontend-manifest.json', manifest);
  save('frontend-editor-metafile.json', editorBuild.metafile);
  save('frontend-bulk-metafile.json', bulkBuild.metafile);
  save('provider-smoke.json', smoke);
  console.log(
    'INBOUND_EDITOR_CLARITY_FRONTEND_BUILD_PASS',
    JSON.stringify({
      newName,
      newBwpSha256: manifest.newBwpSha256,
      newHtmlSha256: manifest.newHtmlSha256,
      smokeCount: smoke.length,
      onlyEditorAndBulkChanged: true,
    }),
  );
}

mainGuard(import.meta.url, main);
