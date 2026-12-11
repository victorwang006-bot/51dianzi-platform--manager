import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
export { sha, parse, find, one, applyEdits, checkNewBindings, esmSyntax, ensureCssCode, mainGuard } from '../inbound-document-20261211/common.mjs';
import { sha } from '../inbound-document-20261211/common.mjs';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '../..');
export const BASELINE = path.resolve(process.env.CURRENT_BASELINE_DIR || '/home/ubuntu/work/inbound-editor-clarity-release/baseline');
export const OUT = path.resolve(process.env.RELEASE_OUT_DIR || '/home/ubuntu/work/inbound-editor-clarity-release/output');
export const ANALYSIS = path.resolve(process.env.RELEASE_ANALYSIS_DIR || '/home/ubuntu/work/inbound-editor-clarity-release/analysis');
export const OLD = Object.freeze({
  front: 'c297f42c5c3dfa21ab9fb2735cc0b52ad7b1f8e4b1e7ee369cc6b4bcbffcdbcb',
  admin: '51d8215f0389a0e02b9da04110f653107cca3d013c886f7ffb5555e0e5328f7c',
  html: '4a44a527eb5608628aeb37d7b70e37816f9e8c2a0fb092f32241541c5e666bb6',
  bwp: '12a387ba6f2cb36cb920378a5ac7cf934aa102e629a2663cf06b2bfac473eb95',
  bwpName: 'BusinessWorkbenchPage-inbound-document-20261211-12a387ba6f2cb36cb920378a.js',
  runtimeName: 'inboundPackage.8a83e667380a6daf0490420f.runtime.mjs',
  runtimeSha256: '8a83e667380a6daf0490420f86b47173e0930648d2ae58df0ef6ab16045dd5f0',
});
export function loadBaseline(name, expected) {
  const file = path.join(BASELINE, name), text = fs.readFileSync(file, 'utf8');
  assert.equal(sha(text), expected, 'Only exact current formal baseline allowed: ' + file);
  return { file, text, sha256: expected };
}
export function gate() {
  assert(process.argv.includes('--sources-ready'), 'Parent-confirmed --sources-ready is mandatory; --inspect never compiles canonical UI.');
}
function saveTo(dir, name, value) {
  assert(!['/', '/home', '/home/ubuntu', '/home/ubuntu/work'].includes(dir), 'Unsafe output directory');
  assert(!dir.startsWith(REPO + path.sep) && dir !== REPO && dir !== BASELINE && !dir.startsWith(BASELINE + path.sep), 'Artifacts/probes must stay outside repository and baseline');
  assert(path.basename(name) === name && name !== '.' && name !== '..', 'Flat artifact name required');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name), tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return file;
}
export const save = (name, value) => saveTo(OUT, name, value);
export const saveAnalysis = (name, value) => saveTo(ANALYSIS, name, value);
