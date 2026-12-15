#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/profile-order-detail-fix-20261215
STAGE="$OPS/stage"
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
export OPS STAGE PUBLIC ADMIN
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo CONCURRENT_DEPLOYMENT_ABORTED; exit 2; }
[ ! -e "$OPS/DEPLOYED" ] || { echo ALREADY_DEPLOYED_NO_REAPPLY; exit 2; }

python3 - <<'PY'
import os, json, hashlib, subprocess
from pathlib import Path

s, p, o = map(Path, [os.environ['STAGE'], os.environ['PUBLIC'], os.environ['OPS']])
m = json.loads((s / 'manifest.json').read_text())
h = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()

assert h(p / 'index.html') == m['oldHtmlSha256'], 'HTML_DRIFT'
assert h(s / 'index.html') == m['newHtmlSha256'], 'STAGE_HTML_DRIFT'
for asset in m['assets']:
    old_path = p / asset['oldUrl'].lstrip('/')
    assert old_path.is_file(), 'MISSING_OLD_ASSET ' + asset['name']
    assert h(old_path) == asset['oldSha256'], 'BASELINE_DRIFT ' + asset['name']
    stage_path = s / asset['name']
    assert stage_path.is_file(), 'MISSING_STAGE_ASSET ' + asset['name']
    assert h(stage_path) == asset['newSha256'], 'STAGE_ASSET_DRIFT ' + asset['name']
    if asset['name'].endswith('.js'):
        subprocess.run(['node', '--input-type=module', '--check'], input=stage_path.read_bytes(), check=True, capture_output=True)

assert all(m['proofs'][k] for k in [
    'exactInverse',
    'allOutsideSlotsByteIdentical',
    'dynamicWorkbenchImportVerified',
    'onlyStaticAssetAndHtml',
    'noBusinessWrites',
    'noDatabaseMigration',
    'noApiChanges',
    'noProcessReload',
])

files = [
    '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/dist/index.js',
    '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js',
    '/opt/releases/20261031-forum-quote-v34/front/dist/public/index.html',
    '/etc/nginx/conf.d/dianzi51-admin-subdomain.conf',
    '/root/.pm2/dump.pm2',
]
processes = json.loads(subprocess.check_output(['pm2', 'jlist']))
assert sum(x['name'] == 'dianzi51-admin' and x['pm2_env']['status'] == 'online' for x in processes) == 2
snapshot = {
    'files': {f: h(Path(f)) for f in files if Path(f).is_file()},
    'processes': {str(x['pm_id']): {'name': x['name'], 'pid': x['pid'], 'status': x['pm2_env']['status']} for x in processes},
}
(o / 'protected-before.json').write_text(json.dumps(snapshot, indent=2))
print('PROFILE_ORDER_DETAIL_FIX_STAGE_AND_BASELINE_PASS')
PY

if [ -f /opt/ops/payroll-monthly-20261214-HEtLx/stage/verify-read.cjs ]; then
  node /opt/ops/payroll-monthly-20261214-HEtLx/stage/verify-read.cjs "$STAGE" "$ADMIN/dist/index.js" | tee "$OPS/before-read.log"
  grep -q '^PAYROLL_READ_VERIFIED ' "$OPS/before-read.log"
fi

mkdir -p "$OPS/backup"
cp -p "$PUBLIC/index.html" "$OPS/backup/index.html"

cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/profile-order-detail-fix-20261215
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
export OPS PUBLIC
if [ "${PROFILE_DETAIL_FIX_LOCK_HELD:-0}" != 1 ]; then
  exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
  flock -n 9
fi
python3 - <<'PY'
import os, json, hashlib, shutil
from pathlib import Path
o, p = map(Path, [os.environ['OPS'], os.environ['PUBLIC']])
m = json.loads((o / 'stage/manifest.json').read_text())
h = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
assert h(p / 'index.html') in [m['oldHtmlSha256'], m['newHtmlSha256']], 'CONCURRENT_HTML_CHANGE_NO_ROLLBACK'
assert h(o / 'backup/index.html') == m['oldHtmlSha256'], 'BACKUP_DRIFT'
tmp = p / 'index.html.profile-order-detail-fix-rollback.tmp'
shutil.copyfile(o / 'backup/index.html', tmp)
tmp.chmod(0o644)
tmp.replace(p / 'index.html')
print('PROFILE_ORDER_DETAIL_FIX_ROLLBACK_COMPLETE_NO_RESTART')
PY
ROLLBACK
chmod 700 "$OPS/rollback.sh"

