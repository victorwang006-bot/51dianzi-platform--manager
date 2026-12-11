#!/usr/bin/env bash
set -euo pipefail
MODE=${1:?Usage: deploy_supplier_dropdown.sh stage|publish}
OPS=/opt/ops/inbound-supplier-dropdown-20261211
STAGE=$OPS/stage
BACKUP=$OPS/backup
FRONT=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'
mkdir -p "$BACKUP"
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }
BWP=$(node -e "console.log(require('$STAGE/frontend-manifest.json').newBwpName)")
PREFLIGHT=supplier-preflight-${BWP##*-}
PREFLIGHT=${PREFLIGHT%.js}.html
check_baseline(){
 node --input-type=module - "$STAGE" "$FRONT" "$ADMIN" "$PUBLIC" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';
const[s,f,a,p]=process.argv.slice(2),b=JSON.parse(fs.readFileSync(s+'/expected-current.json')),h=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex');
for(const[file,want]of[[f+'/dist/index.js',b.front],[a+'/dist/index.js',b.admin],[p+'/index.html',b.html],[p+'/assets/'+b.bwpName,b.bwp]])if(h(file)!==want)throw Error('CONCURRENT_RELEASE_ABORT '+file);
console.log('SUPPLIER_CURRENT_FRONTEND_AND_BOTH_BACKEND_BASELINES_MATCH');
JS
}
check_stage(){
 node --experimental-vm-modules --input-type=module - "$STAGE" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import vm from 'node:vm';
const s=process.argv[2],m=JSON.parse(fs.readFileSync(s+'/frontend-manifest.json')),v=JSON.parse(fs.readFileSync(s+'/supplier-frontend-verification.json')),h=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex');
if(v.status!=='pass'||!v.onlyActiveEditorChanged||v.newBwpSha256!==m.newBwpSha256)throw Error('LOCAL_ISOLATION_VERIFICATION_REQUIRED');
for(const[file,want]of[[m.newBwpName,m.newBwpSha256],['admin-index.html',m.newHtmlSha256]])if(h(s+'/'+file)!==want)throw Error('STAGED_HASH_MISMATCH '+file);
new vm.SourceTextModule(fs.readFileSync(s+'/'+m.newBwpName,'utf8'));
console.log('SUPPLIER_STAGE_HASHES_NATIVE_ESM_AND_ISOLATION_VALID');
JS
}
check_baseline
check_stage
if [ "$MODE" = stage ]; then
 if [ -e "$PUBLIC/assets/$BWP" ]; then
  cmp -s "$STAGE/$BWP" "$PUBLIC/assets/$BWP" || { echo IMMUTABLE_ASSET_COLLISION; exit 3; }
 else
  install -m 644 "$STAGE/$BWP" "$PUBLIC/assets/$BWP.supplier.tmp"
  mv -f "$PUBLIC/assets/$BWP.supplier.tmp" "$PUBLIC/assets/$BWP"
 fi
 install -m 644 "$STAGE/preflight.html" "$PUBLIC/$PREFLIGHT"
 curl --retry 2 --max-time 60 -A "$UA" -fsS -o "$OPS/staged-bwp.js" -w 'STAGED_BWP_HTTP=%{http_code}\n' "https://admin.51dianzi.com/assets/$BWP"
 cmp -s "$OPS/staged-bwp.js" "$STAGE/$BWP"
 check_baseline
 printf 'SUPPLIER_STAGED_ONLY_NO_ACTIVE_ENTRY_CHANGED\nPREFLIGHT_URL=https://admin.51dianzi.com/%s\n' "$PREFLIGHT"
 exit 0
fi
[ "$MODE" = publish ] || { echo UNKNOWN_MODE; exit 2; }
node --input-type=module - "$STAGE" <<'JS'
import fs from 'node:fs';
const s=process.argv[2],m=JSON.parse(fs.readFileSync(s+'/frontend-manifest.json')),v=JSON.parse(fs.readFileSync(s+'/preflight-pass.json'));
if(v.state!=='success'||v.newBwpName!==m.newBwpName||v.newBwpSha256!==m.newBwpSha256)throw Error('BROWSER_NATIVE_IMPORT_PREFLIGHT_REQUIRED');
console.log('BROWSER_NATIVE_IMPORT_PREFLIGHT_CONFIRMED');
JS
cmp -s "$STAGE/$BWP" "$PUBLIC/assets/$BWP"
if [ -e "$BACKUP/admin-index.html" ]; then
 cmp -s "$BACKUP/admin-index.html" "$PUBLIC/index.html" || { echo PRIOR_BACKUP_NOT_CURRENT_ABORT; exit 3; }
else
 cp -p "$PUBLIC/index.html" "$BACKUP/admin-index.html"
fi
pm2 jlist > "$OPS/processes-before.json"
cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/inbound-supplier-dropdown-20261211
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
if [ "${LOCK_HELD:-0}" != 1 ]; then
 exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
 flock -n 9 || { echo DEPLOY_ALREADY_RUNNING; exit 2; }
fi
node --input-type=module - "$OPS" "$PUBLIC" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';
const[o,p]=process.argv.slice(2),m=JSON.parse(fs.readFileSync(o+'/stage/frontend-manifest.json')),b=JSON.parse(fs.readFileSync(o+'/stage/expected-current.json')),h=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex');
if(h(o+'/backup/admin-index.html')!==b.html)throw Error('ROLLBACK_BACKUP_HASH_MISMATCH');
if(![b.html,m.newHtmlSha256].includes(h(p+'/index.html')))throw Error('CONCURRENT_RELEASE_ROLLBACK_ABORT');
JS
install -m 644 "$OPS/backup/admin-index.html" "$PUBLIC/index.html.supplier-rollback.tmp"
mv -f "$PUBLIC/index.html.supplier-rollback.tmp" "$PUBLIC/index.html"
printf 'SUPPLIER_UI_ROLLBACK_COMPLETE_NO_BACKEND_RESTART\n'
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
on_error(){ rc=$?;trap - ERR;if [ "$INSTALLED" = 1 ];then echo SUPPLIER_PUBLISH_FAILED_RESTORING_HTML;LOCK_HELD=1 "$OPS/rollback.sh" || true;fi;exit "$rc"; }
trap on_error ERR
# Last-point conflict protection: never publish over another active release.
check_baseline
INSTALLED=1
install -m 644 "$STAGE/admin-index.html" "$PUBLIC/index.html.supplier.tmp"
mv -f "$PUBLIC/index.html.supplier.tmp" "$PUBLIC/index.html"
curl --retry 2 --max-time 60 -A "$UA" -fsS -o "$OPS/public-index.html" -w 'ADMIN_HTML_HTTP=%{http_code}\n' "https://admin.51dianzi.com/?supplier_release=$BWP"
cmp -s "$OPS/public-index.html" "$STAGE/admin-index.html"
curl --retry 2 --max-time 30 -A "$UA" -fsS -o "$OPS/front-auth-health.json" -w 'FRONT_AUTH_HTTP=%{http_code}\n' https://51dianzi.com/api/trpc/auth.me
node -e "const r=require('$OPS/front-auth-health.json');if(!r.result||r.error)throw Error('FRONT_AUTH_HEALTH_FAILED')"
node --input-type=module - "$STAGE" "$FRONT" "$ADMIN" "$PUBLIC" "$OPS" <<'JS'
import fs from 'node:fs';import crypto from 'node:crypto';import{execFileSync}from'node:child_process';
const[s,f,a,p,o]=process.argv.slice(2),b=JSON.parse(fs.readFileSync(s+'/expected-current.json')),m=JSON.parse(fs.readFileSync(s+'/frontend-manifest.json')),h=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex');
for(const[file,want]of[[f+'/dist/index.js',b.front],[a+'/dist/index.js',b.admin],[p+'/index.html',m.newHtmlSha256],[p+'/assets/'+m.newBwpName,m.newBwpSha256]])if(h(file)!==want)throw Error('LIVE_HASH_MISMATCH '+file);
const app=x=>x.filter(z=>['dianzi51','dianzi51-admin'].includes(z.name)).map(z=>({id:z.pm_id,pid:z.pid,name:z.name,status:z.pm2_env.status,restarts:z.pm2_env.restart_time})).sort((x,y)=>x.id-y.id);
const before=app(JSON.parse(fs.readFileSync(o+'/processes-before.json'))),after=app(JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})));
if(after.length!==6||after.some(z=>z.status!=='online'))throw Error('APP_PROCESS_NOT_ONLINE');
if(JSON.stringify(before)!==JSON.stringify(after))throw Error('PROCESS_STATE_CHANGED_DURING_FRONTEND_RELEASE');
fs.writeFileSync(o+'/live-verification.json',JSON.stringify({status:'pass',html:m.newHtmlSha256,bwp:m.newBwpSha256,front:b.front,admin:b.admin,processes:after,backendUnchanged:true,backendRestarted:false},null,2)+'\n');
console.log('SUPPLIER_NEW_UI_HASHES_MATCH_BOTH_BACKENDS_UNCHANGED_SIX_PROCESSES_NOT_RESTARTED');
JS
rm -f "$PUBLIC/$PREFLIGHT"
trap - ERR
printf 'SUPPLIER_DROPDOWN_FRONTEND_DEPLOY_SUCCESS\n'
