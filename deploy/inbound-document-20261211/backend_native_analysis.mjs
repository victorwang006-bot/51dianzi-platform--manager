import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
export function analyzeNativeImports(root,bridges,oldMap) {
  const config=ts.readConfigFile(path.join(root,'tsconfig.json'),ts.sys.readFile).config;
  const options=ts.parseJsonConfigFileContent(config,ts.sys,root).options;
  const native=new Map([...bridges].map(([file,key])=>[path.join(root,file),key]));
  const seen=new Set(),imports={},sourceHashes=[];
  function walk(file) {
    if(seen.has(file)||!fs.existsSync(file))return;seen.add(file);
    const text=fs.readFileSync(file,'utf8'),ast=ts.createSourceFile(file,text,99,true,ts.ScriptKind.TS);
    for(const node of ast.statements.filter(n=>ts.isImportDeclaration(n)||ts.isExportDeclaration(n))) {
      if(!node.moduleSpecifier||node.isTypeOnly||node.importClause?.isTypeOnly)continue;
      const specifier=node.moduleSpecifier.text;
      if(!specifier.startsWith('.')&&!specifier.startsWith('@/'))continue;
      const resolved=ts.resolveModuleName(specifier,file,options,ts.sys).resolvedModule;
      if(!resolved)continue;const target=resolved.resolvedFileName;
      if(native.has(target)) {
        const key=native.get(target),bindings=node.importClause?.namedBindings;let names=[];
        if(bindings&&ts.isNamedImports(bindings))names=bindings.elements.filter(e=>!e.isTypeOnly).map(e=>e.propertyName?.text||e.name.text);
        if(bindings&&ts.isNamespaceImport(bindings)) {
          function visit(n){if(ts.isPropertyAccessExpression(n)&&n.expression.getText(ast)===bindings.name.text)names.push(n.name.text);ts.forEachChild(n,visit);}visit(ast);
        }
        imports[key]=[...new Set([...(imports[key]||[]),...names])].sort();
      } else if(target.startsWith(root+path.sep))walk(target);
    }
  }
  for(const p of ['server/routers/inbound.ts','server/routers/crmSalesOrder.ts','server/services/companyStock.ts','server/routers/personalPerformance.ts','server/routers/personalCommission.ts'])walk(path.join(root,p));
  return {status:'SOURCE_AST_IMPORT_ANALYSIS_NOT_FINAL_BUNDLE',analyzedFiles:seen.size,imports,additionalNativeImports:Object.fromEntries(Object.entries(imports).map(([key,names])=>[key,names.filter(n=>!oldMap[key]?.includes(n))])),sourceMayStillChange:true,limitation:'Imports erased by tree shaking may appear here. Final runtime requirements are always re-derived from emitted CJS.'};
}
