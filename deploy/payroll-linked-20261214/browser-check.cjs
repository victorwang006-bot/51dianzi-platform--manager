'use strict';
// Isolated UI QA only. Canned fixtures are never part of production assets.
const fs = require('node:fs'), path = require('node:path'), esbuild = require('esbuild');
const REPO = path.resolve(__dirname, '../..'), WORK = process.env.PAYROLL_WORK || '/home/ubuntu/work/payroll-linked-20261214';
async function main() {
  const out = WORK + '/browser'; fs.mkdirSync(out, { recursive: true });
  const code = fs.readFileSync(WORK + '/stage/finance-compiled.iife.js', 'utf8');
  const css = fs.readFileSync(WORK + '/stage/finance-compiled.css', 'utf8');
  const entry = `
import * as React from 'react';import * as jsx from 'react/jsx-runtime';import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider,useQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import * as X from 'xlsx';import {z} from 'zod';
import {Button} from './client/src/components/ui/button';import {Input} from './client/src/components/ui/input';import {Card,CardContent,CardHeader,CardTitle} from './client/src/components/ui/card';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogHeader,DialogTitle} from './client/src/components/ui/dialog';import {Label} from './client/src/components/ui/label';import {Skeleton} from './client/src/components/ui/skeleton';
const __payrollXlsx={...X,z};const zero={income:0,salesCost:0,payroll:0,expense:0,incomeTax:0,otherIncome:0,otherExpense:0,profitShare:0,netProfitCents:0,distributionBaseCents:0,poolCents:0};
const employees=[{id:1001,name:'验收甲',status:'active'},{id:1002,name:'验收乙',status:'active'},{id:1003,name:'验收丙',status:'active'},{id:1004,name:'验收丁',status:'active'}];
function empty(year){return {companyId:'51dianzi-platform',year,revision:7,store:{entries:[],years:[],templates:[]},equity:{year,performanceRecords:[],allocationRecords:[],payments:[]},profit:zero,totals:zero,cashInCents:0,cashOutCents:0,monthly:[]};}
const stores=new Map();const get=year=>{if(!stores.has(year))stores.set(year,empty(year));return structuredClone(stores.get(year));};
window.__payrollRequests=[];window.__payrollSourceRequests=[];
const rpc={meta:{query:async()=>({companyId:'51dianzi-platform',companyName:'隔离界面验收（非正式数据）',actorId:1001,canRead:true,canWrite:true,canReview:true,isSuper:false,employees})},workspace:{query:async({year})=>get(year)},payrollSources:{query:async({period,employeeId})=>{window.__payrollSourceRequests.push({period,employeeId});return {status:'available',period,employeeId,totalCents:1234,items:[{key:'sales:1:'+employeeId,kind:'sales',enterpriseId:1,orderId:employeeId,orderNo:'TEST-S-'+employeeId,party:'隔离测试客户',amountCents:1234,policyVersion:'20261117-per-order-whole-margin87-after-expenses',financialAuditId:1,paid:true,shipped:true,ruleReady:true,reason:'ready'},{key:'procurement:1:'+employeeId,kind:'procurement',enterpriseId:1,orderId:employeeId,orderNo:'TEST-P-'+employeeId,party:'隔离测试供应商',amountCents:null,policyVersion:null,paid:true,shipped:true,ruleReady:false,reason:'procurement_policy_pending'}]};}},mutate:{mutate:async input=>{window.__payrollRequests.push(structuredClone(input));const w=get(input.year);for(const row of input.action.rows||[]){let e=w.store.entries.find(e=>e.id===row.id);if(e)e.data=row.data;else w.store.entries.push({id:'qa-'+w.store.entries.length,version:1,data:row.data,workflow:{status:'draft',createdBy:1001,lastEditedBy:1001,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}});}w.revision++;stores.set(input.year,w);return structuredClone(w);}}};
const utils={client:{financeEquity:rpc}},auth={user:{id:1001,role:'admin',username:'qa',openId:'local:1001',hasNativeAdminAccount:true},loading:false,error:null,refresh:()=>Promise.resolve()};
const __profileLive={React,jsx,Button,Input,Card,CardContent,CardHeader,CardTitle,Dialog,DialogClose,DialogContent,DialogDescription,DialogHeader,DialogTitle,Label,Skeleton,useQuery,useMutation,useQueryClient,useLocation:()=>['/operations/finance',()=>{}],useAuth:()=>auth,trpc:{useUtils:()=>utils},toast:{success:()=>{}},DashboardLayout:({children})=>jsx.jsx('div',{className:'qa-layout',children}),installAuthSessionClearListener:()=>()=>{}};
${code}
const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById('root')).render(jsx.jsx(QueryClientProvider,{client,children:jsx.jsx(__OPERATIONS_FINANCE_EXPORTS.OperationsFinance,{})}));window.__payrollIsolated=true;
`;
  await esbuild.build({ absWorkingDir: REPO, stdin: { contents: entry, resolveDir: REPO, sourcefile: 'payroll-isolated-browser.tsx', loader: 'tsx' }, bundle: true, write: true, outfile: out + '/qa.js', platform: 'browser', format: 'esm', jsx: 'automatic', target: 'es2020', minify: false, define: { 'process.env.NODE_ENV': '"development"' } });
  const baseline = fs.readFileSync(WORK + '/baseline/index.html', 'utf8');
  const styles = [...baseline.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)].map(m => '<link rel="stylesheet" href="' + new URL(m[1], 'https://admin.51dianzi.com/').href + '">').join('');
  fs.writeFileSync(out + '/finance.css', css);
  fs.writeFileSync(out + '/index.html', '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>工资隔离验收</title>' + styles + '<link rel="stylesheet" href="/finance.css"><style>body{margin:0;background:#f8fafc;font-family:Arial,"Microsoft Yahei",sans-serif}.qa-layout{padding:16px}</style></head><body><div id="root"></div><script type="module" src="/qa.js"></script></body></html>\n');
  console.log('PAYROLL_BROWSER_HARNESS_READY', out);
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
