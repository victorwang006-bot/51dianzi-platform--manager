#!/usr/bin/env python3
"""Finite, hash-gated one-expression release; no business/database writes."""
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

OPS = Path('/opt/ops/customer-upload-deflate-20261214-HEtLx-r2')
STAGE = OPS / 'stage'
FRONT = Path('/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front')
ADMIN = FRONT.parent / 'admin'
PUBLIC = Path('/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public')
LIVE = FRONT / 'dist/index.js'


def digest(value):
    return hashlib.sha256(value if isinstance(value, bytes) else Path(value).read_bytes()).hexdigest()


def manifest():
    m = json.loads((STAGE / 'manifest.json').read_text())
    assert m['remotePath'] == str(LIVE)
    assert m['reloadRequired'] == ['dianzi51']
    assert len(m['edits']) == 1
    assert all(m['proofs'].values()), 'MISSING_PROOF'
    assert m['originalWorkbook']['inspectedUsingActualCandidate']
    return m


def processes():
    return {str(p['pm_id']): {'name': p['name'], 'pid': p['pid'], 'status': p['pm2_env']['status']}
            for p in json.loads(subprocess.check_output(['pm2', 'jlist']))}


def atomic_copy(source, target):
    target = Path(target)
    tmp = target.with_name(target.name + '.customer-upload-deflate.tmp')
    shutil.copyfile(source, tmp)
    tmp.chmod(0o644)
    tmp.replace(target)


def prepare():
    m = manifest()
    assert digest(LIVE) == m['oldSha256'], 'FRONT_BASELINE_DRIFT'
    assert not (OPS / 'backup/front-index.js').exists(), 'BACKUP_EXISTS'
    base = LIVE.read_bytes().decode('utf8').encode('utf-16-le')
    edit = m['edits'][0]
    a, z = edit['start'] * 2, edit['end'] * 2
    assert 0 <= a <= z <= len(base)
    old = base[a:z]
    assert digest(old.decode('utf-16-le').encode('utf8')) == edit['oldSha256'], 'SLOT_DRIFT'
    replacement = edit['text'].encode('utf-16-le')
    result = base[:a] + replacement + base[z:]
    assert result[:a] + old + result[a + len(replacement):] == base, 'INVERSE_FAILED'
    result = result.decode('utf-16-le').encode('utf8')
    assert digest(result) == m['newSha256'], 'RECONSTRUCTION_DRIFT'
    (STAGE / 'front-index.js').write_bytes(result)
    subprocess.run(['node', '--input-type=module', '--check'], input=result, check=True, capture_output=True)
    files = [PUBLIC / 'index.html', ADMIN / 'dist/index.js',
             Path('/etc/nginx/conf.d/dianzi51-admin-subdomain.conf'), Path('/root/.pm2/dump.pm2'),
             Path('/opt/releases/20261031-forum-quote-v34/front/dist/public/index.html')]
    files += [PUBLIC / u.lstrip('/') for u in m['protectedAssets']]
    for root in [FRONT / 'runtime', ADMIN / 'runtime']:
        files += [p for p in root.rglob('*') if p.is_file()]
    files += [p for p in (FRONT / 'dist').glob('*worker*') if p.is_file()]
    for path, expected in m['protectedKnownHashes'].items():
        assert digest(path) == expected, 'KNOWN_BASELINE_DRIFT ' + path
    ps = processes()
    assert sum(p['name'] == 'dianzi51' and p['status'] == 'online' for p in ps.values()) == 4
    assert sum(p['name'] == 'dianzi51-admin' and p['status'] == 'online' for p in ps.values()) == 2
    snapshot = {'files': {str(p): digest(p) for p in files if p.is_file()}, 'processes': ps}
    (OPS / 'protected-before.json').write_text(json.dumps(snapshot, indent=2) + '\n')
    print('CUSTOMER_UPLOAD_RECONSTRUCT_SYNTAX_INVERSE_AND_BASELINES_PASS', flush=True)


def backup():
    m = manifest()
    assert digest(LIVE) == m['oldSha256']
    dest = OPS / 'backup/front-index.js'
    assert not dest.exists(), 'BACKUP_EXISTS_NO_OVERWRITE'
    dest.parent.mkdir(exist_ok=True)
    shutil.copy2(LIVE, dest)
    assert digest(dest) == m['oldSha256']
    print('CUSTOMER_UPLOAD_BACKUP_PASS', flush=True)


def install():
    m = manifest()
    assert digest(LIVE) == m['oldSha256'], 'CONCURRENT_FRONT_CHANGE'
    assert digest(STAGE / 'front-index.js') == m['newSha256']
    atomic_copy(STAGE / 'front-index.js', LIVE)
    assert digest(LIVE) == m['newSha256']
    print('CUSTOMER_UPLOAD_FRONT_ONE_EXPRESSION_INSTALLED', flush=True)


def rollback():
    m = manifest()
    assert digest(LIVE) in [m['oldSha256'], m['newSha256']], 'CONCURRENT_CHANGE_NO_ROLLBACK'
    assert digest(OPS / 'backup/front-index.js') == m['oldSha256'], 'BACKUP_DRIFT'
    atomic_copy(OPS / 'backup/front-index.js', LIVE)
    subprocess.run(['pm2', 'reload', 'dianzi51'], check=True)
    print('CUSTOMER_UPLOAD_ROLLBACK_COMPLETE', flush=True)


def postcheck():
    m = manifest()
    assert digest(LIVE) == m['newSha256'], 'INSTALLED_FRONT_DRIFT'
    before = json.loads((OPS / 'protected-before.json').read_text())
    for path, expected in before['files'].items():
        assert digest(path) == expected, 'PROTECTED_FILE_CHANGED ' + path
    current = processes()
    assert set(current) == set(before['processes']), 'PROCESS_TOPOLOGY_CHANGED'
    reloaded = []
    for key, old in before['processes'].items():
        new = current[key]
        assert new['name'] == old['name']
        if old['name'] == 'dianzi51':
            assert new['status'] == 'online' and new['pid'] != old['pid'], 'RELOAD_OR_HEALTH_FAILED'
            reloaded.append({'id': key, 'name': new['name'], 'oldPid': old['pid'], 'newPid': new['pid']})
        else:
            assert new == old, 'UNRELATED_PROCESS_CHANGED ' + old['name']
    for host in ['admin.51dianzi.com', '51dianzi.com']:
        dest = OPS / (host + '-auth-health.json')
        subprocess.run(['curl', '-A', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36', '--retry', '3', '--retry-all-errors', '--max-time', '35', '-fsS',
                        'https://' + host + '/api/trpc/auth.me', '-o', str(dest)], check=True)
        data = json.loads(dest.read_text())
        assert 'result' in data and 'error' not in data, 'PUBLIC_HEALTH_FAILED ' + host
    dest = OPS / 'public-index.html'
    subprocess.run(['curl', '-A', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36', '--retry', '3', '--retry-all-errors', '--max-time', '35', '-fsS',
                    'https://admin.51dianzi.com/', '-o', str(dest)], check=True)
    assert digest(dest) == before['files'][str(PUBLIC / 'index.html')], 'PUBLIC_HTML_CHANGED'
    (OPS / 'process-reload-evidence.json').write_text(json.dumps(reloaded, indent=2) + '\n')
    print('CUSTOMER_UPLOAD_PUBLIC_HEALTH_PROTECTED_RUNTIME_AND_FOUR_NECESSARY_RELOADS_PASS', flush=True)


if __name__ == '__main__':
    {'prepare': prepare, 'backup': backup, 'install': install, 'rollback': rollback, 'postcheck': postcheck}[sys.argv[1]]()
