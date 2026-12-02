#!/usr/bin/env python3
"""Fixed finance/equity candidate; additive DDL only; never writes business records."""
import base64,datetime,fcntl,gzip,hashlib,json,os,pathlib,re,subprocess,sys,urllib.request,urllib.error
STAGE=pathlib.Path('/opt/ops/finance-equity-20261202')
COORD=pathlib.Path('/opt/ops/51-project-release-coordination-20261027.json')
ADMIN=pathlib.Path('/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/dist/index.js')
FRONT=pathlib.Path('/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js')
HTML=pathlib.Path('/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html')
ROOT=HTML.parent
ECO=pathlib.Path('/opt/config/dianzi51-admin/ecosystem.config.cjs')
RUNTIME=pathlib.Path('/opt/config/dianzi51-admin/runtime.env')
OWNER='qpPeLeWuoPClNVJeL7iz0s'
IDS={191,192}
def H(b):return hashlib.sha256(b).hexdigest()
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def need(value,message):
 if not value:raise RuntimeError(message)
def safe(p):
 need(p.is_absolute() and str(p)==os.path.realpath(p),'path alias: '+str(p))
 if p.exists():need(not p.is_symlink() and p.is_file() and p.stat().st_nlink==1,'not a regular private file: '+str(p))
def write(p,data,mode=0o600,replace=False):
 safe(p);p.parent.mkdir(parents=True,exist_ok=True);tmp=p.with_name(p.name+'.tmp-'+str(os.getpid()))
 fd=os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,mode)
 try:
  with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())
  if not replace:need(not p.exists(),'already exists '+str(p))
  os.replace(tmp,p);d=os.open(p.parent,os.O_RDONLY|os.O_DIRECTORY);os.fsync(d);os.close(d)
 finally:
  if tmp.exists():tmp.unlink()
def record(name,data):write(STAGE/name,(json.dumps(data,ensure_ascii=False,indent=2)+'\n').encode(),replace=True)
def processes():
 return [{'id':p['pm_id'],'name':p['name'],'exec':p['pm2_env']['pm_exec_path'],'pid':p['pid'],'status':p['pm2_env']['status']} for p in json.loads(subprocess.check_output(['pm2','jlist'],stderr=subprocess.DEVNULL))]
def request(url,host):
 req=urllib.request.Request(url,headers={'Host':host,'Cache-Control':'no-cache'})
 try:
  with urllib.request.urlopen(req,timeout=12) as r:return r.status,r.read(24*1024*1024)
 except urllib.error.HTTPError as e:return e.code,e.read(1024*1024)
def health(expected_html):
 out={}
 for url,host in [('http://127.0.0.1:3000/','51dianzi.com'),('http://127.0.0.1:3001/','admin.51dianzi.com'),('http://127.0.0.1/','admin.51dianzi.com')]:
  status,data=request(url,host);need(status==200,'HTTP health failure '+host)
  if host=='admin.51dianzi.com':need(H(data)==expected_html,'admin HTML source mismatch')
  out[url]={'status':status,'sha256':H(data),'bytes':len(data)}
 status,data=request('http://127.0.0.1:3001/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D','admin.51dianzi.com');need(status==200,'existing auth.me unavailable');out['auth.me']={'status':status}
 return out
def module_probe():
 # Constructing the router performs no SQL or network IO. Packages are the exact existing admin packages.
 code="""import {initTRPC} from '@trpc/server';import {createFinanceEquityRouter} from %s;const t=initTRPC.create();let io=0;const r=createFinanceEquityRouter({router:t.router,procedure:t.procedure,database:async()=>{io++;throw Error('IO forbidden in construction')}});console.log(JSON.stringify({procedures:Object.keys(r._def.procedures),databaseCalls:io}));""" % json.dumps(str(STAGE/'backend'/MANIFEST['backendModule']['relative']))
 p=subprocess.run(['node','--input-type=module'],input=code.encode(),cwd=str(STAGE),capture_output=True,timeout=30)
 need(p.returncode==0,'new module package/load probe failed (details private)');result=json.loads(p.stdout);need(result['databaseCalls']==0 and set(result['procedures'])=={'meta','workspace','mine','mutate','grant'},'new module contract mismatch');return result
