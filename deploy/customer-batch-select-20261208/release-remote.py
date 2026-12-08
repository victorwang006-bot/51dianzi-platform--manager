#!/usr/bin/env python3
"""Static-only surgical release for CustomerList Scheme A batch selection mode.
No backend changes, no database writes, no PM2 restarts.
"""
import base64, datetime, fcntl, gzip, hashlib, json, os, pathlib, sys, urllib.request

STAGE = pathlib.Path('/opt/ops/customer-batch-select-20261208')
COORD = pathlib.Path('/opt/ops/51-project-release-coordination-20261027.json')
OWNER = 'vQW8InuRMRD5aqRN6NeCmB'
HTML = pathlib.Path('/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html')
ROOT = HTML.parent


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


def health(expected_assets=None):
    results = {}
    for url, host in [('http://127.0.0.1:3000/', '51dianzi.com'), ('http://127.0.0.1:3001/', 'admin.51dianzi.com')]:
        request = urllib.request.Request(url, headers={'Host': host, 'Cache-Control': 'no-cache'})
        with urllib.request.urlopen(request, timeout=10) as r:
            need(r.status == 200, 'health HTTP ' + host)
            data = r.read(24 * 1024 * 1024)
            results[host] = {'status': r.status, 'sha256': H(data), 'bytes': len(data)}
            if host == 'admin.51dianzi.com':
                need(data == HTML.read_bytes(), 'admin listener HTML drift')
    if expected_assets:
        for asset in expected_assets:
            rel = asset['relative']
            req = urllib.request.Request('http://127.0.0.1:3001/' + rel, headers={'Host': 'admin.51dianzi.com', 'Cache-Control': 'no-cache'})
            with urllib.request.urlopen(req, timeout=10) as r:
                need(r.status == 200, 'asset HTTP ' + rel)
                data = r.read(24 * 1024 * 1024)
                need(H(data) == asset['sha256'], 'asset HTTP sha mismatch ' + rel)
                results[rel] = {'status': r.status, 'sha256': H(data), 'bytes': len(data)}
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
        (name.startswith('BusinessWorkbenchPage-batch-select-') and name.endswith('.js'))
        or (name.startswith('customer-batch-select-20261208-') and name.endswith('.css'))
    )


