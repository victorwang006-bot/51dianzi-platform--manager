#!/usr/bin/env python3
"""Read-only live snapshot; no production filesystem or database writes."""
import gzip,json,pathlib,subprocess,time,base64,hashlib,re,os
OUT=pathlib.Path('/home/ubuntu/inventory-diagnosis/finance-equity-20261202')
REMOTE=r'''
import pathlib,subprocess,json,hashlib,os,re,datetime,gzip,base64,sys,posixpath
ps=json.loads(subprocess.check_output(['pm2','jlist'],stderr=subprocess.DEVNULL))
procs=[{'id':x['pm_id'],'name':x['name'],'pid':x['pid'],'exec':x['pm2_env']['pm_exec_path'],'cwd':x['pm2_env']['pm_cwd'],'status':x['pm2_env']['status'],'envKeys':sorted(k for k in x['pm2_env'] if k in ['DATABASE_URL','JWT_SECRET','PORTAL_API_KEY','PLATFORM_DB_NAME','BUSINESS_WORKBENCH_MERCHANT_IDS'])} for x in ps]
h=pathlib.Path('/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html');root=h.parent;b=h.read_bytes();text=b.decode()
m=re.search(r'<script[^>]*type="importmap"[^>]*>([\s\S]*?)</script>',text)
mp=json.loads(m.group(1)) if m else {}
files={'index.html':b};queue=set(re.findall(r'(?:src|href)=["\'](/assets/[^"\']+)',text));missing=[]
for v in mp.get('imports',{}).values():
 if isinstance(v,str) and v.startswith('/assets/') and (root/v.lstrip('/')).is_file():queue.add(v)
def resolve(spec,fr):
 key=posixpath.normpath(posixpath.join(posixpath.dirname(fr),spec)) if spec.startswith('.') else spec
 for scope in sorted(mp.get('scopes',{}),key=len,reverse=True):
  if fr.startswith(scope):
   table=mp['scopes'][scope]
   if key in table:return table[key]
   if spec in table:return table[spec]
 return mp.get('imports',{}).get(key,mp.get('imports',{}).get(spec,key))
queue={resolve(u,'/') for u in queue}
seen=set()
while queue:
 u=queue.pop()
 if u in seen:continue
 seen.add(u)
 if not u.startswith('/assets/') or '..' in u.split('/'):raise RuntimeError('unsafe asset')
 f=root/u.lstrip('/')
 if not f.is_file():missing.append(u);continue
 raw=f.read_bytes();files[u.lstrip('/')]=raw
 if f.suffix=='.js':
  for spec in re.findall(r'["\']((?:\./|/assets/)[^"\']+\.(?:js|css))["\']',raw.decode()):queue.add(resolve(spec,u))
 if len(files)>800 or sum(map(len,files.values()))>80*1024*1024:raise RuntimeError('snapshot limit')
apis=[]
for name,target in [('dianzi51-admin','admin-index.js'),('dianzi51','front-index.js')]:
 paths=set(x['exec'] for x in procs if x['name']==name)
 if len(paths)!=1:raise RuntimeError('runtime path not unique')
 path=paths.pop();raw=pathlib.Path(path).read_bytes();files[target]=raw;apis.append({'name':name,'path':os.path.realpath(path),'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)})
cp=pathlib.Path('/opt/ops/51-project-release-coordination-20261027.json');c=json.loads(cp.read_text()) if cp.exists() else {}
meta={'capturedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'processes':procs,'apis':apis,'html':{'path':str(h),'sha256':hashlib.sha256(b).hexdigest(),'bytes':len(b)},'coordination':{'shared_release_active':c.get('shared_release_active'),'needsOperatorRecovery':c.get('needsOperatorRecovery'),'window':c.get('window')},'missingHistoricalOrLiteralReferences':missing,'assets':[{'relative':k,'sha256':hashlib.sha256(v).hexdigest(),'bytes':len(v)} for k,v in files.items()]}
sys.stdout.buffer.write(gzip.compress(json.dumps({'metadata':meta,'files':{k:base64.b64encode(v).decode() for k,v in files.items()}}).encode(),6))
'''
SSH=['ssh','-i','/home/ubuntu/.ssh/51-ecs.pem','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=12','-o','ControlPath=none','-o','ServerAliveInterval=10','root@47.97.108.147','python3 -']
OUT.mkdir(parents=True,exist_ok=True)
for attempt in range(1,4):
 print('read-only live capture transport attempt',attempt,flush=True)
 try:r=subprocess.run(SSH,input=REMOTE.encode(),capture_output=True,timeout=160)
 except subprocess.TimeoutExpired:
  print('Read-only capture timed out; no writes were attempted',flush=True);r=None
 if r and r.returncode==0:
  payload=json.loads(gzip.decompress(r.stdout));break
 if r:print(r.stderr.decode()[-1000:],flush=True)
 if attempt==3:raise SystemExit('Read-only snapshot unavailable after bounded attempts')
 time.sleep(8)
base=OUT/'baseline';base.mkdir(exist_ok=True)
for rel,data in payload['files'].items():
 if rel.startswith('/') or '..' in rel.split('/'):raise RuntimeError('unsafe local snapshot path')
 p=base/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(base64.b64decode(data,validate=True))
(OUT/'live-metadata.json').write_text(json.dumps(payload['metadata'],ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in payload['metadata'].items() if k not in ['assets','missingHistoricalOrLiteralReferences']},ensure_ascii=False,indent=2));print('captured files',len(payload['files']),'retired/literal references',len(payload['metadata']['missingHistoricalOrLiteralReferences']))