def database_preflight():
 for path in [ECO,RUNTIME]:
  safe(path);s=path.stat();need(s.st_uid==0 and s.st_mode&0o777==0o600,'configuration ownership/mode mismatch')
 code="""import {databaseUrlFromEcosystem} from %s;import mysql from 'mysql2/promise';import {createRequire} from 'node:module';import {execFileSync} from 'node:child_process';const require=createRequire(import.meta.url),eco=require(%s),apps=eco.apps.filter(a=>a.name==='dianzi51-admin');if(apps.length!==1)throw Error('config app mismatch');const ds=await databaseUrlFromEcosystem(%s);if(new URL(ds).pathname!=='/dianzi51_admin')throw Error('database target mismatch');const ps=JSON.parse(execFileSync('pm2',['jlist'],{stdio:['ignore','pipe','ignore']})),live=ps.filter(p=>p.name==='dianzi51-admin');if(live.length!==2||live.some(p=>![191,192].includes(p.pm_id)))throw Error('admin instance mismatch');for(const key of ['DATABASE_URL','JWT_SECRET','PORTAL_API_KEY'])if(!apps[0].env[key]||live.some(p=>p.pm2_env[key]!==apps[0].env[key]))throw Error('live/config credential mismatch');const conn=await mysql.createConnection(ds);try{const [db]=await conn.query('SELECT DATABASE() name');if(db[0].name!=='dianzi51_admin')throw Error('connected database mismatch');const [tables]=await conn.query("SELECT COUNT(*) n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('finance_equity_years','finance_equity_grants','finance_equity_audits')");if(Number(tables[0].n)!==0)throw Error('unexpected existing finance tables; inspect before additive deployment');console.log(JSON.stringify({database:'dianzi51_admin',existingFinanceTables:0,liveDatabaseAndCredentialsMatch:true,adminInstanceIds:[191,192],sqlWrites:0}));}finally{await conn.end();}""" % (json.dumps(str(STAGE/'scripts/apply-finance-equity-schema.mjs')),json.dumps(str(ECO)),json.dumps(str(ECO)))
 p=subprocess.run(['node','--input-type=module'],input=code.encode(),cwd=str(STAGE),capture_output=True,timeout=45)
 if p.returncode:write(STAGE/'database-preflight-error.log',p.stderr,replace=True);raise RuntimeError('pre-DDL database/config preflight failed; no schema applied; details private')
 result=json.loads(p.stdout);record('database-preflight.json',result);return result
def database_readonly_probe(require_empty=True):
 # Fixed read-only calls against the new module and real native account lifecycle. No login, role, payment or business-record mutations.
 code="""import {initTRPC} from '@trpc/server';import mysql from 'mysql2/promise';import {drizzle} from 'drizzle-orm/mysql2';import {createRequire} from 'node:module';import {createFinanceEquityRouter} from %s;
const require=createRequire(import.meta.url),eco=require(%s),apps=eco.apps.filter(x=>x.name==='dianzi51-admin');if(apps.length!==1)throw Error('config app mismatch');const ds=apps[0].env.DATABASE_URL;if(new URL(ds).pathname!='/dianzi51_admin')throw Error('database target mismatch');const conn=await mysql.createConnection(ds);const pool=mysql.createPool(ds);try{
const [db]=await conn.query('SELECT DATABASE() name');if(db[0].name!=='dianzi51_admin')throw Error('database target mismatch');const tables=['finance_equity_years','finance_equity_grants','finance_equity_audits'];const before={};for(const table of tables){const [r]=await conn.query('SELECT COUNT(*) n FROM '+table);before[table]=Number(r[0].n);}
const [actors]=await conn.query("SELECT id,status,sessionVersion,adminRole FROM admin_users WHERE status='active' AND NOT EXISTS(SELECT 1 FROM admin_staff_archives ar WHERE ar.adminUserId=admin_users.id) ORDER BY id");const sup=actors.find(x=>x.adminRole==='super_admin'),staff=actors.find(x=>x.adminRole==='merchant_mgr');if(!sup||!staff)throw Error('read-only lifecycle fixtures absent');const t=initTRPC.create(),router=createFinanceEquityRouter({router:t.router,procedure:t.procedure,database:async()=>drizzle(pool)});const context=a=>({user:{role:'admin'},adminAccount:a});const sc=router.createCaller(context(sup)),ec=router.createCaller(context(staff));const meta=await sc.meta(),workspace=await sc.workspace({year:2026}),mine=await ec.mine({year:2026}),staffMeta=await ec.meta();if(!meta.canRead||!meta.isSuper||staffMeta.canRead||staffMeta.employees||staffMeta.grants)throw Error('role projection mismatch');let denied=false;try{await ec.workspace({year:2026});}catch(e){denied=e.code==='FORBIDDEN';}if(!denied)throw Error('employee company financial read was not denied');const after={};for(const table of tables){const [r]=await conn.query('SELECT COUNT(*) n FROM '+table);after[table]=Number(r[0].n);}if(JSON.stringify(before)!==JSON.stringify(after))throw Error('read-only probe wrote records');if(%s && Object.values(after).some(x=>x!==0))throw Error('new tables not empty');console.log(JSON.stringify({database:'dianzi51_admin',tables:after,metaRead:true,employeeOwnRead:true,employeeCompanyDenied:true,employeeCompanyFieldsHidden:true,workspaceRevision:workspace.revision,businessWrites:0,grantsCreated:0}));
}finally{await conn.end();await pool.end();}""" % (json.dumps(str(STAGE/'backend'/MANIFEST['backendModule']['relative'])),json.dumps(str(ECO)),'true' if require_empty else 'false')
 p=subprocess.run(['node','--input-type=module'],input=code.encode(),cwd=str(STAGE),capture_output=True,timeout=45)
 if p.returncode:write(STAGE/'database-probe-error.log',p.stderr,replace=True);raise RuntimeError('read-only database/module probe failed; details private')
 return json.loads(p.stdout)
