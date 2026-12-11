import assert from 'node:assert/strict';
import ts from 'typescript';
import esbuild from 'esbuild';
import { parse, find, one, applyEdits, sha } from '../orders-reliability-20261211/native_analysis.mjs';

export const DOCUMENT_METHODS = [
  { name: 'listDocuments', mode: 'read' },
  { name: 'getDocument', mode: 'read' },
  { name: 'updateDocument', mode: 'write' },
  { name: 'receiveDocument', mode: 'write' },
  { name: 'recordDocumentPayment', mode: 'write' },
];
function declaration(ast, name) {
  return one(find(ast, n => ts.isVariableDeclaration(n) && n.name.getText(ast) === name), name);
}
function appendArray(ast, node, values, label) {
  assert(ts.isArrayLiteralExpression(node));
  const prefix = node.getText(ast).slice(0, -1).trimEnd();
  return { start: node.getStart(ast), end: node.end, text: prefix + (prefix.endsWith(',') ? '' : ',') + '\n' + values.join(',\n') + '\n]', label };
}
function finish(source, edits) {
  const transformed = applyEdits(source, edits);
  parse(transformed.output);
  esbuild.transformSync(transformed.output, { loader: 'js', format: 'esm', target: 'esnext' });
  return {
    code: transformed.output,
    records: edits.map(e => ({ label: e.label, start: e.start, end: e.end, newStart: e.newStart, newEnd: e.newEnd, oldSha256: sha(e.oldText), newSha256: sha(e.text) })),
    unrelatedNativeBytesUnchanged: transformed.restoredByteEqual,
    restoredSha256: transformed.restoredSha256,
    oldSha256: sha(source), newSha256: sha(transformed.output),
  };
}
export function patchFrontGateway(source) {
  const ast = parse(source);
  const ids = declaration(ast, 'BUSINESS_METHOD_IDS');
  assert(ts.isArrayLiteralExpression(ids.initializer));
  const existing = new Set(ids.initializer.elements.filter(ts.isStringLiteral).map(e => e.text));
  for (const m of DOCUMENT_METHODS) assert(!existing.has('inbound.' + m.name), 'Already patched front gateway');
  for (const name of ['INVENTORY_INBOUND_READ', 'INVENTORY_INBOUND']) declaration(ast, name);
  const policies = declaration(ast, 'BUSINESS_METHOD_CAPABILITIES');
  const statement = policies.parent.parent;
  assert(ts.isVariableStatement(statement) && statement.parent === ast, 'Policies must be the native top-level declaration');
  const edits = [
    appendArray(ast, ids.initializer, DOCUMENT_METHODS.map(m => JSON.stringify('inbound.' + m.name)), 'inbound-document-fixed-method-ids'),
    { start: statement.end, end: statement.end, label: 'inbound-document-fixed-permissions', text: '\n' + DOCUMENT_METHODS.map(m => `BUSINESS_METHOD_CAPABILITIES[${JSON.stringify('inbound.' + m.name)}] = ${m.mode === 'read' ? 'INVENTORY_INBOUND_READ' : 'INVENTORY_INBOUND'};`).join('\n') + '\n' },
  ];
  return finish(source, edits);
}
export function patchAdminGateway(source) {
  const ast = parse(source);
  const route = declaration(ast, 'inboundBusinessRouter');
  assert(ts.isCallExpression(route.initializer) && route.initializer.expression.getText(ast) === 'router');
  const object = route.initializer.arguments[0];
  assert(ts.isObjectLiteralExpression(object));
  const existing = new Set(object.properties.map(p => p.name?.getText(ast)));
  for (const m of DOCUMENT_METHODS) assert(!existing.has(m.name), 'Already patched admin gateway');
  for (const name of ['businessQuery', 'businessMutation']) one(find(ast, n => ts.isFunctionDeclaration(n) && n.name?.text === name), 'Native ' + name);
  const capabilities = declaration(ast, 'BUSINESS_METHOD_CAPABILITIES');
  const additions = DOCUMENT_METHODS.map(m => `{method:${JSON.stringify('inbound.' + m.name)},module:'inventory',mode:${JSON.stringify(m.mode)}}`);
  const edits = [
    { start: object.getStart(ast) + 1, end: object.getStart(ast) + 1, label: 'inbound-document-bff-fixed-routes', text: '\n' + DOCUMENT_METHODS.map(m => `${m.name}: ${m.mode === 'read' ? 'businessQuery' : 'businessMutation'}(${JSON.stringify('inbound.' + m.name)}, "inventory"),`).join('\n') + '\n' },
    appendArray(ast, capabilities.initializer, additions, 'inbound-document-bff-capabilities'),
  ];
  return finish(source, edits);
}
