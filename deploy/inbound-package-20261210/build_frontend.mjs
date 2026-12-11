#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import esbuild from 'esbuild';
import { patchNative } from './patch_native.mjs';
// Ordinary rebuilds must include the current sales/Outbound fixes and use the
// verified formal baseline. The old 269 procurement reconstruction is archival.
if (!process.argv.includes('--replay-archived-baseline')) {
 const { main } = await import('../orders-reliability-20261211/build_frontend.mjs');
 await main();
 process.exit(0);
}
const live=process.env.LIVE_BASELINE_DIR||'/home/ubuntu/work/live',out=process.env.RELEASE_OUT_DIR||'/home/ubuntu/work/package-release';
const oldName='BusinessWorkbenchPage-inbound-supplier-20261210-269237a7e9073260ee531ad2.js';
const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
fs.mkdirSync(out,{recursive:true});
const base=fs.readFileSync(path.join(live,oldName),'utf8');
const next=patchNative(base);
new vm.SourceTextModule(next);esbuild.transformSync(next,{loader:'js',format:'esm',target:'esnext'});
const newName='BusinessWorkbenchPage-inbound-package-20261210-'+sha(next).slice(0,24)+'.js';
const html=fs.readFileSync(path.join(live,'admin-index.html'),'utf8');
const count=html.split(oldName).length-1;
assert(count>0,'Live HTML does not reference active BWP');
const newHtml=html.replaceAll(oldName,newName);
assert(next.includes('整批打包价')&&next.includes('整单打包价')&&next.includes('updatePackageTotal'),'Required package pricing controls or revision route missing');
assert(next.includes('__sv2_customer_ellipsis')&&next.includes('__i2_readUrlSlipNo'),'Existing sales layout or inbound navigation was lost');
fs.writeFileSync(path.join(out,newName),next);
fs.writeFileSync(path.join(out,'admin-index.html'),newHtml);
const manifest={oldBwpName:oldName,oldBwpSha256:sha(base),newBwpName:newName,newBwpSha256:sha(next),oldHtmlSha256:sha(html),newHtmlSha256:sha(newHtml),replacedHtmlReferences:count,nativePatchRecords:patchNative.lastRecords};
fs.writeFileSync(path.join(out,'frontend-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('FRONTEND_BUILD_FULL_PARSE_PASS',newName,'references',count,'patches',patchNative.lastRecords.length);
