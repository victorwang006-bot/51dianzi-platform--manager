import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../package.json',import.meta.url));
export const ts=require('typescript');
export const D=path.dirname(fileURLToPath(import.meta.url));
export const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
export function parse(s){const a=ts.createSourceFile('native.js',s,99,true,ts.ScriptKind.JS);assert.equal(a.parseDiagnostics.length,0);return a;}
export function nodes(a,p){const out=[];function visit(n){if(p(n))out.push(n);ts.forEachChild(n,visit);}visit(a);return out;}
function one(xs,label){assert.equal(xs.length,1,label);return xs[0];}
function patch(s,changes){changes.sort((a,b)=>a.start-b.start||a.end-b.end);for(let i=0;i<changes.length;i++){const x=changes[i];assert.equal(s.slice(x.start,x.end),x.before);if(i)assert(x.start>=changes[i-1].end,'overlapping patch');}let result=s;for(const x of [...changes].reverse())result=result.slice(0,x.start)+x.after+result.slice(x.end);parse(result);return result;}
export function wrapOrdersProvider(s){
 const a=parse(s),fn=one(nodes(a,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ls'),'platform list');
 const ret=one(fn.body.statements.filter(ts.isReturnStatement),'main list return');
 const expr=ret.expression;assert(ts.isCallExpression(expr));assert.equal(expr.expression.getText(a),'s.jsx');assert.equal(expr.arguments[0].getText(a),'v');
 const props=expr.arguments[1];assert(ts.isObjectLiteralExpression(props));
 const child=one(props.properties.filter(n=>ts.isPropertyAssignment(n)&&n.name.getText(a)==='children'),'layout child').initializer;
 assert(fn.getText(a).includes('__NI.useAdminNewInformationContextRows'));
 const changes=[{start:fn.name.getStart(a),end:fn.name.end,before:'ls',after:'__niOrdersListContent'},
 {start:expr.getStart(a),end:child.getStart(a),before:s.slice(expr.getStart(a),child.getStart(a)),after:''},
 {start:child.end,end:expr.end,before:s.slice(child.end,expr.end),after:''},
 {start:fn.end,end:fn.end,before:'',after:'\nfunction ls(){return s.jsx(v,{children:s.jsx(__niOrdersListContent,{})});}\n'}];
 const result=patch(s,changes);
 const aa=parse(result),inner=one(nodes(aa,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='__niOrdersListContent'),'content'),wrapper=one(nodes(aa,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ls'),'wrapper');
 assert(!wrapper.getText(aa).includes('useAdminNewInformationContextRows'));
 assert(!inner.body.statements.filter(ts.isReturnStatement)[0].expression.getText(aa).startsWith('s.jsx(v,'));
 return {result,changes,original:fn.getText(a),content:inner.getText(aa),wrapper:wrapper.getText(aa)};
}
export function patchMenuRuntime(s){
 const a=parse(s),fn=one(nodes(a,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='nl'),'runtime menu badge');
 const before=fn.getText(a),count='a=e==="sales"&&r&&o!==void 0?t?.children?.[r]??(t?.available?0:void 0):o';assert.equal(before.split(count).length,2);
 const after=before.replace(count,'a=e==="sales"?o===void 0?void 0:r?t?.children?.[r]??(t?.available?0:void 0):t?.available?(t.children?.mall??0)+(t.children?.business??0):t?.children?.mall!==void 0&&t?.children?.business!==void 0?t.children.mall+t.children.business:void 0:o').replace('${Su[e]}','${r==="platform"?"平台订单":Su[e]}');
 assert.notEqual(after,before);assert(after.includes('平台订单'));
 return {result:patch(s,[{start:fn.getStart(a),end:fn.end,before,after}]),changes:[{start:fn.getStart(a),end:fn.end,before,after}]};
}
export function patchNavigation(s){const before='source:source??(x.path==="/orders"?"mall":void 0)',after='source:source??(x.path==="/orders"?"platform":void 0)';assert.equal(s.split(before).length,2);const result=s.replace(before,after);parse(result);return {result,changes:[{start:s.indexOf(before),end:s.indexOf(before)+before.length,before,after}]};}
function resolve(spec,from,map){const key=/^[./]/.test(spec)?new URL(spec,'https://admin.51dianzi.com'+from).pathname:spec;const scopes=Object.keys(map.scopes??{}).filter(x=>from.startsWith(x)).sort((a,b)=>b.length-a.length).map(x=>map.scopes[x]);for(const table of [...scopes,map.imports??{}]){if(Object.hasOwn(table,key))return table[key];if(Object.hasOwn(table,spec))return table[spec];}return key;}
function specs(s){return nodes(parse(s),n=>ts.isImportDeclaration(n)&&n.moduleSpecifier||ts.isExportDeclaration(n)&&n.moduleSpecifier||ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword).map(n=>n.moduleSpecifier??n.arguments[0]).filter(ts.isStringLiteral).map(n=>n.text);}
export function build(){
 const B=D+'/baseline',O=D+'/stage';fs.mkdirSync(O,{recursive:true});const targets=JSON.parse(fs.readFileSync(B+'/targets.json','utf8'));
 const assets=[],rewrites={},reports={};
 for(const[label,run]of[['orders',wrapOrdersProvider],['runtime',patchMenuRuntime],['nav',patchNavigation]]){
  const target=one(targets.filter(x=>x.label===label),label),before=fs.readFileSync(B+'/'+label+'.js','utf8');assert.equal(hash(before),target.sha256,label+' baseline');const x=run(before),name=path.posix.basename(target.url).split('-')[0]+'-orders-unread-20261214-'+hash(x.result).slice(0,24)+'.js',url=path.posix.dirname(target.url)+'/'+name;
  fs.writeFileSync(O+'/'+name,x.result);assets.push({label,name,url,sha256:hash(x.result),bytes:Buffer.byteLength(x.result),oldUrl:target.url,oldSha256:hash(before)});rewrites[target.url]=url;reports[label]={patches:x.changes};
 }
 const html=fs.readFileSync(B+'/index.html','utf8'),matches=[...html.matchAll(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/g)],m=one(matches,'one importmap'),oldMap=JSON.parse(m[1]),map=structuredClone(oldMap);
 for(const table of [map.imports,...Object.values(map.scopes??{})])for(const[k,v]of Object.entries(table))table[k]=rewrites[v]??v;
 for(const[from,to]of Object.entries(rewrites)){
  map.imports[from]=to;const scope=Object.keys(oldMap.scopes??{}).filter(x=>from.startsWith(x)).sort((a,b)=>b.length-a.length)[0];
  if(scope){map.scopes??={};map.scopes[to]=structuredClone(map.scopes[scope]);}
 }
 const resolutions=[];
 for(const x of assets){const before=fs.readFileSync(B+'/'+x.label+'.js','utf8');for(const spec of specs(before)){const was=resolve(spec,x.oldUrl,oldMap),now=resolve(spec,x.url,map);assert.equal(now,rewrites[was]??was,'dependency '+spec);resolutions.push({label:x.label,spec,before:was,after:now});}}
 for(const table of Object.values(map.scopes??{}))for(const[k,v]of Object.entries(table))table[k]=rewrites[v]??v;
 const nextMap=JSON.stringify(map),next=html.replace(m[1],nextMap);assert.equal(next.replace(nextMap,m[1]),html);fs.writeFileSync(O+'/index.html',next);
 const manifest={oldHtmlSha256:hash(html),newHtmlSha256:hash(next),assets,rewrites,dependencyResolution:resolutions,proofs:{onlyThreeStaticModules:true,onlyImportmapHtmlChange:true,providerParentFixed:true,platformSellerCountersSeparated:true,unrelatedBusinessBytesPreserved:true},reports};
 fs.writeFileSync(O+'/frontend-manifest.json',JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({oldHtmlSha256:manifest.oldHtmlSha256,newHtmlSha256:manifest.newHtmlSha256,assets:assets.map(x=>({label:x.label,url:x.url,bytes:x.bytes})),dependencies:resolutions.length}));return manifest;
}
if(process.argv[1]===fileURLToPath(import.meta.url))build();
