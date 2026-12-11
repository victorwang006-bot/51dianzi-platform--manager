#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/inbound-package-complete-20261210
STAGE=$OPS/stage
BACKUP=$OPS/backup
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
ADMIN_BACK=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
ADMIN_PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
mkdir -p "$BACKUP"
exec 9>"$OPS/deploy.lock"
flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }
node --experimental-vm-modules --input-type=module - "$STAGE" "$FRONT" "$ADMIN_BACK" "$ADMIN_PUBLIC" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import path from 'node:path';import vm from 'node:vm';
const [stage,front,admin,pub]=process.argv.slice(2),b=JSON.parse(fs.readFileSync(path.join(stage,'backend-manifest.json'))),f=JSON.parse(fs.readFileSync(path.join(stage,'frontend-manifest.json')));
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
for(const[p,expected]of[[path.join(front,'dist/index.js'),b.oldIndexSha256],[path.join(admin,'dist/index.js'),b.oldAdminIndexSha256],[path.join(pub,'index.html'),f.oldHtmlSha256],[path.join(pub,'assets',f.oldBwpName),f.oldBwpSha256]])if(hash(p)!==expected)throw Error('CONCURRENT_RELEASE_ABORT '+p);
for(const[name,expected]of[['front-index.js',b.newIndexSha256],['admin-backend-index.js',b.newAdminIndexSha256],[b.runtimeName,b.runtimeSha256],[f.newBwpName,f.newBwpSha256],['admin-index.html',f.newHtmlSha256]]){const p=path.join(stage,name);if(hash(p)!==expected)throw Error('STAGED_HASH_MISMATCH '+name);if(name.endsWith('.js')||name.endsWith('.mjs'))new vm.SourceTextModule(fs.readFileSync(p,'utf8'));}
if(b.customerStockPage){const c=b.customerStockPage,p=path.join(stage,c.runtimeName);if(hash(p)!==c.runtimeSha256)throw Error('CUSTOMER_STOCK_RUNTIME_HASH_MISMATCH');new vm.SourceTextModule(fs.readFileSync(p,'utf8'));}
console.log('LIVE_BASELINES_AND_ALL_STAGED_HASHES_MATCH');
JS
cp -p "$FRONT/dist/index.js" "$BACKUP/front-index.js"
cp -p "$ADMIN_BACK/dist/index.js" "$BACKUP/admin-backend-index.js"
cp -p "$ADMIN_PUBLIC/index.html" "$BACKUP/admin-index.html"
cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/inbound-package-complete-20261210
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
ADMIN_BACK=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
ADMIN_PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
for pair in "$OPS/backup/front-index.js:$FRONT/dist/index.js" "$OPS/backup/admin-backend-index.js:$ADMIN_BACK/dist/index.js" "$OPS/backup/admin-index.html:$ADMIN_PUBLIC/index.html"; do
 src=${pair%%:*}; dst=${pair#*:}; install -m 644 "$src" "$dst.rollback.tmp"; mv -f "$dst.rollback.tmp" "$dst"
done
pm2 reload dianzi51
pm2 reload dianzi51-admin
printf 'ROLLBACK_COMPLETE\n'
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
rollback_error(){ rc=$?; trap - ERR; if [ "$INSTALLED" = 1 ]; then echo DEPLOY_FAILED_RESTORING_BACKUP; "$OPS/rollback.sh" || true; fi; exit "$rc"; }
trap rollback_error ERR
RUNTIME=$(node -e "console.log(require('$STAGE/backend-manifest.json').runtimeName)")
BWP=$(node -e "console.log(require('$STAGE/frontend-manifest.json').newBwpName)")
mkdir -p "$FRONT/runtime"
install -m 644 "$STAGE/$RUNTIME" "$FRONT/runtime/$RUNTIME"
CUSTOMER_RUNTIME=$(node -e "console.log(require('$STAGE/backend-manifest.json').customerStockPage?.runtimeName||'')")
if [ -n "$CUSTOMER_RUNTIME" ]; then install -m 644 "$STAGE/$CUSTOMER_RUNTIME" "$FRONT/runtime/$CUSTOMER_RUNTIME"; fi
install -m 644 "$STAGE/$BWP" "$ADMIN_PUBLIC/assets/$BWP"
# The December 10 full-build omitted the reader's default file. Preserve the
# matching immutable worker and make rollback builds restartable as well.
WORKER_SOURCE="$FRONT/runtime/officialTechnicalReader.c86e5c6950b35c98ac3ed13728f130f5781c5fd1b6c76b9817ad90cb35b9663b.worker.mjs"
if [ ! -e "$FRONT/dist/officialTechnicalReader.worker.mjs" ]; then
 install -m 644 "$WORKER_SOURCE" "$FRONT/dist/officialTechnicalReader.worker.mjs"
fi
cmp -s "$WORKER_SOURCE" "$FRONT/dist/officialTechnicalReader.worker.mjs"
node "$STAGE/diagnose_startup.mjs"
# Re-check baselines at the last possible point before replacing any active entry.
node --input-type=module - "$STAGE" "$FRONT" "$ADMIN_BACK" "$ADMIN_PUBLIC" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import path from 'node:path';
const[s,front,admin,pub]=process.argv.slice(2),b=JSON.parse(fs.readFileSync(path.join(s,'backend-manifest.json'))),f=JSON.parse(fs.readFileSync(path.join(s,'frontend-manifest.json'))),h=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
for(const[p,x]of[[front+'/dist/index.js',b.oldIndexSha256],[admin+'/dist/index.js',b.oldAdminIndexSha256],[pub+'/index.html',f.oldHtmlSha256]])if(h(p)!==x)throw Error('CONCURRENT_RELEASE_ABORT '+p);
JS
INSTALLED=1
install -m 644 "$STAGE/front-index.js" "$FRONT/dist/index.js.package.tmp"
mv -f "$FRONT/dist/index.js.package.tmp" "$FRONT/dist/index.js"
install -m 644 "$STAGE/admin-backend-index.js" "$ADMIN_BACK/dist/index.js.package.tmp"
mv -f "$ADMIN_BACK/dist/index.js.package.tmp" "$ADMIN_BACK/dist/index.js"
pm2 reload dianzi51
pm2 reload dianzi51-admin
curl --retry 5 --retry-all-errors --retry-delay 2 --max-time 20 -A 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36' -fsS -o "$OPS/front-auth-health.json" -w 'FRONT_API_HTTP=%{http_code}\n' https://51dianzi.com/api/trpc/auth.me
node -e "const r=require('$OPS/front-auth-health.json');if(!r.result||r.error)throw Error('FRONT_API_HEALTH_FAILED')"
node --input-type=module <<'JS'
for(const [origin,path] of [['https://51dianzi.com','/api/trpc/inbound.updatePackageTotal'],['https://admin.51dianzi.com','/api/business-trpc/inbound.updatePackageTotal']]){
 const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','Origin':origin,'Referer':origin+'/','Sec-Fetch-Site':'same-origin','x-business-merchant-id':'51','User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'},body:JSON.stringify({json:{}}),signal:AbortSignal.timeout(20000)});
 if(![401,403].includes(r.status))throw Error('ANONYMOUS_ROUTE_HEALTH_FAILED '+path+' '+r.status);
 console.log('ANONYMOUS_NEW_ROUTE_REJECTED',path,r.status);
}
JS
# Publish the user-facing frontend only after both backwards-compatible backends are ready.
install -m 644 "$STAGE/admin-index.html" "$ADMIN_PUBLIC/index.html.package.tmp"
mv -f "$ADMIN_PUBLIC/index.html.package.tmp" "$ADMIN_PUBLIC/index.html"
node --input-type=module - "$STAGE" "$FRONT" "$ADMIN_BACK" "$ADMIN_PUBLIC" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import path from 'node:path';import{execFileSync}from'node:child_process';
const[s,front,admin,pub]=process.argv.slice(2),b=JSON.parse(fs.readFileSync(path.join(s,'backend-manifest.json'))),f=JSON.parse(fs.readFileSync(path.join(s,'frontend-manifest.json'))),h=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
for(const[p,x]of[[front+'/dist/index.js',b.newIndexSha256],[admin+'/dist/index.js',b.newAdminIndexSha256],[pub+'/index.html',f.newHtmlSha256],[pub+'/assets/'+f.newBwpName,f.newBwpSha256],[front+'/runtime/'+b.runtimeName,b.runtimeSha256]])if(h(p)!==x)throw Error('LIVE_HASH_MISMATCH '+p);
if(b.customerStockPage&&h(front+'/runtime/'+b.customerStockPage.runtimeName)!==b.customerStockPage.runtimeSha256)throw Error('LIVE_CUSTOMER_STOCK_RUNTIME_HASH_MISMATCH');
const ps=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).filter(p=>['dianzi51','dianzi51-admin'].includes(p.name));
if(ps.length!==6||ps.some(p=>p.pm2_env.status!=='online'))throw Error('APPLICATION_PROCESS_NOT_ONLINE');
console.log('ALL_LIVE_HASHES_MATCH_AND_SIX_APP_PROCESSES_ONLINE');
JS
curl --retry 2 --max-time 30 -fsS -o /dev/null -w 'ADMIN_HTTP=%{http_code}\n' https://admin.51dianzi.com/
curl --retry 2 --max-time 30 -fsS -o /dev/null -w 'FRONT_HTTP=%{http_code}\n' https://51dianzi.com/
curl --retry 2 --max-time 60 -fsS -o /dev/null -w 'BWP_HTTP=%{http_code}\n' "https://admin.51dianzi.com/assets/$BWP"
trap - ERR
printf 'INBOUND_PACKAGE_DEPLOY_SUCCESS\n'
