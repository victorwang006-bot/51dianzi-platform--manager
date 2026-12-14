#!/usr/bin/env python3
import hashlib
import json
from pathlib import Path
import shutil
import tarfile

ROOT = Path('/home/ubuntu/work/material-upload-fix-20261214')
HERE = Path(__file__).resolve().parent
OUT = ROOT / 'output'
P = ROOT / 'payload'
P.mkdir(exist_ok=True)
for f in P.iterdir():
    if f.is_file():
        f.unlink()
h = lambda value: hashlib.sha256(value if isinstance(value, bytes) else Path(value).read_bytes()).hexdigest()
m = json.loads((OUT / 'manifest.json').read_text())
assert h(m['sourceFile']) == m['sourceSha256'], 'SOURCE_CHANGED_AFTER_BUILD'
assert h(OUT / 'front-index.js') == m['newSha256']
public = '/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public'
release = '/opt/releases/20261110-customer-workbench-b7f3a2a7e317'
m['protectedKnownHashes'] = {
    public + '/index.html': '70b062861c3195d26e5a8244823f3bb80e6939b4b6189bb7928b92f673d2fe04',
    release + '/admin/dist/index.js': '254bf314a301dc19c027244e201bceded4873b6b78e6b46ec377d9b7eb19acfa',
    release + '/front/runtime/inboundPackage.8a83e667380a6daf0490420f.runtime.mjs': '6c425cec1383dd7feca67500fc6889e5f38e28bf8b422d7f1ca9430679ac672e',
    release + '/admin/runtime/companyStock.contracts.fc44d6288019533ae514d4cc15066ad4b8d2cc9a1c82a9ebc544f4190dc41d6a.runtime.mjs': 'e0c83efc28de49084181cb790edde1e246340f30c2c497cc316654e635e46f60',
    public + '/assets/BusinessWorkbenchPage-order-action-buttons-20261214-4231f2d366050612b7d1285b.js': '4231f2d366050612b7d1285b7b7758757ab38cb5df5f7cc10db40b3a82d47f8c',
    public + '/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/index-order-entry-shortcuts-20261214-e928d03dea067b2662cd0fdb.js': 'e928d03dea067b2662cd0fdbc95064ca0db0245667f69941033b6baf56d1be64',
    public + '/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/OperationsFinance-payroll-monthly-20261214-edc036868aa2f2cb1c0edc01.js': 'edc036868aa2f2cb1c0edc01a16b224272b76adf0fe3b1caa0e125cd526b82a0',
}
m['protectedAssets'] = [p[len(public):] for p in m['protectedKnownHashes'] if p.startswith(public + '/assets/')]
(P / 'manifest.json').write_text(json.dumps(m, indent=2) + '\n')
for name in ['release_ops.py', 'deploy_remote.sh']:
    shutil.copyfile(HERE / name, P / name)
read = (HERE.parent / 'finance-expense-cleanup-20261214/verify-read.cjs').read_text()
read = read.replace('FINANCE_EXPENSE_CLEANUP', 'CUSTOMER_UPLOAD_DEFLATE').replace('finance-expense-cleanup-read', 'customer-upload-deflate-read')
(P / 'verify-read.cjs').write_text(read)
a = ROOT / 'release-payload.tgz'
with tarfile.open(a, 'w:gz') as archive:
    for f in sorted(P.iterdir()):
        archive.add(f, arcname=f.name)
print('CUSTOMER_UPLOAD_DEFLATE_PAYLOAD', json.dumps({'file': str(a), 'sha256': h(a), 'bytes': a.stat().st_size}))
