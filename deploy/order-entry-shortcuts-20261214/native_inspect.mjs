import assert from 'node:assert/strict';
import ts from 'typescript';
import {parse,find,sha} from '../orders-reliability-20261211/native_analysis.mjs';

export function inspectSales(source){
  const ast=parse(source), modules=find(ast,n=>ts.isVariableDeclaration(n)&&n.name.getText(ast)==='__or11_salesModule');
  assert.equal(modules.length,2,'Both actual order modules must be found');
  const blocks=[...source.matchAll(/\/\* __sv2_sales_BEGIN [a-f0-9]+ \*\/[\s\S]*?\/\* __sv2_sales_END \*\//g)];
  assert.equal(blocks.length,2);
  const names=['nativeReact','trpc','trpc2','useAuth','useCompanyStockScope','useBusinessScope','businessStorageScope','useAdminNewInformationContextRows','AdminNewInformationRowBadge','SalesCustomerPicker','CustomerCreateForm','CompanyStockShipmentForm','Button','Dialog','DialogContent','DialogHeader','DialogTitle'];
  const records=modules.map(module=>{
    assert(ts.isCallExpression(module.initializer));let expression=module.initializer.expression;
    while(ts.isParenthesizedExpression(expression))expression=expression.expression;
    assert(ts.isArrowFunction(expression)&&ts.isBlock(expression.body));
    const direct=new Map(expression.body.statements.filter(ts.isVariableStatement).flatMap(st=>[...st.declarationList.declarations]).filter(d=>d.initializer&&ts.isIdentifier(d.name)).map(d=>[d.name.text,d.initializer]));
    const resolve=(name,seen=new Set())=>{assert(!seen.has(name),'No cyclic native bridge');seen.add(name);const value=direct.get(name);assert(value,'Actual bridge missing '+name);if(ts.isIdentifier(value)&&direct.has(value.text))return resolve(value.text,seen);return value.getText(ast);};
    const map={};for(const name of names){if(direct.has(name))map[name==='nativeReact'?'React':name==='trpc2'?'trpc':name]=resolve(name);}
    for(const key of ['React','trpc','useAuth','useBusinessScope','businessStorageScope','Dialog','Button'])assert(map[key],'Missing canonical native bridge '+key);
    const block=blocks.find(b=>b.index<=module.getStart(ast)&&b.index+b[0].length>=module.end);assert(block);
    return {start:block.index,end:block.index+block[0].length,map,moduleStart:module.getStart(ast),nativeModuleSha256:sha(module.getText(ast))};
  });
  return {ast,records};
}