def write_rollback_script(m):
    script = f"""#!/usr/bin/env bash
set -euo pipefail
STAGE="{STAGE}"
HTML="{HTML}"

actual="$(sha256sum "$HTML" | awk '{{print $1}}')"
if [[ "$actual" != "{m['htmlAfter']}" ]]; then
  echo "CAS mismatch on $HTML: expected {m['htmlAfter']}, got $actual" >&2
  exit 1
fi

cp -p "$STAGE/backup-admin.html" "$HTML"
echo "Rollback complete for customer-batch-select-20261208 (static HTML restored)"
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
    need(m['htmlTarget'] == str(HTML), 'target scope')
    html_bytes = base64.b64decode(payload['files']['after-admin.html'], validate=True)
    need(H(html_bytes) == m['htmlAfter'], 'candidate hash after-admin.html')
    p = STAGE / 'after-admin.html'
    if p.exists():
        need(p.read_bytes() == html_bytes, 'stage drift after-admin.html')
    else:
        write(p, html_bytes)
    for asset in m['assets']:
        relative = asset['relative']
        need(valid_asset_rel(relative), 'asset scope ' + relative)
        data = base64.b64decode(payload['files'][relative], validate=True)
        need(H(data) == asset['sha256'], 'asset hash ' + relative)
        ap = STAGE / pathlib.Path(relative).name
        if ap.exists():
            need(ap.read_bytes() == data, 'stage asset drift ' + relative)
        else:
            write(ap, data)
    record('manifest.json', m)
    emit({'status': 'STAGED_NOT_APPLIED', 'manifestSha256': H((STAGE / 'manifest.json').read_bytes())})
    sys.exit(0)

if mode == 'verify':
    m = json.loads((STAGE / 'manifest.json').read_text())
    r = json.loads((STAGE / 'receipt.json').read_text())
    need(r['status'] == 'VERIFIED', 'receipt not verified')
    need(H(HTML.read_bytes()) == m['htmlAfter'], 'live HTML drift')
    for a in m['assets']:
        need(H((ROOT / a['relative']).read_bytes()) == a['sha256'], 'asset drift ' + a['relative'])
    emit({
        'status': 'VERIFIED_READ_ONLY',
        'html': m['htmlAfter'],
        'assets': {a['relative']: a['sha256'] for a in m['assets']},
        'health': health(m['assets']),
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

safe(HTML)
need(H(HTML.read_bytes()) == m['htmlBefore'], 'baseline CAS ' + str(HTML))
health()

manifest_sha = H((STAGE / 'manifest.json').read_bytes())
record('attempt.json', {'at': now(), 'owner': OWNER, 'manifestSha256': manifest_sha})
write(STAGE / 'backup-admin.html', HTML.read_bytes())
write_rollback_script(m)

coord.setdefault('window_history', []).append(w)
coord['window'] = {
    'owner_task': OWNER,
    'scope': 'customer-batch-select-20261208',
    'status': 'applying',
    'manifestSha256': manifest_sha,
    'openedAtUtc': now(),
    'needsOperatorRecovery': False,
}
coord['shared_release_active'] = True
coord['needsOperatorRecovery'] = False
write(COORD, (json.dumps(coord, ensure_ascii=False, indent=2) + '\n').encode(), mode=0o644, replace=True)

try:
    # 1. Write new immutable assets first (0644)
    for asset in m['assets']:
        rel = asset['relative']
        need(valid_asset_rel(rel), 'asset scope ' + rel)
        src = STAGE / pathlib.Path(rel).name
        data = src.read_bytes()
        need(H(data) == asset['sha256'], 'staged asset hash ' + rel)
        dst = ROOT / rel
        if dst.exists():
            need(H(dst.read_bytes()) == asset['sha256'], 'existing asset conflict ' + rel)
        else:
            write(dst, data, mode=0o644, replace=False)

    # 2. Atomically replace admin/dist/public/index.html (0644)
    html_after = (STAGE / 'after-admin.html').read_bytes()
    need(H(html_after) == m['htmlAfter'], 'staged html hash')
    write(HTML, html_after, mode=0o644, replace=True)

    # 3. Verify live disk + local listener HTTP 200 & SHA-256
    need(H(HTML.read_bytes()) == m['htmlAfter'], 'post-write html hash')
    h_res = health(m['assets'])

    coord['shared_release_active'] = False
    coord['needsOperatorRecovery'] = False
    coord['window']['status'] = 'closed'
    coord['window']['result'] = 'VERIFIED'
    coord['window']['verified'] = True
    coord['window']['closedAtUtc'] = now()
    write(COORD, (json.dumps(coord, ensure_ascii=False, indent=2) + '\n').encode(), mode=0o644, replace=True)

    receipt = {
        'status': 'VERIFIED',
        'scope': 'customer-batch-select-20261208',
        'appliedAtUtc': now(),
        'owner': OWNER,
        'manifestSha256': manifest_sha,
        'htmlBefore': m['htmlBefore'],
        'htmlAfter': m['htmlAfter'],
        'assets': m['assets'],
        'health': h_res,
        'rollbackScript': str(STAGE / 'rollback.sh'),
    }
    record('receipt.json', receipt)
    emit(receipt)
except Exception as exc:
    coord['shared_release_active'] = False
    coord['needsOperatorRecovery'] = True
    coord['window']['status'] = 'failed'
    coord['window']['error'] = str(exc)
    coord['window']['closedAtUtc'] = now()
    write(COORD, (json.dumps(coord, ensure_ascii=False, indent=2) + '\n').encode(), mode=0o644, replace=True)
    record('receipt.json', {'status': 'FAILED', 'error': str(exc), 'at': now()})
    raise
