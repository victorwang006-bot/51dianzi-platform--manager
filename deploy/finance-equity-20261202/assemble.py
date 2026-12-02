#!/usr/bin/env python3
"""Seal source-pinned native deltas; never invokes SSH or a database."""
import argparse,copy,hashlib,json,pathlib,re,subprocess
p=argparse.ArgumentParser();p.add_argument('--source-commit',required=True);a=p.parse_args()
assert re.fullmatch(r'[a-f0-9]{40}',a.source_commit)
REPO=pathlib.Path(__file__).resolve().parents[2];W=pathlib.Path('/home/ubuntu/inventory-diagnosis/finance-equity-20261202');BASE=W/'baseline';BACK=W/'backend-candidate';F=W/'frontend-candidate';OUT=W/'package'
H=lambda b:hashlib.sha256(b).hexdigest()
meta=json.loads((W/'live-metadata.json').read_text());back=json.loads((BACK/'manifest.json').read_text());front=json.loads((F/'manifest.json').read_text())
assert back['allOutsideTwoAdditiveSlotsByteIdentical'] and back['allOriginalRoutePropertiesByteIdentical'] and back['exactInverse']
assert front['allOutsideSlotsByteIdentical'] and front['nativeBusinessFactory']['byteIdentical'] and all(x['exactInverse'] for x in front['proofs'].values())
assert front['checks']['noSecondReact'] and front['checks']['noSecondClient'] and front['checks']['noProvidersReplaced']
pins={}
frontpins=[{'relative':rel,'sha256':sha} for rel,sha in front['sourceHashes'].items()]
for pin in back['sourceHashes']+[back['baseline']]+frontpins:
 rel=pin['relative'];assert rel not in pins or pins[rel]==pin['sha256'];pins[rel]=pin['sha256'];data=(REPO/rel).read_bytes();assert H(data)==pin['sha256'],'changed source '+rel
 committed=subprocess.check_output(['git','show',a.source_commit+':'+rel],cwd=REPO);assert committed==data,'uncommitted build source '+rel
before=(BASE/'index.html').read_text();assert H(before.encode())==meta['html']['sha256']==front['baselineHtmlSha256']
m=re.search(r'(<script\b[^>]*\btype=["\']importmap["\'][^>]*>)([\s\S]*?)(</script>)',before);assert m
maptext=m.group(2);oldmap=json.loads(maptext);relocations=front['relocations'];expected=copy.deepcopy(oldmap)
for table in [expected['imports']]+list(expected.get('scopes',{}).values()):
 for key,value in table.items():table[key]=relocations.get(value,value)
newtext=maptext
for old,new in relocations.items():
 pattern=r'(:\s*)'+re.escape(json.dumps(old))
 newtext,n=re.subn(pattern,lambda match:match.group(1)+json.dumps(new),newtext)
 assert n>0 or not any(old in table.values() for table in [oldmap['imports']]+list(oldmap.get('scopes',{}).values()))
clones={}
for clone in front['scopeClones']:
 assert clone['newScope'] not in expected['scopes'];assert expected['scopes'][clone['oldScope']]==clone['imports'];expected['scopes'][clone['newScope']]=clone['imports'];clones[clone['newScope']]=clone['imports']
if clones:
 sm=re.search(r'"scopes"\s*:\s*\{',newtext);assert sm;start=sm.end()-1;depth=0;quoted=False;escaped=False;end=None
 for i in range(start,len(newtext)):
  c=newtext[i]
  if quoted:
   if escaped:escaped=False
   elif c=='\\':escaped=True
   elif c=='"':quoted=False
  elif c=='"':quoted=True
  elif c=='{':depth+=1
  elif c=='}':
   depth-=1
   if depth==0:end=i;break
 assert end is not None
 addition=(',' if oldmap.get('scopes') else '')+json.dumps(clones,separators=(',',':'),ensure_ascii=False)[1:-1]
 newtext=newtext[:end]+addition+newtext[end:]
