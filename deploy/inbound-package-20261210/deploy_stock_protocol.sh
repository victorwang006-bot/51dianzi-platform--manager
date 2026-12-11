#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/customer-stock-protocol-20261211
STAGE=$OPS/stage
BACKUP=$OPS/backup
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
mkdir -p "$BACKUP"
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }
check_baseline(){
 node --input-type=module - "$STAGE" "$FRONT" "$ADMIN" "$PUBLIC" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';
const[s,f,a,p]=process.argv.slice(2),m=JSON.parse(fs.readFileSync(s+'/stock-protocol-manifest.json')),b=JSON.parse(fs.readFileSync(s+'/expected-current.json')),h=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex');
for(const[file,want]of[[f+'/dist/index.js',m.oldFrontSha256],[a+'/dist/index.js',b.admin],[p+'/index.html',b.html]])if(h(file)!==want)throw Error('CONCURRENT_RELEASE_ABORT '+file);console.log('STOCK_CURRENT_BASELINES_MATCH');
JS
}
check_baseline
node --experimental-vm-modules --input-type=module - "$STAGE" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import vm from 'node:vm';
const s=process.argv[2],m=JSON.parse(fs.readFileSync(s+'/stock-protocol-manifest.json')),c=fs.readFileSync(s+'/front-index.js');
if(crypto.createHash('sha256').update(c).digest('hex')!==m.newFrontSha256)throw Error('STAGED_FRONT_HASH_MISMATCH');new vm.SourceTextModule(c.toString());console.log('STOCK_STAGE_ESM_AND_HASH_VALID');
JS
cmp -s "$FRONT/runtime/officialTechnicalReader.c86e5c6950b35c98ac3ed13728f130f5781c5fd1b6c76b9817ad90cb35b9663b.worker.mjs" "$FRONT/dist/officialTechnicalReader.worker.mjs"
node "$STAGE/diagnose_stock_stage.cjs" "$STAGE" | tee "$OPS/isolated-read-check.log"
check_baseline
cp -p "$FRONT/dist/index.js" "$BACKUP/front-index.js"
cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
install -m 644 /opt/ops/customer-stock-protocol-20261211/backup/front-index.js "$FRONT/dist/index.js.stock-rollback.tmp"
mv -f "$FRONT/dist/index.js.stock-rollback.tmp" "$FRONT/dist/index.js"
pm2 reload dianzi51
printf 'STOCK_PROTOCOL_ROLLBACK_COMPLETE\n'
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
on_error(){ rc=$?;trap - ERR;if [ "$INSTALLED" = 1 ];then echo STOCK_DEPLOY_FAILED_RESTORING_BACKUP;"$OPS/rollback.sh" || true;fi;exit "$rc"; }
trap on_error ERR
INSTALLED=1
install -m 644 "$STAGE/front-index.js" "$FRONT/dist/index.js.stock-protocol.tmp"
mv -f "$FRONT/dist/index.js.stock-protocol.tmp" "$FRONT/dist/index.js"
pm2 reload dianzi51
curl --retry 5 --retry-all-errors --retry-delay 2 --max-time 20 -A 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36' -fsS -o "$OPS/front-auth-health.json" -w 'FRONT_API_HTTP=%{http_code}\n' https://51dianzi.com/api/trpc/auth.me
node -e "const r=require('$OPS/front-auth-health.json');if(!r.result||r.error)throw Error('FRONT_API_HEALTH_FAILED')"
node "$STAGE/diagnose-customer-stock.cjs" | tee "$OPS/customer-stock-live-check.log"
node /opt/ops/business-authorization-hotfix-20261210/stage/diagnose_navigation.cjs | tee "$OPS/navigation-live-check.log"
node /opt/ops/business-authorization-hotfix-20261210/stage/diagnose-business-context-compatible.cjs --business-reads | tee "$OPS/sales-personal-live-check.log"
node --input-type=module - "$STAGE" "$FRONT" "$ADMIN" "$PUBLIC" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import{execFileSync}from'node:child_process';
const[s,f,a,p]=process.argv.slice(2),m=JSON.parse(fs.readFileSync(s+'/stock-protocol-manifest.json')),b=JSON.parse(fs.readFileSync(s+'/expected-current.json')),h=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex');
for(const[file,want]of[[f+'/dist/index.js',m.newFrontSha256],[a+'/dist/index.js',b.admin],[p+'/index.html',b.html]])if(h(file)!==want)throw Error('LIVE_HASH_MISMATCH '+file);
const ps=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).filter(x=>['dianzi51','dianzi51-admin'].includes(x.name));if(ps.length!==6||ps.some(x=>x.pm2_env.status!=='online'))throw Error('APP_PROCESS_NOT_ONLINE');
console.log('STOCK_FRONT_HASH_MATCH_SIX_PROCESSES_ONLINE_ADMIN_AND_CUSTOMER_UI_UNCHANGED');
for(const [origin,route]of[['https://51dianzi.com','/api/trpc/inbound.updatePackageTotal'],['https://admin.51dianzi.com','/api/business-trpc/inbound.updatePackageTotal']]){
 const r=await fetch(origin+route,{method:'POST',headers:{'Content-Type':'application/json','Origin':origin,'Referer':origin+'/','Sec-Fetch-Site':'same-origin','x-business-merchant-id':'51','User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'},body:JSON.stringify({json:{}}),signal:AbortSignal.timeout(20000)});if(![401,403].includes(r.status))throw Error('ANONYMOUS_ROUTE_HEALTH_FAILED '+route+' '+r.status);console.log('ANONYMOUS_ROUTE_REJECTED',route,r.status);
}
JS
trap - ERR
printf 'CUSTOMER_STOCK_PROTOCOL_DEPLOY_SUCCESS\n'
