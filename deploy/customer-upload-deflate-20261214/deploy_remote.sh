#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/customer-upload-deflate-20261214-HEtLx-r2
STAGE="$OPS/stage"
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo CONCURRENT_DEPLOYMENT_ABORTED; exit 2; }
[ ! -e "$OPS/DEPLOYED" ] || { echo ALREADY_DEPLOYED_NO_REAPPLY; exit 2; }
python3 "$STAGE/release_ops.py" prepare
node "$STAGE/verify-read.cjs" "$STAGE" "$ADMIN/dist/index.js" | tee "$OPS/before-read.log"
grep -q '^CUSTOMER_UPLOAD_DEFLATE_READ_VERIFIED ' "$OPS/before-read.log"
python3 "$STAGE/release_ops.py" backup
cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/customer-upload-deflate-20261214-HEtLx-r2
if [ "${CUSTOMER_UPLOAD_LOCK_HELD:-0}" != 1 ]; then exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock; flock -n 9; fi
python3 "$OPS/stage/release_ops.py" rollback
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
rollback_error(){ local rc=$1; trap - ERR INT TERM; if [ "$INSTALLED" = 1 ]; then CUSTOMER_UPLOAD_LOCK_HELD=1 "$OPS/rollback.sh" || true; fi; exit "$rc"; }
trap 'rollback_error $?' ERR
trap 'rollback_error 130' INT
trap 'rollback_error 143' TERM
INSTALLED=1
python3 "$STAGE/release_ops.py" install
pm2 reload dianzi51
node "$STAGE/verify-read.cjs" "$STAGE" "$ADMIN/dist/index.js" | tee "$OPS/after-read.log"
grep -q '^CUSTOMER_UPLOAD_DEFLATE_READ_VERIFIED ' "$OPS/after-read.log"
python3 "$STAGE/release_ops.py" postcheck
trap - ERR INT TERM
date -u +%FT%TZ > "$OPS/DEPLOYED"
printf 'CUSTOMER_UPLOAD_DEFLATE_DEPLOY_SUCCESS_ONE_EXPRESSION_NO_DATABASE_WRITES\n'
