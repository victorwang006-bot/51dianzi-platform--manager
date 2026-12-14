#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/orders-unread-repair-20261214-HEtLx
STAGE="$OPS/stage"
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo CONCURRENT_DEPLOYMENT_ABORTED; exit 2; }
grep -q '^NOTIFICATION_READ_VERIFIED ' "$OPS/stage-read-verification.log"
export OPS STAGE ADMIN PUBLIC
check() {
 MODE="$1" python3 - <<'PY'
import os,json,hashlib,subprocess
from pathlib import Path
s,a,p=map(Path,[os.environ['STAGE'],os.environ['ADMIN'],os.environ['PUBLIC']]);mode=os.environ['MODE']
b=json.loads((s/'backend-manifest.json').read_text());f=json.loads((s/'frontend-manifest.json').read_text());h=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert h(a/'dist/index.js')==b['oldAdminSha256' if mode=='old' else 'newAdminSha256'],'LIVE_API_DRIFT'
assert h(p/'index.html')==f['oldHtmlSha256' if mode=='old' else 'newHtmlSha256'],'LIVE_HTML_DRIFT'
assert h(a/'runtime'/b['oldRuntimeName'])==b['oldRuntimeSha256'],'OLD_RUNTIME_DRIFT'
assert h(a/'runtime'/b['runtimeName'])==b['runtimeSha256'],'NEW_RUNTIME_HASH'
assert b['onlyImportPathChanged'] and b['onlyUnionItemsRuntimeChanged'] and b['noBusinessDataMigration']
assert h(s/'admin-index.js')==b['newAdminSha256'];assert h(s/'index.html')==f['newHtmlSha256']
for x in f['assets']:
 assert h(p/x['oldUrl'].lstrip('/'))==x['oldSha256'],'OLD_ASSET_DRIFT'
 assert h(s/x['name'])==x['sha256'],'STAGE_ASSET_HASH'
 if mode!='old':assert h(p/x['url'].lstrip('/'))==x['sha256'],'LIVE_ASSET_HASH'
for name in ['admin-index.js',b['runtimeName'],*[x['name'] for x in f['assets']]]:subprocess.run(['node','--check',str(s/name)],check=True,capture_output=True)
print('NOTIFICATION_HASHES_AND_SYNTAX_VERIFIED',mode)
PY
}
check old
python3 - <<'PY'
import json,subprocess,hashlib,os
from pathlib import Path
paths=['/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js','/opt/releases/20261031-forum-quote-v34/front/dist/public/index.html','/etc/nginx/conf.d/dianzi51-admin-subdomain.conf','/root/.pm2/dump.pm2']
files={p:hashlib.sha256(Path(p).read_bytes()).hexdigest() for p in paths if Path(p).is_file()}
a=json.loads(subprocess.check_output(['pm2','jlist']));processes={str(x['pm_id']):{'name':x['name'],'pid':x['pid']} for x in a if x['name']!='dianzi51-admin'}
assert sum(x['name']=='dianzi51-admin' for x in a)==2
Path(os.environ['OPS']+'/protected-before.json').write_text(json.dumps({'files':files,'processes':processes},indent=2))
PY
python3 - <<'PY'
import os,json,shutil
from pathlib import Path
s,p=map(Path,[os.environ['STAGE'],os.environ['PUBLIC']]);f=json.loads((s/'frontend-manifest.json').read_text())
for x in f['assets']:
 dest=p/x['url'].lstrip('/');dest.parent.mkdir(parents=True,exist_ok=True)
 if dest.exists():assert dest.read_bytes()==(s/x['name']).read_bytes()
 else:shutil.copyfile(s/x['name'],dest);dest.chmod(0o644)
