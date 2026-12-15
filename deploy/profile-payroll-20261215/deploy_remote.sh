#!/usr/bin/env bash
set -euo pipefail

OPS=/opt/ops/profile-payroll-20261215
STAGE="$OPS/stage"
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
export OPS STAGE ADMIN PUBLIC UA

exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo CONCURRENT_DEPLOYMENT_ABORTED; exit 2; }
[ ! -e "$OPS/DEPLOYED" ] || { echo ALREADY_DEPLOYED_NO_REAPPLY; exit 2; }

# 1. Verify live baselines, reconstruct patched frontend & backend runtime deterministically
node - <<'JS'
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const STAGE = process.env.STAGE;
const ADMIN = process.env.ADMIN;
const PUBLIC = process.env.PUBLIC;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

const manifest = JSON.parse(fs.readFileSync(path.join(STAGE, 'manifest.json'), 'utf8'));
const ops = JSON.parse(fs.readFileSync(path.join(STAGE, 'patch_ops.json'), 'utf8'));

function applyEdits(source, edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  let out = '';
  let cur = 0;
  for (const ed of sorted) {
    assert(ed.start >= cur, 'OVERLAPPING_EDITS');
    out += source.slice(cur, ed.start) + ed.text;
    cur = ed.end;
  }
  out += source.slice(cur);
  return out;
}

// Verify live index.html & profile.js
const liveHtml = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
assert.equal(sha(liveHtml), manifest.oldHtmlSha256, 'LIVE_HTML_DRIFT');

