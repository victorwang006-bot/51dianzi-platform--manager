#!/usr/bin/env python3
"""Finite SSH handoff. Credentials are supplied by an explicit private key path."""
from pathlib import Path
import argparse,base64,gzip,hashlib,json,subprocess,time
p=argparse.ArgumentParser();p.add_argument('operation',choices=['stage','apply','verify']);p.add_argument('--candidate',required=True);p.add_argument('--key',required=True);p.add_argument('--host',required=True);p.add_argument('--receipt',required=True);a=p.parse_args()
root=Path(a.candidate);code=(Path(__file__).parent/'release-remote.py').read_text()
ssh=['ssh','-i',a.key,'-o','BatchMode=yes','-o','ConnectTimeout=8','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3',a.host]
controller='/opt/ops/inventory-upload-stability-20261201/release-remote.py'
controllerHash=hashlib.sha256(code.encode()).hexdigest()
command='test "$(sha256sum '+controller+' | cut -d " " -f 1)" = '+controllerHash+' && python3 '+controller+' '+a.operation
payload=b''
if a.operation=='stage':
 m=json.loads((root/'manifest.json').read_text());files={}
 for n in ['after-front.js','after-admin.html']+[x['relative']for x in m['assets']]:files[n]=base64.b64encode((root/'package'/n).read_bytes()).decode()
 payload=gzip.compress(json.dumps({'manifest':m,'files':files}).encode(),6)
 # Stage writes only private fixed-hash artifacts. It is safe to resume an
 # interrupted stage; apply has a durable attempt marker and is NEVER repeated.
for attempt in range(1,(4 if a.operation!='apply' else 2)):
 print(a.operation,'transport attempt',attempt,flush=True)
 try:r=subprocess.run(ssh+[command],input=payload,capture_output=True,timeout=300 if a.operation=='apply'else 180)
 except subprocess.TimeoutExpired:
  raise SystemExit('Transport timeout. Inspect durable receipt with verify; do not repeat apply.')
 if r.returncode==0:
  Path(a.receipt).write_bytes(r.stdout);print(r.stdout.decode());break
 print(r.stderr.decode()[-3000:],flush=True)
 if a.operation=='apply':raise SystemExit('Apply outcome not confirmed. Use read-only verify/receipt inspection; never resubmit apply.')
 if attempt==3:raise SystemExit('Bounded SSH handoff unavailable')
 time.sleep(4)
