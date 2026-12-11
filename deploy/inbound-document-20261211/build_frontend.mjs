#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { HERE, OLD, METHODS, loadBaseline, gate, save, sha, parse, find, applyEdits, checkNewBindings, esmSyntax, ensureCssCode, mainGuard } from './common.mjs';
import { inspectNative } from './native_inspect.mjs';
import { LIST, EDITOR, inspectDependencies, compileUi } from './compile_ui.mjs';
import { smokeProvider } from './smoke_provider.mjs';
function location(native,node){return {name:node.name.text,start:node.getStart(native.ast),end:node.end,sha256:sha(node.getText(native.ast))};}
function wrapper(name,build,module,exportName,native,cssId) {
  return `function ${name}(props) {\nconst __id12_React = ${native.bridge.React};\nif (!${name}.__id12_Component) {\n${build.code}\n${name}.__id12_Component = ${module}.${exportName};\n}\n${ensureCssCode(build.css,'__id12_ensureCss',cssId)}\n__id12_ensureCss();\nreturn __id12_React.createElement(${name}.__id12_Component, props);\n}`;
}
export async function main() {
  const baseline=loadBaseline(OLD.bwpName,OLD.bwp,process.argv.includes('--inspect')?'/home/ubuntu/work/mall-compact-release/'+OLD.bwpName:undefined),html=loadBaseline('admin-index.html',OLD.html);
  const native=inspectNative(baseline.text),dependencies=[inspectDependencies(LIST,native),inspectDependencies(EDITOR,native)];
  const sourceHashes=[...new Set(dependencies.flatMap(d=>d.canonicalFiles))].map(file=>({file,sha256:sha(fs.readFileSync(file))}));
  const plan={status:'STRUCTURE_AND_BRIDGES_READY_AWAITING_CANONICAL_SOURCE_COMPLETION',oldBwpName:OLD.bwpName,oldBwpSha256:OLD.bwp,oldHtmlSha256:OLD.html,actualList:location(native,native.list),actualDialog:location(native,native.dialog),nativeBridges:native.bridge,nativeInstanceProof:native.dependencyProof,dependencies,sourceHashes,protectedNativeRegions:native.protected,strategy:'Only replace actual active ha list and __i2_Dialog function declarations. Full canonical factories with necessary private helpers; existing bulk go, snapshot/identity/notification/provider registries and every unrelated byte immutable.',gate:'Explicit --sources-ready AFTER parent confirms UI and backend final schema readiness',finalCommand:'node deploy/inbound-document-20261211/build_frontend.mjs --sources-ready',noFinalCompilation:true};
  if(process.argv.includes('--inspect')){fs.writeFileSync(path.join(HERE,'frontend-build-plan.json'),JSON.stringify(plan,null,2)+'\n');console.log(JSON.stringify(plan,null,2));return;}
  gate();
  const listBuild=await compileUi(LIST,native,'__id12_listModule'),editorBuild=await compileUi(EDITOR,native,'__id12_editorModule');
  const compiledSources=listBuild.code+'\n'+editorBuild.code;
  for(const method of METHODS)assert(compiledSources.includes('.'+method),'Canonical UI has not been connected to final API: '+method);
  assert(editorBuild.code.includes('salesOrderPicker')&&editorBuild.code.includes('supplier'),'Canonical supplier selector must be retained');
  const edits=[{start:native.list.getStart(native.ast),end:native.list.end,text:wrapper(native.list.name.text,listBuild,'__id12_listModule','default',native,'__id12_inbound_document_list_css'),label:'canonical-actual-inbound-list-only'}, {start:native.dialog.getStart(native.ast),end:native.dialog.end,text:wrapper(native.dialog.name.text,editorBuild,'__id12_editorModule','InboundOrderEditor',native,'__id12_inbound_document_editor_css'),label:'canonical-inbound-dialog-only'}];
  for(const edit of edits)esmSyntax(edit.text);
  for(const region of [...native.protected.sales,native.protected.mall])assert(edits.every(e=>e.end<=region.start||e.start>=region.end),'Forbidden overlap with current mall/sales region');
  const patched=applyEdits(baseline.text,edits),next=patched.output;esmSyntax(next);const bindings=checkNewBindings(next,edits);
  const salesPattern=/\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g;
  assert.deepEqual([...next.matchAll(salesPattern)].map(m=>m[0]),[...baseline.text.matchAll(salesPattern)].map(m=>m[0]),'Both business sales blocks must remain byte identical');
  const nextAst=parse(next),mall=find(nextAst,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='uI'&&n.getText(nextAst).includes('__or11_outboundModule'));assert.equal(mall.length,1);assert.equal(sha(mall[0].getText(nextAst)),native.protected.mall.sha256,'Current 486 mall function must be byte identical');
  // Exact unchanged-segment proof covers the native supplier selector, stock008,
  // buyer/scope, bulk and snapshot/notification providers without ambiguous names.
  for(const node of [native.bulk,native.snapshot,native.pi]) {
    const start=node.getStart(native.ast),end=node.end;assert(edits.every(e=>e.end<=start||e.start>=end),'Forbidden overlap with native bulk/identity/notification bridge');
    const shift=edits.filter(e=>e.end<=start).reduce((sum,e)=>sum+e.text.length-(e.end-e.start),0);
    assert.equal(next.slice(start+shift,end+shift),baseline.text.slice(start,end),'Existing native bulk/snapshot bytes changed');
  }
  const smoke=[await smokeProvider(listBuild,native,'list'),await smokeProvider(editorBuild,native,'editor')];
  const newName='BusinessWorkbenchPage-inbound-document-20261211-'+sha(next).slice(0,24)+'.js',oldUrl='/assets/'+OLD.bwpName,newUrl='/assets/'+newName,count=html.text.split(oldUrl).length-1;assert(count>0,'Formal HTML must reference 486 asset');
  assert(!html.text.includes(newUrl));const nextHtml=html.text.split(oldUrl).join(newUrl);assert.equal(nextHtml.split(newUrl).join(oldUrl),html.text,'HTML only replaces exact BWP asset URL');
  for(const r of [...listBuild.sourceHashes,...editorBuild.sourceHashes])assert.equal(sha(fs.readFileSync(r.file)),r.sha256,'Source changed between compile and final proof: '+r.file);
  assert.equal(sha(fs.readFileSync(baseline.file)),OLD.bwp);assert.equal(sha(fs.readFileSync(html.file)),OLD.html);
  const manifest={scope:'inbound-document-20261211-frontend',builtAtUtc:new Date().toISOString(),oldBwpName:OLD.bwpName,oldBwpSha256:OLD.bwp,newBwpName:newName,newBwpSha256:sha(next),oldHtmlSha256:OLD.html,newHtmlSha256:sha(nextHtml),replacedHtmlReferences:count,oldFrontSha256:OLD.front,oldAdminSha256:OLD.admin,frontAdminArtifacts:'backend-manifest.json owns runtime+gateway+newFront/newAdmin hashes',nativeBridges:native.bridge,nativeInstanceProof:native.dependencyProof,runtimes:[{kind:'list',nativeName:native.list.name.text,codeSha256:sha(listBuild.code),cssSha256:sha(listBuild.css),cssFiles:listBuild.cssFiles,dependencies:listBuild.dependencies,sourceHashes:listBuild.sourceHashes,metafileInputs:listBuild.metafileInputs},{kind:'dialog',nativeName:native.dialog.name.text,codeSha256:sha(editorBuild.code),cssSha256:sha(editorBuild.css),cssFiles:editorBuild.cssFiles,dependencies:editorBuild.dependencies,sourceHashes:editorBuild.sourceHashes,metafileInputs:editorBuild.metafileInputs}],patchRecords:edits.map(e=>({label:e.label,oldStart:e.start,oldEnd:e.end,newStart:e.newStart,newEnd:e.newEnd,oldSha256:sha(e.oldText),newSha256:sha(e.text)})),proofs:{onlyActualListAndDialogChanged:true,fullESMSyntax:true,allInsertedReferencesLexicallyResolved:bindings,inverseRestore:{pass:patched.restoredByteEqual,restoredSha256:patched.restoredSha256,expectedSha256:OLD.bwp},unchangedSegments:patched.unchanged,htmlInverseRestore:true,mall486ByteIdentical:true,bothSalesBlocksByteIdentical:true,allOutsidePurchasePositionsByteIdentical:true,nativeBulkSnapshotAndPiByteIdentical:true,customerStock008OutsideEdits:true,supplierSelectorPreserved:true,noCopiedIdentityNotificationQueryClientProvider:true,realReactQueryClientSmoke:smoke},notValidated:['Browser login/session','Interactive/visual UI acceptance','Production API/database writes','SSH/deployment']};
  save(newName,next);save('admin-index.html',nextHtml);save('frontend-manifest.json',manifest);save('frontend-list-metafile.json',listBuild.metafile);save('frontend-editor-metafile.json',editorBuild.metafile);save('provider-smoke.json',smoke);
  console.log('INBOUND_DOCUMENT_FRONTEND_BUILD_PASS',JSON.stringify({newName,newBwpSha256:manifest.newBwpSha256,newHtmlSha256:manifest.newHtmlSha256,smoke,onlyActualListAndDialog:true}));
}
mainGuard(import.meta.url,main);
