#!/usr/bin/env node
const fs=require('node:fs');const path=require('node:path');const{execFileSync,spawn}=require('node:child_process');
const front='/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front';
const stage=process.argv[2];if(!stage)throw Error('Stage directory required');
const app=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'})).find(p=>p.name==='dianzi51');if(!app)throw Error('Front process missing');
let code=fs.readFileSync(path.join(stage,'front-index.js'),'utf8');
const anchor='startServer().catch(() => {\n  console.error("[server] startup failed");\n  process.exitCode = 1;\n});';
if(code.split(anchor).length!==2)throw Error('Front startup anchor ambiguous');
code=code.replace(anchor,'/* isolated customer stock diagnostic: no original server or workers */')+'\nexport { appRouter };\n';
const file=path.join(front,'dist/.customer-stock-page-stage-'+process.pid+'.mjs');fs.writeFileSync(file,code,{mode:0o600});
const program=`
import http from 'node:http';import {createRequire} from 'node:module';
const {appRouter}=await import(${JSON.stringify(file)});
const req=createRequire(${JSON.stringify(path.join(front,'package.json'))});const superjson=(await import(req.resolve('superjson'))).default;
const reads=new Set(['customer.context','customer.list','channelInventory.customerSupplySummary','channelInventory.customerSupplyContext','channelInventory.listChannels','channelInventory.listTeamMaterials','channelInventory.listUploadBatches','channelInventory.getChannel']);
const server=http.createServer(async(request,response)=>{
 try{
  const url=new URL(request.url,'http://127.0.0.1');
  if(!['/api/trpc/internalBusiness.context','/api/trpc/internalBusiness.execute'].includes(url.pathname))throw Object.assign(Error('Only isolated internal business reads are available'),{code:'FORBIDDEN'});
  let encoded=url.searchParams.get('input');
  if(request.method==='POST'){let body='';for await(const chunk of request){body+=chunk;if(body.length>100000)throw Object.assign(Error('Input too large'),{code:'BAD_REQUEST'});}encoded=body;}
  const input=superjson.deserialize(JSON.parse(encoded)['0']);
  const caller=appRouter.createCaller({req:request,res:response,user:null});let result;
  if(url.pathname.endsWith('.execute')){if(!reads.has(input.method))throw Object.assign(Error('Business mutations disabled in diagnostic'),{code:'FORBIDDEN'});result=await caller.internalBusiness.execute(input);}
  else result=await caller.internalBusiness.context(input);
  response.writeHead(200,{'content-type':'application/json'});response.end(JSON.stringify([{result:{data:superjson.serialize(result)}}]));
 }catch(error){const status={BAD_REQUEST:400,UNAUTHORIZED:401,FORBIDDEN:403,NOT_FOUND:404,CONFLICT:409,PRECONDITION_FAILED:412,SERVICE_UNAVAILABLE:503}[error.code]||500;
  response.writeHead(status,{'content-type':'application/json'});response.end(JSON.stringify([{error:{json:{message:error.message,code:-32603,data:{code:error.code||'INTERNAL_SERVER_ERROR',httpStatus:status}}}}]));
 }
});server.listen(0,'127.0.0.1',()=>console.log('CUSTOMER_STOCK_STAGE_READY:'+server.address().port));
`;
const env={...process.env,...app.pm2_env,...app.pm2_env.env};
const child=spawn(process.execPath,['--input-type=module','-e',program],{cwd:app.pm2_env.pm_cwd,env,stdio:['ignore','pipe','pipe']});
let diagnostic,buffer='',errors='',settled=false;const timer=setTimeout(()=>finish(1,'CUSTOMER_STOCK_STAGE_TIMEOUT'),150000);
function finish(status,label){if(settled)return;settled=true;clearTimeout(timer);diagnostic?.kill('SIGTERM');child.kill('SIGTERM');try{fs.unlinkSync(file);}catch{}console.log(label);process.exitCode=status;}
child.stderr.on('data',chunk=>{errors=(errors+chunk).slice(-5000);});
child.stdout.on('data',chunk=>{buffer+=chunk;let index;while((index=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,index);buffer=buffer.slice(index+1);
 if(line.startsWith('CUSTOMER_STOCK_STAGE_READY:')&&!diagnostic){const port=Number(line.split(':')[1]);console.log('ISOLATED_CUSTOMER_STOCK_READ_API_READY');
  diagnostic=spawn(process.execPath,[path.join(stage,'diagnose_customer_stock_page.cjs'),path.join(stage,'admin-index.js')],{cwd:stage,env:{...process.env,STOCK_DIAGNOSTIC_API_BASE:'http://127.0.0.1:'+port},stdio:['ignore','pipe','pipe']});
  diagnostic.stdout.pipe(process.stdout);diagnostic.stderr.pipe(process.stderr);diagnostic.on('exit',status=>finish(status??1,status===0?'ISOLATED_CUSTOMER_STOCK_READS_PASS':'ISOLATED_CUSTOMER_STOCK_READS_FAILED'));
 }
}});
child.on('exit',status=>{if(!settled){console.error('CUSTOMER_STOCK_STAGE_PROCESS_EXIT',status,errors.split('\n').filter(x=>!x.includes('OAUTH')).slice(-10).join('\n'));finish(1,'ISOLATED_CUSTOMER_STOCK_STAGE_FAILED');}});
process.on('SIGTERM',()=>finish(1,'ISOLATED_CUSTOMER_STOCK_STAGE_INTERRUPTED'));
