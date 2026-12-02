'use strict';
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const B='/home/ubuntu/inventory-diagnosis/finance-equity-20261202/baseline',O='/home/ubuntu/inventory-diagnosis/finance-equity-20261202';
const h=fs.readFileSync(B+'/index.html','utf8'),mp=JSON.parse(h.match(/<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/)[1]);
const parts=['DashboardLayout','Profile','index-error-recovery'];
const one=(a,p)=>{const xs=[];function v(n){if(p(n))xs.push(n);n.forEachChild(v)}v(a);return xs;};
const printer=ts.createPrinter({newLine:ts.NewLineKind.LineFeed});
let text='';
for(const part of parts){const vals=[...new Set(Object.values(mp.imports))].filter(v=>v.includes(part));if(vals.length!==1)throw Error(part+' not unique');const u=vals[0],s=fs.readFileSync(B+u,'utf8'),a=ts.createSourceFile(u,s,99,true,ts.ScriptKind.JS);text+='\n=== '+part+' '+u+' ===\n';text+=a.statements.filter(n=>ts.isImportDeclaration(n)||ts.isExportDeclaration(n)).map(n=>n.getText(a)).join('\n')+'\n';
if(part==='Profile')for(const n of one(a,n=>ts.isFunctionDeclaration(n)&&n.name&&(/personalProfile|profile/.test(n.name.text)||n.getText(a).includes('__profileLive'))))text+=printer.printNode(ts.EmitHint.Unspecified,n,a)+'\n';
if(part==='DashboardLayout'){for(const n of one(a,n=>ts.isVariableDeclaration(n)&&n.name.getText(a).startsWith('__admin_workbench')))text+=printer.printNode(ts.EmitHint.Unspecified,n,a)+'\n';for(const n of one(a,n=>ts.isArrayLiteralExpression(n)&&n.elements.some(e=>ts.isObjectLiteralExpression(e)&&e.properties.some(p=>p.name?.getText(a)==='path'&&ts.isStringLiteral(p.initializer)&&p.initializer.text==='/profile'))))text+='MENU_ARRAY\n'+printer.printNode(ts.EmitHint.Unspecified,n,a)+'\n';}
if(part==='index-error-recovery'){for(const n of one(a,n=>ts.isCallExpression(n)&&n.arguments.some(x=>ts.isObjectLiteralExpression(x)&&x.properties.some(p=>p.name?.getText(a)==='path'&&ts.isStringLiteral(p.initializer)&&p.initializer.text==='/profile')))){text+='PROFILE_ROUTE\n'+printer.printNode(ts.EmitHint.Unspecified,n,a)+'\n';const arg=n.arguments.find(ts.isObjectLiteralExpression);const p=arg.properties.find(p=>p.name?.getText(a)==='component');if(p){const name=p.initializer.getText(a);for(const d of one(a,x=>ts.isVariableDeclaration(x)&&x.name.getText(a)===name||ts.isFunctionDeclaration(x)&&x.name?.text===name))text+='ROUTE_COMPONENT\n'+printer.printNode(ts.EmitHint.Unspecified,d,a)+'\n';}}
for(const n of one(a,n=>ts.isVariableDeclaration(n)&&n.initializer&&n.initializer.getText(a).includes('Profile-')&&n.initializer.getText(a).length<6000))text+='PROFILE_LOADER\n'+printer.printNode(ts.EmitHint.Unspecified,n,a)+'\n';}
}
fs.writeFileSync(O+'/native-slots.txt',text);console.log('Native slot excerpts written',O+'/native-slots.txt','chars',text.length);
