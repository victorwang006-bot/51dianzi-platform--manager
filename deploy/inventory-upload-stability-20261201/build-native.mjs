#!/usr/bin/env node
/** Only upload-session/queue and file-inspection leaves; preserve all unselected live bytes. */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import * as esbuild from 'esbuild';
import {batch,supply} from '../upload-manage-20261119/native-abi.mjs';
import {H,parse,nodes,one,declarations,noLoads,noFreeIdentifiers,inverseDelta,htmlDelta} from '../upload-manage-20261119/build-support.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const BASE=process.env.INVENTORY_LIVE_BASE,OUT=process.env.INVENTORY_NATIVE_OUT;
assert(BASE&&OUT&&!fs.existsSync(OUT),'explicit current baseline and fresh output required');
const CLIENT='client/src/business/platform/client/src/components/';
const SERVER='client/src/business/platform/front-router-types/server/services/';
const sourceHashes={};
function put(name,value){const p=path.join(OUT,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,value);}
function json(name,value){put(name,JSON.stringify(value,null,2)+'\n');}
async function compile(file){const s=fs.readFileSync(path.join(ROOT,file),'utf8');sourceHashes[file]=H(s);const r=await esbuild.transform(s,{loader:file.endsWith('.tsx')?'tsx':'ts',jsx:'automatic',format:'esm',target:'es2020',minify:false});return parse(r.code,file);}
function functionCode(ast,name){return one(nodes(ast,n=>ts.isFunctionDeclaration(n)&&n.name?.text===name),'source '+name).getText(ast).replace(/^export\s+/,'');}
function runtimeCode(ast,exclude=[]){return ast.statements.filter(n=>!ts.isImportDeclaration(n)&&!ts.isExportDeclaration(n)&&!exclude.includes(n.name?.text)).map(n=>n.getText(ast).replace(/^export\s+/,'')).join('\n');}
function aliasesCode(bindings){const pairs=Object.entries(bindings).filter(([a,b])=>a!==b).map(([a,b])=>`${a}=${b}`);return pairs.length?'const '+pairs.join(',')+';':'';}
function wrap(native,name,leaf,bindings,helpers='',async=false){const code=`${async?'async ':''}function ${native}(...args){\n${aliasesCode(bindings)}\n${helpers}\n${leaf}\nreturn ${name}(...args);\n}`;noLoads(code);noFreeIdentifiers(code,bindings);return code;}
function customerScope(ast){const history=one(nodes(ast,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='z3'&&n.getText(ast).includes('customerUploadHistoryGet.query')),'customer history scope');const scope=history.parent;assert(ts.isBlock(scope));let owner=scope;while(owner&&!ts.isVariableDeclaration(owner))owner=owner.parent;assert.equal(owner?.name?.getText(ast),'__CHANNEL_REFERENCE_HOST_EXPORTS');return scope;}
const queueAst=await compile(CLIENT+'channelInventory/queue.ts');
const queueHelpers=runtimeCode(queueAst,['runBatch']);
const queueCode=wrap('Yv','runBatch',functionCode(queueAst,'runBatch'),{},queueHelpers,true);
const historyAst=await compile(CLIENT+'customers/customerUploadHistory.ts');
const cache=functionCode(historyAst,'formulaCacheCandidate');
const recoveryAst=await compile(CLIENT+'customers/customerUploadOriginalRecovery.ts');
const retryAst=await compile(CLIENT+'customers/customerUploadOriginalRetry.ts');
const retryHelpers='const isolatedOriginalFailures=new WeakSet();\n'+functionCode(retryAst,'originalFileSelectionAfterIsolation');
const supplyBindings={...supply,__customerUploadRetry20261119_isReleasedOriginalRejection:'__customerUploadRetry20261119_isReleasedOriginalRejection'};
const supplyAst=await compile(CLIENT+'customers/CustomerSupplyUploadDialog.tsx');
const supplyCode=wrap('B3','CustomerSupplyUploadSession',functionCode(supplyAst,'CustomerSupplyUploadSession'),supplyBindings,runtimeCode(recoveryAst)+'\n'+retryHelpers+'\n'+queueHelpers);
const batchAst=await compile(CLIENT+'channelInventory/BatchUpload.tsx');
let batchLeaf=functionCode(batchAst,'BatchUploadSession');
assert(batchLeaf.includes('import("xlsx")'),'existing spreadsheet dependency present');
batchLeaf=batchLeaf.replaceAll('import("xlsx")','Promise.resolve().then(() => (nc(), rc))');
const batchBindings={...batch,emptyDraft:'Cl',nc:'nc',rc:'rc'};
const batchCode=wrap('T6','BatchUploadSession',batchLeaf,batchBindings,cache+'\n'+queueHelpers);
const replacements=[['B3',supplyCode,supplyBindings],['T6',batchCode,batchBindings],['Yv',queueCode,{}]];
const beforeHtml=fs.readFileSync(path.join(BASE,'server-admin.html'));
assert(Buffer.from(beforeHtml.toString('utf8')).equals(beforeHtml),'UTF8 HTML');
const assetBaseline=JSON.parse(fs.readFileSync(path.join(BASE,'asset-baseline.json'),'utf8'));
const modules=[];
for(const [url,expected] of Object.entries(assetBaseline)){
 assert(beforeHtml.includes(Buffer.from(url)),'actual referenced asset');
 const bytes=fs.readFileSync(path.join(BASE,url.slice(1)));assert.equal(H(bytes),expected.sha256);
 const before=bytes.toString('utf8');assert(Buffer.from(before).equals(bytes));
 const ast=parse(before,url),scope=customerScope(ast),decls=declarations(scope),hunks=[],abi={};
 for(const [native,code,bindings] of replacements){
  const node=one(decls.filter(n=>ts.isFunctionDeclaration(n)&&n.name?.text===native),'customer native '+native);
  for(const [key,name] of Object.entries(bindings)){
   assert(nodes(ast,n=>(ts.isFunctionDeclaration(n)||ts.isVariableDeclaration(n))&&n.name?.getText(ast)===name).length>0,'native binding present '+key+'='+name);abi[key]={native:name};
  }
  assert.notEqual(node.getText(ast),code,'changed selected leaf '+native);
  hunks.push({name:native,start:node.getStart(ast),end:node.end,old:node.getText(ast),replacement:code});
 }
 const {after,records}=inverseDelta(before,hunks),sha256=H(after),relative=`assets/BusinessWorkbenchPage-inventory-upload-${sha256.slice(0,24)}.js`;
 put('package/'+relative,after);json('evidence/'+path.basename(url)+'.json',{input:url,output:relative,beforeSha256:H(bytes),afterSha256:sha256,patches:records,abi,inverseVerified:true,otherBytesUnchanged:true});
 modules.push({before:url.slice(1),after:relative,sha256,size:Buffer.byteLength(after)});
}
assert.equal(modules.length,2);
const html=htmlDelta(beforeHtml,modules,null);put('package/before-admin.html',beforeHtml);put('package/after-admin.html',html.after);
json('evidence/html.json',{beforeSha256:H(beforeHtml),afterSha256:H(html.after),counts:html.counts,inverseVerified:true});
const storage=await compile(SERVER+'customerUploadPrivateStorage.ts');
const frontBytes=fs.readFileSync(path.join(BASE,'front-index.js')),front=frontBytes.toString('utf8');assert(Buffer.from(front).equals(frontBytes));
const baseline=JSON.parse(fs.readFileSync(path.join(BASE,'baseline.json'),'utf8'));
const frontTarget='/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js';assert.equal(H(frontBytes),baseline[frontTarget].sha256);
const ast=parse(front,'front-index.js');
const checked=one(nodes(ast,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='checkedXlsx'&&declarations(n.parent).some(d=>ts.isFunctionDeclaration(d)&&d.name?.text==='inspectCustomerUploadFile')),'outer native checkedXlsx');
const storageScope=checked.parent,storageDecls=declarations(storageScope);
const nativeClass='__inventoryUploadFileValidationError20261201';assert.equal(nodes(ast,n=>ts.isClassDeclaration(n)&&n.name?.text===nativeClass).length,1,'reuse existing error identity');
const storageBindings=Object.fromEntries(storageDecls.filter(n=>ts.isIdentifier(n.name)).map(n=>[n.name.text,n.name.text]));
const storageAliases={path:'__backendNativeBinding_019',CustomerUploadFileValidationError:nativeClass};
const backendHunks=[];
for(const name of ['checkedXlsx']){
 const native=one(storageDecls.filter(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name),'storage native '+name);
 const code=wrap(name,name,functionCode(storage,name),{...storageBindings,...storageAliases});
 backendHunks.push({name,start:native.getStart(ast),end:native.end,old:native.getText(ast),replacement:code});
}
const backend=inverseDelta(front,backendHunks);put('package/before-front.js',frontBytes);put('package/after-front.js',backend.after);
json('evidence/front.json',{beforeSha256:H(frontBytes),afterSha256:H(backend.after),patches:backend.records,inverseVerified:true,otherBytesUnchanged:true,sharedValidationErrorReused:true});
for(const [file,sha] of Object.entries(sourceHashes))assert.equal(H(fs.readFileSync(path.join(ROOT,file))),sha,'source stable during build');
const assets=modules.map(m=>({relative:m.after,sha256:m.sha256,bytes:m.size}));
json('manifest.json',{status:'BUILT_NOT_DEPLOYED',scope:'inventory-upload-stability-20261201',frontTarget,htmlTarget:'/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html',frontBefore:H(frontBytes),frontAfter:H(backend.after),htmlBefore:H(beforeHtml),htmlAfter:H(html.after),assets,modules,sourceHashes,builderSha256:H(fs.readFileSync(fileURLToPath(import.meta.url))),compiler:esbuild.version,adminApiUnchanged:baseline['/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/dist/index.js'].sha256});
console.log(JSON.stringify({status:'BUILT_NOT_DEPLOYED',front:H(backend.after),html:H(html.after),assets},null,2));
