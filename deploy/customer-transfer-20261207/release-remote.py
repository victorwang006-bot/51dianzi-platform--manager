#!/usr/bin/env python3
"""Run a staged fixed candidate; no database writes, no full-release replacement."""
import base64, datetime, fcntl, gzip, hashlib, json, os, pathlib, subprocess, sys, urllib.request

STAGE = pathlib.Path('/opt/ops/customer-transfer-20261207')
COORD = pathlib.Path('/opt/ops/51-project-release-coordination-20261027.json')
OWNER = 'u6PoD5kntVZERJfdI9uWjb'
FRONT = pathlib.Path('/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js')
ADMIN = pathlib.Path('/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/dist/index.js')
HTML = pathlib.Path('/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html')
ROOT = HTML.parent
FRONT_IDS = {190, 193, 194, 200}
ADMIN_IDS = {191, 192}
ALL_IDS = FRONT_IDS | ADMIN_IDS


def H(b):
    return hashlib.sha256(b).hexdigest()


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def need(ok, message):
    if not ok:
        raise RuntimeError(message)


def safe(p):
    need(p.is_absolute() and str(p) == os.path.realpath(p), 'path alias ' + str(p))
    if p.exists():
        need(not p.is_symlink() and p.is_file() and p.stat().st_nlink == 1, 'regular file ' + str(p))


def write(p, b, mode=0o600, replace=False):
    safe(p)
    temp = p.with_name(p.name + '.tmp-' + str(os.getpid()))
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(b)
            f.flush()
            os.fsync(f.fileno())
        if not replace:
            need(not p.exists(), 'already exists ' + str(p))
        os.replace(temp, p)
        d = os.open(p.parent, os.O_RDONLY | os.O_DIRECTORY)
        os.fsync(d)
        os.close(d)
    finally:
        if temp.exists():
            temp.unlink()


def record(name, o):
    write(STAGE / name, (json.dumps(o, ensure_ascii=False, indent=2) + '\n').encode(), replace=True)


def pm2():
    return [
        {
            'id': p['pm_id'],
            'name': p['name'],
            'exec': p['pm2_env']['pm_exec_path'],
            'pid': p['pid'],
            'status': p['pm2_env']['status'],
        }
        for p in json.loads(subprocess.check_output(['pm2', 'jlist'], stderr=subprocess.DEVNULL))
    ]


def health():
    results = {}
    for url, host in [('http://127.0.0.1:3000/', '51dianzi.com'), ('http://127.0.0.1:3001/', 'admin.51dianzi.com')]:
        request = urllib.request.Request(url, headers={'Host': host, 'Cache-Control': 'no-cache'})
        with urllib.request.urlopen(request, timeout=10) as r:
            need(r.status == 200, 'health HTTP ' + host)
            data = r.read(24 * 1024 * 1024)
            results[host] = {'status': r.status, 'sha256': H(data), 'bytes': len(data)}
            if host == 'admin.51dianzi.com':
                need(data == HTML.read_bytes(), 'admin listener HTML drift')
    return results


def emit(o):
    try:
        print(json.dumps(o, ensure_ascii=False), flush=True)
    except BrokenPipeError:
        pass


def valid_asset_rel(rel):
    if not rel.startswith('assets/') or '/' in rel[7:]:
        return False
    name = rel[7:]
    return (
        (name.startswith('BusinessWorkbenchPage-customer-transfer-') and name.endswith('.js'))
        or (name.startswith('customer-transfer-20261207-') and name.endswith('.css'))
    )


def write_rollback_script(m):
    script = f"""#!/usr/bin/env bash
set -euo pipefail
STAGE="{STAGE}"
FRONT="{FRONT}"
ADMIN="{ADMIN}"
HTML="{HTML}"

verify_sha() {{
  local file="$1" expected="$2"
  local actual
  actual="$(sha256sum "$file" | awk '{{print $1}}')"
  if [[ "$actual" != "$expected" ]]; then
    echo "CAS mismatch on $file: expected $expected, got $actual" >&2
    exit 1
  fi
}}

verify_sha "$FRONT" "{m['frontAfter']}"
verify_sha "$ADMIN" "{m['adminAfter']}"
verify_sha "$HTML" "{m['htmlAfter']}"

cp -p "$STAGE/backup-admin.html" "$HTML"
cp -p "$STAGE/backup-admin.js" "$ADMIN"
cp -p "$STAGE/backup-front.js" "$FRONT"

node --check "$FRONT"
node --check "$ADMIN"
pm2 reload dianzi51
pm2 reload dianzi51-admin
echo "Rollback complete for customer-transfer-20261207"
"""
    write(STAGE / 'rollback.sh', script.encode(), mode=0o700, replace=True)


