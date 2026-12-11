#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/inbound-editor-clarity-20261211
STAGE=$OPS/stage
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
mkdir -p "$OPS"
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }
set -a; source /opt/ops/customer-stock-page-20261211/diagnostic.env; set +a
: "${CUSTOMER_STOCK_TEST_ACCOUNT_ID:?Real diagnostic account required}"
: "${CUSTOMER_STOCK_TEST_MERCHANT_ID:?Real diagnostic merchant required}"
: "${CUSTOMER_STOCK_TEST_CUSTOMER_ID:?Real diagnostic customer required}"
check_hashes(){
  node --experimental-vm-modules --input-type=module - "$STAGE" "$FRONT" "$ADMIN" "$PUBLIC" "$1" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';import vm from 'node:vm';import {execFileSync} from 'node:child_process';
const [s,front,admin,pub,mode]=process.argv.slice(2),f=JSON.parse(fs.readFileSync(s+'/frontend-manifest.json'));
const h=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
assert.equal(h(front+'/dist/index.js'),f.oldFrontSha256,'FRONT_DRIFT');assert.equal(h(admin+'/dist/index.js'),f.oldAdminSha256,'ADMIN_DRIFT');
assert.equal(h(pub+'/index.html'),mode==='old'?f.oldHtmlSha256:f.newHtmlSha256,'HTML_DRIFT');assert.equal(h(pub+'/assets/'+f.oldBwpName),f.oldBwpSha256,'FORMAL_BWP_DRIFT');
assert.equal(h(s+'/admin-index.html'),f.newHtmlSha256);assert.equal(h(s+'/'+f.newBwpName),f.newBwpSha256);
new vm.SourceTextModule(fs.readFileSync(s+'/'+f.newBwpName,'utf8'));
assert(f.proofs.onlyEditorAndBulkChanged&&f.proofs.listByteIdentical&&f.proofs.mall486ByteIdentical&&f.proofs.bothSalesBlocksByteIdentical&&f.proofs.nativeSnapshotAndPiByteIdentical&&f.proofs.inverseRestore.pass&&f.proofs.htmlInverseRestore&&f.proofs.fullESMSyntax);
assert.equal(f.patchRecords.length,2);assert.equal(f.proofs.realReactQueryClientSmoke.length,2);
assert(f.proofs.realReactQueryClientSmoke.every(r=>r.pass&&r.actualCanonicalComponentRendered&&r.sameProviderStrictIdentity&&r.networkRequests.length===0));
assert.equal(fs.readFileSync(s+'/admin-index.html','utf8').split('/assets/'+f.newBwpName).join('/assets/'+f.oldBwpName),fs.readFileSync(s+'/baseline-admin-index.html','utf8'));
if(mode!=='old')assert.equal(h(pub+'/assets/'+f.newBwpName),f.newBwpSha256);
const processes=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).filter(p=>['dianzi51','dianzi51-admin'].includes(p.name));assert.equal(processes.length,6);assert(processes.every(p=>p.pm2_env.status==='online'));
console.log('EDITOR_CLARITY_HASHES_PROOFS_AND_SIX_ONLINE',mode);
JS
}
run_reads(){
  local phase=$1
  node "$STAGE/diagnose_documents_read.cjs" | tee "$OPS/$phase-documents.log"
  grep -q '"route":"ALL_INBOUND_DOCUMENT_READS_PASS"' "$OPS/$phase-documents.log"
  node "$STAGE/diagnose_orders_read.cjs" | tee "$OPS/$phase-orders.log"
  grep -q '"route":"ALL_ORDER_RELIABILITY_READS_PASS"' "$OPS/$phase-orders.log"
  node "$STAGE/diagnose_customer_stock_page.cjs" | tee "$OPS/$phase-stock.log"
  grep -q '"route":"ALL_CUSTOMER_PAGE_READS_PASS"' "$OPS/$phase-stock.log"
}
check_hashes old
BWP=$(node -e "console.log(require('$STAGE/frontend-manifest.json').newBwpName)")
[[ "$BWP" =~ ^BusinessWorkbenchPage-inbound-editor-clarity-20261211-[a-f0-9]{24}\.js$ ]]
sha256sum "$FRONT/dist/index.js" "$ADMIN/dist/index.js" "$FRONT/runtime/customerStockPage.008b935e8908ac6c011a49f5.runtime.mjs" "$FRONT/runtime/inboundPackage.67becf0ee0ebd5de166d2fe4.runtime.mjs" "$FRONT/runtime/inboundPackage.c884c26b04222816ef149f81.runtime.mjs" "$FRONT/runtime/inboundPackage.8a83e667380a6daf0490420f.runtime.mjs" "$FRONT/runtime/officialTechnicalReader.c86e5c6950b35c98ac3ed13728f130f5781c5fd1b6c76b9817ad90cb35b9663b.worker.mjs" "$FRONT/dist/officialTechnicalReader.worker.mjs" > "$OPS/preserved-backend-runtime.sha256"
cmp -s "$FRONT/runtime/officialTechnicalReader.c86e5c6950b35c98ac3ed13728f130f5781c5fd1b6c76b9817ad90cb35b9663b.worker.mjs" "$FRONT/dist/officialTechnicalReader.worker.mjs"
echo RUNNING_REAL_AUTH_READS_BEFORE_STATIC_SWITCH
run_reads before
if [ -e "$PUBLIC/assets/$BWP" ]; then cmp -s "$STAGE/$BWP" "$PUBLIC/assets/$BWP"; else install -m 644 "$STAGE/$BWP" "$PUBLIC/assets/$BWP"; fi
BACKUP="$OPS/backup-$(date +%Y%m%d%H%M%S)"
mkdir -p "$BACKUP"
cp -p "$PUBLIC/index.html" "$BACKUP/admin-index.html"
cp -p "$STAGE/frontend-manifest.json" "$BACKUP/frontend-manifest.json"
cat > "$OPS/rollback.sh" <<ROLLBACK
#!/usr/bin/env bash
set -euo pipefail
if [ "\${INBOUND_EDITOR_CLARITY_LOCK_HELD:-0}" != 1 ]; then exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock; flock -n 9; fi
install -m 644 "$BACKUP/admin-index.html" "$PUBLIC/index.html.editor-clarity-rollback.tmp"
mv -f "$PUBLIC/index.html.editor-clarity-rollback.tmp" "$PUBLIC/index.html"
echo EDITOR_CLARITY_HTML_ROLLBACK_COMPLETE
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
rollback_error(){ rc=$1; trap - ERR INT TERM HUP; if [ "$INSTALLED" = 1 ]; then echo STATIC_SWITCH_FAILED_RESTORING_HTML; INBOUND_EDITOR_CLARITY_LOCK_HELD=1 "$OPS/rollback.sh" || true; fi; exit "$rc"; }
trap 'rollback_error $?' ERR
trap 'rollback_error 130' INT
trap 'rollback_error 143' TERM
trap 'rollback_error 129' HUP
check_hashes old
INSTALLED=1
install -m 644 "$STAGE/admin-index.html" "$PUBLIC/index.html.editor-clarity.tmp"
mv -f "$PUBLIC/index.html.editor-clarity.tmp" "$PUBLIC/index.html"
check_hashes new
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'
curl --retry 3 --retry-all-errors --retry-delay 2 --max-time 30 -A "$UA" -fsS -o "$OPS/public-index.html" -w 'ADMIN_HTTP=%{http_code}\n' https://admin.51dianzi.com/
cmp -s "$OPS/public-index.html" "$STAGE/admin-index.html"
curl --retry 3 --max-time 30 -A "$UA" -fsS -o "$OPS/public-bwp.js" -w 'BWP_HTTP=%{http_code}\n' "https://admin.51dianzi.com/assets/$BWP"
cmp -s "$OPS/public-bwp.js" "$STAGE/$BWP"
curl --retry 2 --max-time 25 -A "$UA" -fsS -o /dev/null -w 'FRONT_HTTP=%{http_code}\n' https://51dianzi.com/
echo RUNNING_REAL_AUTH_READS_AFTER_STATIC_SWITCH
run_reads after
sha256sum -c "$OPS/preserved-backend-runtime.sha256"
check_hashes new
trap - ERR INT TERM HUP
printf 'INBOUND_EDITOR_CLARITY_DEPLOY_SUCCESS\n'
