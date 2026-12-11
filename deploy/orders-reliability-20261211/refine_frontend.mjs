#!/usr/bin/env node
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';import vm from 'node:vm';import {execFileSync} from 'node:child_process';
const stage=process.argv[2]||'/home/ubuntu/work/orders-reliability-release',apply=process.argv.includes('--apply'),read=n=>fs.readFileSync(path.join(stage,n)),sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const old=JSON.parse(read('frontend-manifest-initial.json')),next=JSON.parse(read('frontend-manifest.json')),backend=JSON.parse(read('backend-manifest.json'));
const oldJs=read(old.newBwpName).toString(),newJs=read(next.newBwpName).toString(),newHtml=read('admin-index.html').toString(),pattern=/\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g;
assert.equal(sha(oldJs),old.newBwpSha256);assert.equal(sha(newJs),next.newBwpSha256);assert.equal(sha(newHtml),next.newHtmlSha256);
const blocks=[...oldJs.matchAll(pattern)];assert.equal(blocks.length,2);let index=0;const restored=newJs.replace(pattern,()=>blocks[index++][0]);assert.equal(index,2);assert.equal(restored,oldJs,'Only the two sales blocks may change in this refinement');
const oldHtml=newHtml.split('/assets/'+next.newBwpName).join('/assets/'+old.newBwpName);assert.equal(sha(oldHtml),old.newHtmlSha256,'HTML differs only in current BWP reference');new vm.SourceTextModule(newJs);
assert(!newJs.includes('；提成'), 'Saved-change commission display still present');console.log('FRONTEND_REFINEMENT_TWO_SALES_BLOCKS_ONLY_PROOF_PASS');
if(apply){
 const ops='/opt/ops/orders-reliability-20261211',front='/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front',admin='/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin',pub='/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public',htmlFile=pub+'/index.html';
 function check(htmlSha){for(const[file,wanted]of[[front+'/dist/index.js',backend.newFrontSha256],[admin+'/dist/index.js',backend.unchangedAdminSha256],[htmlFile,htmlSha],[pub+'/assets/'+old.newBwpName,old.newBwpSha256]])assert.equal(sha(fs.readFileSync(file)),wanted,'Live conflict '+file);}
 check(old.newHtmlSha256);assert.equal(fs.readFileSync(htmlFile,'utf8'),oldHtml);
 const destination=pub+'/assets/'+next.newBwpName;if(fs.existsSync(destination))assert.equal(sha(fs.readFileSync(destination)),next.newBwpSha256);else{fs.copyFileSync(path.join(stage,next.newBwpName),destination+'.tmp');fs.chmodSync(destination+'.tmp',0o644);fs.renameSync(destination+'.tmp',destination);}
 const backup=ops+'/backup-frontend-'+new Date().toISOString().replace(/[^0-9]/g,'');fs.mkdirSync(backup);fs.copyFileSync(htmlFile,backup+'/admin-index.html');
 fs.writeFileSync(ops+'/rollback-frontend.sh',`#!/usr/bin/env bash\nset -euo pipefail\nexec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock\nflock -n 9\ninstall -m 644 ${backup}/admin-index.html ${htmlFile}.refinement-rollback.tmp\nmv -f ${htmlFile}.refinement-rollback.tmp ${htmlFile}\n`,{mode:0o700});
 let installed=false;try{
  check(old.newHtmlSha256);fs.copyFileSync(path.join(stage,'admin-index.html'),htmlFile+'.refinement.tmp');fs.chmodSync(htmlFile+'.refinement.tmp',0o644);fs.renameSync(htmlFile+'.refinement.tmp',htmlFile);installed=true;check(next.newHtmlSha256);
  for(const[url,target,label]of[['https://admin.51dianzi.com/',ops+'/public-refined-index.html','ADMIN'],['https://admin.51dianzi.com/assets/'+next.newBwpName,ops+'/public-refined-bwp.js','BWP']])console.log(execFileSync('curl',['--retry','3','--retry-all-errors','--max-time','30','-fsS','-o',target,'-w',label+'_HTTP=%{http_code}',url],{encoding:'utf8'}));
  assert(fs.readFileSync(ops+'/public-refined-index.html','utf8').includes(next.newBwpName));assert.equal(sha(fs.readFileSync(ops+'/public-refined-bwp.js')),next.newBwpSha256);
  const processes=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).filter(p=>['dianzi51','dianzi51-admin'].includes(p.name));assert.equal(processes.length,6);assert(processes.every(p=>p.pm2_env.status==='online'));
  console.log(execFileSync('sha256sum',['-c',ops+'/preserved-runtime.sha256'],{encoding:'utf8'}));check(next.newHtmlSha256);
  fs.writeFileSync(ops+'/frontend-refinement-proof.json',JSON.stringify({oldBwpName:old.newBwpName,oldBwpSha256:old.newBwpSha256,newBwpName:next.newBwpName,newBwpSha256:next.newBwpSha256,oldHtmlSha256:old.newHtmlSha256,newHtmlSha256:next.newHtmlSha256,onlyTwoSalesBlocksChanged:true,backendUnchanged:true,sixProcessesOnline:true,backup},null,2)+'\n');console.log('FRONTEND_REFINEMENT_DEPLOY_SUCCESS');
 }catch(error){if(installed){fs.copyFileSync(backup+'/admin-index.html',htmlFile+'.refinement-rollback.tmp');fs.renameSync(htmlFile+'.refinement-rollback.tmp',htmlFile);console.error('FRONTEND_REFINEMENT_ROLLED_BACK');}throw error;}
}
