#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import ts from 'typescript';
import esbuild from 'esbuild';
import vm from 'node:vm';
const sha = x => crypto.createHash('sha256').update(x).digest('hex');
function parse(source,name='native.js') {
 const ast=ts.createSourceFile(name,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 assert.equal(ast.parseDiagnostics.length,0,'JS parse diagnostics'); return ast;
}
function find(ast,test) { const result=[]; function walk(n){if(test(n))result.push(n);ts.forEachChild(n,walk);}walk(ast);return result; }
function unique(nodes,label) {assert.equal(nodes.length,1,'Expected one '+label);return nodes[0];}
function initializer(ast,name) {
 const node=unique(find(ast,n=>ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.name.text===name),name);
 assert(node.initializer,'Initializer missing '+name);return node.initializer.getText(ast);
}
/** Replace only strict transport schema and exact native service-key proof guards.
 * Do not rebuild UI, business routers, database code or the existing runtime bridge. */
export function patchStockProtocol(base,platformRepo='/home/ubuntu/work/platform') {
 const schemaFile=path.join(platformRepo,'shared/internalBusinessOfficialInventory.ts');
 const grantFile=path.join(platformRepo,'server/services/internalBusinessOfficialGrant.ts');
 const schemaCode=esbuild.transformSync(fs.readFileSync(schemaFile,'utf8'),{loader:'ts',target:'esnext',format:'esm'}).code;
 const grantCode=esbuild.transformSync(fs.readFileSync(grantFile,'utf8'),{loader:'ts',target:'esnext',format:'esm'}).code;
 const schema=parse(schemaCode,'schema.js'),grant=parse(grantCode,'grant.js'),native=parse(base);
 let value=initializer(schema,'officialInventoryPermissionsSchema');
 const dependencies=find(schema,n=>ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.name.text==='channelMaterialManagementSchema');
 let prefix='';
 if(dependencies.length) {
  assert.equal(dependencies.length,1);const management=dependencies[0].initializer.getText(schema).replace(/\bz\b/g,'z3');
  prefix='var __customerStockManagementSchema = '+management+';\n';
  value=value.replace(/\bchannelMaterialManagementSchema\b/g,'__customerStockManagementSchema');
 }
 value=value.replace(/\bz\b/g,'z3');
 for(const field of ['inventoryScopeWrite','materialBusinessTeamLeaderWrite','channelMaterialManagement'])assert(value.includes(field),'New explicit proof field absent '+field);
 assert(value.includes('.strict()'),'Strict permission schema required');
 const assignment=unique(find(native,n=>ts.isExpressionStatement(n)&&ts.isBinaryExpression(n.expression)&&ts.isIdentifier(n.expression.left)&&n.expression.left.text==='officialInventoryPermissionsSchema'),'native permission schema assignment');
 const edits=[{start:assignment.getStart(native),end:assignment.end,text:prefix+'officialInventoryPermissionsSchema = '+value+';',name:'officialInventoryPermissionsSchema'}];
 const guards=['verifyOfficialInventoryGrant','officialInventoryErpEntitled','officialInventoryGrantForRequest'];
 for(const name of guards) {
  const original=unique(find(native,n=>ts.isFunctionDeclaration(n)&&n.name?.text===name),'native '+name);
  const source=unique(find(grant,n=>ts.isFunctionDeclaration(n)&&n.name?.text===name),'source '+name);
  const text=source.getText(grant).replace(/\bTRPCError\b/g,'TRPCError35').replace(/\bcreateHmac\b/g,'createHmac7').replace(/\btimingSafeEqual\b/g,'timingSafeEqual7');
  edits.push({start:original.getStart(native),end:original.end,text,name});
 }
 let next=base;
 for(const edit of [...edits].sort((a,b)=>b.start-a.start))next=next.slice(0,edit.start)+edit.text+next.slice(edit.end);
 parse(next);new vm.SourceTextModule(next);esbuild.transformSync(next,{loader:'js',format:'esm',target:'esnext'});
 return {code:next,records:edits.map(({start,end,text,name})=>({name,start,end,oldSha256:sha(base.slice(start,end)),newSha256:sha(text)})),sourceHashes:{schema:sha(schemaCode),grant:sha(grantCode)}};
}
if(process.argv[1]===new URL(import.meta.url).pathname) {
 const baseFile=process.env.STOCK_PROTOCOL_BASE||'/home/ubuntu/work/authorization-hotfix-release/front-index.js';
 const out=process.env.STOCK_RELEASE_OUT||'/home/ubuntu/work/customer-stock-release';
 const base=fs.readFileSync(baseFile,'utf8');const result=patchStockProtocol(base,process.env.PLATFORM_REPO);
 fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'front-index.js'),result.code);
 fs.writeFileSync(path.join(out,'stock-protocol-manifest.json'),JSON.stringify({oldFrontSha256:sha(base),newFrontSha256:sha(result.code),sourceHashes:result.sourceHashes,edits:result.records},null,2)+'\n');
 console.log('STOCK_PROTOCOL_BUILD_OK',sha(result.code),'EDITS',result.records.length);
}
