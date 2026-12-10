#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
const ops = '/opt/ops/inbound-package-complete-20261210';
const app = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' })).find(p => p.name === 'dianzi51');
if (!app) throw new Error('Production app metadata absent');
const front = '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front';
let code = fs.readFileSync(path.join(ops, 'stage/front-index.js'), 'utf8');
for (const name of ['startPaymentExpiryWorker', 'startSearchHeatWorker', 'startExceptionReporter']) {
  const anchor = `  ${name}();`;
  if (code.split(anchor).length !== 2) throw new Error('Worker diagnostic anchor ambiguous');
  code = code.replace(anchor, `  /* diagnostic: ${name} not started */`);
}
const listen = `  server.listen(port, "127.0.0.1", () => {\n    console.log(\`Server running on http://127.0.0.1:\${port}/\`);\n  });`;
if (code.split(listen).length !== 2) throw new Error('Listen anchor ambiguous');
code = code.replace(listen, '  console.log("STARTUP_READY_NO_LISTEN_NO_WORKERS"); process.exit(0);');
const capture = 'startServer().catch(() => {\n  console.error("[server] startup failed");\n  process.exitCode = 1;\n});';
if (code.split(capture).length !== 2) throw new Error('Catch anchor ambiguous');
code = code.replace(capture, 'startServer().catch(error => { console.error("STARTUP_DIAGNOSTIC", error?.name, error?.stack); process.exit(1); });');
const file = path.join(front, 'dist/.inbound-package-diagnostic.mjs');
fs.writeFileSync(file, code, { mode: 0o600 });
try {
  const env = { ...process.env, ...app.pm2_env, ...app.pm2_env.env };
  const result = spawnSync(process.execPath, [file], { cwd: app.pm2_env.pm_cwd, env, encoding: 'utf8', timeout: 45000, maxBuffer: 2 * 1024 * 1024 });
  console.log('DIAGNOSTIC_EXIT', result.status, result.error?.code || '');
  const text = ((result.stdout || '') + '\n' + (result.stderr || '')).split('\n').slice(-28).join('\n');
  console.log(text);
  process.exitCode = result.status === 0 ? 0 : 1;
} finally { fs.unlinkSync(file); }