mode = sys.argv[1]

if mode == 'stage':
    STAGE.mkdir(mode=0o700, parents=True, exist_ok=True)
    need(not STAGE.is_symlink(), 'stage symlink')
    raw = sys.stdin.buffer.read(36 * 1024 * 1024)
    need(len(raw) < 36 * 1024 * 1024, 'payload too large')
    payload = json.loads(gzip.decompress(raw))
    m = payload['manifest']
    need(
        m['frontTarget'] == str(FRONT)
        and m['adminTarget'] == str(ADMIN)
        and m['htmlTarget'] == str(HTML),
        'target scope',
    )
    for key, sha in [
        ('after-front.js', m['frontAfter']),
        ('after-admin.js', m['adminAfter']),
        ('after-admin.html', m['htmlAfter']),
    ]:
        data = base64.b64decode(payload['files'][key], validate=True)
        need(H(data) == sha, 'candidate hash ' + key)
        p = STAGE / key
        if p.exists():
            need(p.read_bytes() == data, 'stage drift ' + key)
        else:
            write(p, data)
    for asset in m['assets']:
        relative = asset['relative']
        need(valid_asset_rel(relative), 'asset scope ' + relative)
        data = base64.b64decode(payload['files'][relative], validate=True)
        need(H(data) == asset['sha256'], 'asset hash ' + relative)
        p = STAGE / pathlib.Path(relative).name
        if p.exists():
            need(p.read_bytes() == data, 'stage asset drift ' + relative)
        else:
            write(p, data)
    record('manifest.json', m)
    emit({'status': 'STAGED_NOT_APPLIED', 'manifestSha256': H((STAGE / 'manifest.json').read_bytes())})
    sys.exit(0)

if mode == 'verify':
    m = json.loads((STAGE / 'manifest.json').read_text())
    r = json.loads((STAGE / 'receipt.json').read_text())
    need(r['status'] == 'VERIFIED', 'receipt not verified')
    need(
        H(FRONT.read_bytes()) == m['frontAfter']
        and H(ADMIN.read_bytes()) == m['adminAfter']
        and H(HTML.read_bytes()) == m['htmlAfter'],
        'live hash drift',
    )
    for a in m['assets']:
        need(H((ROOT / a['relative']).read_bytes()) == a['sha256'], 'asset drift ' + a['relative'])
    emit({
        'status': 'VERIFIED_READ_ONLY',
        'hashes': {'front': m['frontAfter'], 'admin': m['adminAfter'], 'html': m['htmlAfter']},
        'assets': {a['relative']: a['sha256'] for a in m['assets']},
        'health': health(),
        'pm2': pm2(),
    })
    sys.exit(0)

need(mode == 'apply', 'unknown operation')