def assets_ok(m):
 for a in m['assets']:need(H((ROOT/a['relative']).read_bytes())==a['sha256'],'new asset hash mismatch '+a['relative'])
 for a in m['protectedAssets']:need(H((ROOT/a['relative']).read_bytes())==a['sha256'],'existing static asset modified '+a['relative'])
def emit(value):
 try:print(json.dumps(value,ensure_ascii=False),flush=True)
 except BrokenPipeError:pass
mode=sys.argv[1]
if mode=='stage':
 STAGE.mkdir(parents=True,exist_ok=True,mode=0o700);need(not STAGE.is_symlink() and STAGE.stat().st_uid==os.getuid(),'untrusted stage');os.chmod(STAGE,0o700)
 raw=sys.stdin.buffer.read(32*1024*1024);need(len(raw)<32*1024*1024,'payload too large');payload=json.loads(gzip.decompress(raw));m=payload['manifest'];MANIFEST=m
 need(m['owner']==OWNER and m['adminTarget']==str(ADMIN) and m['htmlTarget']==str(HTML) and m['frontTarget']==str(FRONT),'release target mismatch')
 expected={'after-admin.js':m['adminAfter'],'after-admin.html':m['htmlAfter'],'backend/'+m['backendModule']['relative']:m['backendModule']['sha256']}
 need(bool(re.fullmatch(r'finance-equity-[a-f0-9]{64}\.mjs',m['backendModule']['relative'])),'backend module scope')
 for a in m['assets']:
  rel=a['relative'];need(rel.startswith('assets/') and '..' not in rel.split('/') and re.fullmatch(r'[A-Za-z0-9_./-]+\.(js|css)',rel),'asset scope');expected['public/'+rel]=a['sha256']
 for s in m['scripts']:
  need(s['relative'] in ['scripts/apply-finance-equity-schema.mjs','scripts/apply-admin-organization-schema.mjs'],'migration script scope');expected[s['relative']]=s['sha256']
 need(set(expected)==set(payload['files']),'unexpected staged payload file')
 for rel,sha in expected.items():
  data=base64.b64decode(payload['files'][rel],validate=True);need(H(data)==sha,'candidate checksum mismatch')
  p=STAGE/rel
  if p.exists():need(H(p.read_bytes())==sha,'staged candidate drift')
  else:write(p,data)
 modules=STAGE/'node_modules';target=ADMIN.parent.parent/'node_modules';need(target.is_dir(),'original admin node_modules absent')
 if modules.is_symlink():need(os.path.realpath(modules)==os.path.realpath(target),'stage package path mismatch')
 else:need(not modules.exists(),'untrusted stage package path');os.symlink(str(target),str(modules))
 record('manifest.json',m);probe=module_probe();record('module-stage-probe.json',probe);emit({'status':'STAGED_NOT_APPLIED','manifestSha256':H((STAGE/'manifest.json').read_bytes()),'moduleProbe':probe,'databaseWrites':False});sys.exit(0)
