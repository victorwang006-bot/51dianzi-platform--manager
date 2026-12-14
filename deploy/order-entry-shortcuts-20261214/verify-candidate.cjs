#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm'),ts=require('typescript');
const {JSDOM}=require('jsdom'),React=require('react');
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'http://isolated.example/'});
Object.assign(global,{window:dom.window,document:dom.window.document,sessionStorage:dom.window.sessionStorage,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
const {createRoot}=require('react-dom/client');
const source=fs.readFileSync('/home/ubuntu/work/order-entry-shortcuts-20261214/output/workbench.js','utf8'),ast=ts.createSourceFile('candidate.js',source,99,true),modules=[];
function walk(n){if(ts.isVariableDeclaration(n)&&n.name.getText(ast)==='__or11_salesModule')modules.push(n);n.forEachChild(walk);}walk(ast);assert.equal(modules.length,2);
const sample={id:5,version:1,customerId:1,customerName:'隔离验收客户',responsibleName:'Yuki',createdByName:'Yuki',sourceType:'company_stock',status:'completed',orderNumber:'XS20261123-5',createdAt:'2026-11-23',orderDate:'2026-11-23',dueDate:'',salesTaxMode:'tax_included',orderedQty:7680,shippedQty:7680,totalAmount:'230400',paidAmount:'230400',monthlyAmount:'0',items:[{id:21,partNumber:'W25N01GVZEIG',brand:'winbond',dateCode:'2025',orderedQty:7680,shippedQty:7680,unitPrice:'30',inboundSlipNo:'RK202611190001'}],companyStockAllocations:[{orderItemId:21,lotId:1,qty:7680,releasedQty:0,consumedQty:7680}],expenseItems:[{title:'招待费',amount:'5000',note:''}],salesExpenses:'5000',profitBreakdown:{costAmount:'166280',netProfit:'50784.40'},payments:[],shipments:[],audits:[]};
const forbidden=()=>{throw Error('Isolation violation: unexpected network or mutation');};
const query=name=>({useQuery:()=>({data:name==='get'?sample:{items:[],total:0},isSuccess:true,isError:false,isFetching:false,refetch:async()=>({data:sample})}),useMutation:()=>({mutateAsync:forbidden,isPending:false}),fetch:async()=>sample,invalidate:async()=>{}});
const api=new Proxy({},{get:(_,name)=>query(name)}),trpc={useUtils:()=>({crmSalesOrder:api}),crmSalesOrder:api};
const tag=name=>({children,...props})=>{const safe=Object.fromEntries(Object.entries(props).filter(([k])=>['className','role','aria-label','aria-describedby','disabled','type','onClick'].includes(k)));return React.createElement(name,safe,children);};
const Dialog=({open,children})=>open?children:null,Content=tag('section'),Header=tag('div'),Title=tag('h2'),Button=tag('button');
const business={storageScope:'isolation',merchantId:30061,frontUser:{id:7},staffPrincipal:{status:'ready',frontendUserId:7,adminAccountId:101},contextVerification:{state:'verified',identity:'isolation',authorizationVersion:1}};
const live=new Proxy({},{get:(_,key)=>String(key).includes('businessStorageScope')?()=> 'isolation':()=>null});
const env={console,Intl,BigInt,Math,Date,URL,URLSearchParams,setTimeout,clearTimeout,window:dom.window,document:dom.window.document,sessionStorage:dom.window.sessionStorage,fetch:forbidden,crypto:require('node:crypto').webcrypto,p:React,__or11_React:React,nt:trpc,ea:()=>({user:{id:7},isAuthenticated:true,loading:false}),be:()=>({ready:true,identityKey:'isolation',storageScope:'isolation'}),qn:()=>business,__csLive:live,Un:()=>({query:{isError:false,isFetching:false},getRow:()=>({ref:()=>{},isNew:false}),retryDisplayed:()=>{}}),cn:()=>null,Ww:()=>null,tn:()=>null,J:Button,sr:Dialog,or:Content,ir:Header,cr:Title};
(async()=>{for(let index=0;index<modules.length;index++){
 const expression=modules[index].initializer.getText(ast),module=vm.runInNewContext(expression,env,{timeout:15000});const host=dom.window.document.getElementById('root'),root=createRoot(host);
 try{await React.act(async()=>{root.render(React.createElement(module.__sv2_Editor,{session:{id:5},enabled:true,onClose:()=>{},onChanged:()=>{}}));await new Promise(r=>setTimeout(r,25));});
 const text=host.textContent;for(const value of ['XS20261123-5','W25N01GVZEIG','55,784.40','50,784.40','230,400.00','含税销售','不含税销售','订单利润'])assert(text.includes(value),'Actual candidate missing '+value);
 assert.equal(host.querySelector('[aria-label="销售税率"]').tagName,'SPAN');assert.equal(host.querySelector('[aria-label="第1行已出数量"]').textContent,'7,680');assert(!/不扣销售提成|高保真预览|恢复原订单|保存演示修改/.test(text));assert(host.querySelector('[aria-label="第1行销售单价"]'));console.log('ORDER_ENTRY_CANDIDATE_RENDER_PASS',JSON.stringify({copy:index+1,realCompiledModule:true,orderRead:true,gross:'55784.40',net:'50784.40',noBusinessWrites:true}));
 }finally{await React.act(async()=>root.unmount());}
}dom.window.close();})().catch(e=>{console.error(e.stack);process.exitCode=1;});
