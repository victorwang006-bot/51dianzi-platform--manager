#!/usr/bin/env python3
"""Read the production HTTPS entry and immutable upload assets; no API mutation."""
from pathlib import Path
import argparse,subprocess,time,json
p=argparse.ArgumentParser();p.add_argument('--key',required=True);p.add_argument('--host',required=True);p.add_argument('--receipt',required=True);a=p.parse_args()
remote=r'''import pathlib,json,hashlib,subprocess
m=json.loads(pathlib.Path('/opt/ops/inventory-upload-stability-20261201/manifest.json').read_text());output=[]
for relative,expected in [('',m['htmlAfter'])]+[(x['relative'],x['sha256']) for x in m['assets']]:
 url='https://admin.51dianzi.com/'+relative
 r=subprocess.run(['curl','--silent','--show-error','--fail','--max-time','30','--compressed','--noproxy','*','--resolve','admin.51dianzi.com:443:127.0.0.1','-H','Cache-Control: no-cache',url],capture_output=True,check=True)
 actual=hashlib.sha256(r.stdout).hexdigest();assert actual==expected,('HTTPS entry/asset hash drift',relative,actual,expected)
 output.append({'url':url,'sha256':actual,'bytes':len(r.stdout),'httpSuccess':True})
print(json.dumps({'status':'HTTPS_ENTRY_ASSETS_VERIFIED_READ_ONLY','results':output,'databaseWrites':False}))
'''
ssh=['ssh','-i',a.key,'-o','BatchMode=yes','-o','ConnectTimeout=8','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3',a.host,'python3 -']
for attempt in range(1,4):
 print('Read-only HTTPS verification attempt',attempt,flush=True)
 try:r=subprocess.run(ssh,input=remote,text=True,capture_output=True,timeout=150)
 except subprocess.TimeoutExpired:r=None
 if r is not None and r.returncode==0:
  d=json.loads(r.stdout);Path(a.receipt).write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n');print(json.dumps(d,ensure_ascii=False,indent=2));break
 print(r.stderr[-1000:] if r is not None else 'bounded read-only transfer timeout',flush=True)
 if attempt==3:raise SystemExit('HTTPS verification unavailable; do not repeat apply')
 time.sleep(4)
