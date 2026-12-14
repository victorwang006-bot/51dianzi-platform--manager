#!/usr/bin/env python3
"""Package only hash-verified patches, HTML and finite deployment tools."""
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import tarfile

HERE = Path(__file__).resolve().parent
ROOT = Path('/home/ubuntu/work/order-entry-shortcuts-20261214')
OUT = ROOT / 'output'
PAYLOAD = ROOT / 'payload'
BACKEND_OUT = OUT / 'backend'


def sha(data):
    return hashlib.sha256(data if isinstance(data, bytes) else Path(data).read_bytes()).hexdigest()


def load(file):
    return json.loads(Path(file).read_text())


spec = importlib.util.spec_from_file_location('release_ops', HERE / 'release_ops.py')
ops = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ops)
frontend = load(OUT / 'frontend-manifest.json')
backend = load(BACKEND_OUT / 'backend-manifest.json')
assert backend['sourcesReadyAcknowledged'] and not backend['fullBuildUsed']
assert len(frontend['providerSmokes']) == 2 and all(s['pass'] for s in frontend['providerSmokes'])
for file, expected in frontend['sourceHashes'].items():
    assert sha(file) == expected, 'FRONTEND_SOURCE_CHANGED_AFTER_BUILD ' + file
for file, expected in backend['sourceHashes'].items():
    assert sha(Path(backend['sourceRoot']) / file) == expected, 'BACKEND_SOURCE_CHANGED_AFTER_BUILD ' + file
patches = {p['kind']: p for p in load(OUT / 'frontend-patches.json')}
for item in frontend['assets']:
    baseline = ROOT / 'baseline' / item['outputFile']
    result = ops.apply_patches(baseline.read_bytes(), patches[item['kind']]['patches'], item['oldHash'], item['newHash'])
    assert result == (OUT / item['outputFile']).read_bytes(), 'LOCAL_FRONTEND_RECONSTRUCTION_MISMATCH'
for i, item in enumerate(backend['files']):
    result = ops.apply_patches(Path(item['baseline']).read_bytes(), item['edits'], item['oldSha256'], item['newSha256'])
    assert result == Path(item['candidate']).read_bytes(), 'LOCAL_BACKEND_RECONSTRUCTION_MISMATCH'
    item['stageFile'] = 'backend/%02d-%s' % (i, Path(item['remotePath']).name)
if PAYLOAD.exists():
    shutil.rmtree(PAYLOAD)
PAYLOAD.mkdir()
for name in ['index.html', 'frontend-manifest.json', 'frontend-patches.json']:
    shutil.copyfile(OUT / name, PAYLOAD / name)
(PAYLOAD / 'backend-manifest.json').write_text(json.dumps(backend, ensure_ascii=False, indent=2) + '\n')
for name in ['release_ops.py', 'deploy_remote.sh', 'verify-read.cjs']:
    shutil.copyfile(HERE / name, PAYLOAD / name)
archive = ROOT / 'release-payload.tgz'
with tarfile.open(archive, 'w:gz') as tar:
    for file in sorted(PAYLOAD.iterdir()):
        tar.add(file, arcname=file.name)
summary = {'payload': str(archive), 'sha256': sha(archive), 'bytes': archive.stat().st_size, 'frontendAssets': len(frontend['assets']), 'frontendSlots': sum(len(a['patches']) for a in frontend['assets']), 'backendFiles': len(backend['files']), 'backendSlots': sum(f['replacementCount'] for f in backend['files']), 'localUtf16PatchReconstructionPass': True, 'noBusinessDataIncluded': True}
(ROOT / 'analysis/payload-summary.json').write_text(json.dumps(summary, indent=2) + '\n')
print('ORDER_ENTRY_PAYLOAD_LOCAL_RECONSTRUCTION_PASS', json.dumps(summary), flush=True)