locks = []
for p in ['/var/lock/dianzi51-public-deploy.lock', '/var/lock/dianzi51-production-code.lock']:
    fd = os.open(p, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    locks.append(fd)

need(not (STAGE / 'attempt.json').exists(), 'prior attempt exists: inspect receipt, never repeat apply')
m = json.loads((STAGE / 'manifest.json').read_text())
coord = json.loads(COORD.read_text()) if COORD.exists() else {}
w = coord.get('window') or {}
need(
    not coord.get('shared_release_active')
    and not coord.get('needsOperatorRecovery')
    and (not w or bool(w.get('closedAtUtc')) or w.get('status') in ['verified', 'closed', 'completed']),
    'other active release',
)

for p, sha in [(FRONT, m['frontBefore']), (ADMIN, m['adminBefore']), (HTML, m['htmlBefore'])]:
    safe(p)
    need(H(p.read_bytes()) == sha, 'baseline CAS ' + str(p))

before = pm2()
front_group = [p for p in before if p['name'] == 'dianzi51']
admin_group = [p for p in before if p['name'] == 'dianzi51-admin']
need(
    {p['id'] for p in front_group} == FRONT_IDS
    and all(p['exec'] == str(FRONT) and p['status'] == 'online' for p in front_group),
    'front runtime drift',
)
need(
    {p['id'] for p in admin_group} == ADMIN_IDS
    and all(p['exec'] == str(ADMIN) and p['status'] == 'online' for p in admin_group),
    'admin runtime drift',
)
health()

record('attempt.json', {'at': now(), 'owner': OWNER, 'manifestSha256': H((STAGE / 'manifest.json').read_bytes())})
write(STAGE / 'backup-front.js', FRONT.read_bytes())
write(STAGE / 'backup-admin.js', ADMIN.read_bytes())
write(STAGE / 'backup-admin.html', HTML.read_bytes())
write_rollback_script(m)

coord.setdefault('window_history', []).append(w)
coord['window'] = {
    'owner_task': OWNER,
    'scope': 'customer-transfer-20261207',
    'status': 'applying',
    'openedAtUtc': now(),
    'needsOperatorRecovery': False,
}
coord['shared_release_active'] = True
write(COORD, (json.dumps(coord, ensure_ascii=False, indent=2) + '\n').encode(), replace=True)

changed = []
try:
    for a in m['assets']:
        p = ROOT / a['relative']
        data = (STAGE / pathlib.Path(a['relative']).name).read_bytes()
        safe(p)
        if p.exists():
            need(H(p.read_bytes()) == a['sha256'], 'existing immutable asset drift ' + a['relative'])
        else:
            write(p, data, 0o644)

    for p, key, expected in [
        (FRONT, 'after-front.js', m['frontBefore']),
        (ADMIN, 'after-admin.js', m['adminBefore']),
        (HTML, 'after-admin.html', m['htmlBefore']),
    ]:
        need(H(p.read_bytes()) == expected, 'pre-swap CAS ' + str(p))
        file_mode = p.stat().st_mode & 0o777
        write(p, (STAGE / key).read_bytes(), file_mode, True)
        changed.append(p)

    subprocess.run(['node', '--check', str(FRONT)], check=True, timeout=30, capture_output=True)
    subprocess.run(['node', '--check', str(ADMIN)], check=True, timeout=30, capture_output=True)
    subprocess.run(['pm2', 'reload', 'dianzi51'], check=True, timeout=120, capture_output=True)
    subprocess.run(['pm2', 'reload', 'dianzi51-admin'], check=True, timeout=120, capture_output=True)

    after = pm2()
    need(all(p['status'] == 'online' for p in after if p['id'] in ALL_IDS), 'target process not online')
    need({p['id'] for p in after if p['name'] == 'dianzi51'} == FRONT_IDS, 'front group drift')
    need({p['id'] for p in after if p['name'] == 'dianzi51-admin'} == ADMIN_IDS, 'admin group drift')
    old = {p['id']: p for p in before}
    need(all(p['id'] in old and p == old[p['id']] for p in after if p['id'] not in ALL_IDS), 'unrelated process changed')
    need(all(p['pid'] != old[p['id']]['pid'] for p in after if p['id'] in ALL_IDS), 'reload not effective')

    need(
        H(FRONT.read_bytes()) == m['frontAfter']
        and H(ADMIN.read_bytes()) == m['adminAfter']
        and H(HTML.read_bytes()) == m['htmlAfter'],
        'post hashes',
    )
    for a in m['assets']:
        need(H((ROOT / a['relative']).read_bytes()) == a['sha256'], 'post asset hash ' + a['relative'])

    checks = health()
    result = {
        'status': 'VERIFIED',
        'at': now(),
        'owner': OWNER,
        'hashes': {'front': m['frontAfter'], 'admin': m['adminAfter'], 'html': m['htmlAfter']},
        'assets': {a['relative']: a['sha256'] for a in m['assets']},
        'health': checks,
        'before': before,
        'after': after,
        'databaseWrites': False,
    }
    record('receipt.json', result)
    coord['window'].update(status='verified', closedAtUtc=now(), result='VERIFIED')
    coord['shared_release_active'] = False
    write(COORD, (json.dumps(coord, ensure_ascii=False, indent=2) + '\n').encode(), replace=True)
    emit(result)
except Exception as error:
    rollback = []
    for p, key, candidate in [
        (HTML, 'backup-admin.html', m['htmlAfter']),
        (ADMIN, 'backup-admin.js', m['adminAfter']),
        (FRONT, 'backup-front.js', m['frontAfter']),
    ]:
        if p in changed:
            need(H(p.read_bytes()) == candidate, 'rollback CAS changed by another writer ' + str(p))
            write(p, (STAGE / key).read_bytes(), p.stat().st_mode & 0o777, True)
            rollback.append(str(p))
    if str(FRONT) in rollback:
        subprocess.run(['pm2', 'reload', 'dianzi51'], check=True, timeout=120, capture_output=True)
    if str(ADMIN) in rollback:
        subprocess.run(['pm2', 'reload', 'dianzi51-admin'], check=True, timeout=120, capture_output=True)
    record('receipt.json', {'status': 'ROLLED_BACK', 'at': now(), 'error': str(error), 'restored': rollback})
    coord['window'].update(status='rolled_back', closedAtUtc=now(), result='ROLLED_BACK')
    coord['shared_release_active'] = False
    write(COORD, (json.dumps(coord, ensure_ascii=False, indent=2) + '\n').encode(), replace=True)
    raise
