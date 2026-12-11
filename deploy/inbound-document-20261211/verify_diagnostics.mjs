import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

for (const name of ['diagnose_documents_read.cjs', 'diagnose_stage.cjs']) {
  const source = fs.readFileSync(new URL(name, import.meta.url), 'utf8');
  let captured = 0;
  const fakeFs = {
    readFileSync(file) {
      return file.endsWith('front-index.js')
        ? 'startServer().catch(() => {\n  console.error("[server] startup failed");\n  process.exitCode = 1;\n});'
        : 'startServer().catch(console.error);';
    },
    writeFileSync() {}, unlinkSync() {},
  };
  const dummyChild = { kill() {}, stdout: { on() {} }, stderr: { on() {} }, on() {} };
  const child = {
    execFileSync() {
      return JSON.stringify(['dianzi51-admin', 'dianzi51'].map(name => ({ name, pm2_env: { pm_cwd: '/tmp', env: {} } })));
    },
    spawnSync(_exe, args) {
      new vm.SourceTextModule(args.at(-1)); captured++;
      return { stdout: '', stderr: '', status: 0 };
    },
    spawn(_exe, args) {
      new vm.SourceTextModule(args.at(-1)); captured++;
      return dummyChild;
    },
  };
  const processStub = {
    pid: 1, argv: ['node', 'script', '/stage'],
    env: { CUSTOMER_STOCK_TEST_ACCOUNT_ID: '1', CUSTOMER_STOCK_TEST_MERCHANT_ID: '1' },
    execPath: 'node', on() {},
  };
  vm.runInNewContext(source, {
    require(id) {
      if (id === 'node:fs') return fakeFs;
      if (id === 'node:child_process') return child;
      if (id === 'node:path') return path;
      throw Error(id);
    },
    process: processStub, console, setTimeout() { return 1; }, clearTimeout() {},
  });
  assert.equal(captured, 1);
  console.log('GENERATED_DIAGNOSTIC_ESM_PARSE_PASS', name);
}
