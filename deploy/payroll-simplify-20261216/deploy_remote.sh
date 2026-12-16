#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/payroll-simplify-20261216
STAGE="$OPS/stage"
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
export OPS STAGE ADMIN PUBLIC UA

exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo CONCURRENT_DEPLOYMENT_ABORTED; exit 2; }
[ ! -e "$OPS/DEPLOYED" ] || { echo ALREADY_DEPLOYED_NO_REAPPLY; exit 2; }

check(){
  MODE="$1" python3 - <<'PY'
import os, json, hashlib, subprocess
from pathlib import Path
s, a, p = map(Path, [os.environ['STAGE'], os.environ['ADMIN'], os.environ['PUBLIC']])
m = json.loads((s / 'manifest.json').read_text())
mode = os.environ['MODE']
h = lambda f: hashlib.sha256(f.read_bytes()).hexdigest()
assert h(a / 'dist/index.js') == m['oldAdminSha256' if mode == 'old' else 'newAdminSha256'], 'API_DRIFT'
assert h(p / 'index.html') == m['oldHtmlSha256' if mode == 'old' else 'newHtmlSha256'], 'HTML_DRIFT'
assert h(a / 'dist' / m['oldRuntimeName']) == m['oldRuntimeSha256'], 'OLD_RUNTIME_DRIFT'
assert h(s / 'admin-index.js') == m['newAdminSha256']
assert h(s / 'index.html') == m['newHtmlSha256']
assert h(s / m['runtimeName']) == m['runtimeSha256']
assert m['noDatabaseMigration'] and m['noBusinessDataWrites'] and m['noOtherApiChanges'] and m['noExtraReactOrClient']
assert m['bindingChecks']['unboundIdentifiers'] == []
for proof in m['proofs'].values():
    assert proof['exactInverse'] and proof['allOutsideSlotsByteIdentical']
for x in m['assets']:
    assert h(s / x['relative']) == x['sha256']
    if 'oldUrl' in x:
        assert h(p / x['oldUrl'].lstrip('/')) == x['oldSha256']
    if mode == 'new':
        assert h(p / x['relative']) == x['sha256']
for f in [s / 'admin-index.js', s / m['runtimeName'], *[s / x['relative'] for x in m['assets']]]:
    subprocess.run(['node', '--input-type=module', '--check'], input=f.read_bytes(), check=True, capture_output=True)
print('PAYROLL_SIMPLIFY_HASH_AND_SYNTAX_PASS', mode)
PY
}

check old

python3 - <<'PY'
import os, json, subprocess, hashlib, shutil
from pathlib import Path
s, a, p, o = map(Path, [os.environ['STAGE'], os.environ['ADMIN'], os.environ['PUBLIC'], os.environ['OPS']])
m = json.loads((s / 'manifest.json').read_text())
paths = [
    '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js',
    '/opt/releases/20261031-forum-quote-v34/front/dist/public/index.html',
    '/etc/nginx/conf.d/dianzi51-admin-subdomain.conf',
    '/root/.pm2/dump.pm2',
]
processes = json.loads(subprocess.check_output(['pm2', 'jlist']))
assert sum(x['name'] == 'dianzi51-admin' for x in processes) >= 1
protected = {
    'files': {f: hashlib.sha256(Path(f).read_bytes()).hexdigest() for f in paths if Path(f).is_file()},
    'processes': {str(x['pm_id']): {'name': x['name'], 'pid': x['pid']} for x in processes if x['name'] != 'dianzi51-admin'},
    'adminCount': sum(x['name'] == 'dianzi51-admin' for x in processes),
}
(o / 'protected-before.json').write_text(json.dumps(protected, indent=2))
for src, dest in [(s / m['runtimeName'], a / 'dist' / m['runtimeName']), *[(s / x['relative'], p / x['relative']) for x in m['assets']]]:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        assert dest.read_bytes() == src.read_bytes(), 'IMMUTABLE_ASSET_COLLISION'
    else:
        tmp = dest.with_name(dest.name + '.payroll-simplify-tmp')
        shutil.copyfile(src, tmp)
        tmp.chmod(0o644)
        tmp.replace(dest)
PY

# Verify new ESM runtime imports cleanly from the live admin node_modules context
node --input-type=module -e "
import fs from 'node:fs';
const m = JSON.parse(fs.readFileSync(process.env.STAGE + '/manifest.json', 'utf8'));
const mod = await import(process.env.ADMIN + '/dist/' + m.runtimeName);
if (typeof mod.createFinanceEquityRouter !== 'function') throw new Error('MISSING_ROUTER_EXPORT');
console.log('PAYROLL_SIMPLIFY_RUNTIME_IMPORT_PASS', m.runtimeName);
"

mkdir -p "$OPS/backup"
cp -p "$ADMIN/dist/index.js" "$OPS/backup/admin-index.js"
cp -p "$PUBLIC/index.html" "$OPS/backup/index.html"
if [ -f "$ADMIN/dist/REVISION.json" ]; then cp -p "$ADMIN/dist/REVISION.json" "$OPS/backup/REVISION.json"; fi

cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/payroll-simplify-20261216
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
export OPS ADMIN PUBLIC
if [ "${PAYROLL_LOCK_HELD:-0}" != 1 ]; then exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock; flock -n 9; fi
python3 - <<'PY'
import os, json, hashlib, shutil
from pathlib import Path
o, a, p = map(Path, [os.environ['OPS'], os.environ['ADMIN'], os.environ['PUBLIC']])
m = json.loads((o / 'stage/manifest.json').read_text())
h = lambda f: hashlib.sha256(f.read_bytes()).hexdigest()
assert h(a / 'dist/index.js') in [m['oldAdminSha256'], m['newAdminSha256']], 'CONCURRENT_API_CHANGE_NO_ROLLBACK'
assert h(p / 'index.html') in [m['oldHtmlSha256'], m['newHtmlSha256']], 'CONCURRENT_HTML_CHANGE_NO_ROLLBACK'
pairs = [(o / 'backup/admin-index.js', a / 'dist/index.js'), (o / 'backup/index.html', p / 'index.html')]
if (o / 'backup/REVISION.json').exists():
    pairs.append((o / 'backup/REVISION.json', a / 'dist/REVISION.json'))
for src, dest in pairs:
    tmp = dest.with_name(dest.name + '.payroll-simplify-rollback.tmp')
    shutil.copyfile(src, tmp)
    tmp.chmod(0o644)
    tmp.replace(dest)
PY
pm2 reload dianzi51-admin
printf 'PAYROLL_SIMPLIFY_ROLLBACK_COMPLETE\n'
ROLLBACK
chmod 700 "$OPS/rollback.sh"

INSTALLED=0
rollback_error(){
  local rc=$1
  trap - ERR INT TERM
  if [ "$INSTALLED" = 1 ]; then
    PAYROLL_LOCK_HELD=1 "$OPS/rollback.sh" || echo 'AUTOMATIC_ROLLBACK_FAILED'
  fi
  exit "$rc"
}
trap 'rollback_error $?' ERR
trap 'rollback_error 130' INT
trap 'rollback_error 143' TERM

check old
INSTALLED=1
install -m 644 "$STAGE/admin-index.js" "$ADMIN/dist/index.js.payroll-simplify.tmp"
mv -f "$ADMIN/dist/index.js.payroll-simplify.tmp" "$ADMIN/dist/index.js"
echo RELOADING_ADMIN_API_PROCESSES
pm2 reload dianzi51-admin
sleep 2
curl -A "$UA" --retry 3 --retry-all-errors --max-time 25 -fsS https://admin.51dianzi.com/api/trpc/auth.me -o "$OPS/auth-health.json"
node -e "const fs=require('fs'),r=JSON.parse(fs.readFileSync('$OPS/auth-health.json'));if(!r.result||r.error)throw Error('ADMIN_HEALTH_FAILED')"

install -m 644 "$STAGE/index.html" "$PUBLIC/index.html.payroll-simplify.tmp"
mv -f "$PUBLIC/index.html.payroll-simplify.tmp" "$PUBLIC/index.html"

python3 - <<'PY'
import os, json, datetime
from pathlib import Path
s, a = map(Path, [os.environ['STAGE'], os.environ['ADMIN']])
m = json.loads((s / 'manifest.json').read_text())
rev_path = a / 'dist/REVISION.json'
rev = json.loads(rev_path.read_text()) if rev_path.exists() else {}
if m.get('gitSha'):
    rev['gitSha'] = m['gitSha']
    rev['commit'] = m['gitSha'][:7]
rev['branch'] = 'main'
rev['scope'] = m['scope']
rev['deployedAt'] = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat(timespec='seconds')
rev['backendFinanceRuntime'] = m['runtimeName']
rev['frontendOperationsFinance'] = m['assets'][0]['url']
tmp = rev_path.with_name('REVISION.json.payroll-simplify.tmp')
tmp.write_text(json.dumps(rev, indent=2, ensure_ascii=False) + '\n')
tmp.chmod(0o644)
tmp.replace(rev_path)
PY

check new

python3 - <<'PY'
import os, json, hashlib, subprocess
from pathlib import Path
o, s = map(Path, [os.environ['OPS'], os.environ['STAGE']])
before = json.loads((o / 'protected-before.json').read_text())
m = json.loads((s / 'manifest.json').read_text())
h = lambda f: hashlib.sha256(f.read_bytes()).hexdigest()
for f, v in before['files'].items():
    assert h(Path(f)) == v, 'PROTECTED_FILE_CHANGED ' + f
current = json.loads(subprocess.check_output(['pm2', 'jlist']))
other = {str(x['pm_id']): {'name': x['name'], 'pid': x['pid']} for x in current if x['name'] != 'dianzi51-admin'}
assert other == before['processes'], 'UNRELATED_PROCESS_RESTARTED'
assert sum(x['name'] == 'dianzi51-admin' and x['pm2_env']['status'] == 'online' for x in current) == before['adminCount']
for url, wanted, name in [('https://admin.51dianzi.com/', m['newHtmlSha256'], 'public-index.html'), *[('https://admin.51dianzi.com' + x['url'], x['sha256'], 'public-' + str(i) + '.js') for i, x in enumerate(m['assets'])]]:
    dest = o / name
    subprocess.run(['curl', '-A', os.environ['UA'], '--retry', '3', '--retry-all-errors', '--max-time', '35', '-fsS', url, '-o', str(dest)], check=True)
    assert h(dest) == wanted, 'PUBLIC_BYTES_MISMATCH ' + url
subprocess.run(['curl', '-A', os.environ['UA'], '--retry', '2', '--max-time', '25', '-fsS', 'https://51dianzi.com/', '-o', '/dev/null'], check=True)
print('PAYROLL_SIMPLIFY_PUBLIC_HASHES_AND_PROTECTED_RUNTIME_PASS')
PY

trap - ERR INT TERM
date -u +%FT%TZ > "$OPS/DEPLOYED"
printf 'PAYROLL_SIMPLIFY_DEPLOY_SUCCESS\n'
