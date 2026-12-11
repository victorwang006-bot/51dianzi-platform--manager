#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/customer-stock-page-20261211
STAGE=$OPS/stage
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
mkdir -p "$OPS"
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }
if [ -r "$OPS/diagnostic.env" ]; then set -a; source "$OPS/diagnostic.env"; set +a; fi
: "${CUSTOMER_STOCK_TEST_ACCOUNT_ID:?Set private diagnostic account ID}"
: "${CUSTOMER_STOCK_TEST_MERCHANT_ID:?Set private diagnostic merchant ID}"
: "${CUSTOMER_STOCK_TEST_CUSTOMER_ID:?Set private diagnostic customer ID}"
check_hashes() {
 node --experimental-vm-modules --input-type=module - "$STAGE" "$FRONT" "$ADMIN" "$PUBLIC" "$1" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import path from 'node:path';import vm from 'node:vm';import{execFileSync}from'node:child_process';
const[s,front,admin,pub,mode]=process.argv.slice(2),m=JSON.parse(fs.readFileSync(path.join(s,'customer-stock-page-manifest.json'))),h=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const final=mode==='new';
for(const[p,x]of[[front+'/dist/index.js',final?m.newFrontSha256:m.oldFrontSha256],[admin+'/dist/index.js',final?m.newAdminSha256:m.oldAdminSha256],[pub+'/index.html',m.unchangedHtmlSha256],[pub+'/assets/'+m.unchangedBwpName,m.unchangedBwpSha256]])if(h(p)!==x)throw Error('CONCURRENT_OR_LIVE_HASH_MISMATCH '+p);
for(const[name,x]of[['front-index.js',m.newFrontSha256],['admin-index.js',m.newAdminSha256],[m.runtimeName,m.runtimeSha256]]){const p=path.join(s,name);if(h(p)!==x)throw Error('STAGED_HASH_MISMATCH '+name);new vm.SourceTextModule(fs.readFileSync(p,'utf8'));}
if(h(front+'/runtime/'+m.runtimeName)!==m.runtimeSha256)throw Error('INSTALLED_RUNTIME_MISMATCH');
if(!m.unrelatedFrontBytesUnchanged||!m.unrelatedAdminBytesUnchanged||m.frontPatchRecords.length!==3||m.adminPatchRecords.length!==1)throw Error('NARROW_PATCH_PROOF_MISSING');
if(final){const ps=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).filter(p=>['dianzi51','dianzi51-admin'].includes(p.name));if(ps.length!==6||ps.some(p=>p.pm2_env.status!=='online'))throw Error('APPLICATION_PROCESS_NOT_ONLINE');console.log('ALL_LIVE_HASHES_MATCH_SIX_PROCESSES_ONLINE_FRONTEND_UNCHANGED');}
else console.log('CURRENT_BASELINES_AND_STAGED_NATIVE_MODULES_VERIFIED');
JS
}
RUNTIME=$(node -e "console.log(require('$STAGE/customer-stock-page-manifest.json').runtimeName)")
[[ "$RUNTIME" =~ ^customerStockPage\.[a-f0-9]{24}\.runtime\.mjs$ ]]
mkdir -p "$FRONT/runtime"
if [ -e "$FRONT/runtime/$RUNTIME" ]; then cmp -s "$STAGE/$RUNTIME" "$FRONT/runtime/$RUNTIME"; else install -m 644 "$STAGE/$RUNTIME" "$FRONT/runtime/$RUNTIME"; fi
check_hashes old
WORKER_SOURCE="$FRONT/runtime/officialTechnicalReader.c86e5c6950b35c98ac3ed13728f130f5781c5fd1b6c76b9817ad90cb35b9663b.worker.mjs"
cmp -s "$WORKER_SOURCE" "$FRONT/dist/officialTechnicalReader.worker.mjs"
sha256sum "$WORKER_SOURCE" "$FRONT/dist/officialTechnicalReader.worker.mjs" "$FRONT/runtime/inboundPackage.67becf0ee0ebd5de166d2fe4.runtime.mjs" > "$OPS/preserved-runtime.sha256"
echo RUNNING_ISOLATED_REAL_CUSTOMER_READS
node "$STAGE/diagnose_customer_stock_page_stage.cjs" "$STAGE" | tee "$OPS/stage-auth-reads.log"
grep -q '"route":"ALL_CUSTOMER_PAGE_READS_PASS"' "$OPS/stage-auth-reads.log"
grep -q '^ISOLATED_CUSTOMER_STOCK_READS_PASS$' "$OPS/stage-auth-reads.log"
BACKUP="$OPS/backup-$(date +%Y%m%d%H%M%S)"
mkdir -p "$BACKUP"
cp -p "$FRONT/dist/index.js" "$BACKUP/front-index.js"
cp -p "$ADMIN/dist/index.js" "$BACKUP/admin-index.js"
cp -p "$PUBLIC/index.html" "$BACKUP/unchanged-index.html"
cp -p "$STAGE/customer-stock-page-manifest.json" "$BACKUP/manifest.json"
cat > "$OPS/rollback.sh" <<ROLLBACK
#!/usr/bin/env bash
set -euo pipefail
if [ "\${CUSTOMER_STOCK_ROLLBACK_LOCK_HELD:-0}" != 1 ]; then exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock; flock -n 9; fi
BACKUP=$BACKUP
FRONT=$FRONT
ADMIN=$ADMIN
for pair in "\$BACKUP/front-index.js:\$FRONT/dist/index.js" "\$BACKUP/admin-index.js:\$ADMIN/dist/index.js"; do
 src=\${pair%%:*}; dst=\${pair#*:}; install -m 644 "\$src" "\$dst.customer-stock-rollback.tmp"; mv -f "\$dst.customer-stock-rollback.tmp" "\$dst"
done
pm2 reload dianzi51
pm2 reload dianzi51-admin
echo CUSTOMER_STOCK_PAGE_ROLLBACK_COMPLETE
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
rollback_error(){ rc=$?; trap - ERR; if [ "$INSTALLED" = 1 ]; then echo DEPLOY_FAILED_RESTORING_BOTH_ENTRIES; CUSTOMER_STOCK_ROLLBACK_LOCK_HELD=1 "$OPS/rollback.sh" || true; fi; exit "$rc"; }
trap rollback_error ERR
# Final conflict check after isolated requests and backups, before any active entry switch.
check_hashes old
INSTALLED=1
install -m 644 "$STAGE/admin-index.js" "$ADMIN/dist/index.js.customer-stock.tmp"
mv -f "$ADMIN/dist/index.js.customer-stock.tmp" "$ADMIN/dist/index.js"
install -m 644 "$STAGE/front-index.js" "$FRONT/dist/index.js.customer-stock.tmp"
mv -f "$FRONT/dist/index.js.customer-stock.tmp" "$FRONT/dist/index.js"
# Activate the stricter BFF detector first, then the compatible platform read callbacks.
echo RELOADING_ADMIN_THEN_PLATFORM
pm2 reload dianzi51-admin
pm2 reload dianzi51
echo RUNNING_REAL_PUBLIC_ENDPOINT_CUSTOMER_READS
node "$STAGE/diagnose_customer_stock_page.cjs" | tee "$OPS/live-auth-reads.log"
grep -q '"route":"ALL_CUSTOMER_PAGE_READS_PASS"' "$OPS/live-auth-reads.log"
check_hashes new
sha256sum -c "$OPS/preserved-runtime.sha256"
curl --retry 4 --retry-all-errors --retry-delay 2 --max-time 20 -A 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36' -fsS -o "$OPS/front-auth-health.json" -w 'FRONT_AUTH_HTTP=%{http_code}\n' https://51dianzi.com/api/trpc/auth.me
node -e "const r=require('$OPS/front-auth-health.json');if(!r.result||r.error)throw Error('FRONT_API_HEALTH_FAILED')"
node --input-type=module <<'JS'
for(const [origin,path] of [['https://51dianzi.com','/api/trpc/inbound.updatePackageTotal'],['https://admin.51dianzi.com','/api/business-trpc/inbound.updatePackageTotal']]){
 const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','Origin':origin,'Referer':origin+'/','Sec-Fetch-Site':'same-origin','x-business-merchant-id':'51','User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'},body:JSON.stringify({json:{}}),signal:AbortSignal.timeout(20000)});
 if(![401,403].includes(r.status))throw Error('ANONYMOUS_WRITE_NOT_REJECTED '+path+' '+r.status);console.log('ANONYMOUS_WRITE_REJECTED',path,r.status);
}
JS
curl --retry 2 --max-time 30 -fsS -o /dev/null -w 'ADMIN_HTTP=%{http_code}\n' https://admin.51dianzi.com/
curl --retry 2 --max-time 30 -fsS -o /dev/null -w 'FRONT_HTTP=%{http_code}\n' https://51dianzi.com/
trap - ERR
printf 'CUSTOMER_STOCK_PAGE_DEPLOY_SUCCESS\n'
