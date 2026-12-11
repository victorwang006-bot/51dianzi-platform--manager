import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
export { sha, parse, find, one, applyEdits, checkNewBindings, esmSyntax, ensureCssCode, mainGuard } from '../inbound-document-20261211/common.mjs';
import { sha } from '../inbound-document-20261211/common.mjs';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '../..');
export const BASELINE = path.resolve(process.env.CURRENT_BASELINE_DIR || '/home/ubuntu/work/inbound-receive-list-release/baseline');
export const OUT = path.resolve(process.env.RELEASE_OUT_DIR || '/home/ubuntu/work/inbound-receive-list-release/output');

export const OLD = Object.freeze({
  front: 'c297f42c5c3dfa21ab9fb2735cc0b52ad7b1f8e4b1e7ee369cc6b4bcbffcdbcb',
  admin: '51d8215f0389a0e02b9da04110f653107cca3d013c886f7ffb5555e0e5328f7c',
  html: 'b7560548cfdfb329763b575a0639794fba27f72546e3208e71dab85a730b1de7',
  bwp: '6af1c8987f4da86889f7f6fdecb79212c613defddffcff3d2d4be85f628861b0',
  bwpName: 'BusinessWorkbenchPage-inbound-list-clarity-20261211-6af1c8987f4da86889f7f6fd.js',
  runtimeName: 'inboundPackage.8a83e667380a6daf0490420f.runtime.mjs',
  runtimeSha256: '8a83e667380a6daf0490420f86b47173e0930648d2ae58df0ef6ab16045dd5f0',
});

export function loadBaseline(name, expected) {
  const file = path.join(BASELINE, name);
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(sha(text), expected, 'Only exact current formal baseline allowed: ' + file);
  return { file, text, sha256: expected };
}

export function gate() {
  assert(process.argv.includes('--sources-ready'), 'Explicit --sources-ready flag required');
}

export function save(name, value) {
  assert(!['/', '/home', '/home/ubuntu', '/home/ubuntu/work'].includes(OUT), 'Unsafe output directory');
  assert(!OUT.startsWith(REPO + path.sep) && OUT !== REPO && OUT !== BASELINE && !OUT.startsWith(BASELINE + path.sep), 'Artifacts must stay outside repository and baseline');
  assert(path.basename(name) === name && name !== '.' && name !== '..', 'Flat artifact name required');
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name);
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return file;
}
