import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';
import esbuild from 'esbuild';
import vm from 'node:vm';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const bridgeModules = new Map([
  ['server/db.ts', 'd51:db'], ['server/adminDb.ts', 'd51:adminDb'],
  ['server/storage.ts', 'd51:storage'], ['server/_core/trpc.ts', 'd51:trpc'],
  ['server/services/enterpriseRequestContext.ts', 'd51:enterpriseRequestContext'],
  ['server/services/channelInventory.ts', 'd51:channelInventory'],
  ['server/services/crmCustomers.ts', 'd51:crmCustomers'],
  ['server/services/businessModuleAccess.ts', 'd51:businessModuleAccess'],
]);
function parse(code) {
  const a = ts.createSourceFile('native.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.equal(a.parseDiagnostics.length, 0, 'Native JavaScript must parse');
  return a;
}
function find(root, predicate) {
  const out = []; const walk = node => { if (predicate(node)) out.push(node); ts.forEachChild(node, walk); }; walk(root); return out;
}
function one(nodes, label) { assert.equal(nodes.length, 1, 'Expected one ' + label); return nodes[0]; }
function fn(a, name) { return one(find(a, n => ts.isFunctionDeclaration(n) && n.name?.text === name), name); }
function objectCall(root, a) {
  return one(find(root, n => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'object' && ts.isObjectLiteralExpression(n.arguments[0])), 'strict DTO object');
}
export async function buildCustomerStockReadRuntime(repo, out) {
  const built = await esbuild.build({
    stdin: { contents: `import { createChannelTeamInventoryService } from './server/services/channelTeamInventory';\nimport { createChannelInventoryManagementService } from './server/services/channelInventoryManagement';\nexport function createCustomerStockPageServices(getDb) { return { team: createChannelTeamInventoryService({getDb}), management: createChannelInventoryManagementService({getDb}) }; }\n`, resolveDir: repo, loader: 'ts', sourcefile: 'customer-stock-page-read-entry.ts' },
    bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', target: 'node22', tsconfig: path.join(repo, 'tsconfig.json'), metafile: true,
    plugins: [{ name: 'share-native-identity-and-database', setup(build) {
      build.onResolve({ filter: /.*/ }, args => {
        if (args.path === '@trpc/server') return { path: 'd51:trpcError', external: true };
        if (!args.path.startsWith('.') || !args.resolveDir) return null;
        let p = path.resolve(args.resolveDir, args.path);
        if (!path.extname(p)) p += '.ts';
        else if (p.endsWith('.js') && fs.existsSync(p.slice(0, -3) + '.ts')) p = p.slice(0, -3) + '.ts';
        const key = bridgeModules.get(path.relative(repo, p));
        return key ? { path: key, external: true } : null;
      });
    } }],
  });
  for (const input of Object.keys(built.metafile.inputs)) assert(!/(?:^|\/)(?:db\.ts|adminDb\.ts|enterpriseRequestContext\.ts|internalBusinessOfficialGrant\.ts|internalBusinessAccess\.ts|internalBusinessDelegation\.ts|crmCustomers\.ts|businessModuleAccess\.ts|channelInventory\.ts)$|teamManagement\/businessRuntime/.test(input), 'Native identity/database/authorization module was duplicated: ' + input);
  const cjs = built.outputFiles[0].text, imports = {};
  fs.mkdirSync(out, {recursive:true}); fs.writeFileSync(path.join(out,'customer-stock-page-bundle.cjs'),cjs);
  fs.writeFileSync(path.join(out,'customer-stock-page-metafile.json'),JSON.stringify(built.metafile,null,2)+'\n');
  for (const m of cjs.matchAll(/\b(\w+)\s*=\s*(?:__toESM\()?require\("(d51:[^"]+)"\)/g)) {
    const names = [...cjs.matchAll(new RegExp('\\b' + m[1] + '\\.(\\w+)', 'g'))].map(x => x[1]);
    imports[m[2]] = [...new Set([...(imports[m[2]] || []), ...names])].sort();
  }
  assert(imports['d51:channelInventory']?.includes('ChannelInventoryError'), 'Share native inventory error identity');
  assert(imports['d51:trpcError']?.includes('TRPCError'), 'Share native tRPC error identity');
  assert.deepEqual(imports['d51:crmCustomers'], ['assertCrmCustomerPolicy', 'crmCustomerPolicyWhere', 'resolveCrmCustomerPolicy']);
  assert.deepEqual(imports['d51:businessModuleAccess'], ['resolveBusinessModuleAccess']);
  const runtime = `import {createRequire} from 'node:module';\nconst nativeRequire=createRequire(import.meta.url);\nexport function buildCustomerStockPageRuntime(bridge){\nconst module={exports:{}};const exports=module.exports;\nconst require=name=>name.startsWith('d51:')?bridge[name]:nativeRequire(name);\nfor(const[key,names]of Object.entries(${JSON.stringify(imports)}))for(const name of names)if(!bridge[key]||bridge[key][name]===undefined)throw Error('Missing customer stock native bridge '+key+'.'+name);\n${cjs}\nreturn module.exports;\n}\n`;
  new vm.SourceTextModule(runtime);
  const runtimeName = 'customerStockPage.' + sha(runtime).slice(0, 24) + '.runtime.mjs';
  fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, runtimeName), runtime);
  const sourceHashes = {};
  for (const p of Object.keys(built.metafile.inputs)) {
    const full = path.isAbsolute(p) ? p : path.resolve(repo, p);
    if (fs.existsSync(full) && path.relative(repo, full).startsWith('server/') || fs.existsSync(full) && path.relative(repo, full).startsWith('shared/')) sourceHashes[path.relative(repo, full)] = sha(fs.readFileSync(full));
  }
  return { runtimeName, runtimeSha256: sha(runtime), imports, sourceHashes };
}
function insertions(code, entries, prefix) {
  const sorted = [...entries].sort((a,b) => a.position-b.position);
  let next = code;
  for (const e of [...sorted].reverse()) next = next.slice(0, e.position) + e.text + next.slice(e.position);
  let offset = 0;
  const inverse = sorted.map(e => { const p=e.position+offset;offset+=e.text.length;return {...e, newPosition:p}; });
  let restored=next;
  for(const e of [...inverse].reverse()){assert.equal(restored.slice(e.newPosition,e.newPosition+e.text.length),e.text);restored=restored.slice(0,e.newPosition)+restored.slice(e.newPosition+e.text.length);}
  assert.equal(restored,code,'Unrelated native code changed');
  next=prefix+next;parse(next);new vm.SourceTextModule(next);
  return { code: next, records: inverse.map(({label,position,newPosition,text})=>({label,position,newPosition:newPosition+prefix.length,length:text.length})), unrelatedNativeBytesUnchanged:true };
}
export function patchCustomerStockPageFront(code, runtime) {
  const a=parse(code), router=fn(a,'createChannelInventoryRouter');
  assert(!code.includes('__customerStockPageReadServices'),'Customer stock runtime already present');
  const stock=one(find(router,n=>ts.isPropertyAssignment(n)&&n.name.getText(a)==='listTeamMaterials'),'stock read property');
  const stockCall=objectCall(stock,a), stockObject=stockCall.arguments[0], stockZ=stockCall.expression.expression.getText(a);
  assert(!stockObject.properties.some(n=>n.name?.getText(a)==='customerId'));
  const batch=one(find(a,n=>ts.isVariableDeclaration(n)&&n.name.getText(a)==='listUploadBatchesSchema'),'batch schema');
  const batchCall=objectCall(batch,a), batchObject=batchCall.arguments[0], batchZ=batchCall.expression.expression.getText(a);
  assert(!batchObject.properties.some(n=>n.name?.getText(a)==='customerId'));
  const management=one(find(router,n=>ts.isVariableDeclaration(n)&&n.name.getText(a)==='management'&&ts.isCallExpression(n.initializer)&&n.initializer.expression.getText(a)==='createChannelInventoryManagementService'),'native management instance');
  const statement=management.parent.parent;
  assert(ts.isVariableStatement(statement));
  for(const names of Object.values(runtime.imports))for(const name of names){assert(/^[A-Za-z_$][\w$]*$/.test(name));assert(find(a,n=>n.name?.text===name&&((ts.isVariableDeclaration(n)&&n.parent.parent.parent===a)||(ts.isFunctionDeclaration(n)&&n.parent===a)||ts.isImportSpecifier(n)||ts.isImportClause(n))).length>0,'Native bridge declaration missing: '+name);}
  const bridge=Object.entries(runtime.imports).map(([key,names])=>JSON.stringify(key)+':{'+names.map(n=>JSON.stringify(n)+':'+n).join(',')+'}').join(',');
  const injection=`\n/* customer inventory read hotfix: only two read methods replaced */\nconst __customerStockPageReadServices=__buildCustomerStockPageRuntime({${bridge}}).createCustomerStockPageServices(getDb);\nteam.listTeamMaterials=__customerStockPageReadServices.team.listTeamMaterials;\nmanagement.listUploadBatches=__customerStockPageReadServices.management.listUploadBatches;\n`;
  const prefix=`import {buildCustomerStockPageRuntime as __buildCustomerStockPageRuntime} from '../runtime/${runtime.runtimeName}';\n`;
  const patched=insertions(code,[
    {label:'strict-customer-stock-dto',position:stockObject.end-1,text:', customerId: '+stockZ+'.number().int().safe().positive().optional() '},
    {label:'strict-customer-batch-dto',position:batchObject.end-1,text:', customerId: '+batchZ+'.number().int().safe().positive().optional() '},
    {label:'two-native-read-methods-bridged',position:statement.end,text:injection},
  ],prefix);
  return {...patched, bridgeRequirements:runtime.imports};
}
export function patchCustomerStockPageAdmin(code) {
  const a=parse(code), forwarding=fn(a,'forwardBusinessMethod');
  const declaration=one(find(forwarding,n=>ts.isVariableDeclaration(n)&&n.name.getText(a)==='customerInventory'),'customer inventory scope detector');
  const eq=one(find(declaration,n=>ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.EqualsEqualsEqualsToken&&n.left.getText(a)==='capability.method'&&ts.isStringLiteral(n.right)&&n.right.text==='channelInventory.listTeamMaterials'),'native customer inventory method check');
  const old=eq.getText(a), replacement='["channelInventory.listTeamMaterials", "channelInventory.listUploadBatches"].includes(capability.method)';
  const next=code.slice(0,eq.getStart(a))+replacement+code.slice(eq.end);
  assert.equal(next.slice(0,eq.getStart(a))+old+next.slice(eq.getStart(a)+replacement.length),code);
  parse(next);new vm.SourceTextModule(next);
  return {code:next,records:[{label:'customer-batch-same-local-scope-fence',position:eq.getStart(a),oldLength:old.length,newLength:replacement.length}],unrelatedNativeBytesUnchanged:true};
}
