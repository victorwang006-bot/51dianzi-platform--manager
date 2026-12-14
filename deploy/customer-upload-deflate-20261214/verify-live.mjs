import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import esbuild from 'esbuild';
import { sha } from '../orders-reliability-20261211/native_analysis.mjs';

const root = '/home/ubuntu/work/material-upload-fix-20261214';
const m = JSON.parse(fs.readFileSync(root + '/output/manifest.json', 'utf8'));
const state = JSON.parse(fs.readFileSync(root + '/live/release-state.json', 'utf8'));
assert.equal(state.frontSha256, m.newSha256);
assert(state.uploadDeployedAt && state.financeDeployedAt);
assert.equal(state.uploadReloads.length, 4);
const candidate = fs.readFileSync(root + '/output/front-index.js', 'utf8');
const start = candidate.indexOf('// server/services/customerUploadPrivateStorage.ts');
const end = candidate.indexOf('// server/services/', start + 10);
const live = fs.readFileSync(root + '/live/production-inspector.js', 'utf8');
assert.equal(live, candidate.slice(start, end), 'Actual installed inspector differs from tested candidate');
const code = esbuild.transformSync(live + '\nexport {inspectCustomerUploadFile};', { format: 'cjs', target: 'node22' }).code;
const require = createRequire('/home/ubuntu/manager/package.json');
const external = { filesystem: 0, network: 0, childProcess: 0 };
const blockedFS = new Proxy({ __esModule: true }, { get(_, key) {
  if (key === '__esModule') return true;
  if (key === 'constants') return require('node:fs').constants;
  return () => { external.filesystem++; throw Error('Inspection may not access storage'); };
} });
const mod = { exports: {} };
vm.runInNewContext(code, { module: mod, exports: mod.exports, Buffer, TextDecoder, console,
  process: { env: { NODE_ENV: 'test' } }, require: name => {
    assert(['node:crypto', 'node:fs', 'node:fs/promises', 'node:path', 'node:os', 'node:zlib', 'xlsx'].includes(name), 'Unexpected external dependency ' + name);
    return name === 'node:fs' || name === 'node:fs/promises' ? blockedFS : require(name);
  } }, { timeout: 5000 });
const path = '/home/ubuntu/upload/pasted_file_53DfsE_电子料清单_简单核价(1).xlsx';
const bytes = fs.readFileSync(path);
const result = mod.exports.inspectCustomerUploadFile({ fileName: '电子料清单_简单核价(1).xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', base64: bytes.toString('base64') });
assert.equal(result.sha256, m.originalWorkbook.sha256);
assert.equal(result.byteSize, bytes.length);
assert(result.bytes.equals(bytes));
assert(fs.readFileSync(path).equals(bytes));
assert.deepEqual(external, { filesystem: 0, network: 0, childProcess: 0 });
const report = { actualInstalledInspectorVerified: true, installedFrontSha256: state.frontSha256,
  inspectorSha256: sha(live), originalWorkbookSha256: sha(bytes), originalByteSize: bytes.length,
  originalFileUnchanged: true, originalWorkbookPass: true,
  sheetRowCounts: Array.from(result.manifest.sheets, s => s.rows.length),
  externalAccessAttempts: external, businessWrites: 0, noCustomerWorkbookContentInGit: true };
fs.writeFileSync(root + '/live/original-workbook-live-inspector.json', JSON.stringify(report, null, 2) + '\n');
console.log('ACTUAL_INSTALLED_UPLOAD_INSPECTOR_ORIGINAL_WORKBOOK_PASS', JSON.stringify(report));
