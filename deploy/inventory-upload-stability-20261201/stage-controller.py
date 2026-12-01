#!/usr/bin/env python3
"""Upload an immutable private controller, not production files or data."""
from pathlib import Path
import argparse,base64,hashlib,json,subprocess,time
p=argparse.ArgumentParser();p.add_argument('--key',required=True);p.add_argument('--host',required=True);a=p.parse_args()
code=(Path(__file__).parent/'release-remote.py').read_bytes();sha=hashlib.sha256(code).hexdigest()
remote=r'''import pathlib,base64,hashlib,os,json
p=pathlib.Path('/opt/ops/inventory-upload-stability-20261201/release-remote.py')
p.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
assert str(p.parent)==os.path.realpath(p.parent) and not p.parent.is_symlink()
b=base64.b64decode(PAYLOAD,validate=True)
assert hashlib.sha256(b).hexdigest()==EXPECTED
if p.exists():
 assert not p.is_symlink() and p.is_file() and p.stat().st_nlink==1 and p.read_bytes()==b
else:
 fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
 with os.fdopen(fd,'wb') as f:f.write(b);f.flush();os.fsync(f.fileno())
print(json.dumps({'status':'PRIVATE_CONTROLLER_STAGED_NOT_APPLIED','sha256':hashlib.sha256(p.read_bytes()).hexdigest()}))
'''.replace('PAYLOAD',repr(base64.b64encode(code).decode())).replace('EXPECTED',repr(sha))
ssh=['ssh','-i',a.key,'-o','BatchMode=yes','-o','ConnectTimeout=8','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3',a.host,'python3 -']
for attempt in range(1,4):
 print('Private controller transport attempt',attempt,flush=True)
 try:r=subprocess.run(ssh,input=remote,text=True,capture_output=True,timeout=90)
 except subprocess.TimeoutExpired:r=None
 if r is not None and r.returncode==0:print(r.stdout);break
 print(r.stderr[-1000:] if r is not None else 'bounded timeout; production unchanged',flush=True)
 if attempt==3:raise SystemExit('Private controller staging unavailable')
 time.sleep(4)
