import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const stage=process.argv[2];
const publicDir='/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public';
assert(stage&&path.isAbsolute(stage));
const sha=x=>createHash('sha256').update(x).digest('hex');
const manifest=JSON.parse(fs.readFileSync(path.join(stage,'manifest.json')));
const patches=JSON.parse(fs.readFileSync(path.join(stage,'patches.json')));
assert.equal(manifest.scope,'inbound-payment-actions-20261214');
assert.equal(patches.length,1);
const baseline=fs.readFileSync(path.join(publicDir,manifest.oldUrl.replace(/^\//,'')),'utf8');
assert.equal(sha(baseline),manifest.oldAssetSha256);
assert.equal(sha(fs.readFileSync(path.join(publicDir,'index.html'))),manifest.oldHtmlSha256);
let candidate=baseline;
for(const patch of [...patches].sort((a,b)=>b.start-a.start)){
  assert(Number.isInteger(patch.start)&&Number.isInteger(patch.end)&&patch.start>=0&&patch.end<=baseline.length);
  assert.equal(sha(baseline.slice(patch.start,patch.end)),patch.oldSha256);
  assert.equal(patch.oldSha256,manifest.patches[0].oldSha256);
  assert.equal(sha(patch.text),manifest.patches[0].newSha256);
  candidate=candidate.slice(0,patch.start)+patch.text+candidate.slice(patch.end);
}
assert.equal(sha(candidate),manifest.newAssetSha256,'Candidate reconstructed from exact UTF-16 offsets must match sandbox');
assert.equal(sha(fs.readFileSync(path.join(stage,'index.html'))),manifest.newHtmlSha256);
fs.writeFileSync(path.join(stage,'workbench.js'),candidate,{mode:0o600});
console.log('INBOUND_PAYMENT_ACTIONS_STAGE_RECONSTRUCTED',sha(candidate));
