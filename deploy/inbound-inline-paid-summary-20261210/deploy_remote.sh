#!/usr/bin/env bash
set -euo pipefail

RELEASE_ID="inbound-inline-paid-summary-20261210"
STAGE_DIR="/opt/ops/${RELEASE_ID}/stage"
BACKUP_DIR="/opt/ops/${RELEASE_ID}/backup"
ADMIN_DIR="/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public"

EXPECTED_LIVE_HTML_SHA=$(node -e "console.log(JSON.parse(require('fs').readFileSync('${STAGE_DIR}/manifest.json','utf8')).baseline.adminHtmlSha256)")
EXPECTED_LIVE_BWP_FILE=$(node -e "console.log(JSON.parse(require('fs').readFileSync('${STAGE_DIR}/manifest.json','utf8')).baseline.adminBwpFile)")
EXPECTED_LIVE_BWP_SHA=$(node -e "console.log(JSON.parse(require('fs').readFileSync('${STAGE_DIR}/manifest.json','utf8')).baseline.adminBwpSha256)")

NEW_BWP_FILE=$(node -e "console.log(JSON.parse(require('fs').readFileSync('${STAGE_DIR}/manifest.json','utf8')).artifacts.adminBwpFile)")
NEW_BWP_SHA=$(node -e "console.log(JSON.parse(require('fs').readFileSync('${STAGE_DIR}/manifest.json','utf8')).artifacts.adminBwpSha256)")
NEW_HTML_SHA=$(node -e "console.log(JSON.parse(require('fs').readFileSync('${STAGE_DIR}/manifest.json','utf8')).artifacts.adminHtmlSha256)")

# 1. Verify staged artifacts match manifest
STAGED_BWP_SHA=$(sha256sum "${STAGE_DIR}/${NEW_BWP_FILE}" | awk '{print $1}')
STAGED_HTML_SHA=$(sha256sum "${STAGE_DIR}/admin-index.html" | awk '{print $1}')
test "${STAGED_BWP_SHA}" = "${NEW_BWP_SHA}" || { echo "ERROR: staged BWP hash mismatch"; exit 1; }
test "${STAGED_HTML_SHA}" = "${NEW_HTML_SHA}" || { echo "ERROR: staged HTML hash mismatch"; exit 1; }
echo "STAGED_HASHES_OK"

# 2. Conflict guard: verify live ECS index.html & BWP still match baseline (never overwrite concurrent releases!)
LIVE_HTML_SHA=$(sha256sum "${ADMIN_DIR}/index.html" | awk '{print $1}')
LIVE_BWP_SHA=$(sha256sum "${ADMIN_DIR}/assets/${EXPECTED_LIVE_BWP_FILE}" | awk '{print $1}')
if [ "${LIVE_HTML_SHA}" != "${EXPECTED_LIVE_HTML_SHA}" ]; then
  echo "CONFLICT_ABORT: live index.html SHA (${LIVE_HTML_SHA}) != expected baseline (${EXPECTED_LIVE_HTML_SHA})"
  exit 2
fi
if [ "${LIVE_BWP_SHA}" != "${EXPECTED_LIVE_BWP_SHA}" ]; then
  echo "CONFLICT_ABORT: live BWP SHA (${LIVE_BWP_SHA}) != expected baseline (${EXPECTED_LIVE_BWP_SHA})"
  exit 2
fi
echo "LIVE_BASELINE_MATCH_NO_CONFLICT"

# 3. Backup current live index.html and generate rollback script
mkdir -p "${BACKUP_DIR}"
cp -a "${ADMIN_DIR}/index.html" "${BACKUP_DIR}/index.html"
cat > "/opt/ops/${RELEASE_ID}/rollback.sh" <<EOF
#!/usr/bin/env bash
set -euo pipefail
install -m 0644 "${BACKUP_DIR}/index.html" "${ADMIN_DIR}/index.html.rollback.tmp"
mv -f "${ADMIN_DIR}/index.html.rollback.tmp" "${ADMIN_DIR}/index.html"
echo "ROLLBACK_OK: restored index.html to ${EXPECTED_LIVE_HTML_SHA}"
EOF
chmod +x "/opt/ops/${RELEASE_ID}/rollback.sh"

# 4. Atomic install: asset first, then index.html swap (zero downtime, no PM2 restart needed)
install -m 0644 "${STAGE_DIR}/${NEW_BWP_FILE}" "${ADMIN_DIR}/assets/${NEW_BWP_FILE}.tmp"
mv -f "${ADMIN_DIR}/assets/${NEW_BWP_FILE}.tmp" "${ADMIN_DIR}/assets/${NEW_BWP_FILE}"

install -m 0644 "${STAGE_DIR}/admin-index.html" "${ADMIN_DIR}/index.html.tmp"
mv -f "${ADMIN_DIR}/index.html.tmp" "${ADMIN_DIR}/index.html"

# 5. Post-deploy hash + local HTTP verification
FINAL_BWP_SHA=$(sha256sum "${ADMIN_DIR}/assets/${NEW_BWP_FILE}" | awk '{print $1}')
FINAL_HTML_SHA=$(sha256sum "${ADMIN_DIR}/index.html" | awk '{print $1}')
test "${FINAL_BWP_SHA}" = "${NEW_BWP_SHA}" || { echo "ERROR: live BWP verify failed"; exit 1; }
test "${FINAL_HTML_SHA}" = "${NEW_HTML_SHA}" || { echo "ERROR: live HTML verify failed"; exit 1; }
grep -q "${NEW_BWP_FILE}" "${ADMIN_DIR}/index.html" || { echo "ERROR: index.html missing new BWP ref"; exit 1; }

ADMIN_HTML_HTTP=$(curl -sk -o /dev/null -w '%{http_code}' -H 'Host: admin.51dianzi.com' https://127.0.0.1/)
ADMIN_BWP_HTTP=$(curl -sk -o /dev/null -w '%{http_code}' -H 'Host: admin.51dianzi.com' "https://127.0.0.1/assets/${NEW_BWP_FILE}")
echo "ADMIN_HTML_HTTP=${ADMIN_HTML_HTTP} ADMIN_BWP_HTTP=${ADMIN_BWP_HTTP}"
test "${ADMIN_HTML_HTTP}" = "200"
test "${ADMIN_BWP_HTTP}" = "200"
echo "DEPLOY_SUCCESS_ALL_VERIFIED"
