import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
export { sha, parse, find, one, applyEdits, checkNewBindings } from '../orders-reliability-20261211/native_analysis.mjs';
export { esmSyntax, ensureCssCode } from '../orders-reliability-20261211/build_frontend.mjs';
import { sha } from '../orders-reliability-20261211/native_analysis.mjs';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '../..');
export const PLATFORM = process.env.PLATFORM_REPO || '/home/ubuntu/work/platform';
export const BASELINE = process.env.CURRENT_BASELINE_DIR || '/home/ubuntu/work/inbound-document-release/baseline';
export const OUT = process.env.RELEASE_OUT_DIR || '/home/ubuntu/work/inbound-document-release/output';
export const OLD = Object.freeze({
  front: 'ca82a626f032777a07a1b44c4a8af5fde402cac8e26f6b09397d89ee0d957edb',
  admin: '0466905256417bd3cc3a7d17f36d721f315371f606c35f1ee159d833ab12e35a',
  html: '1d02d9747b3c6cfa5e631a084ad56c11f547b2408941b861ee70d131c6935108',
  bwp: '4860714e5e66f0eca8a163da9aa7e47891e79e2b0e7897f9bb961090182a8084',
  bwpName: 'BusinessWorkbenchPage-mall-compact-20261211-4860714e5e66f0eca8a163da.js',
  runtimeName: 'inboundPackage.c884c26b04222816ef149f81.runtime.mjs',
});
export const METHODS = ['listDocuments', 'getDocument', 'updateDocument', 'receiveDocument', 'recordDocumentPayment'];
export function loadBaseline(name, expected, fallback) {
  let file = path.join(BASELINE, name);
  if (!fs.existsSync(file) && fallback) file = fallback;
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(sha(text), expected, 'Only current formal baseline allowed: ' + file);
  return { file, text, sha256: expected };
}
export function gate() { assert(process.argv.includes('--sources-ready'), 'Final compilation requires explicit parent-confirmed --sources-ready. Use --inspect while sources are being written.'); }
export function save(name, value) {
  const resolved = path.resolve(OUT);
  assert(!['/', '/home', '/home/ubuntu', '/home/ubuntu/work'].includes(resolved), 'Refuse output to root/general workspace directory');
  assert(!(resolved === REPO || resolved.startsWith(REPO + path.sep)) || resolved.startsWith(HERE + path.sep), 'Refuse to overwrite manager source directories');
  assert(!(resolved === path.resolve(PLATFORM) || resolved.startsWith(path.resolve(PLATFORM) + path.sep)), 'Refuse to overwrite platform source directory');
  assert(path.basename(name) === name && name !== '.' && name !== '..', 'Output artifact must be a flat basename');
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name), tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return file;
}
export function mainGuard(url, main) { if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(url)) main().catch(e => { console.error(e.stack || e); process.exitCode = 1; }); }
