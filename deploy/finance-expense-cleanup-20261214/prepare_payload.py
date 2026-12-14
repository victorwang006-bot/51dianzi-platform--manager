#!/usr/bin/env python3
import json,hashlib,tarfile,shutil
from pathlib import Path
ROOT=Path('/home/ubuntu/work/finance-expense-cleanup-20261214')
OUT=ROOT/'output'
HERE=Path(__file__).resolve().parent
p=ROOT/'payload';p.mkdir(exist_ok=True)
for f in p.iterdir():
 if f.is_file():f.unlink()
m=json.loads((OUT/'manifest.json').read_text())
h=lambda b:hashlib.sha256(b if isinstance(b,bytes) else b.read_bytes()).hexdigest()
for file,expected in m['sourceHashes'].items():assert h(Path(file))==expected,'SOURCE_CHANGED_AFTER_BUILD'
for name in ['manifest.json','index.html']:shutil.copyfile(OUT/name,p/name)
for name in ['deploy_remote.sh','verify-read.cjs']:shutil.copyfile(HERE/name,p/name)
rehydrate='''from pathlib import Path
import hashlib,json
S=Path('/opt/ops/finance-expense-cleanup-20261214-HEtLx/stage');P=Path('/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public')
m=json.loads((S/'manifest.json').read_text());h=lambda b:hashlib.sha256(b).hexdigest()
assert h((P/'index.html').read_bytes())==m['oldHtmlSha256'],'HTML_DRIFT'
b=(P/m['oldUrl'].lstrip('/')).read_bytes();assert h(b)==m['oldAssetSha256'],'ASSET_DRIFT'
s=b.decode('utf8').encode('utf-16-le');out=[];last=0
for e in sorted(m['patches'],key=lambda e:e['start']):
 a,z=e['start']*2,e['end']*2;assert last<=a<=z<=len(s)
 assert h(s[a:z].decode('utf-16-le').encode('utf8'))==e['oldSha256'],'SLOT_DRIFT'
 out.extend([s[last:a],e['text'].encode('utf-16-le')]);last=z
out.append(s[last:]);result=b''.join(out).decode('utf-16-le').encode('utf8');assert h(result)==m['newAssetSha256'],'RECONSTRUCTION_DRIFT'
assert h((S/'index.html').read_bytes())==m['newHtmlSha256'];(S/'workbench.js').write_bytes(result)
print('FINANCE_EXPENSE_CLEANUP_STAGE_RECONSTRUCTION_PASS')
'''
(p/'rehydrate.py').write_text(rehydrate)
a=ROOT/'release-payload.tgz'
with tarfile.open(a,'w:gz') as t:
 for f in sorted(p.iterdir()):t.add(f,arcname=f.name)
print('FINANCE_EXPENSE_CLEANUP_PAYLOAD',json.dumps({'file':str(a),'sha256':h(a),'bytes':a.stat().st_size}))