PY
mkdir -p "$OPS/backup"
cp -p "$ADMIN/dist/index.js" "$OPS/backup/admin-index.js"
cp -p "$PUBLIC/index.html" "$OPS/backup/admin-index.html"
cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/orders-unread-repair-20261214-HEtLx
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
if [ "${NOTIFICATION_LOCK_HELD:-0}" != 1 ]; then exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock; flock -n 9; fi
export OPS ADMIN PUBLIC
python3 - <<'PY'
import json,os,hashlib,shutil
from pathlib import Path
o,a,p=map(Path,[os.environ['OPS'],os.environ['ADMIN'],os.environ['PUBLIC']]);b=json.loads((o/'stage/backend-manifest.json').read_text());f=json.loads((o/'stage/frontend-manifest.json').read_text());h=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert h(a/'dist/index.js') in [b['oldAdminSha256'],b['newAdminSha256']],'CONCURRENT_API_CHANGE_NO_ROLLBACK'
assert h(p/'index.html') in [f['oldHtmlSha256'],f['newHtmlSha256']],'CONCURRENT_HTML_CHANGE_NO_ROLLBACK'
for src,dest in [(o/'backup/admin-index.js',a/'dist/index.js'),(o/'backup/admin-index.html',p/'index.html')]:
 tmp=dest.with_name(dest.name+'.notification-rollback.tmp');shutil.copyfile(src,tmp);tmp.chmod(0o644);tmp.replace(dest)
PY
pm2 reload dianzi51-admin
printf 'NOTIFICATION_ROLLBACK_COMPLETE\n'
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
rollback_error(){ local rc=$1; trap - ERR INT TERM; if [ "$INSTALLED" = 1 ]; then NOTIFICATION_LOCK_HELD=1 "$OPS/rollback.sh" || true; fi; exit "$rc"; }
trap 'rollback_error $?' ERR
trap 'rollback_error 130' INT
trap 'rollback_error 143' TERM
check old
INSTALLED=1
install -m 644 "$STAGE/admin-index.js" "$ADMIN/dist/index.js.notification.tmp"
mv -f "$ADMIN/dist/index.js.notification.tmp" "$ADMIN/dist/index.js"
echo RELOADING_ONLY_TWO_ADMIN_API_PROCESSES
pm2 reload dianzi51-admin
node "$STAGE/verify-source-read.cjs" "$STAGE" | tee "$OPS/live-read-verification.log"
grep -q '^NOTIFICATION_READ_VERIFIED ' "$OPS/live-read-verification.log"
curl --retry 3 --retry-all-errors --max-time 20 -fsS https://admin.51dianzi.com/api/trpc/auth.me -o "$OPS/auth-health.json"
node -e "const r=require('$OPS/auth-health.json');if(!r.result||r.error)throw Error('ADMIN_API_HEALTH_FAILED')"
install -m 644 "$STAGE/index.html" "$PUBLIC/index.html.notification.tmp"
mv -f "$PUBLIC/index.html.notification.tmp" "$PUBLIC/index.html"
check new
python3 - <<'PY'
import json,subprocess,hashlib,os
from pathlib import Path
before=json.loads(Path(os.environ['OPS']+'/protected-before.json').read_text())
for p,h in before['files'].items():assert hashlib.sha256(Path(p).read_bytes()).hexdigest()==h,'PROTECTED_FILE_CHANGED '+p
current=json.loads(subprocess.check_output(['pm2','jlist']));other={str(x['pm_id']):{'name':x['name'],'pid':x['pid']} for x in current if x['name']!='dianzi51-admin'}
assert other==before['processes'],'UNRELATED_PROCESS_RESTARTED'
assert sum(x['name']=='dianzi51-admin' for x in current)==2
assert all(x['pm2_env']['status']=='online' for x in current),'PROCESS_NOT_ONLINE'
print('FRONT_NGINX_PM2_CONFIG_AND_UNRELATED_PROCESSES_UNCHANGED')
PY
curl --retry 3 --max-time 25 -fsS https://admin.51dianzi.com/ -o "$OPS/public-index.html"
cmp -s "$OPS/public-index.html" "$STAGE/index.html"
curl --retry 2 --max-time 25 -fsS https://51dianzi.com/ -o /dev/null
trap - ERR INT TERM
printf 'ORDERS_UNREAD_REPAIR_DEPLOY_SUCCESS\n'