INSTALLED=0
rollback_error() {
  local rc=$1
  trap - ERR INT TERM
  if [ "$INSTALLED" = 1 ]; then
    PROFILE_DETAIL_FIX_LOCK_HELD=1 "$OPS/rollback.sh" || true
  fi
  exit "$rc"
}
trap 'rollback_error $?' ERR
trap 'rollback_error 130' INT
trap 'rollback_error 143' TERM

python3 - <<'PY'
import os, json, shutil, hashlib
from pathlib import Path
s, p = map(Path, [os.environ['STAGE'], os.environ['PUBLIC']])
m = json.loads((s / 'manifest.json').read_text())
h = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
assert h(p / 'index.html') == m['oldHtmlSha256'], 'CONCURRENT_HTML_CHANGE'
for asset in m['assets']:
    dest = p / asset['newUrl'].lstrip('/')
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        assert h(dest) == asset['newSha256'], 'IMMUTABLE_ASSET_COLLISION ' + asset['name']
    else:
        tmp = dest.with_name(dest.name + '.tmp')
        shutil.copyfile(s / asset['name'], tmp)
        tmp.chmod(0o644)
        tmp.replace(dest)
    assert h(dest) == asset['newSha256'], 'INSTALLED_SHA_MISMATCH ' + asset['name']
print('PROFILE_ORDER_DETAIL_FIX_IMMUTABLE_ASSETS_INSTALLED')
PY

INSTALLED=1
install -m 644 "$STAGE/index.html" "$PUBLIC/index.html.profile-order-detail-fix.tmp"
mv -f "$PUBLIC/index.html.profile-order-detail-fix.tmp" "$PUBLIC/index.html"

if [ -f /opt/ops/payroll-monthly-20261214-HEtLx/stage/verify-read.cjs ]; then
  node /opt/ops/payroll-monthly-20261214-HEtLx/stage/verify-read.cjs "$STAGE" "$ADMIN/dist/index.js" | tee "$OPS/after-read.log"
  grep -q '^PAYROLL_READ_VERIFIED ' "$OPS/after-read.log"
fi

python3 - <<'PY'
import os, json, hashlib, subprocess
from pathlib import Path
s, p, o = map(Path, [os.environ['STAGE'], os.environ['PUBLIC'], os.environ['OPS']])
m = json.loads((s / 'manifest.json').read_text())
before = json.loads((o / 'protected-before.json').read_text())
h = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()

assert h(p / 'index.html') == m['newHtmlSha256'], 'LIVE_HTML_MISMATCH'
for f, v in before['files'].items():
    assert h(Path(f)) == v, 'PROTECTED_FILE_CHANGED ' + f
current = json.loads(subprocess.check_output(['pm2', 'jlist']))
processes = {str(x['pm_id']): {'name': x['name'], 'pid': x['pid'], 'status': x['pm2_env']['status']} for x in current}
assert processes == before['processes'], 'PROCESS_STATE_CHANGED'
(o / 'protected-after.json').write_text(json.dumps({'files': {f: h(Path(f)) for f in before['files']}, 'processes': processes}, indent=2))

checks = [('https://admin.51dianzi.com/', m['newHtmlSha256'], 'public-index.html')]
for asset in m['assets']:
    checks.append(('https://admin.51dianzi.com' + asset['newUrl'], asset['newSha256'], 'public-' + asset['name']))

for url, wanted, name in checks:
    dest = o / name
    subprocess.run(['curl', '--retry', '3', '--retry-all-errors', '--max-time', '35', '-fsS', url, '-o', str(dest)], check=True)
    assert h(dest) == wanted, 'PUBLIC_BYTES_MISMATCH ' + url

subprocess.run(['curl', '--retry', '2', '--max-time', '25', '-fsS', 'https://admin.51dianzi.com/api/trpc/auth.me', '-o', str(o / 'auth-health.json')], check=True)
auth = json.loads((o / 'auth-health.json').read_text())
assert 'result' in auth and 'error' not in auth
print('PROFILE_ORDER_DETAIL_FIX_PUBLIC_HASHES_AND_ALL_PROTECTED_RUNTIME_PASS')
PY

trap - ERR INT TERM
date -u +%FT%TZ > "$OPS/DEPLOYED"
printf 'PROFILE_ORDER_DETAIL_FIX_DEPLOY_SUCCESS_NO_API_OR_PROCESS_CHANGE\n'
