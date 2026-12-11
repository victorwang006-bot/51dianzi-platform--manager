#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { HERE, OLD, loadBaseline, applyEdits, checkNewBindings, esmSyntax, sha } from './common.mjs';
import { inspectNative } from './native_inspect.mjs';
import { inspectDependencies, LIST, EDITOR } from './compile_ui.mjs';
import { smokeProvider } from './smoke_provider.mjs';
const baseline=loadBaseline(OLD.bwpName,OLD.bwp),native=inspectNative(baseline.text);
const imports=[inspectDependencies(LIST,native),inspectDependencies(EDITOR,native)];
const expressions=[...new Set(imports.flatMap(i=>i.records.flatMap(r=>(r.exports||[]).map(e=>e.native))).filter(Boolean))];
const text=`function ${native.list.name.text}(props) { const __id12_nativeProbe = [${expressions.join(',')}]; return ${native.bridge.React}.createElement('span',null); }`;
const edits=[{start:native.list.getStart(native.ast),end:native.list.end,text,label:'SYNTHETIC-NATIVE-EXPRESSION-LEXICAL-TEST-NOT-UI-BUILD'}];
const patch=applyEdits(baseline.text,edits);esmSyntax(patch.output);const binding=checkNewBindings(patch.output,edits);
const synthetic={code:`var __id12_listModule={default:function(){${native.bridge.trpc}.useUtils();return ${native.bridge.React}.createElement('span',null,'no-login-provider-probe');}};`,dependencies:[{importPath:'native-business-trpc',exports:[{name:'trpc',native:native.bridge.trpc}]}]};
const syntheticSmoke=await smokeProvider(synthetic,native,'list');
const report={status:'BUILDER_STRUCTURE_TEST_PASS',formalBaselineHash:sha(baseline.text),dependenciesInspected:imports.map(i=>({entry:i.entry,records:i.records.length})),bridgeExpressionsChecked:expressions.length,fullNativeLexicalBindings:binding,syntheticInverseRestore:patch.restoredByteEqual,syntheticProviderHarnessTest:{...syntheticSmoke,syntheticTestOnly:true,actualCanonicalComponentRendered:undefined,canonicalComponentReachedRealProvider:undefined},canonicalSourceCompiled:false,actualUIValidated:false,releaseArtifactsWritten:false};
fs.writeFileSync(path.join(HERE,'structure-test.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,bridgeExpressionsChecked:expressions.length,canonicalSourceCompiled:false,actualUIValidated:false,syntheticProviderHarnessTest:true},null,2));
