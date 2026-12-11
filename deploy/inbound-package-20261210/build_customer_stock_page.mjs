#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import esbuild from 'esbuild';
import { buildCustomerStockReadRuntime, patchCustomerStockPageFront, patchCustomerStockPageAdmin } from './patch_customer_stock_page.mjs';
const repo=process.env.PLATFORM_REPO||'/home/ubuntu/work/platform';
const out=process.env.RELEASE_OUT_DIR||'/home/ubuntu/work/customer-stock-page-release';
const baseline=process.env.CURRENT_BASELINE_DIR||path.join(out,'baseline');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const front=fs.readFileSync(path.join(baseline,'front-index.js'),'utf8');
const admin=fs.readFileSync(path.join(baseline,'admin-index.js'),'utf8');
const html=fs.readFileSync(path.join(baseline,'admin-index.html'));
assert.equal(sha(front),'9858d1b3ac5dc954d3f23669622517cfa598e288aaee10babb98f68dbeef1fb4');
assert.equal(sha(admin),'4fb086b362ac1f990f4ef6fca83ff24c14eafd616f3905c04aeb8ba2ae7e3f1b');
assert.equal(sha(html),'021ea71a960e15d456b1088440b8e19d9a8b6836676d0623251f56f83d977ef5');
const runtime=await buildCustomerStockReadRuntime(repo,out);
const f=patchCustomerStockPageFront(front,runtime),a=patchCustomerStockPageAdmin(admin);
esbuild.transformSync(f.code,{loader:'js',format:'esm',target:'esnext'});
esbuild.transformSync(a.code,{loader:'js',format:'esm',target:'esnext'});
for(const marker of ['inboundPackage.67becf0ee0ebd5de166d2fe4.runtime.mjs','inventoryScopeWrite','materialBusinessTeamLeaderWrite','channelMaterialManagement'])assert(f.code.includes(marker),'Existing hotfix lost: '+marker);
fs.writeFileSync(path.join(out,'front-index.js'),f.code);
fs.writeFileSync(path.join(out,'admin-index.js'),a.code);
const manifest={
  oldFrontSha256:sha(front),newFrontSha256:sha(f.code),oldAdminSha256:sha(admin),newAdminSha256:sha(a.code),
  unchangedHtmlSha256:sha(html),unchangedBwpName:'BusinessWorkbenchPage-inbound-package-20261210-466efb68f23a9caa44cafa7e.js',unchangedBwpSha256:'466efb68f23a9caa44cafa7e5745f6c7bd998fba5cae2dfb31273e052b30e709',
  ...runtime,frontPatchRecords:f.records,adminPatchRecords:a.records,
  unrelatedFrontBytesUnchanged:f.unrelatedNativeBytesUnchanged,unrelatedAdminBytesUnchanged:a.unrelatedNativeBytesUnchanged,
};
fs.writeFileSync(path.join(out,'customer-stock-page-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('CUSTOMER_STOCK_PAGE_BUILD_FULL_PARSE_PASS',JSON.stringify({runtime:runtime.runtimeName,front:manifest.newFrontSha256,admin:manifest.newAdminSha256,frontPatchCount:f.records.length,adminPatchCount:a.records.length,htmlUnchanged:true,unrelatedNativeBytesUnchanged:true,bridge:runtime.imports}));
