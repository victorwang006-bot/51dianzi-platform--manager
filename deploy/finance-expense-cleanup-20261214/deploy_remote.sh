#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/finance-expense-cleanup-20261214-HEtLx
STAGE="$OPS/stage"
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
export OPS STAGE PUBLIC ADMIN
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo CONCURRENT_DEPLOYMENT_ABORTED; exit 2; }
[ ! -e "$OPS/DEPLOYED" ] || { echo ALREADY_DEPLOYED_NO_REAPPLY; exit 2; }
python3 - <<'PY'
import os,json,hashlib,subprocess
from pathlib import Path
s,p,o=map(Path,[os.environ['STAGE'],os.environ['PUBLIC'],os.environ['OPS']]);m=json.loads((s/'manifest.json').read_text());h=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert h(p/'index.html')==m['oldHtmlSha256'],'HTML_DRIFT'
assert h(p/m['oldUrl'].lstrip('/'))==m['oldAssetSha256'],'WORKBENCH_DRIFT'
assert h(s/'index.html')==m['newHtmlSha256'] and h(s/'workbench.js')==m['newAssetSha256'],'STAGE_DRIFT'
assert all(m['proofs'][k] for k in ['exactInverse','allOutsideSlotsByteIdentical','onlyStaticAssetAndHtml','noBusinessWrites','noDatabaseMigration','noApiChanges','noProcessReload'])
subprocess.run(['node','--input-type=module','--check'],input=(s/'workbench.js').read_bytes(),check=True,capture_output=True)
files=['/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets/BusinessWorkbenchPage-order-action-buttons-20261214-4231f2d366050612b7d1285b.js','/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/runtime/inboundPackage.8a83e667380a6daf0490420f.runtime.mjs', '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/runtime/companyStock.contracts.fc44d6288019533ae514d4cc15066ad4b8d2cc9a1c82a9ebc544f4190dc41d6a.runtime.mjs', '/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/index-order-entry-shortcuts-20261214-e928d03dea067b2662cd0fdb.js']+['/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/dist/index.js','/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js','/opt/releases/20261031-forum-quote-v34/front/dist/public/index.html','/etc/nginx/conf.d/dianzi51-admin-subdomain.conf','/root/.pm2/dump.pm2']
processes=json.loads(subprocess.check_output(['pm2','jlist']));assert sum(x['name']=='dianzi51-admin' and x['pm2_env']['status']=='online' for x in processes)==2
snapshot={'files':{f:h(Path(f)) for f in files if Path(f).is_file()},'processes':{str(x['pm_id']):{'name':x['name'],'pid':x['pid'],'status':x['pm2_env']['status']} for x in processes}}
(o/'protected-before.json').write_text(json.dumps(snapshot,indent=2))
print('FINANCE_EXPENSE_CLEANUP_STAGE_AND_BASELINE_PASS')
PY
node "$STAGE/verify-read.cjs" "$STAGE" "$ADMIN/dist/index.js" | tee "$OPS/before-read.log"
grep -q '^FINANCE_EXPENSE_CLEANUP_READ_VERIFIED ' "$OPS/before-read.log"
mkdir -p "$OPS/backup"
cp -p "$PUBLIC/index.html" "$OPS/backup/index.html"
cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/finance-expense-cleanup-20261214-HEtLx
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
export OPS PUBLIC
if [ "${FINANCE_EXPENSE_CLEANUP_LOCK_HELD:-0}" != 1 ]; then exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock; flock -n 9; fi
python3 - <<'PY'
import os,json,hashlib,shutil
from pathlib import Path
o,p=map(Path,[os.environ['OPS'],os.environ['PUBLIC']]);m=json.loads((o/'stage/manifest.json').read_text());h=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert h(p/'index.html') in [m['oldHtmlSha256'],m['newHtmlSha256']],'CONCURRENT_HTML_CHANGE_NO_ROLLBACK'
assert h(o/'backup/index.html')==m['oldHtmlSha256'],'BACKUP_DRIFT'
tmp=p/'index.html.order-action-buttons-rollback.tmp';shutil.copyfile(o/'backup/index.html',tmp);tmp.chmod(0o644);tmp.replace(p/'index.html');print('FINANCE_EXPENSE_CLEANUP_ROLLBACK_COMPLETE_NO_RESTART')
PY
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
rollback_error(){ local rc=$1; trap - ERR INT TERM; if [ "$INSTALLED" = 1 ]; then FINANCE_EXPENSE_CLEANUP_LOCK_HELD=1 "$OPS/rollback.sh" || true; fi; exit "$rc"; }
trap 'rollback_error $?' ERR
trap 'rollback_error 130' INT
trap 'rollback_error 143' TERM
python3 - <<'PY'
import os,json,shutil,hashlib
from pathlib import Path
s,p=map(Path,[os.environ['STAGE'],os.environ['PUBLIC']]);m=json.loads((s/'manifest.json').read_text());h=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert h(p/'index.html')==m['oldHtmlSha256'],'CONCURRENT_HTML_CHANGE'
dest=p/m['newUrl'].lstrip('/');dest.parent.mkdir(parents=True,exist_ok=True)
if dest.exists(): assert h(dest)==m['newAssetSha256'],'IMMUTABLE_ASSET_COLLISION'
else:
 tmp=dest.with_name(dest.name+'.tmp');shutil.copyfile(s/'workbench.js',tmp);tmp.chmod(0o644);tmp.replace(dest)