assert json.loads(newtext)==expected,'uncontrolled importmap edit'
patches=[{'start':m.start(2),'end':m.end(2),'before':maptext,'after':newtext,'kind':'only mapped target values and exact current-scope clones'}]
oldurl=front['rootScript']['oldUrl'];newurl=front['rootScript']['newUrl']
rootmatches=list(re.finditer(r'(<script\b[^>]*\bsrc=["\'])'+re.escape(oldurl)+r'(["\'][^>]*>)',before));assert len(rootmatches)==1,'root entry is not unique'
match=rootmatches[0];s=match.start()+len(match.group(1));patches.append({'start':s,'end':s+len(oldurl),'before':oldurl,'after':newurl,'kind':'one root module src value'})
css='<link rel="stylesheet" href="'+front['cssUrl']+'">\n';assert front['cssUrl'] not in before and before.count('</head>')==1
s=before.index('</head>');patches.append({'start':s,'end':s,'before':'','after':css,'kind':'one namespaced CSS link'})
patches.sort(key=lambda e:e['start']);after=before;delta=0
for e in patches:e['afterStart']=e['start']+delta;e['afterEnd']=e['afterStart']+len(e['after']);delta+=len(e['after'])-(e['end']-e['start'])
for e in reversed(patches):assert before[e['start']:e['end']]==e['before'];after=after[:e['start']]+e['after']+after[e['end']:]
inverse=after
for e in reversed(patches):inverse=inverse[:e['afterStart']]+e['before']+inverse[e['afterEnd']:]
assert inverse==before
OUT.mkdir(parents=True,exist_ok=True);files={}
def put(rel,data,sha=None):
 if sha is not None:assert H(data)==sha,'candidate hash drift '+rel
 target=OUT/rel;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data);files[rel]=H(data)
put('after-admin.js',(BACK/'after-admin.js').read_bytes(),back['afterSha256']);put('after-admin.html',after.encode());put('backend/'+back['module']['relative'],(BACK/back['module']['relative']).read_bytes(),back['module']['sha256'])
for asset in front['assets']:put('public/'+asset['relative'],(F/asset['relative']).read_bytes(),asset['sha256'])
scripts=[]
for rel in ['scripts/apply-finance-equity-schema.mjs','scripts/apply-admin-organization-schema.mjs']:
 data=(REPO/rel).read_bytes();assert subprocess.check_output(['git','show',a.source_commit+':'+rel],cwd=REPO)==data;put(rel,data);scripts.append({'relative':rel,'sha256':H(data)})
admin=next(x for x in meta['apis'] if x['name']=='dianzi51-admin');api=next(x for x in meta['apis'] if x['name']=='dianzi51');assert admin['sha256']==back['beforeSha256']
protected=[x for x in meta['assets'] if x['relative'].startswith('assets/')];newpaths={x['relative'] for x in front['assets']};assert not any(x['relative'] in newpaths for x in protected)
manifest={'owner':'qpPeLeWuoPClNVJeL7iz0s','sourceCommit':a.source_commit,'adminTarget':admin['path'],'frontTarget':api['path'],'htmlTarget':meta['html']['path'],'adminBefore':back['beforeSha256'],'adminAfter':back['afterSha256'],'htmlBefore':meta['html']['sha256'],'htmlAfter':H(after.encode()),'frontUnchanged':api['sha256'],'backendModule':back['module'],'assets':front['assets'],'protectedAssets':protected,'scripts':scripts,'stagedFiles':list(files),'sourcePins':pins,'relocations':relocations,'cssUrl':front['cssUrl'],'financeUrl':front['financeUrl'],'htmlExactInverse':True,'oldImportmapKeysAndUntargetedValuesPreserved':True,'oldAssetBytesProtected':True,'nativeProfileBusinessFactoryByteIdentical':True,'controllerSha256':H((pathlib.Path(__file__).with_name('release-remote.py')).read_bytes())}
(OUT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n');(OUT/'html-patches.json').write_text(json.dumps(patches,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'status':'SEALED_NOT_APPLIED','sourceCommit':a.source_commit,'package':str(OUT),'stagedFiles':len(files),'newAssets':len(front['assets']),'protectedAssets':len(protected),'htmlExactInverse':True,'noProductionIO':True},ensure_ascii=False))
