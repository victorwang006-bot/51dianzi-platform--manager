#!/usr/bin/env python3
"""Strict-TLS public-origin GET/hash checks only; no login or record writes."""
import argparse,hashlib,json,pathlib,subprocess,time
p=argparse.ArgumentParser();p.add_argument('--via-server',action='store_true');a=p.parse_args()
W=pathlib.Path('/home/ubuntu/inventory-diagnosis/finance-equity-20261202');full=json.loads((W/'package/manifest.json').read_text());m={k:full[k] for k in ['sourceCommit','htmlAfter','assets']}
code='import concurrent.futures,hashlib,json,time,subprocess\nm='+repr(m)+'\n'+r'''
origin='https://admin.51dianzi.com';nonce=str(int(time.time()))
checks=[(origin+path+'?releaseCheck='+nonce,200,m['htmlAfter']) for path in ['/','/operations/finance','/profile']]
checks += [(origin+'/'+x['relative'],200,x['sha256']) for x in m['assets']]
checks += [(origin+'/api/trpc/financeEquity.meta?input=%7B%22json%22%3Anull%7D',401,None),(origin+'/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D',200,None),('https://51dianzi.com/',200,None)]
def run(item):
 url,expected,sha=item;last=None
 for attempt in range(3):
  try:
   response=subprocess.run(['curl','--silent','--show-error','--connect-timeout','10','--max-time','20','-H','Cache-Control: no-cache','-A','51-finance-release-readonly-check','-w','\n%{http_code}\n%{content_type}',url],capture_output=True,timeout=25)
   if response.returncode:raise RuntimeError(response.stderr.decode()[-500:])
   data,statusText,contentTypeText=response.stdout.rsplit(b'\n',2);status=int(statusText);contentType=contentTypeText.decode()
   actual=hashlib.sha256(data).hexdigest()
   if status!=expected:raise RuntimeError('Unexpected HTTP status '+str(status))
   if sha and actual!=sha:raise RuntimeError('Public origin content hash drift')
   if expected==401 and b'UNAUTHORIZED' not in data:raise RuntimeError('Authentication boundary mismatch')
   return {'url':url,'status':status,'bytes':len(data),'sha256':actual,'expectedHashMatched':sha is not None,'contentType':contentType,'ok':True}
  except Exception as error:last=str(error);time.sleep(2)
 return {'url':url,'ok':False,'error':last}
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:results=list(pool.map(run,checks))
r={'status':'PUBLIC_ORIGIN_VERIFIED_READ_ONLY' if all(x['ok'] for x in results) else 'PUBLIC_ORIGIN_CHECK_FAILED','checkedAtEpoch':int(time.time()),'sourceCommit':m['sourceCommit'],'checks':results,'tlsVerificationEnabled':True,'productionWrites':0}
print(json.dumps(r,ensure_ascii=False))
'''
if a.via_server:
 ssh=['ssh','-i','/home/ubuntu/.ssh/51-ecs.pem','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=12','-o','ControlPath=none','root@47.97.108.147','python3 -']
 for attempt in range(3):
  print('Public HTTPS server-side read-only transport',attempt+1,flush=True);result=subprocess.run(ssh,input=code.encode(),capture_output=True,timeout=150)
  if result.returncode==0:r=json.loads(result.stdout);break
  print(result.stderr.decode()[-500:],flush=True);time.sleep(4)
 else:raise SystemExit('Read-only HTTPS inspection transport unavailable')
 r['vantage']='production-server-public-https'
else:
 result=subprocess.run(['python3','-'],input=code.encode(),capture_output=True,timeout=150,check=True);r=json.loads(result.stdout);r['vantage']='manus-sandbox-public-https'
(W/'public-origin-check.json').write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'status':r['status'],'checks':len(r['checks']),'passed':sum(x['ok'] for x in r['checks']),'tlsVerificationEnabled':True,'productionWrites':0,'vantage':r['vantage']},ensure_ascii=False))
for check in r['checks']:
 if not check['ok']:print(check['url'],check['error'])
if r['status']!='PUBLIC_ORIGIN_VERIFIED_READ_ONLY':raise SystemExit(1)