assert h(dest)==m['newAssetSha256'];print('FINANCE_EXPENSE_CLEANUP_IMMUTABLE_ASSET_INSTALLED')
PY
INSTALLED=1
install -m 644 "$STAGE/index.html" "$PUBLIC/index.html.order-action-buttons.tmp"
mv -f "$PUBLIC/index.html.order-action-buttons.tmp" "$PUBLIC/index.html"
node "$STAGE/verify-read.cjs" "$STAGE" "$ADMIN/dist/index.js" | tee "$OPS/after-read.log"
grep -q '^FINANCE_EXPENSE_CLEANUP_READ_VERIFIED ' "$OPS/after-read.log"
python3 - <<'PY'
import os,json,hashlib,subprocess
from pathlib import Path
s,p,o=map(Path,[os.environ['STAGE'],os.environ['PUBLIC'],os.environ['OPS']]);m=json.loads((s/'manifest.json').read_text());before=json.loads((o/'protected-before.json').read_text());h=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert h(p/'index.html')==m['newHtmlSha256']
for f,v in before['files'].items():assert h(Path(f))==v,'PROTECTED_FILE_CHANGED '+f
current=json.loads(subprocess.check_output(['pm2','jlist']));processes={str(x['pm_id']):{'name':x['name'],'pid':x['pid'],'status':x['pm2_env']['status']} for x in current};assert processes==before['processes'],'PROCESS_STATE_CHANGED'
for url,wanted,name in [('https://admin.51dianzi.com/',m['newHtmlSha256'],'public-index.html'),('https://admin.51dianzi.com'+m['newUrl'],m['newAssetSha256'],'public-workbench.js')]:
 dest=o/name;subprocess.run(['curl','-A','Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36','--retry','3','--retry-all-errors','--max-time','35','-fsS',url,'-o',str(dest)],check=True);assert h(dest)==wanted,'PUBLIC_BYTES_MISMATCH '+url
subprocess.run(['curl','-A','Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36','--retry','2','--max-time','25','-fsS','https://admin.51dianzi.com/api/trpc/auth.me','-o',str(o/'auth-health.json')],check=True);auth=json.loads((o/'auth-health.json').read_text());assert 'result' in auth and 'error' not in auth
print('FINANCE_EXPENSE_CLEANUP_PUBLIC_HASHES_AND_ALL_PROTECTED_RUNTIME_PASS')
PY
trap - ERR INT TERM
date -u +%FT%TZ > "$OPS/DEPLOYED"
printf 'FINANCE_EXPENSE_CLEANUP_DEPLOY_SUCCESS_NO_API_OR_PROCESS_CHANGE\n'
