#!/usr/bin/env python3
"""Finite stage/apply/verify SSH transport; credentials never enter logs or payloads."""
import argparse,base64,gzip,hashlib,json,pathlib,shlex,subprocess,time
p=argparse.ArgumentParser();p.add_argument('operation',choices=['stage','apply','verify']);p.add_argument('--package',required=True);p.add_argument('--receipt',required=True);a=p.parse_args()
root=pathlib.Path(a.package);source=pathlib.Path(__file__).with_name('release-remote.py').read_bytes();sha=hashlib.sha256(source).hexdigest()
SSH=['ssh','-i','/home/ubuntu/.ssh/51-ecs.pem','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=12','-o','ControlPath=none','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3','root@47.97.108.147']
controller='/opt/ops/finance-equity-20261202/release-remote.py'
if a.operation=='stage':
 bootstrap=r'''import os,pathlib,json,base64,hashlib
p=pathlib.Path('/opt/ops/finance-equity-20261202');p.mkdir(parents=True,exist_ok=True,mode=0o700)
assert not p.is_symlink() and p.stat().st_uid==os.getuid();os.chmod(p,0o700)
f=p/'release-remote.py';data=base64.b64decode(json.loads(__import__('sys').stdin.read())['code'])
if f.exists():assert f.is_file() and not f.is_symlink() and f.stat().st_nlink==1 and f.read_bytes()==data,'Controller differs; inspect before replacing'
else:
 fd=os.open(f,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
 with os.fdopen(fd,'wb') as o:o.write(data);o.flush();os.fsync(o.fileno())
print('Private release controller hash verified')
'''
 for attempt in range(1,4):
  print('Private stage controller transport attempt',attempt,flush=True)
  r=subprocess.run(SSH+['python3 -c '+shlex.quote(bootstrap)],input=json.dumps({'code':base64.b64encode(source).decode()}).encode(),capture_output=True,timeout=50)
  if r.returncode==0:break
  print(r.stderr.decode()[-1500:],flush=True)
  if attempt==3:raise SystemExit('Cannot prepare private controller')
  time.sleep(6)
 manifest=json.loads((root/'manifest.json').read_text());files={}
 for rel in manifest['stagedFiles']:
  f=root/rel;files[rel]=base64.b64encode(f.read_bytes()).decode()
 payload=gzip.compress(json.dumps({'manifest':manifest,'files':files}).encode(),6)
else:payload=b''
command='test "$(sha256sum '+controller+' | cut -d " " -f 1)" = '+sha+' && python3 '+controller+' '+a.operation
for attempt in range(1,4 if a.operation!='apply' else 2):
 print(a.operation,'transport attempt',attempt,flush=True)
 try:r=subprocess.run(SSH+[command],input=payload,capture_output=True,timeout=340 if a.operation=='apply' else 180)
 except subprocess.TimeoutExpired:raise SystemExit('Transport timeout; inspect durable receipt with verify. Do not repeat apply.')
 if r.returncode==0:
  pathlib.Path(a.receipt).write_bytes(r.stdout);print(r.stdout.decode());break
 print(r.stderr.decode()[-2500:],flush=True)
 if a.operation=='apply':raise SystemExit('Apply not confirmed; inspect private receipt. Never resubmit apply.')
 if attempt==3:raise SystemExit('Bounded read-only/stage transport unavailable')
 time.sleep(6)
