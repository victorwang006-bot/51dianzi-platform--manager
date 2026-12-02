'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),ts=require('typescript'),esbuild=require('esbuild');
const REPO=path.resolve(__dirname,'../..'),W='/home/ubuntu/inventory-diagnosis/finance-equity-20261202',BASE=W+'/baseline',OUT=W+'/backend-candidate';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function parse(text,file){const a=ts.createSourceFile(file,text,99,true,ts.ScriptKind.JS);assert.equal(a.parseDiagnostics.length,0,'syntax diagnostics '+file);return a;}
function nodes(a,p){const xs=[];function v(n){if(p(n))xs.push(n);n.forEachChild(v);}v(a);return xs;}
function one(a,p,label){const xs=nodes(a,p);assert.equal(xs.length,1,label);return xs[0];}
function sourcePin(rel){const p=path.join(REPO,rel);return{relative:rel,sha256:hash(fs.readFileSync(p))};}
async function build(){
 fs.mkdirSync(OUT,{recursive:true});
 const source=fs.readFileSync(path.join(REPO,'server/routers.ts'),'utf8');assert(source.includes('financeEquity: createFinanceEquityRouter({ router, procedure: protectedProcedure, database: db.getDb })'),'source registration contract missing');
 const allowedInputs=['server/financeEquityRouter.ts','server/financeEquityService.ts','shared/financeEquity.ts','drizzle/financeEquitySchema.ts'];
 const frozenSourcePins=allowedInputs.map(sourcePin);
 const build=await esbuild.build({absWorkingDir:REPO,entryPoints:['server/financeEquityRouter.ts'],bundle:true,write:false,platform:'node',format:'esm',packages:'external',target:'node20',legalComments:'none',metafile:true});
 assert.equal(build.outputFiles.length,1);const moduleBytes=build.outputFiles[0].contents,moduleName='finance-equity-'+hash(moduleBytes)+'.mjs';fs.writeFileSync(OUT+'/'+moduleName,moduleBytes);
 const inputs=Object.keys(build.metafile.inputs);assert(inputs.every(x=>allowedInputs.includes(x)),'unexpected bundled existing server/auth/database/provider implementation');
 assert.deepEqual(allowedInputs.map(sourcePin),frozenSourcePins,'source changed during backend compilation');
 const baselineBytes=fs.readFileSync(BASE+'/admin-index.js'),before=baselineBytes.toString('utf8');assert(Buffer.from(before).equals(baselineBytes),'invalid baseline UTF8');const a=parse(before,'baseline-admin.js');
 const app=one(a,n=>ts.isVariableDeclaration(n)&&n.name.getText(a)==='appRouter'&&n.parent.parent.parent===a,'global appRouter declaration');assert(ts.isCallExpression(app.initializer)&&app.initializer.expression.getText(a)==='router');const obj=app.initializer.arguments[0];assert(ts.isObjectLiteralExpression(obj));assert(!obj.properties.some(p=>p.name?.getText(a)==='financeEquity'));
 const roots=a.statements.flatMap(s=>ts.isVariableStatement(s)?s.declarationList.declarations:ts.isFunctionDeclaration(s)?[s]:[]).map(n=>n.name?.getText(a));for(const dep of ['router','protectedProcedure','getDb'])assert(roots.includes(dep),'missing original native dependency '+dep);
 const additions=[{start:0,end:0,text:'import { createFinanceEquityRouter as __financeEquityCreate20261202 } from "./'+moduleName+'";\n',kind:'independent module import'},{start:obj.getStart(a)+1,end:obj.getStart(a)+1,text:'\n  financeEquity: __financeEquityCreate20261202({ router, procedure: protectedProcedure, database: getDb }),',kind:'source-bound root router property'}];
 let after=before;for(const e of [...additions].reverse())after=after.slice(0,e.start)+e.text+after.slice(e.end);
 const b=parse(after,'candidate-admin.js'),next=one(b,n=>ts.isVariableDeclaration(n)&&n.name.getText(b)==='appRouter'&&n.parent.parent.parent===b,'candidate root router').initializer.arguments[0];
 assert.equal(next.properties.length,obj.properties.length+1);for(const p of obj.properties){const n=next.properties.find(x=>x.name?.getText(b)===p.name?.getText(a));assert(n,'old route removed');assert.equal(n.getText(b),p.getText(a),'existing route modified');}
 let shift=0,previous=0,previousNext=0;const patches=[];for(const e of additions){const start=e.start+shift;assert.equal(before.slice(previous,e.start),after.slice(previousNext,start),'outside-slot bytes modified');patches.push({start:e.start,end:e.end,afterStart:start,afterEnd:start+e.text.length,kind:e.kind,before:'',after:e.text});shift+=e.text.length;previous=e.end;previousNext=start+e.text.length;}assert.equal(before.slice(previous),after.slice(previousNext));let inverse=after;for(const e of [...patches].reverse())inverse=inverse.slice(0,e.afterStart)+inverse.slice(e.afterEnd);assert.equal(inverse,before,'inverse failed');
 const oldImports=a.statements.filter(ts.isImportDeclaration).map(n=>n.getText(a));const newImports=b.statements.filter(ts.isImportDeclaration).map(n=>n.getText(b));assert.deepEqual(newImports.slice(1),oldImports);const oldNonApp=a.statements.filter(n=>n!==app.parent.parent).map(n=>n.getText(a));const newNonApp=b.statements.filter(n=>n!==next.parent.parent.parent.parent&&n!==b.statements[0]);
 const oldRoutes=obj.properties.map(p=>p.name?.getText(a));
 fs.writeFileSync(OUT+'/after-admin.js',after);fs.writeFileSync(OUT+'/metafile.json',JSON.stringify(build.metafile,null,2)+'\n');fs.writeFileSync(OUT+'/patches.json',JSON.stringify(patches,null,2)+'\n');
 const manifest={status:'BUILT_NOT_DEPLOYED',baseline:sourcePin('server/routers.ts'),beforeSha256:hash(baselineBytes),afterSha256:hash(Buffer.from(after)),module:{relative:moduleName,sha256:hash(moduleBytes),bytes:moduleBytes.length},sourceHashes:inputs.map(sourcePin),existingRoutes:oldRoutes,existingRouteCount:oldRoutes.length,allOriginalRoutePropertiesByteIdentical:true,allOriginalImportStatementsByteIdentical:true,allOutsideTwoAdditiveSlotsByteIdentical:true,exactInverse:true,bundleWholeApi:false,existingAuthDatabaseCodeCopied:false,patches:patches.map(({before,after,...p})=>({...p,beforeSha256:hash(before),afterSha256:hash(after)}))};
 fs.writeFileSync(OUT+'/manifest.json',JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({...manifest,sourceHashes:manifest.sourceHashes.length,existingRoutes:undefined,patches:manifest.patches.length},null,2));return manifest;
}
module.exports={build};if(require.main===module)build().catch(e=>{console.error(e.stack);process.exitCode=1;});