const profAsset = manifest.frontendAssets.find(a => a.name === 'profile.js');
const cssAsset = manifest.frontendAssets.find(a => a.name === 'profile-payroll.css');
const liveProfPath = path.join(PUBLIC, profAsset.oldUrl.replace(/^\//, ''));
const liveProf = fs.readFileSync(liveProfPath, 'utf8');
assert.equal(sha(liveProf), profAsset.oldSha256, 'LIVE_PROFILE_JS_DRIFT');

const nextProf = applyEdits(liveProf, ops.profileOps);
assert.equal(sha(nextProf), profAsset.newSha256, 'REBUILT_PROFILE_JS_SHA_MISMATCH');
execFileSync(process.execPath, ['--input-type=module', '--check'], { input: nextProf });

const nextCss = ops.payrollCss;
assert.equal(sha(nextCss), cssAsset.newSha256, 'REBUILT_CSS_SHA_MISMATCH');

const nextHtml = applyEdits(liveHtml, ops.htmlOps);
assert.equal(sha(nextHtml), manifest.newHtmlSha256, 'REBUILT_HTML_SHA_MISMATCH');

// Verify live admin/dist/index.js & live finance runtime .mjs
const bSpec = ops.backendPatchSpec;
const adminIndexPath = path.join(ADMIN, 'dist', 'index.js');
const liveAdminIndex = fs.readFileSync(adminIndexPath, 'utf8');
assert.equal(sha(liveAdminIndex), bSpec.expectedAdminIndexSha, 'LIVE_ADMIN_INDEX_DRIFT');

const oldRtPath = path.join(ADMIN, 'dist', bSpec.oldRuntimeName);
const liveRt = fs.readFileSync(oldRtPath, 'utf8');
assert.equal(sha(liveRt), bSpec.oldRuntimeSha, 'LIVE_FINANCE_RUNTIME_DRIFT');

let nextRt = liveRt;
for (const ed of bSpec.runtimeEdits) {
  const first = nextRt.indexOf(ed.needle);
  assert(first !== -1, `MISSING_RT_NEEDLE: ${ed.label}`);
  assert.equal(nextRt.indexOf(ed.needle, first + ed.needle.length), -1, `DUPLICATE_RT_NEEDLE: ${ed.label}`);
  nextRt = nextRt.slice(0, first) + ed.replacement + nextRt.slice(first + ed.needle.length);
}
execFileSync(process.execPath, ['--input-type=module', '--check'], { input: nextRt });

const newRtSha = sha(nextRt);
const newRtName = `finance-equity-profile-payroll-20261215-${newRtSha.slice(0, 24)}.mjs`;
const oldImport = `./${bSpec.oldRuntimeName}`;
const newImport = `./${newRtName}`;
const impIdx = liveAdminIndex.indexOf(oldImport);
assert(impIdx !== -1, 'MISSING_ADMIN_IMPORT');
assert.equal(liveAdminIndex.indexOf(oldImport, impIdx + oldImport.length), -1, 'DUPLICATE_ADMIN_IMPORT');
const nextAdminIndex = liveAdminIndex.slice(0, impIdx) + newImport + liveAdminIndex.slice(impIdx + oldImport.length);
execFileSync(process.execPath, ['--input-type=module', '--check'], { input: nextAdminIndex });

fs.writeFileSync(path.join(STAGE, 'profile.js'), nextProf);
fs.writeFileSync(path.join(STAGE, 'profile-payroll.css'), nextCss);
fs.writeFileSync(path.join(STAGE, 'index.html'), nextHtml);
fs.writeFileSync(path.join(STAGE, newRtName), nextRt);
fs.writeFileSync(path.join(STAGE, 'admin-index.js'), nextAdminIndex);
fs.writeFileSync(path.join(STAGE, 'runtime-meta.json'), JSON.stringify({
  oldAdminSha: bSpec.expectedAdminIndexSha,
  newAdminSha: sha(nextAdminIndex),
  oldRuntimeName: bSpec.oldRuntimeName,
  newRuntimeName: newRtName,
  newRuntimeSha: newRtSha,
}, null, 2));

console.log('STAGE_VERIFIED', JSON.stringify({
  newRtName,
  newRtSha: newRtSha.slice(0, 16),
  newAdminSha: sha(nextAdminIndex).slice(0, 16),
  newProfUrl: profAsset.newUrl,
  newCssUrl: cssAsset.newUrl,
}));
JS

# 2. Record protected files & non-admin PM2 PIDs before touching anything
python3 - <<'PY'
import os, json, subprocess, hashlib
from pathlib import Path
o = Path(os.environ['OPS'])
paths = [
    '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js',
    '/opt/releases/20261031-forum-quote-v34/front/dist/public/index.html',
    '/etc/nginx/conf.d/dianzi51-admin-subdomain.conf',
]
procs = json.loads(subprocess.check_output(['pm2', 'jlist']))
assert sum(x['name'] == 'dianzi51-admin' for x in procs) == 2, 'EXPECTED_TWO_ADMIN_PROCS'
protected = {
    'files': {f: hashlib.sha256(Path(f).read_bytes()).hexdigest() for f in paths if Path(f).is_file()},
    'processes': {str(x['pm_id']): {'name': x['name'], 'pid': x['pid']} for x in procs if x['name'] != 'dianzi51-admin'},
}
(o / 'protected-before.json').write_text(json.dumps(protected, indent=2))
print('PROTECTED_RECORDED', len(protected['processes']))
PY

# 3. Install immutable backend runtime + immutable frontend assets (NOT active yet)
python3 - <<'PY'
import os, json, shutil
from pathlib import Path
s, a, p = map(Path, [os.environ['STAGE'], os.environ['ADMIN'], os.environ['PUBLIC']])
m = json.loads((s / 'manifest.json').read_text())
rt = json.loads((s / 'runtime-meta.json').read_text())

pairs = [
    (s / rt['newRuntimeName'], a / 'dist' / rt['newRuntimeName']),
    *[(s / x['name'], p / x['newUrl'].lstrip('/')) for x in m['frontendAssets']],
]
for src, dest in pairs:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        assert dest.read_bytes() == src.read_bytes(), f'IMMUTABLE_COLLISION: {dest}'
    else:
        tmp = dest.with_name(dest.name + '.profile-payroll-tmp')
        shutil.copyfile(src, tmp)
        tmp.chmod(0o644)
        tmp.replace(dest)
print('IMMUTABLE_ASSETS_INSTALLED', len(pairs))
PY

# 4. Read-only live DB verification of candidate myPayroll endpoint (ZERO DB writes)
node --input-type=module - <<'JS'
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const STAGE = process.env.STAGE;
const ADMIN = process.env.ADMIN;
const rtMeta = JSON.parse(fs.readFileSync(path.join(STAGE, 'runtime-meta.json'), 'utf8'));
const req = createRequire(path.join(ADMIN, 'package.json'));
const mysql = req('mysql2/promise');
const { drizzle } = req('drizzle-orm/mysql2');

// Load DB URL from .env or live PM2 dianzi51-admin env
let dbUrl = '';
for (const p of [path.join(ADMIN, '.env'), '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/.env', '/opt/dianzi51/.env']) {
  if (fs.existsSync(p)) {
    const m = fs.readFileSync(p, 'utf8').match(/^DATABASE_URL=(.+)$/m);
    if (m) { dbUrl = m[1].trim().replace(/^['"]|['"]$/g, ''); break; }
  }
}
if (!dbUrl) {
  const procs = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' }));
  const ap = procs.find(x => x.name === 'dianzi51-admin');
  dbUrl = ap?.pm2_env?.DATABASE_URL || '';
}
assert(dbUrl, 'MISSING_DATABASE_URL');

const pool = mysql.createPool({ uri: dbUrl, connectionLimit: 2 });
const db = drizzle(pool);

const [beforeRows] = await pool.query('SELECT year, revision, SHA2(CAST(data AS CHAR), 256) AS h FROM finance_equity_years ORDER BY year');
const mod = await import(pathToFileURL(path.join(ADMIN, 'dist', rtMeta.newRuntimeName)).href);
const mockProc = {
  input: (schema) => ({
    query: (fn) => (ctx, rawInput) => fn({ ctx, input: schema.parse(rawInput) }),
    mutation: (fn) => (ctx, rawInput) => fn({ ctx, input: schema.parse(rawInput) }),
  }),
};
const r = mod.createFinanceEquityRouter({ router: (defs) => defs, procedure: mockProc, database: async () => db });
assert.equal(typeof r.myPayroll, 'function', 'MYPAYROLL_NOT_IN_ROUTER');

// Reject unauthenticated call
let unauthRejected = false;
try {
  await r.myPayroll({ user: null, adminAccount: null }, { year: 2026 });
} catch (err) {
  unauthRejected = err?.code === 'UNAUTHORIZED';
}
assert(unauthRejected, 'UNAUTH_MUST_REJECT');

// Test real active native admin accounts (read-only)
const [users] = await pool.query('SELECT id, username, displayName, sessionVersion FROM admin_users WHERE status = "active" LIMIT 10');
const summary = [];
for (const u of users) {
  const res = await r.myPayroll({
    user: { role: 'admin' },
    adminAccount: { id: Number(u.id), sessionVersion: Number(u.sessionVersion) },
  }, { year: 2026 });
  assert.equal(res.year, 2026);
  assert.equal(res.actorId, Number(u.id));
  const raw = JSON.stringify(res);
  assert(!raw.includes('employerCostCents'), 'LEAKED_EMPLOYER_COST');
  assert(!raw.includes('payrollNote'), 'LEAKED_PAYROLL_NOTE');
  if (res.records.length > 0) {
    const dec = res.records.find(x => x.period === '2026-12') || res.records[0];
    summary.push({
      id: u.id,
      name: u.displayName || u.username,
      period: dec.period,
      status: dec.status,
      fixed: dec.fixedCents / 100,
      comm: dec.commissionCents / 100,
      linked: dec.commissionLinked,
      social: dec.personalSocialInsuranceCents / 100,
      deduct: dec.personalDeductionsCents / 100,
      other: dec.otherTotalCents / 100,
      net: dec.netCents / 100,
    });
  }
}

const [afterRows] = await pool.query('SELECT year, revision, SHA2(CAST(data AS CHAR), 256) AS h FROM finance_equity_years ORDER BY year');
assert.deepEqual(afterRows, beforeRows, 'DB_STATE_MUTATED_DURING_READ_VERIFY');
await pool.end();
console.log('CANDIDATE_READ_VERIFIED', JSON.stringify({ checkedUsers: users.length, payrollMatches: summary }));
JS

# 5. Backup live files & generate atomic rollback script
mkdir -p "$OPS/backup"
cp -p "$ADMIN/dist/index.js" "$OPS/backup/admin-index.js"
cp -p "$PUBLIC/index.html" "$OPS/backup/index.html"

cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/profile-payroll-20261215
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
PUBLIC=/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public
if [ "${PP_LOCK_HELD:-0}" != 1 ]; then
  exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
  flock -n 9
fi
install -m 644 "$OPS/backup/index.html" "$PUBLIC/index.html.rollback.tmp"
mv -f "$PUBLIC/index.html.rollback.tmp" "$PUBLIC/index.html"
install -m 644 "$OPS/backup/admin-index.js" "$ADMIN/dist/index.js.rollback.tmp"
mv -f "$ADMIN/dist/index.js.rollback.tmp" "$ADMIN/dist/index.js"
pm2 reload dianzi51-admin
rm -f "$OPS/DEPLOYED"
echo PROFILE_PAYROLL_ROLLBACK_COMPLETE
ROLLBACK
chmod 700 "$OPS/rollback.sh"

INSTALLED=0
on_err() {
  local rc=$1
  trap - ERR INT TERM
  if [ "$INSTALLED" = 1 ]; then
    PP_LOCK_HELD=1 "$OPS/rollback.sh" || echo ROLLBACK_FAILED
  fi
  exit "$rc"
}
trap 'on_err $?' ERR
trap 'on_err 130' INT
trap 'on_err 143' TERM

# 6. Activate backend first -> reload ONLY dianzi51-admin -> health verify -> activate frontend HTML
INSTALLED=1
install -m 644 "$STAGE/admin-index.js" "$ADMIN/dist/index.js.profile-payroll.tmp"
mv -f "$ADMIN/dist/index.js.profile-payroll.tmp" "$ADMIN/dist/index.js"
pm2 reload dianzi51-admin
sleep 2

# Verify live API health & myPayroll route registration (expects UNAUTHORIZED without session, NOT NOT_FOUND)
curl -A "$UA" --retry 3 --retry-all-errors --max-time 20 -fsS https://admin.51dianzi.com/api/trpc/auth.me -o "$OPS/auth-health.json"
node -e "const fs=require('fs'),r=JSON.parse(fs.readFileSync('$OPS/auth-health.json'));if(!r.result||r.error)throw Error('ADMIN_HEALTH_FAILED')"

HTTP_CODE=$(curl -A "$UA" --max-time 20 -s -o "$OPS/mypayroll-unauth.json" -w "%{http_code}" "https://admin.51dianzi.com/api/trpc/financeEquity.myPayroll?batch=1&input=%7B%220%22%3A%7B%22json%22%3A%7B%22year%22%3A2026%7D%7D%7D")
echo "MYPAYROLL_UNAUTH_HTTP=$HTTP_CODE"
node -e "const fs=require('fs'),txt=fs.readFileSync('$OPS/mypayroll-unauth.json','utf8');if(txt.includes('No \"query\"-procedure')||txt.includes('NOT_FOUND'))throw Error('MYPAYROLL_NOT_REGISTERED: '+txt);if(!txt.includes('UNAUTHORIZED')&&!txt.includes('请先登录'))throw Error('UNEXPECTED_UNAUTH_BODY: '+txt);console.log('MYPAYROLL_ROUTE_CONFIRMED');"

# Atomically activate index.html
install -m 644 "$STAGE/index.html" "$PUBLIC/index.html.profile-payroll.tmp"
mv -f "$PUBLIC/index.html.profile-payroll.tmp" "$PUBLIC/index.html"

# 7. Final public verification + verify protected files & other PM2 processes untouched
python3 - <<'PY'
import os, json, subprocess, hashlib
from pathlib import Path
o, s, p = map(Path, [os.environ['OPS'], os.environ['STAGE'], os.environ['PUBLIC']])
m = json.loads((s / 'manifest.json').read_text())
before = json.loads((o / 'protected-before.json').read_text())
for f, expected in before['files'].items():
    assert hashlib.sha256(Path(f).read_bytes()).hexdigest() == expected, f'PROTECTED_FILE_CHANGED: {f}'
procs = json.loads(subprocess.check_output(['pm2', 'jlist']))
assert sum(x['name'] == 'dianzi51-admin' and x['pm2_env']['status'] == 'online' for x in procs) == 2
for pm_id, info in before['processes'].items():
    cur = next((x for x in procs if str(x['pm_id']) == pm_id), None)
    assert cur and cur['pid'] == info['pid'], f'OTHER_PROCESS_PID_CHANGED: {info}'
assert hashlib.sha256((p / 'index.html').read_bytes()).hexdigest() == m['newHtmlSha256']
print('PROTECTED_AND_PUBLIC_HASH_PASS')
PY

date -Iseconds > "$OPS/DEPLOYED"
echo PROFILE_PAYROLL_DEPLOY_SUCCESS
