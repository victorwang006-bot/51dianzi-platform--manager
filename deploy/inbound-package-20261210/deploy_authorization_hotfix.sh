#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/business-authorization-hotfix-20261210
STAGE=$OPS/stage
BACKUP=$OPS/backup
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
mkdir -p "$BACKUP"
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }
check_baseline() {
 node --input-type=module - "$STAGE" "$FRONT" "$ADMIN" "$PUBLIC" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';
const [s,f,a,p]=process.argv.slice(2),b=JSON.parse(fs.readFileSync(s+'/expected-current.json'));
const hash=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex');
for(const [file,want]of[[f+'/dist/index.js',b.front],[a+'/dist/index.js',b.admin],[p+'/index.html',b.html]])if(hash(file)!==want)throw Error('CONCURRENT_RELEASE_ABORT '+file);
console.log('CURRENT_RELEASE_HASHES_MATCH');
JS
}
check_baseline
node --experimental-vm-modules --input-type=module - "$STAGE" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import vm from 'node:vm';
const s=process.argv[2],m=JSON.parse(fs.readFileSync(s+'/backend-manifest.json'));
for(const [file,want]of[['front-index.js',m.newIndexSha256],['admin-backend-index.js',m.newAdminIndexSha256],[m.runtimeName,m.runtimeSha256]]){
 const code=fs.readFileSync(s+'/'+file);if(crypto.createHash('sha256').update(code).digest('hex')!==want)throw Error('STAGED_HASH_MISMATCH '+file);new vm.SourceTextModule(code.toString());
}
console.log('HOTFIX_STAGE_HASHES_AND_ESM_VALID');
JS
cp -p "$FRONT/dist/index.js" "$BACKUP/front-index.js"
cp -p "$ADMIN/dist/index.js" "$BACKUP/admin-backend-index.js"
cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/business-authorization-hotfix-20261210
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
for pair in "$OPS/backup/front-index.js:$FRONT/dist/index.js" "$OPS/backup/admin-backend-index.js:$ADMIN/dist/index.js"; do
 src=${pair%%:*}; dst=${pair#*:}; install -m 644 "$src" "$dst.authorization-rollback.tmp"; mv -f "$dst.authorization-rollback.tmp" "$dst"
done
pm2 reload dianzi51
pm2 reload dianzi51-admin
printf 'AUTHORIZATION_HOTFIX_ROLLBACK_COMPLETE\n'
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
on_error(){ rc=$?; trap - ERR; if [ "$INSTALLED" = 1 ]; then echo HOTFIX_FAILED_RESTORING_BACKUP; "$OPS/rollback.sh" || true; fi; exit "$rc"; }
trap on_error ERR
RUNTIME=$(node -e "console.log(require('$STAGE/backend-manifest.json').runtimeName)")
install -m 644 "$STAGE/$RUNTIME" "$FRONT/runtime/$RUNTIME"
cmp -s "$FRONT/runtime/officialTechnicalReader.c86e5c6950b35c98ac3ed13728f130f5781c5fd1b6c76b9817ad90cb35b9663b.worker.mjs" "$FRONT/dist/officialTechnicalReader.worker.mjs"
node "$STAGE/diagnose_startup.mjs"
# Exact original account/binding/scope and native BFF, not a fabricated browser login.
node "$STAGE/diagnose_navigation.cjs" "$STAGE/admin-backend-index.js" | tee "$OPS/navigation-candidate-check.log"
check_baseline
INSTALLED=1
install -m 644 "$STAGE/front-index.js" "$FRONT/dist/index.js.authorization-hotfix.tmp"
mv -f "$FRONT/dist/index.js.authorization-hotfix.tmp" "$FRONT/dist/index.js"
install -m 644 "$STAGE/admin-backend-index.js" "$ADMIN/dist/index.js.authorization-hotfix.tmp"
mv -f "$ADMIN/dist/index.js.authorization-hotfix.tmp" "$ADMIN/dist/index.js"
pm2 reload dianzi51
pm2 reload dianzi51-admin
curl --retry 5 --retry-all-errors --retry-delay 2 --max-time 20 -A 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36' -fsS -o "$OPS/front-auth-health.json" -w 'FRONT_API_HTTP=%{http_code}\n' https://51dianzi.com/api/trpc/auth.me
node -e "const r=require('$OPS/front-auth-health.json');if(!r.result||r.error)throw Error('FRONT_API_HEALTH_FAILED')"
node "$STAGE/diagnose_navigation.cjs" | tee "$OPS/navigation-live-check.log"
node "$STAGE/diagnose-business-context-compatible.cjs" --business-reads | tee "$OPS/business-read-live-check.log"
node --input-type=module <<'JS'
for(const [origin,path]of[['https://51dianzi.com','/api/trpc/inbound.updatePackageTotal'],['https://admin.51dianzi.com','/api/business-trpc/inbound.updatePackageTotal']]){
 const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','Origin':origin,'Referer':origin+'/','Sec-Fetch-Site':'same-origin','x-business-merchant-id':'51','User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'},body:JSON.stringify({json:{}}),signal:AbortSignal.timeout(20000)});
 if(![401,403].includes(r.status))throw Error('ANONYMOUS_ROUTE_HEALTH_FAILED '+path+' '+r.status);console.log('ANONYMOUS_PACKAGE_ROUTE_REJECTED',path,r.status);
}
JS
node --input-type=module - "$STAGE" "$FRONT" "$ADMIN" "$PUBLIC" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import{execFileSync}from'node:child_process';
const[s,f,a,p]=process.argv.slice(2),m=JSON.parse(fs.readFileSync(s+'/backend-manifest.json')),b=JSON.parse(fs.readFileSync(s+'/expected-current.json')),h=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex');
for(const[file,want]of[[f+'/dist/index.js',m.newIndexSha256],[a+'/dist/index.js',m.newAdminIndexSha256],[f+'/runtime/'+m.runtimeName,m.runtimeSha256],[p+'/index.html',b.html]])if(h(file)!==want)throw Error('LIVE_HASH_MISMATCH '+file);
const ps=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).filter(x=>['dianzi51','dianzi51-admin'].includes(x.name));
if(ps.length!==6||ps.some(x=>x.pm2_env.status!=='online'))throw Error('APP_PROCESS_NOT_ONLINE');
console.log('HOTFIX_HASHES_MATCH_SIX_PROCESSES_ONLINE_FRONTEND_UNCHANGED');
JS
trap - ERR
printf 'AUTHORIZATION_HOTFIX_DEPLOY_SUCCESS\n'
