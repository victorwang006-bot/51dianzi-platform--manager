#!/usr/bin/env node
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import assert from 'node:assert/strict';
import {parse,nodes,one,declarations} from '../upload-manage-20261119/build-support.mjs';
const files=process.argv.slice(2);assert.equal(files.length,2,'both actual candidate modules');
for(const file of files){
 const s=fs.readFileSync(file,'utf8'),ast=parse(s);
 const z=one(nodes(ast,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='z3'&&n.getText(ast).includes('customerUploadHistoryGet.query')),'customer scope');
 const y=one(declarations(z.parent).filter(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='Yv'),'actual queue');
 const context=vm.createContext({AbortController,AbortSignal,setTimeout,clearTimeout,setInterval,clearInterval,Date,console});
 vm.runInContext(y.getText(ast)+'\nthis.run=Yv;',context);
 const entries=Array.from({length:477},(_,i)=>({row:i+2,requestId:'fixed-request-'+i,payload:{partNumber:'row-'+i},status:i<8?'success':'pending'}));
 const seen=[],updates=[];let active=0,peak=0;
 const result=await context.run(entries,{isCurrent:()=>true,shouldStop:()=>false,submit:async(payload,requestId)=>{active++;peak=Math.max(peak,active);seen.push(requestId);await Promise.resolve();active--;return {id:Number(payload.partNumber.slice(4))+1};},onProgress:value=>updates.push(value)});
 assert.equal(seen.length,469);assert.equal(new Set(seen).size,469);assert.equal(peak,1);assert.equal(result.entries.filter(e=>e.status==='success').length,477);assert.equal(entries.filter(e=>e.status==='success').length,8,'caller snapshot not mutated');assert.equal(seen[0],'fixed-request-8');assert.equal(result.complete,true);assert(updates.length>0);
 console.log(JSON.stringify({file,status:'NATIVE_QUEUE_477_PASS',preservedSuccessRows:8,submittedRemainingRows:469,maxConcurrentWrites:peak,fixedRequestIdsPreserved:true,noProductionApiCalls:true}));
}
