#!/usr/bin/env bash
set -euo pipefail
OPS=/opt/ops/order-entry-shortcuts-20261214-HEtLx
STAGE="$OPS/stage"
ADMIN=/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin
exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
flock -n 9 || { echo CONCURRENT_DEPLOYMENT_ABORTED; exit 2; }
[ ! -e "$OPS/DEPLOYED" ] || { echo ALREADY_DEPLOYED_NO_REAPPLY; exit 2; }
python3 "$STAGE/release_ops.py" rehydrate
python3 "$STAGE/release_ops.py" check-old
python3 "$STAGE/release_ops.py" snapshot
node "$STAGE/verify-read.cjs" "$STAGE" "$ADMIN/dist/index.js" | tee "$OPS/before-read.log"
grep -q '^ORDER_ENTRY_SHORTCUTS_READ_VERIFIED ' "$OPS/before-read.log"
python3 "$STAGE/release_ops.py" backup
cat > "$OPS/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
if [ "${ORDER_ENTRY_LOCK_HELD:-0}" != 1 ]; then
  exec 9>/opt/ops/inbound-package-complete-20261210/deploy.lock
  flock -n 9
fi
python3 /opt/ops/order-entry-shortcuts-20261214-HEtLx/stage/release_ops.py rollback
ROLLBACK
chmod 700 "$OPS/rollback.sh"
INSTALLED=0
rollback_error() {
  local rc=$1
  trap - ERR INT TERM
  if [ "$INSTALLED" = 1 ]; then
    echo ORDER_ENTRY_DEPLOY_FAILED_RESTORING_FILES_AND_HTML
    ORDER_ENTRY_LOCK_HELD=1 "$OPS/rollback.sh" || true
  fi
  exit "$rc"
}
trap 'rollback_error $?' ERR
trap 'rollback_error 130' INT
trap 'rollback_error 143' TERM
python3 "$STAGE/release_ops.py" install-assets
python3 "$STAGE/release_ops.py" check-old
INSTALLED=1
python3 "$STAGE/release_ops.py" install-backend
# Both are necessary: platform schema/service code and BFF imported contracts cache.
pm2 reload dianzi51
pm2 reload dianzi51-admin
python3 "$STAGE/release_ops.py" check-backend
node "$STAGE/verify-read.cjs" "$STAGE" "$ADMIN/dist/index.js" | tee "$OPS/backend-read.log"
grep -q '^ORDER_ENTRY_SHORTCUTS_READ_VERIFIED ' "$OPS/backend-read.log"
echo SWITCHING_HTML_ONLY_AFTER_COMPATIBLE_BACKEND_AND_READS_PASS
python3 "$STAGE/release_ops.py" install-html
node "$STAGE/verify-read.cjs" "$STAGE" "$ADMIN/dist/index.js" | tee "$OPS/after-read.log"
grep -q '^ORDER_ENTRY_SHORTCUTS_READ_VERIFIED ' "$OPS/after-read.log"
python3 "$STAGE/release_ops.py" postcheck
trap - ERR INT TERM
date -u +%FT%TZ > "$OPS/DEPLOYED"
printf 'ORDER_ENTRY_SHORTCUTS_DEPLOY_SUCCESS_NO_BUSINESS_WRITES\n'
