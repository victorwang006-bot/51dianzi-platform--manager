#!/usr/bin/env python3
"""Hash-gated finite release operations; never writes business data."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

OPS = Path('/opt/ops/order-entry-shortcuts-20261214-HEtLx')
STAGE = OPS / 'stage'
PUBLIC = Path('/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public')
FRONT = Path('/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front')
ADMIN = FRONT.parent / 'admin'


def digest(value):
    return hashlib.sha256(value if isinstance(value, bytes) else Path(value).read_bytes()).hexdigest()


def load(name):
    return json.loads((STAGE / name).read_text())


def atomic_copy(src, dst):
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + '.order-entry-shortcuts.tmp')
    shutil.copyfile(src, tmp)
    tmp.chmod(0o644)
    tmp.replace(dst)


def backend_records():
    for item in load('backend-manifest.json')['files']:
        path = Path(item['remotePath'])
        assert path.is_relative_to(FRONT) or path.is_relative_to(ADMIN), 'UNEXPECTED_BACKEND_TARGET'
        relative = Path(item['stageFile'])
        assert not relative.is_absolute() and '..' not in relative.parts, 'INVALID_STAGE_PATH'
        stage = STAGE / relative
        yield item, path, stage


def asset_records():
    manifest = load('frontend-manifest.json')
    for item in manifest['assets']:
        assert item['oldUrl'].startswith('/assets/') and item['newUrl'].startswith('/assets/')
        yield item, PUBLIC / item['oldUrl'].lstrip('/'), PUBLIC / item['newUrl'].lstrip('/'), STAGE / item['outputFile']


def apply_patches(base, patches, old_hash, new_hash):
    assert digest(base) == old_hash, 'RECONSTRUCTION_BASELINE_DRIFT'
    text = base.decode('utf-8').encode('utf-16-le')
    patches = sorted(patches, key=lambda x: x['start'])
    previous = 0
    pieces = []
    for item in patches:
        start, end = item['start'] * 2, item['end'] * 2
        assert previous <= start <= end <= len(text), 'INVALID_OR_OVERLAPPING_PATCH'
        original = text[start:end].decode('utf-16-le').encode('utf-8')
        assert digest(original) == item['oldSha256'], 'SLOT_HASH_DRIFT'
        pieces.extend([text[previous:start], item['text'].encode('utf-16-le')])
        previous = end
    pieces.append(text[previous:])
    result = b''.join(pieces).decode('utf-16-le').encode('utf-8')
    assert digest(result) == new_hash, 'RECONSTRUCTED_HASH_MISMATCH'
    return result


def check_syntax(file):
    subprocess.run(['node', '--input-type=module', '--check'], input=file.read_bytes(), check=True, capture_output=True)


def rehydrate():
    frontend = load('frontend-manifest.json')
    assert digest(PUBLIC / 'index.html') == frontend['oldHtmlSha256'], 'HTML_BASELINE_DRIFT'
    patches = {p['kind']: p for p in load('frontend-patches.json')}
    for item, old, new, stage in asset_records():
        stage.write_bytes(apply_patches(old.read_bytes(), patches[item['kind']]['patches'], item['oldHash'], item['newHash']))
        check_syntax(stage)
    for item, live, stage in backend_records():
        stage.parent.mkdir(parents=True, exist_ok=True)
        stage.write_bytes(apply_patches(live.read_bytes(), item['edits'], item['oldSha256'], item['newSha256']))
        check_syntax(stage)
    assert digest(STAGE / 'index.html') == frontend['newHtmlSha256'], 'STAGE_HTML_DRIFT'
    print('ORDER_ENTRY_RECONSTRUCTION_AND_SYNTAX_PASS', flush=True)


def check(mode):
    frontend = load('frontend-manifest.json')
    backend = load('backend-manifest.json')
    assert backend['sourcesReadyAcknowledged'] and not backend['fullBuildUsed']
    assert all(f['exactInverse'] for f in backend['files']), 'BACKEND_INVERSE_PROOF_MISSING'
    assert all(a['proofs']['exactInverse'] and a['proofs']['allOutsideSlotsByteIdentical'] for a in frontend['assets'])
    assert all(frontend['proofs'][key] for key in ['noBusinessWrites', 'noDatabaseMigration', 'noNewProvider', 'noNewToastContainer', 'htmlExactInverse'])
    assert len(frontend['providerSmokes']) == 2 and all(s['pass'] and s['sameProviderStrictIdentity'] and not s['networkRequests'] for s in frontend['providerSmokes'])
    assert set(backend['reloadRequired']) == {'dianzi51', 'dianzi51-admin'}, 'UNEXPECTED_PROCESS_RELOAD'
    assert digest(backend['unchangedAdmin']['path']) == backend['unchangedAdmin']['sha256'], 'ADMIN_MAIN_DRIFT'
    assert digest(PUBLIC / 'index.html') == frontend['newHtmlSha256' if mode == 'new' else 'oldHtmlSha256'], 'LIVE_HTML_DRIFT'
    for item, old, new, stage in asset_records():
        assert digest(old) == item['oldHash'] and digest(stage) == item['newHash'], 'ASSET_DRIFT'
        if mode != 'old':
            assert digest(new) == item['newHash'], 'INSTALLED_ASSET_DRIFT'
    for item, live, stage in backend_records():
        assert digest(live) == item['oldSha256' if mode == 'old' else 'newSha256'], 'BACKEND_DRIFT ' + str(live)
        assert digest(stage) == item['newSha256'], 'STAGED_BACKEND_DRIFT'
    print('ORDER_ENTRY_RELEASE_HASHES_PASS', mode, flush=True)


def process_snapshot():
    raw = json.loads(subprocess.check_output(['pm2', 'jlist']))
    return {str(p['pm_id']): {'name': p['name'], 'pid': p['pid'], 'status': p['pm2_env']['status']} for p in raw}


def snapshot():
    mutable = {str(live) for _, live, _ in backend_records()}
    files = [ADMIN / 'dist/index.js', Path('/opt/releases/20261031-forum-quote-v34/front/dist/public/index.html'), Path('/etc/nginx/conf.d/dianzi51-admin-subdomain.conf'), Path('/root/.pm2/dump.pm2')]
    for root in [FRONT / 'runtime', ADMIN / 'runtime']:
        files.extend(p for p in root.rglob('*') if p.is_file())
    files.extend(p for p in (FRONT / 'dist').glob('*worker*') if p.is_file())
    for _, old, _, _ in asset_records():
        files.append(old)
    state = {'files': {str(p): digest(p) for p in files if p.is_file() and str(p) not in mutable}, 'processes': process_snapshot(), 'expectedReload': load('backend-manifest.json')['reloadRequired']}
    for name in state['expectedReload']:
        matches = [p for p in state['processes'].values() if p['name'] == name]
        assert matches and all(p['status'] == 'online' for p in matches), 'AFFECTED_SERVICE_NOT_ONLINE'
    (OPS / 'protected-before.json').write_text(json.dumps(state, indent=2) + '\n')
    print('ORDER_ENTRY_PROTECTED_SNAPSHOT_SAVED', len(state['files']), flush=True)


def backup():
    root = OPS / 'backup'
    assert not (root / 'backup-manifest.json').exists(), 'BACKUP_EXISTS_NO_OVERWRITE'
    root.mkdir(parents=True, exist_ok=True)
    records = []
    frontend = load('frontend-manifest.json')
    pairs = [(PUBLIC / 'index.html', frontend['oldHtmlSha256'], frontend['newHtmlSha256'])]
    pairs += [(live, item['oldSha256'], item['newSha256']) for item, live, _ in backend_records()]
    for index, (live, old_hash, new_hash) in enumerate(pairs):
        assert digest(live) == old_hash
        dest = root / ('%02d-' % index + live.name)
        shutil.copy2(live, dest)
        records.append({'live': str(live), 'backup': str(dest), 'oldHash': old_hash, 'newHash': new_hash})
    (root / 'backup-manifest.json').write_text(json.dumps(records, indent=2) + '\n')
    print('ORDER_ENTRY_BACKUPS_VERIFIED', len(records), flush=True)


def install_assets():
    for item, _, live, stage in asset_records():
        if live.exists():
            assert digest(live) == item['newHash'], 'IMMUTABLE_ASSET_COLLISION'
        else:
            atomic_copy(stage, live)
        assert digest(live) == item['newHash']
    print('ORDER_ENTRY_IMMUTABLE_ASSETS_INSTALLED', flush=True)


def install_backend():
    for item, live, stage in backend_records():
        assert digest(live) == item['oldSha256'], 'CONCURRENT_BACKEND_CHANGE'
        assert digest(stage) == item['newSha256']
        atomic_copy(stage, live)
    print('ORDER_ENTRY_BACKEND_ATOMIC_FILES_INSTALLED', flush=True)


def install_html():
    frontend = load('frontend-manifest.json')
    assert digest(PUBLIC / 'index.html') == frontend['oldHtmlSha256'], 'CONCURRENT_HTML_CHANGE'
    atomic_copy(STAGE / 'index.html', PUBLIC / 'index.html')
    print('ORDER_ENTRY_HTML_ATOMIC_SWITCH_COMPLETE', flush=True)


def rollback():
    records = json.loads((OPS / 'backup/backup-manifest.json').read_text())
    for record in records:
        assert digest(record['live']) in [record['oldHash'], record['newHash']], 'CONCURRENT_CHANGE_NO_AUTOMATIC_ROLLBACK ' + record['live']
        assert digest(record['backup']) == record['oldHash'], 'BACKUP_DRIFT'
    # Roll the UI back first; old UI is compatible with either backend schema.
    for record in records:
        atomic_copy(record['backup'], record['live'])
    for name in load('backend-manifest.json')['reloadRequired']:
        subprocess.run(['pm2', 'reload', name], check=True)
    print('ORDER_ENTRY_ROLLBACK_COMPLETE', flush=True)


def postcheck():
    check('new')
    before = json.loads((OPS / 'protected-before.json').read_text())
    for file, expected in before['files'].items():
        assert digest(file) == expected, 'PROTECTED_FILE_CHANGED ' + file
    current = process_snapshot()
    assert set(current) == set(before['processes']), 'PROCESS_TOPOLOGY_CHANGED'
    reloaded = []
    for key, old in before['processes'].items():
        new = current[key]
        assert new['name'] == old['name']
        if old['name'] in before['expectedReload']:
            assert new['status'] == 'online' and new['pid'] != old['pid'], 'EXPECTED_RELOAD_OR_HEALTH_MISSING'
            reloaded.append({'id': key, 'name': new['name'], 'oldPid': old['pid'], 'newPid': new['pid']})
        else:
            assert new == old, 'UNRELATED_PROCESS_CHANGED ' + old['name']
    frontend = load('frontend-manifest.json')
    urls = [('https://admin.51dianzi.com/', frontend['newHtmlSha256'], 'public-index.html')]
    urls += [('https://admin.51dianzi.com' + a['newUrl'], a['newHash'], 'public-' + a['outputFile']) for a in frontend['assets']]
    for url, expected, file in urls:
        dest = OPS / file
        subprocess.run(['curl', '-A', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36', '--retry', '3', '--retry-all-errors', '--max-time', '35', '-fsS', url, '-o', str(dest)], check=True)
        assert digest(dest) == expected, 'PUBLIC_BYTES_MISMATCH ' + url
    for host in ['admin.51dianzi.com', '51dianzi.com']:
        dest = OPS / (host + '-auth-health.json')
        subprocess.run(['curl', '-A', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36', '--retry', '3', '--retry-all-errors', '--max-time', '25', '-fsS', 'https://' + host + '/api/trpc/auth.me', '-o', str(dest)], check=True)
        payload = json.loads(dest.read_text())
        assert 'result' in payload and 'error' not in payload, 'AUTH_HEALTH_FAILED'
    (OPS / 'process-reload-evidence.json').write_text(json.dumps(reloaded, indent=2) + '\n')
    print('ORDER_ENTRY_PUBLIC_HASHES_PROTECTED_RUNTIME_AND_NECESSARY_RELOAD_PASS', json.dumps({'reloaded': len(reloaded), 'protectedFiles': len(before['files'])}), flush=True)


if __name__ == '__main__':
    actions = {'rehydrate': rehydrate, 'snapshot': snapshot, 'backup': backup, 'install-assets': install_assets, 'install-backend': install_backend, 'install-html': install_html, 'rollback': rollback, 'postcheck': postcheck}
    mode = sys.argv[1]
    if mode.startswith('check-'):
        check(mode[6:])
    else:
        actions[mode]()
