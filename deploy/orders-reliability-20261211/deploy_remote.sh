#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/orders-reliability-20261211
STAGE=$OPS/stage
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
mkdir -p "$OPS"
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }
set -a; source /opt/ops/customer-stock-page-20261211/diagnostic.env; set +a
: "${CUSTOMER_STOCK_TEST_ACCOUNT_ID:?Private diagnostic account required}"
: "${CUSTOMER_STOCK_TEST_MERCHANT_ID:?Private diagnostic merchant required}"
: "${CUSTOMER_STOCK_TEST_CUSTOMER_ID:?Private diagnostic customer required}"
check_hashes() {
 node --experimental-vm-modules --input-type=module - "$STAGE" "$FRONT" "$ADMIN" "$PUBLIC" "$1" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import path from 'node:path';import vm from 'node:vm';import{execFileSync}from'node:child_process';
const[s,front,admin,pub,mode]=process.argv.slice(2),b=JSON.parse(fs.readFileSync(s+'/backend-manifest.json')),f=JSON.parse(fs.readFileSync(s+'/frontend-manifest.json')),h=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
for(const[p,x]of[[front+'/dist/index.js',mode==='old'?b.oldFrontSha256:b.newFrontSha256],[admin+'/dist/index.js',b.unchangedAdminSha256],[pub+'/index.html',mode==='new'?f.newHtmlSha256:f.oldHtmlSha256],[pub+'/assets/'+f.oldBwpName,f.oldBwpSha256]])if(h(p)!==x)throw Error('CONCURRENT_OR_LIVE_HASH_MISMATCH '+p);
for(const[name,x,module]of[['front-index.js',b.newFrontSha256,true],['admin-index.js',b.unchangedAdminSha256,true],['admin-index.html',f.newHtmlSha256,false],[b.runtimeName,b.runtimeSha256,true],[f.newBwpName,f.newBwpSha256,true]]){const p=path.join(s,name);if(h(p)!==x)throw Error('STAGED_HASH_MISMATCH '+name);if(module)new vm.SourceTextModule(fs.readFileSync(p,'utf8'));}
if(h(front+'/runtime/'+b.runtimeName)!==b.runtimeSha256||h(pub+'/assets/'+f.newBwpName)!==f.newBwpSha256)throw Error('INSTALLED_IMMUTABLE_ASSET_MISMATCH');
if(!b.unrelatedNativeBytesUnchanged||f.patchRecords.length!==3||!f.proofs.bwpByteRestore.pass||!f.proofs.htmlByteRestore.pass||!f.proofs.noCopiedNotificationOrQueryClientRegistry)throw Error('NARROW_PATCH_PROOF_MISSING');
if(mode!=='old'){const ps=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).filter(p=>['dianzi51','dianzi51-admin'].includes(p.name));if(ps.length!==6||ps.some(p=>p.pm2_env.status!=='online'))throw Error('APPLICATION_PROCESS_NOT_ONLINE');}
console.log('ORDERS_HASHES_AND_NATIVE_PARSE_VERIFIED',mode);
JS
}
RUNTIME=$(node -e "console.log(require('$STAGE/backend-manifest.json').runtimeName)")
BWP=$(node -e "console.log(require('$STAGE/frontend-manifest.json').newBwpName)")
[[ "$RUNTIME" =~ ^inboundPackage\.[a-f0-9]{24}\.runtime\.mjs$ ]]
[[ "$BWP" =~ ^BusinessWorkbenchPage-orders-reliability-20261211-[a-f0-9]{24}\.js$ ]]
for pair in "$STAGE/$RUNTIME:$FRONT/runtime/$RUNTIME" "$STAGE/$BWP:$PUBLIC/assets/$BWP"; do
 src=${pair%%:*}; dst=${pair#*:}; if [ -e "$dst" ]; then cmp -s "$src" "$dst"; else install -m 644 "$src" "$dst"; fi
done
check_hashes old
cmp -s "$FRONT/runtime/officialTechnicalReader.c86e5c6950b35c98ac3ed13728f130f5781c5fd1b6c76b9817ad90cb35b9663b.worker.mjs" "$FRONT/dist/officialTechnicalReader.worker.mjs"
sha256sum "$FRONT/runtime/customerStockPage.008b935e8908ac6c011a49f5.runtime.mjs" "$FRONT/runtime/inboundPackage.67becf0ee0ebd5de166d2fe4.runtime.mjs" "$FRONT/runtime/officialTechnicalReader.c86e5c6950b35c98ac3ed13728f130f5781c5fd1b6c76b9817ad90cb35b9663b.worker.mjs" "$FRONT/dist/officialTechnicalReader.worker.mjs" > "$OPS/preserved-runtime.sha256"
echo RUNNING_ISOLATED_ORDER_PERSONAL_AND_STOCK_READS
node "$STAGE/diagnose_stage.cjs" "$STAGE" | tee "$OPS/stage-auth-reads.log"
grep -q '"route":"ALL_ORDER_RELIABILITY_READS_PASS"' "$OPS/stage-auth-reads.log"
grep -q '"route":"ALL_CUSTOMER_PAGE_READS_PASS"' "$OPS/stage-auth-reads.log"
grep -q '^ISOLATED_ORDERS_AND_STOCK_READS_PASS$' "$OPS/stage-auth-reads.log"
BACKUP="$OPS/backup-$(date +%Y%m%d%H%M%S)"
mkdir -p "$BACKUP"
cp -p "$FRONT/dist/index.js" "$BACKUP/front-index.js"
cp -p "$PUBLIC/index.html" "$BACKUP/admin-index.html"
cp -p "$STAGE/backend-manifest.json" "$BACKUP/backend-manifest.json"
cp -p "$STAGE/frontend-manifest.json" "$BACKUP/frontend-manifest.json"
cat > "$OPS/rollback.sh" <<ROLLBACK
#!/usr/bin/env bash
set -euo pipefail
if [ "\${ORDERS_ROLLBACK_LOCK_HELD:-0}" != 1 ]; then exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock; flock -n 9; fi
for pair in "$BACKUP/admin-index.html:$PUBLIC/index.html" "$BACKUP/front-index.js:$FRONT/dist/index.js"; do
 src=\${pair%%:*}; dst=\${pair#*:}; install -m 644 "\$src" "\$dst.orders-rollback.tmp"; mv -f "\$dst.orders-rollback.tmp" "\$dst"
done
pm2 reload dianzi51
echo ORDERS_RELIABILITY_ROLLBACK_COMPLETE
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
rollback_error(){ rc=$1; trap - ERR INT TERM; if [ "$INSTALLED" = 1 ]; then echo DEPLOY_FAILED_RESTORING_MAIN_AND_HTML; ORDERS_ROLLBACK_LOCK_HELD=1 "$OPS/rollback.sh" || true; fi; exit "$rc"; }
trap 'rollback_error $?' ERR
trap 'rollback_error 130' INT
trap 'rollback_error 143' TERM
check_hashes old
INSTALLED=1
install -m 644 "$STAGE/front-index.js" "$FRONT/dist/index.js.orders.tmp"
mv -f "$FRONT/dist/index.js.orders.tmp" "$FRONT/dist/index.js"
echo RELOADING_MAIN_ONLY_ADMIN_UNCHANGED
pm2 reload dianzi51
node "$STAGE/diagnose_orders_read.cjs" | tee "$OPS/live-order-reads.log"
grep -q '"route":"ALL_ORDER_RELIABILITY_READS_PASS"' "$OPS/live-order-reads.log"
node "$STAGE/diagnose_customer_stock_page.cjs" | tee "$OPS/live-stock-reads.log"
grep -q '"route":"ALL_CUSTOMER_PAGE_READS_PASS"' "$OPS/live-stock-reads.log"
check_hashes backend
sha256sum -c "$OPS/preserved-runtime.sha256"
node --input-type=module <<'JS'
for(const [origin,p]of[['https://51dianzi.com','/api/trpc/inbound.updatePackageTotal'],['https://admin.51dianzi.com','/api/business-trpc/inbound.updatePackageTotal']]){const r=await fetch(origin+p,{method:'POST',headers:{'Content-Type':'application/json','Origin':origin,'Referer':origin+'/','Sec-Fetch-Site':'same-origin','x-business-merchant-id':'51','User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'},body:JSON.stringify({json:{}}),signal:AbortSignal.timeout(20000)});if(![401,403].includes(r.status))throw Error('ANONYMOUS_WRITE_NOT_REJECTED '+p+' '+r.status);console.log('ANONYMOUS_WRITE_REJECTED',p,r.status);}
JS
curl --retry 4 --retry-all-errors --retry-delay 2 --max-time 20 -A 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36' -fsS -o "$OPS/front-auth-health.json" -w 'FRONT_AUTH_HTTP=%{http_code}\n' https://51dianzi.com/api/trpc/auth.me
node -e "const r=require('$OPS/front-auth-health.json');if(!r.result||r.error)throw Error('FRONT_API_HEALTH_FAILED')"
echo SWITCHING_HTML_AFTER_LIVE_READS_PASS
install -m 644 "$STAGE/admin-index.html" "$PUBLIC/index.html.orders.tmp"
mv -f "$PUBLIC/index.html.orders.tmp" "$PUBLIC/index.html"
check_hashes new
curl --retry 3 --max-time 30 -fsS -o "$OPS/public-index.html" -w 'ADMIN_HTTP=%{http_code}\n' https://admin.51dianzi.com/
grep -q "$BWP" "$OPS/public-index.html"
curl --retry 3 --max-time 30 -fsS -o "$OPS/public-bwp.js" -w 'BWP_HTTP=%{http_code}\n' "https://admin.51dianzi.com/assets/$BWP"
cmp -s "$OPS/public-bwp.js" "$STAGE/$BWP"
curl --retry 2 --max-time 30 -fsS -o /dev/null -w 'FRONT_HTTP=%{http_code}\n' https://51dianzi.com/
sha256sum -c "$OPS/preserved-runtime.sha256"
trap - ERR INT TERM
printf 'ORDERS_RELIABILITY_DEPLOY_SUCCESS\n'