MANIFEST=json.loads((STAGE/'manifest.json').read_text());m=MANIFEST
if mode=='verify':
 r=json.loads((STAGE/'receipt.json').read_text());need(r['status']=='VERIFIED','release is not verified');need(H(ADMIN.read_bytes())==m['adminAfter'] and H(FRONT.read_bytes())==m['frontUnchanged'] and H(HTML.read_bytes())==m['htmlAfter'],'live pointer hash drift');assets_ok(m)
 emit({'status':'VERIFIED_READ_ONLY','receipt':r,'health':health(m['htmlAfter']),'processes':processes()});sys.exit(0)
need(mode=='apply','unknown mode');locks=[]
for p in ['/var/lock/51dianzi-release.lock','/var/lock/dianzi51-public-deploy.lock','/var/lock/dianzi51-production-code.lock']:
 fd=os.open(p,os.O_RDWR|os.O_CREAT|os.O_NOFOLLOW,0o600);fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB);locks.append(fd)
need(not (STAGE/'attempt.json').exists(),'prior apply attempt: inspect receipt; never repeat apply')
coord=json.loads(COORD.read_text()) if COORD.exists() else {};window=coord.get('window') or {}
need(not coord.get('shared_release_active') and not coord.get('needsOperatorRecovery') and (not window or bool(window.get('closedAtUtc')) or window.get('status') in ['verified','closed','completed']),'other active release')
for p,sha in [(ADMIN,m['adminBefore']),(HTML,m['htmlBefore']),(FRONT,m['frontUnchanged'])]:safe(p);need(H(p.read_bytes())==sha,'baseline CAS drift '+str(p))
before=processes();admins=[p for p in before if p['name']=='dianzi51-admin'];need({p['id'] for p in admins}==IDS and all(p['exec']==str(ADMIN) and p['status']=='online' for p in admins),'admin runtime mismatch');health(m['htmlBefore'])
need(RUNTIME.is_file() and not RUNTIME.is_symlink(),'existing runtime credentials absent');envhash=H(RUNTIME.read_bytes())
# The migration helper will independently verify ownership/mode and exact dianzi51-admin app selection.
dbpreflight=database_preflight()
for a in m['protectedAssets']:need(H((ROOT/a['relative']).read_bytes())==a['sha256'],'existing asset preflight drift')
record('attempt.json',{'at':now(),'owner':OWNER,'manifestSha256':H((STAGE/'manifest.json').read_bytes())})
write(STAGE/'backup-admin.js',ADMIN.read_bytes());write(STAGE/'backup-admin.html',HTML.read_bytes());write(STAGE/'backup-runtime.env',RUNTIME.read_bytes())
coord.setdefault('window_history',[]).append(window);coord['window']={'owner_task':OWNER,'scope':'finance-equity-20261202','status':'applying','sourceCommit':m['sourceCommit'],'openedAtUtc':now(),'needsOperatorRecovery':False};coord['shared_release_active']=True;write(COORD,(json.dumps(coord,ensure_ascii=False,indent=2)+'\n').encode(),replace=True)
changed=[]
try:
 module=ADMIN.parent/m['backendModule']['relative'];data=(STAGE/'backend'/m['backendModule']['relative']).read_bytes();safe(module)
 if module.exists():need(H(module.read_bytes())==m['backendModule']['sha256'],'existing immutable backend module drift')
 else:write(module,data,0o644)
 module_probe()
 migration=subprocess.run(['node',str(STAGE/'scripts/apply-finance-equity-schema.mjs'),'--apply','--from-ecosystem-config',str(ECO)],cwd=str(STAGE),capture_output=True,timeout=90)
 write(STAGE/'migration.log',migration.stdout+migration.stderr,replace=True);need(migration.returncode==0,'additive finance schema migration failed; details private')
 dbcheck=database_readonly_probe(True);record('database-readonly-probe.json',dbcheck)
 for a in m['assets']:
  p=ROOT/a['relative'];data=(STAGE/'public'/a['relative']).read_bytes();safe(p)
  if p.exists():need(H(p.read_bytes())==a['sha256'],'existing immutable public asset drift')
  else:write(p,data,0o644)
 need(H(ADMIN.read_bytes())==m['adminBefore'],'pre-swap admin CAS');write(ADMIN,(STAGE/'after-admin.js').read_bytes(),ADMIN.stat().st_mode&0o777,True);changed.append(ADMIN)
 subprocess.run(['node','--check',str(ADMIN)],check=True,capture_output=True,timeout=30)
 reload=subprocess.run(['pm2','reload','dianzi51-admin'],capture_output=True,timeout=150);write(STAGE/'admin-reload.log',reload.stdout+reload.stderr,replace=True);need(reload.returncode==0,'admin reload failed; details private')
 after=processes();old={p['id']:p for p in before};need({p['id'] for p in after if p['name']=='dianzi51-admin'}==IDS,'admin instances changed');need(all(p['status']=='online' and p['exec']==str(ADMIN) and p['pid']!=old[p['id']]['pid'] for p in after if p['id'] in IDS),'admin reload did not take effect');need(all(p==old.get(p['id']) for p in after if p['id'] not in IDS),'unrelated service changed');need(H(RUNTIME.read_bytes())==envhash,'runtime credential file changed')
 status,data=request('http://127.0.0.1:3001/api/trpc/financeEquity.meta?input=%7B%22json%22%3Anull%7D','admin.51dianzi.com');need(status==401 and b'UNAUTHORIZED' in data,'new API route/native auth probe failed')
 need(H(HTML.read_bytes())==m['htmlBefore'],'pre-swap HTML CAS');write(HTML,(STAGE/'after-admin.html').read_bytes(),HTML.stat().st_mode&0o777,True);changed.append(HTML)
 need(H(ADMIN.read_bytes())==m['adminAfter'] and H(FRONT.read_bytes())==m['frontUnchanged'],'final API hash check');assets_ok(m);checks=health(m['htmlAfter'])
 status,data=request('http://127.0.0.1/operations/finance','admin.51dianzi.com');need(status==200 and H(data)==m['htmlAfter'],'new finance SPA route unavailable')
 receipt={'status':'VERIFIED','at':now(),'owner':OWNER,'sourceCommit':m['sourceCommit'],'adminApiSha256':m['adminAfter'],'adminHtmlSha256':m['htmlAfter'],'frontApiUnchangedSha256':m['frontUnchanged'],'health':checks,'newApiAuthStatus':401,'financePageStatus':200,'databaseReadOnlyProbe':dbcheck,'before':before,'after':after,'existingRuntimeCredentialsUnchanged':True,'businessRecordWrites':0,'grantsCreated':0,'schemaChange':'three additive empty finance tables','backupDirectory':str(STAGE),'oldAssetsRemoved':False}
 record('receipt.json',receipt);coord['window'].update(status='verified',closedAtUtc=now(),result='VERIFIED');coord['shared_release_active']=False;write(COORD,(json.dumps(coord,ensure_ascii=False,indent=2)+'\n').encode(),replace=True);emit(receipt)
except Exception as error:
 restored=[];recovery=False
 try:
  for p,name,sha in [(HTML,'backup-admin.html',m['htmlAfter']),(ADMIN,'backup-admin.js',m['adminAfter'])]:
   if p in changed:need(H(p.read_bytes())==sha,'rollback CAS conflict');write(p,(STAGE/name).read_bytes(),p.stat().st_mode&0o777,True);restored.append(str(p))
  if str(ADMIN) in restored:subprocess.run(['pm2','reload','dianzi51-admin'],check=True,capture_output=True,timeout=150)
 except Exception:recovery=True
 record('receipt.json',{'status':'OPERATOR_RECOVERY_REQUIRED' if recovery else 'ROLLED_BACK','at':now(),'error':str(error),'restored':restored,'businessRecordsDeleted':False,'newTablesRetained':True})
 coord['window'].update(status='recovery_required' if recovery else 'rolled_back',closedAtUtc=now(),result='OPERATOR_RECOVERY_REQUIRED' if recovery else 'ROLLED_BACK',needsOperatorRecovery=recovery);coord['shared_release_active']=recovery;coord['needsOperatorRecovery']=recovery;write(COORD,(json.dumps(coord,ensure_ascii=False,indent=2)+'\n').encode(),replace=True);raise
