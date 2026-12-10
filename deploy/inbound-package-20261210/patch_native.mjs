import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const front = path.join(root, "client/src/business/platform/client/src");
const read = p => fs.readFileSync(p, "utf8");
function parse(source) {
  const ast = ts.createSourceFile("native.js", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (ast.parseDiagnostics.length) throw new Error("Native JS parse failed: " + ast.parseDiagnostics.slice(0, 3).map(x => ts.flattenDiagnosticMessageText(x.messageText, " ")).join("; "));
  return ast;
}
function find(ast, test) {
  const out = [];
  const walk = node => { if (test(node)) out.push(node); ts.forEachChild(node, walk); };
  walk(ast); return out;
}
function one(nodes, label) { if (nodes.length !== 1) throw new Error(`${label}: expected 1 anchor, got ${nodes.length}`); return nodes[0]; }
function compileModule(sourcePath, jsxFactory = "React.createElement") {
  const source = read(sourcePath);
  const ast = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const statements = ast.statements.filter(n => !ts.isImportDeclaration(n) && !ts.isExportAssignment(n));
  let body = statements.map(n => n.getText(ast)).join("\n").replace(/\bexport\s+(?=(?:function|const|type|interface|class)\b)/g, "");
  const out = ts.transpileModule(body, { fileName: sourcePath, compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React, jsxFactory, jsxFragmentFactory: "React.Fragment" }, reportDiagnostics: true });
  const errors = (out.diagnostics || []).filter(x => x.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new Error("TSX compile failed: " + errors.map(x => ts.flattenDiagnosticMessageText(x.messageText, " ")).join("; "));
  return out.outputText;
}
function lazyWrapper(name, cache, aliases, module, component, css) {
  return `var ${cache};\nfunction ${name}(props) {\n  if (!${cache}) ${cache} = (() => {\n${aliases}\n${module}\nreturn ${component};\n})();\n  return d.createElement(d.Fragment, null, d.createElement("style", null, ${JSON.stringify(css)}), d.createElement(${cache}, props));\n}\n`;
}

/** Pure local transformation only. Caller owns manifest, output files, full parse and deployment. */
export function patchNative(bwp) {
  const initial = parse(bwp), edits = [], records = [];
  const edit = (start, end, text, label) => { edits.push({ start, end, text, label }); records.push({ label, start, end }); };
  const dialog = one(find(initial, n => ts.isFunctionDeclaration(n) && n.name?.text === "__i2_Dialog"), "active inbound dialog");
  const bulk = one(find(initial, n => ts.isFunctionDeclaration(n) && n.name?.text === "go" && n.getText(initial).includes("defaultBuyerUserId")), "active bulk form go");
  const excel = [...new Set([...bulk.getText(initial).matchAll(/import\(["']([^"']*xlsx[^"']*\.js)["']\)/g)].map(x => x[1]))];
  if (excel.length !== 1) throw new Error("Expected one existing native XLSX asset path");
  const helper = read(path.join(here, "native-inbound.js"));
  const common = `const React = d; const inboundEntryFigures = __ip_figures, packageTotalError = __ip_totalError, convertInboundPriceBasis = __ip_convert;`;
  const bulkAliases = `${common}
const useEffect = d.useEffect, useMemo = d.useMemo, useRef = d.useRef, useState = d.useState;
const ErpHelperText = Xn, ErpSegmentedControl = Yn, trpc = Kn, InboundDocuments = Hn, stableInboundDocuments = Oe, useInboundDocumentDraft = Qn, toast = jr;
const attachImportedProcurementBuyer = qr, defaultProcurementBuyer = Xr, procurementBuyerDraftError = Vn, procurementBuyerOptionLabel = Yr, selectedProcurementBuyer = Gt;
const INBOUND_BULK_FIELDS = Ot, INBOUND_BULK_FILE_MAX_BYTES = Kr, INBOUND_BULK_MAX_ROWS = be, validInboundDate = Qr;
const emptyInboundBulkRow = Hr, mapInboundBulkRows = Vr, parseInboundPaste = Wr, suggestInboundBulkMapping = Zt, validateInboundBulkDraft = Jr, validateInboundBulkMapping = Gr;
const CNY_TAX_EXCLUDED = Zr, CNY_TAX_INCLUDED = en, DEFAULT_INBOUND_TAX_RATE = ea;`;
  const editorAliases = `${common}
const typedTrpc = Ue, toast = p, INBOUND_BULK_MAX_ROWS = be, validInboundDate = Qr, MAX_INBOUND_QTY = rn;
const selectedProcurementBuyer = Gt, stableInboundDocuments = Oe, InboundDocuments = Hn;
const currentYear = mr, emptyForm = () => ({ ...yo(), pricingMode: "unit", packageTotalCost: "" }), newRequestId = Nt, todayLocal = Be, uppercasePartNumber = lr;
const Dialog = __piLive.uiDialog, DialogContent = __piLive.uiDialogContent, DialogHeader = __piLive.uiDialogHeader, DialogTitle = __piLive.uiDialogTitle, CustomerCreateForm = __piLive.CustomerCreateForm;`;
  let bulkModule = compileModule(path.join(front, "components/inbound/BulkInboundForm.tsx"));
  bulkModule = bulkModule.replaceAll('import("xlsx")', `import(${JSON.stringify(excel[0])})`);
  if (bulkModule.includes('import("xlsx")')) throw new Error("Unresolved native XLSX import");
  const editorModule = compileModule(path.join(front, "components/inbound/InboundOrderEditor.tsx"));
  edit(bulk.getStart(initial), bulk.end, lazyWrapper("go", "__ip_BulkComponent", bulkAliases, bulkModule, "BulkInboundForm", read(path.join(front, "components/inbound/BulkInboundForm.css"))), "bulk-source-compiled-native");
  edit(dialog.getStart(initial), dialog.end, helper + "\n" + lazyWrapper("__i2_Dialog", "__ip_DialogComponent", editorAliases, editorModule, "InboundOrderEditor", read(path.join(front, "components/inbound/InboundOrderEditor.css"))), "dialog-source-compiled-native");

  // Main list edit path: hydrate the pool amount BEFORE original snapshots are taken.
  const nextForms = find(initial, n => ts.isVariableDeclaration(n) && n.name.getText(initial) === "nextForm" && ts.isObjectLiteralExpression(n.initializer) && n.initializer.getText(initial).includes("row.unitCost") && n.initializer.getText(initial).includes("paymentMode"));
  const nextForm = one(nextForms, "inbound list edit nextForm");
  edit(nextForm.initializer.end - 1, nextForm.initializer.end - 1, "\n...__ip_formValues(row),\n", "list-edit-pool-hydration");
  const defaultForms = find(initial, n => ts.isVariableDeclaration(n) && n.name.getText(initial) === "yo" && n.initializer?.getText(initial).includes('partNumber: ""'));
  const defaultForm = one(defaultForms, "inbound default form yo");
  const originalDefault = defaultForm.initializer.getText(initial);
  edit(defaultForm.initializer.getStart(initial), defaultForm.initializer.end, originalDefault.replace('unitCost: "",', 'unitCost: "", pricingMode: "unit", packageTotalCost: "",'), "default-form-pricing-fields");

  // Replace only the two pure message/audit helpers from source; no other native bindings change.
  const moneyPath = path.join(front, "lib/inboundOrderMoney.ts"), moneyText = read(moneyPath), moneyAst = ts.createSourceFile(moneyPath, moneyText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  for (const name of ["__i2_error", "__i2_historyDiff"]) {
    const nativeFn = one(find(initial, n => ts.isFunctionDeclaration(n) && n.name?.text === name), name);
    const sourceFn = one(find(moneyAst, n => ts.isFunctionDeclaration(n) && n.name?.text === name), "source " + name);
    const js = ts.transpileModule(sourceFn.getText(moneyAst).replace(/^export\s+/, ""), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    edit(nativeFn.getStart(initial), nativeFn.end, js, "money-audit-" + name);
  }

  // Sales details only: both __sv2_sales factory copies must get the same recovery card.
  const financeFns = find(initial, n => ts.isFunctionDeclaration(n) && n.name?.text === "__sv2_Finance");
  if (financeFns.length !== 2) throw new Error(`Expected 2 sales native finance blocks, got ${financeFns.length}`);
  const recoveryModule = compileModule(path.join(front, "components/SalesPackageRecovery.tsx"), "__sv2_h");
  const recoveryCss = read(path.join(front, "components/SalesPackageRecovery.css"));
  for (const [index, financeFn] of financeFns.entries()) edit(financeFn.getStart(initial), financeFn.getStart(initial), `\n${recoveryModule}\nfunction __ip_SalesRecovery(props) { if (!props.recovery?.pools?.length) return null; return __sv2_h("div", null, __sv2_h("style", null, ${JSON.stringify(recoveryCss)}), SalesPackageRecovery(props)); }\n`, "sales-recovery-component-" + index);
  const packageFinanceConditions = find(initial, n => ts.isBinaryExpression(n) && n.getText(initial) === "!isNew && sameQty");
  if (packageFinanceConditions.length !== 2) throw new Error(`Expected 2 sales finance-base conditions, got ${packageFinanceConditions.length}`);
  for (const [index, condition] of packageFinanceConditions.entries()) edit(condition.getStart(initial), condition.end, "!isNew && sameQty && !(order?.profitBreakdown?.packageRecovery && diffs.length)", "sales-package-estimate-freshness-" + index);
  const financeCalls = find(initial, n => ts.isCallExpression(n) && n.expression.getText(initial) === "__sv2_h" && n.arguments[0]?.getText(initial) === "__sv2_Finance");
  if (financeCalls.length !== 2) throw new Error(`Expected 2 details finance calls, got ${financeCalls.length}`);
  for (const [index, call] of financeCalls.entries()) edit(call.end, call.end, ', __sv2_h(__ip_SalesRecovery, { recovery: order?.profitBreakdown?.packageRecovery })', "sales-details-recovery-call-" + index);

  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let lastStart = Infinity;
  for (const e of edits) { if (e.end > lastStart) throw new Error("Overlapping native edits: " + e.label); bwp = bwp.slice(0, e.start) + e.text + bwp.slice(e.end); lastStart = e.start; }
  parse(bwp);
  patchNative.lastRecords = records;
  return bwp;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error("Usage: node patch_native.mjs input-BWP.js output-BWP.js");
  const result = patchNative(read(input)); fs.writeFileSync(output, result);
  console.log(JSON.stringify({ output, bytes: Buffer.byteLength(result), records: patchNative.lastRecords }, null, 2));
}
